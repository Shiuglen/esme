// Las últimas lecturas de tu plan, en un fichero de Esme: solo porcentajes y horas, nunca nada de tu sesión.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fundir, lecturaValida, type Lectura } from './ventanas'

export class RegistroVentanas {
  constructor(private readonly fichero: string) {}

  leer(): Record<string, Lectura> {
    if (!existsSync(this.fichero)) return {}
    try {
      const d: unknown = JSON.parse(readFileSync(this.fichero, 'utf8'))
      if (!d || typeof d !== 'object' || Array.isArray(d)) return {}
      const fuera: Record<string, Lectura> = {}
      for (const [id, v] of Object.entries(d as Record<string, unknown>)) { const l = lecturaValida(v); if (l && /^[a-z0-9:-]{1,40}$/.test(id)) fuera[id] = l }
      return fuera
    } catch { return {} }   // un fichero roto solo hace que no se sepa lo que queda
  }

  /** Junta la lectura con lo que ya se sabía de ese proveedor y lo guarda. Devuelve lo que queda guardado. */
  anotar(proveedor: string, lectura: Lectura): Lectura {
    const todo = this.leer()
    todo[proveedor] = fundir(todo[proveedor], lectura)
    mkdirSync(dirname(this.fichero), { recursive: true })
    const tmp = `${this.fichero}.tmp`
    writeFileSync(tmp, JSON.stringify(todo), { mode: 0o600 })
    renameSync(tmp, this.fichero)
    return todo[proveedor]
  }
}
