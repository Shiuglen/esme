import { describe, expect, it } from 'vitest'
import { clasificar, fallosDeSalida } from './fallos'

describe('fallosDeSalida', () => {
  it('vitest, jest, pytest, go y cargo', () => {
    const t = [
      '\x1b[31m FAIL \x1b[39m src/suma.test.ts > suma > resta bien',
      ' FAIL  src/suma.test.ts > suma > resta bien',   // repetido en el resumen: una vez
      '  ● grupo › caso roto',
      'FAILED tests/test_x.py::test_y - AssertionError: 1 != 2',
      'ERROR tests/test_z.py::test_w',
      '--- FAIL: TestAlgo (0.00s)',
      'test modulo::caso ... FAILED',
      ' ✓ src/bien.test.ts > pasa',
    ].join('\n')
    expect(fallosDeSalida(t)).toEqual([
      '--- FAIL: TestAlgo', 'grupo › caso roto', 'modulo::caso', 'src/suma.test.ts > suma > resta bien', 'tests/test_x.py::test_y', 'tests/test_z.py::test_w',
    ].sort())
  })
  it('sin fallos, nada', () => {
    expect(fallosDeSalida(' ✓ todo bien\n Test Files  3 passed (3)')).toEqual([])
  })
})

describe('clasificar', () => {
  const ok = { ok: true as const, fallos: [] }
  it('pasa en la base y falla en la cabeza: la PR lo rompe', () => {
    const c = clasificar(ok, { ok: false, fallos: ['a > x'] })
    expect(c).toEqual({ veredicto: 'rompe', rompe: ['a > x'], arregla: [], yaRoto: [] })
  })
  it('sin nombres, rompe «la comprobación» entera', () => {
    expect(clasificar(ok, { ok: false, fallos: [] }).rompe).toEqual(['la comprobación entera'])
  })
  it('falla en la base y pasa en la cabeza: lo arregla', () => {
    expect(clasificar({ ok: false, fallos: ['a'] }, ok)).toEqual({ veredicto: 'arregla', rompe: [], arregla: ['a'], yaRoto: [] })
  })
  it('falla en las dos: separa lo que ya estaba roto de lo nuevo', () => {
    const c = clasificar({ ok: false, fallos: ['viejo', 'arreglado'] }, { ok: false, fallos: ['viejo', 'nuevo'] })
    expect(c).toEqual({ veredicto: 'rompe', rompe: ['nuevo'], arregla: ['arreglado'], yaRoto: ['viejo'] })
    expect(clasificar({ ok: false, fallos: ['v'] }, { ok: false, fallos: ['v'] }).veredicto).toBe('ya-rota')
  })
  it('falla en las dos sin nombres: ya estaba rota, no se culpa a la PR', () => {
    expect(clasificar({ ok: false, fallos: [] }, { ok: false, fallos: [] })).toEqual({ veredicto: 'ya-rota', rompe: [], arregla: [], yaRoto: ['la comprobación entera'] })
  })
  it('pasa en las dos: limpia', () => {
    expect(clasificar(ok, ok).veredicto).toBe('limpia')
  })
  it('si una no se pudo correr, no se sabe', () => {
    expect(clasificar({ ok: null, fallos: [] }, ok).veredicto).toBe('sin-saber')
    expect(clasificar(ok, { ok: null, fallos: [] }).veredicto).toBe('sin-saber')
  })
})
