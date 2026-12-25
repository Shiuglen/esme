// Las manos de Esme en la copia de una tarea (spec 2026-10-25-esme-motor-propio): leer, listar, buscar, escribir, editar y
// ejecutar. Todo enjaulado en la copia —una ruta que sale de ella, también por un enlace simbólico, se rechaza— y lo que
// actúa pide permiso con su clase: el modo de acceso de la tarea decide qué se aprueba solo, como con cualquier motor.
import { spawn } from 'node:child_process'
import type { Stats } from 'node:fs'
import { mkdir, readFile, readdir, realpath, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import { editarTexto, notaDe } from './edicion'
import { GENOMA_BASE } from '../genoma/genoma'

export type Clase = 'read' | 'search' | 'edit' | 'execute' | 'think'
export type Manos = {
  cwd: string
  pedirPermiso(p: { titulo: string; clase: Clase }): Promise<boolean>
  entorno?: Record<string, string>   // el de las órdenes, sin tus secretos (entornoDelAgente); sin él, solo PATH y HOME
  ordenMs?: number
  /** Cuánto se ve de cada cosa: del genoma activo (genoma/genoma.ts → propio); sin él, lo de la base. */
  limites?: Limites
  /** Dónde corren las órdenes (donde/): un contenedor, tu servidor o una nube. Sin esto, aquí con bash. Leer y escribir
   *  siguen en la copia: lo que la orden cambie allí vuelve a ella antes de responder. */
  ejecutar?: (orden: string, o: { cwd: string; plazoMs: number }) => Promise<{ codigo: number | null; salida: string; motivo?: string }>
}
/** Lo que entra en la conversación de una orden (letras, desde el final), de un fichero (líneas por página) y de una búsqueda. */
export type Limites = { salida: number; lineas: number; coincidencias: number }

export const CLASE: Record<string, Clase> = { leer: 'read', listar: 'search', buscar: 'search', escribir: 'edit', editar: 'edit', ejecutar: 'execute', recordar: 'search', consultar: 'think' }
const ORDEN_MS = 120_000
// Lo que se ve de una orden, de un fichero y de una búsqueda sale del genoma (genoma/genoma.ts → propio): una variante lo
// mueve dentro de sus límites. La base: 30.000 letras, páginas de 2.000 líneas y 200 coincidencias.
const LIMITES: Limites = { salida: GENOMA_BASE.propio.salida, lineas: GENOMA_BASE.propio.lineas, coincidencias: GENOMA_BASE.propio.coincidencias }
const MAX_ANCHO = 2000      // una línea más larga (un .min.js) se recorta
const MAX_FICHERO = 1_000_000
const SALTAR = new Set(['.git', 'node_modules', 'dist', 'build', 'out', '.next', '.venv', '__pycache__'])

/** Lo que se ve en la línea de tiempo y en la cascada: «Leer src/reloj.ts», «Buscar «hora»», la orden tal cual. */
export function tituloDe(nombre: string, input: unknown): string {
  const x = (input ?? {}) as Record<string, unknown>
  const s = (k: string) => (typeof x[k] === 'string' ? (x[k] as string) : '')
  switch (nombre) {
    case 'leer': return `Leer ${s('ruta')}`
    case 'listar': return `Listar ${s('ruta') || '.'}`
    case 'buscar': return `Buscar «${s('patron')}»`
    case 'escribir': return `Escribir ${s('ruta')}`
    case 'editar': return `Editar ${s('ruta')}`
    case 'ejecutar': return s('orden')
    case 'recordar': return `Recordar «${s('query')}»`
    case 'consultar': { const q = s('pregunta'); return `Consultar a otros modelos: «${q.length > 80 ? `${q.slice(0, 79)}…` : q}»` }
    default: return nombre
  }
}

const fueraDe = (ruta: string) => new Error(`«${ruta}» está fuera de la copia de la tarea: solo trabajo dentro de ella.`)
const contiene = (raiz: string, p: string) => p === raiz || p.startsWith(raiz + sep)

/** La ruta dentro de la copia, o un error si sale de ella: por «..», por ser absoluta de fuera o por un enlace simbólico
 *  (se resuelve el antepasado más cercano que existe, así también vale para lo que aún hay que crear). */
export async function dentro(cwd: string, ruta: string): Promise<string> {
  const raiz = await realpath(cwd)
  const abs = resolve(raiz, ruta)
  if (!contiene(raiz, abs)) throw fueraDe(ruta)
  for (let p = abs; ;) {
    let real: string
    try { real = await realpath(p) } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
      const padre = dirname(p)
      if (padre === p) throw fueraDe(ruta)
      p = padre
      continue
    }
    if (!contiene(raiz, real)) throw fueraDe(ruta)
    return join(real, relative(p, abs))
  }
}

/** Lo que cuesta pasar de un nombre a otro (letras cambiadas, puestas o quitadas): solo para sugerir, nunca para aplicar. */
function distancia(a: string, b: string): number {
  let fila = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const sig = [i]
    for (let j = 1; j <= b.length; j++) sig[j] = Math.min(fila[j] + 1, sig[j - 1] + 1, fila[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    fila = sig
  }
  return fila[b.length]
}

/** «No existe…», con los tres nombres más parecidos de la carpeta existente más cercana (dentro de la copia). */
async function noExiste(cwd: string, ruta: string): Promise<string> {
  const raiz = await realpath(cwd)
  const abs = resolve(raiz, ruta)
  let dir = dirname(abs)
  while (dir !== raiz && !(await stat(dir).then((x) => x.isDirectory(), () => false))) dir = dirname(dir)
  const nombre = basename(abs)
  const parecidos = (await readdir(dir).catch(() => [] as string[])).filter((e) => !e.startsWith('.'))
    .map((e) => ({ e, d: distancia(e, nombre) })).sort((x, y) => x.d - y.d || x.e.localeCompare(y.e)).slice(0, 3)
    .map((x) => relative(raiz, join(dir, x.e)))
  return `No existe «${ruta}».${parecidos.length ? ` ¿Quisiste decir: ${parecidos.join(', ')}?` : ''}`
}

export function manosDe(m: Manos) {
  const lim = m.limites ?? LIMITES
  const permiso = async (titulo: string, clase: Clase) => {
    if (!(await m.pedirPermiso({ titulo, clase }))) throw new Error(`No te dio permiso: ${titulo}.`)
  }
  // Leer antes de escribir, y si cambió, otra vez (Qwen Code, Cline): lo visto de cada fichero, con su versión.
  const vistos = new Map<string, { mtimeMs: number; tamaño: number; entero: boolean }>()
  /** Anota lo que vio. Si es la misma versión, lo visto se suma: un tramo más no borra haberlo leído entero. */
  const visto = async (p: string, entero: boolean, sumar = true) => {
    const st = await stat(p)
    const prev = vistos.get(p)
    const misma = !!prev && prev.mtimeMs === st.mtimeMs && prev.tamaño === st.size
    vistos.set(p, { mtimeMs: st.mtimeMs, tamaño: st.size, entero: entero || (sumar && misma && prev!.entero) })
  }
  /** Antes de cambiar un fichero que existe: que lo haya visto, que no haya cambiado desde entonces y, para reescribirlo
   *  entero, que lo haya leído entero. Un stat que falla por algo raro no deja pasar (cerrado). */
  const comprobar = async (p: string, ruta: string, entero: boolean) => {
    let st: Stats
    try { st = await stat(p) } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return; throw e }
    const v = vistos.get(p)
    if (!v) throw new Error(`Antes de cambiar «${ruta}», léelo: así no escribes sobre lo que no has visto.`)
    if (v.mtimeMs !== st.mtimeMs || v.tamaño !== st.size) throw new Error(`«${ruta}» cambió desde que lo leíste: léelo otra vez antes de cambiarlo.`)
    if (entero && !v.entero) throw new Error(`Para reescribir «${ruta}» entero, léelo entero antes: solo has visto una parte.`)
  }
  const listar = async ({ ruta }: { ruta?: string }): Promise<string[]> => {
    const entradas = await readdir(await dentro(m.cwd, ruta ?? '.'), { withFileTypes: true })
    return entradas.map((e) => (e.isDirectory() ? `${e.name}/` : e.name)).sort().slice(0, 500)
  }
  return {
    /** Con sus números de línea («N: texto»), por páginas (de 2000 líneas en la base): lo justo, sin llenar el contexto (OpenCode, Gemini, Cline). */
    async leer({ ruta, desde, limite }: { ruta: string; desde?: number; limite?: number }): Promise<string> {
      const p = await dentro(m.cwd, ruta)
      const st = await stat(p).catch(async (e: NodeJS.ErrnoException) => { throw e.code === 'ENOENT' ? new Error(await noExiste(m.cwd, ruta)) : e })
      if (st.isDirectory()) return `«${ruta}» es una carpeta:\n${(await listar({ ruta })).join('\n')}`
      const texto = await readFile(p, 'utf8')
      if (texto.includes('\0')) return `«${ruta}» es binario: no lo leo como texto.`
      if (!texto) return `«${ruta}» está vacío.`
      const lineas = texto.split('\n')
      if (lineas[lineas.length - 1] === '') lineas.pop()
      const total = lineas.length
      const a = Math.min(Math.max(1, desde ?? 1), total)
      const b = Math.min(total, a + Math.min(Math.max(1, limite ?? lim.lineas), lim.lineas) - 1)
      await visto(p, a === 1 && b === total)
      const cuerpo = lineas.slice(a - 1, b).map((l, i) => {
        const x = l.replace(/\r$/, '')   // el CRLF no se enseña: lo respeta editar
        return `${a + i}: ${x.length > MAX_ANCHO ? `${x.slice(0, MAX_ANCHO)}… [línea recortada: ${x.length} caracteres]` : x}`
      })
      return [`«${ruta}» · líneas ${a}-${b} de ${total}`, ...cuerpo, ...(b < total ? [`[Continúa con desde: ${b + 1}]`] : [])].join('\n')
    },
    listar,
    async buscar({ patron, ruta }: { patron: string; ruta?: string }): Promise<string[]> {
      const raiz = await realpath(m.cwd)
      let re: RegExp
      try { re = new RegExp(patron) } catch { re = new RegExp(patron.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }
      const out: string[] = []
      const recorrer = async (dir: string): Promise<void> => {
        for (const e of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
          if (out.length >= lim.coincidencias) return
          const f = join(dir, e.name)
          if (e.isDirectory()) { if (!SALTAR.has(e.name)) await recorrer(f); continue }
          if (!e.isFile() || (await stat(f)).size > MAX_FICHERO) continue   // los enlaces no se siguen
          const texto = await readFile(f, 'utf8')
          if (texto.includes('\0')) continue
          const antes = out.length
          texto.split('\n').forEach((l, i) => { if (out.length < lim.coincidencias && re.test(l)) out.push(`${relative(raiz, f)}:${i + 1}: ${l.trim().slice(0, 300)}`) })
          if (out.length > antes) await visto(f, false)   // lo encontrado cuenta como visto en parte
        }
      }
      await recorrer(await dentro(m.cwd, ruta ?? '.'))
      return out
    },
    async escribir({ ruta, contenido }: { ruta: string; contenido: string }): Promise<string> {
      const p = await dentro(m.cwd, ruta)
      await comprobar(p, ruta, true)
      await permiso(`Escribir ${ruta}`, 'edit')
      await mkdir(dirname(p), { recursive: true })
      await writeFile(p, contenido)
      await visto(p, true, false)   // lo que escribe ella misma, lo ha visto entero
      return `Escrito ${ruta} (${contenido.length} caracteres).`
    },
    /** Con la escalera de tolerancia (edicion.ts); respeta el BOM y los finales de línea de Windows del fichero. */
    async editar({ ruta, viejo, nuevo, todas }: { ruta: string; viejo: string; nuevo: string; todas?: boolean }): Promise<string> {
      const p = await dentro(m.cwd, ruta)
      await comprobar(p, ruta, false)
      const crudo = await readFile(p, 'utf8').catch(async (e: NodeJS.ErrnoException) => { throw e.code === 'ENOENT' ? new Error(await noExiste(m.cwd, ruta)) : e })
      const bom = crudo.startsWith('\uFEFF')
      const cuerpo = bom ? crudo.slice(1) : crudo
      const saltos = (cuerpo.match(/\n/g) ?? []).length
      const crlf = saltos > 0 && (cuerpo.match(/\r\n/g) ?? []).length === saltos
      const lf = (x: string) => x.replace(/\r\n/g, '\n')
      // lo que no puede salir bien (iguales, no aparece, varias veces, ya hecho) se dice antes de pedirte permiso
      const e = editarTexto(crlf ? lf(cuerpo) : cuerpo, lf(viejo), lf(nuevo), { ruta, todas })
      await permiso(`Editar ${ruta}`, 'edit')
      const eraEntero = vistos.get(p)?.entero ?? false
      await writeFile(p, (bom ? '\uFEFF' : '') + (crlf ? e.texto.replace(/\n/g, '\r\n') : e.texto))
      await visto(p, eraEntero, false)   // su propio cambio no cuenta como «cambió desde que lo leíste»
      const nota = notaDe(e.nivel)
      return `Editado ${ruta}${nota ? ` (${nota})` : ''}:\n${e.diff}`
    },
    async ejecutar({ orden }: { orden: string }): Promise<string> {
      await permiso(orden, 'execute')
      const cwd = await realpath(m.cwd)
      const ms = m.ordenMs ?? ORDEN_MS
      if (m.ejecutar) {
        const r = await m.ejecutar(orden, { cwd, plazoMs: ms })
        const salida = r.salida.slice(-lim.salida)
        if (r.motivo === 'tiempo') throw new Error(`La orden pasó de su tiempo (${Math.round(ms / 1000)} s) y la corté: ${orden}\n${salida}`)
        if (r.codigo === 0) return salida.trimEnd() || '(sin salida)'
        throw new Error(`La orden acabó con código ${r.codigo ?? r.motivo}:\n${salida.trimEnd()}`)
      }
      return new Promise<string>((ok, mal) => {
        // `bash -c`, no `-lc`: un shell de entrada lee tu ~/.profile, y ahí suelen vivir claves exportadas
        const h = spawn('bash', ['-c', orden], { cwd, env: m.entorno ?? { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: process.env.HOME ?? '' }, detached: true })
        let salida = ''
        const anotar = (b: Buffer) => { salida = (salida + b.toString('utf8')).slice(-lim.salida) }
        h.stdout.on('data', anotar); h.stderr.on('data', anotar)
        const reloj = setTimeout(() => {
          try { process.kill(-h.pid!, 'SIGKILL') } catch { h.kill('SIGKILL') }   // el grupo entero: también lo que lanzó la orden
          mal(new Error(`La orden pasó de su tiempo (${Math.round(ms / 1000)} s) y la corté: ${orden}\n${salida}`))
        }, ms)
        h.on('error', (e) => { clearTimeout(reloj); mal(e) })
        h.on('close', (codigo) => {
          clearTimeout(reloj)
          if (codigo === 0) ok(salida.trimEnd() || '(sin salida)')
          else mal(new Error(`La orden acabó con código ${codigo}:\n${salida.trimEnd()}`))
        })
      })
    },
  }
}

/** Las mismas manos, como herramientas del AI SDK para el bucle de Esme. */
export function herramientasDeCodigo(m: Manos): ToolSet {
  const x = manosDe(m)
  return {
    leer: tool({ description: `Lee un fichero de la copia con sus números de línea («N: texto»), de ${(m.limites ?? LIMITES).lineas} en ${(m.limites ?? LIMITES).lineas} líneas: para seguir, usa desde. Si es una carpeta, la lista.`,
      inputSchema: z.object({ ruta: z.string().min(1), desde: z.number().int().positive().optional(), limite: z.number().int().positive().optional() }),
      execute: (i) => x.leer(i) }),
    listar: tool({ description: 'Lista una carpeta de la copia (las carpetas acaban en «/»).',
      inputSchema: z.object({ ruta: z.string().optional() }), execute: async (i) => (await x.listar(i)).join('\n') || '(vacía)' }),
    buscar: tool({ description: 'Busca una expresión regular en el código de la copia (sin .git ni node_modules). Devuelve «fichero:línea: texto».',
      inputSchema: z.object({ patron: z.string().min(1), ruta: z.string().optional() }), execute: async (i) => (await x.buscar(i)).join('\n') || 'Nada.' }),
    escribir: tool({ description: 'Crea o reescribe entero un fichero de la copia. Para cambiar un trozo, usa editar.',
      inputSchema: z.object({ ruta: z.string().min(1), contenido: z.string() }), execute: (i) => x.escribir(i) }),
    editar: tool({ description: 'Cambia un trozo exacto de un fichero de la copia por otro. El trozo tiene que ser único, o pide todas. No incluyas el prefijo «N: » que pone leer.',
      inputSchema: z.object({ ruta: z.string().min(1), viejo: z.string().min(1), nuevo: z.string(), todas: z.boolean().optional() }), execute: (i) => x.editar(i) }),
    ejecutar: tool({ description: 'Ejecuta una orden de terminal en la copia (tests, build, git…). Devuelve su salida; si falla, falla con ella.',
      inputSchema: z.object({ orden: z.string().min(1) }), execute: (i) => x.ejecutar(i) }),
  }
}
