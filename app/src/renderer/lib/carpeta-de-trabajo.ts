// La carpeta de trabajo: la carpeta de la persona donde trabajan las tareas que encarga (cada una en su copia aislada:
// nada cambia en la carpeta hasta que la persona aplica los cambios). Es UNA para toda la app: la que elige en Nueva
// tarea es la misma que usa Oficio (la muesca, el primer arranque, la paleta y el Lienzo), y al revés.
// null: cada tarea empieza en una carpeta nueva y vacía.
//
// Se guarda donde siempre la guardó Nueva tarea (localStorage, `esme:taller:carpeta`, en JSON), así que quien ya la
// había elegido la conserva.
import { useCallback, useEffect, useState } from 'react'

export const CLAVE_CARPETA = 'esme:taller:carpeta'
const EVENTO = 'esme:carpeta-de-trabajo'

type Almacen = Pick<Storage, 'getItem' | 'setItem'>
const almacenDeLaVentana = (): Almacen | null => { try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null } }

/** La carpeta guardada, o null. Lo que no sea una ruta (algo roto o de otra versión) cuenta como «carpeta nueva». */
export function leerCarpeta(almacen: Almacen | null = almacenDeLaVentana()): string | null {
  try {
    const v = almacen?.getItem(CLAVE_CARPETA)
    if (v == null) return null
    const c: unknown = JSON.parse(v)
    return typeof c === 'string' && c.trim() ? c : null
  } catch { return null }
}

/** Guarda la carpeta de trabajo y avisa a quien la esté enseñando en esta ventana. */
export function guardarCarpeta(carpeta: string | null, almacen: Almacen | null = almacenDeLaVentana()) {
  try { almacen?.setItem(CLAVE_CARPETA, JSON.stringify(carpeta)) } catch { /* sin almacenamiento: vale para esta sesión */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(EVENTO, { detail: carpeta }))
}

/** El nombre corto de una carpeta, para enseñarlo («web» de «/home/ana/proyectos/web»; «C:» de «C:\»). */
export function nombreDeCarpeta(ruta: string): string {
  return ruta.split(/[\\/]/).filter(Boolean).pop() ?? ruta
}

/** La carpeta de trabajo, al día aunque se cambie en otro sitio de la app (o en otra ventana). */
export function useCarpetaDeTrabajo(): [string | null, (carpeta: string | null) => void] {
  const [carpeta, setCarpeta] = useState<string | null>(() => leerCarpeta())
  useEffect(() => {
    const alCambiar = (e: Event) => setCarpeta((e as CustomEvent<string | null>).detail ?? null)
    const alCambiarFuera = (e: StorageEvent) => { if (e.key === CLAVE_CARPETA) setCarpeta(leerCarpeta()) }
    window.addEventListener(EVENTO, alCambiar)
    window.addEventListener('storage', alCambiarFuera)
    return () => { window.removeEventListener(EVENTO, alCambiar); window.removeEventListener('storage', alCambiarFuera) }
  }, [])
  const cambiar = useCallback((c: string | null) => { setCarpeta(c); guardarCarpeta(c) }, [])
  return [carpeta, cambiar]
}
