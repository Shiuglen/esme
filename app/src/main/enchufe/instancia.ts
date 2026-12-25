// El enchufe de la app: el servicio con el llavero del sistema, el fichero de tus conexiones y el estado de las claves.
import { app } from 'electron'
import { join } from 'node:path'
import { keys, type IdClave } from '../keys'
import { makeModel, PROVIDERS, type ProviderId } from '../providers'
import { anotarEstado, leerEstados } from '../claves-proveedor'
import { Enchufe } from './servicio'

/** El mismo fichero que usa index.ts para las claves de siempre: un solo sitio dice cómo está cada clave. */
export const ficheroEstadoClaves = () => join(app.getPath('userData'), 'claves-estado.json')

let unico: Enchufe | null = null

export function enchufe(): Enchufe {
  return (unico ??= new Enchufe({
    fichero: join(app.getPath('userData'), 'conexiones.json'),
    fijas: PROVIDERS,
    llavero: {
      get: (id) => keys.get(id as IdClave), set: (id, v) => keys.set(id as IdClave, v), remove: (id) => keys.remove(id as IdClave),
      guardadas: () => keys.guardadas(),
    },
    estados: { leer: () => leerEstados(ficheroEstadoClaves()), anotar: (id, e) => anotarEstado(ficheroEstadoClaves(), id, e) },
    ollamaHost: process.env.OLLAMA_HOST,
    // las fijas se hacen como siempre (providers.ts): cambiar cómo se habla a Anthropic u OpenAI no es cosa de esta etapa
    fabricarFija: (id, modelo) => makeModel(id as ProviderId, modelo, (k) => keys.get(k)),
  }))
}
