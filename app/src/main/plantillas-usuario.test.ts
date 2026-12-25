import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { AlmacenPlantillas } from './plantillas-usuario'

const nuevo = () => { const dir = mkdtempSync(join(tmpdir(), 'pl-')); return { dir, a: new AlmacenPlantillas(dir) } }

describe('el almacén local de plantillas del usuario', () => {
  it('guarda y lista por id; quitar la borra', () => {
    const { a } = nuevo()
    a.guardar('esme.ana.obra', { id: 'esme.ana.obra', name: 'Obra' })
    expect(a.lista()).toEqual([{ id: 'esme.ana.obra', plantilla: { id: 'esme.ana.obra', name: 'Obra' } }])
    a.quitar('esme.ana.obra'); expect(a.lista()).toEqual([])
  })
  it('escritura atómica: sin temporales', () => {
    const { dir, a } = nuevo()
    for (let i = 0; i < 4; i++) a.guardar('esme.ana.obra', { n: i })
    expect(readdirSync(dir).filter((f) => f.includes('.tmp'))).toEqual([])
  })
  it('un fichero roto se salta, no rompe la lista', () => {
    const { dir, a } = nuevo(); a.guardar('esme.ana.buena', { ok: 1 }); writeFileSync(join(dir, 'esme.ana.rota.json'), '{roto')
    expect(a.lista().map((x) => x.id)).toEqual(['esme.ana.buena'])
  })
  it('solo ids de plantilla (nada de rutas) y tope de tamaño', () => {
    const { a } = nuevo()
    for (const mal of ['../x', 'a/b', 'sinpunto', '']) expect(() => a.guardar(mal, {}), mal).toThrow(/id/)
    expect(() => a.guardar('esme.ana.grande', { x: 'y'.repeat(1024 * 1024 + 1) })).toThrow(/grande/)
  })
  it('persiste tras reabrir: una instancia nueva sobre la misma carpeta lee lo guardado', () => {
    const { dir } = nuevo()
    new AlmacenPlantillas(dir).guardar('esme.ana.obra', { id: 'esme.ana.obra', name: 'Obra' })
    // «cerrar y reabrir»: otra instancia, misma carpeta en disco
    expect(new AlmacenPlantillas(dir).lista()).toEqual([{ id: 'esme.ana.obra', plantilla: { id: 'esme.ana.obra', name: 'Obra' } }])
  })
})
