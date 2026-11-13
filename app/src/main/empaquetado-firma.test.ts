// La firma de macOS (docs/FIRMA.md), sin un Mac: la regla que aparta los datos del cerebro de codesign, los permisos
// del hardened runtime y que nada de esto viaje dentro de la app. La prueba de verdad, sobre un cerebro preparado, la
// hace `node scripts/firma-mac.mjs build/cerebro-mac-<arq>` en el workflow de Versiones antes de empaquetar.
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { getConfig } from 'app-builder-lib/out/util/config/config'
// @ts-expect-error: un .mjs de los scripts (sin tipos); se usa tal cual desde la línea de órdenes
import { DENTRO_DEL_PAQUETE, clasificar, esMachO, ignorado, reglas, revisar } from '../../scripts/firma-mac.mjs'
// @ts-expect-error: lo mismo
import { firmaDe } from '../../scripts/empaquetar.mjs'

const APP = resolve(import.meta.dirname, '../..')
const leer = (fichero: string) => getConfig(APP, join(APP, fichero), null) as Promise<Record<string, any>>   // eslint-disable-line @typescript-eslint/no-explicit-any
const cabeza = (...palabras: number[]) => { const b = Buffer.alloc(palabras.length * 4); palabras.forEach((p, i) => b.writeUInt32BE(p >>> 0, i * 4)); return b }

// Lo que hay en un cerebro de macOS de verdad (preparado el 13-nov-2026: 7.201 ficheros, 124 Mach-O, 252 datos binarios).
const CEREBRO = [
  { relativa: 'python/bin/python3.13', macho: true, binario: true },
  { relativa: 'python/lib/libpython3.13.dylib', macho: true, binario: true },
  { relativa: 'python/lib/python3.13/lib-dynload/_ssl.cpython-313-darwin.so', macho: true, binario: true },
  { relativa: 'paquetes/onnxruntime/capi/onnxruntime_pybind11_state.so', macho: true, binario: true },
  { relativa: 'paquetes/ctranslate2/.dylibs/libctranslate2.4.6.0.dylib', macho: true, binario: true },
  { relativa: 'paquetes/piper/espeak-ng-data/en_dict', macho: false, binario: true },
  { relativa: 'paquetes/faster_whisper/assets/silero_vad_v6.onnx', macho: false, binario: true },
  { relativa: 'paquetes/numpy/random/lib/libnpyrandom.a', macho: false, binario: true },
  { relativa: 'paquetes/setuptools/cli-64.exe', macho: false, binario: true },
  { relativa: 'python/lib/python3.13/config-3.13-darwin/python.o', macho: false, binario: true },
  { relativa: 'python/bin/pip3', macho: false, binario: false },
  { relativa: 'paquetes/daimon/__init__.py', macho: false, binario: false },
]

describe('la firma de macOS y el cerebro', () => {
  it('reconoce un Mach-O por sus primeros bytes, y una clase de Java no lo es', () => {
    for (const m of [0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe]) expect(esMachO(cabeza(m, 7))).toBe(true)
    expect(esMachO(cabeza(0xcafebabe, 2))).toBe(true)            // universal: dos arquitecturas
    expect(esMachO(cabeza(0xcafebabe, 0x34))).toBe(false)        // clase de Java 8: la versión va ahí
    expect(esMachO(cabeza(0x7f454c46, 0x02010100))).toBe(false)  // ELF
    expect(esMachO(Buffer.from('MZ\x90\x00\x03\x00\x00\x00'))).toBe(false)
    expect(esMachO(Buffer.from([0xcf, 0xfa]))).toBe(false)
  })

  it('la regla de electron-builder.yml firma todo el código del cerebro y ningún dato', async () => {
    const c = await leer('electron-builder.yml')
    expect(revisar(CEREBRO, c.mac.signIgnore)).toEqual({ sinFirmar: [], datosFirmados: [] })
  })

  it('una regla que se equivoca se ve: sin la excepción de python/bin, el python se quedaría sin firmar', async () => {
    const c = await leer('electron-builder.yml')
    const rota = (c.mac.signIgnore as string[]).map((r) => r.replace('(?!python/bin/[^/]+$)', ''))
    expect(revisar(CEREBRO, rota).sinFirmar).toEqual(['python/bin/python3.13'])
    expect(revisar(CEREBRO, []).datosFirmados).toHaveLength(5)   // y sin regla, codesign se lleva los datos
  })

  it('la regla solo toca el cerebro: Electron, sus ayudantes y el ejecutable de Esme se firman como siempre', async () => {
    const rs = reglas((await leer('electron-builder.yml')).mac.signIgnore)
    const app = DENTRO_DEL_PAQUETE.replace('/Contents/Resources/cerebro', '')
    for (const ruta of ['/Contents/MacOS/Esme', '/Contents/Frameworks/Electron Framework.framework/Versions/A/Electron Framework',
      '/Contents/Frameworks/Esme Helper (Renderer).app/Contents/MacOS/Esme Helper (Renderer)', '/Contents/Resources/app.asar.unpacked/node_modules/x/y.node']) {
      expect(ignorado(app + ruta, rs)).toBe(false)
    }
  })

  it('las dos ediciones firman igual: mismos permisos, misma regla y el mismo aviso del micrófono', async () => {
    const [normal, dev] = await Promise.all([leer('electron-builder.yml'), leer('electron-builder.dev.yml')])
    for (const k of ['hardenedRuntime', 'signIgnore', 'extendInfo']) expect(dev.mac[k]).toEqual(normal.mac[k])
    expect(normal.mac.hardenedRuntime).toBe(true)
    expect(normal.mac.extendInfo.NSMicrophoneUsageDescription).toMatch(/micrófono/)
    // la notarización no se apaga en el fichero: se enciende sola cuando hay credenciales de Apple en el entorno
    expect(normal.mac.notarize).toBeUndefined()
  })

  it('los permisos del hardened runtime están para la app y para lo de dentro, y no viajan en la app', async () => {
    const llaves = ['com.apple.security.cs.allow-jit', 'com.apple.security.cs.allow-unsigned-executable-memory',
      'com.apple.security.cs.disable-library-validation', 'com.apple.security.device.audio-input']
    for (const f of ['entitlements.mac.plist', 'entitlements.mac.inherit.plist']) {
      const texto = readFileSync(join(APP, 'resources', f), 'utf8')
      for (const k of llaves) expect(texto, `${f}: ${k}`).toMatch(new RegExp(`<key>${k.replace(/\./g, '\\.')}</key>\\s*<true/>`))
    }
    const c = await leer('electron-builder.yml')
    expect(c.directories.buildResources).toBe('resources')   // ahí los busca electron-builder por su nombre
    const filtros = (c.files as (string | { filter: string[] })[]).flatMap((f) => (typeof f === 'string' ? [f] : f.filter))
    expect(filtros).toContain('!resources/entitlements.*.plist')
  })
})

describe('clasificar un cerebro como lo ve osx-sign', () => {
  const dir = mkdtempSync(join(tmpdir(), 'esme-firma-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('separa el código, los datos binarios y el texto', async () => {
    mkdirSync(join(dir, 'python', 'bin'), { recursive: true })
    mkdirSync(join(dir, 'paquetes', 'piper'), { recursive: true })
    writeFileSync(join(dir, 'python', 'bin', 'python3.13'), Buffer.concat([cabeza(0xcffaedfe, 0x0100000c), Buffer.alloc(4096, 0)]))
    writeFileSync(join(dir, 'paquetes', 'piper', 'en_dict'), Buffer.from(Array.from({ length: 2048 }, (_, i) => (i * 37) % 256)))
    writeFileSync(join(dir, 'python', 'bin', 'pip3'), '#!/bin/sh\nexec python3 -m pip "$@"\n')
    const vistos = (await clasificar(dir)).sort((a: { relativa: string }, b: { relativa: string }) => a.relativa.localeCompare(b.relativa))
    expect(vistos).toEqual([
      { relativa: 'paquetes/piper/en_dict', macho: false, binario: true },
      { relativa: 'python/bin/pip3', macho: false, binario: false },
      { relativa: 'python/bin/python3.13', macho: true, binario: true },
    ])
  })
})

// Qué firma lleva cada compilación según los secretos que haya (scripts/empaquetar.mjs).
describe('empaquetar: la firma se enciende sola con sus secretos y sin ellos no rompe', () => {
  const AZURE = { AZURE_TENANT_ID: 't-1', AZURE_CLIENT_ID: 'c-1', AZURE_CLIENT_SECRET: 'SECRETO-AZURE', FIRMA_AZURE_ENDPOINT: 'https://weu.codesigning.azure.net',
    FIRMA_AZURE_CUENTA: 'esme-firma', FIRMA_AZURE_PERFIL: 'esme-publico', FIRMA_WIN_EDITOR: 'CN=Operador Prueba, O=Operador Prueba, C=ES' }
  const PFX = { WIN_CSC_LINK: 'BASE64-PFX', WIN_CSC_KEY_PASSWORD: 'SECRETO-PFX' }
  const MAC = { MAC_CSC_LINK: 'BASE64-P12', MAC_CSC_KEY_PASSWORD: 'SECRETO-P12' }
  const APPLE = { APPLE_API_KEY_P8: '-----BEGIN PRIVATE KEY-----\nSECRETO-P8\n-----END PRIVATE KEY-----', APPLE_API_KEY_ID: 'ABC123', APPLE_API_ISSUER: 'emisor-1' }
  const TODOS = { ...AZURE, ...PFX, ...MAC, ...APPLE }
  const vacios = Object.fromEntries(Object.keys(TODOS).map((k) => [k, '']))
  const base = { PATH: '/usr/bin', HOME: '/home/x' }

  it('sin secretos (GitHub los pasa vacíos): Linux y Windows sin opciones de firma, macOS con firma ad hoc', () => {
    const linux = firmaDe({ ...base, ...vacios }, 'linux-x64')
    expect(linux).toMatchObject({ modo: 'sin firma', notarizar: false, args: [] })
    expect(linux.env).toEqual(base)

    const win = firmaDe({ ...base, ...vacios }, 'win-x64')
    expect(win).toMatchObject({ modo: 'sin firma', args: [] })
    expect(win.avisos.join(' ')).toMatch(/SmartScreen/)

    const mac = firmaDe({ ...base, ...vacios }, 'mac-arm64')
    expect(mac).toMatchObject({ modo: 'ad hoc', notarizar: false, args: ['-c.mac.identity=-', '-c.mac.timestamp=none'] })
    expect(mac.env).toEqual({ ...base, CSC_IDENTITY_AUTO_DISCOVERY: 'false' })
  })

  it('Windows con Azure Artifact Signing: sus opciones, firma obligatoria y solo las tres credenciales en el entorno', () => {
    const f = firmaDe({ ...base, ...TODOS }, 'win-x64')
    expect(f.modo).toBe('Azure Artifact Signing')
    expect(f.args).toEqual(['-c.win.azureSignOptions.endpoint=https://weu.codesigning.azure.net', '-c.win.azureSignOptions.codeSigningAccountName=esme-firma',
      '-c.win.azureSignOptions.certificateProfileName=esme-publico', '-c.win.azureSignOptions.publisherName=CN=Operador Prueba, O=Operador Prueba, C=ES', '-c.win.forceCodeSigning=true'])
    expect(f.env).toEqual({ ...base, AZURE_TENANT_ID: 't-1', AZURE_CLIENT_ID: 'c-1', AZURE_CLIENT_SECRET: 'SECRETO-AZURE' })
  })

  it('Windows con un certificado .pfx si no hay Azure: firma obligatoria con WIN_CSC_LINK', () => {
    const f = firmaDe({ ...base, ...vacios, ...PFX }, 'win-x64')
    expect(f).toMatchObject({ modo: 'certificado de Windows', args: ['-c.win.forceCodeSigning=true'] })
    expect(f.env).toEqual({ ...base, ...PFX })
  })

  it('macOS con Developer ID y la clave de la API de Apple: firma obligatoria y notarización', () => {
    const f = firmaDe({ ...base, ...TODOS }, 'mac-arm64', '/tmp/x/AuthKey.p8')
    expect(f).toMatchObject({ modo: 'Developer ID', notarizar: true, args: ['-c.mac.forceCodeSigning=true'] })
    expect(f.env).toEqual({ ...base, CSC_LINK: 'BASE64-P12', CSC_KEY_PASSWORD: 'SECRETO-P12', APPLE_API_KEY: '/tmp/x/AuthKey.p8', APPLE_API_KEY_ID: 'ABC123', APPLE_API_ISSUER: 'emisor-1' })
  })

  it('macOS con Developer ID pero sin la API de Apple: firma, no notariza y lo avisa; al revés, ad hoc y lo avisa', () => {
    const firmado = firmaDe({ ...base, ...vacios, ...MAC }, 'mac-x64')
    expect(firmado).toMatchObject({ modo: 'Developer ID', notarizar: false })
    expect(firmado.avisos.join(' ')).toMatch(/SIN notarizar/)
    const soloApple = firmaDe({ ...base, ...vacios, ...APPLE }, 'mac-x64', '/tmp/x/AuthKey.p8')
    expect(soloApple).toMatchObject({ modo: 'ad hoc', notarizar: false })
    expect(soloApple.env.APPLE_API_KEY).toBeUndefined()
    expect(soloApple.avisos.join(' ')).toMatch(/sin Developer ID no se puede notarizar/)
  })

  it('un grupo de secretos a medias para la compilación diciendo cuál falta, y nunca su valor', () => {
    const { FIRMA_AZURE_PERFIL: _p, ...sinPerfil } = AZURE
    expect(() => firmaDe({ ...base, ...sinPerfil }, 'win-x64')).toThrow(/Azure Artifact Signing: hay secretos a medias, faltan FIRMA_AZURE_PERFIL\./)
    expect(() => firmaDe({ ...base, MAC_CSC_LINK: 'x' }, 'mac-arm64')).toThrow(/faltan MAC_CSC_KEY_PASSWORD/)
    expect(() => firmaDe({ ...base, ...MAC, APPLE_API_KEY_ID: 'ABC123' }, 'mac-arm64', '/tmp/k')).toThrow(/faltan APPLE_API_KEY_P8, APPLE_API_ISSUER/)
    try { firmaDe({ ...base, ...sinPerfil }, 'win-x64') } catch (e) { expect(String(e)).not.toContain('SECRETO') }
    // lo de otro sistema a medias no para este: cada compilación mira solo lo suyo
    expect(firmaDe({ ...base, MAC_CSC_LINK: 'x' }, 'win-x64').modo).toBe('sin firma')
  })

  it('ningún secreto viaja en la línea de órdenes, y los de otro sistema no llegan a electron-builder', () => {
    for (const sistema of ['linux-x64', 'win-x64', 'mac-arm64']) {
      const f = firmaDe({ ...base, ...TODOS }, sistema, '/tmp/x/AuthKey.p8')
      expect(f.args.join(' ')).not.toMatch(/SECRETO|BASE64/)
    }
    expect(firmaDe({ ...base, ...TODOS }, 'linux-x64').env).toEqual(base)
    const win = firmaDe({ ...base, ...TODOS }, 'win-x64').env
    for (const k of [...Object.keys(MAC), ...Object.keys(APPLE), ...Object.keys(PFX), 'CSC_LINK']) expect(win[k], k).toBeUndefined()
    const mac = firmaDe({ ...base, ...TODOS }, 'mac-arm64', '/tmp/x/AuthKey.p8').env
    for (const k of [...Object.keys(AZURE), ...Object.keys(PFX), 'APPLE_API_KEY_P8', 'MAC_CSC_LINK']) expect(mac[k], k).toBeUndefined()
  })

  it('lo que haya en el entorno por su cuenta (un CSC_LINK suelto) no firma nada sin que se haya decidido', () => {
    const f = firmaDe({ ...base, CSC_LINK: 'otro', CSC_KEY_PASSWORD: 'x', APPLE_ID: 'a@b.c', APPLE_APP_SPECIFIC_PASSWORD: 'x', APPLE_TEAM_ID: 'T' }, 'mac-arm64')
    expect(f.modo).toBe('ad hoc')
    expect(f.env).toEqual({ ...base, CSC_IDENTITY_AUTO_DISCOVERY: 'false' })
  })

  it('las opciones que salen son de electron-builder 26: pasan por su lector de órdenes y su validador, en las dos ediciones', async () => {
    const { configureBuildCommand, createYargs, normalizeOptions } = await import('electron-builder/out/builder')
    const { validateConfiguration } = await import('app-builder-lib/out/util/config/config')
    for (const fichero of ['electron-builder.yml', 'electron-builder.dev.yml']) {
      for (const [sistema, plataforma] of [['win-x64', '--win'], ['mac-arm64', '--mac']] as const) {
        for (const env of [{ ...base, ...vacios }, { ...base, ...TODOS }, { ...base, ...vacios, ...PFX, ...MAC }]) {
          const f = firmaDe(env, sistema, '/tmp/x/AuthKey.p8')
          const o = normalizeOptions(configureBuildCommand(createYargs()).parse([plataforma, '-c', fichero, ...f.args, '--publish', 'never'])) as { config: string | Record<string, any> }   // eslint-disable-line @typescript-eslint/no-explicit-any
          // sin opciones de firma, electron-builder recibe solo el nombre del fichero; con ellas, el fichero pasa a `extends`
          const pedido = typeof o.config === 'string' ? { extends: o.config } : o.config
          expect(pedido.extends).toBe(fichero)
          const { extends: _e, ...extra } = pedido
          const c = await getConfig(APP, join(APP, fichero), extra) as Record<string, any>   // eslint-disable-line @typescript-eslint/no-explicit-any
          await expect(validateConfiguration(c as never, { isEnabled: false, add() {} } as never)).resolves.toBeUndefined()
          if (f.modo === 'Azure Artifact Signing') expect(c.win.azureSignOptions.publisherName).toBe('CN=Operador Prueba, O=Operador Prueba, C=ES')
          if (f.modo === 'ad hoc') expect(c.mac).toMatchObject({ identity: '-', timestamp: 'none', hardenedRuntime: true })
          if (f.modo !== 'sin firma' && f.modo !== 'ad hoc') expect(c[sistema.startsWith('win') ? 'win' : 'mac'].forceCodeSigning).toBe(true)
        }
      }
    }
  })
})
