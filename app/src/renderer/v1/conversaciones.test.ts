import { describe, expect, it } from 'vitest'
import type { TareaTaller } from '../lib/bridge'
import { AUTOMATICO, conversacionesDe, esConversacion, motorDeEleccion, opcionesProveedor, proveedorGuardado, saludo } from './conversaciones'

// P0-1 (operador, 9-nov): Esme abre conversando. Cada conversación es una tarea del Taller; el lateral las lista por días.
const t = (id: string, o: Partial<TareaTaller> = {}): TareaTaller => ({
  id, titulo: `Tarea ${id}`, texto: 'hola', motor: 'claude-code', motorNombre: 'Claude Code', carpeta: null, estado: 'lista',
  copia: null, inicio: 0, turnos: 1, ...o,
} as TareaTaller)

// 9-nov-2026 a las 16:00, hora local
const AHORA = new Date(2026, 10, 9, 16, 0).getTime()
const H = 3_600_000

describe('qué es una conversación', () => {
  it('lo que tú empezaste; no las piezas internas de una arena, un parlamento o el consejo', () => {
    expect(esConversacion(t('a'))).toBe(true)
    expect(esConversacion(t('b', { arena: 'x' }))).toBe(false)
    expect(esConversacion(t('c', { rol: 'revisor' }))).toBe(false)
    expect(esConversacion(t('d', { etiquetas: ['consejo'] }))).toBe(false)
    expect(esConversacion(t('e', { etiquetas: ['facturas'] }))).toBe(true)
  })
  it('un relevo es la misma conversación: se ve una vez, en la tarea que siguió', () => {
    const l = conversacionesDe([t('a', { relevoA: 'b', inicio: AHORA - H }), t('b', { relevoDe: 'a', inicio: AHORA - H / 2 })], AHORA)
    expect(l.flatMap((g) => g.conversaciones.map((c) => c.id))).toEqual(['b'])
  })
})

describe('la lista del lateral', () => {
  it('por días: hoy, ayer, esta semana y antes; dentro, lo último primero', () => {
    const l = conversacionesDe([
      t('vieja', { inicio: AHORA - 30 * 24 * H }),
      t('ayer', { inicio: AHORA - 20 * H }),   // 8-nov a las 20:00
      t('hoy1', { inicio: AHORA - 5 * H }),
      t('hoy2', { inicio: AHORA - 6 * H, fin: AHORA - H }),   // empezó antes, pero acabó después: va primero
      t('semana', { inicio: AHORA - 4 * 24 * H }),
    ], AHORA)
    expect(l.map((g) => [g.titulo, g.conversaciones.map((c) => c.id)])).toEqual([
      ['Hoy', ['hoy2', 'hoy1']], ['Ayer', ['ayer']], ['Esta semana', ['semana']], ['Antes', ['vieja']],
    ])
  })
  it('ayer es el día de calendario anterior, no «hace menos de 24 h»', () => {
    const madrugada = new Date(2026, 10, 9, 1, 0).getTime()
    const l = conversacionesDe([t('anoche', { inicio: madrugada - 2 * H })], madrugada)   // 8-nov a las 23:00
    expect(l[0].titulo).toBe('Ayer')
  })
  it('cada fila dice si te necesita o si trabaja', () => {
    const l = conversacionesDe([
      t('permiso', { estado: 'esperando', inicio: AHORA - 1 }),
      t('fallo', { estado: 'error', inicio: AHORA - 2 }),
      t('revisar', { estado: 'lista', copia: { id: 'c', ruta: '/c', rama: null, base: 'b', repo: null, destino: '/home/ana/despacho' }, cambios: { ficheros: 2, mas: 3, menos: 1, lista: [] }, inicio: AHORA - 3 } as Partial<TareaTaller>),
      t('nueva', { estado: 'lista', copia: { id: 'n', ruta: '/n', rama: null, base: 'b', repo: null, destino: null }, cambios: { ficheros: 2, mas: 3, menos: 1, lista: [] }, inicio: AHORA - 3 } as Partial<TareaTaller>),
      t('aplicada', { estado: 'lista', cambios: { ficheros: 2, mas: 3, menos: 1, lista: [] }, aplicada: { cuando: AHORA - 4, modo: 'carpeta', ficheros: 2 }, inicio: AHORA - 5 } as Partial<TareaTaller>),
      t('trabaja', { estado: 'trabajando', inicio: AHORA - 6 }),
      t('prepara', { estado: 'preparando', inicio: AHORA - 7 }),
      t('quieta', { estado: 'parada', inicio: AHORA - 8 }),
    ], AHORA)
    expect(Object.fromEntries(l[0].conversaciones.map((c) => [c.id, c.estado]))).toEqual({
      permiso: 'te-necesita', fallo: 'te-necesita', revisar: 'te-necesita', nueva: null, aplicada: null, trabaja: 'trabajando', prepara: 'trabajando', quieta: null,
    })
  })
  it('un fallo que otro proveedor ya siguió no te necesita', () => {
    const l = conversacionesDe([t('a', { estado: 'error', relevoA: 'b', inicio: AHORA - 2 }), t('b', { relevoDe: 'a', inicio: AHORA - 1 })], AHORA)
    expect(l[0].conversaciones).toEqual([expect.objectContaining({ id: 'b', estado: null })])
  })
  it('se corta en las más recientes; los grupos vacíos no salen', () => {
    const muchas = Array.from({ length: 50 }, (_, i) => t(`x${i}`, { inicio: AHORA - i * 1000 }))
    const l = conversacionesDe(muchas, AHORA, 10)
    expect(l).toHaveLength(1)
    expect(l[0].conversaciones.map((c) => c.id)).toEqual(Array.from({ length: 10 }, (_, i) => `x${i}`))
    expect(conversacionesDe([], AHORA)).toEqual([])
  })
})

describe('el saludo de la puerta', () => {
  it('días por la mañana, tardes después de comer, noches desde las nueve', () => {
    const a = (h: number) => saludo(new Date(2026, 10, 9, h, 30))
    expect([a(6), a(13), a(14), a(20), a(21), a(2)]).toEqual(['Buenos días', 'Buenos días', 'Buenas tardes', 'Buenas tardes', 'Buenas noches', 'Buenas noches'])
  })
})

describe('el proveedor junto a la caja', () => {
  const motores = [
    { id: 'esme', nombre: 'Esme', instalado: true },
    { id: 'claude-code', nombre: 'Claude Code', instalado: true },
    { id: 'gemini', nombre: 'Gemini CLI', instalado: true },
    { id: 'codex', nombre: 'Codex', instalado: false },
    { id: 'opencode', nombre: 'OpenCode', instalado: true },
  ]
  it('primero «Automático» (tu suscripción primero) y luego cada proveedor que tienes; nunca un programa', () => {
    const o = opcionesProveedor(motores)
    expect(o.map((x) => x.etiqueta)).toEqual(['Automático', 'Claude · tu suscripción', 'Gemini · tu cuenta', 'Tus claves'])
    expect(o[0]).toMatchObject({ id: AUTOMATICO, detalle: expect.stringMatching(/suscripción primero/) })
    expect(o.map((x) => x.id)).toEqual([AUTOMATICO, 'claude-code', 'gemini', 'esme'])
  })
  it('sin proveedores, solo «Automático»: la caja sigue funcionando y el Taller dice qué falta', () => {
    expect(opcionesProveedor([]).map((x) => x.id)).toEqual([AUTOMATICO])
  })
  it('lo que se elige llega al Taller como motor; «Automático» deja que decida el Taller', () => {
    expect(motorDeEleccion(AUTOMATICO)).toBeUndefined()
    expect(motorDeEleccion('gemini')).toBe('gemini')
  })
  it('lo guardado vale solo si ese proveedor sigue estando', () => {
    const o = opcionesProveedor(motores)
    expect(proveedorGuardado('gemini', o)).toBe('gemini')
    expect(proveedorGuardado('codex', o)).toBe(AUTOMATICO)
    expect(proveedorGuardado(null, o)).toBe(AUTOMATICO)
  })
})
