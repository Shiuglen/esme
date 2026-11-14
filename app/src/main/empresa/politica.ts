// La política de una organización (spec 2026-11-13-empresa): un JSON con versión que dice qué IAs se pueden usar (por
// proveedor y por modelo, con comodines), hasta qué esfuerzo, cuánto gasto por persona y por tarea, en qué carpetas,
// qué clases de herramienta piden siempre permiso o no se usan nunca, y si el trabajo puede salir del ordenador (a
// cualquiera, solo a IAs locales o solo a las de una lista). Vale para cualquier proveedor a la vez: Claude, ChatGPT o
// Devin administran lo suyo; esto se cumple en el ordenador de cada persona, sin servidor, delante de todos.
//
// Puro y sin Node. `decidir` dice sí, o no con la regla que lo impide y la frase que lee la persona. Sin política,
// todo está permitido: Esme sola no cambia. Lo que esta versión no entiende (un campo nuevo, otro formato) se rechaza
// entero: una regla que no se sabe cumplir no se ignora en silencio.
import { z } from 'zod'
import { NIVELES, NOMBRE_NIVEL, type NivelEsfuerzo } from '../esfuerzo/niveles'
import { dolares, evaluarTopes, pasaTopeTarea, type Gasto, type Topes } from './gasto'

export const FORMATO_POLITICA = 'esme-politica/1'
/** Las clases de herramienta del protocolo de agentes (ACP ToolKind): lo que un permiso dice que va a hacer. */
export const CLASES_HERRAMIENTA = ['read', 'edit', 'delete', 'move', 'search', 'execute', 'think', 'fetch', 'switch_mode', 'other'] as const
export type ClaseHerramienta = (typeof CLASES_HERRAMIENTA)[number]
const ACCION: Record<ClaseHerramienta, string> = {
  read: 'leer ficheros', edit: 'editar ficheros', delete: 'borrar ficheros', move: 'mover ficheros', search: 'buscar en ficheros',
  execute: 'ejecutar órdenes', think: 'pensar con herramientas', fetch: 'leer de internet', switch_mode: 'cambiar de modo', other: 'usar otras herramientas',
}

const ID_ORG = /^[a-z0-9][a-z0-9._-]{0,63}$/
const patron = z.string().trim().min(1).max(200)
const lista = z.array(patron).max(500)
const dolaresEsq = z.number().finite().nonnegative().max(1_000_000)
const listas = z.strictObject({ permitidos: lista.optional(), vetados: lista.optional() })

export const ESQ_POLITICA = z.strictObject({
  formato: z.literal(FORMATO_POLITICA),
  organizacion: z.strictObject({ id: z.string().regex(ID_ORG), nombre: z.string().trim().min(1).max(80) }),
  /** Sube con cada cambio: un ordenador nunca acepta una versión más vieja que la que ya tiene. */
  version: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  emitida: z.string().max(40).optional(),
  proveedores: listas.optional(),
  modelos: listas.optional(),
  esfuerzoMaximo: z.enum(NIVELES as unknown as [NivelEsfuerzo, ...NivelEsfuerzo[]]).optional(),
  gasto: z.strictObject({
    personaDia: dolaresEsq.optional(), personaMes: dolaresEsq.optional(), tarea: dolaresEsq.optional(),
    aviso: z.number().gt(0).lt(1).default(0.8),
    alLlegar: z.enum(['avisar', 'bloquear']).default('bloquear'),
  }).optional(),
  carpetas: z.strictObject({ permitidas: lista.optional(), vetadas: lista.optional() }).optional(),
  herramientas: z.strictObject({ preguntar: z.array(z.enum(CLASES_HERRAMIENTA)).optional(), vetadas: z.array(z.enum(CLASES_HERRAMIENTA)).optional() }).optional(),
  datos: z.strictObject({ salida: z.enum(['todos', 'locales', 'lista']), lista: lista.optional() })
    .refine((d) => d.salida !== 'lista' || (d.lista?.length ?? 0) > 0, { message: 'Con «lista» hace falta la lista de adónde puede ir.' })
    .optional(),
  auditoria: z.strictObject({ retencionDias: z.number().int().min(1).max(3650).default(365) }).optional(),
  /** Si la persona puede quitar la política desde Esme. De serie, no: la quita una versión nueva que lo permita. */
  permitirQuitar: z.boolean().default(false),
})
export type Politica = z.output<typeof ESQ_POLITICA>

export type Lectura = { ok: true; politica: Politica } | { ok: false; motivo: string }

/** Lee una política ya parseada. Dice qué falla en palabras, sin enseñar el JSON entero. */
export function leerPolitica(x: unknown): Lectura {
  if (x && typeof x === 'object' && (x as { formato?: unknown }).formato !== FORMATO_POLITICA) {
    return { ok: false, motivo: 'Esa política es de otro formato o de una versión de Esme más nueva: actualiza Esme.' }
  }
  const r = ESQ_POLITICA.safeParse(x)
  if (r.success) return { ok: true, politica: r.data }
  const p = r.error.issues[0]
  return { ok: false, motivo: `La política no es válida (${p?.path.join('.') || 'raíz'}: ${p?.message ?? 'forma incorrecta'}).` }
}

// ── Lo que se pide ──

/** El proveedor como lo ve la persona, con sus otros nombres (la familia: «claude» y «anthropic» son el mismo). */
export type ProveedorPedido = { id: string; nombre?: string; alias?: readonly string[]; local: boolean }
export type Peticion = {
  proveedor?: ProveedorPedido | null
  modelo?: string | null
  esfuerzo?: string | null
  /** La carpeta de la persona (null: una carpeta nueva y vacía, de la que no sale nada suyo). */
  carpeta?: string | null
  costeEstimado?: number | null
  gasto?: Gasto | null
  herramienta?: string | null
}
export type Regla =
  | 'herramienta-vetada' | 'proveedor-vetado' | 'proveedor-fuera-de-lista' | 'datos-solo-locales' | 'datos-fuera-de-lista'
  | 'modelo-vetado' | 'modelo-fuera-de-lista' | 'esfuerzo-maximo' | 'carpeta-vetada' | 'carpeta-fuera-de-lista'
  | 'gasto-tarea' | 'gasto-dia' | 'gasto-mes' | 'politica-danada'
export type Decision = { permitido: true; avisos: string[] } | { permitido: false; regla: Regla; frase: string }
/** Cómo se comparan las rutas: con la casa para «~» y sin mayúsculas en Windows y macOS. */
export type OpcionesRuta = { casa?: string; sinMayusculas?: boolean }

// ── Comodines ──

const escapar = (s: string) => s.replace(/[.+^${}()|[\]\\]/g, '\\$&')
/** `*` es cualquier cosa y `?` un carácter; sin mayúsculas y entero. */
export function coincide(patron: string, valor: string): boolean {
  const re = new RegExp(`^${escapar(patron.trim().toLowerCase()).replace(/\*/g, '.*').replace(/\?/g, '.')}$`)
  return re.test(valor.trim().toLowerCase())
}
const algunoCoincide = (patrones: readonly string[] | undefined, valores: readonly string[]) =>
  !!patrones?.some((p) => valores.some((v) => coincide(p, v)))

/** Los nombres por los que una regla puede nombrar a un proveedor: su id sin prefijo («clave:», «agente:») y su familia. */
export function nombresDe(p: ProveedorPedido): string[] {
  const limpio = (s: string) => s.replace(/^(clave|agente|propia):/, '')
  return [...new Set([p.id, limpio(p.id), ...(p.alias ?? []).map(limpio)].filter(Boolean))]
}

// ── Carpetas ──

/** Una ruta en una sola forma: barras normales, sin barra final, «~» por la casa. */
export function normalizarRuta(ruta: string, o: OpcionesRuta = {}): string {
  let r = ruta.trim().replace(/\\/g, '/')
  if (o.casa && (r === '~' || r.startsWith('~/'))) r = o.casa.replace(/\\/g, '/').replace(/\/+$/, '') + r.slice(1)
  r = r.replace(/\/{2,}/g, '/')
  if (r.length > 1) r = r.replace(/\/+$/, '')
  return o.sinMayusculas ? r.toLowerCase() : r
}
/** ¿La carpeta es la de la regla o está dentro? En la regla, `*` es un trozo de nombre y `**` cualquier camino. */
export function dentroDe(regla: string, carpeta: string, o: OpcionesRuta = {}): boolean {
  const r = normalizarRuta(regla, o), c = normalizarRuta(carpeta, o)
  const re = new RegExp(`^${escapar(r).replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]').replace(/\u0000/g, '.*')}$`)
  // la carpeta o cualquiera de las que la contienen: «/srv/trabajo» cubre «/srv/trabajo/web/src»
  const trozos = c.split('/')
  for (let i = trozos.length; i >= 1; i--) {
    const prefijo = trozos.slice(0, i).join('/') || '/'
    if (re.test(prefijo)) return true
  }
  return false
}

// ── Decidir ──

const no = (regla: Regla, frase: string): Decision => ({ permitido: false, regla, frase })
const enumerar = (xs: readonly string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}`)
const rango = (n: string) => NIVELES.indexOf(n as NivelEsfuerzo)

/** ¿Lo deja la política? Va de lo más claro a lo más fino: la herramienta, el proveedor, adónde salen los datos, el
 *  modelo, el esfuerzo, la carpeta y el gasto. Un veto gana a un permiso. Sin política, sí a todo. */
export function decidir(politica: Politica | null | undefined, q: Peticion, o: OpcionesRuta = {}): Decision {
  if (!politica) return { permitido: true, avisos: [] }
  const org = `Tu organización (${politica.organizacion.nombre})`, orgMin = `tu organización (${politica.organizacion.nombre})`
  const avisos: string[] = []

  if (q.herramienta) {
    const clase = q.herramienta as ClaseHerramienta
    if (politica.herramientas?.vetadas?.includes(clase)) return no('herramienta-vetada', `${org} no deja ${ACCION[clase] ?? 'usar esa herramienta'}.`)
  }

  if (q.proveedor) {
    const nombres = nombresDe(q.proveedor), quien = q.proveedor.nombre || q.proveedor.id
    const pv = politica.proveedores
    if (algunoCoincide(pv?.vetados, nombres)) return no('proveedor-vetado', `${org} no deja usar ${quien}.`)
    if (pv?.permitidos && !algunoCoincide(pv.permitidos, nombres)) {
      return no('proveedor-fuera-de-lista', `${org} solo deja usar ${enumerar(pv.permitidos)}: ${quien} no está entre ellas.`)
    }
    const d = politica.datos
    if (d?.salida === 'locales' && !q.proveedor.local) {
      return no('datos-solo-locales', `${org} no deja que tu trabajo salga de este ordenador: solo IAs locales, y ${quien} no lo es.`)
    }
    if (d?.salida === 'lista' && !q.proveedor.local && !algunoCoincide(d.lista, nombres)) {
      return no('datos-fuera-de-lista', `${org} solo deja que tu trabajo vaya a ${enumerar(d.lista ?? [])} (o a IAs locales): ${quien} no está.`)
    }
  }

  if (q.modelo) {
    // un modelo se nombra solo o con su proveedor delante: «gpt-4o*» o «openrouter/*»
    const ms = [q.modelo, ...(q.proveedor ? nombresDe(q.proveedor).map((n) => `${n}/${q.modelo}`) : [])]
    const mv = politica.modelos
    if (algunoCoincide(mv?.vetados, ms)) return no('modelo-vetado', `${org} no deja usar el modelo ${q.modelo}.`)
    if (mv?.permitidos && !algunoCoincide(mv.permitidos, ms)) return no('modelo-fuera-de-lista', `${org} solo deja usar los modelos ${enumerar(mv.permitidos)}: ${q.modelo} no está.`)
  }

  if (q.esfuerzo && politica.esfuerzoMaximo && rango(q.esfuerzo) > rango(politica.esfuerzoMaximo)) {
    return no('esfuerzo-maximo', `${org} deja hasta el esfuerzo «${NOMBRE_NIVEL[politica.esfuerzoMaximo]}»: baja el esfuerzo para empezar.`)
  }

  if (q.carpeta) {
    const c = politica.carpetas
    if (c?.vetadas?.some((r) => dentroDe(r, q.carpeta!, o))) return no('carpeta-vetada', `${org} no deja trabajar en esa carpeta.`)
    if (c?.permitidas && !c.permitidas.some((r) => dentroDe(r, q.carpeta!, o))) {
      return no('carpeta-fuera-de-lista', `${org} solo deja trabajar dentro de ${enumerar(c.permitidas)}.`)
    }
  }

  const g = politica.gasto
  if (g) {
    const topes: Topes = g
    if (pasaTopeTarea(q.costeEstimado, topes)) {
      return no('gasto-tarea', `Esta tarea costaría unos ${dolares(q.costeEstimado!)} y ${orgMin} deja hasta ${dolares(topes.tarea!)} por tarea.`)
    }
    if (q.gasto) {
      const e = evaluarTopes(q.gasto, topes)
      const cuando = (p: 'dia' | 'mes') => (p === 'dia' ? 'Hoy' : 'Este mes'), por = (p: 'dia' | 'mes') => (p === 'dia' ? 'al día' : 'al mes')
      if (e.estado === 'tope' && e.bloquea) {
        return no(e.periodo === 'dia' ? 'gasto-dia' : 'gasto-mes',
          `${cuando(e.periodo)} ya llevas ${dolares(e.gastado)} de los ${dolares(e.tope)} que ${orgMin} deja ${por(e.periodo)}.`)
      }
      if (e.estado !== 'ok') avisos.push(`Llevas ${dolares(e.gastado)} de ${dolares(e.tope)} ${por(e.periodo)} (${Math.round(Math.min(e.fraccion, 9.99) * 100)} %).`)
    }
  }
  return { permitido: true, avisos }
}

/** ¿Esta clase de herramienta pide permiso siempre, aunque el modo de la tarea la aprobara sola? */
export const debePreguntar = (politica: Politica | null | undefined, clase: string | undefined): boolean =>
  !!politica && !!clase && !!politica.herramientas?.preguntar?.includes(clase as ClaseHerramienta)

/** Las reglas en frases cortas, para enseñarlas tal cual. */
export function resumen(p: Politica | null | undefined): string[] {
  if (!p) return []
  const l: string[] = []
  if (p.proveedores?.permitidos) l.push(`Solo estas IAs: ${enumerar(p.proveedores.permitidos)}.`)
  if (p.proveedores?.vetados?.length) l.push(`Nunca estas IAs: ${enumerar(p.proveedores.vetados)}.`)
  if (p.modelos?.permitidos) l.push(`Solo estos modelos: ${enumerar(p.modelos.permitidos)}.`)
  if (p.modelos?.vetados?.length) l.push(`Nunca estos modelos: ${enumerar(p.modelos.vetados)}.`)
  if (p.datos?.salida === 'locales') l.push('Tu trabajo no sale de este ordenador: solo IAs locales.')
  if (p.datos?.salida === 'lista') l.push(`Tu trabajo solo va a ${enumerar(p.datos.lista ?? [])} o a IAs locales.`)
  if (p.esfuerzoMaximo) l.push(`Esfuerzo hasta «${NOMBRE_NIVEL[p.esfuerzoMaximo]}».`)
  const g = p.gasto
  if (g && (g.personaDia !== undefined || g.personaMes !== undefined || g.tarea !== undefined)) {
    const partes = [g.personaDia !== undefined ? `${dolares(g.personaDia)} al día` : '', g.personaMes !== undefined ? `${dolares(g.personaMes)} al mes` : '',
      g.tarea !== undefined ? `${dolares(g.tarea)} por tarea` : ''].filter(Boolean)
    l.push(`Gasto hasta ${enumerar(partes)}; avisa al ${Math.round(g.aviso * 100)} % y, al llegar, ${g.alLlegar === 'bloquear' ? 'no deja empezar más' : 'solo avisa'}.`)
  }
  if (p.carpetas?.permitidas) l.push(`Solo en estas carpetas: ${enumerar(p.carpetas.permitidas)}.`)
  if (p.carpetas?.vetadas?.length) l.push(`Nunca en: ${enumerar(p.carpetas.vetadas)}.`)
  if (p.herramientas?.preguntar?.length) l.push(`Siempre pregunta antes de ${enumerar(p.herramientas.preguntar.map((c) => ACCION[c]))}.`)
  if (p.herramientas?.vetadas?.length) l.push(`Nunca deja ${enumerar(p.herramientas.vetadas.map((c) => ACCION[c]))}.`)
  l.push(`El registro de lo que se hace se guarda ${p.auditoria?.retencionDias ?? 365} días.`)
  l.push(p.permitirQuitar ? 'Puedes quitar esta política desde Esme.' : 'Esta política no se quita desde Esme: la cambia tu organización.')
  return l
}
