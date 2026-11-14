// Una API con OpenAPI (3.0 o 3.1, en JSON o YAML) convertida en capacidades: una por operación. Puro: la red llega
// inyectada (`fetch`) y el secreto, por una función que lo saca del llavero en el momento de usarlo.
//
// Las reglas:
// 1. **La jaula de host.** Solo se llama al origen del servidor declarado (o el que elijas). Una ruta que intente salir
//    (`..`, `//otro`) o una redirección a otro host se rechaza: el secreto nunca viaja a quien no le toca.
// 2. **Nunca inundar al modelo.** Con más de `TOPE_OPERACIONES` operaciones no se añade nada a ciegas: se devuelven las
//    etiquetas para que elijas cuáles (o las operaciones una a una).
// 3. **Mirar no pregunta, actuar sí.** GET y HEAD son 'read'; lo demás, 'execute'.
// 4. **La respuesta, recortada.** Una API que devuelve 5 MB no se los mete a la IA.
import { load } from 'js-yaml'
import type { AuthOpenApi, Capacidad, Clase, ClaseFallo, Esquema, Etiqueta, Resultado } from './tipos'

export const TOPE_OPERACIONES = 40
export const TOPE_RESPUESTA = 20_000      // caracteres de la respuesta que ve la IA
export const PLAZO_MS = 30_000
const METODOS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'] as const
const MAX_PROFUNDIDAD = 12
const MAX_REDIRECCIONES = 3
// palabras de OpenAPI que no son JSON Schema de entrada y que algunos proveedores rechazan en una herramienta
const SOBRAN = new Set(['example', 'examples', 'xml', 'externalDocs', 'discriminator', 'deprecated', 'nullable', 'readOnly', 'writeOnly'])

type Obj = Record<string, unknown>
const esObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)

export type Doc = Obj & { openapi: string }
export type ParametroOp = { nombre: string; en: 'path' | 'query' | 'header'; clave: string; requerido: boolean }
export type OperacionOpenApi = {
  nombre: string; metodo: string; ruta: string; descripcion: string; clase: Clase; etiquetas: string[]
  esquema: Esquema; parametros: ParametroOp[]; cuerpo: null | { requerido: boolean; tipo: string }
}

/** Lee el texto de una especificación: JSON o YAML, y solo OpenAPI 3.x. */
export function leerEspecificacion(texto: string): { ok: true; doc: Doc } | { ok: false; error: string } {
  let x: unknown
  const t = texto.trim()
  try { x = t.startsWith('{') ? JSON.parse(t) : load(t, { json: true }) } catch (e) {
    return { ok: false, error: `No se puede leer como JSON ni como YAML: ${(e as Error).message.split('\n')[0]}` }
  }
  if (!esObj(x)) return { ok: false, error: 'No es una especificación OpenAPI.' }
  if (typeof x.swagger === 'string') return { ok: false, error: 'Es Swagger 2.0: hace falta OpenAPI 3.0 o 3.1.' }
  if (typeof x.openapi !== 'string' || !/^3\.[01]\./.test(x.openapi)) return { ok: false, error: 'No es una especificación OpenAPI 3.0 o 3.1.' }
  if (!esObj(x.paths)) return { ok: false, error: 'La especificación no tiene rutas («paths»).' }
  return { ok: true, doc: x as Doc }
}

/** Sigue un `$ref` local (`#/components/...`). Fuera del documento no se sigue: no salimos a la red por un `$ref`. */
function seguir(doc: Doc, ref: string): unknown {
  if (!ref.startsWith('#/')) return undefined
  let x: unknown = doc
  for (const parte of ref.slice(2).split('/')) {
    const k = decodeURIComponent(parte).replace(/~1/g, '/').replace(/~0/g, '~')
    if (!esObj(x) || !(k in x)) return undefined
    x = x[k]
  }
  return x
}

/** El esquema con sus `$ref` locales resueltos. Un ciclo (un árbol que se contiene a sí mismo) se corta con un esquema
 *  abierto que lo dice, y la profundidad tiene tope: la IA recibe un esquema finito siempre. */
export function resolver(doc: Doc, x: unknown, camino: string[] = [], prof = 0): unknown {
  if (Array.isArray(x)) return x.map((y) => resolver(doc, y, camino, prof + 1))
  if (!esObj(x)) return x
  if (prof > MAX_PROFUNDIDAD) return { description: '(demasiado anidado)' }
  if (typeof x.$ref === 'string') {
    const ref = x.$ref
    if (camino.includes(ref)) return { type: 'object', description: `(se repite: ${ref.split('/').pop()})` }
    const destino = seguir(doc, ref)
    if (destino === undefined) return { description: `(referencia sin resolver: ${ref})` }
    return resolver(doc, destino, [...camino, ref], prof + 1)
  }
  const out: Obj = {}
  for (const [k, v] of Object.entries(x)) {
    if (SOBRAN.has(k)) continue
    // en las propiedades, las claves son nombres del usuario: se copian tal cual aunque se llamen «example»
    out[k] = k === 'properties' && esObj(v)
      ? Object.fromEntries(Object.entries(v).map(([p, s]) => [p, resolver(doc, s, camino, prof + 1)]))
      : resolver(doc, v, camino, prof + 1)
  }
  // 3.0: `nullable: true` es, en 3.1 y en JSON Schema, un tipo más
  if (x.nullable === true && typeof out.type === 'string') out.type = [out.type, 'null']
  return out
}

/** Un nombre de herramienta válido para cualquier proveedor: [a-zA-Z0-9_-], hasta 64. */
export function nombreSaneado(operationId: unknown, metodo: string, ruta: string): string {
  const base = typeof operationId === 'string' && operationId.trim() ? operationId : `${metodo}_${ruta}`
  const n = base.replace(/[{}]/g, '').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').replace(/_{2,}/g, '_')
  return (n || metodo).slice(0, 64)
}

export const claseDeMetodo = (metodo: string): Clase => (/^(get|head)$/i.test(metodo) ? 'read' : 'execute')

/** Todas las operaciones de la especificación, o las que eliges (por etiqueta o por nombre), con su esquema. */
export function operaciones(doc: Doc, o: { etiquetas?: string[]; operaciones?: string[]; tope?: number } = {}):
  { ops: OperacionOpenApi[]; total: number; etiquetas: Etiqueta[]; demasiadas: boolean; avisos: string[] } {
  const todas: OperacionOpenApi[] = [], avisos: string[] = [], usados = new Set<string>(), porEtiqueta = new Map<string, number>()
  for (const [ruta, item0] of Object.entries(doc.paths as Obj)) {
    const item = resolver(doc, item0) as Obj
    if (!esObj(item)) continue
    const comunes = Array.isArray(item.parameters) ? item.parameters : []
    for (const metodo of METODOS) {
      const op = item[metodo]
      if (!esObj(op)) continue
      let nombre = nombreSaneado(op.operationId, metodo, ruta)
      for (let i = 2; usados.has(nombre); i++) nombre = `${nombreSaneado(op.operationId, metodo, ruta).slice(0, 60)}_${i}`
      usados.add(nombre)
      const etiquetas = Array.isArray(op.tags) ? op.tags.filter((t): t is string => typeof t === 'string') : []
      for (const t of etiquetas) porEtiqueta.set(t, (porEtiqueta.get(t) ?? 0) + 1)
      // los de la operación pisan a los comunes con el mismo nombre y sitio
      const params = new Map<string, Obj>()
      for (const p of [...comunes, ...(Array.isArray(op.parameters) ? (resolver(doc, op.parameters) as unknown[]) : [])]) {
        if (esObj(p) && typeof p.name === 'string' && typeof p.in === 'string') params.set(`${p.in}:${p.name}`, p)
      }
      const propiedades: Obj = {}, requeridas: string[] = [], parametros: ParametroOp[] = []
      for (const p of params.values()) {
        const en = p.in as string
        if (en !== 'path' && en !== 'query' && en !== 'header') { if (en === 'cookie') avisos.push(`${nombre}: el parámetro de cookie «${p.name as string}» no se envía`); continue }
        const nombreP = p.name as string
        if (en === 'header' && /^(authorization|content-type|accept)$/i.test(nombreP)) continue   // los pone Esme
        const clave = propiedades[nombreP] === undefined ? nombreP : `${en}_${nombreP}`
        const requerido = en === 'path' || p.required === true
        const esquema: Obj = esObj(p.schema) ? { ...(p.schema as Obj) } : { type: 'string' }
        if (typeof p.description === 'string' && !esquema.description) esquema.description = p.description
        propiedades[clave] = esquema
        if (requerido) requeridas.push(clave)
        parametros.push({ nombre: nombreP, en, clave, requerido })
      }
      let cuerpo: OperacionOpenApi['cuerpo'] = null
      const rb = resolver(doc, op.requestBody)
      if (esObj(rb) && esObj(rb.content)) {
        const tipo = Object.keys(rb.content).find((t) => /json/i.test(t)) ?? Object.keys(rb.content).find((t) => /x-www-form-urlencoded/i.test(t))
        if (tipo) {
          const media = rb.content[tipo] as Obj
          propiedades.cuerpo = esObj(media?.schema) ? media.schema : { type: 'object' }
          if (rb.required === true) requeridas.push('cuerpo')
          cuerpo = { requerido: rb.required === true, tipo }
        } else avisos.push(`${nombre}: el cuerpo no es JSON ni formulario y no se envía`)
      }
      const resumen = [op.summary, op.description].filter((s): s is string => typeof s === 'string' && !!s.trim())
      const descripcion = (resumen.join(' — ') || `${metodo.toUpperCase()} ${ruta}`).replace(/\s+/g, ' ').slice(0, 400)
      todas.push({ nombre, metodo: metodo.toUpperCase(), ruta, descripcion, clase: claseDeMetodo(metodo), etiquetas, parametros, cuerpo,
        esquema: { type: 'object', properties: propiedades, ...(requeridas.length ? { required: requeridas } : {}), additionalProperties: false } })
    }
  }
  const etiquetas = [...porEtiqueta.entries()].map(([nombre, n]) => ({ nombre, operaciones: n })).sort((a, b) => b.operaciones - a.operaciones)
  let ops = todas
  if (o.etiquetas?.length) ops = ops.filter((x) => x.etiquetas.some((t) => o.etiquetas!.includes(t)))
  if (o.operaciones?.length) ops = ops.filter((x) => o.operaciones!.includes(x.nombre) || o.operaciones!.includes(`${x.metodo} ${x.ruta}`))
  const tope = o.tope ?? TOPE_OPERACIONES
  return { ops: ops.length > tope ? [] : ops, total: todas.length, etiquetas, demasiadas: ops.length > tope, avisos }
}

/** El servidor al que se llama: el que eliges o el primero declarado, con sus variables en su valor por defecto. Uno
 *  relativo se resuelve contra la dirección de la que vino la especificación. Solo http y https. */
export function servidorDe(doc: Doc, o: { servidor?: string; urlEspecificacion?: string } = {}): { ok: true; base: URL } | { ok: false; error: string } {
  let crudo = o.servidor
  if (!crudo) {
    const s = Array.isArray(doc.servers) ? doc.servers.find(esObj) : undefined
    if (s && typeof s.url === 'string') {
      crudo = s.url.replace(/\{([^}]+)\}/g, (_m, v: string) => {
        const variable = esObj(s.variables) ? (s.variables as Obj)[v] : undefined
        return esObj(variable) && typeof variable.default === 'string' ? variable.default : ''
      })
    }
  }
  if (!crudo) return { ok: false, error: 'La especificación no declara servidor: dime a qué dirección llamar.' }
  let base: URL
  try { base = new URL(crudo, o.urlEspecificacion) } catch { return { ok: false, error: `El servidor «${crudo}» no es una dirección válida.` } }
  if (base.protocol !== 'https:' && base.protocol !== 'http:') return { ok: false, error: 'El servidor tiene que ser http o https.' }
  if (base.username || base.password) return { ok: false, error: 'El servidor no puede llevar usuario ni contraseña en la dirección: van al llavero.' }
  base.search = ''; base.hash = ''
  if (!base.pathname.endsWith('/')) base.pathname += '/'
  return { ok: true, base }
}

/** La autenticación que declara la especificación, si es de las que sabemos poner. */
export function authDeclarada(doc: Doc): AuthOpenApi {
  const esquemas = esObj(doc.components) && esObj((doc.components as Obj).securitySchemes) ? ((doc.components as Obj).securitySchemes as Obj) : {}
  for (const s of Object.values(esquemas)) {
    if (!esObj(s)) continue
    if (s.type === 'http' && typeof s.scheme === 'string' && /^bearer$/i.test(s.scheme)) return { tipo: 'bearer' }
    if (s.type === 'http' && typeof s.scheme === 'string' && /^basic$/i.test(s.scheme)) return { tipo: 'basic' }
    if (s.type === 'apiKey' && typeof s.name === 'string' && (s.in === 'header' || s.in === 'query')) return { tipo: 'apiKey', en: s.in, nombre: s.name }
  }
  return { tipo: 'ninguna' }
}

/** ¿Está esta dirección dentro de la jaula? Mismo origen y bajo la ruta del servidor. */
export function dentroDeLaJaula(url: URL, base: URL): boolean {
  return url.origin === base.origin && url.pathname.startsWith(base.pathname)
}

export type DepsLlamada = {
  fetch: typeof fetch
  base: URL
  auth: AuthOpenApi
  secreto?: () => Promise<string | null>
  plazoMs?: number
  topeRespuesta?: number
}

const fallo = (fallo: ClaseFallo, texto: string): Resultado => ({ ok: false, fallo, texto })
const claseDeEstado = (s: number): ClaseFallo => (s === 401 || s === 403 ? 'credencial' : s === 400 || s === 422 ? 'entrada' : s >= 500 ? 'servidor' : 'rechazo')
const primitivo = (v: unknown) => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'

/** Llama a una operación con la entrada que da la IA. */
export async function llamar(op: OperacionOpenApi, entrada: Record<string, unknown>, d: DepsLlamada, senal?: AbortSignal): Promise<Resultado> {
  // 1. la entrada: lo requerido está, y lo que va en la ruta, la query o una cabecera es un valor simple
  for (const p of op.parametros) {
    const v = entrada[p.clave]
    if (v === undefined || v === null) { if (p.requerido) return fallo('entrada', `Falta «${p.clave}».`); continue }
    const ok = primitivo(v) || (p.en === 'query' && Array.isArray(v) && v.every(primitivo))
    if (!ok) return fallo('entrada', `«${p.clave}» tiene que ser un texto, un número o un sí/no.`)
    if (p.en === 'header' && /[\r\n]/.test(String(v))) return fallo('entrada', `«${p.clave}» no puede llevar saltos de línea.`)
  }
  if (op.cuerpo?.requerido && entrada.cuerpo === undefined) return fallo('entrada', 'Falta «cuerpo».')
  // 2. la dirección: cada trozo de ruta va codificado, así «../admin» es un nombre y no un salto
  let ruta = op.ruta
  for (const p of op.parametros) if (p.en === 'path') ruta = ruta.split(`{${p.nombre}}`).join(encodeURIComponent(String(entrada[p.clave])))
  if (/\{[^}]*\}/.test(ruta)) return fallo('entrada', 'Falta un parámetro de la ruta.')
  const url = new URL(ruta.replace(/^\/+/, ''), d.base)
  for (const p of op.parametros) {
    const v = entrada[p.clave]
    if (p.en !== 'query' || v === undefined || v === null) continue
    for (const x of Array.isArray(v) ? v : [v]) url.searchParams.append(p.nombre, String(x))
  }
  if (!dentroDeLaJaula(url, d.base)) return fallo('jaula', `La dirección sale del servidor de la API (${d.base.origin}).`)
  // 3. las cabeceras, con el secreto del llavero en el último momento
  const cabeceras: Record<string, string> = { accept: 'application/json, text/plain;q=0.9, */*;q=0.5' }
  for (const p of op.parametros) if (p.en === 'header' && entrada[p.clave] !== undefined && entrada[p.clave] !== null) cabeceras[p.nombre] = String(entrada[p.clave])
  if (d.auth.tipo !== 'ninguna') {
    const s = d.secreto ? await d.secreto() : null
    if (!s) return fallo('credencial', 'Falta la clave de esta API en el llavero.')
    if (d.auth.tipo === 'bearer') cabeceras.authorization = `Bearer ${s}`
    else if (d.auth.tipo === 'basic') cabeceras.authorization = `Basic ${Buffer.from(s, 'utf8').toString('base64')}`
    else if (d.auth.en === 'header') cabeceras[d.auth.nombre] = s
    else url.searchParams.set(d.auth.nombre, s)
  }
  let cuerpo: string | undefined
  if (op.cuerpo && entrada.cuerpo !== undefined) {
    if (/x-www-form-urlencoded/i.test(op.cuerpo.tipo)) {
      if (!esObj(entrada.cuerpo)) return fallo('entrada', '«cuerpo» tiene que ser un objeto.')
      cuerpo = new URLSearchParams(Object.entries(entrada.cuerpo).map(([k, v]) => [k, String(v)])).toString()
      cabeceras['content-type'] = 'application/x-www-form-urlencoded'
    } else { cuerpo = JSON.stringify(entrada.cuerpo); cabeceras['content-type'] = 'application/json' }
  }
  // 4. la llamada, con plazo y sin seguir redirecciones a ciegas
  const control = new AbortController()
  const reloj = setTimeout(() => control.abort(), d.plazoMs ?? PLAZO_MS)
  const cortar = () => control.abort()
  senal?.addEventListener('abort', cortar, { once: true })
  try {
    let destino = url, metodo = op.metodo, cuerpoAhora = cuerpo
    for (let salto = 0; ; salto++) {
      const res = await d.fetch(destino, { method: metodo, headers: cabeceras, body: cuerpoAhora, redirect: 'manual', signal: control.signal })
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        const siguiente = new URL(res.headers.get('location')!, destino)
        if (!dentroDeLaJaula(siguiente, d.base)) return fallo('jaula', `La API redirige fuera de su servidor (a ${siguiente.origin}): no se sigue.`)
        if (salto >= MAX_REDIRECCIONES) return fallo('servidor', 'Demasiadas redirecciones.')
        if (res.status === 303 || ((res.status === 301 || res.status === 302) && metodo === 'POST')) { metodo = 'GET'; cuerpoAhora = undefined }
        destino = siguiente
        continue
      }
      const crudo = metodo === 'HEAD' ? '' : await res.text()
      const tope = d.topeRespuesta ?? TOPE_RESPUESTA
      const texto = crudo.length > tope ? `${crudo.slice(0, tope)}\n… (recortado: ${crudo.length} caracteres en total)` : crudo
      let datos: unknown
      if (crudo.length <= tope && /json/i.test(res.headers.get('content-type') ?? '')) { try { datos = JSON.parse(crudo) } catch { /* texto basta */ } }
      if (!res.ok) return { ok: false, fallo: claseDeEstado(res.status), texto: `${res.status} ${res.statusText}${texto ? `: ${texto}` : ''}` }
      return { ok: true, texto: texto || `${res.status} ${res.statusText}`, ...(datos !== undefined ? { datos } : {}) }
    }
  } catch (e) {
    if (control.signal.aborted) return fallo('tiempo', senal?.aborted ? 'Cortado.' : 'La API no contestó a tiempo.')
    return fallo('red', `No se pudo llegar a la API: ${(e as Error).message}`)
  } finally {
    clearTimeout(reloj)
    senal?.removeEventListener('abort', cortar)
  }
}

/** Las capacidades de una API: una por operación, todas presas en su jaula. */
export function capacidadesDeOpenApi(fuente: string, ops: OperacionOpenApi[], d: DepsLlamada): Capacidad[] {
  return ops.map((op) => ({
    id: `openapi:${fuente}:${op.nombre}`, origen: 'openapi', fuente, nombre: op.nombre, descripcion: op.descripcion,
    esquema: op.esquema, clase: op.clase, etiquetas: op.etiquetas,
    ejecutar: (entrada, ctx) => llamar(op, entrada ?? {}, d, ctx.senal),
  }))
}
