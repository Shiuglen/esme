// Los dos lados de la PR, cada uno en su copia aislada, y la comprobación del proyecto corrida en cada uno.
// - Local: worktrees desprendidos del repo de la persona (como las copias de las tareas: su rama, su índice y sus
//   ficheros no se tocan) en la merge-base y en la cabeza.
// - GitHub: un repo vacío en la carpeta de Esme al que se traen solo los dos commits (refs/pull/N/head vale también
//   para las PR desde un fork). El token, si hace falta, va por el entorno de git, nunca en la orden.
// Las dependencias no viajan con git: si la carpeta de la persona ya las tiene instaladas (node_modules, .venv), las dos
// copias las toman prestadas con un enlace; si no, la comprobación puede no correr, y el recibo lo dice.
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdir, rm, stat, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { gitReal, type Git } from '../taller/copias'
import { enjaular } from '../motores/jaula'

export type Lados = { base: string; cabeza: string; cerrar(): Promise<void> }

const existe = (r: string) => stat(r).then(() => true, () => false)

/** El contexto de una rama local frente a su base: shas, merge-base, diff y los mensajes de sus commits. */
export async function leerLocal(repo: string, base: string, cabeza: string, git: Git = gitReal):
    Promise<{ base: string; cabeza: string; diff: string; textos: string[] }> {
  const sha = async (r: string) => (await git(['rev-parse', '--verify', `${r}^{commit}`], { cwd: repo })).trim()
  const c = await sha(cabeza)
  const mb = (await git(['merge-base', await sha(base), c], { cwd: repo })).trim()
  const diff = await git(['diff', '--no-color', '--no-ext-diff', '-M', mb, c], { cwd: repo })
  const textos = (await git(['log', '--format=%B%x00', `${mb}..${c}`], { cwd: repo })).split('\0').map((x) => x.trim()).filter(Boolean)
  return { base: mb, cabeza: c, diff, textos }
}

/** Las dos copias: worktrees desprendidos en `dir`. `cerrar` las quita del repo y del disco. */
export async function abrirLados(repo: string, shas: { base: string; cabeza: string }, dir: string, git: Git = gitReal): Promise<Lados> {
  await mkdir(dir, { recursive: true })
  const base = join(dir, 'base'), cabeza = join(dir, 'cabeza')
  const hechos: string[] = []
  const cerrar = async () => {
    for (const r of hechos) await git(['worktree', 'remove', '--force', r], { cwd: repo }).catch(() => rm(r, { recursive: true, force: true }))
    await git(['worktree', 'prune'], { cwd: repo }).catch(() => {})
  }
  try {
    for (const [ruta, sha] of [[base, shas.base], [cabeza, shas.cabeza]] as const) {
      await git(['worktree', 'add', '--detach', '--force', ruta, sha], { cwd: repo })
      hechos.push(ruta)
    }
  } catch (e) { await cerrar(); throw e }
  return { base, cabeza, cerrar }
}

/** El entorno de git que lleva el token a github.com sin que se vea en la orden ni quede en ningún fichero. */
export function entornoConToken(token: string | null | undefined): NodeJS.ProcessEnv {
  if (!token) return { GIT_TERMINAL_PROMPT: '0' }
  const basic = Buffer.from(`x-access-token:${token}`).toString('base64')
  return { GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader', GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${basic}` }
}

/** Trae a `dir/repo` solo los dos commits de una PR de GitHub. Devuelve la ruta del repo. */
export async function traerPR(o: { clon: string; numero: number; base: string; cabeza: string; dir: string; token?: string | null; git?: Git }): Promise<string> {
  const git = o.git ?? gitReal
  const repo = join(o.dir, 'repo')
  await mkdir(repo, { recursive: true })
  const env = entornoConToken(o.token)
  await git(['init', '-q'], { cwd: repo })
  await git(['fetch', '-q', '--no-tags', '--depth=1', o.clon, o.base, `+refs/pull/${o.numero}/head:refs/esme/cabeza`], { cwd: repo, env })
  const traida = (await git(['rev-parse', 'refs/esme/cabeza'], { cwd: repo })).trim()
  // si la PR avanzó entre leerla y traerla, se revisa lo que se leyó
  if (traida !== o.cabeza) await git(['fetch', '-q', '--no-tags', '--depth=1', o.clon, o.cabeza], { cwd: repo, env })
  return repo
}

const PRESTABLES = ['node_modules', '.venv', 'venv']
/** Enlaza en las copias las dependencias que la carpeta de la persona ya tiene instaladas (en `sub`, donde corre la
 *  comprobación). Devuelve lo que se prestó. */
export async function prestarDependencias(origen: string, sub: string, destinos: string[]): Promise<string[]> {
  const prestadas: string[] = []
  for (const d of PRESTABLES) {
    const de = join(origen, sub, d)
    if (!(await existe(de))) continue
    for (const a of destinos) {
      const ruta = join(a, sub, d)
      if (await existe(ruta)) continue
      await mkdir(join(a, sub), { recursive: true })
      await symlink(de, ruta, process.platform === 'win32' ? 'junction' : 'dir').catch(() => {})
    }
    prestadas.push(join(sub, d))
  }
  return prestadas
}

export type Corrida = { ok: boolean | null; codigo?: number; motivo?: 'tiempo' | 'no-corre' | 'parada'; ms: number; salida: string }
export const PLAZO_MS = 10 * 60_000
const COLA = 64_000

function matar(h: ChildProcess): void {
  if (!h.pid) return
  try {
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(h.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
    else process.kill(-h.pid, 'SIGKILL')   // el grupo entero: vitest y pytest dejan hijos
  } catch { /* ya no estaba */ }
}

/** Corre la comprobación en una copia, con el entorno sin credenciales y con plazo. Devuelve el final de la salida para
 *  leer qué pruebas fallaron. No lanza nunca: lo que no se pudo correr es `ok: null`. */
export function correrLado(dir: string, orden: string, o: { env?: Record<string, string | undefined>; plazoMs?: number; senal?: AbortSignal } = {}): Promise<Corrida> {
  const t0 = Date.now()
  const env = { ...enjaular(o.env ?? process.env).env, CI: '1', FORCE_COLOR: '0', NO_COLOR: '1', npm_config_offline: 'true', npm_config_yes: 'false' }
  return new Promise((acabar) => {
    let hecho = false, cola = ''
    const fin = (r: Omit<Corrida, 'ms' | 'salida'>) => {
      if (hecho) return
      hecho = true; clearTimeout(reloj); o.senal?.removeEventListener('abort', parar)
      acabar({ ...r, ms: Date.now() - t0, salida: cola })
    }
    let hijo: ChildProcess
    try {
      hijo = spawn(orden, { cwd: dir, env, shell: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    } catch { acabar({ ok: null, motivo: 'no-corre', ms: 0, salida: '' }); return }
    const parar = () => { matar(hijo); fin({ ok: null, motivo: 'parada' }) }
    const reloj = setTimeout(() => { matar(hijo); fin({ ok: null, motivo: 'tiempo' }) }, o.plazoMs ?? PLAZO_MS)
    if (o.senal?.aborted) { parar(); return }
    o.senal?.addEventListener('abort', parar, { once: true })
    const oir = (b: Buffer) => { cola = (cola + b.toString('utf8')).slice(-COLA) }
    hijo.stdout?.on('data', oir); hijo.stderr?.on('data', oir)
    hijo.on('error', () => fin({ ok: null, motivo: 'no-corre' }))
    hijo.on('close', (codigo) => {
      // 127 (sh) y 9009 (cmd): la orden no existe aquí; eso no dice nada del cambio
      if (codigo === null || codigo === 127 || (process.platform === 'win32' && codigo === 9009)) fin({ ok: null, motivo: 'no-corre' })
      else fin({ ok: codigo === 0, ...(codigo ? { codigo } : {}) })
    })
  })
}
