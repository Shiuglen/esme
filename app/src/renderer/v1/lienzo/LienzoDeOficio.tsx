// El Lienzo dentro de Oficio: cada plantilla tiene el suyo, guardado en local (almacen.ts). Los flujos lanzan tareas
// reales del Taller con la etiqueta «lienzo», y la conexión recuerda su tarea para enseñar su estado.
import { useMemo } from 'react'
import type { TareaTaller } from '../../lib/bridge'
import { claveDe, lienzoGuardado, textoDeLienzo } from './almacen'
import { VistaLienzo } from './VistaLienzo'

const leer = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
const guardar = (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* sin almacén (ventana privada): se trabaja igual, sin guardar */ } }

export function LienzoDeOficio(p: { plantilla: string; tareas: TareaTaller[]; onLanzar(encargo: string, etiquetas: string[]): Promise<string | null>; onAbrirTarea(id: string): void }) {
  const clave = claveDe(p.plantilla)
  const inicial = useMemo(() => lienzoGuardado(leer(clave)), [clave])
  return <VistaLienzo key={clave} inicial={inicial} onGuardar={(l) => guardar(clave, textoDeLienzo(l))} tareas={p.tareas} onLanzar={p.onLanzar} onAbrirTarea={p.onAbrirTarea} />
}
