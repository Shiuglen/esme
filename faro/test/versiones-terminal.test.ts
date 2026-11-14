// La herramienta del creador (scripts/esme-versiones.mjs) contra un Faro de verdad escuchando en un puerto: crear la
// llave, firmar una carpeta de instaladores, publicarla con salida escalonada, detenerla y verla en la lista. Es el
// camino entero que hará el creador; si un día el script y el Faro dejan de entenderse, aquí se rompe.
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import { promisify } from 'node:util'
import { serve, type ServerType } from '@hono/node-server'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { crearLlave } from '../src/cuentas/llaves-api.ts'
import { leerManifiesto } from '../src/nucleo/manifiesto.ts'
import { ficherosDe, versionesDe } from '../src/versiones/versiones.ts'
import { montar, type Faro } from './ayuda.ts'

const SCRIPT = join(import.meta.dirname, '..', '..', 'scripts', 'esme-versiones.mjs')
const correr = promisify(execFile)

type Salida = { codigo: number; texto: string }
async function esme(args: string[], env: Record<string, string> = {}): Promise<Salida> {
  try {
    const r = await correr(process.execPath, ['--disable-warning=ExperimentalWarning', SCRIPT, ...args], {
      env: { PATH: process.env.PATH ?? '', HOME: casa, ESME_VERSIONES_DIR: llaves, NO_COLOR: '1', ...env },
      timeout: 30_000,
    })
    return { codigo: 0, texto: r.stdout + r.stderr }
  } catch (e) {
    const x = e as { code?: number; stdout?: string; stderr?: string }
    return { codigo: typeof x.code === 'number' ? x.code : -1, texto: `${x.stdout ?? ''}${x.stderr ?? ''}` }
  }
}

let raiz: string, casa: string, llaves: string, dist: string, clavesApp: string
let faro: Faro, servidor: ServerType, url: string, llavePublicar: string

beforeAll(async () => {
  raiz = mkdtempSync(join(tmpdir(), 'esme-versiones-'))
  casa = join(raiz, 'casa'), llaves = join(raiz, 'llaves'), dist = join(raiz, 'dist'), clavesApp = join(raiz, 'claves.ts')
  mkdirSync(casa), mkdirSync(dist)
  writeFileSync(clavesApp, '// Las llaves que la app acepta.\nexport const CLAVES_VERSIONES: string[] = []\n')
})

afterAll(async () => {
  await new Promise<void>((ok) => (servidor ? servidor.close(() => ok()) : ok()))
  faro?.ctx.db.close()
  for (const d of [raiz, faro?.datos]) if (d) rmSync(d, { recursive: true, force: true })
})

describe('esme-versiones: del creador al Faro', () => {
  it('crea la llave una sola vez, privada solo para ti, y suma la pública a la app', async () => {
    const r = await esme(['llaves', '--app', clavesApp])
    expect(r.codigo, r.texto).toBe(0)
    expect(statSync(join(llaves, 'privada.pem')).mode & 0o777).toBe(0o600)
    expect(statSync(llaves).mode & 0o777).toBe(0o700)
    const publica = readFileSync(join(llaves, 'publica.pem'), 'utf8')
    const app = readFileSync(clavesApp, 'utf8')
    expect(app).toContain(publica.trim())
    expect(app).toMatch(/export const CLAVES_VERSIONES: string\[\] = \[\n`-----BEGIN PUBLIC KEY-----[\s\S]+-----END PUBLIC KEY-----`,\n\]\n/)
    // La privada nunca sale por pantalla.
    expect(r.texto).not.toContain('PRIVATE KEY')

    const otra = await esme(['llaves', '--app', clavesApp])
    expect(otra.codigo).toBe(1)
    expect(otra.texto).toMatch(/Ya tienes llave/)
    expect(readFileSync(join(llaves, 'publica.pem'), 'utf8')).toBe(publica)

    // El Faro que confía en esa llave, escuchando de verdad (el script habla HTTP, no llama a funciones).
    faro = montar({ config: { llavesVersiones: [publica], proxyConfiable: false } })
    llavePublicar = crearLlave(faro.ctx, 'creador', null, null).llave
    servidor = serve({ fetch: faro.app.fetch, port: 0, hostname: '127.0.0.1' })
    await new Promise<void>((ok) => servidor.once('listening', () => ok()))
    url = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`
  })

  it('firma solo los instaladores de esa versión, con notas atadas a la firma', async () => {
    const ficheros: Record<string, string> = {
      'Esme-1.4.0-x86_64.AppImage': 'appimage x64',
      'Esme-1.4.0-arm64.AppImage': 'appimage arm',
      'esme_1.4.0_amd64.deb': 'deb',
      'Esme Setup 1.4.0.exe': 'exe',
      'Esme Setup 1.4.0.exe.blockmap': 'blockmap',
      'Esme-1.4.0-arm64.dmg': 'dmg',
      // No son de la 1.4.0: no entran.
      'Esme-1.4.00-x86_64.AppImage': 'otra',
      'Esme-1.4.0-beta.1-x86_64.AppImage': 'beta',
      'Esme-1.3.9-x86_64.AppImage': 'vieja',
      'latest-linux.yml': 'lo escribe electron-builder; el Faro hace el suyo',
    }
    for (const [n, c] of Object.entries(ficheros)) writeFileSync(join(dist, n), c)
    writeFileSync(join(raiz, 'notas.md'), '# 1.4.0\n\nEl Faro llega.\n')

    const mala = await esme(['firmar', '--dir', dist, '--producto', 'esme-dev', '--canal', 'beta', '--version', '1.4.0'])
    expect(mala.codigo).toBe(1)
    expect(mala.texto).toMatch(/esme-dev no sale por beta/)

    const r = await esme(['firmar', '--dir', dist, '--producto', 'esme', '--canal', 'beta', '--version', '1.4.0', '--notas', join(raiz, 'notas.md'), '--serie', '1000'])
    expect(r.codigo, r.texto).toBe(0)
    const v = JSON.parse(readFileSync(join(dist, 'esme-version.json'), 'utf8'))
    const leido = leerManifiesto(v.manifiesto, v.firma, [readFileSync(join(llaves, 'publica.pem'), 'utf8')])
    expect(leido.ok).toBe(true)
    const m = JSON.parse(v.manifiesto)
    expect(m).toMatchObject({ producto: 'esme', canal: 'beta', version: '1.4.0', serie: 1000 })
    expect(Object.fromEntries(m.ficheros.map((f: { nombre: string; sistema: string }) => [f.nombre, f.sistema]))).toEqual({
      'Esme Setup 1.4.0.exe': 'win-x64',
      'Esme Setup 1.4.0.exe.blockmap': 'win-x64',
      'Esme-1.4.0-arm64.AppImage': 'linux-arm64',
      'Esme-1.4.0-arm64.dmg': 'mac-arm64',
      'Esme-1.4.0-x86_64.AppImage': 'linux-x64',
      'esme_1.4.0_amd64.deb': 'linux-x64',
    })
    expect(v.notas).toBe('# 1.4.0\n\nEl Faro llega.\n')
  })

  it('no manda la llave de publicar sin cifrar, ni sin llave', async () => {
    const env = { FARO_LLAVE_PUBLICAR: llavePublicar }
    const http = await esme(['publicar', '--dir', dist, '--faro', 'http://faro.ejemplo.com'], env)
    expect(http.codigo).toBe(1)
    expect(http.texto).toMatch(/no es https/)
    const trampa = await esme(['publicar', '--dir', dist, '--faro', 'http://localhost.ejemplo.com'], env)
    expect(trampa.texto).toMatch(/no es https/)
    const sinLlave = await esme(['publicar', '--dir', dist, '--faro', url])
    expect(sinLlave.codigo).toBe(1)
    expect(sinLlave.texto).toMatch(/FARO_LLAVE_PUBLICAR/)
    const falsa = await esme(['publicar', '--dir', dist, '--faro', url], { FARO_LLAVE_PUBLICAR: 'fp_no_existe' })
    expect(falsa.codigo).toBe(1)
    expect(falsa.texto).toMatch(/El Faro dice 401/)
    expect(versionesDe(faro.ctx)).toHaveLength(0)
  })

  it('si un instalador cambia después de firmarlo, el Faro no lo acepta', async () => {
    const env = { FARO_LLAVE_PUBLICAR: llavePublicar }
    const original = readFileSync(join(dist, 'esme_1.4.0_amd64.deb'))
    writeFileSync(join(dist, 'esme_1.4.0_amd64.deb'), 'deb con algo dentro')
    const r = await esme(['publicar', '--dir', dist, '--faro', url], env)
    expect(r.codigo).toBe(1)
    expect(r.texto).toMatch(/El Faro dice 400: «esme_1\.4\.0_amd64\.deb» no vale/)
    writeFileSync(join(dist, 'esme_1.4.0_amd64.deb'), original)
  })

  it('publica lo que falta (y solo eso), sale al 25 %, se detiene y se ve en la lista', async () => {
    const env = { FARO_LLAVE_PUBLICAR: llavePublicar }
    const r = await esme(['publicar', '--dir', dist, '--faro', `${url}/`, '--porcentaje', '25'], env)
    expect(r.codigo, r.texto).toBe(0)
    // El intento anterior ya dejó cinco ficheros: se sigue donde se quedó y solo sube el que se rechazó.
    expect(r.texto).toMatch(/El Faro ya tenía la 1\.4\.0 \(v_[\w-]+\)\. Faltan 1 ficheros/)
    expect(r.texto.match(/subiendo /g)).toHaveLength(1)
    expect(r.texto).toMatch(/Saliendo al 25 % \(saliendo\)/)
    const [v] = versionesDe(faro.ctx)
    expect(v).toMatchObject({ producto: 'esme', canal: 'beta', version: '1.4.0', estado: 'saliendo', porcentaje: 25 })
    expect(ficherosDe(faro.ctx, v.id).every((f) => f.recibido)).toBe(true)

    const d = await esme(['detener', '--faro', url, '--id', v.id], env)
    expect(d.codigo, d.texto).toBe(0)
    expect(d.texto).toMatch(/esme 1\.4\.0 \(beta\): detenida, 25 %/)

    const l = await esme(['lista', '--faro', url], env)
    expect(l.codigo, l.texto).toBe(0)
    expect(l.texto).toContain(v.id)
    expect(l.texto).toMatch(/detenida/)
  })

  it('una versión que no es más nueva no entra', async () => {
    const env = { FARO_LLAVE_PUBLICAR: llavePublicar }
    const r1 = await esme(['firmar', '--dir', dist, '--producto', 'esme', '--canal', 'beta', '--version', '1.4.0', '--serie', '999'])
    expect(r1.codigo, r1.texto).toBe(0)
    const r2 = await esme(['publicar', '--dir', dist, '--faro', url], env)
    expect(r2.codigo).toBe(1)
    expect(r2.texto).toMatch(/El Faro dice 409/)
  })
})

describe('esme-versiones: firmar no mezcla las ediciones', () => {
  // Las dos ediciones compiladas en local con la misma versión del package.json (la Dev, con electron-builder.dev.yml).
  const NORMAL = ['Esme-0.3.0-x86_64.AppImage', 'esme_0.3.0_amd64.deb', 'Esme Setup 0.3.0.exe', 'Esme Setup 0.3.0.exe.blockmap', 'Esme-0.3.0-arm64-mac.zip', 'Esme-0.3.0-arm64.dmg']
  const DEV = ['Esme-Dev-0.3.0-x86_64.AppImage', 'Esme-Dev-0.3.0-amd64.deb', 'Esme-Dev-0.3.0-x64.exe', 'Esme-Dev-0.3.0-x64.exe.blockmap', 'Esme-Dev-0.3.0-arm64.zip', 'Esme-Dev-0.3.0-arm64.dmg']
  const carpeta = (nombre: string, ficheros: string[]) => {
    const d = join(raiz, nombre)
    mkdirSync(d, { recursive: true })
    for (const n of ficheros) writeFileSync(join(d, n), `contenido de ${n}`)
    return d
  }
  const firmados = (d: string) => (JSON.parse(JSON.parse(readFileSync(join(d, 'esme-version.json'), 'utf8')).manifiesto).ficheros as { nombre: string }[]).map((f) => f.nombre).sort()

  beforeAll(async () => {
    if (!existsSync(join(llaves, 'privada.pem'))) expect((await esme(['llaves', '--app', clavesApp])).codigo).toBe(0)
  })

  it('con las dos ediciones de la misma versión en la carpeta, no firma ninguna', async () => {
    const d = carpeta('mezcla', [...NORMAL, ...DEV])
    const esmeEstable = await esme(['firmar', '--dir', d, '--producto', 'esme', '--canal', 'estable', '--version', '0.3.0'])
    expect(esmeEstable.codigo).toBe(1)
    expect(esmeEstable.texto).toContain('Esme-Dev-0.3.0-x64.exe')
    const dev = await esme(['firmar', '--dir', d, '--producto', 'esme-dev', '--canal', 'dev', '--version', '0.3.0'])
    expect(dev.codigo).toBe(1)
    expect(dev.texto).toContain('Esme-0.3.0-x86_64.AppImage')
    expect(existsSync(join(d, 'esme-version.json'))).toBe(false)
  })

  it('cada edición en su carpeta firma solo lo suyo', async () => {
    // Uno que no se llama como ninguna edición: se queda fuera y se avisa.
    const normal = carpeta('dist-normal', [...NORMAL, 'Otra-0.3.0-x86_64.AppImage'])
    const r = await esme(['firmar', '--dir', normal, '--producto', 'esme', '--canal', 'estable', '--version', '0.3.0'])
    expect(r.codigo, r.texto).toBe(0)
    expect(firmados(normal)).toEqual([...NORMAL].sort())
    expect(r.texto).toMatch(/Se quedan fuera .*Otra-0\.3\.0-x86_64\.AppImage/)
    const dev = carpeta('dist-dev', DEV)
    const r2 = await esme(['firmar', '--dir', dev, '--producto', 'esme-dev', '--canal', 'dev', '--version', '0.3.0'])
    expect(r2.codigo, r2.texto).toBe(0)
    expect(firmados(dev)).toEqual([...DEV].sort())
  })

  it('un instalador de Dev con otra puntuación («Esme--Dev-…») tampoco se cuela en la de Esme', async () => {
    const d = carpeta('mezcla-rara', [...NORMAL, 'Esme--Dev-0.3.0-x64.exe'])
    const r = await esme(['firmar', '--dir', d, '--producto', 'esme', '--canal', 'estable', '--version', '0.3.0'])
    expect(r.codigo, r.texto).toBe(1)
    expect(r.texto).toContain('Esme--Dev-0.3.0-x64.exe')
    expect(existsSync(join(d, 'esme-version.json'))).toBe(false)
  })

  it('una Dev de la CI (con su -dev.…) junto a una normal no estorba: cada versión es otra', async () => {
    const d = carpeta('ci', [...NORMAL, 'Esme-Dev-0.3.0-dev.20261101.7-x86_64.AppImage'])
    const r = await esme(['firmar', '--dir', d, '--producto', 'esme', '--canal', 'estable', '--version', '0.3.0'])
    expect(r.codigo, r.texto).toBe(0)
    expect(firmados(d)).toEqual([...NORMAL].sort())
  })
})

describe('esme-versiones: los instaladores suben a trozos', () => {
  // Otro Faro, con un portero delante que apunta lo que le llega y puede hacerse el caído (como una línea que se corta).
  let faro2: Faro, servidor2: ServerType, url2: string, dist2: string
  const env = () => ({ FARO_LLAVE_PUBLICAR: llave2, ESME_TROZO_BYTES: '30000', ESME_REINTENTO_MS: '5' })
  let llave2: string
  const vistas: { metodo: string; rango: string | null }[] = []
  let portero: ((req: Request, pasar: () => Response | Promise<Response>) => Response | Promise<Response>) | null = null
  const subidas = () => vistas.filter((v) => v.metodo === 'PUT').map((v) => v.rango)
  // Bytes que no se repiten: un trozo puesto en otro sitio cambia el fichero.
  const relleno = (semilla: string, tamano: number) => {
    const b = Buffer.alloc(tamano)
    for (let i = 0; i < tamano; i++) b[i] = (i * 31 + semilla.charCodeAt(i % semilla.length) + (i >> 8)) & 0xff
    return b
  }
  let serie = 5000
  /** Firma una versión nueva con un instalador de 100 000 bytes (cuatro trozos de 30 000) y uno pequeño. */
  async function firmada(version: string) {
    rmSync(dist2, { recursive: true, force: true }), mkdirSync(dist2)
    const grande = relleno(`appimage ${version}`, 100_000)
    writeFileSync(join(dist2, `Esme-${version}-x86_64.AppImage`), grande)
    writeFileSync(join(dist2, `Esme Setup ${version}.exe`), relleno(`exe ${version}`, 700))
    const r = await esme(['firmar', '--dir', dist2, '--producto', 'esme', '--canal', 'beta', '--version', version, '--serie', String(++serie)])
    expect(r.codigo, r.texto).toBe(0)
    return grande
  }
  const guardado = (version: string) => {
    const v = versionesDe(faro2.ctx).find((x) => x.version === version)!
    return ficherosDe(faro2.ctx, v.id)
  }

  beforeAll(async () => {
    if (!existsSync(join(llaves, 'privada.pem'))) expect((await esme(['llaves', '--app', clavesApp])).codigo).toBe(0)
    dist2 = join(raiz, 'dist-trozos')
    faro2 = montar({ config: { llavesVersiones: [readFileSync(join(llaves, 'publica.pem'), 'utf8')], proxyConfiable: false } })
    llave2 = crearLlave(faro2.ctx, 'creador', null, null).llave
    servidor2 = serve({
      fetch: (req, entorno) => {
        vistas.push({ metodo: req.method, rango: req.headers.get('content-range') })
        const pasar = () => faro2.app.fetch(req, entorno)
        return portero ? portero(req, pasar) : pasar()
      },
      port: 0, hostname: '127.0.0.1',
    })
    await new Promise<void>((ok) => servidor2.once('listening', () => ok()))
    url2 = `http://127.0.0.1:${(servidor2.address() as AddressInfo).port}`
  })

  afterAll(async () => {
    await new Promise<void>((ok) => (servidor2 ? servidor2.close(() => ok()) : ok()))
    faro2?.ctx.db.close()
  })

  it('un instalador que no cabe en un trozo va en varios, en orden, y llega entero', async () => {
    const grande = await firmada('2.0.0')
    vistas.length = 0
    const r = await esme(['publicar', '--dir', dist2, '--faro', url2, '--porcentaje', '100'], env())
    expect(r.codigo, r.texto).toBe(0)
    expect(subidas()).toEqual(['bytes 0-699/700', 'bytes 0-29999/100000', 'bytes 30000-59999/100000', 'bytes 60000-89999/100000', 'bytes 90000-99999/100000'])
    expect(r.texto.match(/subiendo /g)).toHaveLength(2)
    expect(r.texto).toMatch(/Esme-2\.0\.0-x86_64\.AppImage \(0\.1 MB\)… .*bien/)
    expect(r.texto).toMatch(/Saliendo al 100 % \(completa\)/)
    expect(guardado('2.0.0').every((f) => f.recibido)).toBe(true)
    // Lo que guarda el Faro es, byte a byte, lo que se firmó.
    const f = guardado('2.0.0').find((x) => x.nombre.endsWith('.AppImage'))!
    expect(readFileSync(join(faro2.datos, 'ficheros', Buffer.from(f.sha512, 'base64').toString('hex'))).equals(grande)).toBe(true)
  })

  it('si la línea se corta, reintenta y sigue donde iba: lo que llegó no se manda otra vez', async () => {
    const grande = await firmada('2.1.0')
    vistas.length = 0
    let n = 0
    portero = async (req, pasar) => {
      if (req.method !== 'PUT' || !req.headers.get('content-range')?.endsWith('/100000')) return pasar()
      n++
      // El segundo trozo no llega (el Faro no lo ve)…
      if (n === 2) return new Response('caído', { status: 503 })
      // …y el tercero llega y se guarda, pero su respuesta se pierde por el camino.
      if (n === 4) { await pasar(); return new Response('a medias', { status: 502 }) }
      return pasar()
    }
    const r = await esme(['publicar', '--dir', dist2, '--faro', url2], env())
    portero = null
    expect(r.codigo, r.texto).toBe(0)
    // El segundo se repite (no llegó); el tercero no (llegó): tras cada corte pregunta por dónde va.
    expect(subidas().filter((x) => x?.endsWith('/100000'))).toEqual(['bytes 0-29999/100000', 'bytes 30000-59999/100000', 'bytes 30000-59999/100000', 'bytes 60000-89999/100000', 'bytes 90000-99999/100000'])
    expect(r.texto).toMatch(/reintento/)
    const f = guardado('2.1.0').find((x) => x.nombre.endsWith('.AppImage'))!
    expect(f.recibido).toBe(1)
    expect(readFileSync(join(faro2.datos, 'ficheros', Buffer.from(f.sha512, 'base64').toString('hex'))).equals(grande)).toBe(true)
  })

  it('si el Faro no vuelve, se rinde diciendo cómo seguir; y al repetir, sigue desde lo que ya había', async () => {
    await firmada('2.2.0')
    vistas.length = 0
    let n = 0
    // Entra el primer trozo y después el Faro deja de contestar a las subidas.
    portero = (req, pasar) => (req.method === 'PUT' && req.headers.get('content-range')?.endsWith('/100000') && ++n > 1 ? new Response('caído', { status: 503 }) : pasar())
    const r = await esme(['publicar', '--dir', dist2, '--faro', url2], env())
    portero = null
    expect(r.codigo).toBe(1)
    expect(r.texto).toMatch(/El Faro dice 503/)
    expect(r.texto).toMatch(/vuelve a ejecutar/)
    expect(guardado('2.2.0').find((x) => x.nombre.endsWith('.AppImage'))!.recibido).toBe(0)

    vistas.length = 0
    const r2 = await esme(['publicar', '--dir', dist2, '--faro', url2], env())
    expect(r2.codigo, r2.texto).toBe(0)
    expect(r2.texto).toMatch(/El Faro ya tenía la 2\.2\.0/)
    expect(r2.texto).toMatch(/iba por el 30 %/)
    expect(subidas()).toEqual(['bytes 30000-59999/100000', 'bytes 60000-89999/100000', 'bytes 90000-99999/100000'])
    expect(guardado('2.2.0').every((f) => f.recibido)).toBe(true)
  })

  it('un instalador cambiado después de firmar tampoco entra a trozos', async () => {
    await firmada('2.3.0')
    const ruta = join(dist2, 'Esme-2.3.0-x86_64.AppImage')
    const cambiado = readFileSync(ruta)
    cambiado[70_000] ^= 1
    writeFileSync(ruta, cambiado)
    const r = await esme(['publicar', '--dir', dist2, '--faro', url2], env())
    expect(r.codigo).toBe(1)
    expect(r.texto).toMatch(/El Faro dice 400: «Esme-2\.3\.0-x86_64\.AppImage» no vale: el sha512 no es el del manifiesto firmado/)
    expect(guardado('2.3.0').find((x) => x.nombre.endsWith('.AppImage'))!.recibido).toBe(0)
  })

  it('a un Faro de antes de los trozos le manda el fichero entero, como siempre', async () => {
    await firmada('2.4.0')
    vistas.length = 0
    // El Faro viejo no conoce la ruta que dice por dónde va una subida.
    portero = (req, pasar) => (req.method === 'GET' && new URL(req.url).pathname.includes('/ficheros/') ? Response.json({ error: 'no_existe', mensaje: 'Esa ruta no existe.' }, { status: 404 }) : pasar())
    const r = await esme(['publicar', '--dir', dist2, '--faro', url2], env())
    portero = null
    expect(r.codigo, r.texto).toBe(0)
    expect(subidas()).toEqual([null, null])
    expect(guardado('2.4.0').every((f) => f.recibido)).toBe(true)
  })

  it('un trozo grande fuera de sitio recibe su 409 sin que el Faro se trague el cuerpo (por un socket de verdad)', async () => {
    await firmada('2.6.0')
    const r = await esme(['publicar', '--dir', dist2, '--faro', url2], { ...env(), ESME_TROZO_BYTES: '100000000' })
    expect(r.codigo, r.texto).toBe(0)
    await firmada('2.7.0')
    const alta = await fetch(`${url2}/v1/versiones`, { method: 'POST', headers: { authorization: `Bearer ${llave2}`, 'content-type': 'application/json' }, body: readFileSync(join(dist2, 'esme-version.json')) })
    const { id } = await alta.json() as { id: string }
    const ruta = `${url2}/v1/versiones/${id}/ficheros/Esme-2.7.0-x86_64.AppImage`
    // Dice que empieza en el byte 50 000 (la subida va por el 0) y manda 16 MB: la respuesta llega igual, y entera.
    const fuera = await fetch(ruta, { method: 'PUT', headers: { authorization: `Bearer ${llave2}`, 'content-range': 'bytes 50000-59999/100000' }, body: Buffer.alloc(16 * 1024 * 1024, 7) })
    expect(fuera.status).toBe(409)
    expect(await fuera.json()).toMatchObject({ error: 'fichero', llevados: 0 })
    // Y sin llave, lo mismo: 401 sin leer nada.
    const sinLlave = await fetch(ruta, { method: 'PUT', headers: { 'content-range': 'bytes 0-9999/100000' }, body: Buffer.alloc(16 * 1024 * 1024, 7) })
    expect(sinLlave.status).toBe(401)
    expect(readdirSync(join(faro2.datos, 'subiendo'))).toHaveLength(0)
    // El Faro sigue atendiendo después.
    expect((await (await fetch(ruta, { headers: { authorization: `Bearer ${llave2}` } })).json() as { llevados: number }).llevados).toBe(0)
  })

  it('si no llega al Faro, lo dice sin un volcado de errores', async () => {
    await firmada('2.5.0')
    const r = await esme(['publicar', '--dir', dist2, '--faro', 'http://127.0.0.1:9'], env())
    expect(r.codigo).toBe(1)
    expect(r.texto).toMatch(/No llego al Faro/)
    expect(r.texto).not.toMatch(/\n\s+at /)
  })
})
