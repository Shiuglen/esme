// MCP Apps (io.modelcontextprotocol/ui): un servidor puede traer interfaz propia, un HTML en un recurso `ui://` que
// una herramienta señala en `_meta.ui.resourceUri`. Aquí solo los datos y la política; quien lo pinte lo hará en un
// marco aislado. La política no se negocia con el servidor, se le aplica:
// 1. **Nunca `allow-same-origin`**: con `allow-scripts` a la vez, el HTML del servidor podría quitarse el aislamiento.
// 2. **CSP cerrada por defecto**: solo los dominios https que pide (`_meta.ui.csp`), sin comodines totales ni
//    esquemas raros; sin `connectDomains`, no habla con nadie.
// 3. **Permisos (cámara, micrófono…) denegados**: se dicen los que pide para que tú decidas.
export const MIME_APP = 'text/html;profile=mcp-app'
export const SANDBOX_APP = 'allow-scripts allow-forms'

type ConMeta = { name: string; _meta?: Record<string, unknown> }
export type MetaApp = { csp?: { connectDomains?: unknown; resourceDomains?: unknown; frameDomains?: unknown }; permissions?: unknown; prefersBorder?: unknown }

/** El recurso de interfaz de una herramienta y quién la ve (la IA, la interfaz o las dos). */
export function appDe(t: ConMeta): { uri: string; visibilidad: ('model' | 'app')[] } | null {
  const ui = t._meta?.ui as { resourceUri?: unknown; visibility?: unknown } | undefined
  const uri = typeof ui?.resourceUri === 'string' ? ui.resourceUri : typeof t._meta?.['ui/resourceUri'] === 'string' ? (t._meta['ui/resourceUri'] as string) : null
  if (!uri || !uri.startsWith('ui://')) return null
  const vis = Array.isArray(ui?.visibility) ? ui.visibility.filter((v): v is 'model' | 'app' => v === 'model' || v === 'app') : []
  return { uri, visibilidad: vis.length ? vis : ['model', 'app'] }
}

/** ¿La ve la IA? Las que son solo de la interfaz no viajan en la mochila (ni cuestan fichas). */
export const paraLaIA = (t: ConMeta): boolean => { const a = appDe(t); return !a || a.visibilidad.includes('model') }

export function appsDe(tools: ConMeta[]): { herramienta: string; uri: string; soloParaLaApp: boolean }[] {
  return tools.flatMap((t) => { const a = appDe(t); return a ? [{ herramienta: t.name, uri: a.uri, soloParaLaApp: !a.visibilidad.includes('model') }] : [] })
}

// https://host o https://*.host, con puerto si acaso: nada de «*», http:, data:, javascript:…
const DOMINIO = /^https:\/\/(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(:\d{1,5})?$/i
const dominios = (x: unknown): string[] => (Array.isArray(x) ? [...new Set(x.filter((d): d is string => typeof d === 'string' && DOMINIO.test(d)))] : [])

export function politicaDeApp(meta: MetaApp | undefined) {
  const recursos = dominios(meta?.csp?.resourceDomains), conexiones = dominios(meta?.csp?.connectDomains), marcos = dominios(meta?.csp?.frameDomains)
  const con = (base: string, extra: string[]) => [base, ...extra].join(' ')
  const csp = [
    "default-src 'none'",
    `script-src ${con("'unsafe-inline'", recursos)}`, `style-src ${con("'unsafe-inline'", recursos)}`,
    `img-src ${con('data:', recursos)}`, `font-src ${con('data:', recursos)}`, `media-src ${con('data:', recursos)}`,
    `connect-src ${conexiones.length ? conexiones.join(' ') : "'none'"}`, `frame-src ${marcos.length ? marcos.join(' ') : "'none'"}`,
    "base-uri 'none'", "form-action 'none'",
  ].join('; ')
  const permisosPedidos = meta?.permissions && typeof meta.permissions === 'object' ? Object.keys(meta.permissions).sort() : []
  return { sandbox: SANDBOX_APP, csp, permisosPedidos, borde: meta?.prefersBorder !== false }
}
