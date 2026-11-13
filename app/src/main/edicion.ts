// Las dos ediciones de la app (docs/superpowers/specs/2026-10-31-esme-dev-y-faro.md §1): la Esme de todos y Esme Dev,
// la cerrada del creador y su equipo, donde se prueba lo nuevo antes de que llegue a los demás. Se instalan una junto a
// la otra, así que cada una tiene lo suyo: carpeta de datos, mente, puerto y canal de versiones. Nada de aquí habla con
// Electron: el proceso principal pasa el nombre de la app y el entorno, y así se puede probar sin abrir ninguna ventana.
import { join } from 'node:path'

export type Edicion = 'esme' | 'esme-dev'

export type DatosEdicion = {
  id: Edicion
  /** Como se llama ante las personas. */
  nombre: string
  /** El título de la ventana (la marca va en minúsculas). */
  titulo: string
  /** El producto del Faro: una versión firmada lleva el suyo y no sirve para la otra edición. */
  producto: Edicion
  /** El canal que escucha nada más instalarla: la normal, el estable; la Dev, el suyo. */
  canal: 'estable' | 'dev'
  /** Dos Esmes abiertas a la vez no pueden pelear por el mismo puerto: cada mente en el suyo. */
  puertoMente: number
  /** El icono de la ventana, de la bandeja y del instalador (en resources/). */
  icono: string
  /** Desde el código, la carpeta de su mente dentro de ~/Daimon/data. */
  menteDesarrollo: string
}

export const EDICIONES: Record<Edicion, DatosEdicion> = {
  esme: { id: 'esme', nombre: 'Esme', titulo: 'esme', producto: 'esme', canal: 'estable', puertoMente: 47321, icono: 'esme.png', menteDesarrollo: 'mente_v2' },
  'esme-dev': { id: 'esme-dev', nombre: 'Esme Dev', titulo: 'esme dev', producto: 'esme-dev', canal: 'dev', puertoMente: 47322, icono: 'esme-dev.png', menteDesarrollo: 'mente_dev' },
}

/**
 * Qué edición es esta. Instalada, lo dice el nombre con el que la empaquetó electron-builder («Esme Dev» o «esme-dev»,
 * de electron-builder.dev.yml): una variable de entorno no puede convertir una Esme instalada en Dev. Desde el código,
 * se elige con ESME_EDICION=esme-dev.
 */
export function edicionDe(o: { nombreApp: string; empaquetada: boolean; env: Record<string, string | undefined> }): Edicion {
  if (o.empaquetada) return o.nombreApp.trim().toLowerCase().replace(/\s+/g, '-') === 'esme-dev' ? 'esme-dev' : 'esme'
  return o.env.ESME_EDICION === 'esme-dev' ? 'esme-dev' : 'esme'
}

/**
 * La carpeta de datos que hay que fijar ANTES de que la app esté lista (app.setPath('userData', …)), o null si la de
 * siempre ya vale. Instalada, cada edición tiene la suya por su nombre. Desde el código, las dos se llamarían igual
 * (daimon-app, el nombre del package.json): la Dev se va a «daimon-app-dev» para no leer jamás el llavero, los
 * ajustes ni el Taller de la Esme de verdad del creador.
 */
export function carpetaDatosDe(edicion: Edicion, o: { empaquetada: boolean; appData: string }): string | null {
  if (edicion !== 'esme-dev' || o.empaquetada) return null
  return join(o.appData, 'daimon-app-dev')
}
