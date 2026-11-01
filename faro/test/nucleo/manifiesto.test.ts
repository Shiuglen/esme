import { generateKeyPairSync } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { canonico, esCanonico } from '../../src/nucleo/canonico.ts'
import { firmarManifiesto, idLlave, leerManifiesto, nombreSeguro, problemas, type Manifiesto } from '../../src/nucleo/manifiesto.ts'
import { compararSemver, leerSemver } from '../../src/nucleo/semver.ts'

const vectores = JSON.parse(readFileSync(join(import.meta.dirname, '../vectores/manifiestos.json'), 'utf8')) as {
  vectores: { nombre: string; texto: string; firma: string; llaves: string[]; ok: boolean }[]
}

describe('JSON canónico', () => {
  it('ordena claves, quita espacios y deja los arrays en su orden', () => {
    expect(canonico({ b: 1, a: [3, { z: true, y: null }], c: 'ñ"' })).toBe('{"a":[3,{"y":null,"z":true}],"b":1,"c":"ñ\\""}')
  })
  it('rechaza decimales y números que no son seguros', () => {
    expect(() => canonico({ a: 1.5 })).toThrow(/enteros/)
    expect(() => canonico({ a: 2 ** 60 })).toThrow(/enteros/)
    expect(() => canonico({ a: Number.NaN })).toThrow()
  })
  it('se salta lo indefinido y reconoce su propia forma', () => {
    expect(canonico({ a: undefined, b: 2 })).toBe('{"b":2}')
    expect(esCanonico('{"a":1,"b":2}')).toBe(true)
    expect(esCanonico('{"b":2,"a":1}')).toBe(false)
    expect(esCanonico('{"a": 1}')).toBe(false)
    expect(esCanonico('no es json')).toBe(false)
  })
})

describe('semver', () => {
  it('ordena como semver 2.0', () => {
    const orden = ['0.9.9', '1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta', '1.0.0-beta.2', '1.0.0-beta.11', '1.0.0-rc.1', '1.0.0', '1.0.1', '1.1.0', '2.0.0']
    for (let i = 0; i + 1 < orden.length; i++) {
      expect(compararSemver(orden[i], orden[i + 1]), `${orden[i]} < ${orden[i + 1]}`).toBeLessThan(0)
      expect(compararSemver(orden[i + 1], orden[i])).toBeGreaterThan(0)
    }
    expect(compararSemver('1.2.3+abc', '1.2.3')).toBe(0)
  })
  it('rechaza lo que no es una versión', () => {
    for (const v of ['1.2', '01.2.3', '1.2.3-', 'v1.2.3', '', '1.2.3-01']) expect(leerSemver(v), v).toBeNull()
    expect(() => compararSemver('1.2', '1.2.3')).toThrow(/no válida/)
  })
})

describe('manifiesto', () => {
  for (const v of vectores.vectores) {
    it(`vector «${v.nombre}» → ${v.ok ? 'vale' : 'no vale'}`, () => {
      expect(leerManifiesto(v.texto, v.firma, v.llaves).ok).toBe(v.ok)
    })
  }

  const par = () => generateKeyPairSync('ed25519')
  const k = par()
  const privada = k.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
  const publica = k.publicKey.export({ type: 'spki', format: 'pem' }) as string
  const sha = Buffer.alloc(64, 7).toString('base64')
  const m: Manifiesto = { formato: 'esme-version/1', producto: 'esme', canal: 'estable', version: '1.0.0', serie: 1,
    emitido: '2026-10-31T00:00:00.000Z', llave: idLlave(publica), notas_sha256: 'b'.repeat(64),
    ficheros: [{ nombre: 'esme_1.0.0_amd64.deb', sha512: sha, sistema: 'linux-x64', tamano: 10 }] }

  it('firma y lee de vuelta lo mismo', () => {
    const f = firmarManifiesto(m, privada)
    const r = leerManifiesto(f.texto, f.firma, [publica])
    expect(r).toEqual({ ok: true, manifiesto: m })
  })
  it('no deja firmar ni leer un manifiesto mal formado', () => {
    expect(() => firmarManifiesto({ ...m, canal: 'dev' }, privada)).toThrow(/no es de esme/)
    expect(problemas({ ...m, extra: 1 })).toContain('campo desconocido: extra')
    expect(problemas({ ...m, producto: 'esme-dev', canal: 'estable', ficheros: [{ ...m.ficheros[0], nombre: 'Esme-Dev-1.0.0-amd64.deb' }] })).toEqual(['el canal «estable» no es de esme-dev'])
    expect(problemas({ ...m, ficheros: [...m.ficheros, m.ficheros[0]] })).toContain('fichero repetido: esme_1.0.0_amd64.deb')
    expect(problemas({ ...m, ficheros: [{ ...m.ficheros[0], sha512: 'corto' }] })[0]).toMatch(/sha512/)
    expect(problemas({ ...m, serie: 0 })).toContain('serie no válida')
    expect(problemas({ ...m, version: '1.0' })).toContain('versión no válida')
  })
  it('una versión de Esme no lleva instaladores de Esme Dev, ni al revés', () => {
    // «firmar» sobre una carpeta con las dos ediciones metía Esme-Dev-0.3.0-x64.exe en la estable pública.
    const con = (producto: 'esme' | 'esme-dev', nombres: string[]) => problemas({ ...m, producto, canal: producto === 'esme' ? 'estable' : 'dev',
      ficheros: nombres.map((nombre) => ({ ...m.ficheros[0], nombre })) })
    // También con otra puntuación delante o en medio («Esme--Dev», «(Esme-Dev)»): el nombre lo admite nombreSeguro.
    for (const n of ['Esme-Dev-1.0.0-x64.exe', 'esme-dev-1.0.0-x86_64.AppImage', 'ESME-DEV-1.0.0-amd64.deb', 'Esme Dev Setup 1.0.0.exe', 'Esme-Dev-1.0.0-x64.exe.blockmap',
      'Esme--Dev-1.0.0-x64.exe', '(Esme-Dev)-1.0.0-x64.exe', 'Esme.Dev-1.0.0-arm64.zip', '_Esme_Dev_1.0.0_amd64.deb', '1Esme-Dev-1.0.0-x64.exe', 'Esme - Dev 1.0.0.exe']) {
      expect(con('esme', ['esme_1.0.0_amd64.deb', n]), n).toEqual([`fichero de Esme Dev en una versión de Esme: ${n}`])
    }
    for (const n of ['Esme-1.0.0-x86_64.AppImage', 'esme_1.0.0_amd64.deb', 'Esme Setup 1.0.0.exe', 'Esme-Devolver-1.0.0.zip']) {
      expect(con('esme-dev', ['Esme-Dev-1.0.0-x86_64.AppImage', n]), n).toEqual([`fichero que no es de Esme Dev en una versión de Esme Dev: ${n}`])
    }
    expect(con('esme', ['Esme-1.0.0-x86_64.AppImage', 'esme_1.0.0_amd64.deb', 'Esme Setup 1.0.0.exe', 'Esme Setup 1.0.0.exe.blockmap', 'Esme-1.0.0-arm64-mac.zip'])).toEqual([])
    expect(con('esme-dev', ['Esme-Dev-1.0.0-x86_64.AppImage', 'Esme-Dev-1.0.0-amd64.deb', 'Esme-Dev-1.0.0-x64.exe', 'Esme-Dev-1.0.0-arm64.zip'])).toEqual([])
  })
  it('los nombres de fichero no pueden salirse de su carpeta', () => {
    for (const n of ['../x', 'a/b', 'a\\b', '.oculto', '', ' x', 'x ', 'a\nb', 'a..b', 'x'.repeat(201)]) expect(nombreSeguro(n), JSON.stringify(n)).toBe(false)
    for (const n of ['Esme Setup 0.3.0.exe', 'esme_0.3.0_amd64.deb', 'Esme-0.3.0-x86_64.AppImage', 'Esme-0.3.0-arm64.dmg']) expect(nombreSeguro(n), n).toBe(true)
  })
  it('la firma ata el texto exacto: cambiar el canal o la versión la rompe', () => {
    const f = firmarManifiesto(m, privada)
    const otro = firmarManifiesto({ ...m, version: '1.0.1' }, privada)
    expect(leerManifiesto(otro.texto, f.firma, [publica]).ok).toBe(false)
    expect(leerManifiesto(f.texto, f.firma, [par().publicKey.export({ type: 'spki', format: 'pem' }) as string])).toMatchObject({ ok: false, motivo: expect.stringMatching(/llave que no conozco/) })
  })
})
