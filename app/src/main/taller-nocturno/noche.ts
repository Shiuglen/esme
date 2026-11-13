// Una noche del taller: Esme prueba una variante de sí misma contra tus tareas y decide si se la queda.
//
// El orden de una noche (lo que hace la Darwin Gödel Machine, a la medida de un portátil y de modelos gratis):
// 1. Si una retadora quedó a medias, se sigue con ella; si no, se elige un padre en el archivo y se le pide una propuesta.
// 2. Se corren las tareas en un orden fijo para esa retadora: primero una criba de vistas, luego el resto de vistas y al
//    final las apartadas. La que manda corre las mismas (y reutiliza lo que ya corrió con la misma IA).
// 3. Al acabar cada tramo se juzga (juzgar.ts): si pierde, se descarta ahí mismo y no se gasta más; solo se promueve
//    tras ganar en lo apartado.
// 4. Si el tope de la noche llega antes, se guarda lo hecho y se sigue la noche siguiente: los modelos gratis tienen
//    cuota por día y una variante puede tardar varias noches en juzgarse.
//
// Nunca se gasta dinero: si una corrida dice que costó algo, la noche para ahí y lo dice. Todo lo que toca el mundo
// (correr una tarea, proponer, activar, guardar) llega de fuera: aquí solo se decide.
import type { TareaBanco } from '../banco/banco'
import { actual, azarCon, BASE, elegirPadre, muestra, type Variante } from './archivo'
import { juzgar, type Corrida, type Juicio } from './juzgar'

export const CRIBA = 6   // las vistas con que se criba antes de correr el resto

export type Propuesta = { cambios: Record<string, unknown>; huella: string; frase: string }
export type Dependencias = {
  archivo: readonly Variante[]
  tareas: readonly TareaBanco[]
  /** La IA de la noche (proveedor/modelo), gratis o local. */
  ia: string
  /** La huella de la configuración de serie (la base del genoma). */
  huellaBase: string
  proponer: (padre: Variante, archivo: readonly Variante[]) => Promise<Propuesta | null>
  correr: (variante: Variante, tarea: TareaBanco) => Promise<Corrida>
  activar: (variante: Variante) => Promise<void>
  guardar: (variante: Variante) => void
  ahora: () => number
  semilla: number
  /** Cuántas tareas como mucho corre la noche (entre las dos), y si hay que parar ya (la persona volvió, se acaba la noche…). */
  tope: { corridas: number }
  parar?: () => boolean
}

export type Informe = {
  resultado: 'promovida' | 'descartada' | 'a-medias' | 'sin-propuesta' | 'repetida' | 'gasto'
  variante?: string
  frase: string
  juicio?: Juicio
  corridas: number
}

const hash = (s: string): number => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0 }
const copia = (v: Variante): Variante => ({ ...v, cambios: { ...v.cambios }, corridas: [...v.corridas] })
const tiene = (v: Variante, t: TareaBanco, ia: string): boolean => v.corridas.some((c) => c.tarea === t.id && c.ia === ia && !c.error)

/** El orden fijo de las tareas para una retadora: la criba, el resto de vistas y las apartadas. Depende solo de su id,
 *  así que una retadora que sigue otra noche corre lo mismo en el mismo orden. */
export function ordenDeTareas(id: string, tareas: readonly TareaBanco[]): { orden: TareaBanco[]; tramos: number[] } {
  const vistas = tareas.filter((t) => t.grupo === 'vista'), apartadas = tareas.filter((t) => t.grupo === 'apartada')
  const barajadas = muestra(vistas, vistas.length, azarCon(hash(id)))
  const criba = barajadas.slice(0, Math.min(CRIBA, vistas.length))
  const orden = [...criba, ...barajadas.slice(criba.length), ...apartadas]
  return { orden, tramos: [criba.length, vistas.length, vistas.length + apartadas.length] }
}

export async function unaNoche(d: Dependencias): Promise<Informe> {
  let archivo = d.archivo.map(copia)
  const guardar = (v: Variante) => { archivo = [...archivo.filter((x) => x.id !== v.id), v]; d.guardar(v) }
  if (!archivo.some((v) => v.id === BASE)) {
    guardar({ v: 1, id: BASE, padre: null, cambios: {}, huella: d.huellaBase, frase: 'La configuración de serie', creada: d.ahora(), corridas: [], estado: 'probada' })
  }
  const azar = azarCon(d.semilla)
  let reta = archivo.find((v) => v.estado === 'nueva')
  if (!reta) {
    const padre = elegirPadre(archivo, azar)!
    const p = await d.proponer(padre, archivo)
    if (!p) return { resultado: 'sin-propuesta', frase: 'Esta noche no se me ocurrió ningún cambio que probar.', corridas: 0 }
    const igual = archivo.find((v) => v.huella === p.huella)
    if (igual) return { resultado: 'repetida', variante: igual.id, frase: `Esta noche iba a probar algo que ya probé (${igual.frase}).`, corridas: 0 }
    reta = { v: 1, id: `v${d.ahora().toString(36)}`, padre: padre.id, cambios: p.cambios, huella: p.huella, frase: p.frase, creada: d.ahora(), corridas: [], estado: 'nueva' }
    guardar(reta)
  }
  const campeona = actual(archivo)!
  const { orden, tramos } = ordenDeTareas(reta.id, d.tareas)
  const cuantas = (n: number) => ({ vista: Math.min(n, tramos[1]), apartada: Math.max(0, n - tramos[1]) })
  let corridas = 0
  for (let i = 0; i < orden.length; i++) {
    const t = orden[i]
    for (const quien of [campeona, reta]) {
      if (tiene(quien, t, d.ia)) continue
      if (corridas >= d.tope.corridas || d.parar?.()) {
        return { resultado: 'a-medias', variante: reta.id, corridas,
          frase: `Esta noche probé en ${tareasDe(reta, d.ia)} de tus tareas un cambio (${reta.frase.toLowerCase()}); sigo la próxima.` }
      }
      const c = await d.correr(quien, t)
      corridas++
      const otra = { ...(quien.id === reta.id ? reta : campeona), corridas: [...quien.corridas, c] }
      if (quien.id === reta.id) reta = otra; else Object.assign(campeona, otra)
      guardar(otra)
      if (typeof c.usd === 'number' && c.usd > 0) {
        return { resultado: 'gasto', variante: reta.id, corridas, frase: `Paré el taller de esta noche: una tarea costó ${c.usd.toFixed(4)} $ y el taller no gasta tu dinero.` }
      }
    }
    if (!tramos.includes(i + 1)) continue
    const j = juzgar({ actual: campeona.corridas.filter((c) => c.ia === d.ia), retadora: reta.corridas.filter((c) => c.ia === d.ia), tareas: cuantas(i + 1) })
    if (j.accion === 'descartar') {
      guardar({ ...reta, estado: 'descartada', motivo: j.motivo })
      return { resultado: 'descartada', variante: reta.id, juicio: j, corridas, frase: `Esta noche probé un cambio (${reta.frase.toLowerCase()}) y no me lo quedo: ${j.motivo}.` }
    }
    if (j.accion === 'promover') {
      const promovida: Variante = { ...reta, estado: 'promovida', motivo: j.motivo }
      await d.activar(promovida)
      guardar(promovida)
      return { resultado: 'promovida', variante: reta.id, juicio: j, corridas,
        frase: `Esta noche me he mejorado: ${reta.frase.toLowerCase()}. En tus tareas apartadas ${j.motivo}. Si no te convence, se deshace con un gesto.` }
    }
  }
  return { resultado: 'a-medias', variante: reta.id, corridas, frase: `Esta noche probé un cambio (${reta.frase.toLowerCase()}), pero con lo corrido aún no se puede juzgar.` }
}

const tareasDe = (v: Variante, ia: string): number => new Set(v.corridas.filter((c) => c.ia === ia && !c.error).map((c) => c.tarea)).size
