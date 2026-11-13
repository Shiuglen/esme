// Lo que Codex dejó dicho de tu plan en sus propias sesiones (~/.codex/sessions): la última línea `token_count` con
// `rate_limits`. Solo se lee el final de los ficheros más recientes y solo se sacan números y horas.
import { open, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { deCodex, type Lectura } from './ventanas'

const COLA = 256 * 1024
const DIAS = 8 * 24 * 3600_000

async function recientes(dir: string, desde: number, cuantos: number): Promise<{ ruta: string; mtimeMs: number; size: number }[]> {
  const fuera: { ruta: string; mtimeMs: number; size: number }[] = []
  const bajar = async (d: string, hondo: number): Promise<void> => {
    if (hondo > 5) return
    let ents
    try { ents = await readdir(d, { withFileTypes: true }) } catch { return }
    for (const e of ents) {
      const ruta = join(d, e.name)
      if (e.isDirectory()) await bajar(ruta, hondo + 1)
      else if (e.isFile() && e.name.endsWith('.jsonl')) {
        try { const s = await stat(ruta); if (s.mtimeMs >= desde) fuera.push({ ruta, mtimeMs: s.mtimeMs, size: s.size }) } catch { /* desapareció */ }
      }
    }
  }
  await bajar(dir, 0)
  return fuera.sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, cuantos)
}

/** La lectura de una línea de sesión de Codex, o null. Pura. */
export function lecturaDeLinea(linea: string): Lectura | null {
  if (!linea.includes('"rate_limits"')) return null
  try {
    const o = JSON.parse(linea) as { type?: unknown; timestamp?: unknown; payload?: { type?: unknown; rate_limits?: unknown } }
    if (o.type !== 'event_msg' || o.payload?.type !== 'token_count') return null
    const ts = typeof o.timestamp === 'string' ? Date.parse(o.timestamp) : NaN
    return Number.isFinite(ts) ? deCodex(o.payload.rate_limits, ts) : null
  } catch { return null }
}

/** La lectura más reciente de las sesiones de Codex de los últimos días, o null si no hay ninguna. */
export async function ultimaDeCodex(dir: string, ahora: number): Promise<Lectura | null> {
  let mejor: Lectura | null = null
  for (const f of await recientes(dir, ahora - DIAS, 4)) {
    let texto = ''
    try {
      const h = await open(f.ruta, 'r')
      try {
        const largo = Math.min(COLA, f.size)
        const b = Buffer.alloc(largo)
        await h.read(b, 0, largo, f.size - largo)
        texto = b.toString('utf8')
      } finally { await h.close() }
    } catch { continue }
    const lineas = texto.split('\n')
    for (let i = lineas.length - 1; i >= 0; i--) {
      const l = lecturaDeLinea(lineas[i])
      if (l) { if (!mejor || l.leido > mejor.leido) mejor = l; break }
    }
  }
  return mejor
}
