// Las claves públicas de Esme: la app no guarda ninguna privada, solo comprueba.
// - CLAVE_LICENCIA: la que firma los códigos de licencia (scripts/esme-licencias.mjs; la privada vive solo en el equipo
//   del creador). La usa la licencia y nada más: una llave que firma licencias no debe firmar la Tienda.
// - CLAVES_TIENDA: la que firma lo que se PUBLICA —el catálogo de productos, los veredictos del juez, el índice de módulos—.
//   Hoy es la dev key del kit (la que firma en local, sin red); cuando la de release firme, su clave entra aquí y la dev
//   deja de valer para publicar.
// - CLAVE_RAIZ_TIENDA: la raíz de confianza CONGELADA de la Tienda de módulos (la misma que está en el repo del kit,
//   tienda/raiz.pub.pem). Es la ancla: sin ella no se instala nada, porque es la que avala la estirpe de firmantes
//   (tienda/rotaciones.json) y la que revoca. Congelada aquí a propósito: si la raíz cambia, cambia el código, y
//   ese cambio se ve en la revisión.
// - CLAVES_VERSIONES: la llave de versiones (spec 2026-10-31-esme-dev-y-faro §5), propia: ni la de licencias ni la de la
//   Tienda. La app solo instala una versión que firmó una de estas. La rellena `node scripts/esme-versiones.mjs llaves`
//   (que enseña la pública); varias a la vez para poder rotar. Vacía = actualizaciones apagadas (estado «sin-llave»).
export const CLAVES_VERSIONES: string[] = [
`-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAbLw5okcofofNDdRfWfFUpfjazYmZjNcQ8aL3cqdGo5k=
-----END PUBLIC KEY-----`,
]

export const CLAVE_LICENCIA = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEA3k4rgijL+T8EtKrRHyAwQ4VZL5zvoVsXSIyXhqFd280=
-----END PUBLIC KEY-----`

// La primera es la dev key (adaaf79999a7296f). La segunda es la de RELEASE (76b0d2152bf7c3d9), sucesora de adaaf799 en
// tienda/rotaciones.json del kit (sucesiones[2].nueva): con ella entran los catálogos y veredictos firmados en release.
// adaaf799 se queda por ahora (no se quita hasta que todo lo firmado con ella caduque).
export const CLAVES_TIENDA = [`-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAkePUK6fQTkQ5Il5Wwq5W0Dtf99h8j1P8eY2z7X3p1rk=
-----END PUBLIC KEY-----`,
`-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAgX6/fcCxS3XNflR01isjqUqU09kUlHjkcSqK3t6Qwy0=
-----END PUBLIC KEY-----`]

export const CLAVE_RAIZ_TIENDA = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAWMd+6VJIBCckRb2ZcjZ/oEAv/upjD5OWPxR6Gm97yEE=
-----END PUBLIC KEY-----
`

// Llaves de la estirpe que la app NO acepta aunque el libro de rotaciones llegue a ellas con firmas válidas.
// - b85925e489b76cfc: la sucesión adaaf799 → b85925e4 (23-oct, motivo «--ayuda») salió por accidente al pedir la ayuda
//   del comando de rotar, y nadie sabe dónde quedó su privada. Está en el libro publicado desde el 2-nov. Revocarla
//   también corta lo que cuelgue de ella (4b7c3266, que solo vive en una copia vieja del kit).
export const HUELLAS_REVOCADAS_TIENDA: ReadonlySet<string> = new Set(['b85925e489b76cfc'])
