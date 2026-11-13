// Se importa la PRIMERA en index.ts: así la red de errores está puesta antes de que se evalúe ningún otro módulo,
// y un fallo al cargar cualquiera de ellos también queda contado en vez de congelar la app con un diálogo.
import { app } from 'electron'
import { join } from 'node:path'
import { anotarEn, instalarRedDeErrores } from './red-de-errores'
import { registroDeLaPrueba } from './ipc-prueba'
import { anotarFallo, ponerRecogida } from './fallos/recogida'
import { describirError } from './fallos/nucleo'

// La carpeta se pide al escribir: Esme Dev cambia la suya (index.ts) después de cargar este módulo, y sus errores caían
// en la de la Esme normal.
const anotar = (texto: string) => anotarEn(join(app.getPath('userData'), 'registro'))(texto)
// y al registro de la prueba, si el probador lo encendió: que la app falló, sin el mensaje (registro-prueba.ts); y al
// informe de fallos (fallos/), que lo agrupa, lo limpia y solo lo envía si tú quieres
instalarRedDeErrores(process, (texto, e, clase) => {
  anotar(texto)
  registroDeLaPrueba().anotar({ tipo: 'fallo', clase: 'app' })
  anotarFallo({ proceso: 'principal', tipo: clase, ...describirError(e) })
})
// el volcador nativo y las caídas de ventanas y procesos, también lo antes posible
ponerRecogida()
