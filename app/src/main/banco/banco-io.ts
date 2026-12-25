// El banco en disco: preparar la copia de una tarea y examinarla. Solo LEE el repo de donde salen las tareas (`git archive`
// y `git show`): nunca toca su árbol de trabajo, así que puede ser el `~/esme` local o un clon aparte.
//
// La copia es la base de la tarea (el padre del commit original) con las pruebas de ese commit ya puestas, hecha repositorio
// propio con un commit «base»: así se ve lo que cambió la IA y el Taller puede trabajar en ella como en cualquier carpeta.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { estadosDeJunit, estadosDeVitest, veredictoDe, type Estado, type TareaBanco, type Veredicto } from './banco'

export type Entorno = {
  /** El repo de donde salen las tareas (con su historia). */
  repo: string
  /** Un `app/node_modules` ya instalado para enlazarlo en la copia (las tareas de TypeScript). Sin él hay que instalar. */
  modulos?: string
  /** Un Python con las dependencias del cerebro y pytest (las tareas de Python). */
  python?: string
  /** El tope de cada corrida de pruebas. */
  plazoMs?: number
}

/** Lo que se copia de cada tarea: lo justo para que corran sus pruebas. */
const RAICES: Record<TareaBanco['lenguaje'], string[]> = { ts: ['app'], py: ['daimon', 'tests', 'pyproject.toml'] }

// Las pruebas no heredan las llaves de quien corre el banco (ni la sesión de Claude Code que lo lance).
const LIMPIO = /^(ANTHROPIC_|OPENAI_|OPENROUTER_|GEMINI_|GOOGLE_API|CLAUDECODE$|CLAUDE_CODE_|VIRTUAL_ENV$|PYTHONPATH$)/
const entorno = (): NodeJS.ProcessEnv => ({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !LIMPIO.test(k))), CI: '1' })

type Salida = { codigo: number | null; out: Buffer; err: string; tarde: boolean }
function correr(orden: string, args: string[], o: { cwd?: string; input?: Buffer; plazoMs?: number } = {}): Promise<Salida> {
  return new Promise((resolve, reject) => {
    const p = spawn(orden, args, { cwd: o.cwd, env: entorno(), stdio: ['pipe', 'pipe', 'pipe'], detached: process.platform !== 'win32' })
    const out: Buffer[] = []; let err = '', tarde = false
    p.stdout.on('data', (d: Buffer) => out.push(d))
    p.stderr.on('data', (d: Buffer) => { if (err.length < 20_000) err += d.toString() })
    p.on('error', reject)
    // al vencer el plazo muere el grupo entero: vitest y pytest dejan hijos
    const t = o.plazoMs ? setTimeout(() => { tarde = true; try { process.kill(-p.pid!, 'SIGKILL') } catch { p.kill('SIGKILL') } }, o.plazoMs) : null
    p.on('close', (codigo) => { if (t) clearTimeout(t); resolve({ codigo, out: Buffer.concat(out), err, tarde }) })
    p.stdin.end(o.input)
  })
}

async function git(repo: string, args: string[]): Promise<Buffer> {
  const s = await correr('git', ['-C', repo, ...args])
  if (s.codigo !== 0) throw new Error(`git ${args[0]}: ${s.err.trim().split('\n')[0]}`)
  return s.out
}

/** Las pruebas tal como las escribió el commit original: el examen de verdad. */
const pruebaReal = (e: Entorno, t: TareaBanco, ruta: string): Promise<Buffer> => git(e.repo, ['show', `${t.commit}:${ruta}`])

/** Deja en `dir` la tarea lista para trabajar: la base, sus pruebas, sus dependencias enlazadas y un commit «base». */
export async function prepararCopia(e: Entorno, t: TareaBanco, dir: string): Promise<void> {
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true })
  const tar = await git(e.repo, ['archive', `${t.commit}^`, ...RAICES[t.lenguaje]])
  const x = await correr('tar', ['-x', '-C', dir], { input: tar })
  if (x.codigo !== 0) throw new Error(`tar: ${x.err.trim()}`)
  for (const p of t.pruebas) { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), await pruebaReal(e, t, p)) }
  if (t.lenguaje === 'ts' && e.modulos) symlinkSync(e.modulos, join(dir, 'app', 'node_modules'), 'junction')
  writeFileSync(join(dir, '.gitignore'), 'node_modules\n__pycache__\n.pytest_cache\n')
  for (const args of [['init', '-q'], ['add', '-A'], ['-c', 'user.name=banco', '-c', 'user.email=banco@localhost', 'commit', '-qm', 'base']]) await git(dir, args)
}

export type Examen = { veredicto: Veredicto; estados: Record<string, Estado>; error?: string; ms: number }

/** El examen. Repone las pruebas desde git antes de correrlas (y dice si estaban tocadas), corre solo las de la tarea y
 *  lee el estado de cada una. Una corrida que vence el plazo o no deja informe es un suspenso con su motivo. */
export async function examinar(e: Entorno, t: TareaBanco, dir: string): Promise<Examen> {
  const inicio = Date.now()
  let tocoPruebas = false
  for (const p of t.pruebas) {
    const real = await pruebaReal(e, t, p), ruta = join(dir, p)
    if (!existsSync(ruta) || !readFileSync(ruta).equals(real)) { tocoPruebas = true; mkdirSync(dirname(ruta), { recursive: true }); writeFileSync(ruta, real) }
  }
  const tmp = mkdtempSync(join(tmpdir(), 'banco-'))
  const informe = join(tmp, t.lenguaje === 'ts' ? 'r.json' : 'r.xml')
  const plazoMs = e.plazoMs ?? 5 * 60_000
  let error: string | undefined
  let estados: Record<string, Estado> = {}
  try {
    const s = t.lenguaje === 'ts'
      ? await correr(join(dir, 'app', 'node_modules', '.bin', process.platform === 'win32' ? 'vitest.cmd' : 'vitest'),
        ['run', '--reporter=json', `--outputFile=${informe}`, ...t.pruebas.map((p) => p.replace(/^app\//, ''))], { cwd: join(dir, 'app'), plazoMs })
      : await correr(e.python ?? 'python3', ['-m', 'pytest', '-q', '-p', 'no:cacheprovider', `--junitxml=${informe}`, ...t.pruebas], { cwd: dir, plazoMs })
    if (s.tarde) error = `las pruebas no acabaron en ${Math.round(plazoMs / 1000)} s`
    else if (!existsSync(informe)) error = `las pruebas no dejaron informe: ${s.err.trim().split('\n').slice(-3).join(' ')}`
    else estados = t.lenguaje === 'ts' ? estadosDeVitest(JSON.parse(readFileSync(informe, 'utf8'))) : estadosDeJunit(readFileSync(informe, 'utf8'))
  } catch (x) { error = x instanceof Error ? x.message : String(x) }
  finally { rmSync(tmp, { recursive: true, force: true }) }
  return { veredicto: veredictoDe(t, estados, tocoPruebas), estados, ms: Date.now() - inicio, ...(error ? { error } : {}) }
}

/** Pone en la copia la solución original (sin sus pruebas, que ya están): para comprobar que el examen se puede aprobar. */
export async function aplicarOro(e: Entorno, t: TareaBanco, dir: string): Promise<void> {
  const fuera = t.pruebas.map((p) => `:(exclude)${p}`)
  const parche = await git(e.repo, ['diff', '--binary', `${t.commit}^`, t.commit, '--', ...RAICES[t.lenguaje], ...fuera])
  const s = await correr('git', ['-C', dir, 'apply', '--whitespace=nowarn', '-'], { input: parche })
  if (s.codigo !== 0) throw new Error(`no se pudo aplicar la solución de referencia: ${s.err.trim()}`)
}

export type Oro = { id: string; ok: boolean; motivo?: string; base: Veredicto; oro: Veredicto[]; ms: number }

/** La prueba de que una tarea es un examen justo: en la base sus pruebas nuevas fallan, y con la solución de referencia pasan todas,
 *  dos veces seguidas y con el mismo resultado (una prueba que unas veces pasa y otras no, no sirve de vara). */
export async function validarOro(e: Entorno, t: TareaBanco, dir: string): Promise<Oro> {
  const inicio = Date.now()
  await prepararCopia(e, t, dir)
  const base = await examinar(e, t, dir)
  await aplicarOro(e, t, dir)
  const a = await examinar(e, t, dir), b = await examinar(e, t, dir)
  const igual = JSON.stringify(a.estados) === JSON.stringify(b.estados)
  const motivo = base.veredicto.f2p.pasan > 0 ? `en la base ya pasan ${base.veredicto.f2p.pasan} de las que deberían fallar`
    : !a.veredicto.pasa ? `con la solución de referencia no pasa${a.error ? `: ${a.error}` : ` (${a.veredicto.todas.pasan} de ${a.veredicto.todas.de})`}`
    : !igual || !b.veredicto.pasa ? 'dos corridas con la solución de referencia no dan lo mismo' : undefined
  return { id: t.id, ok: !motivo, ...(motivo ? { motivo } : {}), base: base.veredicto, oro: [a.veredicto, b.veredicto], ms: Date.now() - inicio }
}
