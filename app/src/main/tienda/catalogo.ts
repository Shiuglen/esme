// El catálogo de la Tienda (docs/superpowers/specs/2026-10-18-la-tienda.md): un JSON con los productos y una firma
// Ed25519 del creador sobre ellos. Esme solo muestra lo que trae una firma válida; cambiar una coma de un producto la
// rompe. Aquí solo se comprueba la firma y la forma; el contenido de cada piel lo valida la ventana con validarPiel.
import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto'
import { CLAVE_RAIZ_TIENDA, HUELLAS_REVOCADAS_TIENDA } from '../claves'

export type TipoProducto = 'piel' | 'herramienta' | 'agente' | 'app'
export type Producto = { id: string; tipo: TipoProducto; nombre: string; autor: string; descripcion: string; etiquetas: string[]; version: number; precio?: number; contenido: Record<string, unknown> }
type Firmado = { version: 1; emitido: number; productos: Producto[]; firma: string }

const TIPOS: TipoProducto[] = ['piel', 'herramienta', 'agente', 'app']
const cuerpo = (emitido: number, productos: Producto[]) => Buffer.from(JSON.stringify({ version: 1, emitido, productos }))

/** Lo usa solo el script del creador para publicar el catálogo. */
export function firmarCatalogo(productos: Producto[], clavePrivadaPem: string, emitido = Date.now()): string {
  const firma = sign(null, cuerpo(emitido, productos), createPrivateKey(clavePrivadaPem)).toString('base64url')
  return JSON.stringify({ version: 1, emitido, productos, firma } satisfies Firmado)
}

const esProducto = (p: unknown): p is Producto => {
  const x = p as Partial<Producto>
  return !!x && typeof x === 'object' && typeof x.id === 'string' && /^[a-z0-9-]{2,60}$/.test(x.id) && TIPOS.includes(x.tipo as TipoProducto)
    && typeof x.nombre === 'string' && typeof x.autor === 'string' && typeof x.descripcion === 'string' && Array.isArray(x.etiquetas)
    && x.etiquetas.every((e) => typeof e === 'string') && typeof x.version === 'number' && (x.precio === undefined || typeof x.precio === 'number')
    && !!x.contenido && typeof x.contenido === 'object' && !Array.isArray(x.contenido)
}

export function verificaCatalogo(texto: string, clavePublicaPem: string | string[], libroRotaciones = '', raiz = CLAVE_RAIZ_TIENDA): { ok: true; productos: Producto[]; emitido: number } | { ok: false; motivo: string } {
  let c: Partial<Firmado>
  try { c = JSON.parse(texto) } catch { return { ok: false, motivo: 'El catálogo no se puede leer.' } }
  if (!c || typeof c !== 'object' || !Array.isArray(c.productos) || typeof c.firma !== 'string' || typeof c.emitido !== 'number') return { ok: false, motivo: 'El catálogo no tiene la forma esperada.' }
  const claves = Array.isArray(clavePublicaPem) ? clavePublicaPem : [clavePublicaPem]
  let valida = false
  for (const k of claves) {
    try { if (verify(null, cuerpo(c.emitido, c.productos), createPublicKey(k), Buffer.from(c.firma, 'base64url'))) { valida = true; break } } catch { /* esa clave no vale */ }
  }
  if (!valida) {
    // La directa no vale: puede que lo firme una llave más nueva de la estirpe. Entonces se busca en el libro de
    // rotaciones: el catálogo vale SOLO si la raíz CONGELADA llega al firmante por una sucesión dual-firmada. Así la
    // Tienda no depende de editar el código cada vez que rota una llave, y la raíz sigue siendo el ancla.
    const encadenada = confiaPorRotaciones({ emitido: c.emitido, productos: c.productos, firma: c.firma }, libroRotaciones, raiz)
    if (!encadenada.ok) return { ok: false, motivo: 'El catálogo no trae una firma válida de Esme.' }
    claves.push(encadenada.pub!)
  }
  if (!c.productos.every(esProducto)) return { ok: false, motivo: 'El catálogo trae productos sin la forma esperada.' }
  if (new Set(c.productos.map((p) => p.id)).size !== c.productos.length) return { ok: false, motivo: 'El catálogo trae dos productos con el mismo id.' }
  return { ok: true, productos: c.productos, emitido: c.emitido }
}

/** El nombre viejo, para lo que ya lo usaba. */
export const verificarCatalogo = verificaCatalogo

// ── La estirpe de la Tienda: una llave nueva vale solo si la raíz congelada llega a ella ───────────────────────────────
// Un certificado de sucesión es doble-atestado: la VIEJA firma «me sucede la nueva» y la NUEVA firma el mismo papel. Se
// camina la cadena desde la raíz en ANCHURA (no «el primer certificado»: una misma llave puede certificar varias
// sucesoras, y el orden del libro no debe decidir a quién se llega). Propio de la app a propósito: la seguridad de la
// Tienda no depende de qué versión del kit esté instalada.
type Sucesion = { vieja?: { huella?: string; pub?: string }; nueva?: { huella?: string; pub?: string }; motivo?: string; fecha?: string; firmaVieja?: string; firmaNueva?: string }

const huellaDe = (pubPem: string): string =>
  createHash('sha256').update(createPublicKey(pubPem).export({ type: 'spki', format: 'pem' })).digest('hex').slice(0, 16)

/** Los bytes que firma un certificado (sin las firmas), igual que el kit: {vieja, nueva, motivo, fecha} tal cual. */
const bytesCert = (s: Sucesion): Buffer => Buffer.from(JSON.stringify({ vieja: s.vieja, nueva: s.nueva, motivo: s.motivo, fecha: s.fecha }), 'utf8')

/** Un certificado vale solo si SUS DOS firmas verifican contra las pubs que él declara (nadie firma por otro). */
const certValido = (s: Sucesion): boolean => {
  if (!s?.vieja?.pub || !s?.nueva?.pub || typeof s.firmaVieja !== 'string' || typeof s.firmaNueva !== 'string') return false
  try {
    const b = bytesCert(s)
    return verify(null, b, createPublicKey(s.vieja.pub), Buffer.from(s.firmaVieja, 'base64'))
      && verify(null, b, createPublicKey(s.nueva.pub), Buffer.from(s.firmaNueva, 'base64'))
  } catch { return false }
}

/** Las huellas de las llaves a las que la raíz llega por sucesiones válidas (anchura desde la raíz; la raíz incluida).
 *  Una llave revocada no se alcanza, y tampoco lo que cuelga de ella.
 *  Exportada para el arnés: comprobar contra el libro publicado a qué llaves llega la raíz, sin tener que firmar. */
export function alcanzablesDeRaiz(sucesiones: Sucesion[], raiz: string, revocadas: ReadonlySet<string> = HUELLAS_REVOCADAS_TIENDA): Set<string> {
  const alcanzados = new Set<string>([huellaDe(raiz)])
  let frontera = [...alcanzados]
  for (let saltos = 0; saltos < 32 && frontera.length; saltos++) {
    const siguiente: string[] = []
    for (const actual of frontera) {
      for (const s of sucesiones) {
        if (!certValido(s) || huellaDe(s.vieja!.pub!) !== actual) continue
        const n = huellaDe(s.nueva!.pub!)
        if (revocadas.has(n)) continue
        if (!alcanzados.has(n)) { alcanzados.add(n); siguiente.push(n) }
      }
    }
    frontera = siguiente
  }
  return alcanzados
}

/** El libro de rotaciones sin las sucesiones que tocan una llave revocada (como vieja o como nueva), para pasárselo a
 *  quien camine la estirpe por su cuenta (el kit, en la Tienda de módulos). La huella se calcula de la pub, no del
 *  campo `huella`. Un libro que no se lee se queda vacío: sin libro, solo vale el firmante directo. */
export function libroSinRevocadas(texto: string, revocadas: ReadonlySet<string> = HUELLAS_REVOCADAS_TIENDA): string {
  let libro: { sucesiones?: unknown }
  try { libro = JSON.parse(texto) as { sucesiones?: unknown } } catch { return '' }
  if (!libro || typeof libro !== 'object' || !Array.isArray(libro.sucesiones)) return ''
  const toca = (lado?: { huella?: string; pub?: string }): boolean => {
    if (lado?.huella && revocadas.has(lado.huella)) return true
    try { return typeof lado?.pub === 'string' && revocadas.has(huellaDe(lado.pub)) } catch { return true }
  }
  const sucesiones = (libro.sucesiones as Sucesion[]).filter((s) => !toca(s?.vieja) && !toca(s?.nueva))
  return JSON.stringify({ ...libro, sucesiones })
}

/** El catálogo firmado por una llave de la estirpe: vale solo si la raíz llega a esa llave por la cadena y ella firma. */
function confiaPorRotaciones(c: { emitido: number; productos: Producto[]; firma: string }, libro: string, raiz: string): { ok: boolean; pub?: string } {
  if (!libro) return { ok: false }
  let l: { sucesiones?: Sucesion[] }
  try { l = JSON.parse(libro) } catch { return { ok: false } }
  const sucesiones = Array.isArray(l?.sucesiones) ? l.sucesiones : []
  const alcanzables = alcanzablesDeRaiz(sucesiones, raiz)
  const candidatas = new Set<string>()
  for (const s of sucesiones) { if (s?.vieja?.pub) candidatas.add(s.vieja.pub); if (s?.nueva?.pub) candidatas.add(s.nueva.pub) }
  for (const pub of candidatas) {
    if (!alcanzables.has(huellaDe(pub))) continue   // la raíz no llega a ella: es ajena, no vale aunque firme
    try {
      if (verify(null, cuerpo(c.emitido, c.productos), createPublicKey(pub), Buffer.from(c.firma, 'base64url'))) return { ok: true, pub }
    } catch { /* esa llave no vale */ }
  }
  return { ok: false }
}
