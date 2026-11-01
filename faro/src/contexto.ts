// Lo que comparten todas las piezas del Faro: la base, la configuración, el reloj, el secreto del servidor, el
// cartero y los límites. Se pasa entero (no hay variables globales): así las pruebas montan un Faro en memoria con un
// reloj que ellas mueven y un cartero que guarda los correos en vez de mandarlos.
import type { JWTVerifyGetKey } from 'jose'
import type { Base } from './db/base.ts'
import type { Config } from './config.ts'
import type { Cartero } from './cuentas/cartero.ts'
import type { Limitador } from './nucleo/limites.ts'
import type { Almacen } from './versiones/almacen.ts'

export type Ctx = {
  db: Base
  config: Config
  ahora: () => number
  /** El secreto del servidor (HMAC de los códigos cortos). Vive en <datos>/secreto, 0600. */
  secreto: string
  cartero: Cartero
  limites: Limitador
  almacen: Almacen
  /** fetch para hablar con Google y GitHub (inyectado en las pruebas). */
  fetch: typeof fetch
  /** Las llaves de Google para comprobar su id_token (inyectadas en las pruebas; en producción, las de Google). */
  llavesGoogle?: JWTVerifyGetKey
  /** Las llaves públicas de Apple (inyectadas en las pruebas; si no, las de appleid.apple.com). */
  llavesApple?: JWTVerifyGetKey
}
