// Un contenedor de tu ordenador (Docker o Podman, por su programa y sin shell): la copia montada en /trabajo, sin
// privilegios, sin red salvo que la enciendas, con topes de CPU, memoria y procesos, y borrado al cerrar aunque falle.
// Es local: el trabajo no sale de tu ordenador (empresa/ no lo veta), pero lo que corre no ve tu casa ni tus claves.
import { randomBytes } from 'node:crypto'
import { isAbsolute, relative } from 'node:path'
import { comoComprobar } from '../taller/comprobable'
import { enjaular } from '../motores/jaula'
import { Git, sesionMontada } from './disco'
import type { Lugar } from './lugar'
import { correrReal, type Correr } from './proceso'
import type { ConfigContenedor } from './tipos'

export const TRABAJO = '/trabajo'
const TOPES = { cpus: 2, memoriaMb: 4096, procesos: 512 }
// El usuario de dentro cuando el tuyo es root (o no hay uid, en Windows): nunca root dentro.
const SIN_ROOT = { uid: 1000, gid: 1000 }

/** La imagen pequeña con las herramientas del proyecto, por la orden con que se comprueba (taller/comprobable.ts). */
export function imagenPara(orden: string | null): string {
  const o = orden ?? ''
  if (/^bun\b/.test(o)) return 'oven/bun:1-slim'
  if (/^(npm|pnpm|yarn)\b/.test(o)) return 'node:22-bookworm-slim'
  if (/^(pytest|tox|nox)\b/.test(o)) return 'python:3.12-slim-bookworm'
  if (/^cargo\b/.test(o)) return 'rust:1-slim-bookworm'
  if (/^go\b/.test(o)) return 'golang:1.23-bookworm'
  if (/^deno\b/.test(o)) return 'denoland/deno:2.1.4'
  if (/^mvn\b/.test(o)) return 'maven:3-eclipse-temurin-21'
  if (/gradle/.test(o)) return 'gradle:8-jdk21'
  if (/^dotnet\b/.test(o)) return 'mcr.microsoft.com/dotnet/sdk:8.0'
  if (/^make\b/.test(o)) return 'buildpack-deps:bookworm'
  return 'debian:bookworm-slim'
}

const IMAGEN = /^[a-z0-9][a-z0-9._/:@-]{0,254}$/
export function validarContenedor(c: Partial<ConfigContenedor>): string | null {
  if (c.programa && c.programa !== 'docker' && c.programa !== 'podman') return 'El contenedor es de docker o de podman.'
  if (c.imagen !== undefined && !IMAGEN.test(c.imagen)) return `«${c.imagen}» no parece el nombre de una imagen.`
  for (const [k, max] of [['cpus', 64], ['memoriaMb', 262_144], ['procesos', 65_536]] as const) {
    const v = c[k]
    if (v !== undefined && (!Number.isFinite(v) || v <= 0 || v > max)) return `El tope de ${k} no vale: ${v}.`
  }
  return null
}

export type Usuario = { uid: number; gid: number } | null
/** El usuario con que corre lo de dentro: el tuyo (los ficheros que escriba son tuyos), nunca root. */
export const usuarioDentro = (u: Usuario): { uid: number; gid: number } => (u && u.uid !== 0 ? u : SIN_ROOT)

/** La orden que arranca el contenedor de una sesión. Cada bandera de seguridad tiene su prueba (contenedor.test.ts). */
export function argsRun(o: { programa: 'docker' | 'podman'; nombre: string; etiqueta: string; raiz: string; imagen: string; red: boolean
  cpus?: number; memoriaMb?: number; procesos?: number; usuario: Usuario; gitComun?: string | null }): string[] {
  if (o.raiz.includes(',') || o.gitComun?.includes(',')) throw new Error('La carpeta de la copia lleva una coma: no se puede montar en el contenedor.')
  const u = usuarioDentro(o.usuario)
  return ['run', '-d', '--rm', '--init', '--name', o.nombre, '--label', `esme.lugar=${o.etiqueta}`,
    ...(o.red ? [] : ['--network', 'none']),
    '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
    '--read-only', '--tmpfs', '/tmp:rw,exec,nosuid,nodev,size=1g',
    ...(o.programa === 'podman' && o.usuario && o.usuario.uid !== 0 ? ['--userns', 'keep-id'] : []),
    '--user', `${u.uid}:${u.gid}`,
    '--cpus', String(o.cpus ?? TOPES.cpus), '--memory', `${o.memoriaMb ?? TOPES.memoriaMb}m`, '--pids-limit', String(o.procesos ?? TOPES.procesos),
    '--env', 'HOME=/tmp',
    '--mount', `type=bind,src=${o.raiz},dst=${TRABAJO}`,
    // el .git de un worktree vive en el repositorio de la persona: se ve, pero no se toca
    ...(o.gitComun ? ['--mount', `type=bind,src=${o.gitComun},dst=${o.gitComun},readonly`] : []),
    '--workdir', TRABAJO, o.imagen, 'tail', '-f', '/dev/null']
}

/** Una orden dentro del contenedor: en su carpeta, con solo los nombres del entorno limpio (los valores van por el entorno
 *  del programa, no por sus argumentos, que cualquiera ve en `ps`) y con su plazo también dentro. */
export function argsExec(o: { nombre: string; cwd: string; nombres: readonly string[]; plazoS: number; orden: string }): string[] {
  const dir = o.cwd === '.' ? TRABAJO : `${TRABAJO}/${o.cwd}`
  return ['exec', '--workdir', dir, ...o.nombres.flatMap((n) => ['--env', n]), o.nombre,
    'timeout', '-s', 'KILL', String(Math.max(1, Math.ceil(o.plazoS))), 'sh', '-c', `exec 2>&1\n${o.orden}`]
}

/** ¿Qué programa de contenedores hay y responde? Podman primero (sin demonio de root); si no, Docker. */
export async function detectarPrograma(correr: Correr, preferido?: 'docker' | 'podman'): Promise<{ programa: 'docker' | 'podman' } | { error: string }> {
  const motivos: string[] = []
  for (const p of preferido ? [preferido] : (['podman', 'docker'] as const)) {
    const r = await correr(p, ['version'], { plazoMs: 8000, env: process.env })
    if (r.codigo === 0) return { programa: p }
    motivos.push(r.motivo === 'no-corre' ? `no encuentro ${p}` : `${p} no responde (${(r.error.trim().split('\n').pop() ?? '').slice(0, 160)})`)
  }
  return { error: `No hay contenedores en tu ordenador: ${motivos.join('; ')}.` }
}

export type DepsContenedor = { correr?: Correr; usuario?: Usuario; plataforma?: NodeJS.Platform; sufijo?: () => string }

export function lugarContenedor(c: ConfigContenedor, d: DepsContenedor = {}): Lugar {
  const correr = d.correr ?? correrReal
  const usuario = d.usuario !== undefined ? d.usuario : (process.getuid && process.getgid ? { uid: process.getuid(), gid: process.getgid() } : null)
  const plataforma = d.plataforma ?? process.platform
  return {
    id: c.id, clase: 'contenedor', nombre: c.nombre,
    async preparar(copia) {
      const det = await detectarPrograma(correr, c.programa)
      if ('error' in det) throw new Error(det.error)
      const programa = det.programa
      const imagen = c.imagen ?? imagenPara((await comoComprobar(copia.ruta))?.orden ?? null)
      let gitComun: string | null = null
      if (plataforma !== 'win32') {
        const comun = (await new Git(copia.ruta, correr).texto(['rev-parse', '--path-format=absolute', '--git-common-dir']).catch(() => '')).trim()
        const rel = comun ? relative(copia.ruta, comun) : ''
        if (comun && isAbsolute(comun) && (rel.startsWith('..') || isAbsolute(rel))) gitComun = comun   // fuera de la copia: un worktree
      }
      const nombre = `esme-${c.id.replace(/[^a-z0-9-]/gi, '').slice(0, 24)}-${(d.sufijo ?? (() => randomBytes(4).toString('hex')))()}`
      // el programa ve tu entorno sin credenciales (su DOCKER_HOST, su HOME) más lo declarado, que pasa dentro por nombre
      const envPrograma = { ...enjaular(process.env).env, ...copia.entorno }
      const borrar = () => correr(programa, ['rm', '-f', nombre], { plazoMs: 30_000, env: envPrograma }).then(() => undefined)
      const r = await correr(programa, argsRun({ programa, nombre, etiqueta: c.id, raiz: copia.ruta, imagen, red: !!c.red, cpus: c.cpus,
        memoriaMb: c.memoriaMb, procesos: c.procesos, usuario, gitComun }), { plazoMs: 10 * 60_000, env: envPrograma, ...(copia.senal ? { senal: copia.senal } : {}) })
      if (r.codigo !== 0) {
        await borrar()   // lo que llegó a crearse, fuera
        throw new Error(`No arrancó el contenedor (${imagen}): ${(r.error.trim() || r.motivo || '').slice(0, 400)}`)
      }
      try {
        return await sesionMontada({
          clase: 'contenedor', raiz: copia.ruta, correrProceso: correr, alCerrar: borrar,
          async correr(orden, x) {
            const entorno = { ...copia.entorno, ...x.entorno }
            const plazoMs = x.plazoMs ?? 120_000
            const t0 = Date.now()
            const e = await correr(programa, argsExec({ nombre, cwd: x.cwd ?? '.', nombres: Object.keys(entorno), plazoS: plazoMs / 1000, orden }),
              { env: { ...envPrograma, ...entorno }, plazoMs: plazoMs + 5000, ...(x.senal ?? copia.senal ? { senal: x.senal ?? copia.senal } : {}) })
            // 137 es SIGKILL: el `timeout` de dentro por su plazo (o la memoria, si no llegó a él)
            if (e.codigo === 137 && !e.motivo && Date.now() - t0 >= plazoMs - 1000) return { codigo: null, salida: e.salida.toString('utf8'), motivo: 'tiempo' }
            return { codigo: e.codigo, salida: e.salida.toString('utf8') + (e.codigo === 0 ? '' : e.error), ...(e.motivo ? { motivo: e.motivo } : {}) }
          },
        })
      } catch (e) { await borrar(); throw e }
    },
  }
}
