import { describe, expect, it } from 'vitest'
import { llamadasDePasos, vigilarBucle, type Llamada } from './bucle'

const l = (herramienta: string, entrada: Record<string, unknown> = {}, error = false): Llamada => ({ herramienta, entrada, error })
const veces = (n: number, x: Llamada) => Array.from({ length: n }, () => x)

describe('el vigía de bucles: avisa antes, para después (Qwen Code, Gemini CLI, Goose, Roo)', () => {
  it('la misma llamada seguida: nada a la 2.ª, aviso a la 3.ª, parada a la 5.ª', () => {
    const leer = l('leer', { ruta: 'a.ts' })
    expect(vigilarBucle(veces(2, leer)).tipo).toBe('nada')
    expect(vigilarBucle(veces(3, leer))).toEqual({ tipo: 'aviso', motivo: 'repites la misma llamada (leer) 3 veces seguidas' })
    expect(vigilarBucle(veces(5, leer)).tipo).toBe('parar')
  })
  it('la firma es la herramienta Y su entrada: la misma herramienta con ficheros distintos no es un bucle', () => {
    expect(vigilarBucle(['a', 'b', 'c', 'd', 'e', 'f'].map((f) => l('leer', { ruta: `${f}.ts` }))).tipo).toBe('nada')
  })
  it('las claves en otro orden son la misma llamada', () => {
    expect(vigilarBucle([l('editar', { ruta: 'a', viejo: 'x' }), l('editar', { viejo: 'x', ruta: 'a' }), l('editar', { ruta: 'a', viejo: 'x' })]).tipo).toBe('aviso')
  })
  it('un ciclo (A-B-A-B…) repetido: aviso a las 3 vueltas, parada a las 5', () => {
    const ciclo = [l('leer', { ruta: 'a.ts' }), l('ejecutar', { orden: 'pnpm test' })]
    expect(vigilarBucle([...ciclo, ...ciclo]).tipo).toBe('nada')
    expect(vigilarBucle([...ciclo, ...ciclo, ...ciclo])).toEqual({ tipo: 'aviso', motivo: 'repites el mismo ciclo de 2 llamadas (leer → ejecutar) 3 veces' })
    expect(vigilarBucle(Array.from({ length: 5 }, () => ciclo).flat()).tipo).toBe('parar')
  })
  it('inspeccionar sin avanzar (git status, ls…) sin editar nada: aviso a la 6.ª, parada a la 8.ª; una edición lo reinicia', () => {
    const mirar = ['git status', 'git diff', 'ls', 'git log --oneline -5', 'pwd', 'git status --short', 'ls -la', 'git diff --stat'].map((orden) => l('ejecutar', { orden }))
    expect(vigilarBucle(mirar.slice(0, 5)).tipo).toBe('nada')
    expect(vigilarBucle(mirar.slice(0, 6))).toEqual({ tipo: 'aviso', motivo: 'llevas 6 órdenes de solo mirar (git status, ls…) sin cambiar nada' })
    expect(vigilarBucle(mirar).tipo).toBe('parar')
    expect(vigilarBucle([...mirar.slice(0, 5), l('editar', { ruta: 'a.ts' }), ...mirar.slice(0, 5)]).tipo).toBe('nada')
  })
  it('errores de validación seguidos en la misma herramienta: aviso a los 2, parada a los 3', () => {
    expect(vigilarBucle([l('editar', { a: 1 }, true), l('editar', { a: 2 }, true)])).toEqual({ tipo: 'aviso', motivo: 'la herramienta editar ha fallado 2 veces seguidas' })
    expect(vigilarBucle([l('editar', { a: 1 }, true), l('editar', { a: 2 }, true), l('editar', { a: 3 }, true)]).tipo).toBe('parar')
    expect(vigilarBucle([l('editar', { a: 1 }, true), l('leer', { ruta: 'x' }), l('editar', { a: 2 }, true)]).tipo).toBe('nada')
  })
  it('un ciclo de 3 también cuenta (hasta 5 llamadas por vuelta)', () => {
    const c3 = [l('leer', { ruta: 'a.ts' }), l('editar', { ruta: 'a.ts' }), l('ejecutar', { orden: 'pnpm test' })]
    expect(vigilarBucle([...c3, ...c3, ...c3])).toEqual({ tipo: 'aviso', motivo: 'repites el mismo ciclo de 3 llamadas (leer → editar → ejecutar) 3 veces' })
    const c5 = ['a', 'b', 'c', 'd', 'e'].map((r) => l('leer', { ruta: r }))
    expect(vigilarBucle([...c5, ...c5, ...c5]).tipo).toBe('aviso')
  })
  it('los fallos cuentan por herramienta: errores alternos en herramientas distintas no son una racha', () => {
    expect(vigilarBucle([l('editar', { a: 1 }, true), l('leer', { r: 1 }, true), l('editar', { a: 2 }, true)]).tipo).toBe('nada')
  })
  it('sin llamadas no hay nada que vigilar (y no se rompe)', () => {
    expect(vigilarBucle([])).toEqual({ tipo: 'nada' })
  })
  it('las llamadas salen de los pasos del AI SDK (lo que ya pasó, sin carreras con el flujo); un error marca la suya', () => {
    const steps = [
      { content: [{ type: 'text', text: 'miro' }, { type: 'tool-call', toolCallId: 'a', toolName: 'leer', input: { ruta: 'a.ts' } }, { type: 'tool-result', toolCallId: 'a', toolName: 'leer', output: 'x' }] },
      { content: [{ type: 'tool-call', toolCallId: 'b', toolName: 'editar', input: { ruta: 'a.ts' } }, { type: 'tool-call', toolCallId: 'c', toolName: 'leer', input: { ruta: 'b.ts' } },
        { type: 'tool-error', toolCallId: 'b', toolName: 'editar', error: 'no casa' }, { type: 'tool-result', toolCallId: 'c', toolName: 'leer', output: 'y' }] },
    ]
    expect(llamadasDePasos(steps)).toEqual([
      { herramienta: 'leer', entrada: { ruta: 'a.ts' } },
      { herramienta: 'editar', entrada: { ruta: 'a.ts' }, error: true },
      { herramienta: 'leer', entrada: { ruta: 'b.ts' } },
    ])
    expect(llamadasDePasos([])).toEqual([])
  })
})
