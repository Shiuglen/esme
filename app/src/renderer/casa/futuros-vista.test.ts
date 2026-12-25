import { describe, expect, it } from 'vitest'
import type { Futuros } from '../../main/taller/futuros'
import type { TareaTaller } from '../lib/bridge'
import { diferenciasDe, escalonDe, vistaDeFuturos } from './futuros-vista'

const AHORA = 1_800_000_000_000, MIN = 60_000
const COPIA = { id: 'c', ruta: '/copias/c', rama: null, base: 'x', repo: null, destino: '/home/ana/web' }
const t = (x: Partial<TareaTaller> & { id: string }): TareaTaller => ({
  titulo: 'Página de precios', texto: 'x', motor: 'claude', motorNombre: 'Claude Code', carpeta: '/home/ana/web', estado: 'lista', copia: COPIA, inicio: AHORA - 10 * MIN, turnos: 1,
  herramientas: 0, cambios: null, uso: { entrada: 0, salida: 0, pensamiento: 0 }, permiso: null, actividad: [], opciones: [], modelo: null, actividadMs: 0, arena: 'futuros:a', ...x,
}) as TareaTaller
const cambios = (...rutas: string[]) => ({ ficheros: rutas.length, mas: rutas.length * 10, menos: rutas.length, lista: rutas.map((ruta) => ({ ruta, mas: 10, menos: 1, binario: false })) })

const CLAUDE = t({ id: 'c', fin: AHORA - 3 * MIN, recibo: { estado: 'verificado', frase: 'Pasó «npm test».', prueba: 'npm test' } as TareaTaller['recibo'], cambios: cambios('src/precios.tsx', 'src/plan.ts', 'src/precios.test.ts') })
const GEMINI = t({ id: 'g', motor: 'gemini', motorNombre: 'Gemini CLI', fin: AHORA - 2 * MIN, cambios: cambios('src/precios.tsx', 'src/estilos.css') })
const QWEN = t({ id: 'q', motor: 'qwen-code', motorNombre: 'Qwen Code', estado: 'trabajando' })

describe('escalonDe: la misma escalera que el Taller', () => {
  it('comprobada, lista, trabajando, apartada, falla y no terminó', () => {
    expect(escalonDe(CLAUDE)).toBe('comprobada')
    expect(escalonDe(GEMINI)).toBe('lista')
    expect(escalonDe(QWEN)).toBe('trabajando')
    expect(escalonDe(t({ id: 'x', estado: 'parada', apartada: true }))).toBe('apartada')
    expect(escalonDe(t({ id: 'x', recibo: { estado: 'falla', frase: 'x', prueba: 'npm test' } as TareaTaller['recibo'] }))).toBe('falla')
    expect(escalonDe(t({ id: 'x', estado: 'error' }))).toBe('no-termino')
  })
})

describe('vistaDeFuturos', () => {
  it('sin el Taller: arriba la que pasó la comprobación, y cada una dice qué pasa si te quedas con ella', () => {
    const v = vistaDeFuturos('futuros:a', [GEMINI, QWEN, CLAUDE], null, AHORA)!
    expect(v.columnas.map((c) => [c.ia.nombre, c.escalon, c.arriba])).toEqual([['Claude', 'comprobada', true], ['Gemini', 'lista', false], ['Qwen', 'trabajando', false]])
    expect(v.columnas[0].consecuencia).toBe('Se aplica a web (3 ficheros) y las otras 2 se descartan; se puede deshacer.')
    expect(v.columnas[2]).toMatchObject({ puede: false, consecuencia: 'Espera a que termine.' })
    expect(v.frase).toBe('Arriba, Claude: es la única que pasó la comprobación. Una sigue trabajando.')
    expect(v.decidido).toBe(false)
  })
  it('marca los ficheros que solo tocó una', () => {
    const v = vistaDeFuturos('futuros:a', [CLAUDE, GEMINI], null, AHORA)!
    expect(v.columnas[0].ficheros.map((f) => [f.ruta, f.solo])).toEqual([['src/precios.tsx', false], ['src/plan.ts', true], ['src/precios.test.ts', true]])
  })
  it('con el Taller, manda su orden, su coste y su frase', () => {
    const estado: Futuros = { arena: 'futuros:a', arriba: 'g', decidido: true, coste: 0.1, peso: 0, frase: 'Arriba, Gemini.', futuros: [
      { tarea: 'g', motor: 'gemini', motorNombre: 'Gemini CLI', modelo: null, quien: 'Gemini CLI', escalon: 'comprobada', estado: 'lista', coste: 0.02, peso: 0, ms: 5 * MIN, ficheros: 2, arriba: true },
      { tarea: 'c', motor: 'claude', motorNombre: 'Claude Code', modelo: null, quien: 'Claude Code', escalon: 'comprobada', estado: 'lista', coste: 0.08, peso: 0, ms: 7 * MIN, ficheros: 3, arriba: false },
    ] }
    const v = vistaDeFuturos('futuros:a', [CLAUDE, GEMINI], estado, AHORA)!
    expect(v.columnas.map((c) => [c.tarea, c.arriba, c.coste])).toEqual([['g', true, 0.02], ['c', false, 0.08]])
    expect(v.frase).toBe('Arriba, Gemini.')
    expect(v.diferencias.at(-1)).toBe('Gemini fue la más rápida (5 min) y la más barata (0,02 $).')
  })
  it('el modelo se lee sin el proveedor, que ya nombra la columna', () => {
    const esme = t({ id: 'e', motor: 'esme', motorNombre: 'Esme', modelo: 'Qwen3 Coder (gratis) · OpenRouter' })
    const v = vistaDeFuturos('futuros:a', [CLAUDE, esme, t({ id: 's', modelo: 'claude-sonnet-4-5' })], null, AHORA)!
    expect(v.columnas.find((c) => c.tarea === 'e')!.modelo).toBe('Qwen3 Coder (gratis)')
    expect(v.columnas.find((c) => c.tarea === 's')!.modelo).toBe('Claude Sonnet 4.5')
  })
  it('una arena que ya no existe no se pinta', () => {
    expect(vistaDeFuturos('futuros:otra', [CLAUDE], null, AHORA)).toBeNull()
  })
})

describe('diferenciasDe', () => {
  it('lo que tocaron todas y lo que solo tocó una', () => {
    const v = vistaDeFuturos('futuros:a', [CLAUDE, GEMINI], null, AHORA)!
    expect(v.diferencias.slice(0, 2)).toEqual(['Las dos tocaron src/precios.tsx.', 'Solo una lo cambió: Claude, src/plan.ts y src/precios.test.ts; Gemini, src/estilos.css.'])
  })
  it('caminos distintos si no comparten ningún fichero', () => {
    const v = vistaDeFuturos('futuros:a', [CLAUDE, t({ id: 'g', motor: 'gemini', motorNombre: 'Gemini CLI', cambios: cambios('otra/cosa.ts') })], null, AHORA)!
    expect(diferenciasDe(v.columnas)[0]).toBe('No tocaron ningún fichero en común: son caminos distintos.')
  })
})
