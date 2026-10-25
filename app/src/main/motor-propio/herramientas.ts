// Las manos de Esme en la copia de una tarea (spec 2026-10-25-esme-motor-propio): leer, listar, buscar, escribir, editar y
// ejecutar. Todo enjaulado en la copia —una ruta que sale de ella, también por un enlace simbólico, se rechaza— y lo que
// actúa pide permiso con su clase: el modo de acceso de la tarea decide qué se aprueba solo, como con cualquier motor.
import { spawn } from 'node:child_process'
import { mkdir, readFile, readdir, realpath, stat, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { tool, type ToolSet } from 'ai'
import { z } from 'zod'

export type Clase = 'read' | 'search' | 'edit' | 'execute' | 'think'
export type Manos = {
  cwd: string
  pedirPermiso(p: { titulo: string; clase: Clase }): Promise<boolean>
  entorno?: Record<string, string>   // el de las órdenes, sin tus secretos (entornoDelAgente); sin él, solo PATH y HOME
  ordenMs?: number
}

export const CLASE: Record<string, Clase> = { leer: 'read', listar: 'search', buscar: 'search', escribir: 'edit', editar: 'edit', ejecutar: 'execute', recordar: 'search', consultar: 'think' }
const ORDEN_MS = 120_000
const MAX_SALIDA = 30_000
const MAX_LECTURA = 200_000
const MAX_COINCIDENCIAS = 200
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

export function manosDe(m: Manos) {
  const permiso = async (titulo: string, clase: Clase) => {
    if (!(await m.pedirPermiso({ titulo, clase }))) throw new Error(`No te dio permiso: ${titulo}.`)
  }
  return {
    async leer({ ruta, desde, hasta }: { ruta: string; desde?: number; hasta?: number }): Promise<string> {
      const texto = await readFile(await dentro(m.cwd, ruta), 'utf8')
      if (texto.includes('\0')) return `«${ruta}» es binario: no lo leo como texto.`
      if (desde !== undefined || hasta !== undefined) { const l = texto.split('\n'); return l.slice((desde ?? 1) - 1, hasta ?? l.length).join('\n') }
      return texto.length > MAX_LECTURA ? `${texto.slice(0, MAX_LECTURA)}\n… (recortado: ${texto.length} caracteres; lee por líneas con desde y hasta)` : texto
    },
    async listar({ ruta }: { ruta?: string }): Promise<string[]> {
      const entradas = await readdir(await dentro(m.cwd, ruta ?? '.'), { withFileTypes: true })
      return entradas.map((e) => (e.isDirectory() ? `${e.name}/` : e.name)).sort().slice(0, 500)
    },
    async buscar({ patron, ruta }: { patron: string; ruta?: string }): Promise<string[]> {
      const raiz = await realpath(m.cwd)
      let re: RegExp
      try { re = new RegExp(patron) } catch { re = new RegExp(patron.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }
      const out: string[] = []
      const recorrer = async (dir: string): Promise<void> => {
        for (const e of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
          if (out.length >= MAX_COINCIDENCIAS) return
          const f = join(dir, e.name)
          if (e.isDirectory()) { if (!SALTAR.has(e.name)) await recorrer(f); continue }
          if (!e.isFile() || (await stat(f)).size > MAX_FICHERO) continue   // los enlaces no se siguen
          const texto = await readFile(f, 'utf8')
          if (texto.includes('\0')) continue
          texto.split('\n').forEach((l, i) => { if (out.length < MAX_COINCIDENCIAS && re.test(l)) out.push(`${relative(raiz, f)}:${i + 1}: ${l.trim().slice(0, 300)}`) })
        }
      }
      await recorrer(await dentro(m.cwd, ruta ?? '.'))
      return out
    },
    async escribir({ ruta, contenido }: { ruta: string; contenido: string }): Promise<string> {
      const p = await dentro(m.cwd, ruta)
      await permiso(`Escribir ${ruta}`, 'edit')
      await mkdir(dirname(p), { recursive: true })
      await writeFile(p, contenido)
      return `Escrito ${ruta} (${contenido.length} caracteres).`
    },
    async editar({ ruta, viejo, nuevo, todas }: { ruta: string; viejo: string; nuevo: string; todas?: boolean }): Promise<string> {
      const p = await dentro(m.cwd, ruta)
      const texto = await readFile(p, 'utf8')
      const veces = viejo ? texto.split(viejo).length - 1 : 0
      // lo que no puede salir bien se dice antes de pedirte permiso
      if (!veces) throw new Error(`El trozo no aparece en ${ruta}: vuelve a leerlo y copia el texto exacto.`)
      if (veces > 1 && !todas) throw new Error(`El trozo aparece ${veces} veces en ${ruta}: da más contexto para que sea único, o pide cambiarlas todas.`)
      await permiso(`Editar ${ruta}`, 'edit')
      await writeFile(p, todas ? texto.split(viejo).join(nuevo) : texto.replace(viejo, () => nuevo))
      return `Editado ${ruta}${todas ? ` (${veces} veces)` : ''}.`
    },
    async ejecutar({ orden }: { orden: string }): Promise<string> {
      await permiso(orden, 'execute')
      const cwd = await realpath(m.cwd)
      const ms = m.ordenMs ?? ORDEN_MS
      return new Promise<string>((ok, mal) => {
        // `bash -c`, no `-lc`: un shell de entrada lee tu ~/.profile, y ahí suelen vivir claves exportadas
        const h = spawn('bash', ['-c', orden], { cwd, env: m.entorno ?? { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: process.env.HOME ?? '' }, detached: true })
        let salida = ''
        const anotar = (b: Buffer) => { salida = (salida + b.toString('utf8')).slice(-MAX_SALIDA) }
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
    leer: tool({ description: 'Lee un fichero de la copia de la tarea: entero, o de la línea «desde» a «hasta».',
      inputSchema: z.object({ ruta: z.string().min(1), desde: z.number().int().positive().optional(), hasta: z.number().int().positive().optional() }),
      execute: (i) => x.leer(i) }),
    listar: tool({ description: 'Lista una carpeta de la copia (las carpetas acaban en «/»).',
      inputSchema: z.object({ ruta: z.string().optional() }), execute: async (i) => (await x.listar(i)).join('\n') || '(vacía)' }),
    buscar: tool({ description: 'Busca una expresión regular en el código de la copia (sin .git ni node_modules). Devuelve «fichero:línea: texto».',
      inputSchema: z.object({ patron: z.string().min(1), ruta: z.string().optional() }), execute: async (i) => (await x.buscar(i)).join('\n') || 'Nada.' }),
    escribir: tool({ description: 'Crea o reescribe entero un fichero de la copia. Para cambiar un trozo, usa editar.',
      inputSchema: z.object({ ruta: z.string().min(1), contenido: z.string() }), execute: (i) => x.escribir(i) }),
    editar: tool({ description: 'Cambia un trozo exacto de un fichero de la copia por otro. El trozo tiene que ser único, o pide todas.',
      inputSchema: z.object({ ruta: z.string().min(1), viejo: z.string().min(1), nuevo: z.string(), todas: z.boolean().optional() }), execute: (i) => x.editar(i) }),
    ejecutar: tool({ description: 'Ejecuta una orden de terminal en la copia (tests, build, git…). Devuelve su salida; si falla, falla con ella.',
      inputSchema: z.object({ orden: z.string().min(1) }), execute: (i) => x.ejecutar(i) }),
  }
}
