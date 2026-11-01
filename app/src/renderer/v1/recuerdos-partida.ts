// Los recuerdos de partida de una plantilla: lo que su oficio ya sabe, que entra en TU mente cuando aceptas su candado
// («Usar»/«Instalar»/«Quedármela»), y se va cuando quitas la plantilla. Puro y con la mente como una costura: en la app
// será el cerebro (`bridge.mente`); en las pruebas, una mente simulada. La forma espeja la del kit (recuerdos.ts →
// `recuerdosDePartida`): cada recuerdo con su `clave` «<plantilla>/<id>», su `kind` para la mente y su procedencia.
//
// DETRÁS DE LA COSTURA hasta el kit v0.2.0: cuando el kit publique su candado (con la huella de la raíz y `recuerdosDePartida`),
// la procedencia saldrá del candado que la persona aceptó, no de la plantilla a secas; aquí ya está todo lo demás listo.
import type { PlantillaCasa, RecuerdoPlantilla } from './plantillas-casa'

/** Cómo se dice cada tipo en la mente (igual que el kit: `remember`). */
export const TIPO_EN_LA_MENTE = { nota: 'note', decision: 'decision', preferencia: 'preference' } as const
export type TipoRecuerdo = keyof typeof TIPO_EN_LA_MENTE

export type Procedencia = { plantilla: string; version: string }
export type RecuerdoParaMente = { id: string; clave: string; texto: string; tipo: TipoRecuerdo; kind: (typeof TIPO_EN_LA_MENTE)[TipoRecuerdo]; procedencia: Procedencia }

/** Los recuerdos de una plantilla, listos para la mente, con su procedencia. */
export function recuerdosDePartida(p: PlantillaCasa): RecuerdoParaMente[] {
  const procedencia: Procedencia = { plantilla: p.id, version: p.version }
  return (p.recuerdos ?? []).map((r: RecuerdoPlantilla) => {
    const tipo = r.tipo ?? 'nota'
    return { id: r.id, clave: `${p.id}/${r.id}`, texto: r.texto, tipo, kind: TIPO_EN_LA_MENTE[tipo], procedencia: { ...procedencia } }
  })
}

/** La mente, como costura: escribir un recuerdo (por su clave: si existe, se actualiza) y olvidar los de un prefijo. */
export type MenteCostura = {
  escribir(r: RecuerdoParaMente): Promise<void> | void
  olvidarPorPrefijo(prefijo: string): Promise<void> | void
}

/** Al aceptar el candado de una plantilla: escribe sus recuerdos en la mente. Devuelve cuántos. */
export async function aceptarCandado(p: PlantillaCasa, mente: MenteCostura): Promise<number> {
  const rs = recuerdosDePartida(p)
  for (const r of rs) await mente.escribir(r)
  return rs.length
}

/** Al quitar la plantilla: olvida solo sus recuerdos (los de su prefijo «<plantilla>/»), no los de otra. */
export async function quitarRecuerdos(p: { id: string }, mente: MenteCostura): Promise<void> {
  await mente.olvidarPorPrefijo(`${p.id}/`)
}
