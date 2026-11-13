// La huella de un genoma: un nombre corto y estable para una configuración entera. Con ella, cada variante activada, y
// cada tarea que trabajó con una, dicen con qué trabajaron sin copiar el genoma.
//
// Aparte de genoma.ts porque usa node:crypto: genoma.ts ha de seguir puro para que la ventana lo importe.
import { createHash } from 'node:crypto'
import { canonico, type Genoma } from './genoma'

/** 16 cifras hexadecimales del SHA-256 del JSON canónico: el mismo genoma da la misma huella, escrito en el orden que se
 *  escriba; un solo valor distinto da otra. */
export const huella = (g: Genoma): string => createHash('sha256').update(canonico(g)).digest('hex').slice(0, 16)
