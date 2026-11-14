// La copia de tu ordenador vista con git, sin tocar su índice ni su rama: el estado de su carpeta como un árbol (con un
// índice temporal, como copias.ts), lo que cambió entre dos estados, un tar de un estado y aplicar en ella el parche que
// vuelve de fuera. Y la sesión de los sitios que trabajan sobre esta misma carpeta: tu ordenador y el contenedor.
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { dentro } from '../motor-propio/herramientas'
import type { ClaseLugar } from './tipos'
import type { Ejecutado, OpcionesOrden, Sesion } from './lugar'
import { rutaRelativa } from './lugar'
import { correrReal, type Correr } from './proceso'

// Sin identidad, firmas ni ganchos de tu git (los commits de las marcas son de Esme y no deben pedirte nada), y sin
// convertir finales de línea: las dos orillas tienen que ser iguales byte a byte.
export const GIT_NEUTRO = ['-c', 'core.hooksPath=/dev/null', '-c', 'core.autocrlf=false', '-c', 'core.safecrlf=false', '-c', 'commit.gpgsign=false', '-c', 'user.name=Esme', '-c', 'user.email=esme@localhost', '-c', 'core.quotepath=off']
const VACIO = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'   // el árbol vacío de git

export class Git {
  constructor(readonly raiz: string, private readonly correr: Correr = correrReal) {}
  async bin(args: string[], o: { env?: Record<string, string>; entrada?: string | Uint8Array } = {}): Promise<Buffer> {
    const r = await this.correr('git', [...GIT_NEUTRO, ...args], { cwd: this.raiz, env: { ...process.env, LC_ALL: 'C', LANGUAGE: 'C', ...o.env }, ...(o.entrada !== undefined ? { entrada: o.entrada } : {}) })
    if (r.codigo !== 0) throw new Error((r.error.trim() || `git ${args[0]} acabó con código ${r.codigo}`).slice(0, 2000))
    return r.salida
  }
  async texto(args: string[], o: { env?: Record<string, string>; entrada?: string | Uint8Array } = {}): Promise<string> {
    return (await this.bin(args, o)).toString('utf8')
  }
}

/** La raíz de la copia (la del repositorio) desde donde trabaja la tarea (puede ser una subcarpeta). */
export async function raizDe(cwd: string, correr: Correr = correrReal): Promise<string> {
  return (await new Git(cwd, correr).texto(['rev-parse', '--show-toplevel'])).trim()
}

/** Las marcas de una copia: un índice temporal propio, para que cada foto solo vuelva a leer lo que cambió. */
export class Marcas {
  private dir: string | null = null
  constructor(readonly git: Git) {}
  private async indice(nombre: string): Promise<string> {
    this.dir ??= await mkdtemp(join(tmpdir(), 'esme-donde-'))
    return join(this.dir, nombre)
  }
  /** El estado de la carpeta como árbol de git: lo seguido y lo nuevo que no está ignorado. */
  async foto(): Promise<string> {
    const env = { GIT_INDEX_FILE: await this.indice('foto') }
    await this.git.bin(['add', '-A', '--', '.'], { env })
    return (await this.git.texto(['write-tree'], { env })).trim()
  }
  /** El parche de un estado a otro, binario y entero (es lo que se aplica de verdad). */
  parche(de: string, a: string): Promise<string> {
    return de === a ? Promise.resolve('') : this.git.texto(['diff', '--binary', '--full-index', '--no-renames', de || VACIO, a])
  }
  /** Qué rutas se escribieron y cuáles se borraron de un estado a otro. */
  async cambiados(de: string, a: string): Promise<{ escritos: string[]; borrados: string[] }> {
    const out = { escritos: [] as string[], borrados: [] as string[] }
    if (de === a) return out
    const partes = (await this.git.texto(['diff', '--name-status', '-z', '--no-renames', de || VACIO, a])).split('\0')
    for (let i = 0; i + 1 < partes.length; i += 2) (partes[i] === 'D' ? out.borrados : out.escritos).push(partes[i + 1])
    return out
  }
  /** Un tar de un estado (o de unas rutas de él), sin pasar por la carpeta: lo que viaja al sitio. */
  tar(arbol: string, rutas?: readonly string[]): Promise<Buffer> {
    return this.git.bin(['archive', '--format=tar', arbol, ...(rutas?.length ? ['--', ...rutas.map((r) => `:(literal)${r}`)] : [])])
  }
  /** El estado que resulta de aplicar un parche a otro estado, sin tocar la carpeta (lo que ya está en las dos orillas). */
  async tras(arbol: string, parche: string, excluidos: readonly string[] = []): Promise<string> {
    const env = { GIT_INDEX_FILE: await this.indice('tras') }
    await this.git.bin(['read-tree', arbol], { env })
    await this.git.bin(['apply', '--cached', '--binary', ...excluidos.map((e) => `--exclude=${e}`), '-'], { env, entrada: parche })
    return (await this.git.texto(['write-tree'], { env })).trim()
  }
  async cerrar(): Promise<void> {
    if (this.dir) await rm(this.dir, { recursive: true, force: true }).catch(() => undefined)
    this.dir = null
  }
}

const CHOQUE = [/^error: patch failed: (.+):\d+$/, /^error: (.+): does not match index$/, /^error: (.+): already exists in working directory$/,
  /^error: (.+): No such file or directory$/, /^error: (.+): patch does not apply$/]

/** Aplica en la copia de tu ordenador el parche que vuelve de fuera. Si un fichero choca (lo cambiaste aquí mientras la
 *  orden corría allí), gana lo tuyo: se aplica el resto y se dice cuáles se quedaron fuera. Nunca a medias por fichero. */
export async function aplicarEnLocal(git: Git, parche: string): Promise<{ ok: true; excluidos: string[] } | { ok: false; mensaje: string }> {
  if (!parche.trim()) return { ok: true, excluidos: [] }
  const excluidos: string[] = []
  for (let intento = 0; intento < 3; intento++) {
    try {
      await git.bin(['apply', '--binary', '--whitespace=nowarn', ...excluidos.map((e) => `--exclude=${e}`), '-'], { entrada: parche })
      return { ok: true, excluidos }
    } catch (e) {
      const mensaje = e instanceof Error ? e.message : String(e)
      const nuevos = new Set<string>()
      for (const l of mensaje.split('\n')) for (const p of CHOQUE) { const m = p.exec(l.trim()); if (m) { nuevos.add(m[1]); break } }
      const sin = [...nuevos].filter((f) => !excluidos.includes(f))
      if (!sin.length) return { ok: false, mensaje: mensaje.slice(0, 500) }
      excluidos.push(...sin)
    }
  }
  return { ok: false, mensaje: `Chocaban demasiados ficheros: ${excluidos.join(', ')}` }
}

/** Leer, escribir y listar en una carpeta de tu ordenador, siempre dentro de ella (también contra enlaces simbólicos). */
export const discoLocal = (raiz: string) => ({
  leer: async (ruta: string) => readFile(await dentro(raiz, rutaRelativa(ruta)), 'utf8'),
  async escribir(ruta: string, datos: string | Uint8Array) {
    const p = await dentro(raiz, rutaRelativa(ruta))
    await mkdir(dirname(p), { recursive: true })
    await writeFile(p, datos)
  },
  listar: async (ruta: string) => (await readdir(await dentro(raiz, rutaRelativa(ruta)), { withFileTypes: true }))
    .map((e) => (e.isDirectory() ? `${e.name}/` : e.name)).sort(),
})

/** La sesión de un sitio que trabaja sobre la misma carpeta (tu ordenador, el contenedor con la copia montada): leer y
 *  escribir van al disco, las órdenes a `correr`, y traer los cambios es la diferencia con la última foto. */
export async function sesionMontada(o: { clase: ClaseLugar; raiz: string; correr(orden: string, x: OpcionesOrden): Promise<Ejecutado>
  alCerrar?(): Promise<void>; correrProceso?: Correr }): Promise<Sesion> {
  const marcas = new Marcas(new Git(o.raiz, o.correrProceso))
  let marca = await marcas.foto()
  let cerrada = false
  const disco = discoLocal(o.raiz)
  return {
    clase: o.clase, montada: true, ...disco,
    ejecutar: (orden, x = {}) => o.correr(orden, { ...x, cwd: rutaRelativa(x.cwd ?? '.') }),
    async traerCambios() {
      const ahora = await marcas.foto()
      const p = await marcas.parche(marca, ahora)
      marca = ahora
      return p
    },
    async cerrar() {
      if (cerrada) return
      cerrada = true
      try { await o.alCerrar?.() } finally { await marcas.cerrar() }
    },
  }
}

/** Tu ordenador, como hasta ahora: las órdenes en la copia con bash y el entorno de la jaula. */
export const lugarLocal = (correr: Correr = correrReal) => ({
  id: 'local', clase: 'local' as const, nombre: 'Tu ordenador',
  preparar: (c: { ruta: string; entorno: Record<string, string>; senal?: AbortSignal }) => sesionMontada({
    clase: 'local', raiz: c.ruta, correrProceso: correr,
    async correr(orden, x) {
      const r = await correr('bash', ['-c', `exec 2>&1\n${orden}`], { cwd: join(c.ruta, x.cwd ?? '.'), env: { ...c.entorno, ...x.entorno },
        ...(x.plazoMs ? { plazoMs: x.plazoMs } : {}), ...(x.senal ?? c.senal ? { senal: x.senal ?? c.senal } : {}) })
      return { codigo: r.codigo, salida: r.salida.toString('utf8') + (r.motivo === 'no-corre' ? r.error : ''), ...(r.motivo ? { motivo: r.motivo } : {}) }
    },
  }),
})
