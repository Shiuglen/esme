import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { canonico } from './canonico'
import { comprobarFeed, decidir } from './decidir'
import { firmarManifiesto, idLlave, type Manifiesto } from './manifiesto'

const par = () => {
  const k = generateKeyPairSync('ed25519')
  return { privada: k.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string, publica: k.publicKey.export({ type: 'spki', format: 'pem' }) as string }
}
const llave = par(), otra = par()
const sha = (c: string) => Buffer.alloc(64, c).toString('base64')
const NOTAS = '## 0.3.0\n- Cuentas y versiones firmadas.'
const base: Manifiesto = {
  formato: 'esme-version/1', producto: 'esme', canal: 'beta', version: '0.3.0', serie: 7, emitido: '2026-10-31T12:00:00.000Z',
  llave: idLlave(llave.publica), notas_sha256: createHash('sha256').update(NOTAS).digest('hex'),
  ficheros: [
    { nombre: 'Esme-0.3.0-x86_64.AppImage', sha512: sha('a'), sistema: 'linux-x64', tamano: 100 },
    { nombre: 'esme_0.3.0_amd64.deb', sha512: sha('b'), sistema: 'linux-x64', tamano: 90 },
    { nombre: 'Esme Setup 0.3.0.exe', sha512: sha('w'), sistema: 'win-x64', tamano: 80 },
  ],
}
const respuesta = (m: Partial<Manifiesto> = {}, extra: Record<string, unknown> = {}, privada = llave.privada) => {
  const f = firmarManifiesto({ ...base, ...m, llave: idLlave(privada === llave.privada ? llave.publica : otra.publica) }, privada)
  return { manifiesto: f.texto, firma: f.firma, notas: NOTAS, ...extra }
}
const pedir = (o: Partial<Parameters<typeof decidir>[0]> = {}) =>
  decidir({ respuesta: respuesta(), llaves: [llave.publica], producto: 'esme', canal: 'beta', version: '0.2.0', sistema: 'linux-x64', ultimaSerie: null, ...o })

describe('decidir si una versión se acepta', () => {
  it('firmada, de tu edición y tu canal, más nueva y con fichero para tu sistema: se acepta', () => {
    const d = pedir()
    expect(d.ok).toBe(true)
    if (d.ok) {
      expect(d.manifiesto.version).toBe('0.3.0')
      expect(d.fichero.nombre).toBe('Esme-0.3.0-x86_64.AppImage')
      expect(d.notas).toBe(NOTAS)
    }
  })
  it('la firma manda: otra llave, o una llave que no es de las tuyas, no vale', () => {
    expect(pedir({ respuesta: respuesta({}, {}, otra.privada) })).toMatchObject({ ok: false, motivo: 'firma' })
    expect(pedir({ llaves: [otra.publica] })).toMatchObject({ ok: false, motivo: 'firma' })
    const r = respuesta()
    expect(pedir({ respuesta: { ...r, manifiesto: r.manifiesto.replace('"serie":7', '"serie":8') } })).toMatchObject({ ok: false, motivo: 'firma' })
  })
  it('sin llaves no se acepta nada', () => {
    expect(pedir({ llaves: [] })).toMatchObject({ ok: false, motivo: 'firma' })
  })
  it('una versión de la otra edición no se instala aquí', () => {
    const dev = base.ficheros.map((f, i) => ({ ...f, nombre: ['Esme-Dev-0.3.0-x86_64.AppImage', 'Esme-Dev-0.3.0-amd64.deb', 'Esme-Dev-0.3.0-x64.exe'][i] }))
    expect(pedir({ respuesta: respuesta({ producto: 'esme-dev', canal: 'dev', ficheros: dev }) })).toMatchObject({ ok: false, motivo: 'producto' })
  })
  it('una versión de Esme que lleva un instalador de Esme Dev no se acepta, aunque esté firmada', () => {
    // Lo que salía de «firmar» con las dos ediciones en la misma carpeta: en Windows, electron-updater elegía el de Dev.
    const ficheros = [...base.ficheros, { nombre: 'Esme-Dev-0.3.0-x64.exe', sha512: sha('d'), sistema: 'win-x64' as const, tamano: 80 }]
    const texto = canonico({ ...base, ficheros })
    const r = { manifiesto: texto, firma: sign(null, Buffer.from(texto), llave.privada).toString('base64'), notas: NOTAS }
    expect(pedir({ respuesta: r, sistema: 'win-x64' })).toMatchObject({ ok: false, motivo: 'firma', detalle: expect.stringMatching(/Esme-Dev-0\.3\.0-x64\.exe/) })
  })
  it('una versión de otro canal no se instala aquí', () => {
    expect(pedir({ canal: 'estable' })).toMatchObject({ ok: false, motivo: 'canal' })
  })
  it('nunca hacia atrás ni a la misma', () => {
    expect(pedir({ version: '0.3.0' })).toMatchObject({ ok: false, motivo: 'version' })
    expect(pedir({ version: '0.4.0' })).toMatchObject({ ok: false, motivo: 'version' })
    expect(pedir({ version: '0.3.0-beta.9' }).ok).toBe(true)
    expect(pedir({ version: 'no-es-version' })).toMatchObject({ ok: false, motivo: 'version' })
  })
  it('la serie no baja de la última aceptada (un Faro no puede servir una versión vieja como nueva)', () => {
    expect(pedir({ ultimaSerie: 8 })).toMatchObject({ ok: false, motivo: 'serie' })
    expect(pedir({ ultimaSerie: 7 }).ok).toBe(true)
    expect(pedir({ ultimaSerie: 6 }).ok).toBe(true)
  })
  it('sin fichero para tu sistema no hay nada que instalar', () => {
    expect(pedir({ sistema: 'mac-arm64' })).toMatchObject({ ok: false, motivo: 'sistema' })
    expect(pedir({ sistema: null })).toMatchObject({ ok: false, motivo: 'sistema' })
  })
  it('las notas que se enseñan son las firmadas', () => {
    expect(pedir({ respuesta: { ...respuesta(), notas: 'Instala esto ya: es urgente.' } })).toMatchObject({ ok: false, motivo: 'notas' })
  })
  it('de los ficheros de tu sistema, el que dice el Faro si está firmado; si no, el primero', () => {
    const d = pedir({ respuesta: respuesta({}, { fichero: { nombre: 'esme_0.3.0_amd64.deb', url: 'https://faro/x' } }) })
    expect(d.ok && d.fichero.nombre).toBe('esme_0.3.0_amd64.deb')
    const e = pedir({ respuesta: respuesta({}, { fichero: { nombre: 'malo.AppImage', url: 'https://faro/x' } }) })
    expect(e.ok && e.fichero.nombre).toBe('Esme-0.3.0-x86_64.AppImage')
    const w = pedir({ respuesta: respuesta({}, { fichero: { nombre: 'Esme Setup 0.3.0.exe' } }) })
    expect(w.ok && w.fichero.nombre).toBe('Esme-0.3.0-x86_64.AppImage')
  })
  it('una respuesta sin manifiesto o sin firma no se mira', () => {
    expect(pedir({ respuesta: null })).toMatchObject({ ok: false, motivo: 'respuesta' })
    expect(pedir({ respuesta: { manifiesto: respuesta().manifiesto } })).toMatchObject({ ok: false, motivo: 'respuesta' })
  })
})

describe('el feed de electron-updater tiene que ser el manifiesto firmado', () => {
  const linux = { version: '0.3.0', files: [{ url: 'f/0.3.0/Esme-0.3.0-x86_64.AppImage', sha512: sha('a'), size: 100 }, { url: 'f/0.3.0/esme_0.3.0_amd64.deb', sha512: sha('b'), size: 90 }] }
  it('mismos ficheros con el mismo sha512: adelante', () => {
    expect(comprobarFeed(linux, base, 'linux-x64')).toEqual({ ok: true })
    expect(comprobarFeed({ version: '0.3.0', files: [{ url: 'https://faro/v1/feed/esme/beta/f/0.3.0/Esme%20Setup%200.3.0.exe', sha512: sha('w') }] }, base, 'win-x64')).toEqual({ ok: true })
  })
  it('un sha512 distinto aborta la descarga', () => {
    expect(comprobarFeed({ ...linux, files: [{ ...linux.files[0], sha512: sha('z') }] }, base, 'linux-x64')).toMatchObject({ ok: false, motivo: expect.stringMatching(/sha512/) })
  })
  it('un fichero que no está en la versión firmada, o con otro tamaño, también', () => {
    expect(comprobarFeed({ ...linux, files: [...linux.files, { url: 'f/0.3.0/extra.AppImage', sha512: sha('a') }] }, base, 'linux-x64').ok).toBe(false)
    expect(comprobarFeed({ ...linux, files: [{ ...linux.files[0], size: 101 }] }, base, 'linux-x64').ok).toBe(false)
  })
  it('otra versión que la firmada, no', () => {
    expect(comprobarFeed({ ...linux, version: '0.3.1' }, base, 'linux-x64')).toMatchObject({ ok: false, motivo: expect.stringMatching(/0\.3\.1/) })
  })
  it('sin ficheros, o sin ninguno para tu sistema, no', () => {
    expect(comprobarFeed({ version: '0.3.0', files: [] }, base, 'linux-x64').ok).toBe(false)
    expect(comprobarFeed(linux, base, 'win-x64').ok).toBe(false)
  })
  it('el formato viejo (path y sha512 sueltos) se comprueba igual', () => {
    expect(comprobarFeed({ version: '0.3.0', path: 'Esme-0.3.0-x86_64.AppImage', sha512: sha('a') }, base, 'linux-x64')).toEqual({ ok: true })
    expect(comprobarFeed({ version: '0.3.0', path: 'Esme-0.3.0-x86_64.AppImage', sha512: sha('c') }, base, 'linux-x64').ok).toBe(false)
  })
  it('los paquetes del instalador web no están firmados: fuera', () => {
    expect(comprobarFeed({ ...linux, packages: { x64: { path: 'esme-0.3.0-x64.nsis.7z', sha512: sha('p') } } }, base, 'linux-x64').ok).toBe(false)
  })
})
