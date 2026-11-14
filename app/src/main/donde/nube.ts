// Una nube de sandboxes con tu clave (en el llavero). Detrás de una interfaz pequeña —crear, ejecutar, subir, bajar y
// destruir— para que cambiar de servicio sea escribir otro adaptador. El de ahora es Daytona, por su API REST (leída en
// @daytonaio/sdk y sus clientes 0.231.1, Apache-2.0; sin añadirlo como dependencia: hablamos por `fetch`).
// Sin probar con una cuenta real: las pruebas usan un servidor falso con la misma forma.
import { randomBytes } from 'node:crypto'
import { citar, notaSinRed, type Lugar } from './lugar'
import type { Correr } from './proceso'
import { sesionRemota, type Canal } from './remota'
import type { ConfigNube } from './tipos'

export interface Nube {
  crear(o: { red: boolean; imagen?: string; etiquetas: Record<string, string>; senal?: AbortSignal }): Promise<string>
  ejecutar(id: string, orden: string, o: { plazoS: number; senal?: AbortSignal }): Promise<{ codigo: number; salida: string }>
  subir(id: string, ruta: string, datos: string | Uint8Array): Promise<void>
  bajar(id: string, ruta: string): Promise<Buffer>
  destruir(id: string): Promise<void>
}

export const DAYTONA = 'https://app.daytona.io/api'

/** La dirección del servicio: https, o tu propio ordenador (un Daytona tuyo en local). La clave nunca va en claro por la red. */
export function validarUrl(url: string): string | null {
  let u: URL
  try { u = new URL(url) } catch { return `«${url}» no es una dirección.` }
  if (u.username || u.password) return 'La dirección no puede llevar usuario ni contraseña.'
  if (u.protocol === 'https:') return null
  if (u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)) return null
  return 'La dirección tiene que ser https: tu clave viaja con cada petición.'
}

type Fetch = typeof fetch
type Sandbox = { id: string; state?: string; errorReason?: string; toolboxProxyUrl?: string }

export function daytona(o: { clave: string; url?: string; fetch?: Fetch; esperar?: (ms: number) => Promise<void>; intentos?: number }): Nube {
  const url = (o.url ?? DAYTONA).replace(/\/+$/, '')
  const error = validarUrl(url)
  if (error) throw new Error(error)
  const f = o.fetch ?? fetch
  const esperar = o.esperar ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const cab = { Authorization: `Bearer ${o.clave}`, 'X-Daytona-Source': 'esme' }
  const toolbox = new Map<string, string>()
  const pedir = async (ruta: string, init: RequestInit = {}): Promise<Response> => {
    const r = await f(ruta, { ...init, headers: { ...cab, ...(init.headers as Record<string, string> | undefined) } })
    if (r.ok) return r
    const cuerpo = (await r.text().catch(() => '')).split(o.clave).join('…').slice(0, 300)
    if (r.status === 401 || r.status === 403) throw new Error('Daytona no aceptó tu clave: revísala en este sitio.')
    throw new Error(`Daytona respondió ${r.status}: ${cuerpo}`)
  }
  const json = async <T>(ruta: string, init: RequestInit = {}): Promise<T> =>
    (await pedir(ruta, { ...init, headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(init.headers as Record<string, string> | undefined) } })).json() as Promise<T>
  const base = async (id: string): Promise<string> => {
    const ya = toolbox.get(id)
    if (ya) return ya
    const { url: proxy } = await json<{ url: string }>(`${url}/sandbox/${encodeURIComponent(id)}/toolbox-proxy-url`)
    const b = `${proxy.replace(/\/+$/, '')}/${encodeURIComponent(id)}`
    toolbox.set(id, b)
    return b
  }
  return {
    async crear(x) {
      // se para sola a los 30 min sin uso y entonces se borra: un sandbox que se nos escape no se queda pagando
      const s = await json<Sandbox>(`${url}/sandbox`, { method: 'POST', ...(x.senal ? { signal: x.senal } : {}),
        body: JSON.stringify({ ...(x.imagen ? { snapshot: x.imagen } : {}), networkBlockAll: !x.red, labels: x.etiquetas, autoStopInterval: 30, autoDeleteInterval: 0 }) })
      try {
        let actual = s
        for (let i = 0; actual.state !== 'started'; i++) {
          if (actual.state === 'error' || actual.state === 'build_failed') throw new Error(`El sandbox no arrancó: ${actual.errorReason ?? actual.state}`)
          if (i >= (o.intentos ?? 120)) throw new Error('El sandbox no arrancó a tiempo.')
          await esperar(1000)
          actual = await json<Sandbox>(`${url}/sandbox/${encodeURIComponent(s.id)}`, x.senal ? { signal: x.senal } : {})
        }
        if (actual.toolboxProxyUrl) toolbox.set(s.id, `${actual.toolboxProxyUrl.replace(/\/+$/, '')}/${encodeURIComponent(s.id)}`)
        return s.id
      } catch (e) { await this.destruir(s.id).catch(() => undefined); throw e }
    },
    async ejecutar(id, orden, x) {
      const r = await json<{ exitCode?: number; code?: number; result?: string }>(`${await base(id)}/process/execute`, { method: 'POST', ...(x.senal ? { signal: x.senal } : {}),
        body: JSON.stringify({ command: orden, timeout: Math.max(1, Math.ceil(x.plazoS)) }) })
      return { codigo: r.exitCode ?? r.code ?? -1, salida: r.result ?? '' }
    },
    async subir(id, ruta, datos) {
      const form = new FormData()
      form.append('files[0].path', ruta)
      form.append('files[0].file', new Blob([typeof datos === 'string' ? datos : new Uint8Array(datos)]), ruta.split('/').pop() || 'fichero')
      await pedir(`${await base(id)}/files/bulk-upload`, { method: 'POST', body: form })
    },
    async bajar(id, ruta) {
      return Buffer.from(await (await pedir(`${await base(id)}/files/download?path=${encodeURIComponent(ruta)}`)).arrayBuffer())
    },
    async destruir(id) {
      toolbox.delete(id)
      await pedir(`${url}/sandbox/${encodeURIComponent(id)}`, { method: 'DELETE' })
    },
  }
}

const SEPARA = '\n--esme-error-a8f3--\n'

/** Un canal sobre la nube. La API junta salida y errores, así que los errores van a un fichero aparte y solo se cuentan
 *  si la orden falla (un aviso de git no puede colarse en un parche). La entrada, por un fichero temporal de allí. */
export function canalNube(n: Nube, id: string): Canal {
  let cuenta = 0
  return {
    async correr(script, x = {}) {
      const sello = `${Date.now().toString(36)}${randomBytes(3).toString('hex')}${cuenta++}`
      const ent = `/tmp/esme-entrada-${sello}`, err = `/tmp/esme-error-${sello}`
      if (x.entrada !== undefined) await n.subir(id, ent, x.entrada)
      const cuerpo = `( ${script}\n) ${x.entrada !== undefined ? `<${citar(ent)} ` : ''}2>${citar(err)}; c=$?\n`
        + `if [ $c -ne 0 ]; then printf %s ${citar(SEPARA)}; cat ${citar(err)}; fi; rm -f ${citar(err)} ${citar(ent)}; exit $c`
      try {
        const r = await n.ejecutar(id, `sh -c ${citar(cuerpo)}`, { plazoS: (x.plazoMs ?? 600_000) / 1000, ...(x.senal ? { senal: x.senal } : {}) })
        const i = r.salida.lastIndexOf(SEPARA)
        return i >= 0 && r.codigo !== 0 ? { codigo: r.codigo, salida: r.salida.slice(0, i), error: r.salida.slice(i + SEPARA.length) } : { codigo: r.codigo, salida: r.salida }
      } catch (e) {
        if (x.senal?.aborted) return { codigo: null, salida: '', motivo: 'parada' }
        return { codigo: null, salida: '', error: e instanceof Error ? e.message : String(e), motivo: 'no-corre' }
      }
    },
    cerrar: () => n.destruir(id),
  }
}

export type DepsNube = { clave(): string | undefined; fetch?: Fetch; esperar?: (ms: number) => Promise<void>; correr?: Correr; intentos?: number }

export function lugarNube(c: ConfigNube, d: DepsNube): Lugar {
  return {
    id: c.id, clase: 'nube', nombre: c.nombre,
    async preparar(copia) {
      const clave = d.clave()
      if (!clave) throw new Error(`Falta tu clave de ${c.servicio}: pégala en este sitio.`)
      const n = daytona({ clave, ...(c.url ? { url: c.url } : {}), ...(d.fetch ? { fetch: d.fetch } : {}), ...(d.esperar ? { esperar: d.esperar } : {}),
        ...(d.intentos ? { intentos: d.intentos } : {}) })
      const id = await n.crear({ red: !!c.red, ...(c.imagen ? { imagen: c.imagen } : {}), etiquetas: { esme: c.id }, ...(copia.senal ? { senal: copia.senal } : {}) })
      try {
        return await sesionRemota({ clase: 'nube', canal: canalNube(n, id), copia, ...(d.correr ? { correrProceso: d.correr } : {}), nota: (s) => notaSinRed(c, s) })
      } catch (e) { await n.destruir(id).catch(() => undefined); throw e }
    },
  }
}
