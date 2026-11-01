// El manifiesto de una versión de Esme (spec 2026-10-31-esme-dev-y-faro §5.1): qué ficheros son, con su sha512, de qué
// producto y canal, y firmado con la llave de versiones del creador. Lo comprueban el Faro al recibirlo y la app antes
// de instalar: un servidor comprometido puede negarse a servir, pero no puede fabricar una versión.
// La app lleva una copia de este fichero (app/src/main/actualizar/manifiesto.ts); los vectores de test/vectores
// obligan a que las dos digan lo mismo.
import { createHash, createPublicKey, sign, verify } from 'node:crypto'
import { canonico, esCanonico } from './canonico.ts'
import { leerSemver } from './semver.ts'

export const PRODUCTOS = ['esme', 'esme-dev'] as const
export const CANALES = ['estable', 'beta', 'dev'] as const
export const SISTEMAS = ['linux-x64', 'linux-arm64', 'win-x64', 'mac-arm64', 'mac-x64'] as const
export type Producto = (typeof PRODUCTOS)[number]
export type Canal = (typeof CANALES)[number]
export type Sistema = (typeof SISTEMAS)[number]

export type FicheroManifiesto = { nombre: string; sha512: string; sistema: Sistema; tamano: number }
export type Manifiesto = {
  formato: 'esme-version/1'
  producto: Producto
  canal: Canal
  version: string
  serie: number
  emitido: string
  llave: string
  notas_sha256: string
  ficheros: FicheroManifiesto[]
}

/** Los canales de cada producto: la Dev solo sale por `dev`, la normal por `estable` y `beta`. */
export const CANALES_DE: Record<Producto, readonly Canal[]> = { esme: ['estable', 'beta'], 'esme-dev': ['dev'] }

/** Un nombre de fichero que no puede salirse de su carpeta ni engañar a quien lo lee. */
export const nombreSeguro = (n: string) => typeof n === 'string' && n.length > 0 && n.length <= 200 &&
  /^[A-Za-z0-9_+()\- ][A-Za-z0-9_.+()\- ]*$/.test(n) && !n.includes('..') && n.trim() === n

/** Si un instalador es de Esme Dev por su nombre: electron-builder.dev.yml los llama «Esme-Dev-…», y una versión de una
 *  edición no puede llevar los de la otra (así no se sirve una Dev como estable, ni al revés). Sin distinguir mayúsculas
 *  y con cualquier puntuación delante o en medio («Esme--Dev», «(Esme-Dev)»): un nombre de Esme siempre sigue con la
 *  versión o con «Setup», nunca con «Dev». */
export const esDeEsmeDev = (nombre: string) => /(?<![a-z])esme[^a-z0-9]*dev(?![a-z])/i.test(nombre)

/** La huella de una llave pública: los 16 primeros hex del SHA-256 de su DER (SPKI). */
export function idLlave(publicaPem: string): string {
  const der = createPublicKey(publicaPem).export({ type: 'spki', format: 'der' })
  return createHash('sha256').update(der).digest('hex').slice(0, 16)
}

export const sha256Hex = (texto: string | Buffer) => createHash('sha256').update(texto).digest('hex')

/** Qué le falta o le sobra a un manifiesto; vacío si está bien formado. */
export function problemas(m: unknown): string[] {
  const p: string[] = []
  if (!m || typeof m !== 'object' || Array.isArray(m)) return ['no es un objeto']
  const x = m as Record<string, unknown>
  const permitidas = ['formato', 'producto', 'canal', 'version', 'serie', 'emitido', 'llave', 'notas_sha256', 'ficheros']
  for (const k of Object.keys(x)) if (!permitidas.includes(k)) p.push(`campo desconocido: ${k}`)
  if (x.formato !== 'esme-version/1') p.push('formato no es esme-version/1')
  if (!PRODUCTOS.includes(x.producto as Producto)) p.push('producto desconocido')
  else if (!CANALES_DE[x.producto as Producto].includes(x.canal as Canal)) p.push(`el canal «${String(x.canal)}» no es de ${String(x.producto)}`)
  if (typeof x.version !== 'string' || !leerSemver(x.version)) p.push('versión no válida')
  if (!Number.isSafeInteger(x.serie) || (x.serie as number) < 1) p.push('serie no válida')
  if (typeof x.emitido !== 'string' || Number.isNaN(Date.parse(x.emitido))) p.push('fecha de emisión no válida')
  if (typeof x.llave !== 'string' || !/^[0-9a-f]{16}$/.test(x.llave)) p.push('llave no válida')
  if (typeof x.notas_sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(x.notas_sha256)) p.push('notas_sha256 no válido')
  if (!Array.isArray(x.ficheros) || !x.ficheros.length) p.push('no hay ficheros')
  else {
    const vistos = new Set<string>()
    for (const f of x.ficheros as Record<string, unknown>[]) {
      const n = String(f?.nombre)
      if (!f || typeof f !== 'object') { p.push('fichero no válido'); continue }
      for (const k of Object.keys(f)) if (!['nombre', 'sha512', 'sistema', 'tamano'].includes(k)) p.push(`campo desconocido en ${n}: ${k}`)
      if (!nombreSeguro(f.nombre as string)) p.push(`nombre de fichero no seguro: ${n}`)
      if (x.producto === 'esme' && esDeEsmeDev(n)) p.push(`fichero de Esme Dev en una versión de Esme: ${n}`)
      if (x.producto === 'esme-dev' && !esDeEsmeDev(n)) p.push(`fichero que no es de Esme Dev en una versión de Esme Dev: ${n}`)
      if (vistos.has(n)) p.push(`fichero repetido: ${n}`)
      vistos.add(n)
      if (typeof f.sha512 !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(f.sha512)) p.push(`sha512 no válido en ${n}`)
      if (!SISTEMAS.includes(f.sistema as Sistema)) p.push(`sistema desconocido en ${n}`)
      if (!Number.isSafeInteger(f.tamano) || (f.tamano as number) < 1) p.push(`tamaño no válido en ${n}`)
    }
  }
  return p
}

/** Firma un manifiesto: devuelve el texto canónico exacto y su firma Ed25519 en base64. */
export function firmarManifiesto(m: Manifiesto, privadaPem: string): { texto: string; firma: string } {
  const fallos = problemas(m)
  if (fallos.length) throw new Error(`Manifiesto mal formado: ${fallos.join('; ')}`)
  const texto = canonico(m)
  return { texto, firma: sign(null, Buffer.from(texto, 'utf8'), privadaPem).toString('base64') }
}

export type Lectura = { ok: true; manifiesto: Manifiesto } | { ok: false; motivo: string }

/** Lee un manifiesto firmado: exige texto canónico, forma correcta y la firma de una de `llaves` (PEM públicas). */
export function leerManifiesto(texto: string, firma: string, llaves: readonly string[]): Lectura {
  if (typeof texto !== 'string' || typeof firma !== 'string') return { ok: false, motivo: 'Falta el manifiesto o su firma.' }
  if (!esCanonico(texto)) return { ok: false, motivo: 'El manifiesto no está en forma canónica.' }
  const m = JSON.parse(texto) as Manifiesto
  const fallos = problemas(m)
  if (fallos.length) return { ok: false, motivo: `Manifiesto mal formado: ${fallos.join('; ')}` }
  const llave = llaves.find((k) => { try { return idLlave(k) === m.llave } catch { return false } })
  if (!llave) return { ok: false, motivo: `La versión está firmada con una llave que no conozco (${m.llave}).` }
  let bien = false
  try { bien = verify(null, Buffer.from(texto, 'utf8'), llave, Buffer.from(firma, 'base64')) } catch { bien = false }
  if (!bien) return { ok: false, motivo: 'La firma de la versión no cuadra: no se instala.' }
  return { ok: true, manifiesto: m }
}
