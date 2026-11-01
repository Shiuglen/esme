// Lo que deja el despliegue en el servidor, mirado por dentro:
// - la línea de órdenes (/usr/local/bin/esme-faro, que desplegar.sh escribe) no puede pasar los secretos de faro.env
//   como argumentos de ningún proceso: cualquier usuario del servidor lee /proc/<pid>/cmdline;
// - el Caddy del despliegue con Docker no puede escribir en su registro los tokens que van en la dirección (el
//   enlace de entrar, las invitaciones, el código de vuelta de Google y GitHub).
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'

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

describe('el registro de Caddy (despliegue con Docker)', () => {
  const caddyfile = readFileSync(join(DESPLEGAR, 'Caddyfile'), 'utf8')
  /** Los filtros del campo request>uri: «regexp <patrón> <reemplazo>» (Go: ${1} es el grupo 1). */
  const filtros = [...caddyfile.matchAll(/request>uri\s+regexp\s+"([^"]+)"\s+"([^"]*)"/g)]
    .map((m) => (uri: string) => uri.replace(new RegExp(m[1], 'g'), m[2].replace(/\$\{(\d+)\}/g, '$$$1')))

  it('cada registro que escribe Caddy pasa por el filtro (ninguno sale en crudo)', () => {
    const registros = [...caddyfile.matchAll(/\blog\b[^{\n]*\{/g)].length
    expect(registros).toBeGreaterThan(0)
    expect(filtros).toHaveLength(registros)
    expect([...caddyfile.matchAll(/format filter \{/g)]).toHaveLength(registros)
    expect([...caddyfile.matchAll(/request>headers>Referer delete/g)]).toHaveLength(registros)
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

describe('el registro de Caddy (despliegue sin Docker)', () => {
  it('la puerta que escribe desplegar.sh no lleva registro de acceso, o lo lleva filtrado', () => {
    const script = readFileSync(join(DESPLEGAR, 'desplegar.sh'), 'utf8')
    const m = script.match(/printf '([^']*)'[^\n]*\n\s*\| sudo tee \/etc\/caddy\/esme-faro\.caddy/)
    expect(m, 'desplegar.sh ya no escribe /etc/caddy/esme-faro.caddy como antes').not.toBeNull()
    const puerta = m![1].replaceAll('\\n', '\n').replaceAll('\\t', '\t')
    expect(puerta).toContain('reverse_proxy')
    const registros = [...puerta.matchAll(/\blog\b[^{\n]*\{/g)].length
    expect([...puerta.matchAll(/format filter \{/g)]).toHaveLength(registros)
    expect([...puerta.matchAll(/request>uri\s+regexp/g)]).toHaveLength(registros)
  })
})
