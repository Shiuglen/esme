// Se importa la PRIMERA en index.ts: así la red de errores está puesta antes de que se evalúe ningún otro módulo,
// y un fallo al cargar cualquiera de ellos también queda contado en vez de congelar la app con un diálogo.
import { app } from 'electron'
import { join } from 'node:path'
import { anotarEn, instalarRedDeErrores } from './red-de-errores'
import { registroDeLaPrueba } from './ipc-prueba'

// y al registro de la prueba, si el probador lo encendió: que la app falló, sin el mensaje (registro-prueba.ts)
const anotar = anotarEn(join(app.getPath('userData'), 'registro'))
instalarRedDeErrores(process, (texto) => { anotar(texto); registroDeLaPrueba().anotar({ tipo: 'fallo', clase: 'app' }) })
