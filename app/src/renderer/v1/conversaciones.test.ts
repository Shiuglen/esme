import { describe, expect, it } from 'vitest'
import type { TareaTaller } from '../lib/bridge'
import { AUTOMATICO, esConversacion, motorDeEleccion, opcionesProveedor, proveedorGuardado, saludo } from './conversaciones'

// P0-1 (operador, 9-nov): Esme abre conversando. Cada conversación es una tarea del Taller; el lateral las lista por días.
const t = (id: string, o: Partial<TareaTaller> = {}): TareaTaller => ({
  id, titulo: `Tarea ${id}`, texto: 'hola', motor: 'claude-code', motorNombre: 'Claude Code', carpeta: null, estado: 'lista',
  copia: null, inicio: 0, turnos: 1, ...o,
} as TareaTaller)


describe('qué es una conversación', () => {
  it('lo que tú empezaste; no las piezas internas de una arena, un parlamento o el consejo', () => {
    expect(esConversacion(t('a'))).toBe(true)
    expect(esConversacion(t('b', { arena: 'x' }))).toBe(false)
    expect(esConversacion(t('c', { rol: 'revisor' }))).toBe(false)
    expect(esConversacion(t('d', { etiquetas: ['consejo'] }))).toBe(false)
    expect(esConversacion(t('e', { etiquetas: ['facturas'] }))).toBe(true)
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
    // cada uno sabe de qué proveedor es, para llevar su icono; «Automático» no es de nadie
    expect(o.map((x) => x.proveedor)).toEqual([undefined, 'claude', 'gemini', 'claves'])
    // y con qué forma de pago, para decir con cuántas de tus tareas acierta (v1/aciertos-caja.ts)
    expect(o.map((x) => x.forma)).toEqual([undefined, 'suscripcion', 'cuenta', 'clave'])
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
