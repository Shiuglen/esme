// Lanzar un programa de tu sistema (git, docker, podman, ssh) sin shell: el programa y sus argumentos tal cual, con lo
// que va por la entrada, un plazo y una señal para pararlo. Lo usan todos los sitios; las pruebas inyectan uno falso.
import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process'

export type Lanzar = (programa: string, args: readonly string[], o: SpawnOptions) => ChildProcess
export const lanzarReal: Lanzar = (p, a, o) => spawn(p, [...a], o)

export type Proceso = { codigo: number | null; salida: Buffer; error: string; motivo?: 'tiempo' | 'parada' | 'no-corre' }
export type OpcionesProceso = { cwd?: string; env?: Record<string, string | undefined>; entrada?: string | Uint8Array
  plazoMs?: number; senal?: AbortSignal; maxSalida?: number }
/** Cómo se corre un programa: el real, o el falso de las pruebas (que apunta lo que se le pidió). */
export type Correr = (programa: string, args: readonly string[], o?: OpcionesProceso) => Promise<Proceso>

const MAX_SALIDA = 256 * 1024 * 1024   // un parche o un tar grandes caben; lo que pase de ahí se corta por delante
const MAX_ERROR = 64 * 1024

function matar(h: ChildProcess): void {
  if (!h.pid) return
  try {
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(h.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
    else process.kill(-h.pid, 'SIGKILL')   // el grupo entero: también lo que lanzó
  } catch { try { h.kill('SIGKILL') } catch { /* ya no estaba */ } }
}

/** Corre un programa y junta su salida (binaria) y su error. No lanza: lo que no pudo correr es `motivo: 'no-corre'`. */
export function correrCon(lanzar: Lanzar): Correr {
  return (programa, args, o = {}) => new Promise<Proceso>((acabar) => {
    const trozos: Buffer[] = []
    let tam = 0, error = '', hecho = false
    const max = o.maxSalida ?? MAX_SALIDA
    let h: ChildProcess
    const fin = (p: Omit<Proceso, 'salida' | 'error'>) => {
      if (hecho) return
      hecho = true
      clearTimeout(reloj)
      o.senal?.removeEventListener('abort', parar)
      acabar({ ...p, salida: Buffer.concat(trozos), error })
    }
    const parar = () => { matar(h); fin({ codigo: null, motivo: 'parada' }) }
    const reloj = o.plazoMs ? setTimeout(() => { matar(h); fin({ codigo: null, motivo: 'tiempo' }) }, o.plazoMs) : undefined
    try {
      h = lanzar(programa, args, { cwd: o.cwd, env: o.env as NodeJS.ProcessEnv | undefined, stdio: ['pipe', 'pipe', 'pipe'],
        detached: process.platform !== 'win32', windowsHide: true, shell: false })
    } catch (e) { error = e instanceof Error ? e.message : String(e); fin({ codigo: null, motivo: 'no-corre' }); return }
    if (o.senal?.aborted) { parar(); return }
    o.senal?.addEventListener('abort', parar, { once: true })
    h.stdout?.on('data', (b: Buffer) => {
      trozos.push(b); tam += b.length
      while (tam > max && trozos.length > 1) tam -= trozos.shift()!.length
    })
    h.stderr?.on('data', (b: Buffer) => { error = (error + b.toString('utf8')).slice(-MAX_ERROR) })
    h.on('error', (e) => { error = error || e.message; fin({ codigo: null, motivo: 'no-corre' }) })
    h.on('close', (codigo) => fin({ codigo }))
    h.stdin?.on('error', () => { /* el programa cerró su entrada antes: lo dirá su código */ })
    if (o.entrada !== undefined) h.stdin?.end(o.entrada)
    else h.stdin?.end()
  })
}

export const correrReal: Correr = correrCon(lanzarReal)
