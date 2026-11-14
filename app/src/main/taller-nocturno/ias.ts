// Con qué IAs puede mejorarse Esme de noche: SOLO las gratis y las de tu ordenador, de lo que tienes conectado ahora.
//
// Es el primer candado contra gastar tu dinero (el segundo lo pone el servicio antes de cada noche; el tercero, la noche
// misma si una tarea dice que costó algo). Lo de tu ordenador va primero: no tiene la cuota de unas 50 peticiones al día
// de un proveedor gratis, y una noche entera da para juzgar un cambio en vez de semanas. Aquí también cuenta lo local que
// encontraste y no dejaste elegir sola a Esme: de noche no le quita el trabajo a nada, y la eliges tú.
import type { ProveedorCatalogo } from '../catalogo/modelsdev'
import { MARCA_GRATIS } from '../motor-propio/modelos'
import { GRATIS } from '../taller/gratis'

export type IaNoche = { id: string; nombre: string; local: boolean }
type Conectada = { id: string; local: boolean; conectada: boolean }

export function iasDeNoche(catalogo: readonly ProveedorCatalogo[], conexiones: readonly Conectada[]): IaNoche[] {
  const porId = new Map(conexiones.map((c) => [c.id, c]))
  const todas = catalogo.flatMap((p) => {
    const c = porId.get(p.id)
    if (!c?.conectada) return []
    return p.modelos.filter((m) => m.herramientas && (c.local || m.gratis || GRATIS.test(m.id))).map((m) => ({
      // el id con la marca de gratis cuando su nombre no lo dice, como en el resto de Esme (modelos.ts): la quita al llamar
      id: `${p.id}/${m.id}${GRATIS.test(m.id) ? '' : MARCA_GRATIS}`,
      nombre: `${m.nombre} · ${p.nombre}${c.local ? ' (en tu ordenador)' : ' (gratis)'}`,
      local: c.local, contexto: m.contexto,
    }))
  })
  return todas.sort((a, b) => Number(b.local) - Number(a.local) || b.contexto - a.contexto).map(({ id, nombre, local }) => ({ id, nombre, local }))
}
