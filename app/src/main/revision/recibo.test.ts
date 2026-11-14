import { describe, expect, it } from 'vitest'
import { reciboDeRevision, type DatosRecibo } from './recibo'

const lado = (ok: boolean | null) => ({ orden: 'npm test', carpeta: '', ok, ms: 10, fallos: [] })
const base = (x: Partial<DatosRecibo> = {}): DatosRecibo => ({
  base: lado(true), cabeza: lado(false), clasificacion: { veredicto: 'rompe', rompe: ['a > b'], arregla: [], yaRoto: [] },
  validos: [{ fichero: 'x.ts', linea: 3, severidad: 'alta', problema: 'p', porque: '', sugerencia: '', revisores: ['GPT'], confianza: 'media' }],
  descartados: [{ fichero: 'x.ts', linea: 99, severidad: 'media', problema: 'q', porque: '', sugerencia: '', revisor: 'GPT', motivo: 'linea-fuera' }],
  indice: new Map([['x.ts', new Set([3])]]),
  revisores: [{ nombre: 'GPT', id: 'openai/gpt', laboratorio: 'openai', ok: true, hallazgos: 2, descartados: 1, fichas: { entrada: 100, salida: 20 } }],
  autor: 'anthropic', independiente: true, fichas: { entrada: 100, salida: 20 }, coste: 0.01, ms: 1000,
  diff: { ficheros: 1, mas: 1, menos: 1, truncado: false }, ...x,
})

describe('reciboDeRevision', () => {
  it('verificado: pruebas en los dos lados y hallazgos en líneas reales', () => {
    const r = reciboDeRevision(base())
    expect(r.estado).toBe('verificado')
    expect(r.frase).toContain('Rompe 1 prueba que pasaba en la base: a > b.')
    expect(r.frase).toContain('1 descartado por apuntar fuera del diff')
    expect(r.frase).toContain('de otro laboratorio')
    expect(r.hallazgos.porMotivo).toEqual({ 'fichero-fuera': 0, 'linea-fuera': 1 })
  })
  it('sin pruebas en un lado no es verificado', () => {
    expect(reciboDeRevision(base({ base: lado(null), clasificacion: { veredicto: 'sin-saber', rompe: [], arregla: [], yaRoto: [] } })).estado).toBe('sin-pruebas')
    expect(reciboDeRevision(base({ base: null, cabeza: null, notaPrueba: 'No se pidieron.' })).frase).toContain('No se pidieron.')
  })
  it('si ningún revisor respondió, falla', () => {
    expect(reciboDeRevision(base({ revisores: [{ nombre: 'GPT', id: 'o/g', laboratorio: 'openai', ok: false, error: '429', hallazgos: 0, descartados: 0, fichas: { entrada: 0, salida: 0 } }] })).estado).toBe('falla')
  })
  it('un superviviente fuera del diff nunca pasa por verificado', () => {
    expect(reciboDeRevision(base({ indice: new Map([['x.ts', new Set([4])]]) })).estado).toBe('falla')
  })
})
