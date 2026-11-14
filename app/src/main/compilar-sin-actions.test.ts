// Compilar Linux, Windows y macOS desde una máquina Linux, sin Actions (docs/FIRMA.md, «Compilar sin Actions»): qué se le
// pide a electron-builder en cada sistema, los nativos con la huella de package-lock.json, el Python fijado del cerebro
// y la comprobación del sello de macOS hecha con cuentas propias. La prueba de verdad la hacen
// `node scripts/compilar-todo.mjs` (que compila) y `node scripts/sello-mac.mjs <Esme.app>` sobre lo compilado.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error: un .mjs de los scripts (sin tipos); se usa tal cual desde la línea de órdenes
import { NATIVOS, SISTEMAS, cuadraIntegridad, macDe, nativosDe, objetivoDe } from '../../scripts/compilar-todo.mjs'
// @ts-expect-error: lo mismo
import { PYTHON, pythonDe } from '../../scripts/preparar-cerebro.mjs'
// @ts-expect-error: lo mismo
import { codeDirectory, files2, rodajas } from '../../scripts/sello-mac.mjs'

const APP = resolve(import.meta.dirname, '../..')
const lock = JSON.parse(readFileSync(join(APP, 'package-lock.json'), 'utf8'))

describe('qué se le pide a electron-builder en cada sistema', () => {
  it('desde Linux: macOS en zip con la firma ad hoc propia, Windows sin wine, Linux como siempre', () => {
    expect(objetivoDe('linux-x64', 'linux')).toMatchObject({ args: ['--linux', '--x64'], nodeOptions: [] })
    const win = objetivoDe('win-x64', 'linux')
    expect(win.args).toEqual(['--win', '--x64'])
    expect(win.nodeOptions).toEqual([expect.stringMatching(/^--require .*nsis-sin-wine\.cjs$/)])
    // el zip de macOS no lo hace electron-builder fuera de un Mac: su 7-Zip rompe los enlaces de los .framework
    expect(objetivoDe('mac-arm64', 'linux')).toMatchObject({ args: ['--mac', 'dir', '-c.afterPack=scripts/firma-adhoc.cjs', '--arm64'], zipPropio: true })
    expect(objetivoDe('mac-x64', 'linux')).toMatchObject({ args: ['--mac', 'dir', '-c.afterPack=scripts/firma-adhoc.cjs', '--x64'], zipPropio: true })
  })
  it('en su propio sistema no se toca nada: firma y dmg de siempre', () => {
    expect(objetivoDe('mac-arm64', 'darwin')).toMatchObject({ args: ['--mac', '--arm64'], nodeOptions: [], zipPropio: false })
    expect(objetivoDe('win-x64', 'win32')).toMatchObject({ args: ['--win', '--x64'], nodeOptions: [] })
  })
  it('el zip de macOS lleva la arquitectura en el nombre, que es como se sabe de qué Mac es', () => {
    expect(macDe('arm64', '0.2.0')).toEqual({ carpeta: 'mac-arm64', zip: 'Esme-0.2.0-arm64-mac.zip' })
    expect(macDe('x64', '0.2.0')).toEqual({ carpeta: 'mac', zip: 'Esme-0.2.0-x64-mac.zip' })
  })
  it('lo imposible se dice antes de empezar', () => {
    expect(() => objetivoDe('mac-arm64', 'win32')).toThrow(/desde Windows/)
    expect(() => objetivoDe('linux-arm64', 'linux')).toThrow(/desconocido/)
  })
})

describe('los nativos de cada sistema, tal como los fija package-lock.json', () => {
  it('cada sistema tiene su node-pty con dirección y huella en el lock', () => {
    expect(NATIVOS).toContain('@lydell/node-pty')
    for (const s of SISTEMAS) {
      const [n] = nativosDe(lock, s)
      expect(n.url).toMatch(/^https:\/\/registry\.npmjs\.org\/@lydell\/node-pty-/)
      expect(n.integridad).toMatch(/^sha512-/)
    }
    expect(nativosDe(lock, 'win-x64')[0].ruta).toBe('node_modules/@lydell/node-pty-win32-x64')
    expect(nativosDe(lock, 'mac-arm64')[0].ruta).toBe('node_modules/@lydell/node-pty-darwin-arm64')
  })
  it('sin la entrada en el lock no compila', () => {
    expect(() => nativosDe({ packages: {} }, 'win-x64')).toThrow(/no fija/)
  })
  it('la huella: solo vale sha512 y solo con los bytes exactos', () => {
    const bytes = Buffer.from('paquete')
    const buena = `sha512-${createHash('sha512').update(bytes).digest('base64')}`
    expect(cuadraIntegridad(bytes, buena)).toBe(true)
    expect(cuadraIntegridad(Buffer.from('paquetE'), buena)).toBe(false)
    expect(cuadraIntegridad(bytes, `sha1-${createHash('sha1').update(bytes).digest('base64')}`)).toBe(false)
    expect(cuadraIntegridad(bytes, 'sha512-')).toBe(false)
  })
})

describe('el Python del cerebro, fijado', () => {
  it('cada sistema tiene su fichero y su huella en el repo, y se baja sin la API de GitHub', () => {
    for (const t of ['x86_64-unknown-linux-gnu', 'x86_64-pc-windows-msvc', 'aarch64-apple-darwin', 'x86_64-apple-darwin']) {
      const p = pythonDe(t)
      expect(p.sha256).toMatch(/^[0-9a-f]{64}$/)
      expect(p.url).toBe(`https://github.com/astral-sh/python-build-standalone/releases/download/${PYTHON.publicacion}/${encodeURIComponent(p.nombre)}`)
      expect(p.url).not.toContain('api.github.com')
      expect(p.nombre).toBe(`cpython-${PYTHON.version}+${PYTHON.publicacion}-${t}-install_only_stripped.tar.gz`)
    }
  })
  it('sin huella, o con un Python que no es 3.13, no se prepara', () => {
    expect(() => pythonDe('riscv64-unknown-linux-gnu')).toThrow(/huella/)
    expect(() => pythonDe('x86_64-unknown-linux-gnu', { ...PYTHON, version: '3.14.0' })).toThrow(/no es 3\.13/)
  })
})

/** Un Mach-O de 64 bits mínimo con su firma: una página de código y un CodeDirectory sha256 que la cubre. */
function machoFirmado({ adhoc = true, info = Buffer.from('<plist/>') } = {}) {
  const pagina = 4096
  const codigo = Buffer.alloc(pagina)
  codigo.writeUInt32LE(0xfeedfacf, 0)            // MH_MAGIC_64 (little-endian, como en Intel y Apple Silicon)
  codigo.writeUInt32LE(1, 16)                    // ncmds
  codigo.writeUInt32LE(16, 20)                   // sizeofcmds
  codigo.writeUInt32LE(0x1d, 32)                 // LC_CODE_SIGNATURE
  codigo.writeUInt32LE(16, 36)
  codigo.write('codigo de verdad', 200)
  const id = Buffer.from('app.esme.prueba\0')
  const nEsp = 2, hashTam = 32, cabecera = 44
  const identOff = cabecera, hashOff = identOff + id.length + nEsp * hashTam
  const cd = Buffer.alloc(hashOff + hashTam)
  cd.writeUInt32BE(0xfade0c02, 0); cd.writeUInt32BE(cd.length, 4); cd.writeUInt32BE(0x20400, 8)
  cd.writeUInt32BE(adhoc ? 0x2 : 0, 12); cd.writeUInt32BE(hashOff, 16); cd.writeUInt32BE(identOff, 20)
  cd.writeUInt32BE(nEsp, 24); cd.writeUInt32BE(1, 28); cd.writeUInt32BE(pagina, 32)
  cd[36] = hashTam; cd[37] = 2; cd[39] = 12
  id.copy(cd, identOff)
  createHash('sha256').update(info).digest().copy(cd, hashOff - 1 * hashTam)   // ranura 1: Info.plist
  const sb = Buffer.alloc(20 + cd.length)
  sb.writeUInt32BE(0xfade0cc0, 0); sb.writeUInt32BE(sb.length, 4); sb.writeUInt32BE(1, 8)
  sb.writeUInt32BE(0, 12); sb.writeUInt32BE(20, 16)
  cd.copy(sb, 20)
  codigo.writeUInt32LE(pagina, 40)               // dataoff de la firma: justo detrás del código
  codigo.writeUInt32LE(sb.length, 44)
  createHash('sha256').update(codigo).digest().copy(cd, hashOff)   // la página, ya con su cabecera definitiva
  cd.copy(sb, 20)
  return Buffer.concat([codigo, sb])
}

describe('el sello de macOS, con cuentas propias', () => {
  it('lee un Mach-O firmado: ad hoc, su identificador y la ranura del Info.plist', () => {
    const info = Buffer.from('<plist>Esme</plist>')
    const b = machoFirmado({ info })
    const [r] = rodajas(b)
    const cd = codeDirectory(b, r)
    expect(cd).toMatchObject({ adhoc: true, id: 'app.esme.prueba', alg: 'sha256' })
    expect(cd.especiales[1].equals(createHash('sha256').update(info).digest())).toBe(true)
    expect(codeDirectory(machoFirmado({ adhoc: false }), r).adhoc).toBe(false)
  })
  it('un byte cambiado en el código se nota: es lo que mata el proceso en Apple Silicon', () => {
    const b = machoFirmado()
    b[300] ^= 1
    expect(() => codeDirectory(b, rodajas(b)[0])).toThrow(/página 0 no cuadra/)
  })
  it('sin firma, se dice', () => {
    const b = machoFirmado()
    b.writeUInt32LE(0x19, 32)                     // ya no es LC_CODE_SIGNATURE
    expect(() => codeDirectory(b, rodajas(b)[0])).toThrow(/sin firma/)
  })
  it('un universal se lee por arquitecturas; lo que no es Mach-O, no', () => {
    const fino = machoFirmado()
    const fat = Buffer.alloc(8 + 20 * 2)
    fat.writeUInt32BE(0xcafebabe, 0); fat.writeUInt32BE(2, 4)
    fat.writeUInt32BE(fat.length, 16); fat.writeUInt32BE(fino.length, 20)
    fat.writeUInt32BE(fat.length + fino.length, 36); fat.writeUInt32BE(fino.length, 40)
    const todo = Buffer.concat([fat, fino, fino])
    const rs = rodajas(todo)
    expect(rs).toHaveLength(2)
    for (const r of rs) expect(codeDirectory(todo, r).adhoc).toBe(true)
    expect(rodajas(Buffer.from('#!/bin/sh\necho hola\n'))).toBeNull()
    expect(rodajas(Buffer.from([0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 52]))).toBeNull()   // una clase de Java
  })
  it('CodeResources: solo los ficheros de files2, nunca sus reglas; vacío si el Helper no tiene recursos', () => {
    const xml = `<plist><dict><key>files</key><dict/><key>files2</key><dict>
      <key>Resources/app.asar</key><dict><key>hash2</key><data>
      AAAA</data></dict>
      <key>Resources/enlace</key><dict><key>symlink</key><string>../otro</string></dict>
      <key>Frameworks/X.framework</key><dict><key>cdhash</key><data>BBBB</data><key>requirement</key><string>cdhash H"00"</string></dict>
      </dict><key>rules2</key><dict><key>^Resources/</key><dict><key>weight</key><real>20</real></dict></dict></dict></plist>`
    expect(files2(xml)).toEqual({
      'Resources/app.asar': { hash2: 'AAAA' },
      'Resources/enlace': { symlink: '../otro' },
      'Frameworks/X.framework': { cdhash: true },
    })
    expect(files2('<dict><key>files2</key>\n\t<dict/>\n<key>rules</key><dict><key>^Resources/.*\\.lproj/</key><dict><key>optional</key><true/></dict></dict></dict>')).toEqual({})
  })
})
