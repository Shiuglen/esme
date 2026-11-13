import { describe, expect, it } from 'vitest'
import type { Conexion, Tarjeta } from '../../main/conexiones/componer'
import type { TareaTaller } from '../lib/bridge'
import { tusIAs } from './tus-ias'

const AHORA = new Date(2026, 10, 13, 16, 0).getTime()
const H = 3_600_000
const t = (id: string, o: Partial<TareaTaller> = {}): TareaTaller => ({
  id, titulo: id, texto: '', motor: 'claude-code', motorNombre: 'Claude Code', carpeta: null, estado: 'lista', copia: null, inicio: 0, turnos: 1, ...o,
} as TareaTaller)
const con = (o: Partial<Conexion>): Conexion => ({ via: 'programa', forma: 'suscripcion', estado: 'lista', con: 'x', ...o } as Conexion)
const tarjeta = (id: string, nombre: string, conexiones: Conexion[]): Tarjeta => ({ id, nombre, conexiones, puertas: [], conectada: conexiones.some((c) => c.estado !== 'sin-conectar') })
const lectura = (usado: number) => ({ ventanas: [{ clase: '5h', usado, renueva: AHORA + 2 * H, agotada: false }], leido: AHORA, fuente: 'x' }) as Conexion['lectura']
const MOTORES = [{ id: 'claude-code', nombre: 'Claude Code', instalado: true }, { id: 'gemini', nombre: 'Gemini CLI', instalado: true }, { id: 'esme', nombre: 'Esme', instalado: true }]

describe('tus IAs, arriba y siempre a la vista', () => {
  it('con conexiones: una por proveedor conectado, con lo que le queda de su ventana', () => {
    const ias = tusIAs([
      tarjeta('claude', 'Claude', [con({ lectura: lectura(38) })]),
      tarjeta('chatgpt', 'ChatGPT', [con({ estado: 'sin-conectar' })]),
      tarjeta('clave:openrouter', 'OpenRouter', [con({ via: 'clave', forma: 'clave' })]),
    ], MOTORES, [], AHORA)
    expect(ias.map((x) => [x.id, x.etiqueta])).toEqual([['claude', 'Claude · tu suscripción'], ['clave:openrouter', 'OpenRouter · tu clave']])
    expect(ias[0].anillo).toMatchObject({ queda: 62, tono: 'normal' })
    expect(ias[1].anillo).toMatchObject({ queda: null, dicho: 'se paga por uso' })
  })
  it('una suscripción agotada lo dice en rojo; poco margen, en ámbar', () => {
    const [agotada, justa] = tusIAs([tarjeta('claude', 'Claude', [con({ estado: 'sin-cuota' })]), tarjeta('zai', 'Z.ai', [con({ lectura: lectura(85) })])], [], [], AHORA)
    expect(agotada.anillo).toMatchObject({ queda: 0, tono: 'peligro' })
    expect(justa.anillo).toMatchObject({ queda: 15, tono: 'atencion' })
  })
  it('con dos conexiones del mismo proveedor manda la del plan (la que tiene ventana), no la clave', () => {
    const [c] = tusIAs([tarjeta('claude', 'Claude', [con({ via: 'clave', forma: 'clave' }), con({ lectura: lectura(10) })])], [], [], AHORA)
    expect(c.etiqueta).toBe('Claude · tu suscripción')
    expect(c.anillo?.queda).toBe(90)
  })
  it('cuenta lo que cada una tiene entre manos y lo que te espera, por proveedor y nunca por programa', () => {
    const ias = tusIAs([tarjeta('claude', 'Claude', [con({})]), tarjeta('clave:openrouter', 'OpenRouter', [con({ via: 'clave', forma: 'clave' })])], MOTORES, [
      t('a', { estado: 'trabajando' }), t('b', { estado: 'preparando', motor: 'claude' }), t('c', { estado: 'esperando' }), t('d'),
      t('e', { estado: 'trabajando', motor: 'esme', modelo: 'Qwen3 Coder (gratis) · OpenRouter' }),
    ], AHORA)
    expect(ias.map((x) => [x.id, x.trabajando, x.teNecesita])).toEqual([['claude', 2, 1], ['clave:openrouter', 1, 0]])
  })
  it('sin conexiones (en el navegador) salen los proveedores que puedes elegir, sin anillo', () => {
    const ias = tusIAs([], MOTORES, [], AHORA)
    expect(ias.map((x) => [x.id, x.etiqueta, x.anillo])).toEqual([['claude', 'Claude · tu suscripción', null], ['gemini', 'Gemini · tu cuenta', null], ['claves', 'Tus claves', null]])
  })
  it('quien trabaja nunca se esconde: un agente con tarea en marcha sale aunque no sea una conexión', () => {
    const ias = tusIAs([tarjeta('claude', 'Claude', [con({})])], [], [t('a', { estado: 'trabajando', motor: 'opencode', motorNombre: 'OpenCode' })], AHORA)
    expect(ias.map((x) => [x.id, x.nombre, x.trabajando])).toEqual([['claude', 'Claude', 0], ['agente:opencode', 'OpenCode', 1]])
  })
  it('sin nada, nada', () => {
    expect(tusIAs([], [], [], AHORA)).toEqual([])
  })
})
