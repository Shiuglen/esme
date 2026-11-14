import { describe, it, expect } from 'vitest'
import { generateKeyPairSync, sign } from 'node:crypto'
import { canonicoJson, firmarPolitica, huellaDe, verificarPolitica, type Anclaje } from './firma'

// Llaves de usar y tirar, hechas aquí: ninguna llave de verdad (de Esme, del Faro ni de nadie) entra en estas pruebas.
const par = () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  return { pub: publicKey.export({ type: 'spki', format: 'pem' }).toString(), priv: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() }
}
const ORG = par(), OTRA = par()
const politica = (version: number, extra: object = {}) => ({ formato: 'esme-politica/1', organizacion: { id: 'acme', nombre: 'Acme' }, version, gasto: { personaDia: 2.5 }, ...extra })
const firmada = (version: number, extra: object = {}, llaves = ORG) => firmarPolitica(politica(version, extra), llaves.priv, llaves.pub)
const anclar = (texto: string): Anclaje => { const v = verificarPolitica(texto, null); if (!v.ok) throw new Error(v.motivo); return v.anclaje }

describe('canonicoJson', () => {
  it('ordena las claves, sin espacios, con decimales', () => {
    expect(canonicoJson({ b: 1.5, a: [true, null, 'x'], c: undefined })).toBe('{"a":[true,null,"x"],"b":1.5}')
  })
  it('no admite NaN ni infinitos', () => {
    expect(() => canonicoJson({ a: Number.NaN })).toThrow()
  })
})

describe('firma válida', () => {
  it('la primera vez ancla la llave de la organización, su versión y su huella', () => {
    const v = verificarPolitica(firmada(3), null)
    expect(v).toMatchObject({ ok: true, igual: false, anclaje: { organizacion: 'acme', nombre: 'Acme', version: 3, huella: huellaDe(ORG.pub) } })
    expect(v.ok && v.politica.gasto?.personaDia).toBe(2.5)
  })
  it('una versión más nueva con la misma llave entra', () => {
    const a = anclar(firmada(3))
    expect(verificarPolitica(firmada(4, { esfuerzoMaximo: 'normal' }), a)).toMatchObject({ ok: true, anclaje: { version: 4 } })
  })
  it('la misma versión, igual, entra otra vez sin cambiar nada', () => {
    const t = firmada(3), a = anclar(t)
    expect(verificarPolitica(t, a)).toMatchObject({ ok: true, igual: true })
  })
  it('el orden de las claves y los espacios del sobre no importan: se firma lo canónico', () => {
    const s = JSON.parse(firmada(2))
    const reordenada = { gasto: s.politica.gasto, version: 2, organizacion: s.politica.organizacion, formato: s.politica.formato }
    expect(verificarPolitica(JSON.stringify({ ...s, politica: reordenada }), null).ok).toBe(true)
  })
  it('con la huella que dio la organización, la primera vez solo entra esa llave', () => {
    expect(verificarPolitica(firmada(1), null, { huellaEsperada: huellaDe(ORG.pub) }).ok).toBe(true)
    expect(verificarPolitica(firmada(1, {}, OTRA), null, { huellaEsperada: huellaDe(ORG.pub) }).ok).toBe(false)
  })
})

describe('firma inválida', () => {
  it('una regla cambiada después de firmar no entra', () => {
    const s = JSON.parse(firmada(3))
    s.politica.gasto.personaDia = 1000
    expect(verificarPolitica(JSON.stringify(s), null)).toMatchObject({ ok: false, motivo: expect.stringContaining('no cuadra') })
  })
  it('un byte de la firma cambiado no entra', () => {
    const s = JSON.parse(firmada(3))
    const b = Buffer.from(s.firma, 'base64'); b[5] ^= 1; s.firma = b.toString('base64')
    expect(verificarPolitica(JSON.stringify(s), null).ok).toBe(false)
  })
  it('firmada con otra llave que la anclada no entra, aunque sea más nueva', () => {
    const a = anclar(firmada(3))
    expect(verificarPolitica(firmada(9, {}, OTRA), a)).toMatchObject({ ok: false, motivo: expect.stringContaining('otra llave') })
  })
  it('la llave de otro y la firma de otro (sobre recompuesto) no entra', () => {
    const s = JSON.parse(firmada(3, {}, OTRA)); s.llave = ORG.pub
    expect(verificarPolitica(JSON.stringify(s), null).ok).toBe(false)
  })
  it('una llave que no es Ed25519 no entra', () => {
    const { publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
    const s = JSON.parse(firmada(1)); s.llave = publicKey.export({ type: 'spki', format: 'pem' }).toString()
    expect(verificarPolitica(JSON.stringify(s), null)).toMatchObject({ ok: false, motivo: expect.stringContaining('Ed25519') })
  })
  it('sin formato, sin firma o sin JSON, una frase clara', () => {
    expect(verificarPolitica('no', null).ok).toBe(false)
    expect(verificarPolitica(JSON.stringify(politica(1)), null).ok).toBe(false)
    const s = JSON.parse(firmada(1)); delete s.firma
    expect(verificarPolitica(JSON.stringify(s), null)).toMatchObject({ ok: false, motivo: expect.stringContaining('falta') })
  })
  it('bien firmada pero con reglas que esta versión no entiende, no entra', () => {
    const p = { ...politica(1), reglaNueva: 1 }
    const t = JSON.stringify({ formato: 'esme-politica-firmada/1', llave: ORG.pub, politica: p,
      firma: sign(null, Buffer.from(canonicoJson(p)), ORG.priv).toString('base64') })
    expect(verificarPolitica(t, null).ok).toBe(false)
  })
})

describe('anti-retroceso', () => {
  it('una versión más vieja que la que tienes no entra, aunque esté bien firmada', () => {
    const a = anclar(firmada(5))
    expect(verificarPolitica(firmada(4, { permitirQuitar: true }), a)).toMatchObject({ ok: false, motivo: expect.stringContaining('más vieja') })
  })
  it('la misma versión con otras reglas no entra: hay que subir la versión', () => {
    const a = anclar(firmada(5))
    expect(verificarPolitica(firmada(5, { permitirQuitar: true }), a)).toMatchObject({ ok: false, motivo: expect.stringContaining('subir la versión') })
  })
  it('otra organización con la misma llave no se cuela', () => {
    const a = anclar(firmada(5))
    expect(verificarPolitica(firmarPolitica({ ...politica(6), organizacion: { id: 'otra', nombre: 'Otra' } }, ORG.priv, ORG.pub), a).ok).toBe(false)
  })
})
