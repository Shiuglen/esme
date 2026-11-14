import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { correrReal, type Correr } from './proceso'
import { argsSsh, explicarSsh, lugarSsh, opcionesSsh, validarSsh } from './ssh'
import type { ConfigSsh } from './tipos'

const cfg: ConfigSsh = { clase: 'ssh', id: 'ssh-1', nombre: 'Mi servidor', host: 'build.ejemplo.test' }
const valor = (a: string[], opcion: string) => a.filter((x, i) => a[i - 1] === '-o' && x.startsWith(`${opcion}=`)).map((x) => x.slice(opcion.length + 1))

describe('las opciones de ssh', () => {
  const a = opcionesSsh(cfg, '/tmp/esme-ssh-x/c')
  it('nunca pide contraseña ni acepta un servidor desconocido', () => {
    expect(valor(a, 'BatchMode')).toEqual(['yes'])
    expect(valor(a, 'StrictHostKeyChecking')).toEqual(['yes'])
    expect(valor(a, 'PasswordAuthentication')).toEqual(['no'])
    expect(valor(a, 'KbdInteractiveAuthentication')).toEqual(['no'])
    expect(a.join(' ')).not.toMatch(/StrictHostKeyChecking=(no|accept-new)|UserKnownHostsFile=\/dev\/null/)
  })
  it('tu agente y tus reenvíos no viajan al servidor', () => {
    expect(valor(a, 'ForwardAgent')).toEqual(['no'])
    expect(valor(a, 'ClearAllForwardings')).toEqual(['yes'])
  })
  it('la conexión maestra, si hay dónde', () => {
    expect(valor(a, 'ControlMaster')).toEqual(['auto'])
    expect(valor(a, 'ControlPath')).toEqual(['/tmp/esme-ssh-x/c'])
    expect(valor(opcionesSsh(cfg, null), 'ControlMaster')).toEqual([])
  })
  it('con tu fichero de clave, solo esa', () => {
    const b = opcionesSsh({ ...cfg, identidad: '/home/ana/.ssh/id_ed25519', usuario: 'ana', puerto: 2222 }, null)
    expect(b).toEqual(expect.arrayContaining(['-i', '/home/ana/.ssh/id_ed25519', '-l', 'ana', '-p', '2222']))
    expect(valor(b, 'IdentitiesOnly')).toEqual(['yes'])
    expect(valor(a, 'IdentitiesOnly')).toEqual([])   // sin fichero, las de tu ssh-agent
  })
  it('«--» antes del servidor, y el script en un solo argumento citado', () => {
    const x = argsSsh(cfg, null, `echo 'hola'`)
    expect(x.slice(-3)).toEqual(['--', 'build.ejemplo.test', `sh -c 'echo '\\''hola'\\'''`])
  })
})

describe('validar el servidor', () => {
  for (const host of ['-oProxyCommand=touch /tmp/x', 'host;rm -rf ~', 'a b', '', 'host\nx', '-p'])
    it(`rechaza el servidor ${JSON.stringify(host)}`, () => {
      expect(validarSsh({ ...cfg, host })).not.toBeNull()
      expect(() => argsSsh({ ...cfg, host }, null, 'true')).toThrow()
    })
  it('rechaza usuario, puerto, clave y carpeta raros', () => {
    expect(validarSsh({ ...cfg, usuario: '-oProxyCommand=x' })).not.toBeNull()
    expect(validarSsh({ ...cfg, puerto: 0 })).not.toBeNull()
    expect(validarSsh({ ...cfg, identidad: '.ssh/id' })).not.toBeNull()
    expect(validarSsh({ ...cfg, carpeta: 'relativa' })).not.toBeNull()
    expect(validarSsh({ ...cfg, host: '192.168.1.10', usuario: 'ana.lopez', puerto: 22 })).toBeNull()
    expect(validarSsh({ ...cfg, host: 'fe80::1' })).toBeNull()
  })
  it('explica los fallos de conexión', () => {
    expect(explicarSsh('Host key verification failed.', 'h')).toMatch(/known_hosts/)
    expect(explicarSsh('ana@h: Permission denied (publickey).', 'h')).toMatch(/ssh-agent/)
    expect(explicarSsh('todo bien', 'h')).toBeNull()
  })
})

// El servidor falso: este mismo ordenador. Lo que ssh mandaría al shell de allí (el último argumento) se le da a `sh -c`,
// como hace sshd con el shell de tu usuario; así se prueba de verdad el citado, con rutas con espacios y comillas.
function servidorFalso() {
  const llamadas: string[][] = []
  const correr: Correr = (p, args, x = {}) => {
    if (p !== 'ssh') return correrReal(p, args, x)
    llamadas.push([...args])
    if (args.includes('-O')) return Promise.resolve({ codigo: 0, salida: Buffer.alloc(0), error: '' })
    return correrReal('sh', ['-c', args[args.length - 1]], { ...x, env: { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: process.env.HOME ?? '/' } })
  }
  return { correr, llamadas }
}

const dirs: string[] = []
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })
function repo(): string {
  const d = mkdtempSync(join(tmpdir(), 'esme-ssh-copia-'))
  dirs.push(d)
  const g = (...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: d })
  g('init', '-q')
  writeFileSync(join(d, 'a.txt'), 'uno\n'); mkdirSync(join(d, 'app')); writeFileSync(join(d, 'app', 'b.txt'), 'bé\n')
  writeFileSync(join(d, '.gitignore'), 'node_modules/\n')
  g('add', '-A'); g('commit', '-q', '-m', 'base')
  writeFileSync(join(d, 'sin seguir.txt'), 'nuevo\n')
  return d
}

describe('el servidor por ssh, de punta a punta con un servidor falso', () => {
  it('lleva la copia, ejecuta, trae los cambios a tu copia, sube los tuyos y borra al cerrar', async () => {
    const copia = repo()
    const remoto = mkdtempSync(join(tmpdir(), 'esme-remoto-'))
    dirs.push(remoto)
    const carpeta = join(remoto, `carpeta con 'comillas' y espacios`)
    mkdirSync(carpeta)
    const f = servidorFalso()
    const s = await lugarSsh({ ...cfg, carpeta }, { correr: f.correr }).preparar({ ruta: copia, entorno: { LANG: 'C', NPM_TOKEN: 'npm-falso-123' } })
    expect(s.montada).toBe(false)
    const base = readdirSync(carpeta)
    expect(base).toHaveLength(1)
    const dir = join(carpeta, base[0], 'copia')
    // llegó todo lo tuyo (también lo nuevo sin seguir) y nada ignorado
    expect(readFileSync(join(dir, 'sin seguir.txt'), 'utf8')).toBe('nuevo\n')
    expect(readFileSync(join(dir, 'app', 'b.txt'), 'utf8')).toBe('bé\n')

    // una orden que crea, cambia y borra allí: vuelve a tu copia
    const r = await s.ejecutar(`echo creado > "fichero con espacios.txt" && echo cambiado > a.txt && rm "sin seguir.txt" && pwd`, { cwd: '.' })
    expect(r.codigo).toBe(0)
    expect(r.salida.trim()).toBe(dir)
    expect(readFileSync(join(copia, 'fichero con espacios.txt'), 'utf8')).toBe('creado\n')
    expect(readFileSync(join(copia, 'a.txt'), 'utf8')).toBe('cambiado\n')
    expect(existsSync(join(copia, 'sin seguir.txt'))).toBe(false)

    // lo que cambias aquí sube antes de la siguiente orden (también lo borrado), en la subcarpeta
    writeFileSync(join(copia, 'app', 'b.txt'), 'cambiado aquí\n')
    rmSync(join(copia, 'fichero con espacios.txt'))
    const r2 = await s.ejecutar('cat b.txt; ls ..', { cwd: 'app' })
    expect(r2.salida).toContain('cambiado aquí')
    expect(r2.salida).not.toContain('fichero con espacios')

    // lo declarado llega a la orden, pero no viaja en los argumentos de ssh
    expect((await s.ejecutar('printf %s "$NPM_TOKEN"; printf %s "$HOME" | grep -c ana || true')).salida).toContain('npm-falso-123')
    expect(f.llamadas.flat().join(' ')).not.toContain('npm-falso-123')
    // y sale con su código, también cuando falla
    expect((await s.ejecutar('exit 7')).codigo).toBe(7)
    expect((await s.ejecutar('sleep 5', { plazoMs: 1000 })).motivo).toBe('tiempo')

    // un intento de inyección por la ruta no corre nada: es un nombre de fichero (que no existe)
    const trampa = join(remoto, 'INYECTADO')
    await expect(s.leer(`x'; touch ${trampa}; echo '`)).rejects.toThrow(/No pude leer/)
    await expect(s.leer('$(touch ' + trampa + ')')).rejects.toThrow()
    expect(existsSync(trampa)).toBe(false)
    await expect(s.leer('../../fuera')).rejects.toThrow(/fuera de la copia/)

    // escribir allí y traer el parche: vuelve a tu copia
    await s.escribir(`nuevo/con 'comilla'.txt`, 'desde el servidor\n')
    expect(await s.listar('nuevo')).toEqual([`con 'comilla'.txt`])
    const p = await s.traerCambios()
    expect(p).toContain(`con 'comilla'.txt`)
    expect(readFileSync(join(copia, 'nuevo', `con 'comilla'.txt`), 'utf8')).toBe('desde el servidor\n')
    expect(await s.traerCambios()).toBe('')

    await s.cerrar()
    expect(readdirSync(carpeta)).toEqual([])   // la carpeta temporal de allí, borrada
    expect(f.llamadas.some((a) => a.includes('-O') && a.includes('exit'))).toBe(true)   // y la conexión maestra, cerrada
    const control = f.llamadas[0][f.llamadas[0].indexOf('ControlMaster=auto') + 2]?.replace('ControlPath=', '')
    expect(control && existsSync(join(control, '..'))).toBe(false)
  }, 30_000)

  it('si el servidor no tiene git, lo dice y no deja nada', async () => {
    const copia = repo()
    const remoto = mkdtempSync(join(tmpdir(), 'esme-remoto-'))
    dirs.push(remoto)
    const f = servidorFalso()
    // un servidor donde `git` no está
    const sinGit: Correr = (p, a, x) => f.correr(p, p === 'ssh' ? [...a.slice(0, -1), a[a.length - 1].replace('command -v git ', 'command -v git-que-no-hay ')] : a, x)
    await expect(lugarSsh({ ...cfg, carpeta: remoto }, { correr: sinGit }).preparar({ ruta: copia, entorno: {} })).rejects.toThrow(/git y tar/)
    expect(readdirSync(remoto)).toEqual([])
  })
})

describe('una carpeta temporal rara', () => {
  it('no se usa ni se borra: podría ser tu casa', async () => {
    const copia = repo()
    const scripts: string[] = []
    const raro: Correr = async (p, a, x) => {
      if (p !== 'ssh') return correrReal(p, a, x)
      scripts.push(a[a.length - 1])
      return { codigo: 0, salida: Buffer.from(a[a.length - 1].includes('mktemp') ? '/home/ana\n' : ''), error: '' }
    }
    await expect(lugarSsh(cfg, { correr: raro }).preparar({ ruta: copia, entorno: {} })).rejects.toThrow(/carpeta temporal rara/)
    expect(scripts.some((s) => s.includes('rm -rf'))).toBe(false)
  })
})

// Con un sshd de verdad solo si se pide (ESME_PRUEBA_SSH=usuario@servidor, ya en tus known_hosts y con tu agente) y hay ssh.
const destino = process.env.ESME_PRUEBA_SSH
const haySsh = (() => { try { execFileSync('ssh', ['-V'], { stdio: 'ignore' }); return !!destino } catch { return false } })()
describe.skipIf(!haySsh)('un servidor de verdad por ssh', () => {
  it('ejecuta y trae el parche', async () => {
    const [usuario, host] = destino!.includes('@') ? destino!.split('@') : [undefined, destino!]
    const copia = repo()
    const s = await lugarSsh({ ...cfg, host: host!, ...(usuario ? { usuario } : {}) }).preparar({ ruta: copia, entorno: {} })
    try {
      expect((await s.ejecutar('echo esme > real.txt && echo ok')).salida).toContain('ok')
      expect(readFileSync(join(copia, 'real.txt'), 'utf8')).toBe('esme\n')
    } finally { await s.cerrar() }
  }, 60_000)
})
