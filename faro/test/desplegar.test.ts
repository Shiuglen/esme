// Lo que deja el despliegue en el servidor, mirado por dentro:
// - la línea de órdenes (/usr/local/bin/esme-faro, que desplegar.sh escribe) no puede pasar los secretos de faro.env
//   como argumentos de ningún proceso: cualquier usuario del servidor lee /proc/<pid>/cmdline;
// - el Caddy del despliegue con Docker no puede escribir en su registro los tokens que van en la dirección (el
//   enlace de entrar, las invitaciones, el código de vuelta de Google y GitHub) ni en las redirecciones que manda el
//   Faro (la cabecera Location lleva el código de conectar una Esme).
// Con FARO_CADDY=<ruta de un binario de Caddy 2.10>, además, se valida el Caddyfile y se pasa tráfico de verdad por él.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { afterAll, describe, expect, it } from 'vitest'
import { invitar } from '../src/cuentas/invitaciones.ts'
import { crearCreador } from '../src/cuentas/usuarios.ts'
import { montar, type Faro } from './ayuda.ts'

const DESPLEGAR = fileURLToPath(new URL('../desplegar/', import.meta.url))
const carpetas: string[] = []
afterAll(() => { for (const d of carpetas) rmSync(d, { recursive: true, force: true }) })

const SECRETOS = {
  FARO_SMTP_URL: 'smtps://hola:CONTRASENA-SMTP-SECRETA@smtp.ejemplo.com:465',
  FARO_GITHUB_SECRETO: 'SECRETO-DE-GITHUB-123',
  FARO_GOOGLE_SECRETO: 'SECRETO-DE-GOOGLE-456',
}

/** El envoltorio tal cual lo escribe desplegar.sh (el mismo heredoc, expandido por bash con su NODE y su PUERTO). */
function envoltorio(dir: string, node: string): string {
  const script = readFileSync(join(DESPLEGAR, 'desplegar.sh'), 'utf8')
  const m = script.match(/sudo tee \/usr\/local\/bin\/esme-faro >\/dev\/null <<WRAP\n([\s\S]*?)\nWRAP\n/)
  expect(m, 'desplegar.sh ya no escribe /usr/local/bin/esme-faro como antes').not.toBeNull()
  const r = spawnSync('/bin/bash', ['-c', `cat <<WRAP\n${m![1]}\nWRAP\n`], { env: { NODE: node, PUERTO: '8787' }, encoding: 'utf8' })
  expect(r.status, r.stderr).toBe(0)
  const ruta = join(dir, 'esme-faro')
  writeFileSync(ruta, r.stdout.replaceAll('/etc/esme-faro/faro.env', join(dir, 'faro.env')), { mode: 0o755 })
  return ruta
}

describe('la línea de órdenes del servidor', () => {
  it('ningún proceso que lanza recibe un secreto de faro.env en su línea de órdenes, y el Faro los recibe todos', () => {
    const dir = mkdtempSync(join(tmpdir(), 'faro-envoltorio-'))
    carpetas.push(dir)
    const espias = join(dir, 'espias')
    mkdirSync(join(dir, 'bin'))
    mkdirSync(espias)
    // Cada orden que el envoltorio pueda lanzar pasa por un espía que apunta sus argumentos y luego hace lo suyo.
    // El PATH tiene solo los espías: lo que no esté aquí, falla, así que ninguna orden se escapa sin mirar.
    for (const orden of ['env', 'grep', 'sed', 'cat', 'tr', 'cut', 'head', 'tail', 'xargs', 'awk', 'printf', 'tee']) {
      const real = ['/usr/bin', '/bin'].map((d) => join(d, orden)).find((p) => existsSync(p))
      if (!real) continue
      writeFileSync(join(dir, 'bin', orden), `#!/bin/bash\nprintf '%s\\n' "$@" > "${espias}/${orden}.$$"\nexec ${real} "$@"\n`, { mode: 0o755 })
    }
    const node = join(dir, 'node-falso')
    writeFileSync(node, `#!/bin/bash\nprintf '%s\\n' "$@" > "${espias}/node.$$"\n/usr/bin/env > "${dir}/entorno"\n`, { mode: 0o755 })
    writeFileSync(join(dir, 'faro.env'), [
      '# La configuración del Faro',
      'FARO_URL=https://faro.esme.app',
      'FARO_CORREO=smtp',
      `FARO_SMTP_URL=${SECRETOS.FARO_SMTP_URL}`,
      'FARO_REMITENTE="Esme <hola@esme.app>"',
      `FARO_GITHUB_SECRETO='${SECRETOS.FARO_GITHUB_SECRETO}'`,
      `FARO_GOOGLE_SECRETO=${SECRETOS.FARO_GOOGLE_SECRETO}`,
      'FARO_NOMBRE=Esme $HOME #no-es-comentario',
      '',
    ].join('\n'))

    const r = spawnSync('/bin/bash', [envoltorio(dir, node), 'comprobar', '--correo', 'usuario@ejemplo.com'], { env: { PATH: join(dir, 'bin'), HOME: dir }, encoding: 'utf8' })
    expect(r.status, r.stderr).toBe(0)

    const argumentos = readdirSync(espias).map((f) => readFileSync(join(espias, f), 'utf8')).join('\n')
    for (const [nombre, valor] of Object.entries(SECRETOS)) expect(argumentos, nombre).not.toContain(valor)
    // El Faro (aquí, el node falso) sí los recibe, por el entorno, tal cual estaban (sin comillas, sin expandir nada).
    const entorno = readFileSync(join(dir, 'entorno'), 'utf8').split('\n')
    for (const [nombre, valor] of Object.entries(SECRETOS)) expect(entorno).toContain(`${nombre}=${valor}`)
    expect(entorno).toContain('FARO_REMITENTE=Esme <hola@esme.app>')
    expect(entorno).toContain('FARO_NOMBRE=Esme $HOME #no-es-comentario')
    expect(entorno).toEqual(expect.arrayContaining(['FARO_DATOS=/srv/esme-faro', 'FARO_PUERTO=8787', 'FARO_PROXY_CONFIABLE=1']))
    // Y sus argumentos son los de la orden, nada más.
    const delNode = readdirSync(espias).filter((f) => f.startsWith('node.')).map((f) => readFileSync(join(espias, f), 'utf8').trim().split('\n'))
    expect(delNode).toEqual([['--disable-warning=ExperimentalWarning', '/opt/esme-faro/app/src/cli.ts', 'comprobar', '--correo', 'usuario@ejemplo.com']])
  })
})

const form = (campos: Record<string, string>): RequestInit => ({ method: 'POST', body: new URLSearchParams(campos), headers: { 'content-type': 'application/x-www-form-urlencoded' } })

/** Las redirecciones que manda el Faro de verdad cuando una Esme se conecta (el código va dentro) y cuando alguien
 * entra para aprobarla. Devuelve las cabeceras Location y el código, para buscarlo en lo que quede. */
async function redireccionesConCodigo(f: Faro) {
  const pedido = await (await f.pedir('/v1/dispositivo/codigo', form({ cliente: 'esme-escritorio', nombre: 'portátil' }))).json() as { user_code: string }
  const codigo = pedido.user_code
  const n = f.navegador()
  const locations: string[] = []
  const r1 = await n.get(`/conectar?codigo=${codigo}`)
  locations.push(r1.headers.get('location')!)
  const siguiente = new URL(locations[0], 'http://x').searchParams.get('siguiente')!
  expect((await n.formulario('/entrar/correo', { correo: 'ana@ejemplo.com', siguiente })).status).toBe(303)
  const r2 = await n.formulario('/entrar/codigo', { codigo: f.codigoPara('ana@ejemplo.com') })
  locations.push(r2.headers.get('location')!)
  f.avanzar(11 * 60_000)
  locations.push((await n.formulario('/conectar', { codigo, decision: 'aprobar' })).headers.get('location')!)
  // Las tres llevan el código (o no habría nada que probar).
  for (const l of locations) expect(decodeURIComponent(decodeURIComponent(l)), l).toContain(codigo)
  return { locations, codigo }
}

describe('el registro de Caddy (despliegue con Docker)', () => {
  const caddyfile = readFileSync(join(DESPLEGAR, 'Caddyfile'), 'utf8')
  /** Los filtros de un campo: «<campo> regexp <patrón> <reemplazo>» (Go: ${1} es el grupo 1). */
  const filtrosDe = (campo: string) => [...caddyfile.matchAll(new RegExp(`${campo}\\s+regexp\\s+"([^"]+)"\\s+"([^"]*)"`, 'g'))]
    .map((m) => (valor: string) => valor.replace(new RegExp(m[1], 'g'), m[2].replace(/\$\{(\d+)\}/g, '$$$1')))
  const filtros = filtrosDe('request>uri')
  const filtrosLocation = filtrosDe('resp_headers>Location')

  it('cada registro que escribe Caddy pasa por el filtro (ninguno sale en crudo)', () => {
    const registros = [...caddyfile.matchAll(/\blog\b[^{\n]*\{/g)].length
    expect(registros).toBeGreaterThan(0)
    expect(filtros).toHaveLength(registros)
    expect(filtrosLocation).toHaveLength(registros)
    expect([...caddyfile.matchAll(/format filter \{/g)]).toHaveLength(registros)
    expect([...caddyfile.matchAll(/request>headers>Referer delete/g)]).toHaveLength(registros)
  })

  it('las redirecciones del Faro (Location) salen sin el código de conectar una Esme', async () => {
    const { locations, codigo } = await redireccionesConCodigo(montar())
    const casos = [...locations, 'https://faro.esme.app/invitacion/TOKEN-DE-INVITACION', '/invitacion/TOKEN-DE-INVITACION?x=1', '/entrar/enlace?t=TOKEN-DEL-ENLACE']
    expect(filtrosLocation.length).toBeGreaterThan(0)
    for (const filtro of filtrosLocation) {
      for (const l of casos) {
        const limpio = filtro(l)
        for (const secreto of [codigo, codigo.replace('-', ''), 'TOKEN-DE-INVITACION', 'TOKEN-DEL-ENLACE']) expect(limpio, l).not.toContain(secreto)
        expect(limpio.split('?')[0], l).toBe(l.includes('/invitacion/') ? l.replace(/\/invitacion\/.*$/, '/invitacion/oculto') : l.split('?')[0])
      }
      expect(filtro('/cuenta')).toBe('/cuenta')
    }
  })

  it('el filtro quita los tokens de la dirección y deja lo demás legible', () => {
    const casos: [string, string][] = [
      ['/entrar/enlace?t=TOKEN-DEL-ENLACE', 'TOKEN-DEL-ENLACE'],
      ['/invitacion/TOKEN-DE-INVITACION', 'TOKEN-DE-INVITACION'],
      ['/invitacion/TOKEN-DE-INVITACION?x=1', 'TOKEN-DE-INVITACION'],
      ['/entrar/google/vuelta?code=CODIGO-OAUTH&state=ESTADO', 'CODIGO-OAUTH'],
      ['/entrar/github/vuelta?state=ESTADO&code=CODIGO-OAUTH', 'CODIGO-OAUTH'],
      ['/conectar?codigo=ABCD-EFGH', 'ABCD-EFGH'],
    ]
    for (const filtro of filtros) {
      for (const [uri, secreto] of casos) {
        const limpio = filtro(uri)
        expect(limpio, uri).not.toContain(secreto)
        expect(limpio.split('?')[0], uri).toBe(uri.startsWith('/invitacion/') ? '/invitacion/oculto' : uri.split('?')[0])
      }
      expect(filtro('/panel/personas')).toBe('/panel/personas')
      expect(filtro('/estaticos/faro.css')).toBe('/estaticos/faro.css')
    }
  })
})

/** Un puerto libre en 127.0.0.1 (se pide uno al sistema y se suelta). */
const puertoLibre = () => new Promise<number>((ok) => {
  const s = createServer()
  s.listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => ok(p)) })
})

describe.skipIf(!process.env.FARO_CADDY)('con un Caddy de verdad (FARO_CADDY)', () => {
  const caddy = process.env.FARO_CADDY!

  /** Arranca Caddy con ese Caddyfile, le pasa tráfico (`fn`) y devuelve todo lo que escribió (stdout y stderr). */
  async function conCaddy(caddyfile: string, dominio: string, fn: (pedir: (ruta: string, init?: RequestInit) => Promise<Response>) => Promise<void>) {
    const dir = mkdtempSync(join(tmpdir(), 'faro-caddy-'))
    carpetas.push(dir)
    writeFileSync(join(dir, 'Caddyfile'), caddyfile)
    const proceso = spawn(caddy, ['run', '--adapter', 'caddyfile', '--config', join(dir, 'Caddyfile')], {
      env: { PATH: process.env.PATH, HOME: dir, XDG_DATA_HOME: dir, XDG_CONFIG_HOME: dir, FARO_DOMINIO: dominio },
    })
    let registro = ''
    proceso.stdout.on('data', (b) => { registro += b })
    proceso.stderr.on('data', (b) => { registro += b })
    const pedir = (ruta: string, init: RequestInit = {}) => fetch(`${dominio}${ruta}`, { redirect: 'manual', ...init })
    try {
      for (let i = 0; ; i++) {
        if (await pedir('/').then(() => true, () => false)) break
        expect(i, registro).toBeLessThan(100)
        await new Promise((ok) => setTimeout(ok, 100))
      }
      await fn(pedir)
      await new Promise((ok) => setTimeout(ok, 300))
    } finally {
      proceso.kill('SIGTERM')
      await new Promise((ok) => proceso.once('exit', ok))
    }
    return registro
  }

  it('la puerta sin Docker: ni con el Faro caído escribe un token', async () => {
    const f = montar()
    const servidor = serve({ fetch: f.app.fetch, port: 0, hostname: '127.0.0.1' })
    await new Promise((ok) => servidor.once('listening', ok))
    const puertoFaro = (servidor.address() as { port: number }).port
    const dominio = `http://127.0.0.1:${await puertoLibre()}`
    // El Caddyfile del servidor: el de Ubuntu (sin opciones globales) más la puerta, como la deja desplegar.sh.
    const caddyfile = `{\n\tadmin off\n}\n${puertaSinDocker(dominio, String(puertoFaro))}`
    const secretos: string[] = []
    let respuesta = ''
    const registro = await conCaddy(caddyfile, dominio, async (pedir) => {
      expect((await pedir('/entrar/correo', { ...form({ correo: 'ana@ejemplo.com' }), headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'http://localhost:8787' } })).status).toBe(303)
      const enlace = f.enlacePara('ana@ejemplo.com')!.searchParams.get('t')!
      const operador = crearCreador(f.ctx, 'usuario@ejemplo.com', 'Operador')
      expect(await invitar(f.ctx, { correo: 'bea@ejemplo.com', papel: 'equipo' }, operador, null)).toMatchObject({ ok: true })
      const invitacion = f.cartero.buzon.at(-1)!.texto.match(/\/invitacion\/([\w-]+)/)![1]
      secretos.push(enlace, invitacion)
      expect((await pedir(`/entrar/enlace?t=${enlace}`)).status).toBe(200)
      await new Promise((ok) => servidor.close(ok))
      const r = await pedir(`/invitacion/${invitacion}?t=${enlace}`)
      expect(r.status).toBe(502)
      respuesta = await r.text()
    })
    expect(secretos).toHaveLength(2)
    for (const secreto of secretos) expect(registro).not.toContain(secreto)
    expect(respuesta).toMatch(/Faro no responde/)
  })

  it('el Caddyfile vale para Caddy', () => {
    const dir = mkdtempSync(join(tmpdir(), 'faro-caddy-'))
    carpetas.push(dir)
    const r = spawnSync(caddy, ['validate', '--adapter', 'caddyfile', '--config', join(DESPLEGAR, 'Caddyfile')], {
      env: { PATH: process.env.PATH, HOME: dir, XDG_DATA_HOME: dir, XDG_CONFIG_HOME: dir, FARO_DOMINIO: 'faro.ejemplo.com' }, encoding: 'utf8', timeout: 30_000,
    })
    expect(r.status, `${r.stdout}${r.stderr}`).toBe(0)
    expect(`${r.stdout}${r.stderr}`).toMatch(/Valid configuration/)
  })

  it('con tráfico de verdad, ni sus registros de acceso ni los de errores guardan un token', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'faro-caddy-'))
    carpetas.push(dir)
    const f = montar()
    const servidor = serve({ fetch: f.app.fetch, port: 0, hostname: '127.0.0.1' })
    await new Promise((ok) => servidor.once('listening', ok))
    const puertoFaro = (servidor.address() as { port: number }).port
    const puerto = await puertoLibre()
    // El mismo Caddyfile; solo cambia adónde está el Faro, y sin la API de administración de Caddy.
    writeFileSync(join(dir, 'Caddyfile'), readFileSync(join(DESPLEGAR, 'Caddyfile'), 'utf8').replace('faro:8787', `127.0.0.1:${puertoFaro}`).replace(/^\{\n/m, '{\n\tadmin off\n'))
    const proceso = spawn(caddy, ['run', '--adapter', 'caddyfile', '--config', join(dir, 'Caddyfile')], {
      env: { PATH: process.env.PATH, HOME: dir, XDG_DATA_HOME: dir, XDG_CONFIG_HOME: dir, FARO_DOMINIO: `http://127.0.0.1:${puerto}` },
    })
    let registro = ''
    proceso.stdout.on('data', (b) => { registro += b })
    proceso.stderr.on('data', (b) => { registro += b })
    const base = `http://127.0.0.1:${puerto}`
    const pedir = (ruta: string, init: RequestInit = {}) => fetch(`${base}${ruta}`, { redirect: 'manual', ...init })
    const secretos: string[] = []
    try {
      for (let i = 0; ; i++) {
        if (await pedir('/').then(() => true, () => false)) break
        expect(i, registro).toBeLessThan(100)
        await new Promise((ok) => setTimeout(ok, 100))
      }
      // Conectar una Esme: el código va en la dirección y en la redirección a /entrar.
      const pedido = await (await pedir('/v1/dispositivo/codigo', form({ cliente: 'esme-escritorio' }))).json() as { user_code: string }
      secretos.push(pedido.user_code, pedido.user_code.replace('-', ''))
      expect((await pedir(`/conectar?codigo=${pedido.user_code}`)).status).toBe(303)
      // El enlace de entrar y una invitación, con un Referer que también los lleva.
      expect((await pedir('/entrar/correo', { ...form({ correo: 'ana@ejemplo.com' }), headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'http://localhost:8787' } })).status).toBe(303)
      const enlace = f.enlacePara('ana@ejemplo.com')!.searchParams.get('t')!
      secretos.push(enlace)
      expect((await pedir(`/entrar/enlace?t=${enlace}`, { headers: { referer: `${base}/entrar/enlace?t=${enlace}` } })).status).toBe(200)
      const operador = crearCreador(f.ctx, 'usuario@ejemplo.com', 'Operador')
      expect(await invitar(f.ctx, { correo: 'bea@ejemplo.com', papel: 'equipo' }, operador, null)).toMatchObject({ ok: true })
      const invitacion = f.cartero.buzon.at(-1)!.texto.match(/\/invitacion\/([\w-]+)/)![1]
      secretos.push(invitacion)
      expect((await pedir(`/invitacion/${invitacion}`)).status).toBe(200)
      // Y una petición que Caddy no puede llevar al Faro (el Faro se para): va al registro de errores.
      await new Promise((ok) => servidor.close(ok))
      expect((await pedir(`/invitacion/${invitacion}?t=${enlace}`)).status).toBe(502)
      await new Promise((ok) => setTimeout(ok, 300))
    } finally {
      proceso.kill('SIGTERM')
      await new Promise((ok) => proceso.once('exit', ok))
      servidor.close()
    }
    expect(registro).toContain('/invitacion/oculto')
    expect(registro).toMatch(/"Location": \["\/entrar\?oculto"\]/)
    expect(secretos).toHaveLength(4)
    for (const secreto of secretos) expect(registro).not.toContain(secreto)
  })
})

/** La puerta de Caddy que escribe desplegar.sh (sin Docker), con su printf de verdad. */
function puertaSinDocker(dominio = 'faro.ejemplo.com', puerto = '8787') {
  const script = readFileSync(join(DESPLEGAR, 'desplegar.sh'), 'utf8')
  const m = script.match(/(printf '[^']*' "\$DOMINIO" "\$PUERTO")[^\n]*\n\s*\| sudo tee \/etc\/caddy\/\.esme-faro\.caddy\.nueva/)
  expect(m, 'desplegar.sh ya no escribe la puerta nueva (/etc/caddy/.esme-faro.caddy.nueva) como antes').not.toBeNull()
  const r = spawnSync('/bin/bash', ['-c', m![1]], { env: { DOMINIO: dominio, PUERTO: puerto }, encoding: 'utf8' })
  expect(r.status, r.stderr).toBe(0)
  return r.stdout
}

describe('el registro de Caddy (despliegue sin Docker)', () => {
  it('la puerta que escribe desplegar.sh no lleva registro de acceso, o lo lleva filtrado', () => {
    const puerta = puertaSinDocker()
    expect(puerta).toContain('reverse_proxy')
    const registros = [...puerta.matchAll(/\blog\b[^{\n]*\{/g)].length
    expect([...puerta.matchAll(/format filter \{/g)]).toHaveLength(registros)
    expect([...puerta.matchAll(/request>uri\s+regexp/g)]).toHaveLength(registros)
    expect([...puerta.matchAll(/resp_headers>Location\s+regexp/g)]).toHaveLength(registros)
  })

  it('si el Faro no responde, Caddy contesta él y no apunta el error (que llevaría la dirección entera)', () => {
    // Sin registro propio, Caddy escribe los fallos del proxy en su registro general (el journal) con la dirección
    // tal cual: /invitacion/<token>, ?t=… Con handle_errors, el fallo queda en nivel debug, que no se escribe.
    expect(puertaSinDocker()).toMatch(/handle_errors \{\s*respond "[^"]+" \{err\.status_code\}\s*\}/)
  })
})
