// El rastro de lo hecho desde fuera: cada vínculo, tarea, permiso, aplicación, deshacer y parada que llega por un chat se
// apunta con quién (la huella de quien escribió), desde qué chat (su huella), qué tarea y cuándo. Nunca el texto, nunca el
// número del chat. Va a un JSON Lines propio y, si hay una organización, a su registro encadenado (empresa/gancho.ts).
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs'
import { dirname } from 'node:path'

export type AccionFuera = 'vincular' | 'desvincular' | 'tarea' | 'permiso' | 'aplicar' | 'deshacer' | 'parar'
export const ACCIONES: readonly AccionFuera[] = ['vincular', 'desvincular', 'tarea', 'permiso', 'aplicar', 'deshacer', 'parar']
export type HechoFuera = { t: number; canal: string; chat: string; autor?: string; accion: AccionFuera; tarea?: string; concedido?: boolean; clase?: string }

const ID = /^[A-Za-z0-9._:-]{1,64}$/
const TOPE = 256 * 1024

/** Campo a campo: lo que no es un id con su forma no llega al disco (aunque un llamador lo pase por error). */
export function limpiarHecho(h: Partial<HechoFuera>): HechoFuera | null {
  if (!h || !ACCIONES.includes(h.accion as AccionFuera) || typeof h.canal !== 'string' || !ID.test(h.canal) || typeof h.chat !== 'string' || !ID.test(h.chat)) return null
  return {
    t: typeof h.t === 'number' && Number.isFinite(h.t) ? h.t : 0, canal: h.canal, chat: h.chat, accion: h.accion as AccionFuera,
    ...(typeof h.autor === 'string' && ID.test(h.autor) ? { autor: h.autor } : {}),
    ...(typeof h.tarea === 'string' && ID.test(h.tarea) ? { tarea: h.tarea } : {}),
    ...(typeof h.concedido === 'boolean' ? { concedido: h.concedido } : {}),
    ...(typeof h.clase === 'string' && ID.test(h.clase) ? { clase: h.clase } : {}),
  }
}

export class Rastro {
  constructor(private readonly d: { fichero: string | null; alApuntar?: (h: HechoFuera) => void; ahora?: () => number }) {}

  apuntar(h: Omit<HechoFuera, 't'>): void {
    const x = limpiarHecho({ ...h, t: (this.d.ahora ?? Date.now)() })
    if (!x) return
    if (this.d.fichero) {
      try {
        mkdirSync(dirname(this.d.fichero), { recursive: true })
        if (existsSync(this.d.fichero) && statSync(this.d.fichero).size > TOPE) renameSync(this.d.fichero, `${this.d.fichero}.1`)
        appendFileSync(this.d.fichero, `${JSON.stringify(x)}\n`, { mode: 0o600 })
      } catch { /* el rastro no manda: si el disco falla, lo hecho sigue hecho */ }
    }
    try { this.d.alApuntar?.(x) } catch { /* la organización tampoco */ }
  }

  leer(): HechoFuera[] {
    if (!this.d.fichero || !existsSync(this.d.fichero)) return []
    const out: HechoFuera[] = []
    for (const l of readFileSync(this.d.fichero, 'utf8').split('\n')) {
      if (!l.trim()) continue
      try { const h = limpiarHecho(JSON.parse(l)); if (h) out.push(h) } catch { /* una línea rota no tumba las demás */ }
    }
    return out
  }
}
