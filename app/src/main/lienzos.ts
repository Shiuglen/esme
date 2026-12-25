// El lienzo de cada plantilla, en disco (spec 2026-10-31-lienzo, fase 3): `<datos de Esme>/lienzos/<plantilla>.canvas`
// (JSON Canvas, el mismo que se exporta) y, al lado, las sugerencias que dijiste que no. La escritura es atómica (un
// temporal y un rename en la misma carpeta: o está el fichero viejo o el nuevo, nunca medio). Un lienzo roto no se pisa:
// se aparta con otro nombre y la ventana abre en blanco y lo dice.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, ipcMain } from 'electron'

const PLANTILLA = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/
const TOPE = 8 * 1024 * 1024

export class AlmacenLienzos {
  constructor(private readonly dir: string) {}
  private ruta(plantilla: string, fin: string) {
    if (typeof plantilla !== 'string' || !PLANTILLA.test(plantilla)) throw new Error('Esa no es una plantilla (esme.<autor>.<nombre>).')
    return join(this.dir, `${plantilla}${fin}`)
  }
  private leerSiHay(f: string) { return existsSync(f) ? readFileSync(f, 'utf8') : null }
  private escribir(f: string, texto: string) {
    mkdirSync(this.dir, { recursive: true })
    const tmp = `${f}.${process.pid}.${Date.now()}.tmp`
    writeFileSync(tmp, texto, { mode: 0o600 })
    renameSync(tmp, f)
  }
  leer(plantilla: string) {
    return { canvas: this.leerSiHay(this.ruta(plantilla, '.canvas')), rechazadas: this.leerSiHay(this.ruta(plantilla, '.rechazadas.json')) }
  }
  guardar(plantilla: string, canvas: string, rechazadas: string) {
    const f = this.ruta(plantilla, '.canvas'), r = this.ruta(plantilla, '.rechazadas.json')
    if (typeof canvas !== 'string' || typeof rechazadas !== 'string') throw new Error('Datos no válidos.')
    if (canvas.length > TOPE || rechazadas.length > TOPE) throw new Error('La pizarra es demasiado grande para guardarla (más de 8 MiB).')
    this.escribir(f, canvas)
    this.escribir(r, rechazadas)
  }
  /** Aparta el lienzo de una plantilla (porque está roto) con otro nombre; devuelve dónde quedó, o null si no había. */
  apartar(plantilla: string, ahora = Date.now()): string | null {
    const f = this.ruta(plantilla, '.canvas')
    if (!existsSync(f)) return null
    const destino = this.ruta(plantilla, `.roto-${ahora}.canvas`)
    renameSync(f, destino)
    return destino
  }
}

export function registerLienzos() {
  const a = new AlmacenLienzos(join(app.getPath('userData'), 'lienzos'))
  const responde = <T extends object>(f: () => T) => { try { return { ok: true as const, ...f() } } catch (e) { return { ok: false as const, error: e instanceof Error ? e.message : String(e) } } }
  ipcMain.handle('lienzo:leer', (_e, p: unknown) => responde(() => a.leer(p as string)))
  ipcMain.handle('lienzo:guardar', (_e, p: unknown, canvas: unknown, rechazadas: unknown) => responde(() => { a.guardar(p as string, canvas as string, rechazadas as string); return {} }))
  ipcMain.handle('lienzo:apartar', (_e, p: unknown) => responde(() => ({ ruta: a.apartar(p as string) })))
}
