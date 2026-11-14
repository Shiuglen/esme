import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, onTestFinished } from 'vitest'
import { argsExec, argsRun, detectarPrograma, imagenPara, lugarContenedor, usuarioDentro, validarContenedor } from './contenedor'
import type { Correr, Proceso } from './proceso'

const base = { programa: 'docker' as const, nombre: 'esme-c1-ab', etiqueta: 'c1', raiz: '/home/ana/.config/Esme/taller/copias/t1', imagen: 'node:22-bookworm-slim', red: false, usuario: { uid: 1001, gid: 1001 } }
/** El valor que sigue a una bandera. */
const tras = (a: string[], bandera: string) => a[a.indexOf(bandera) + 1]

describe('la orden que arranca el contenedor', () => {
  const a = argsRun(base)
  it('sin red de serie, y la red solo si la enciendes', () => {
    expect(tras(a, '--network')).toBe('none')
    expect(argsRun({ ...base, red: true })).not.toContain('--network')
  })
  it('sin privilegios: sin capacidades, sin ganar privilegios y con la raíz de solo lectura', () => {
    expect(tras(a, '--cap-drop')).toBe('ALL')
    expect(tras(a, '--security-opt')).toBe('no-new-privileges')
    expect(a).toContain('--read-only')
    expect(a).not.toContain('--privileged')
    expect(tras(a, '--tmpfs')).toMatch(/^\/tmp:.*nosuid/)
  })
  it('nunca root dentro', () => {
    expect(tras(a, '--user')).toBe('1001:1001')
    expect(tras(argsRun({ ...base, usuario: { uid: 0, gid: 0 } }), '--user')).toBe('1000:1000')
    expect(tras(argsRun({ ...base, usuario: null }), '--user')).toBe('1000:1000')
    expect(usuarioDentro({ uid: 0, gid: 5 }).uid).not.toBe(0)
  })
  it('con topes de CPU, memoria y procesos', () => {
    expect(tras(a, '--cpus')).toBe('2')
    expect(tras(a, '--memory')).toBe('4096m')
    expect(tras(a, '--pids-limit')).toBe('512')
    const b = argsRun({ ...base, cpus: 1, memoriaMb: 512, procesos: 64 })
    expect([tras(b, '--cpus'), tras(b, '--memory'), tras(b, '--pids-limit')]).toEqual(['1', '512m', '64'])
  })
  it('la copia montada en /trabajo y nada más de tu casa', () => {
    expect(a.filter((x) => x === '--mount')).toHaveLength(1)
    expect(tras(a, '--mount')).toBe(`type=bind,src=${base.raiz},dst=/trabajo`)
    expect(tras(a, '--workdir')).toBe('/trabajo')
    expect(tras(a, '--env')).toBe('HOME=/tmp')
    expect(a).not.toContain('-v')
  })
  it('el .git de un worktree, solo de lectura', () => {
    const b = argsRun({ ...base, gitComun: '/home/ana/proyecto/.git' })
    expect(b).toContain('type=bind,src=/home/ana/proyecto/.git,dst=/home/ana/proyecto/.git,readonly')
  })
  it('se borra al pararse y lleva su etiqueta', () => {
    expect(a.slice(0, 3)).toEqual(['run', '-d', '--rm'])
    expect(tras(a, '--label')).toBe('esme.lugar=c1')
    expect(a.slice(-4)).toEqual(['node:22-bookworm-slim', 'tail', '-f', '/dev/null'])
  })
  it('podman sin root mapea tu usuario', () => {
    expect(tras(argsRun({ ...base, programa: 'podman' }), '--userns')).toBe('keep-id')
    expect(argsRun(base)).not.toContain('--userns')
  })
  it('una coma en la ruta no se cuela en el montaje', () => {
    expect(() => argsRun({ ...base, raiz: '/tmp/a,dst=/etc' })).toThrow()
  })
})

describe('una orden dentro', () => {
  it('en su carpeta, con los nombres del entorno sin sus valores y con su plazo', () => {
    const a = argsExec({ nombre: 'esme-c1-ab', cwd: 'app', nombres: ['NPM_TOKEN'], plazoS: 30, orden: 'npm test' })
    expect(a).toEqual(['exec', '--workdir', '/trabajo/app', '--env', 'NPM_TOKEN', 'esme-c1-ab', 'timeout', '-s', 'KILL', '30', 'sh', '-c', 'exec 2>&1\nnpm test'])
    expect(argsExec({ nombre: 'x', cwd: '.', nombres: [], plazoS: 0.2, orden: 'ls' })).toContain('/trabajo')
  })
})

describe('la imagen según el proyecto', () => {
  it('por la orden con que se comprueba', () => {
    expect(imagenPara('npm test')).toMatch(/^node:/)
    expect(imagenPara('pnpm run check')).toMatch(/^node:/)
    expect(imagenPara('pytest')).toMatch(/^python:/)
    expect(imagenPara('cargo test')).toMatch(/^rust:/)
    expect(imagenPara('go test ./...')).toMatch(/^golang:/)
    expect(imagenPara('./gradlew test')).toMatch(/^gradle:/)
    expect(imagenPara(null)).toBe('debian:bookworm-slim')
  })
  it('valida lo que se elige', () => {
    expect(validarContenedor({ imagen: 'node:22' })).toBeNull()
    expect(validarContenedor({ imagen: '--privileged' })).not.toBeNull()
    expect(validarContenedor({ cpus: 0 })).not.toBeNull()
    expect(validarContenedor({ programa: 'lxc' as 'docker' })).not.toBeNull()
  })
})

/** Un docker falso que apunta cada orden y responde lo que toca. */
function falso(o: { run?: number; version?: Partial<Record<string, number>> } = {}) {
  const llamadas: { p: string; a: string[]; env?: Record<string, string | undefined> }[] = []
  const correr: Correr = async (p, args, x = {}) => {
    const a = [...args]
    llamadas.push({ p, a, env: x.env })
    const r = (codigo: number | null, salida = '', motivo?: Proceso['motivo']): Proceso => ({ codigo, salida: Buffer.from(salida), error: codigo ? 'falló' : '', ...(motivo ? { motivo } : {}) })
    if (p === 'git') return (await import('./proceso')).correrReal(p, args, x)
    if (a[0] === 'version') { const c = o.version?.[p] ?? 0; return c === -1 ? r(null, '', 'no-corre') : r(c) }
    if (a[0] === 'run') return r(o.run ?? 0, 'idcontenedor\n')
    if (a[0] === 'exec') return r(0, `dentro: ${a.slice(a.indexOf('-c') + 1).join(' ')}`)
    if (a[0] === 'rm') return r(0)
    return r(1)
  }
  return { correr, llamadas }
}

const dirs: string[] = []
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })
function repo(): string {
  const d = mkdtempSync(join(tmpdir(), 'esme-cont-'))
  dirs.push(d)
  execFileSync('git', ['init', '-q'], { cwd: d })
  writeFileSync(join(d, 'package.json'), JSON.stringify({ scripts: { test: 'vitest' } }))
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'b'], { cwd: d })
  return d
}

describe('el sitio contenedor, con un programa falso', () => {
  it('detecta podman o docker y dice por qué no hay ninguno', async () => {
    expect(await detectarPrograma(falso({ version: { podman: -1 } }).correr)).toEqual({ programa: 'docker' })
    expect(await detectarPrograma(falso().correr)).toEqual({ programa: 'podman' })
    const no = await detectarPrograma(falso({ version: { podman: -1, docker: 1 } }).correr)
    expect('error' in no && no.error).toMatch(/no encuentro podman.*docker no responde/)
  })
  it('arranca con la imagen del proyecto, ejecuta dentro con solo lo declarado y borra al cerrar', async () => {
    const d = repo()
    const f = falso({ version: { podman: -1 } })
    const antes = process.env.OPENAI_API_KEY
    process.env.OPENAI_API_KEY = 'sk-falsa-de-prueba'   // una credencial tuya que no se declaró
    onTestFinished(() => { if (antes === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = antes })
    const s = await lugarContenedor({ clase: 'contenedor', id: 'c1', nombre: 'Caja' }, { correr: f.correr, usuario: { uid: 1001, gid: 1001 }, sufijo: () => 'ab' })
      .preparar({ ruta: d, entorno: { LANG: 'C', NPM_TOKEN: 'npm-falso' } })
    const run = f.llamadas.find((l) => l.a[0] === 'run')!
    expect(run.a).toContain('node:22-bookworm-slim')
    expect(run.a).toContain('esme-c1-ab')
    const r = await s.ejecutar('npm test', { cwd: '.' })
    expect(r).toEqual({ codigo: 0, salida: 'dentro: exec 2>&1\nnpm test' })
    const ex = f.llamadas.find((l) => l.a[0] === 'exec')!
    expect(ex.a).toEqual(expect.arrayContaining(['--env', 'NPM_TOKEN', '--env', 'LANG']))
    expect(ex.a.join(' ')).not.toContain('npm-falso')   // el valor va por el entorno del programa, no por sus argumentos
    expect(ex.env?.NPM_TOKEN).toBe('npm-falso')
    expect(ex.env?.OPENAI_API_KEY).toBeUndefined()
    await s.cerrar()
    expect(f.llamadas.filter((l) => l.a[0] === 'rm').map((l) => l.a)).toEqual([['rm', '-f', 'esme-c1-ab']])
  })
  it('si no arranca, borra lo que llegó a crear', async () => {
    const d = repo()
    const f = falso({ run: 125 })
    await expect(lugarContenedor({ clase: 'contenedor', id: 'c1', nombre: 'Caja', programa: 'docker' }, { correr: f.correr, usuario: null, sufijo: () => 'ab' })
      .preparar({ ruta: d, entorno: {} })).rejects.toThrow(/No arrancó/)
    expect(f.llamadas.some((l) => l.a[0] === 'rm' && l.a.includes('esme-c1-ab'))).toBe(true)
  })
})

// La prueba real: solo si en este ordenador responde docker y ya tiene una imagen pequeña con sh (no baja nada).
const IMAGEN = process.env.ESME_PRUEBA_IMAGEN ?? 'mirror.gcr.io/library/busybox:1.36'
const hayDocker = (() => {
  try { execFileSync('docker', ['image', 'inspect', IMAGEN], { stdio: 'ignore', timeout: 8000 }); return true } catch { return false }
})()
describe.skipIf(!hayDocker)('el sitio contenedor de verdad (docker con ' + IMAGEN + ')', () => {
  it('sin red, sin root, escribe en la copia y el parche vuelve; al cerrar no queda nada', async () => {
    const d = repo()
    chmodSync(d, 0o777)   // dentro corre otro usuario que el tuyo si eres root
    const s = await lugarContenedor({ clase: 'contenedor', id: 'prueba', nombre: 'Caja', programa: 'docker', imagen: IMAGEN }).preparar({ ruta: d, entorno: { LANG: 'C' } })
    try {
      expect((await s.ejecutar('id -u')).salida.trim()).not.toBe('0')
      const red = await s.ejecutar('wget -q -T 3 -O - http://1.1.1.1 || echo SIN_RED')
      expect(red.salida).toContain('SIN_RED')
      expect((await s.ejecutar('echo hola > dentro.txt && cat /proc/self/status | grep -i capeff')).salida).toMatch(/CapEff:\s*0+\b/)
      expect((await s.ejecutar('touch /etc/x 2>&1 || echo NO_ESCRIBE')).salida).toContain('NO_ESCRIBE')
      expect((await s.ejecutar('sleep 10', { plazoMs: 1500 })).motivo).toBe('tiempo')
      const p = await s.traerCambios()
      expect(p).toContain('dentro.txt')
      expect(readFileSync(join(d, 'dentro.txt'), 'utf8')).toBe('hola\n')
    } finally { await s.cerrar() }
    expect(execFileSync('docker', ['ps', '-aq', '--filter', 'label=esme.lugar=prueba']).toString().trim()).toBe('')
    expect(existsSync(d)).toBe(true)
  }, 60_000)
})
