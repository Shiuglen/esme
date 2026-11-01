import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { AlmacenLienzos } from './lienzos'

const nuevo = () => { const dir = mkdtempSync(join(tmpdir(), 'lienzos-')); return { dir, a: new AlmacenLienzos(dir) } }

describe('el lienzo de cada plantilla vive en disco, en la carpeta de datos de la app', () => {
  it('se guarda y se lee por plantilla, como un .canvas con sus rechazadas al lado', () => {
    const { dir, a } = nuevo()
    a.guardar('esme.casa.lienzo', '{"nodes":[],"edges":[]}', '["a|b"]')
    expect(a.leer('esme.casa.lienzo')).toEqual({ canvas: '{"nodes":[],"edges":[]}', rechazadas: '["a|b"]' })
    expect(readdirSync(dir).sort()).toEqual(['esme.casa.lienzo.canvas', 'esme.casa.lienzo.rechazadas.json'])
    expect(a.leer('esme.casa.despacho')).toEqual({ canvas: null, rechazadas: null })
  })
  it('la escritura es atómica: no deja ficheros a medias ni temporales', () => {
    const { dir, a } = nuevo()
    for (let i = 0; i < 5; i++) a.guardar('esme.casa.lienzo', `{"nodes":[],"edges":[],"n":${i}}`, '[]')
    expect(readdirSync(dir).filter((f) => f.includes('.tmp'))).toEqual([])
    expect(a.leer('esme.casa.lienzo').canvas).toContain('"n":4')
  })
  it('apartar un lienzo roto lo guarda con otro nombre (nada se pierde) y la próxima lectura sale en blanco', () => {
    const { dir, a } = nuevo()
    writeFileSync(join(dir, 'esme.casa.lienzo.canvas'), '{roto')
    const r = a.apartar('esme.casa.lienzo', 1700000000000)
    expect(r).toBe(join(dir, 'esme.casa.lienzo.roto-1700000000000.canvas'))
    expect(readFileSync(r!, 'utf8')).toBe('{roto')
    expect(a.leer('esme.casa.lienzo').canvas).toBeNull()
    expect(a.apartar('esme.casa.despacho')).toBeNull()
  })
  it('solo nombres de plantilla de verdad (nada de rutas) y un tope de tamaño', () => {
    const { a } = nuevo()
    for (const mal of ['../fuera', 'a/b', 'sinpunto', '', 'esme.casa.lienzo/..', 'Esme.Casa']) expect(() => a.guardar(mal, '{}', '[]'), mal).toThrow(/plantilla/)
    expect(() => a.leer('../x')).toThrow(/plantilla/)
    expect(() => a.guardar('esme.casa.lienzo', 'x'.repeat(8 * 1024 * 1024 + 1), '[]')).toThrow(/grande/)
  })
})
