// Pocas llamadas, a la manera de jev-ultrafast (github.com/browser-use/jev-ultrafast, MIT): la foto se da como una
// TABLA NUMERADA de lo que se puede usar y un `Decisor` elige la operación y la fila. El modelo grande solo entra
// cuando hay que teclear texto (una llamada para todos los campos de la tanda) o cuando el decisor no está seguro.
// Varias acciones por decisión cuando se ven claras, cada una comprobada por la sesión (si la página cambió de forma
// inesperada, la tanda se para y se vuelve a mirar).
//
// El decisor de serie es el modelo más barato con sitio (Haiku, un flash-lite, un mini o uno local), sin atarse a
// nadie; la interfaz deja la costura para un modelo de decisión local más adelante (un clasificador que dé
// probabilidades de verdad por operación y por fila, como el de jev). El recibo cuenta las llamadas de cada uno.
import { generateText, type LanguageModel } from 'ai'
import { z } from 'zod'
import { nivelPorNombre } from '../taller/escalera'
import { rolEnEspanol } from './foto'
import type { PedirPermiso, SesionNavegador } from './sesion'
import type { AccionNavegador, Foto, ObjetivoPagina, ReciboNavegador } from './tipos'

export type Fila = { n: number; ref: string; rol: string; nombre: string; valor?: string; estados: string[]; opciones?: string[] }
export type OpDecisor = 'clic' | 'escribir' | 'elegir' | 'marcar' | 'abajo' | 'arriba' | 'esperar' | 'hecho' | 'bloqueado'
export type PasoDecidido = { op: OpDecisor; fila?: number; opcion?: string; marcado?: boolean; enviar?: boolean }
export type Decision = { pasos: PasoDecidido[]; seguro: number; motivo?: string }
export type EntradaDecisor = { meta: string; titulo: string; url: string; tabla: string; filas: Fila[]; texto: string; historial: string[] }
/** Elige la operación y la fila. `seguro` va de 0 a 1: por debajo del umbral decide el modelo grande. */
export interface Decisor { readonly nombre: string; decidir(e: EntradaDecisor): Promise<Decision> }
/** Escribe el texto de los campos de una tanda, de una vez. */
export interface Escritor { escribir(e: { meta: string; campos: Fila[]; texto: string; historial: string[] }): Promise<Record<number, string>> }

const MAX_FILAS = 120
const ESCRIBIBLES = new Set(['textbox', 'searchbox', 'spinbutton', 'combobox'])
const ELEGIBLES = new Set(['combobox', 'listbox'])
const MARCABLES = new Set(['checkbox', 'radio', 'switch', 'menuitemcheckbox', 'menuitemradio'])

/** La tabla numerada: una fila por cada cosa que se puede usar ahora (lo desactivado no se ofrece). */
export function tablaDe(foto: Pick<Foto, 'elementos'>): { filas: Fila[]; tabla: string } {
  const filas: Fila[] = foto.elementos.filter((e) => !e.estados.includes('desactivado')).slice(0, MAX_FILAS).map((e, i) => ({
    n: i + 1, ref: e.ref, rol: e.rol, nombre: e.nombre || e.clave || e.url || '(sin nombre)', estados: e.estados.filter((s) => s !== 'fuera de vista'),
    ...(e.valor !== undefined ? { valor: e.valor } : {}), ...(e.opciones?.length ? { opciones: e.opciones } : {}),
  }))
  const tabla = filas.map((f) => {
    const valor = f.valor !== undefined ? ` · ${f.valor || 'vacío'}` : ''
    const est = f.estados.length ? ` (${f.estados.join(', ')})` : ''
    const ops = f.opciones?.length ? ` {${f.opciones.slice(0, 10).join(' | ')}}` : ''
    return `[${f.n}] ${rolEnEspanol(f.rol).padEnd(9)} ${f.nombre.slice(0, 80)}${valor}${est}${ops}`
  }).join('\n')
  return { filas, tabla }
}

/** ¿Tiene sentido ese paso con esa fila? (No se escribe en un enlace ni se marca un botón.) */
export function pasoValido(p: PasoDecidido, filas: readonly Fila[]): boolean {
  if (['abajo', 'arriba', 'esperar', 'hecho', 'bloqueado'].includes(p.op)) return true
  const f = p.fila === undefined ? undefined : filas[p.fila - 1]
  if (!f) return false
  if (p.op === 'escribir') return ESCRIBIBLES.has(f.rol)
  if (p.op === 'elegir') return ELEGIBLES.has(f.rol) && !!p.opcion
  if (p.op === 'marcar') return MARCABLES.has(f.rol)
  return p.op === 'clic'
}
/** Una decisión se usa si es segura, trae algo y todos sus pasos tienen sentido. */
export const decisionUsable = (d: Decision | null, filas: readonly Fila[], umbral: number): d is Decision =>
  !!d && d.seguro >= umbral && d.pasos.length > 0 && d.pasos.every((p) => pasoValido(p, filas))

const ESQUEMA_DECISION = z.object({
  pasos: z.array(z.object({ op: z.enum(['clic', 'escribir', 'elegir', 'marcar', 'abajo', 'arriba', 'esperar', 'hecho', 'bloqueado']),
    fila: z.number().int().optional(), opcion: z.string().optional(), marcado: z.boolean().optional(), enviar: z.boolean().optional() })).max(12),
  seguro: z.number().min(0).max(1),
  motivo: z.string().optional(),
})
/** Saca el JSON de la respuesta (aunque venga con ``` o texto alrededor). Lo que no se entiende es «no estoy seguro». */
export function leerJson<T>(texto: string, esquema: z.ZodType<T>): T | null {
  const s = texto.replace(/```(?:json)?/g, '')
  const i = s.indexOf('{'), f = s.lastIndexOf('}')
  if (i < 0 || f <= i) return null
  try { const r = esquema.safeParse(JSON.parse(s.slice(i, f + 1))); return r.success ? r.data : null } catch { return null }
}

export function promptDecisor(e: EntradaDecisor): string {
  return [
    `Decides el siguiente paso de un navegador. Meta: «${e.meta}».`,
    `Página: ${e.titulo} — ${e.url}`,
    'Lo que se puede usar (tabla numerada):', e.tabla || '(nada)',
    e.historial.length ? `Hecho hasta ahora:\n${e.historial.slice(-10).join('\n')}` : '',
    'Operaciones: clic(fila); escribir(fila) (el texto lo pondrá otro); elegir(fila, opcion); marcar(fila, marcado); abajo; arriba; '
      + 'esperar; hecho (la meta ya se ve cumplida en la página); bloqueado (no se puede seguir).',
    'Da varios pasos seguidos solo si están claros (rellenar varios campos y luego enviar). Contesta SOLO con JSON:',
    '{"pasos":[{"op":"escribir","fila":3},{"op":"clic","fila":6}],"seguro":0.9}',
    '«seguro», de 0 a 1: lo seguro que estás. Si dudas, di menos de 0.6.',
  ].filter(Boolean).join('\n')
}

/** El decisor con un modelo de lenguaje (de serie, el más barato con sitio). No lanza: un fallo es «no estoy seguro». */
export function decisorConModelo(modelo: LanguageModel, nombre: string): Decisor {
  return {
    nombre,
    async decidir(e) {
      try {
        const r = await generateText({ model: modelo, prompt: promptDecisor(e), maxOutputTokens: 400, maxRetries: 1 })
        return leerJson(r.text, ESQUEMA_DECISION) ?? { pasos: [], seguro: 0, motivo: 'contestó algo que no es una decisión' }
      } catch (x) { return { pasos: [], seguro: 0, motivo: x instanceof Error ? x.message : String(x) } }
    },
  }
}

/** El modelo grande: decide cuando el decisor duda y escribe los textos. */
export function grandeConModelo(modelo: LanguageModel, nombre: string): Decisor & Escritor {
  const decisor = decisorConModelo(modelo, nombre)
  return {
    nombre,
    decidir: (e) => decisor.decidir(e),
    async escribir(e) {
      const prompt = [
        `Rellenas campos de una página web. Meta: «${e.meta}».`,
        e.historial.length ? `Hecho hasta ahora:\n${e.historial.slice(-10).join('\n')}` : '',
        'Escribe el texto de cada uno de estos campos (y solo de estos):',
        ...e.campos.map((c) => `[${c.n}] ${rolEnEspanol(c.rol)} ${c.nombre}${c.valor ? ` · ahora: ${c.valor}` : ''}`),
        'Contesta SOLO con JSON, la fila y su texto: {"3":"…","4":"…"}',
      ].filter(Boolean).join('\n')
      const r = await generateText({ model: modelo, prompt, maxOutputTokens: 800, maxRetries: 1 })
      return leerJson(r.text, z.record(z.string(), z.string())) as Record<number, string> ?? {}
    },
  }
}

export type DepsRecorrer = {
  sesion: Pick<SesionNavegador, 'foto' | 'actuar' | 'comprobar' | 'recibo' | 'rastro'>
  decisor: Decisor
  grande: Decisor & Escritor
  permiso: PedirPermiso
  umbral?: number
  maxCiclos?: number
  /** Lo que se comprueba al acabar: sin esto, el recibo dice «sin-pruebas» aunque el decisor diga «hecho». */
  objetivo?: ObjetivoPagina
}
export type ResultadoRecorrer = { estado: 'hecho' | 'bloqueado' | 'te-necesita' | 'sin-ciclos'; motivo?: string; ciclos: number; historial: string[]; recibo: ReciboNavegador }

/** Del paso decidido a la acción de la sesión. */
function accionDe(p: PasoDecidido, filas: readonly Fila[], textos: Record<number, string>): AccionNavegador {
  const ref = p.fila ? filas[p.fila - 1]?.ref : undefined
  switch (p.op) {
    case 'clic': return { op: 'clic', ref }
    case 'escribir': return { op: 'escribir', ref, texto: textos[p.fila!], ...(p.enviar ? { enviar: true } : {}) }
    case 'elegir': return { op: 'elegir', ref, opcion: p.opcion }
    case 'marcar': return { op: 'marcar', ref, marcado: p.marcado !== false }
    case 'abajo': case 'arriba': return { op: 'desplazar', hacia: p.op }
    default: return { op: 'esperar', ms: 1000 }
  }
}

/** Navega hacia una meta con el decisor: mira, decide (barato), escribe (grande, solo si hace falta), actúa
 *  (comprobado) y vuelve a mirar. Al acabar, comprueba el objetivo si se dio. */
export async function recorrer(meta: string, d: DepsRecorrer): Promise<ResultadoRecorrer> {
  const umbral = d.umbral ?? 0.6
  const max = d.maxCiclos ?? 15
  const historial: string[] = []
  const llamadas = d.sesion.rastro.llamadas
  let estado: ResultadoRecorrer['estado'] = 'sin-ciclos'
  let motivo: string | undefined
  let ciclos = 0
  while (ciclos < max) {
    ciclos++
    const { foto } = await d.sesion.foto()
    const { filas, tabla } = tablaDe(foto)
    const entrada: EntradaDecisor = { meta, titulo: foto.titulo, url: foto.url, tabla, filas, texto: foto.texto, historial }
    let dec: Decision | null = await d.decisor.decidir(entrada)
    llamadas.decisor++
    if (!decisionUsable(dec, filas, umbral)) {
      dec = await d.grande.decidir(entrada)
      llamadas.grande++
      if (!decisionUsable(dec, filas, 0)) { estado = 'bloqueado'; motivo = 'ni el decisor ni el modelo grande saben cómo seguir'; break }
    }
    const fin = dec.pasos.findIndex((p) => p.op === 'hecho' || p.op === 'bloqueado')
    const pasos = fin < 0 ? dec.pasos : dec.pasos.slice(0, fin)
    if (pasos.length) {
      const campos = pasos.filter((p) => p.op === 'escribir').map((p) => filas[p.fila! - 1])
      let textos: Record<number, string> = {}
      if (campos.length) {
        textos = await d.grande.escribir({ meta, campos, texto: foto.texto, historial })
        llamadas.grande++
        const falta = campos.find((c) => typeof textos[c.n] !== 'string')
        if (falta) { estado = 'bloqueado'; motivo = `el modelo no dio el texto de «${falta.nombre}»`; break }
      }
      const r = await d.sesion.actuar(pasos.map((p) => accionDe(p, filas, textos)), d.permiso)
      historial.push(...r.hechas.map((h) => `${h.ok ? 'hecho' : 'falló'}: ${h.linea}${h.nota ? ` (${h.nota})` : ''}`))
      if (r.teNecesita) { estado = 'te-necesita'; motivo = r.teNecesita.motivo; break }
      if (r.parada) historial.push(`parado: ${r.parada}`)
    }
    if (fin >= 0) { estado = dec.pasos[fin].op === 'hecho' ? 'hecho' : 'bloqueado'; motivo = dec.motivo; break }
  }
  if (d.objetivo && estado !== 'te-necesita') await d.sesion.comprobar(d.objetivo)
  return { estado, ...(motivo ? { motivo } : {}), ciclos, historial, recibo: d.sesion.recibo() }
}

/** El decisor de serie: el modelo más barato con sitio. Primero los ligeros por nombre (haiku, flash-lite, mini, nano),
 *  y entre ellos el de menos precio conocido; si no hay ligeros, el más barato conocido; si no, el primero. */
export function elegirModeloDecisor<T extends { id: string; nombre: string }>(modelos: readonly T[], precio: (id: string) => number | undefined = () => undefined): T | null {
  if (!modelos.length) return null
  const barato = (xs: readonly T[]) => [...xs].sort((a, b) => (precio(a.id) ?? Infinity) - (precio(b.id) ?? Infinity))[0]
  const ligeros = modelos.filter((m) => nivelPorNombre(`${m.id} ${m.nombre}`) === 'bajo')
  if (ligeros.length) return barato(ligeros)
  const conPrecio = modelos.filter((m) => precio(m.id) !== undefined)
  return conPrecio.length ? barato(conPrecio) : modelos[0]
}
