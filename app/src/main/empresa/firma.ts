// La política viaja firmada (spec 2026-11-13-empresa). La organización la firma con su llave Ed25519; el ordenador
// guarda la llave pública de su organización la primera vez (al unirse) y desde entonces solo acepta políticas
// firmadas con esa llave y con una versión igual o más nueva que la que tiene: quien intercepte el fichero no puede
// fabricar una política ni devolver una vieja más permisiva (anti-retroceso).
//
// El sobre es un JSON: { formato, llave (PEM pública), politica, firma (base64) }. Se firma el JSON canónico de
// `politica` (claves ordenadas, sin espacios): la misma política da siempre los mismos bytes. La verificación es la
// de las versiones de Esme (actualizar/manifiesto.ts: verify de node con Ed25519 e idLlave), con OTRA llave: la de
// la organización. Ninguna llave de Esme, de las versiones ni del Faro entra aquí.
import { createHash, createPublicKey, sign, verify } from 'node:crypto'
import { idLlave } from '../actualizar/manifiesto'
import { leerPolitica, type Politica } from './politica'

export const FORMATO_SOBRE = 'esme-politica-firmada/1'

/** Lo que el ordenador recuerda de su organización: con qué llave firma y la última versión aceptada. */
export type Anclaje = { organizacion: string; nombre: string; llave: string; huella: string; version: number; sha256: string }
export type Verificacion = { ok: true; politica: Politica; anclaje: Anclaje; igual: boolean } | { ok: false; motivo: string }

/** JSON canónico (claves ordenadas, sin espacios). Admite decimales: los dólares de la política los llevan, y el
 *  número sale como lo escribe JSON.stringify, que es el de RFC 8785. */
export function canonicoJson(v: unknown): string {
  if (v === null) return 'null'
  if (typeof v === 'boolean') return v ? 'true' : 'false'
  if (typeof v === 'string') return JSON.stringify(v)
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new Error('El JSON canónico no admite infinitos ni NaN.')
    return JSON.stringify(v)
  }
  if (Array.isArray(v)) return `[${v.map(canonicoJson).join(',')}]`
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>
    const claves = Object.keys(o).filter((k) => o[k] !== undefined).sort()
    return `{${claves.map((k) => `${JSON.stringify(k)}:${canonicoJson(o[k])}`).join(',')}}`
  }
  throw new Error(`Valor que no cabe en JSON: ${typeof v}`)
}

const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex')

/** Firma una política (lo hace la organización, con su llave privada). Devuelve el texto del sobre. */
export function firmarPolitica(politica: unknown, privadaPem: string, publicaPem: string): string {
  const r = leerPolitica(politica)
  if (!r.ok) throw new Error(r.motivo)
  const firma = sign(null, Buffer.from(canonicoJson(politica), 'utf8'), privadaPem).toString('base64')
  return JSON.stringify({ formato: FORMATO_SOBRE, llave: publicaPem, politica, firma }, null, 2)
}

/** La huella corta de una llave pública (la misma cuenta que las versiones): la que la organización dice en voz alta. */
export const huellaDe = (publicaPem: string): string => idLlave(publicaPem)

/** Comprueba un sobre contra lo que el ordenador ya sabe de su organización (null: aún no se unió). `huellaEsperada`:
 *  la que dio la organización al invitar; con ella, ni la primera vez se acepta otra llave. */
export function verificarPolitica(texto: string, anclaje: Anclaje | null, o: { huellaEsperada?: string } = {}): Verificacion {
  let sobre: { formato?: unknown; llave?: unknown; politica?: unknown; firma?: unknown }
  try { sobre = JSON.parse(texto) } catch { return { ok: false, motivo: 'Eso no es una política: no es JSON.' } }
  if (!sobre || typeof sobre !== 'object' || sobre.formato !== FORMATO_SOBRE) {
    return { ok: false, motivo: 'Eso no es una política firmada de Esme (o es de una versión más nueva: actualiza Esme).' }
  }
  if (typeof sobre.llave !== 'string' || typeof sobre.firma !== 'string' || !sobre.politica || typeof sobre.politica !== 'object') {
    return { ok: false, motivo: 'A la política le falta la llave, la firma o las reglas.' }
  }
  let huella: string
  try {
    if (createPublicKey(sobre.llave).asymmetricKeyType !== 'ed25519') return { ok: false, motivo: 'La llave de la política no es Ed25519.' }
    huella = huellaDe(sobre.llave)
  } catch { return { ok: false, motivo: 'La llave de la política está dañada.' } }
  if (anclaje && huella !== anclaje.huella) {
    return { ok: false, motivo: `Esta política está firmada con otra llave (${huella}), no con la de tu organización (${anclaje.huella}): no se carga.` }
  }
  if (!anclaje && o.huellaEsperada && huella !== o.huellaEsperada.trim().toLowerCase()) {
    return { ok: false, motivo: `La llave de esta política (${huella}) no es la que te dio tu organización (${o.huellaEsperada}).` }
  }
  let canon: string
  try { canon = canonicoJson(sobre.politica) } catch { return { ok: false, motivo: 'La política lleva valores que no se pueden firmar.' } }
  let bien = false
  try { bien = verify(null, Buffer.from(canon, 'utf8'), sobre.llave, Buffer.from(sobre.firma, 'base64')) } catch { bien = false }
  if (!bien) return { ok: false, motivo: 'La firma de la política no cuadra: alguien la cambió después de firmarla. No se carga.' }
  const r = leerPolitica(sobre.politica)
  if (!r.ok) return r
  const p = r.politica, suma = sha256(canon)
  if (anclaje && p.organizacion.id !== anclaje.organizacion) {
    return { ok: false, motivo: `Esta política es de otra organización (${p.organizacion.id}), no de la tuya (${anclaje.organizacion}).` }
  }
  if (anclaje && p.version < anclaje.version) {
    return { ok: false, motivo: `Esta política es la versión ${p.version} y ya tienes la ${anclaje.version}: no se vuelve a una más vieja.` }
  }
  if (anclaje && p.version === anclaje.version && suma !== anclaje.sha256) {
    return { ok: false, motivo: `Esta política dice ser la versión ${p.version}, que ya tienes, pero con otras reglas: tu organización tiene que subir la versión.` }
  }
  const igual = !!anclaje && p.version === anclaje.version
  return { ok: true, politica: p, igual,
    anclaje: { organizacion: p.organizacion.id, nombre: p.organizacion.nombre, llave: sobre.llave, huella, version: p.version, sha256: suma } }
}
