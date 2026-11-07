// El almacén local de las plantillas del usuario (spec v1): las que salen de «Hacerla mía» o de «crear hablando», y las
// que la Tienda instalará en la fase 4. Viven en `<datos de Esme>/plantillas-usuario/<id>.json`, con escritura atómica.
// Detrás de la costura: la app guarda y lee JSON; quien valida es el renderer (las mismas reglas del oficio, el carácter
// y el lienzo). Un fichero roto no se pisa: se salta y se dice.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const ID = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/
const TOPE = 1024 * 1024

export class AlmacenPlantillas {
  constructor(private readonly dir: string) {}
  private ruta(id: string) {
    if (typeof id !== 'string' || !ID.test(id)) throw new Error('Ese no es un id de plantilla (esme.<autor>.<nombre>).')
    return join(this.dir, `${id}.json`)
  }
  lista(): { id: string; plantilla: unknown }[] {
    if (!existsSync(this.dir)) return []
    const out: { id: string; plantilla: unknown }[] = []
    for (const f of readdirSync(this.dir)) {
      if (!f.endsWith('.json')) continue
      try { out.push({ id: f.slice(0, -5), plantilla: JSON.parse(readFileSync(join(this.dir, f), 'utf8')) }) } catch { /* roto: se salta */ }
    }
    return out
  }
  guardar(id: string, plantilla: unknown) {
    const f = this.ruta(id), texto = JSON.stringify(plantilla)
    if (texto.length > TOPE) throw new Error('La plantilla es demasiado grande para guardarla.')
    mkdirSync(this.dir, { recursive: true })
    const tmp = `${f}.${process.pid}.${Date.now()}.tmp`
    writeFileSync(tmp, texto, { mode: 0o600 }); renameSync(tmp, f)
  }
  quitar(id: string) { const f = this.ruta(id); if (existsSync(f)) rmSync(f) }
}
