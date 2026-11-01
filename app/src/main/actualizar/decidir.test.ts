import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { canonico } from './canonico'
import { comprobarFeed, decidir, type InfoFeed } from './decidir'
import { firmarManifiesto, idLlave, type Manifiesto, type Sistema } from './manifiesto'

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

describe('el feed solo trae lo de tu sistema, y el actualizador baja lo que instala', () => {
  // Lo que sale de electron-builder para cada sistema: solo el exe, el dmg y el zip de mac traen su .blockmap aparte.
  const NOMBRES: [string, Sistema][] = [
    ['Esme-0.3.0-x86_64.AppImage', 'linux-x64'], ['esme_0.3.0_amd64.deb', 'linux-x64'],
    ['Esme-0.3.0-arm64.AppImage', 'linux-arm64'], ['esme_0.3.0_arm64.deb', 'linux-arm64'],
    ['Esme Setup 0.3.0.exe', 'win-x64'], ['Esme Setup 0.3.0.exe.blockmap', 'win-x64'],
    ['Esme-0.3.0-arm64-mac.zip', 'mac-arm64'], ['Esme-0.3.0-arm64-mac.zip.blockmap', 'mac-arm64'], ['Esme-0.3.0-arm64.dmg', 'mac-arm64'], ['Esme-0.3.0-arm64.dmg.blockmap', 'mac-arm64'],
    ['Esme-0.3.0-mac.zip', 'mac-x64'], ['Esme-0.3.0-mac.zip.blockmap', 'mac-x64'], ['Esme-0.3.0.dmg', 'mac-x64'], ['Esme-0.3.0.dmg.blockmap', 'mac-x64'],
  ]
  const conFicheros = (lista: [string, Sistema][]): Manifiesto => ({ ...base, ficheros: lista.map(([nombre, sistema], i) => ({ nombre, sistema, sha512: sha(String.fromCharCode(65 + i)), tamano: 100 + i })) })
  const real = conFicheros(NOMBRES)
  // Un fichero de Linux que no es instalador (electron-builder no lo saca, pero nada impide firmarlo): es lo que
  // AppImageUpdater cogería si en el feed no hay AppImage.
  const conRaro = conFicheros([...NOMBRES, ['Esme-0.3.0-x86_64.AppImage.blockmap', 'linux-x64']])
  const entrada = (m: Manifiesto, nombre: string) => { const f = m.ficheros.find((x) => x.nombre === nombre)!; return { url: `f/0.3.0/${encodeURIComponent(nombre)}`, sha512: f.sha512, size: f.tamano } }
  const feed = (m: Manifiesto, ...nombres: string[]): InfoFeed => ({ version: '0.3.0', files: nombres.map((n) => entrada(m, n)) })
  /** Como lo sirve el Faro (faro/src/versiones/feed.ts): cada yml con todos los ficheros recibidos de sus sistemas. */
  const DEL_FARO: Record<string, Sistema[]> = { 'latest-linux.yml': ['linux-x64'], 'latest-linux-arm64.yml': ['linux-arm64'], 'latest.yml': ['win-x64'], 'latest-mac.yml': ['mac-arm64', 'mac-x64'] }
  const delFaro = (m: Manifiesto, yml: string) => feed(m, ...m.ficheros.filter((f) => DEL_FARO[yml].includes(f.sistema)).map((f) => f.nombre))

  it('lo que sirve el Faro para cada sistema se acepta (en macOS, con las dos arquitecturas)', () => {
    // El reparto de ficheros por yml es el del Faro, letra por letra.
    const delFaroFuente = readFileSync(resolve(import.meta.dirname, '../../../../faro/src/versiones/feed.ts'), 'utf8')
    for (const [yml, sistemas] of Object.entries(DEL_FARO)) expect(delFaroFuente).toContain(`'${yml}': [${sistemas.map((x) => `'${x}'`).join(', ')}],`)
    expect(delFaroFuente.match(/'latest[^']*\.yml':/g)).toHaveLength(Object.keys(DEL_FARO).length)
    expect(comprobarFeed(delFaro(real, 'latest-linux.yml'), real, 'linux-x64')).toEqual({ ok: true })
    expect(comprobarFeed(delFaro(real, 'latest-linux-arm64.yml'), real, 'linux-arm64')).toEqual({ ok: true })
    expect(comprobarFeed(delFaro(real, 'latest.yml'), real, 'win-x64')).toEqual({ ok: true })
    expect(comprobarFeed(delFaro(real, 'latest-mac.yml'), real, 'mac-arm64')).toEqual({ ok: true })
    expect(comprobarFeed(delFaro(real, 'latest-mac.yml'), real, 'mac-x64')).toEqual({ ok: true })
    // Con un .blockmap de Linux firmado, mientras esté su AppImage, también.
    expect(comprobarFeed(delFaro(conRaro, 'latest-linux.yml'), conRaro, 'linux-x64')).toEqual({ ok: true })
  })
  it('un fichero firmado de otro sistema no se descarga: su sha512 cuadra, pero el actualizador lo pondría en el sitio del tuyo', () => {
    // El .exe en Linux: AppImageUpdater no encuentra AppImage, coge el .exe, borra tu AppImage y deja Esme sin arrancar.
    expect(comprobarFeed(feed(real, 'Esme Setup 0.3.0.exe', 'esme_0.3.0_amd64.deb'), real, 'linux-x64')).toMatchObject({ ok: false, motivo: expect.stringMatching(/«Esme Setup 0\.3\.0\.exe» es para win-x64/) })
    expect(comprobarFeed(feed(real, 'Esme-0.3.0-arm64.AppImage', 'esme_0.3.0_amd64.deb'), real, 'linux-x64')).toMatchObject({ ok: false, motivo: expect.stringMatching(/linux-arm64/) })
    expect(comprobarFeed(feed(real, 'Esme-0.3.0-arm64-mac.zip', 'Esme Setup 0.3.0.exe'), real, 'win-x64')).toMatchObject({ ok: false, motivo: expect.stringMatching(/mac-arm64/) })
    expect(comprobarFeed(feed(real, 'Esme-0.3.0-x86_64.AppImage', 'Esme-0.3.0-arm64-mac.zip'), real, 'mac-arm64')).toMatchObject({ ok: false, motivo: expect.stringMatching(/linux-x64/) })
  })
  it('si falta lo que instala tu actualizador, no coge otro fichero en su lugar', () => {
    expect(comprobarFeed(feed(conRaro, 'esme_0.3.0_amd64.deb', 'Esme-0.3.0-x86_64.AppImage.blockmap'), conRaro, 'linux-x64'))
      .toMatchObject({ ok: false, motivo: expect.stringMatching(/falta el \.AppImage .*«Esme-0\.3\.0-x86_64\.AppImage\.blockmap»/) })
    expect(comprobarFeed(feed(real, 'Esme Setup 0.3.0.exe.blockmap'), real, 'win-x64')).toMatchObject({ ok: false, motivo: expect.stringMatching(/falta el \.exe/) })
    expect(comprobarFeed(feed(real, 'Esme-0.3.0-arm64.dmg', 'Esme-0.3.0-arm64.dmg.blockmap'), real, 'mac-arm64')).toMatchObject({ ok: false, motivo: expect.stringMatching(/falta el \.zip/) })
  })
  // electron-updater mira la ruta tal cual llega (sin decodificar) para saber el tipo y la arquitectura de un fichero; la
  // firma, el nombre decodificado. Las dos lecturas tienen que ser la misma.
  const con = (m: Manifiesto, nombre: string, url: string) => ({ ...entrada(m, nombre), url })
  it('el nombre va en el feed escrito como lo escribe el Faro: otra escritura del mismo fichero no vale', () => {
    expect(comprobarFeed({ version: '0.3.0', files: [con(real, 'Esme-0.3.0-x86_64.AppImage', 'f/0.3.0/Esme-0.3.0-x86_64.AppImag%65'), entrada(real, 'esme_0.3.0_amd64.deb')] }, real, 'linux-x64'))
      .toMatchObject({ ok: false, motivo: expect.stringMatching(/«Esme-0\.3\.0-x86_64\.AppImage» está escrito de otra forma/) })
    expect(comprobarFeed({ version: '0.3.0', files: [con(real, 'Esme Setup 0.3.0.exe', 'f/0.3.0/Esme%20Setup%200.3.0.ex%65')] }, real, 'win-x64'))
      .toMatchObject({ ok: false, motivo: expect.stringMatching(/está escrito de otra forma/) })
    expect(comprobarFeed({ version: '0.3.0', files: [con(real, 'Esme-0.3.0-arm64-mac.zip', 'f/0.3.0/Esme-0.3.0-%61rm64-mac.zip'), entrada(real, 'Esme-0.3.0-arm64.dmg')] }, real, 'mac-arm64'))
      .toMatchObject({ ok: false, motivo: expect.stringMatching(/está escrito de otra forma/) })
    // Los espacios sin escapar los escribe igual la URL: es el mismo nombre que da el Faro.
    expect(comprobarFeed({ version: '0.3.0', files: [con(real, 'Esme Setup 0.3.0.exe', 'f/0.3.0/Esme Setup 0.3.0.exe')] }, real, 'win-x64')).toEqual({ ok: true })
    // El Faro escribe cada nombre con encodeURIComponent; con todo lo que admite un nombre firmado (nombreSeguro), pasa.
    const delFaroFuente = readFileSync(resolve(import.meta.dirname, '../../../../faro/src/versiones/feed.ts'), 'utf8')
    expect(delFaroFuente).toContain('/${encodeURIComponent(nombre)}`')
    const raro = conFicheros([['Esme (prueba)+1_a-b 0.3.0.exe', 'win-x64']])
    expect(comprobarFeed(feed(raro, 'Esme (prueba)+1_a-b 0.3.0.exe'), raro, 'win-x64')).toEqual({ ok: true })
    expect(comprobarFeed({ version: '0.3.0', files: [con(raro, 'Esme (prueba)+1_a-b 0.3.0.exe', 'f/0.3.0/Esme%20(prueba)+1_a-b%200.3.0.exe')] }, raro, 'win-x64').ok).toBe(false)
  })
  it('macOS: la dirección no esconde ni inventa la arquitectura de un fichero', () => {
    // «%61rm64» es «arm64» para la firma pero no para MacUpdater: en un Mac Intel dejaría el zip de Apple Silicon entre los
    // suyos y lo instalaría encima de tu Esme, que ya no arrancaría.
    const disfrazado = con(real, 'Esme-0.3.0-arm64-mac.zip', 'f/0.3.0/Esme-0.3.0-%61rm64-mac.zip')
    expect(comprobarFeed({ version: '0.3.0', files: [disfrazado, entrada(real, 'Esme-0.3.0.dmg')] }, real, 'mac-x64').ok).toBe(false)
    expect(comprobarFeed({ version: '0.3.0', files: [disfrazado, entrada(real, 'Esme-0.3.0-mac.zip'), entrada(real, 'Esme-0.3.0.dmg')] }, real, 'mac-x64').ok).toBe(false)
    // Al revés: un «arm64» en la carpeta o en la consulta hace pasar el zip de Intel por uno de Apple Silicon.
    for (const url of ['f/arm64/../0.3.0/Esme-0.3.0-mac.zip', 'f/0.3.0/Esme-0.3.0-mac.zip?arm64', '/v1/feed/esme/beta/f/0.3.0/Esme-0.3.0-mac.zip#arm64']) {
      expect(comprobarFeed({ version: '0.3.0', files: [con(real, 'Esme-0.3.0-mac.zip', url), entrada(real, 'Esme-0.3.0-arm64.dmg')] }, real, 'mac-arm64'))
        .toMatchObject({ ok: false, motivo: expect.stringMatching(/«Esme-0\.3\.0-mac\.zip» engaña al actualizador sobre su arquitectura/) })
    }
  })
  it('macOS: solo se exige lo que miraría el actualizador de tu Mac', () => {
    // En Apple Silicon, MacUpdater se queda con lo de arm64: que falte el zip de Intel no le afecta.
    const sinZipIntel = feed(real, 'Esme-0.3.0-arm64-mac.zip', 'Esme-0.3.0.dmg', 'Esme-0.3.0.dmg.blockmap')
    expect(comprobarFeed(sinZipIntel, real, 'mac-arm64')).toEqual({ ok: true })
    // En un Mac Intel sí: cogería el .blockmap en lugar del zip.
    expect(comprobarFeed(sinZipIntel, real, 'mac-x64')).toMatchObject({ ok: false, motivo: expect.stringMatching(/falta el \.zip/) })
    // Una Esme de Intel puede ir en Apple Silicon con Rosetta, y entonces su actualizador mira lo de arm64: tiene que estar el zip.
    expect(comprobarFeed(feed(real, 'Esme-0.3.0-mac.zip', 'Esme-0.3.0-arm64.dmg', 'Esme-0.3.0-arm64.dmg.blockmap'), real, 'mac-x64'))
      .toMatchObject({ ok: false, motivo: expect.stringMatching(/falta el \.zip/) })
  })

  // Contra el electron-updater de verdad (el mismo findFile y el mismo filtro por arquitectura de macOS): con cualquier
  // mezcla de ficheros firmados, también con direcciones escritas para engañar, si comprobarFeed deja descargar, lo que
  // elegiría el actualizador de ese sistema es un instalador de su tipo firmado para él. En macOS, una Esme de Intel que va
  // en Apple Silicon con Rosetta puede recibir la de arm64 (corre nativa): es lo que hace electron-builder a propósito.
  const requerir = createRequire(import.meta.url)
  const { findFile, resolveFiles } = requerir('electron-updater/out/providers/Provider.js') as {
    findFile(files: unknown[], ext: string, no?: string[]): { url: URL } | undefined; resolveFiles(info: unknown, base: URL): unknown[] }
  const { MacUpdater } = requerir('electron-updater/out/MacUpdater.js') as { MacUpdater: { filterFilesForArch(files: unknown[], arm: boolean): unknown[] } }
  type Escenario = { como: string; ext: string; no?: string[]; arm?: boolean; vale: (s: Sistema) => boolean }
  const appImage = { ext: 'AppImage', no: ['rpm', 'deb', 'pacman'] }, deb = { ext: 'deb', no: ['AppImage', 'rpm', 'pacman'] }, zip = { ext: 'zip', no: ['pkg', 'dmg'] }
  const ESCENARIOS: Record<Sistema, Escenario[]> = {
    'linux-x64': [{ como: 'AppImage', ...appImage, vale: (s) => s === 'linux-x64' }, { como: 'deb', ...deb, vale: (s) => s === 'linux-x64' }],
    'linux-arm64': [{ como: 'AppImage', ...appImage, vale: (s) => s === 'linux-arm64' }, { como: 'deb', ...deb, vale: (s) => s === 'linux-arm64' }],
    'win-x64': [{ como: 'NSIS', ext: 'exe', vale: (s) => s === 'win-x64' }],
    'mac-arm64': [{ como: 'Apple Silicon', ...zip, arm: true, vale: (s) => s === 'mac-arm64' }],
    'mac-x64': [{ como: 'Intel', ...zip, arm: false, vale: (s) => s === 'mac-x64' }, { como: 'Rosetta', ...zip, arm: true, vale: (s) => s.startsWith('mac-') }],
  }
  const BASE = new URL('https://faro.esme.app/v1/feed/esme/beta/')
  const subconjuntos = <T>(xs: T[]): T[][] => xs.reduce<T[][]>((acc, x) => [...acc, ...acc.map((s) => [...s, x])], [[]])
  // Un nombre va con la dirección que le da el Faro; [nombre, dirección], con la que escribiría un Faro malo.
  const POZO: Record<Sistema, (string | [string, string])[]> = {
    'linux-x64': ['Esme-0.3.0-x86_64.AppImage', 'esme_0.3.0_amd64.deb', 'Esme-0.3.0-x86_64.AppImage.blockmap', 'Esme-0.3.0-arm64.AppImage', 'Esme Setup 0.3.0.exe', 'Esme-0.3.0-arm64-mac.zip',
      ['Esme-0.3.0-x86_64.AppImage', 'f/0.3.0/Esme-0.3.0-x86_64.AppImag%65']],
    'linux-arm64': ['Esme-0.3.0-arm64.AppImage', 'esme_0.3.0_arm64.deb', 'Esme-0.3.0-x86_64.AppImage', 'esme_0.3.0_amd64.deb', ['Esme-0.3.0-arm64.AppImage', 'f/0.3.0/Esme-0.3.0-%61rm64.AppImage']],
    'win-x64': ['Esme Setup 0.3.0.exe', 'Esme Setup 0.3.0.exe.blockmap', 'esme_0.3.0_amd64.deb', 'Esme-0.3.0-mac.zip', ['Esme Setup 0.3.0.exe', 'f/0.3.0/Esme%20Setup%200.3.0.ex%65']],
    'mac-arm64': ['Esme-0.3.0-arm64-mac.zip', 'Esme-0.3.0-arm64-mac.zip.blockmap', 'Esme-0.3.0-arm64.dmg', 'Esme-0.3.0-mac.zip', 'Esme-0.3.0.dmg.blockmap', 'Esme Setup 0.3.0.exe',
      ['Esme-0.3.0-mac.zip', 'f/arm64/../0.3.0/Esme-0.3.0-mac.zip'], ['Esme-0.3.0-arm64-mac.zip', 'f/0.3.0/Esme-0.3.0-%61rm64-mac.zip']],
    'mac-x64': ['Esme-0.3.0-mac.zip', 'Esme-0.3.0.dmg', 'Esme-0.3.0.dmg.blockmap', 'Esme-0.3.0-arm64-mac.zip', 'Esme-0.3.0-arm64.dmg.blockmap', 'Esme-0.3.0-x86_64.AppImage',
      ['Esme-0.3.0-arm64-mac.zip', 'f/0.3.0/Esme-0.3.0-%61rm64-mac.zip'], ['Esme-0.3.0-mac.zip', 'f/0.3.0/Esme-0.3.0-mac.zip?arm64']],
  }
  for (const sistema of Object.keys(POZO) as Sistema[]) {
    it(`${sistema}: cualquier feed que pase lleva a un instalador firmado para ti`, () => {
      let pasan = 0
      for (const elegidos of subconjuntos(POZO[sistema])) {
        const info: InfoFeed = { version: '0.3.0', files: elegidos.map((e) => (typeof e === 'string' ? entrada(conRaro, e) : con(conRaro, e[0], e[1]))) }
        if (!comprobarFeed(info, conRaro, sistema).ok) continue
        pasan++
        const cual = info.files!.map((f) => f.url).join(' + ')
        for (const a of ESCENARIOS[sistema]) {
          let ficheros = resolveFiles(info, BASE)
          if (a.arm !== undefined) ficheros = MacUpdater.filterFilesForArch(ficheros, a.arm)
          const elegido = ficheros.length ? findFile(ficheros, a.ext, a.no) : undefined
          if (!elegido) continue
          const nombre = decodeURIComponent(elegido.url.pathname.split('/').pop()!)
          const firmado = conRaro.ficheros.find((f) => f.nombre === nombre)!
          expect(firmado.sistema, `${cual} → ${a.como} baja ${nombre}`).toSatisfy(a.vale)
          expect(elegido.url.pathname.toLowerCase().endsWith(`.${a.ext.toLowerCase()}`), `${cual} → ${a.como} baja ${nombre}`).toBe(true)
        }
      }
      expect(pasan).toBeGreaterThan(0)
    })
  }
})
