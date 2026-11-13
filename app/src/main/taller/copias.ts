// Copias aisladas del Taller: worktrees de git, y cambios medidos con un índice temporal (nunca el real).
import { execFile } from 'node:child_process'
import { cp, mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { numeroTurno } from './turnos'

/** La copia aislada de una tarea.
 *  - `repo`: la raíz del repositorio de la persona, si su carpeta es un repo con commits (la copia es un worktree).
 *  - `destino`: la carpeta de la persona cuando no es un repo con commits (la copia es una copia de verdad, con su
 *    propio git dentro). Con `repo` y `destino` a null, la tarea empezó en una carpeta nueva de Esme.
 *  - `sub`: la subcarpeta del repo que eligió la persona; el motor trabaja ahí, no en la raíz.
 *  - `aviso`: lo que no entró en la copia y la persona debe saber. */
export type Copia = { id: string; ruta: string; rama: string | null; base: string; repo: string | null; destino?: string | null; sub?: string; aviso?: string | null }
/** Topes de lo que se copia: de una carpeta sin git, todo; de un repo, solo lo nuevo sin seguir. */
export type Topes = { ficheros: number; bytes: number }
/** Un punto de la copia: el commit que dejó un turno. `turno` es su número, o null si el commit no es un turno. */
export type Punto = { sha: string; mensaje: string; turno: number | null }
export type FicheroCambiado = { ruta: string; mas: number; menos: number; binario: boolean }
export type Cambios = { ficheros: number; mas: number; menos: number; lista: FicheroCambiado[] }
export type Git = (args: string[], o: { cwd: string; env?: NodeJS.ProcessEnv }) => Promise<string>

const MAX_DIFF = 1_500_000

export const gitReal: Git = (args, o) => new Promise((ok, no) => {
  execFile('git', args, { cwd: o.cwd, env: { ...process.env, ...o.env }, maxBuffer: 64 * 1024 * 1024 }, (err, salida, stderr) => {
    if (err) no(new Error((String(stderr).trim() || err.message).slice(0, 4000)))
    else ok(salida)
  })
})

export async function raizRepo(carpeta: string, git: Git = gitReal): Promise<string | null> {
  try { return (await git(['rev-parse', '--show-toplevel'], { cwd: carpeta })).trim() || null } catch { return null }
}

/** Los worktrees de un repo, con la rama que lleva cada uno: así se sabe quién tiene qué terreno. (La práctica
 *  de Deska 1.32: `worktreeInUse` / `worktreeUsedByAnotherTask`; aquí la rama `esme/<id>` ya dice el dueño.) */
export async function worktreesDe(repo: string, git: Git = gitReal): Promise<{ ruta: string; rama: string | null }[]> {
  let salida = ''
  try { salida = await git(['worktree', 'list', '--porcelain'], { cwd: repo }) } catch { return [] }
  const out: { ruta: string; rama: string | null }[] = []
  let actual: { ruta: string; rama: string | null } | null = null
  for (const l of salida.split('\n')) {
    if (l.startsWith('worktree ')) { actual = { ruta: l.slice('worktree '.length).trim(), rama: null }; out.push(actual) }
    else if (l.startsWith('branch ') && actual) actual.rama = l.slice('branch '.length).trim().replace(/^refs\/heads\//, '')
  }
  return out
}

const existe = (ruta: string) => stat(ruta).then(() => true, () => false)

/** Donde trabaja el motor: la subcarpeta que eligió la persona dentro de la copia, o la copia entera. */
export const dondeTrabaja = (c: Copia): string => (c.sub ? join(c.ruta, c.sub) : c.ruta)
/** Adónde se llevan los cambios: el repo de la persona, su carpeta sin git, o ninguna (carpeta nueva de Esme). */
export const adondeSeLleva = (c: Copia): string | null => c.repo ?? c.destino ?? null

// Lo que nunca viaja a una copia aunque no esté ignorado: dependencias que se reinstalan (pesan cientos de MB y
// no son de la persona) y ficheros de secretos (el agente no debe verlos; la jaula ya le esconde las variables).
const PESADAS = ['node_modules', '.venv', 'venv', '__pycache__', '.next', '.nuxt', '.turbo', '.parcel-cache']
const FUERA_PATHSPEC = [...PESADAS.map((d) => `:(exclude,glob)**/${d}/**`), ':(exclude,glob)**/.env', ':(exclude,glob)**/.env.*']
const FUERA_EXCLUDE = [...PESADAS.map((d) => `${d}/`), '.env', '.env.*', '!.env.example', '!.env.sample', '!.env.template', ''].join('\n')
// Lo que las herramientas del agente dejan en la carpeta donde trabaja y que no es trabajo: no cuenta en la revisión ni
// viaja a la carpeta de la persona al aplicar (8-nov: los hooks externos escribían .hooks-local/ en cada tarea, y aplicar
// lo metía en su proyecto). Aider deja su historial junto al repo. Se compara con la base: si ya era de la persona, no
// se toca; solo deja de contar lo que la tarea añadió o cambió ahí.
export const RESTOS_DEL_AGENTE = [':(glob)**/.hooks-local/**', ':(glob)**/.aider.chat.history.md', ':(glob)**/.aider.input.history', ':(glob)**/.aider.tags.cache.v*/**']
const TOPES_CARPETA: Topes = { ficheros: 20_000, bytes: 500 * 1024 * 1024 }
const TOPES_SUELTOS: Topes = { ficheros: 20_000, bytes: 200 * 1024 * 1024 }
const IDENTIDAD_ENV = { GIT_AUTHOR_NAME: 'Esme', GIT_AUTHOR_EMAIL: 'esme@localhost', GIT_COMMITTER_NAME: 'Esme', GIT_COMMITTER_EMAIL: 'esme@localhost' }
const refBase = (id: string) => `refs/esme/base/${id}`
const mb = (b: number) => Math.max(1, Math.round(b / (1024 * 1024)))

/** Suma lo que ocupan unos ficheros (relativos a `dir`), parando en cuanto pasa del tope. */
async function cuantoPesan(dir: string, ficheros: string[], tope: number): Promise<number> {
  let bytes = 0
  for (const f of ficheros) {
    bytes += (await stat(join(dir, f)).catch(() => null))?.size ?? 0
    if (bytes > tope) break
  }
  return bytes
}

/** La foto de la carpeta de la persona tal como está: HEAD más lo que tenga a medias (cambios sin commit y lo
 *  nuevo sin seguir que no ignore git), en un commit propio que NO toca su rama, su índice ni sus ficheros.
 *  Así el motor ve lo mismo que ella, y al llevar los cambios a casa el parche casa con su carpeta. Si no hay
 *  nada a medias, la base es su HEAD y no se crea nada. */
async function fotoDeLaCarpeta(repo: string, head: string, git: Git, topes: Topes): Promise<{ base: string; aviso: string | null }> {
  const dir = await mkdtemp(join(tmpdir(), 'esme-foto-'))
  const env = { GIT_INDEX_FILE: join(dir, 'indice') }
  try {
    await git(['read-tree', head], { cwd: repo, env })
    const sueltos = (await git(['ls-files', '-o', '--exclude-standard', '-z', '--', '.', ...FUERA_PATHSPEC], { cwd: repo })).split('\0').filter(Boolean)
    const bytes = sueltos.length > topes.ficheros ? Infinity : await cuantoPesan(repo, sueltos, topes.bytes)
    const caben = sueltos.length <= topes.ficheros && bytes <= topes.bytes
    await git(['add', caben ? '-A' : '-u', '--', '.', ...FUERA_PATHSPEC], { cwd: repo, env })
    const cuanto = sueltos.length > topes.ficheros ? `${sueltos.length} ficheros` : `${sueltos.length} ficheros, más de ${mb(topes.bytes)} MB`
    const aviso = caben ? null
      : `Los ficheros nuevos que tienes sin seguir en git (${cuanto}) no entraron en la copia de la tarea: solo tus cambios en ficheros que git ya sigue.`
    const arbol = (await git(['write-tree'], { cwd: repo, env })).trim()
    if (arbol === (await git(['rev-parse', `${head}^{tree}`], { cwd: repo })).trim()) return { base: head, aviso }
    const base = (await git(['commit-tree', arbol, '-p', head, '-m', 'Esme: tu carpeta al empezar la tarea (lo que tenías sin commit)'], { cwd: repo, env: IDENTIDAD_ENV })).trim()
    return { base, aviso }
  } finally { await rm(dir, { recursive: true, force: true }) }
}

/** La copia de una carpeta que no es un repo con commits: sus ficheros (sin dependencias ni secretos, y respetando
 *  su .gitignore si lo tiene) en una carpeta del Taller con su propio git. La carpeta de la persona no se toca:
 *  git trabaja sobre ella desde fuera (--work-tree), y nunca se escribe nada dentro. */
async function copiarCarpeta(carpeta: string, ruta: string, git: Git, topes: Topes): Promise<string> {
  await mkdir(ruta, { recursive: true })
  await git(['init', '-q'], { cwd: ruta })
  // byte a byte: sin conversiones de fin de línea, el parche casa luego con los ficheros de la persona
  await git(['config', 'core.autocrlf', 'false'], { cwd: ruta })
  await mkdir(join(ruta, '.git', 'info'), { recursive: true })
  await writeFile(join(ruta, '.git', 'info', 'exclude'), FUERA_EXCLUDE)
  const desdeFuera = (args: string[]) => git(['--git-dir', join(ruta, '.git'), '--work-tree', carpeta, '-c', 'core.autocrlf=false', ...args], { cwd: carpeta })
  const lista = (await desdeFuera(['ls-files', '-o', '--exclude-standard', '-z'])).split('\0').filter(Boolean)
  const bytes = lista.length > topes.ficheros ? 0 : await cuantoPesan(carpeta, lista, topes.bytes)
  if (lista.length > topes.ficheros || bytes > topes.bytes) {
    const cuanto = lista.length > topes.ficheros ? `${lista.length} ficheros` : `${lista.length} ficheros (más de ${mb(topes.bytes)} MB)`
    throw new Error(`«${carpeta}» tiene ${cuanto} sin contar dependencias: es demasiado para copiarla entera a la tarea. Elige una subcarpeta más pequeña, o haz de ella un repositorio git y Esme trabajará sin copiarla entera.`)
  }
  await desdeFuera(['add', '-A'])
  await git([...IDENTIDAD, 'commit', '-q', '--allow-empty', '--no-verify', '-m', 'Esme: tu carpeta al empezar la tarea'], { cwd: ruta })
  await git(['reset', '-q', '--hard'], { cwd: ruta })
  return (await git(['rev-parse', 'HEAD'], { cwd: ruta })).trim()
}

export async function crearCopia(o: { carpeta: string | null; id: string; dirCopias: string; git?: Git; topes?: Partial<Topes> }): Promise<Copia> {
  const git = o.git ?? gitReal
  const ruta = join(o.dirCopias, o.id)
  await mkdir(o.dirCopias, { recursive: true })
  if (o.carpeta === null) {
    // La copia de esta tarea ya está: se sigue con ella, no se rehace (la app se reinició y no se perdió el trabajo).
    // Si lo que quedó ahí no es un repo, era residuo de un intento a medias: se limpia y se empieza en su sitio.
    if (await existe(ruta)) {
      let base: string | null = null
      try { base = (await git(['rev-parse', 'HEAD'], { cwd: ruta })).trim() || null } catch { /* no es un repo: residuo */ }
      if (base) return { id: o.id, ruta, rama: null, base, repo: null }
      await rm(ruta, { recursive: true, force: true })
    }
    await mkdir(ruta, { recursive: true })
    await git(['init', '-q'], { cwd: ruta })
    await git(['-c', 'user.name=Esme', '-c', 'user.email=esme@localhost', 'commit', '--allow-empty', '-q', '-m', 'Esme: punto de partida'], { cwd: ruta })
    const base = (await git(['rev-parse', 'HEAD'], { cwd: ruta })).trim()
    return { id: o.id, ruta, rama: null, base, repo: null }
  }
  const carpeta = o.carpeta
  if (!(await stat(carpeta).then((x) => x.isDirectory(), () => false))) throw new Error(`No encuentro la carpeta «${carpeta}».`)
  const repo = await raizRepo(carpeta, git)
  let head: string | null = null
  if (repo) { try { head = (await git(['rev-parse', '--verify', '-q', 'HEAD'], { cwd: repo })).trim() || null } catch { /* repo sin commits */ } }
  if (!repo || !head) {
    // Una carpeta sin git, o un repo sin ningún commit: se copia. Si la copia de esta tarea ya está, se sigue.
    const topes = { ...TOPES_CARPETA, ...o.topes }
    if (await existe(ruta)) {
      let base: string | null = null
      try { base = (await git(['rev-list', '--max-parents=0', 'HEAD'], { cwd: ruta })).trim().split('\n').pop() || null } catch { /* residuo */ }
      if (base) return { id: o.id, ruta, rama: null, base, repo: null, destino: carpeta }
      await rm(ruta, { recursive: true, force: true })
    }
    try { return { id: o.id, ruta, rama: null, base: await copiarCarpeta(carpeta, ruta, git, topes), repo: null, destino: carpeta } }
    catch (e) { await rm(ruta, { recursive: true, force: true }); throw e }
  }
  let sub = ''
  try { sub = (await git(['rev-parse', '--show-prefix'], { cwd: carpeta })).trim().replace(/\/+$/, '') } catch { /* la raíz */ }
  const rama = `esme/${o.id}`
  const conSub = async (c: Copia): Promise<Copia> => {
    if (sub) { c.sub = sub; await mkdir(join(c.ruta, sub), { recursive: true }) }   // una subcarpeta sin nada seguido no viene en la copia
    return c
  }
  // La copia de esta tarea ya vive en este repo (la app se reinició y su registro la perdió): se adopta, con
  // su historia incluida. Su base es la que se apuntó al crearla (la foto de la carpeta de entonces).
  const wts = await worktreesDe(repo, git)
  let propia = wts.find((w) => w.rama === rama)
  if (propia && !(await existe(propia.ruta))) { await git(['worktree', 'prune'], { cwd: repo }); propia = undefined }
  if (propia) return conSub({ id: o.id, ruta: propia.ruta, rama, base: await baseApuntada(repo, o.id, rama, git, head), repo })
  // Residuo sin git en el camino del Taller (un intento que se quedó a medias): era suyo, se limpia.
  if (await existe(ruta) && !(await stat(join(ruta, '.git')).then(() => true, () => false))) await rm(ruta, { recursive: true, force: true })
  // Rama huérfana: el worktree se fue (y la carpeta se limpió) sin quitar la rama. Se vuelve a criar sobre ella —
  // el trabajo que el motor ya commiteó entra con la copia, no se pierde.
  if ((await git(['branch', '--list', rama], { cwd: repo })).trim()) {
    const baseAntes = await baseApuntada(repo, o.id, rama, git, head)
    await git(['worktree', 'prune'], { cwd: repo }).catch(() => undefined)   // el registro del worktree que se fue caducó con él
    await git(['-C', repo, 'worktree', 'add', ruta, rama], { cwd: repo })
    return conSub({ id: o.id, ruta, rama, base: baseAntes, repo })
  }
  const { base, aviso } = await fotoDeLaCarpeta(repo, head, git, { ...TOPES_SUELTOS, ...o.topes })
  await git(['update-ref', refBase(o.id), base], { cwd: repo })
  await git(['-C', repo, 'worktree', 'add', '-b', rama, ruta, base], { cwd: repo })
  return conSub({ id: o.id, ruta, rama, base, repo, ...(aviso ? { aviso } : {}) })
}

/** La base de una copia que se adopta: la que se apuntó al crearla (`refs/esme/base/<id>`). Si su rama ya está
 *  entera en la casa (se llevó con un merge), el punto común: así la copia arranca limpia y no se aplica dos
 *  veces. Las copias de antes de apuntar la base usan también el punto común. */
async function baseApuntada(repo: string, id: string, rama: string, git: Git, head: string): Promise<string> {
  const dentro = await git(['merge-base', '--is-ancestor', rama, 'HEAD'], { cwd: repo }).then(() => true, () => false)
  if (!dentro) {
    try { const b = (await git(['rev-parse', '--verify', '-q', `${refBase(id)}^{commit}`], { cwd: repo })).trim(); if (b) return b } catch { /* sin apuntar */ }
  }
  return baseDeArranque(repo, rama, git, head)
}

/** Donde la rama de la tarea se apartó de la casa: en una copia nueva es el HEAD del repo; en una que se
 *  adopta, el punto común entre su rama y la casa — así los puntos de la tarea siguen siendo suyos, y si
 *  su trabajo ya se llevó a casa (la rama quedó dentro de HEAD), la copia arranca de nuevo limpia. */
async function baseDeArranque(repo: string, rama: string, git: Git, base: string): Promise<string> {
  try { return (await git(['merge-base', rama, 'HEAD'], { cwd: repo })).trim() || base } catch { return base }
}

// Ejecuta `pedir` con un índice temporal que parte de HEAD y ya incluye todo (también lo no seguido); siempre lo borra.
async function conIndiceTemporal(c: Copia, git: Git, pedir: string[]): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'esme-idx-'))
  const env = { GIT_INDEX_FILE: join(dir, 'indice') }
  try {
    await git(['read-tree', 'HEAD'], { cwd: c.ruta, env })
    await git(['add', '-A'], { cwd: c.ruta, env })
    // los restos del agente vuelven a como estaban en la base (aunque un punto de turno se los llevara a la rama)
    await git(['reset', '-q', c.base, '--', ...RESTOS_DEL_AGENTE], { cwd: c.ruta, env })
    return await git(pedir, { cwd: c.ruta, env })
  } finally { await rm(dir, { recursive: true, force: true }) }
}

export async function cambiosCopia(c: Copia, git: Git = gitReal): Promise<Cambios> {
  const salida = await conIndiceTemporal(c, git, ['diff', '--cached', '--no-renames', '--numstat', '-z', c.base])
  const lista: FicheroCambiado[] = salida.split('\0').filter(Boolean).map((l) => {
    const [mas, menos, ...ruta] = l.split('\t')
    const binario = mas === '-' && menos === '-'
    return { ruta: ruta.join('\t'), mas: binario ? 0 : Number(mas), menos: binario ? 0 : Number(menos), binario }
  })
  return { ficheros: lista.length, mas: lista.reduce((s, f) => s + f.mas, 0), menos: lista.reduce((s, f) => s + f.menos, 0), lista }
}

export async function diffCopia(c: Copia, git: Git = gitReal): Promise<{ texto: string; truncado: boolean }> {
  const texto = await conIndiceTemporal(c, git, ['diff', '--cached', '--no-renames', '--no-color', c.base])
  return texto.length > MAX_DIFF ? { texto: texto.slice(0, MAX_DIFF), truncado: true } : { texto, truncado: false }
}

function dentroDe(dir: string, ruta: string): boolean {
  const r = relative(resolve(dir), resolve(ruta))
  return r !== '' && !r.startsWith('..') && !isAbsolute(r)
}

/** Quita la copia de una tarea: su carpeta y, si vive en un repositorio, su rama. `conservarRama`: la tarea se guardó en su
 *  rama («Guardar en su rama» promete que la fusionas tú cuando quieras), así que se borra la copia pero la rama se queda. */
export async function quitarCopia(c: Copia, o: { dirCopias: string; git?: Git; conservarRama?: boolean }): Promise<void> {
  const git = o.git ?? gitReal
  if (!dentroDe(o.dirCopias, c.ruta)) throw new Error('Ruta fuera de las copias de Esme: no se borra.')
  if (!c.repo) { await rm(c.ruta, { recursive: true, force: true }); return }
  try { await git(['worktree', 'remove', '--force', c.ruta], { cwd: c.repo }) }
  catch {
    await rm(c.ruta, { recursive: true, force: true })
    await git(['worktree', 'prune'], { cwd: c.repo })
  }
  if (c.rama && !o.conservarRama) await git(['branch', '-D', c.rama], { cwd: c.repo }).catch(() => undefined)
  await git(['update-ref', '-d', refBase(c.id)], { cwd: c.repo }).catch(() => undefined)
}

// Diff binario completo frente a base (con índice temporal), sin truncar: es lo que se aplica de verdad.
export function parcheCopia(c: Copia, git: Git = gitReal): Promise<string> {
  return conIndiceTemporal(c, git, ['diff', '--cached', '--binary', '--no-renames', c.base])
}

const PATRONES_CHOQUE = [/^error: patch failed: (.+):\d+$/, /^error: (.+): does not match index$/, /^error: (.+): already exists in working directory$/,
  /^error: (.+): No such file or directory$/, /^error: (.+): patch does not apply$/]

// Aplica (o revierte) un parche en el árbol de trabajo de la carpeta real. Nunca --3way ni --index: primero --check y, si falla, no toca nada.
export async function aplicarParche(repo: string, parche: string, o: { inverso?: boolean; git?: Git } = {}): Promise<{ ok: true } | { ok: false; ficheros: string[]; mensaje: string }> {
  const git = o.git ?? gitReal
  const dir = await mkdtemp(join(tmpdir(), 'esme-parche-'))
  const fichero = join(dir, 'cambios.patch')
  const inv = o.inverso ? ['-R'] : []
  const env = { LC_ALL: 'C', LANGUAGE: 'C' }   // los mensajes de git se leen para saber qué ficheros chocan: sin traducir
  try {
    await writeFile(fichero, parche)
    try { await git(['apply', '--check', ...inv, fichero], { cwd: repo, env }) } catch (e) {
      const mensaje = e instanceof Error ? e.message : String(e)
      const ficheros = new Set<string>()
      for (const l of mensaje.split('\n')) for (const p of PATRONES_CHOQUE) { const m = p.exec(l.trim()); if (m) { ficheros.add(m[1]); break } }
      return { ok: false, ficheros: [...ficheros], mensaje: mensaje.slice(0, 500) }
    }
    await git(['apply', ...inv, fichero], { cwd: repo, env })
    return { ok: true }
  } finally { await rm(dir, { recursive: true, force: true }) }
}

const IDENTIDAD = ['-c', 'user.name=Esme', '-c', 'user.email=esme@localhost']

// Commit de todo lo que haya en la copia; null si no había nada. Si git no tiene identidad, usa la de Esme.
export async function commitCopia(c: Copia, mensaje: string, git: Git = gitReal): Promise<string | null> {
  await git(['add', '-A'], { cwd: c.ruta })
  if (!(await git(['status', '--porcelain'], { cwd: c.ruta })).trim()) return null
  try { await git(['commit', '-q', '-m', mensaje], { cwd: c.ruta }) }
  catch { await git([...IDENTIDAD, 'commit', '-q', '-m', mensaje], { cwd: c.ruta }) }
  return (await git(['rev-parse', 'HEAD'], { cwd: c.ruta })).trim()
}

/** Los puntos de una copia: el commit que dejó cada turno, del primero al último.
 *
 * No hay estado nuevo que guardar: **los puntos son los commits de la rama de la tarea**. Eso es
 * lo que permite deshacer *un turno* y no la tarea entera (la práctica que tiene MonoCode, MIT).
 * Cada punto lleva su número de turno; los commits que no son turnos (guardar en la rama) no lo llevan.
 */
export async function puntosCopia(c: Copia, git: Git = gitReal): Promise<Punto[]> {
  let salida = ''
  try { salida = await git(['log', '--format=%H%x09%s', '--reverse', `${c.base}..HEAD`], { cwd: c.ruta }) }
  catch { return [] }
  return salida.split('\n').filter(Boolean).map((linea) => {
    const [sha, ...resto] = linea.split('\t')
    const mensaje = resto.join('\t')
    return { sha, mensaje, turno: numeroTurno(mensaje) }
  })
}

/** Vuelve la copia a un punto: deshace un turno (o los que haya detrás).
 *
 * Sólo toca la **copia** (el worktree de la tarea): la carpeta del usuario no se toca nunca.
 *
 * Lo que hay que saber: `reset --hard` rebobina la rama de la tarea, así que los commits posteriores
 * dejan de estar en ella (quedan en su reflog, recuperables con `git reflog`). Y los ficheros que el
 * motor creó y nunca se commitearon no se borran: `reset --hard` no toca lo que no está en git.
 */
export async function volverAlPunto(c: Copia, sha: string, git: Git = gitReal): Promise<void> {
  await git(['reset', '--hard', sha], { cwd: c.ruta })
}

export async function exportarCopia(c: Copia, destino: string): Promise<void> {
  if (c.repo !== null) throw new Error('Solo se exporta una tarea hecha en una carpeta nueva.')
  if (await stat(destino).then(() => true, () => false)) throw new Error(`«${destino}» ya existe: elige otro nombre.`)
  await cp(c.ruta, destino, { recursive: true, errorOnExist: true, force: false })
}
