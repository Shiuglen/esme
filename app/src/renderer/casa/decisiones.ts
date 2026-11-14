// «Te necesita» con teclado (etapa 4, 13-nov). Lo que más se repite en un día con varias IAs es decirles que sí o que no,
// y hasta ahora se avisaba en tres sitios (el lateral, la muesca y la partitura) sin poder decidir en ninguno. Aquí cada
// cosa que te necesita se vuelve una decisión que se toma sin abrir nada: qué quiere hacer y sobre qué (la orden o el
// fichero de verdad), cuánto riesgo tiene, y sus acciones con su tecla. La fricción va con el riesgo: lo peligroso no se
// permite con ↵ (hace falta ⇧↵) y no se puede permitir «siempre» con una tecla. Puro: aquí no se pinta nada.
import type { TareaTaller } from '../lib/bridge'
import { cuotaAgotada, denegadoPorTi, motorSinSalida, SIN_SALIDA_MS } from '../../main/taller/fallos'
import { proveedorDe } from '../../main/motores/proveedor-persona'
import { nombreIA } from '../lib/nombre-ia'
import { opcionesDePermiso } from '../taller/permiso'
import { MAX_CAIDAS } from '../../main/fondo/retomar'
import { cortadaQueEspera } from '../v1/asuntos'

export type Riesgo = 'lee' | 'cambia' | 'ejecuta' | 'red' | 'peligro' | 'pide'
/** La tecla de una acción: `key` como la da el navegador (en minúscula si es una letra), y cómo se enseña. */
export type Tecla = { key: string; shift?: true; ver: string }
export type Accion =
  | { tipo: 'permiso'; opcion: string; clase: 'permitir' | 'siempre' | 'no' | 'nunca'; etiqueta: string; pista: string; principal: boolean; tecla: Tecla | null }
  | { tipo: 'seguir-con'; motor: string; ia: string; etiqueta: string; principal: boolean; tecla: Tecla | null }
  | { tipo: 'abrir'; etiqueta: string; principal: boolean; tecla: Tecla | null }
  /** Lo que se cortó a medias: seguir donde iba, o dejarla parada (ya no te espera). */
  | { tipo: 'retomar'; etiqueta: string; principal: boolean; tecla: Tecla | null }
  | { tipo: 'dejar'; etiqueta: string; principal: boolean; tecla: Tecla | null }
  /** Lo que choca en tu memoria: cuál de los dos vale (`elegir` ese hecho) o que valen los dos (`ambos`). */
  | AccionDeHecho
export type AccionDeHecho = { tipo: 'hecho'; n: number; accion: 'elegir' | 'ambos'; etiqueta: string; principal: boolean; tecla: Tecla | null }
/** Un lado de lo que choca: lo que dice, quién lo dijo y cuándo, y cómo quedarte con él. */
export type Lado = { texto: string; quien: string; elegir: AccionDeHecho }
export type Decision = {
  /** Cambia con cada permiso nuevo de la misma tarea: lo ya decidido no vuelve a salir mientras la tarea se pone al día. */
  clave: string; tarea: string; titulo: string; ia: { id: string; nombre: string }
  /** Desde cuándo espera. */
  desde: number
  clase: 'permiso' | 'fallo' | 'espera' | 'corte' | 'memoria'
  /** Lo que quiere hacer, en una frase que acaba donde empieza el objeto («Quiere ejecutar», «Se quedó sin cuota»). */
  verbo: string
  /** Sobre qué: la orden, el fichero o la dirección (en letra de código si `codigo`), o el motivo de un fallo. */
  objeto: string | null; codigo: boolean
  riesgo: Riesgo; explica: string
  acciones: Accion[]
  /** Lo que choca en tu memoria, los dos lados a la vista (casa/decision-memoria.ts). */
  lados?: Lado[]
}
/** Una IA a la que se le puede pasar el trabajo: su motor, su proveedor y cómo se llama. */
export type IAPosible = { motor: string; proveedor: string; nombre: string }

const ENTER: Tecla = { key: 'Enter', ver: '↵' }
const SHIFT_ENTER: Tecla = { key: 'Enter', shift: true, ver: '⇧↵' }
const ABRIR: Tecla = { key: 'o', ver: 'O' }
const NO: Tecla = { key: 'n', ver: 'N' }

// Lo que puede borrar, publicar o salir de la copia: se permite a propósito, nunca de un ↵ por inercia.
const PELIGRO = /\brm\s+(?:-\w+\s+)*-\w*[rf]|\bsudo\b|\bgit\s+push\b|\bgit\s+reset\s+--hard|\bgit\s+clean\s+-\w*f|\b(?:curl|wget)\b[^|]*\|\s*(?:ba|z)?sh\b|\bchmod\s+(?:-R\s+)?777|\bmkfs|\bdd\s+if=|>\s*\/dev\/(?:sd|nvme|disk)|\bnpm\s+publish\b|\bshutdown\b|\breboot\b|\bdrop\s+(?:table|database)\b/i
// Lo que suele guardar claves: leerlo ya es un riesgo.
const SECRETOS = /(?:^|[/\\~])\.(?:ssh|gnupg|aws|env\b|netrc|npmrc|pypirc)|id_(?:rsa|ed25519)|credentials|\.pem\b|keychain|secrets?\b/i

const HERRAMIENTA: Record<string, Riesgo> = {
  bash: 'ejecuta', shell: 'ejecuta', run: 'ejecuta', execute: 'ejecuta', terminal: 'ejecuta',
  edit: 'cambia', multiedit: 'cambia', write: 'cambia', notebookedit: 'cambia', delete: 'cambia', move: 'cambia',
  read: 'lee', glob: 'lee', grep: 'lee', ls: 'lee', search: 'lee',
  webfetch: 'red', websearch: 'red', fetch: 'red',
}
const CLASE: Record<string, Riesgo> = { read: 'lee', search: 'lee', edit: 'cambia', delete: 'cambia', move: 'cambia', execute: 'ejecuta', fetch: 'red' }
// Sin herramienta ni clase, el verbo con que empieza la frase (como la escriben los programas, en español o en inglés).
const VERBO_FRASE: [RegExp, Riesgo][] = [
  [/^(?:guardar|escribir|crear|editar|modificar|cambiar|borrar|eliminar|mover|renombrar|anadir|actualizar|sobrescribir|aplicar|write|edit|create|delete|remove|update|save|modify|rename|move|apply)\b/, 'cambia'],
  [/^(?:ejecutar|correr|lanzar|instalar|compilar|arrancar|probar|run|execute|install|build|start|launch|test)\b/, 'ejecuta'],
  [/^(?:leer|mirar|ver|listar|revisar|consultar|abrir|read|view|list|open|inspect)\b/, 'lee'],
  [/^(?:descargar|navegar|visitar|buscar en internet|buscar en la web|subir|enviar|download|fetch|browse|visit|upload|send)\b/, 'red'],
]
const sinAcentos = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
function riesgoDeFrase(frase: string | null): Riesgo | null {
  if (!frase) return null
  const f = sinAcentos(frase.trim())
  return VERBO_FRASE.find(([re]) => re.test(f))?.[1] ?? null
}
const VERBO: Record<Riesgo, string> = { lee: 'Quiere leer', cambia: 'Quiere cambiar', ejecuta: 'Quiere ejecutar', red: 'Quiere abrir', peligro: 'Quiere ejecutar', pide: 'Pide permiso para' }

/** El título de un permiso partido en lo que quiere hacer y sobre qué. Entiende `orden` entre comillas invertidas,
 *  «Herramienta: objeto» (como lo mandan los programas) y una frase que acaba en una ruta («Guardar el borrador en x/y.docx»). */
export function objetoDe(titulo: string): { herramienta: string | null; frase: string | null; objeto: string; codigo: boolean } {
  const t = titulo.split(' · el modelo dice')[0].trim()
  const comillas = /^(.*?)`([^`]+)`(.*)$/.exec(t)
  if (comillas) {
    const antes = comillas[1].replace(/[:\s]+$/, '').trim()
    const h = /^[A-Za-z][\w-]{0,23}$/.test(antes) ? antes : null
    return { herramienta: h, frase: h || !antes ? null : antes, objeto: comillas[2].trim(), codigo: true }
  }
  const dos = /^([A-Za-z][\w-]{0,23}):\s+(.+)$/.exec(t)
  if (dos) return { herramienta: dos[1], frase: null, objeto: dos[2].trim(), codigo: true }
  const ruta = /^(.*\S)\s+((?:~|\.{0,2}\/|[\w@.-]+\/|[a-z][a-z+.-]*:\/\/)[^\s]*|[\w@-][\w@.-]*\.[a-z0-9]{1,6})$/i.exec(t)
  if (ruta && ruta[1].split(/\s+/).length <= 8) return { herramienta: null, frase: ruta[1], objeto: ruta[2], codigo: true }
  return { herramienta: null, frase: t, objeto: '', codigo: false }
}

/** Cuánto riesgo tiene un permiso y qué significa, en una frase. Fuera de su copia o tocando claves, es peligroso. */
export function riesgoDe(permiso: { titulo: string; clase?: string }, copia: { ruta?: string } | null): { riesgo: Riesgo; explica: string } {
  const o = objetoDe(permiso.titulo)
  const base: Riesgo = (permiso.clase && CLASE[permiso.clase]) || (o.herramienta && HERRAMIENTA[o.herramienta.toLowerCase()]) || riesgoDeFrase(o.frase) || 'pide'
  const absoluta = /^(?:~|\/)/.test(o.objeto)
  const fuera = absoluta && base !== 'red' && (!copia?.ruta || !o.objeto.startsWith(copia.ruta))
  if (PELIGRO.test(o.objeto) || PELIGRO.test(o.frase ?? '')) return { riesgo: 'peligro', explica: 'Puede borrar o publicar algo que no se deshace: léela antes. Para permitirla, ⇧↵.' }
  if (SECRETOS.test(o.objeto)) return { riesgo: 'peligro', explica: 'Toca un sitio donde suele haber claves: léelo antes. Para permitirlo, ⇧↵.' }
  if (fuera && base !== 'lee') return { riesgo: 'peligro', explica: 'Es fuera de su copia, en tu ordenador: léelo antes. Para permitirlo, ⇧↵.' }
  const enCopia = !!copia
  const explica: Record<Riesgo, string> = {
    lee: fuera ? 'Solo lee, pero fuera de su copia.' : 'Solo lee: no cambia nada.',
    cambia: enCopia ? 'Cambia su copia: tu carpeta no cambia hasta que apliques.' : 'Cambia ficheros de su carpeta.',
    ejecuta: enCopia ? 'Ejecuta una orden dentro de su copia.' : 'Ejecuta una orden en su carpeta.',
    red: 'Sale a internet.', peligro: '', pide: 'Pide tu permiso para seguir.',
  }
  return { riesgo: base, explica: explica[base] }
}

/** Lo que el programa dice que quiere hacer, dicho por Esme: «Quiere guardar el borrador en», «Quiere ejecutar». */
function verboDe(permiso: { titulo: string; clase?: string }, riesgo: Riesgo): string {
  const o = objetoDe(permiso.titulo)
  if (o.frase && o.codigo) return `Quiere ${o.frase.charAt(0).toLowerCase()}${o.frase.slice(1)}`
  if (!o.objeto) return 'Pide permiso para'
  const base = (permiso.clase && CLASE[permiso.clase]) || (o.herramienta && HERRAMIENTA[o.herramienta.toLowerCase()]) || riesgo
  return VERBO[base]
}

const CLASE_PERMISO = { allow_once: 'permitir', allow_always: 'siempre', reject_once: 'no', reject_always: 'nunca' } as const
const ETIQUETA = { permitir: 'Permitir', siempre: 'Siempre', no: 'No', nunca: 'Nunca' } as const

/** La decisión de una tarea, o null si no te necesita. `ias`: a quién se le puede pasar el trabajo si su IA no pudo seguir;
 *  `fuera`: los motores que se quedaron sin salida hace poco (no se proponen). */
export function decisionDe(t: TareaTaller, ias: readonly IAPosible[] = [], fuera: ReadonlySet<string> = new Set()): Decision | null {
  const prov = proveedorDe(t.motor, t.modelo, t.motorNombre)
  const ia = { id: prov.id, nombre: nombreIA(t) }
  const base = { tarea: t.id, titulo: t.titulo, ia }
  if (t.estado === 'esperando' && t.permiso) {
    const { riesgo, explica } = riesgoDe(t.permiso, t.copia ? { ruta: t.copia.ruta } : null)
    const o = objetoDe(t.permiso.titulo)
    const peligro = riesgo === 'peligro'
    const acciones: Accion[] = opcionesDePermiso(t.permiso.opciones).flatMap((x): Accion[] => {
      const clase = CLASE_PERMISO[x.tipo as keyof typeof CLASE_PERMISO]
      if (!clase) return []
      const tecla = clase === 'permitir' ? (peligro ? SHIFT_ENTER : ENTER) : clase === 'siempre' ? (peligro ? null : { key: 's', ver: 'S' }) : clase === 'no' ? { key: 'n', ver: 'N' } : null
      return [{ tipo: 'permiso', opcion: x.id, clase, etiqueta: ETIQUETA[clase], pista: x.pista, principal: clase === 'permitir', tecla }]
    })
    return { ...base, clave: `${t.id}:${t.permiso.titulo}`, desde: Math.max(t.inicio, t.actividadMs || 0), clase: 'permiso',
      verbo: verboDe(t.permiso, riesgo), objeto: o.objeto || o.frase, codigo: o.codigo && !!o.objeto, riesgo, explica,
      acciones: [...acciones, { tipo: 'abrir', etiqueta: 'Abrir', principal: false, tecla: ABRIR }] }
  }
  if (t.estado === 'esperando') {
    return { ...base, clave: `${t.id}:espera`, desde: Math.max(t.inicio, t.actividadMs || 0), clase: 'espera', verbo: 'Espera tu respuesta', objeto: null, codigo: false,
      riesgo: 'pide', explica: 'Contéstale en su hoja y sigue.', acciones: [{ tipo: 'abrir', etiqueta: 'Contestar', principal: true, tecla: ENTER }] }
  }
  if (t.estado === 'error' && !t.relevoA) {
    const error = t.error ?? 'No dijo por qué.'
    const tuyo = denegadoPorTi(error)
    const otra = tuyo ? undefined : ias.find((x) => x.proveedor !== prov.id && x.motor !== t.motor && !fuera.has(x.motor))
    const cambios = t.cambios?.ficheros ?? 0
    const lleva = cambios ? `con ${cambios === 1 ? 'el fichero' : `los ${cambios} ficheros`} que cambió` : 'con lo que hizo'
    const verbo = tuyo ? 'Se paró porque le dijiste que no' : cuotaAgotada(error) ? 'Se quedó sin cuota' : motorSinSalida(error) ? 'Necesita que entres en su cuenta' : 'No pudo seguir'
    const acciones: Accion[] = otra
      ? [{ tipo: 'seguir-con', motor: otra.motor, ia: otra.nombre, etiqueta: `Sigue con ${otra.nombre}`, principal: true, tecla: ENTER }, { tipo: 'abrir', etiqueta: 'Abrir', principal: false, tecla: ABRIR }]
      : [{ tipo: 'abrir', etiqueta: tuyo ? 'Revisar lo que hizo' : 'Abrir', principal: true, tecla: ENTER }]
    return { ...base, clave: `${t.id}:error`, desde: t.fin ?? t.inicio, clase: 'fallo', verbo, objeto: tuyo ? null : error, codigo: false, riesgo: 'pide',
      explica: otra ? `${otra.nombre} sigue donde lo dejó, ${lleva}; no empieza de cero.` : tuyo ? 'Contéstale para que siga, o revisa lo que hizo.' : 'Ábrela para ver qué pasó.', acciones }
  }
  if (cortadaQueEspera(t) && t.cortada) {
    // estaba en marcha cuando Esme se cerró, se cayó o el ordenador se apagó, y no siguió sola (main/fondo/retomar.ts)
    const c = t.cortada
    const que = c.por === 'apagado' ? 'El ordenador se apagó' : c.por === 'cierre' ? 'Esme se cerró' : 'Esme se cerró de golpe'
    // a la segunda caída con ella en marcha puede ser ella la que tumba a Esme: se mira antes, y retomarla no sale de un ↵
    // por inercia. Las caídas se suman entre cortes (aunque el último fuera un cierre limpio), como en fondo/retomar.ts
    const mirar = c.caidas >= MAX_CAIDAS
    const dejar: Accion = { tipo: 'dejar', etiqueta: 'Dejarla parada', principal: false, tecla: NO }
    return { ...base, clave: `${t.id}:corte:${c.cuando}`, desde: c.cuando, clase: 'corte', verbo: 'Se cortó a medias', objeto: null, codigo: false, riesgo: 'pide',
      explica: mirar ? `Esme se cerró de golpe ${c.caidas} veces con ella en marcha: puede ser ella. Mírala antes de retomarla.` : `${que} con ella en marcha. Si la retomas, sigue donde iba, con lo que ya había hecho.`,
      acciones: mirar
        ? [{ tipo: 'abrir', etiqueta: 'Mirarla', principal: true, tecla: ENTER }, { tipo: 'retomar', etiqueta: 'Retomar', principal: false, tecla: { key: 'r', ver: 'R' } }, dejar]
        : [{ tipo: 'retomar', etiqueta: 'Retomar', principal: true, tecla: ENTER }, dejar, { tipo: 'abrir', etiqueta: 'Abrir', principal: false, tecla: ABRIR }] }
  }
  return null
}

/** Una decisión en una línea, para las que esperan detrás: qué quiere y sobre qué; si falló, qué le pasó y qué propone
 *  Esme (el error en crudo, a menudo en inglés, se queda en su hoja). */
export function lineaDe(d: Decision): string {
  const v = `${d.verbo.charAt(0).toLowerCase()}${d.verbo.slice(1)}`
  if (d.clase === 'fallo') {
    const p = d.acciones.find((a) => a.principal && a.tipo === 'seguir-con')
    return p ? `${v}; ${p.etiqueta.charAt(0).toLowerCase()}${p.etiqueta.slice(1)}` : v
  }
  return d.objeto ? `${v} ${d.codigo ? d.objeto : `«${d.objeto}»`}` : v
}

/** La misma decisión dentro de su hoja: ya la estás mirando, así que «abrir» sobra. Si abrirla era lo principal (mirarla
 *  antes de retomarla), lo pasa a ser la siguiente, con su propia tecla: la fricción se queda. Lo que solo se abría se
 *  queda sin botones, porque en la hoja se contesta escribiendo. */
export function enSuHoja(d: Decision): Decision {
  const acciones = d.acciones.filter((a) => a.tipo !== 'abrir')
  const sinPrincipal = acciones.length > 0 && !acciones.some((a) => a.principal)
  return { ...d, acciones: sinPrincipal ? acciones.map((a, i) => (i === 0 ? { ...a, principal: true } : a)) : acciones }
}

/** Los motores que se quedaron sin salida hace poco (cuota o cuenta): no se les pasa trabajo. */
export function fueraDeJuego(tareas: readonly TareaTaller[], ahora: number): Set<string> {
  return new Set(tareas.filter((t) => t.estado === 'error' && t.error && motorSinSalida(t.error) && ahora - (t.fin ?? t.inicio) < SIN_SALIDA_MS).map((t) => t.motor))
}

/** La bandeja: primero los permisos (paran a una IA que trabaja), luego lo que espera respuesta, lo que falló, lo que se
 *  cortó a medias y lo que choca en tu memoria (`otras`, de casa/decision-memoria.ts: no para a nadie); dentro, lo que más
 *  lleva esperando. */
export function decisionesDe(tareas: readonly TareaTaller[], ias: readonly IAPosible[] = [], ahora = Date.now(), otras: readonly Decision[] = []): Decision[] {
  const fuera = fueraDeJuego(tareas, ahora)
  const orden = { permiso: 0, espera: 1, fallo: 2, corte: 3, memoria: 4 }
  return [...tareas.flatMap((t) => { const d = decisionDe(t, ias, fuera); return d ? [d] : [] }), ...otras]
    .sort((a, b) => orden[a.clase] - orden[b.clase] || a.desde - b.desde)
}

/** Una pulsación: la tecla, si va con mayúsculas, si va con ⌘/Ctrl/Alt, y si el foco está en un control (un botón, un
 *  enlace o un menú), donde ↵ ya es suyo. */
export type Pulsacion = { key: string; shift: boolean; mod: boolean; enControl: boolean }
export type Respuesta = { tipo: 'accion'; accion: Accion } | { tipo: 'mover'; paso: 1 | -1 } | { tipo: 'aviso'; texto: string } | null

/** Qué hace una tecla con la decisión de delante: J y K mueven, ↵ la principal (⇧↵ si es peligrosa), S siempre, N no y
 *  O (o →) la abre. Con ⌘, Ctrl o Alt no hace nada: esos atajos son de la app. */
export function teclaDe(p: Pulsacion, d: Decision | undefined): Respuesta {
  if (p.mod || !d || !p.key) return null   // sin tecla: el autorrelleno del navegador manda pulsaciones así
  const k = p.key.length === 1 ? p.key.toLowerCase() : p.key
  if (k === 'j') return { tipo: 'mover', paso: 1 }
  if (k === 'k') return { tipo: 'mover', paso: -1 }
  if (k === 'Enter') {
    if (p.enControl) return null
    // lo que choca en tu memoria se decide leyendo los dos lados: qué es verdad no sale de un ↵ por inercia
    if (d.lados) return { tipo: 'aviso', texto: `Elige cuál vale: pulsa ${d.lados.map((l) => l.elegir.tecla?.ver).join(' o ')}.` }
    const a = d.acciones.find((x) => x.tecla?.key === 'Enter' && (!x.tecla.shift || p.shift))
    if (a) return { tipo: 'accion', accion: a }
    if (d.acciones.some((x) => x.tecla?.shift)) return { tipo: 'aviso', texto: 'Es peligrosa: para permitirla, ⇧↵.' }
    // lo principal pide otra tecla a propósito (mirarla antes de retomarla): ↵ lo recuerda en vez de no hacer nada
    const otra = d.acciones.find((x) => x.principal && x.tecla)
    return otra?.tecla ? { tipo: 'aviso', texto: `Para ${otra.etiqueta.toLowerCase()}, pulsa ${otra.tecla.ver}.` } : null
  }
  const a = d.acciones.find((x) => x.tecla?.key === k || (k === 'ArrowRight' && x.tipo === 'abrir'))
  return a ? { tipo: 'accion', accion: a } : null
}

/** ¿El foco está en algo que escribe? Ahí las letras son texto, no atajos. */
export function escribe(el: Element | null): boolean {
  if (!el) return false
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el as HTMLElement).isContentEditable === true
}
/** ¿El foco está en un control donde ↵ ya hace algo? */
export function enControl(el: Element | null): boolean {
  if (!el) return false
  return el.tagName === 'BUTTON' || el.tagName === 'A' || /^(?:menuitem|option|button|tab|link|checkbox|radio|switch)/.test(el.getAttribute('role') ?? '')
}
