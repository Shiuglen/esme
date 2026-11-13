// La vuelta de la entrada con un clic (RFC 8252 §7.3): un servidor diminuto en 127.0.0.1, en el puerto que dé el
// sistema, que espera UNA respuesta del navegador en /esme/vuelta con el estado que la app mandó al Faro. No se fía de
// nada más: otra ruta, otro método, otra cabecera Host (una página que use DNS rebinding para hablar con este puerto) u
// otro estado no cuentan. Con la primera respuesta buena deja de escuchar. El navegador se queda esperando hasta que la
// app ha canjeado el código y dice adónde mandarlo (la página del Faro que dice «ya has entrado» o «no se pudo»).
import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

export const RUTA_VUELTA = '/esme/vuelta'
/** Lo que espera el navegador a que la app canjee el código antes de contestarle sin redirigir. */
const TOPE_MS = 15_000

export type ResultadoVuelta = { code: string; iss: string | null } | { error: string } | { cerrada: true } | { caducada: true }
export type Vuelta = {
  /** http://127.0.0.1:<puerto>/esme/vuelta: lo que la app manda al Faro como redirect_uri. */
  url: string
  resultado: Promise<ResultadoVuelta>
  /** Manda el navegador que espera a esa dirección y deja de escuchar. */
  responder(destino: string): void
  /** Deja de escuchar (cancelar, salir). Si aún no había respuesta, `resultado` acaba en { cerrada: true }. */
  cerrar(): void
  /** Lo que vale la petición en el Faro: pasado ese tiempo sin respuesta, deja de escuchar y `resultado` acaba en
   *  { caducada: true }. Se puede llamar una vez. */
  plazo(ms: number): void
}

const PAGINA = '<!doctype html><meta charset="utf-8"><title>Esme</title><p style="font:16px system-ui;margin:3rem">Vuelve a Esme: allí verás si has entrado. Puedes cerrar esta pestaña.</p>'

export function abrirVuelta(estado: string, o: { tope?: number } = {}): Promise<Vuelta> {
  return new Promise((ok, mal) => {
    let terminar!: (r: ResultadoVuelta) => void
    const resultado = new Promise<ResultadoVuelta>((r) => { terminar = r })
    let resuelta = false
    let esperando: ServerResponse | null = null
    let reloj: ReturnType<typeof setTimeout> | null = null
    let caduca: ReturnType<typeof setTimeout> | null = null

    const servidor = createServer((pet, res) => {
      const puerto = (servidor.address() as AddressInfo | null)?.port
      // La ruta tal cual llega, sin `new URL`: con «//» o «///» lanza (Invalid URL), y aquí eso es una excepción sin
      // recoger en el proceso principal; con «//otro/esme/vuelta» la tomaría por la vuelta. Solo vale la ruta exacta.
      const crudo = pet.url ?? '/'
      const q = crudo.indexOf('?')
      const ruta = q < 0 ? crudo : crudo.slice(0, q)
      const u = { searchParams: new URLSearchParams(q < 0 ? '' : crudo.slice(q + 1)) }
      if (pet.method !== 'GET' || ruta !== RUTA_VUELTA) return void res.writeHead(404).end()
      if (pet.headers.host !== `127.0.0.1:${puerto}`) return void res.writeHead(400).end()
      if (resuelta) return void res.writeHead(410).end()
      if (u.searchParams.get('state') !== estado) return void res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }).end('Esta respuesta no es de la petición que hizo Esme.')
      resuelta = true
      if (caduca) clearTimeout(caduca)
      esperando = res
      reloj = setTimeout(() => contestar(null), o.tope ?? TOPE_MS)
      const error = u.searchParams.get('error'), code = u.searchParams.get('code')
      terminar(error ? { error } : code ? { code, iss: u.searchParams.get('iss') } : { error: 'invalid_request' })
    })

    function contestar(destino: string | null) {
      if (reloj) clearTimeout(reloj)
      const res = esperando
      esperando = null
      if (res && !res.headersSent) {
        if (destino) res.writeHead(303, { location: destino, 'cache-control': 'no-store' }).end()
        else res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(PAGINA)
      }
      apagar()
    }
    /** Deja de escuchar ya; si nadie había respondido, `resultado` lo dice con `por`. */
    function cortar(por: { cerrada: true } | { caducada: true }) {
      if (caduca) clearTimeout(caduca)
      if (!resuelta) { resuelta = true; terminar(por) }
      contestar(null)
      servidor.closeAllConnections()
    }
    function apagar() {
      servidor.close()
      servidor.closeIdleConnections()
    }

    servidor.on('error', mal)
    servidor.listen(0, '127.0.0.1', () => {
      const { port } = servidor.address() as AddressInfo
      ok({
        url: `http://127.0.0.1:${port}${RUTA_VUELTA}`,
        resultado,
        responder: (destino) => contestar(destino),
        cerrar: () => cortar({ cerrada: true }),
        plazo: (ms) => {
          if (caduca || resuelta) return
          caduca = setTimeout(() => cortar({ caducada: true }), ms)
          caduca.unref?.()
        },
      })
    })
  })
}
