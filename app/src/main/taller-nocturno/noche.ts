// Una noche del taller: Esme prueba una variante de sí misma contra tus tareas y decide si se la queda.
//
// El orden de una noche (lo que hace la Darwin Gödel Machine, a la medida de un portátil y de modelos gratis):
// 1. Si una retadora quedó a medias, se sigue con ella; si no, se elige un padre en el archivo y se le pide una propuesta.
// 2. Se corren las tareas en un orden fijo para esa retadora: primero una criba de vistas, luego las apartadas y al
//    final el resto de vistas. La que manda corre las mismas (y reutiliza lo que ya corrió con la misma IA).
// 3. Al acabar cada tramo se juzga (juzgar.ts): si pierde, se descarta ahí mismo y no se gasta más; solo se promueve
//    tras ganar en lo apartado y en lo demás.
// 4. Si el tope de la noche llega antes, o la IA gratis se queda sin sitio, se guarda lo hecho y se sigue la noche
//    siguiente: los modelos gratis tienen cuota por día y una variante puede tardar muchas noches en juzgarse.
//
// 5. Antes de retar, la que manda tiene que aprobar alguna tarea con la IA de esa noche. Con una IA que no aprueba
//    ninguna, toda variante saldría «no comprueba ninguna» por culpa de la IA y no suya: ahí no hay vara y se dice.
//
// Nunca se gasta dinero: si una corrida dice que costó algo, la noche para ahí y lo dice. Todo lo que toca el mundo
// (correr una tarea, proponer, activar, guardar) llega de fuera: aquí solo se decide.
import type { TareaBanco } from '../banco/banco'
import { actual, azarCon, BASE, deEstaBase, elegirPadre, muestra, type Variante } from './archivo'
import { cuotaAgotada, limiteDeRitmo } from '../taller/fallos'
import { juzgar, type Corrida, type Etapa, type Juicio } from './juzgar'

export const CRIBA = 6          // las vistas con que se criba antes de correr lo demás
export const MAX_INTENTOS = 2   // las veces que se intenta una tarea que la máquina no pudo correr, antes de dejarla…
export const OLVIDO_MS = 7 * 24 * 3_600_000   // …hasta que pasa una semana: lo roto pudo arreglarse
export const MAX_FALLOS = 3     // tantas corridas seguidas sin poder correr, y la noche para: algo está roto
export const CALIBRAR = 2 * CRIBA   // las tareas que la que manda corre en una noche sin aprobar ninguna antes de decir que con esa IA no hay vara

export type Propuesta = { cambios: Record<string, unknown>; huella: string; frase: string }
export type Dependencias = {
  /** Todo lo guardado; aquí solo cuenta lo que se probó contra la configuración de serie de ahora (`huellaBase`). */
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
  resultado: 'promovida' | 'descartada' | 'a-medias' | 'sin-propuesta' | 'repetida' | 'gasto' | 'sin-vara'
  variante?: string
  frase: string
  juicio?: Juicio
  corridas: number
  /** Lo que queda por correr para acabar de juzgar a la retadora (entre las dos), si quedó a medias. */
  pendientes?: number
  /** Por qué quedó a medias: el tope de la noche, la persona que vuelve, la IA sin sitio (o sin red), la máquina que
   *  falla, o tareas que hay que repetir. Quien programa las noches decide con esto si esa misma noche puede seguir. */
  pausa?: Pausa
}
export type Pausa = 'tope' | 'parada' | 'corte' | 'fallos' | 'repetir'

const hash = (s: string): number => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0 }
const copia = (v: Variante): Variante => ({ ...v, cambios: { ...v.cambios }, corridas: [...v.corridas] })
/** Ya no hay que correrla: tiene una corrida que vale con esta IA, o la máquina falló hace poco las veces que se le dan.
 *  Una corrida cortada (la IA sin sitio, la persona que vuelve) no es un fallo de la tarea y no cuenta como intento. */
const tiene = (v: Variante, t: TareaBanco, ia: string, ahora: number): boolean => {
  const suyas = v.corridas.filter((c) => c.tarea === t.id && c.ia === ia)
  return suyas.some((c) => !c.error) || suyas.filter((c) => !c.corte && (c.cuando ?? ahora) > ahora - OLVIDO_MS).length >= MAX_INTENTOS
}
const minuscula = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)
const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** El orden fijo de las tareas para una retadora: la criba, las apartadas y el resto de vistas (lo más exigente antes,
 *  para gastar menos en lo que no va a quedarse). Depende solo de su id, así que una retadora que sigue otra noche corre
 *  lo mismo en el mismo orden. */
export function ordenDeTareas(id: string, tareas: readonly TareaBanco[]): { orden: TareaBanco[]; tramos: { hasta: number; etapa: Etapa }[] } {
  const vistas = tareas.filter((t) => t.grupo === 'vista'), apartadas = tareas.filter((t) => t.grupo === 'apartada')
  const barajadas = muestra(vistas, vistas.length, azarCon(hash(id)))
  const criba = barajadas.slice(0, Math.min(CRIBA, vistas.length))
  const orden = [...criba, ...apartadas, ...barajadas.slice(criba.length)]
  return { orden, tramos: [{ hasta: criba.length, etapa: 'criba' }, { hasta: criba.length + apartadas.length, etapa: 'apartada' }, { hasta: orden.length, etapa: 'todo' }] }
}

export async function unaNoche(d: Dependencias): Promise<Informe> {
  // lo probado contra otra configuración de serie no se compara con lo de ahora: cambió lo que se medía
  let archivo = deEstaBase(d.archivo, d.huellaBase).map(copia)
  const guardar = (v: Variante) => { archivo = [...archivo.filter((x) => x.id !== v.id), v]; d.guardar(v) }
  if (!archivo.some((v) => v.id === BASE)) {
    guardar({ v: 1, id: BASE, padre: null, cambios: {}, huella: d.huellaBase, base: d.huellaBase, frase: 'La configuración de serie', creada: d.ahora(), corridas: [], estado: 'probada' })
  }
  const azar = azarCon(d.semilla)
  let reta = archivo.find((v) => v.estado === 'nueva')
  if (!reta) {
    const padre = elegirPadre(archivo, azar)!
    const p = await d.proponer(padre, archivo)
    if (!p) return { resultado: 'sin-propuesta', frase: 'Esta noche no se me ocurrió ningún cambio que probar.', corridas: 0 }
    const igual = archivo.find((v) => v.huella === p.huella)
    if (igual) return { resultado: 'repetida', variante: igual.id, frase: `Esta noche iba a probar algo que ya probé (${minuscula(igual.frase)}).`, corridas: 0 }
    reta = { v: 1, id: `v${d.ahora().toString(36)}`, padre: padre.id, cambios: p.cambios, huella: p.huella, base: d.huellaBase, frase: p.frase, creada: d.ahora(), corridas: [], estado: 'nueva' }
    guardar(reta)
  }
  let campeona = actual(archivo)!
  const { orden, tramos } = ordenDeTareas(reta.id, d.tareas)
  const cuantas = { vista: d.tareas.filter((t) => t.grupo === 'vista').length, apartada: d.tareas.filter((t) => t.grupo === 'apartada').length }
  const deLaIa = (v: Variante) => v.corridas.filter((c) => c.ia === d.ia)
  const hecha = (v: Variante, t: TareaBanco) => tiene(v, t, d.ia, d.ahora())
  const pendientes = () => orden.reduce((n, t) => n + Number(!hecha(campeona, t)) + Number(!hecha(reta!, t)), 0)
  const aMedias = (pausa: Pausa, frase: string): Informe => ({ resultado: 'a-medias', pausa, variante: reta!.id, corridas, pendientes: pendientes(), frase })
  const cambio = minuscula(reta.frase)
  let corridas = 0, fallos = 0
  // lo que se dice depende de dónde se quedó: probando el cambio, midiendo antes cómo trabaja la que manda, o sin empezar
  const hastaAqui = (pausa: Pausa) => {
    const n = tareasDe(reta!, d.ia)
    return aMedias(pausa, n ? `Esta noche probé en ${n} de tus tareas un cambio (${cambio}); sigo la próxima.`
      : corridas ? `Esta noche medí en ${corridas} de tus tareas cómo trabajo ahora, antes de probar un cambio (${cambio}); sigo la próxima.`
        : `Esta noche no llegué a empezar a probar un cambio (${cambio}); sigo la próxima.`)
  }
  /** Corre una tarea con una de las dos y lo guarda. Devuelve el informe si la noche tiene que parar ahí. */
  const una = async (quien: 'campeona' | 'reta', t: TareaBanco): Promise<Informe | null> => {
    if (corridas >= d.tope.corridas) return hastaAqui('tope')
    if (d.parar?.()) return hastaAqui('parada')
    const c: Corrida = { cuando: d.ahora(), ...(await d.correr(quien === 'reta' ? reta! : campeona, t)) }
    corridas++
    if (quien === 'reta') { reta = { ...reta!, corridas: [...reta!.corridas, c] }; guardar(reta) }
    else { campeona = { ...campeona, corridas: [...campeona.corridas, c] }; guardar(campeona) }
    if (typeof c.usd === 'number' && c.usd > 0) {
      return { resultado: 'gasto', variante: reta!.id, corridas, frase: `Paré esta noche: una tarea costó ${c.usd.toFixed(4).replace('.', ',')} $ y de noche no gasto tu dinero.` }
    }
    if (c.corte) {
      if (d.parar?.()) return hastaAqui('parada')   // la cortó la persona al volver, no la IA
      const tras = `tras ${corridas} ${corridas === 1 ? 'tarea' : 'tareas'}`, motivo = c.error ?? ''
      return aMedias('corte', cuotaAgotada(motivo) || limiteDeRitmo(motivo) ? `Esta noche la IA gratis se quedó sin sitio ${tras}; sigo la próxima.`
        : `Esta noche no pude seguir con la IA gratis ${tras} (${motivo}); sigo la próxima.`)
    }
    fallos = c.error ? fallos + 1 : 0
    return fallos >= MAX_FALLOS ? aMedias('fallos', `Paré esta noche: ${MAX_FALLOS} tareas seguidas no pudieron correr (${c.error}).`) : null
  }
  // Antes de retar: la que manda tiene que aprobar alguna tarea con esta IA (las corre en el orden de la retadora, así
  // que no se gasta ninguna de más). Si no aprueba ninguna, no hay con qué medir y la retadora espera. Cada noche se
  // miden hasta CALIBRAR tareas más, hasta que una pase o no quede ninguna: «0 de 12» puede ser mala suerte con una IA
  // floja; «0 de 30» ya no.
  const medidas = () => deLaIa(campeona).filter((c) => !c.error)
  const comprueba = () => medidas().some((c) => c.pasa)
  let calibradas = 0
  for (const t of orden) {
    if (comprueba() || calibradas >= CALIBRAR) break
    if (hecha(campeona, t)) continue
    const paro = await una('campeona', t)
    if (paro) return paro
    calibradas++
  }
  if (!comprueba()) {
    const n = medidas().length
    return { resultado: 'sin-vara', variante: reta.id, corridas, frase: n
      ? `Con la IA gratis de esta noche no compruebo ninguna de tus tareas (0 de ${n}), así que no puedo saber si un cambio me mejora. Para mejorarme de noche necesito una IA más capaz.`
      : 'Con la IA gratis de esta noche no pude correr ninguna de tus tareas, así que no hay con qué medir un cambio.' }
  }
  for (let i = 0; i < orden.length; i++) {
    const t = orden[i]
    for (const quien of ['campeona', 'reta'] as const) {
      if (hecha(quien === 'reta' ? reta : campeona, t)) continue
      const paro = await una(quien, t)
      if (paro) return paro
    }
    const tramo = tramos.find((x) => x.hasta === i + 1)
    if (!tramo) continue
    let j = juzgar({ actual: deLaIa(campeona), retadora: deLaIa(reta), tareas: cuantas, etapa: tramo.etapa })
    if (j.accion === 'sin-datos') {
      // faltan tareas que la máquina no pudo correr: si aún se pueden repetir, la próxima noche; si no, no hay con qué juzgar
      if (orden.slice(0, i + 1).some((x) => !hecha(campeona, x) || !hecha(reta!, x))) {
        return aMedias('repetir', `Esta noche probé un cambio (${cambio}), pero algunas tareas no pudieron correr; las repito la próxima.`)
      }
      j = { accion: 'descartar', motivo: 'no se pudo medir: demasiadas tareas no pudieron correr' }
    }
    if (j.accion === 'descartar') {
      guardar({ ...reta, estado: 'descartada', motivo: j.motivo })
      return { resultado: 'descartada', variante: reta.id, juicio: j, corridas, frase: `Esta noche probé un cambio (${cambio}) y no me lo quedo: ${j.motivo}.` }
    }
    if (j.accion === 'promover') {
      const promovida: Variante = { ...reta, estado: 'promovida', motivo: j.motivo }
      await d.activar(promovida)
      guardar(promovida)
      return { resultado: 'promovida', variante: reta.id, juicio: j, corridas,
        frase: `Esta noche me he mejorado: ${cambio}. ${mayuscula(j.motivo)}. Si no te convence, se deshace con un gesto.` }
    }
  }
  // un banco sin tareas: no hay con qué juzgar, y la retadora no se queda bloqueando a las siguientes
  const motivo = 'no se pudo medir: no hay tareas con que probarla'
  guardar({ ...reta, estado: 'descartada', motivo })
  return { resultado: 'descartada', variante: reta.id, corridas, frase: `Esta noche probé un cambio (${cambio}) y no me lo quedo: ${motivo}.` }
}

const tareasDe = (v: Variante, ia: string): number => new Set(v.corridas.filter((c) => c.ia === ia && !c.error).map((c) => c.tarea)).size
