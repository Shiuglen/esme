// El Taller de la plantilla (spec v1, lo que operador más insiste): la persona edita la capa de su plantilla sin tocar código.
// Puro: compone la capa sobre la original en vivo, valida al exportar con las reglas que ya tiene la app (oficio, carácter,
// órdenes y lienzo de partida), bifurca en una plantilla local («Hacerla mía») y vuelve a la original por parte. La capa
// (CapaPlantilla) es más ancha que la del carácter: también cambia las secciones, las órdenes y el lienzo de partida.
import { conCapa, leerCaracter, type CapaCaracter, type CaracterOficio } from './caracter-oficio'
import { leerOficio, type Oficio } from './oficio'
import { problemasDeOrden } from './orden'
import type { PlantillaCasa } from './plantillas-casa'

export const PARTES = ['caracter', 'oficio', 'lienzo'] as const
export type Parte = (typeof PARTES)[number]
export type CapaPlantilla = {
  caracter?: CapaCaracter
  oficio?: { secciones?: Oficio['secciones']; ordenes?: string[]; piel?: string }
  lienzo?: string   // la ruta del `.canvas` de partida
}
/** Por qué no vale un lienzo de partida (vacío si vale): lo decide quien tiene el paquete delante. */
export type ValidaLienzo = (ruta: string) => string[]

export type Efectivo = { oficio: Oficio; caracter: CaracterOficio; lienzo?: string }
/** La plantilla efectiva (original ⊕ capa), para la vista previa en vivo. */
export function componer(base: PlantillaCasa, capa: CapaPlantilla): Efectivo {
  const caracter = conCapa(base.caracter, capa.caracter ?? {})
  const oficio: Oficio = {
    ...(capa.oficio?.piel ?? base.oficio.piel ? { piel: capa.oficio?.piel ?? base.oficio.piel } : {}),
    secciones: capa.oficio?.secciones ?? base.oficio.secciones,
    ordenes: capa.oficio?.ordenes ?? base.oficio.ordenes,
  }
  const lienzo = capa.lienzo ?? base.oficio.secciones.find((s) => s.lienzo)?.lienzo
  return { oficio, caracter, ...(lienzo ? { lienzo } : {}) }
}

/** Vuelve a la original en una parte: la quita de la capa (el resto se queda). */
export function volverParte(capa: CapaPlantilla, parte: Parte): CapaPlantilla {
  const { [parte]: _q, ...resto } = capa
  return resto
}

export type Export = { ok: true; plantilla: PlantillaCasa } | { ok: false; problemas: string[] }
/** La plantilla efectiva como manifiesto completo, validada con las reglas de la app. Si algo no vale, no exporta. */
export function exportarPlantilla(base: PlantillaCasa, capa: CapaPlantilla, validaLienzo: ValidaLienzo): Export {
  const e = componer(base, capa)
  const problemas: string[] = []
  // el oficio, con las reglas del kit (leerOficio)
  problemas.push(...leerOficio(e.oficio).errores)
  // el carácter, con las suyas
  problemas.push(...leerCaracter(e.caracter).errores)
  // cada orden del oficio tiene que ser un comando que lanza una tarea que vale como orden
  for (const id of e.oficio.ordenes) {
    const comando = base.contributes.commands.find((c) => c.id === id)
    const tarea = comando && base.contributes.tasks.find((t) => t.id === comando.task)
    if (!tarea) problemas.push(`la orden «${id}» no es un comando de esta plantilla`)
    else problemas.push(...problemasDeOrden(tarea).map((p) => `la orden «${id}»: ${p}`))
  }
  if (e.lienzo) problemas.push(...validaLienzo(e.lienzo).map((p) => `la pizarra de partida: ${p}`))
  if (problemas.length) return { ok: false, problemas }
  // el manifiesto para publicar es forma del kit: la forma de Esme en la muesca (`personaje`) es una extensión de la app
  // que el kit aún no tiene (falta su clave de carácter), así que no viaja en el paquete hasta que el kit la soporte.
  const { personaje: _p, ...caracter } = e.caracter
  return { ok: true, plantilla: { ...base, oficio: e.oficio, caracter } }
}

const slug = /** la última parte del id de la original, para componer el id local */ (id: string) => id.split('.').slice(-1)[0]
/** «Hacerla mía»: una plantilla local editable (id propio, deriva_de la original y su versión, la capa ya aplicada). */
export function hacerlaMia(base: PlantillaCasa, capa: CapaPlantilla, yo: string): PlantillaCasa & { deriva_de: { id: string; version: string } } {
  const e = componer(base, capa)
  const id = `esme.${yo}.${slug(base.id)}`
  return { ...base, id, oficio: e.oficio, caracter: e.caracter, deriva_de: { id: base.id, version: base.version } }
}

// Lo que puede enseñar una sección, con nombres de persona. Antes el desplegable solo ofrecía las etiquetas que salían de
// las órdenes de la plantilla, así que una sección que ya filtraba por otra (Expedientes en el Despacho) se enseñaba
// como «sin filtro», que era falso. Ahora salen los estados y todas las etiquetas, también las que ya usan las secciones.
export const NOMBRE_ESTADO: Record<string, string> = { 'estado:te-necesita': 'Lo que te necesita', 'estado:en-marcha': 'Lo que está en marcha', 'estado:terminado': 'Lo terminado', 'estado:quieto': 'Lo quieto' }
export function opcionesDeFiltro(etiquetasDeOrdenes: readonly string[], secciones: readonly { filtro?: string }[]): [string, string][] {
  const etiquetas = [...new Set([...etiquetasDeOrdenes, ...secciones.flatMap((x) => (x.filtro?.startsWith('etiqueta:') ? [x.filtro.slice(9)] : []))])]
  return [['', 'Todo'], ...Object.entries(NOMBRE_ESTADO), ...etiquetas.map((t): [string, string] => [`etiqueta:${t}`, `Lo etiquetado #${t}`])]
}
