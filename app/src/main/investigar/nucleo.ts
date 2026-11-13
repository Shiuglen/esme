// Investigar comprobado: el núcleo. Pregunta → sub-preguntas → buscar y leer → afirmaciones con su cita literal →
// la comprobación mecánica de cada cita contra el texto descargado → (si toca) otra IA de otro proveedor mira si la
// afirmación se sigue de su cita → el informe, que se vuelve a comprobar sin ningún modelo → el recibo.
//
// Todo lo de fuera entra inyectado (la web, la IA, el reloj, la parada): así se prueba con una web y una IA falsas, y
// el mismo núcleo sirve con cualquier proveedor. No pide salida estructurada al proveedor (muchos no la tienen): pide
// JSON en el texto y lo valida con zod; lo que no vale se trata como «no dijo nada».
import { createHash } from 'node:crypto'
import { generateText, type LanguageModel } from 'ai'
import { z } from 'zod'
import { PERFILES, type NivelEsfuerzo } from '../esfuerzo/niveles'
import type { Resultado } from '../herramientas/web'
import { cifrasVacias } from './cifras'
import { comprobarCita, normalizar, prepararTexto, type TextoPreparado } from './citas'
import { dominioDe, elegirFuentes, esPrimaria } from './fuentes'
import { armarInforme, comprobarInforme, cuerpoMecanico } from './informe'
import { MAX_SIN_FUENTE, reciboDe } from './recibo'
import type { AfirmacionCaida, AfirmacionComprobada, Contradiccion, FaseInvestigacion, FuenteLeida, Progreso, ReciboInvestigacion, Veredicto } from './tipos'

export type Generar = (o: { model: LanguageModel; system: string; prompt: string; maxOutputTokens: number; abortSignal?: AbortSignal }) =>
  PromiseLike<{ text: string; usage?: { inputTokens?: number; outputTokens?: number } }>
export type Web = {
  buscar(q: string, signal?: AbortSignal): Promise<Resultado[]>
  leer(url: string, signal?: AbortSignal): Promise<{ titulo: string; texto: string; url: string }>
}
export type IA = { modelo: LanguageModel; nombre: string; /** «proveedor/modelo», para el Uso */ id?: string; /** USD por millón de fichas, si se sabe */ precio?: { entrada: number; salida: number } }

export type DepsInvestigar = {
  web: Web
  ia: IA
  /** otra IA, de otro proveedor, para el contraste; sin ella el contraste se salta y se dice por qué */
  otra?: IA | null
  generar?: Generar
  ahora?: () => number
  signal?: AbortSignal
  progreso?: (p: Omit<Progreso, 'id'>) => void
}

/** Lo que mueve cada nivel de esfuerzo. Las fuentes salen del perfil (genoma); las vueltas y el contraste, de aquí. */
export type PlanEsfuerzo = { fuentes: number; vueltas: number; contraste: boolean; subpreguntas: number }
const VUELTAS: Record<NivelEsfuerzo, number> = { rapido: 1, normal: 1, 'a-fondo': 2, maximo: 3 }
const CONTRASTE: Record<NivelEsfuerzo, boolean> = { rapido: false, normal: false, 'a-fondo': true, maximo: true }
const SUBPREGUNTAS: Record<NivelEsfuerzo, number> = { rapido: 2, normal: 3, 'a-fondo': 4, maximo: 5 }
export const planDeEsfuerzo = (n: NivelEsfuerzo): PlanEsfuerzo =>
  ({ fuentes: PERFILES[n].fuentes, vueltas: VUELTAS[n], contraste: CONTRASTE[n], subpreguntas: SUBPREGUNTAS[n] })

/** Lo que se guarda de cada fuente para volver a comprobarla meses después. */
export type FuenteGuardada = FuenteLeida & { citas: { n: number; cita: string }[] }
export type ResultadoInvestigacion = {
  informe: string
  recibo: ReciboInvestigacion
  comprobadas: AfirmacionComprobada[]
  caidas: AfirmacionCaida[]
  contradicciones: Contradiccion[]
  fuentes: FuenteGuardada[]
  subpreguntas: string[]
}

export class Parada extends Error { constructor() { super('Se paró la investigación.') } }

export const sha256 = (s: string): string => createHash('sha256').update(s, 'utf8').digest('hex')

/** El primer objeto JSON de un texto (con o sin ```json), validado. null si no hay o no vale. */
export function leerJson<T>(texto: string, esquema: z.ZodType<T>): T | null {
  const sinValla = texto.replace(/```(?:json)?/gi, '')
  const ini = sinValla.indexOf('{'), fin = sinValla.lastIndexOf('}')
  if (ini < 0 || fin <= ini) return null
  try {
    const r = esquema.safeParse(JSON.parse(sinValla.slice(ini, fin + 1)))
    return r.success ? r.data : null
  } catch { return null }
}

const ESQ_PLAN = z.object({ subpreguntas: z.array(z.string()) })
const ESQ_AFIRMACIONES = z.object({ afirmaciones: z.array(z.object({ afirmacion: z.string(), cita_literal: z.string(), url: z.string() })) })
const ESQ_HUECOS = z.object({ huecos: z.array(z.string()) })
const ESQ_VEREDICTOS = z.object({ veredictos: z.array(z.object({ n: z.number(), veredicto: z.enum(['apoya', 'contradice', 'no-basta']) })) })
const ESQ_CONTRADICCIONES = z.object({ contradicciones: z.array(z.object({ a: z.number(), b: z.number(), porque: z.string() })) })

const SIS_PLAN = 'Eres quien planifica una investigación. Parte la pregunta en sub-preguntas concretas que se puedan buscar en la web. '
  + 'Responde solo con JSON: {"subpreguntas": ["…"]}.'
const SIS_EXTRAER = 'Lees fuentes y sacas afirmaciones que respondan a la pregunta. Cada afirmación lleva una cita LITERAL de su fuente: '
  + 'copiada letra a letra del texto (se comprobará carácter a carácter), de una o dos frases. Puedes omitir un tramo con «…». '
  + 'No parafrasees la cita ni inventes nada. Responde solo con JSON: {"afirmaciones": [{"afirmacion": "…", "cita_literal": "…", "url": "…"}]}.'
const SIS_HUECOS = 'Revisas lo ya averiguado en una investigación y dices qué falta por averiguar para responder bien la pregunta. '
  + 'Responde solo con JSON: {"huecos": ["sub-pregunta nueva"]}; lista vacía si no falta nada.'
const SIS_CONTRASTE = 'Eres un revisor independiente. Para cada afirmación numerada, di si se sigue de su cita: «apoya» si la cita la '
  + 'sostiene, «contradice» si dice lo contrario, «no-basta» si la cita no alcanza. Responde solo con JSON: {"veredictos": [{"n": 1, "veredicto": "apoya"}]}.'
const SIS_CONTRADICCIONES = 'Recibes afirmaciones numeradas de fuentes distintas. Señala los pares que se contradicen entre sí (no los que hablan de cosas '
  + 'distintas). Responde solo con JSON: {"contradicciones": [{"a": 1, "b": 2, "porque": "…"}]}; lista vacía si no hay.'
const SIS_REDACTAR = 'Redactas el cuerpo de un informe en Markdown, en español, SOLO con las afirmaciones numeradas que recibes. Cada frase termina '
  + 'con el número de la afirmación que la sostiene entre corchetes, p. ej. [3] o [1, 4]. No añadas nada que no esté en ellas, ni título, '
  + 'ni lista de fuentes.'

const MAX_TEXTO_FUENTE = 6_000
/** Lo que se guarda (y se resume con sha256) de cada página: el recomprobar recorta igual. */
export const MAX_TEXTO_LEIDO = 60_000

export async function investigar(o: { pregunta: string; esfuerzo: NivelEsfuerzo }, d: DepsInvestigar): Promise<ResultadoInvestigacion> {
  const ahora = d.ahora ?? Date.now
  const empezo = ahora()
  const generar: Generar = d.generar ?? ((x) => generateText({ ...x, maxRetries: 1 }))
  const plan = planDeEsfuerzo(o.esfuerzo)
  const c = cifrasVacias()
  const fichas = { entrada: 0, salida: 0, llamadas: 0 }
  let coste: number | null = 0
  const parar = () => { if (d.signal?.aborted) throw new Parada() }

  const leidas: (FuenteLeida & { prep: TextoPreparado; texto: string })[] = []
  const comprobadas: (Omit<AfirmacionComprobada, 'n'> & { clave: string })[] = []
  const caidas: AfirmacionCaida[] = []
  const claves = new Set<string>()
  const intentadas = new Set<string>()
  let vuelta = 0

  const avisar = (fase: FaseInvestigacion, texto: string) => d.progreso?.({
    fase, vuelta, texto, fuentes: leidas.length, afirmaciones: c.afirmaciones, comprobadas: comprobadas.length, descartadas: caidas.length,
  })
  const llamar = async (ia: IA, system: string, prompt: string, max: number): Promise<string> => {
    parar()
    let r: Awaited<ReturnType<Generar>>
    try { r = await generar({ model: ia.modelo, system, prompt, maxOutputTokens: max, abortSignal: d.signal }) } catch (e) { parar(); throw e }
    const ent = r.usage?.inputTokens ?? 0, sal = r.usage?.outputTokens ?? 0
    fichas.entrada += ent; fichas.salida += sal; fichas.llamadas++
    coste = coste === null || !ia.precio ? null : coste + (ent * ia.precio.entrada + sal * ia.precio.salida) / 1e6
    return r.text
  }
  // una llamada que falla cuenta como «no dijo nada»; si fallan todas, la investigación falla con el error de verdad
  let ultimoError: unknown = null
  const pedir = async <T>(ia: IA, system: string, prompt: string, esquema: z.ZodType<T>, max = 2_000): Promise<T | null> => {
    try { return leerJson(await llamar(ia, system, prompt, max), esquema) } catch (e) {
      if (e instanceof Parada) throw e
      ultimoError = e; return null
    }
  }
  const caer = (a: { afirmacion: string; cita: string; url: string }, motivo: AfirmacionCaida['motivo']) => {
    caidas.push({ ...a, motivo }); c.motivos[motivo] = (c.motivos[motivo] ?? 0) + 1
  }

  // 1. El plan
  avisar('plan', 'Partiendo la pregunta en sub-preguntas')
  const p = await pedir(d.ia, SIS_PLAN, `Pregunta: ${o.pregunta}\nComo mucho ${plan.subpreguntas} sub-preguntas.`, ESQ_PLAN, 800)
  const limpias = (xs: string[]) => [...new Set(xs.map((s) => s.trim()).filter(Boolean))]
  let pendientes = limpias(p?.subpreguntas ?? []).slice(0, plan.subpreguntas)
  if (!pendientes.length) pendientes = [o.pregunta]
  const todas = [...pendientes]

  for (vuelta = 1; vuelta <= plan.vueltas && pendientes.length; vuelta++) {
    c.vueltas = vuelta
    // las fuentes que quedan se reparten entre las vueltas que quedan, y las de esta vuelta entre sus sub-preguntas
    const quedan = plan.fuentes - leidas.length
    const estaVuelta = Math.max(pendientes.length, Math.ceil(quedan / (plan.vueltas - vuelta + 1)))
    for (const sub of pendientes) {
      const cupo = Math.min(plan.fuentes - leidas.length, Math.ceil(estaVuelta / pendientes.length))
      if (cupo <= 0) break
      // 2. Buscar y leer
      parar(); avisar('buscar', `Buscando: ${sub}`)
      let resultados: Resultado[] = []
      try { resultados = await d.web.buscar(sub, d.signal); c.busquedas++ } catch { parar(); c.busquedas++ }
      // en el orden de preferencia; si una no se deja leer, entra la siguiente
      const elegidas = elegirFuentes(resultados, { cuantas: resultados.length, leidas: intentadas, dominios: leidas.map((f) => f.dominio) })
      const deEsta: typeof leidas = []
      for (const r of elegidas) {
        if (deEsta.length >= cupo) break
        intentadas.add(r.url)
        parar(); avisar('leer', `Leyendo ${dominioDe(r.url)}`)
        try {
          const pg = await d.web.leer(r.url, d.signal)
          const texto = pg.texto.slice(0, MAX_TEXTO_LEIDO)
          if (normalizar(texto).length < 40) { c.fuentesFallidas++; continue }
          const f = { url: r.url, titulo: pg.titulo || r.titulo, dominio: dominioDe(r.url), leida: ahora(), sha256: sha256(texto), caracteres: texto.length, primaria: esPrimaria(r.url), subpregunta: sub, prep: prepararTexto(texto), texto }
          leidas.push(f); deEsta.push(f)
        } catch { parar(); c.fuentesFallidas++ }
      }
      if (!deEsta.length) continue
      // 3. Las afirmaciones, con su cita literal
      avisar('extraer', `Sacando afirmaciones de ${deEsta.length} fuente${deEsta.length === 1 ? '' : 's'}`)
      const prompt = `Pregunta: ${o.pregunta}\nSub-pregunta: ${sub}\n\n${deEsta.map((f) => `### FUENTE ${f.url}\n${f.texto.slice(0, MAX_TEXTO_FUENTE)}`).join('\n\n')}`
      const ex = await pedir(d.ia, SIS_EXTRAER, prompt, ESQ_AFIRMACIONES, 3_000)
      // 4. La comprobación mecánica: ningún modelo decide aquí
      avisar('comprobar', 'Buscando cada cita, letra a letra, en su fuente')
      for (const a of ex?.afirmaciones ?? []) {
        const base = { afirmacion: a.afirmacion.trim(), cita: a.cita_literal, url: a.url.trim() }
        if (!base.afirmacion) continue
        const clave = `${normalizar(base.afirmacion).toLowerCase()}|${base.url}`
        if (claves.has(clave)) continue
        claves.add(clave); c.afirmaciones++
        const f = leidas.find((x) => x.url === base.url)
        if (!f) { caer(base, 'fuente-no-leida'); continue }
        const r = comprobarCita(base.cita, f.prep)
        if (!r.ok) { caer(base, r.motivo); continue }
        comprobadas.push({ ...base, clave, modo: r.modo, trozos: r.trozos, contexto: r.contexto, subpregunta: sub })
      }
    }
    pendientes = []
    // 6. Los huecos: la vuelta siguiente sale de lo que falta
    if (vuelta < plan.vueltas && leidas.length < plan.fuentes) {
      avisar('huecos', 'Mirando qué falta por averiguar')
      const sabido = comprobadas.map((a) => `- ${a.afirmacion}`).join('\n') || '(nada aún)'
      const h = await pedir(d.ia, SIS_HUECOS, `Pregunta: ${o.pregunta}\nYa buscado: ${todas.join(' | ')}\nYa averiguado:\n${sabido}`, ESQ_HUECOS, 600)
      pendientes = limpias(h?.huecos ?? []).filter((x) => !todas.includes(x)).slice(0, plan.subpreguntas)
      todas.push(...pendientes)
    }
  }
  c.vueltas = Math.min(c.vueltas, plan.vueltas)

  if (fichas.llamadas === 0 && ultimoError) throw ultimoError

  // 5. El contraste con otra IA, de otro proveedor
  let finales = comprobadas
  const otra = d.otra && proveedorDe(d.otra.modelo) !== proveedorDe(d.ia.modelo) ? d.otra : null
  if (!plan.contraste) { /* este nivel no contrasta */ } else if (!otra) c.contraste.motivo = 'no hay otra IA de otro proveedor con sitio'
  else if (comprobadas.length) {
    avisar('contrastar', `${otra.nombre} lee cada afirmación junto a su cita`)
    const lista = comprobadas.map((a, i) => `${i + 1}. Afirmación: ${a.afirmacion}\n   Cita: «${a.cita}»`).join('\n')
    const v = await pedir(otra, SIS_CONTRASTE, lista, ESQ_VEREDICTOS, 1_500)
    const por = new Map<number, Veredicto>((v?.veredictos ?? []).map((x) => [x.n, x.veredicto]))
    c.contraste = { hecho: true, con: otra.nombre, apoya: 0, noBasta: 0, contradice: 0, sinRespuesta: 0 }
    finales = []
    for (const [i, a] of comprobadas.entries()) {
      const ver = por.get(i + 1)
      if (!ver) { c.contraste.sinRespuesta++; finales.push(a); continue }
      if (ver === 'apoya') { c.contraste.apoya++; finales.push({ ...a, contraste: 'apoya' }); continue }
      if (ver === 'no-basta') { c.contraste.noBasta++; caer(a, 'no-se-sigue') } else { c.contraste.contradice++; caer(a, 'contradice') }
    }
  }
  const numeradas: AfirmacionComprobada[] = finales.map(({ clave: _c, ...a }, i) => ({ ...a, n: i + 1 }))

  // las contradicciones entre fuentes: solo entre afirmaciones comprobadas de sitios distintos
  let contradicciones: Contradiccion[] = []
  if (new Set(numeradas.map((a) => dominioDe(a.url))).size > 1) {
    const lista = numeradas.map((a) => `${a.n}. (${dominioDe(a.url)}) ${a.afirmacion}`).join('\n')
    const r = await pedir(otra ?? d.ia, SIS_CONTRADICCIONES, lista, ESQ_CONTRADICCIONES, 800)
    const por = new Map(numeradas.map((a) => [a.n, a]))
    const vistos = new Set<string>()
    contradicciones = (r?.contradicciones ?? []).filter((x) => {
      const a = por.get(x.a), b = por.get(x.b), k = `${Math.min(x.a, x.b)}-${Math.max(x.a, x.b)}`
      if (!a || !b || x.a === x.b || a.url === b.url || vistos.has(k) || !x.porque.trim()) return false
      vistos.add(k); return true
    })
  }

  // cifras de lo comprobado
  c.subpreguntas = todas.length
  c.fuentes = leidas.length
  c.dominios = new Set(leidas.map((f) => f.dominio)).size
  c.primarias = leidas.filter((f) => f.primaria).length
  c.comprobadas = numeradas.length
  c.descartadas = caidas.length
  for (const a of numeradas) {
    if (a.modo === 'literal') c.literales++; else if (a.modo === 'sin-mayusculas') c.sinMayusculas++; else c.sinNotas++
    if (a.trozos > 1) c.partidas++
  }
  c.contradicciones = contradicciones.length

  // 6. El informe: lo redacta la IA con lo comprobado, y no se le cree
  const validas = numeradas.map((a) => a.n)
  let cuerpo = ''
  if (numeradas.length) {
    avisar('redactar', 'Redactando con lo comprobado')
    const lista = numeradas.map((a) => `[${a.n}] ${a.afirmacion}`).join('\n')
    try { cuerpo = await llamar(d.ia, SIS_REDACTAR, `Pregunta: ${o.pregunta}\n\nAfirmaciones comprobadas:\n${lista}`, 3_000) } catch (e) { if (e instanceof Parada) throw e; ultimoError = e }
  }
  let rev = comprobarInforme(cuerpo, validas)
  c.redaccion = 'ia'
  // si la IA no citó nada, o dejó más sin fuente de lo que el recibo admite, el cuerpo sale de lo comprobado, tal cual
  if (numeradas.length && (!rev.citas || rev.sinFuente / Math.max(1, rev.frases) > MAX_SIN_FUENTE)) {
    cuerpo = cuerpoMecanico(numeradas); c.redaccion = 'mecanica'
    rev = comprobarInforme(cuerpo, validas)
  }
  c.citasQuitadas = c.redaccion === 'ia' ? rev.rotas.length : 0
  const leidasPublicas: FuenteLeida[] = leidas.map(({ prep: _p, texto: _t, ...f }) => f)
  const armar = () => armarInforme({ pregunta: o.pregunta, cuerpo: rev.marcado, contradicciones, comprobadas: numeradas, fuentes: leidasPublicas, cifras: c })
  // la comprobación final, sobre el informe entero tal como se va a guardar
  let informe = armar()
  const final = comprobarInforme(informe, validas)
  c.citasEnInforme = final.citas
  c.citasRotas = final.rotas.length
  c.frases = final.frases
  c.frasesSinFuente = final.sinFuente
  informe = armar()   // con las cifras ya puestas en «Cómo se comprobó»

  const { estado, frase } = reciboDe(c)
  const recibo: ReciboInvestigacion = {
    estado, frase, cifras: c, fichas, costeUSD: coste, ms: ahora() - empezo, modelo: d.ia.nombre, ...(d.ia.id ? { modeloId: d.ia.id } : {}), ...(c.contraste.hecho && otra ? { otro: otra.nombre } : {}),
  }
  const fuentes: FuenteGuardada[] = leidasPublicas.map((f) => ({ ...f, citas: numeradas.filter((a) => a.url === f.url).map((a) => ({ n: a.n, cita: a.cita })) }))
  return { informe, recibo, comprobadas: numeradas, caidas, contradicciones, fuentes, subpreguntas: todas }
}

/** El proveedor de un modelo de AI SDK («openai.chat» → «openai»): para no contrastar a una IA consigo misma. */
export function proveedorDe(m: LanguageModel): string {
  if (typeof m === 'string') return m.split('/')[0]
  return String((m as { provider?: string }).provider ?? '').split('.')[0]
}
