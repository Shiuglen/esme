// Claude Code con un botón: instalar el Claude Code oficial y entrar con tu suscripción sin abrir una terminal.
// La etapa 1 la prueban compañeros que pagan Claude pero casi nunca tienen Claude Code: sin esto, la bienvenida acababa
// en «pega una clave» (medido el 8-nov con scripts/primer-resultado.mjs). Todo es lo oficial y sin modificar, que es lo
// que la política de Anthropic permite: el instalador de code.claude.com/docs/en/setup y `claude auth login --claudeai`
// (comprobado con `claude --help` 2.1.319). Esme no ve ni guarda tu sesión: la guarda el propio Claude Code.
import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'

export type Ejecutar = (bin: string, args: string[], o: { tope: number; alSalir?: (trozo: string) => void }) => Promise<{ codigo: number | null; salida: string }>
export type EstadoClaude = { instalado: false } | { instalado: true; ruta: string; dentro: boolean | null }

const INSTALAR_MS = 10 * 60_000
const ENTRAR_MS = 5 * 60_000
const ESTADO_MS = 15_000
const PLANES = 'Claude Code necesita un plan Pro, Max, Team o Enterprise (el gratuito de claude.ai no lo incluye).'

/** El instalador oficial de cada sistema (sin administrador; deja `claude` en ~/.local/bin). */
export function ordenInstalar(plataforma: NodeJS.Platform): { bin: string; args: string[] } {
  return plataforma === 'win32'
    ? { bin: 'powershell.exe', args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', 'irm https://claude.ai/install.ps1 | iex'] }
    : { bin: '/bin/bash', args: ['-c', 'curl -fsSL https://claude.ai/install.sh | bash'] }
}

/** El PATH con la carpeta del instalador oficial (~/.local/bin) al final, si no estaba: abierta desde el menú, Esme
 *  puede no verla, y justo después de instalar tu terminal tampoco (hasta abrir una nueva). */
export function conNativa(pathEnv: string | undefined, home: string, plataforma: NodeJS.Platform = process.platform): string {
  const sep = plataforma === 'win32' ? ';' : ':'
  const nativa = plataforma === 'win32' ? `${home}\\.local\\bin` : join(home, '.local', 'bin')
  const partes = (pathEnv ?? '').split(sep).filter(Boolean)
  return partes.includes(nativa) ? partes.join(sep) : [...partes, nativa].join(sep)
}

/** `claude auth status --json` → si hay sesión. Lo que no entiende, null (no se sabe): nunca un «sí» inventado. */
export function leerEstado(salida: string): boolean | null {
  const i = salida.indexOf('{')
  if (i < 0) return null
  try {
    const o: unknown = JSON.parse(salida.slice(i, salida.lastIndexOf('}') + 1))
    const v = (o as { loggedIn?: unknown }).loggedIn
    return typeof v === 'boolean' ? v : null
  } catch { return null }
}

/** El enlace para entrar que escribe el login, por si el navegador no se abre solo. Solo de Anthropic o Claude. */
export function enlaceDe(salida: string): string | null {
  for (const m of salida.matchAll(/https:\/\/[^\s"'<>]+/g)) {
    try { if (/(^|\.)(claude\.ai|claude\.com|anthropic\.com)$/.test(new URL(m[0]).hostname)) return m[0] } catch { /* no es una URL */ }
  }
  return null
}

const ultimaLinea = (s: string) => s.trim().split(/\r?\n/).filter(Boolean).pop() ?? ''

export async function estadoClaude(d: { buscar(bin: string): Promise<string | null>; ejecutar: Ejecutar }): Promise<EstadoClaude> {
  const ruta = await d.buscar('claude')
  if (!ruta) return { instalado: false }
  const r = await d.ejecutar(ruta, ['auth', 'status', '--json'], { tope: ESTADO_MS }).catch(() => null)
  return { instalado: true, ruta, dentro: r ? leerEstado(r.salida) : null }
}

export async function instalarClaude(d: { plataforma: NodeJS.Platform; ejecutar: Ejecutar; buscar(bin: string): Promise<string | null>; alProgreso?(trozo: string): void }):
  Promise<{ ok: true; ruta: string } | { ok: false; error: string }> {
  const o = ordenInstalar(d.plataforma)
  const r = await d.ejecutar(o.bin, o.args, { tope: INSTALAR_MS, ...(d.alProgreso ? { alSalir: d.alProgreso } : {}) })
    .catch((e: unknown) => ({ codigo: null, salida: e instanceof Error ? e.message : String(e) }))
  if (r.codigo !== 0) return { ok: false, error: `El instalador de Claude Code no terminó bien${r.codigo === null ? ' (tardó demasiado o no arrancó)' : ''}: ${ultimaLinea(r.salida) || 'sin detalle'}` }
  const ruta = await d.buscar('claude')
  return ruta ? { ok: true, ruta } : { ok: false, error: 'El instalador acabó, pero Esme no encuentra `claude`. Prueba a reabrir Esme.' }
}

export async function entrarClaude(ruta: string, d: { ejecutar: Ejecutar; alEnlace?(url: string): void }): Promise<{ ok: true } | { ok: false; error: string }> {
  let dado = false
  let visto = ''
  await d.ejecutar(ruta, ['auth', 'login', '--claudeai'], { tope: ENTRAR_MS, alSalir: (t) => {
    visto += t
    const url = enlaceDe(visto)
    if (url && !dado) { dado = true; d.alEnlace?.(url) }
  } }).catch(() => null)
  const r = await d.ejecutar(ruta, ['auth', 'status', '--json'], { tope: ESTADO_MS }).catch(() => null)
  return r && leerEstado(r.salida) === true ? { ok: true } : { ok: false, error: `No se completó la entrada en tu cuenta de Claude. ${PLANES}` }
}

/** El «ejecutar» de verdad: sin shell, con tope, y sin la marca de «estás dentro de Claude Code» de quien abrió Esme. */
export const ejecutarDeVerdad: Ejecutar = (bin, args, o) => new Promise((ok, mal) => {
  const env: NodeJS.ProcessEnv = { ...process.env, PATH: conNativa(process.env.PATH, homedir()) }
  delete env.CLAUDECODE
  const p = spawn(bin, args, { env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  let salida = ''
  const oir = (b: Buffer) => { const t = b.toString(); salida += t; o.alSalir?.(t) }
  p.stdout.on('data', oir); p.stderr.on('data', oir)
  const reloj = setTimeout(() => p.kill('SIGKILL'), o.tope)
  p.on('error', (e) => { clearTimeout(reloj); mal(e) })
  p.on('close', (codigo) => { clearTimeout(reloj); ok({ codigo, salida }) })
})
