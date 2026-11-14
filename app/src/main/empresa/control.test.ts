import { describe, it, expect } from 'vitest'
import { comprobarAntesDeLanzar, comprobarSalida, familia, permisoDeHerramienta, proveedorDeMotor, type Contexto } from './control'
import { lanzamientoDe } from './gancho'
import { leerPolitica, type Politica } from './politica'
import type { HechoAuditoria } from './auditoria'

const pol = (extra: object): Politica => {
  const r = leerPolitica({ formato: 'esme-politica/1', organizacion: { id: 'acme', nombre: 'Acme' }, version: 1, ...extra })
  if (!r.ok) throw new Error(r.motivo)
  return r.politica
}
const contexto = (p: Politica | null, o: { gasto?: { dia: number; mes: number }; danada?: string; locales?: string[] } = {}) => {
  const anotado: HechoAuditoria[] = []
  const ctx: Contexto = { politica: () => p, danada: () => o.danada ?? null, gasto: () => o.gasto ?? { dia: 0, mes: 0 }, rutas: { casa: '/home/ana' },
    auditar: (h) => anotado.push(h), local: (id) => (o.locales ?? []).includes(id) }
  return { ctx, anotado }
}

describe('de quién es cada IA', () => {
  it('la familia une la suscripción y la clave del mismo proveedor', () => {
    expect(familia('claude')).toEqual(['claude', 'anthropic'])
    expect(familia('anthropic')).toEqual(['claude', 'anthropic'])
    expect(familia('clave:openai')).toEqual(['chatgpt', 'openai'])
    expect(familia('openrouter')).toEqual([])
  })
  it('un programa oficial habla con su proveedor y nunca es local', () => {
    expect(proveedorDeMotor('claude-code')).toMatchObject({ id: 'claude', local: false, alias: expect.arrayContaining(['anthropic', 'claude-code']) })
    expect(proveedorDeMotor('codex')).toMatchObject({ id: 'chatgpt', alias: expect.arrayContaining(['openai']) })
  })
  it('el motor propio, con el proveedor de su modelo; sin modelo aún, no se sabe (lo frena el enchufe)', () => {
    expect(proveedorDeMotor('esme', 'ollama/qwen3:8b', undefined, (id) => id === 'ollama')).toMatchObject({ id: 'ollama', local: true })
    expect(proveedorDeMotor('esme', null)).toBeNull()
  })
})

describe('comprobarAntesDeLanzar', () => {
  it('sin política, sí a todo y nada al registro', () => {
    const { ctx, anotado } = contexto(null)
    expect(comprobarAntesDeLanzar(ctx, { motor: 'claude-code', carpeta: '/x', esfuerzo: 'maximo' })).toEqual({ permitido: true, avisos: [] })
    expect(anotado).toEqual([])
  })
  it('un proveedor vetado no se lanza, y queda en el registro sin la ruta (solo su huella)', () => {
    const { ctx, anotado } = contexto(pol({ proveedores: { vetados: ['anthropic'] } }))
    const d = comprobarAntesDeLanzar(ctx, { motor: 'claude-code', carpeta: '/home/ana/web', esfuerzo: 'normal', origen: 'fuera' })
    expect(d).toMatchObject({ permitido: false, regla: 'proveedor-vetado', frase: 'Tu organización (Acme) no deja usar Claude.' })
    expect(anotado).toEqual([{ tipo: 'bloqueo', donde: 'tarea', regla: 'proveedor-vetado', proveedor: 'claude', esfuerzo: 'normal', carpeta: expect.stringMatching(/^[0-9a-f]{16}$/), origen: 'fuera' }])
    expect(JSON.stringify(anotado)).not.toContain('/home/ana')
  })
  it('en silencio solo pregunta: no llena el registro', () => {
    const { ctx, anotado } = contexto(pol({ proveedores: { vetados: ['claude'] } }))
    expect(comprobarAntesDeLanzar(ctx, { motor: 'claude-code', carpeta: null }, { silencio: true }).permitido).toBe(false)
    expect(anotado).toEqual([])
  })
  it('mira esfuerzo, carpeta, coste estimado y gasto', () => {
    const { ctx } = contexto(pol({ esfuerzoMaximo: 'normal', carpetas: { permitidas: ['~/trabajo'] }, gasto: { personaDia: 5, tarea: 1 } }), { gasto: { dia: 5, mes: 5 } })
    const r = (l: object, o?: object) => { const d = comprobarAntesDeLanzar(ctx, { motor: 'codex', carpeta: '/home/ana/trabajo/web', ...l }, o); return d.permitido ? null : d.regla }
    expect(r({ esfuerzo: 'maximo' })).toBe('esfuerzo-maximo')
    expect(r({ carpeta: '/tmp/x' })).toBe('carpeta-fuera-de-lista')
    expect(r({ costeEstimado: 3 })).toBe('gasto-tarea')
    expect(r({})).toBe('gasto-dia')
    expect(r({}, { sinGasto: true })).toBeNull()
  })
  it('el motor propio con un modelo vetado (por su proveedor o por el modelo) no se lanza', () => {
    const { ctx } = contexto(pol({ modelos: { vetados: ['openrouter/*'] } }))
    expect(comprobarAntesDeLanzar(ctx, { motor: 'esme', modelo: 'openrouter/qwen3-coder', carpeta: null })).toMatchObject({ permitido: false, regla: 'modelo-vetado' })
    expect(comprobarAntesDeLanzar(ctx, { motor: 'esme', modelo: 'groq/llama', carpeta: null }).permitido).toBe(true)
  })
  it('con la política dañada no se lanza nada', () => {
    const { ctx } = contexto(null, { danada: 'La política guardada no cuadra.' })
    expect(comprobarAntesDeLanzar(ctx, { motor: 'claude-code', carpeta: null })).toMatchObject({ permitido: false, regla: 'politica-danada' })
  })
  it('lo que sabe el Taller al crear se traduce bien: «default» es sin modelo', () => {
    const motor = { id: 'claude-code', nombre: 'Claude', comando: 'claude', args: [] }
    expect(lanzamientoDe({ motor, carpeta: '/x', config: { model: 'default', esfuerzo: 'a-fondo' }, origen: 'fuera' }))
      .toEqual({ motor: 'claude-code', motorNombre: 'Claude', modelo: null, esfuerzo: 'a-fondo', carpeta: '/x', origen: 'fuera' })
    expect(lanzamientoDe({ motor, carpeta: null, config: { model: 'haiku' }, relevoDe: 't1' })).toMatchObject({ modelo: 'haiku', relevoDe: 't1' })
  })
})

describe('comprobarSalida: lo que sale a un modelo fuera de una tarea', () => {
  it('«solo locales»: Ollama sí, OpenRouter no, con la frase y al registro', () => {
    const { ctx, anotado } = contexto(pol({ datos: { salida: 'locales' } }))
    expect(comprobarSalida(ctx, { proveedor: 'ollama', nombre: 'Ollama', modelo: 'qwen3', local: true })).toBeNull()
    expect(comprobarSalida(ctx, { proveedor: 'openrouter', nombre: 'OpenRouter', modelo: 'qwen3', local: false })).toContain('no deja que tu trabajo salga de este ordenador')
    expect(anotado).toEqual([{ tipo: 'bloqueo', donde: 'modelo', regla: 'datos-solo-locales', proveedor: 'openrouter', modelo: 'qwen3' }])
  })
  it('vetar «claude» veta también la clave de Anthropic', () => {
    const { ctx } = contexto(pol({ proveedores: { vetados: ['claude'] } }))
    expect(comprobarSalida(ctx, { proveedor: 'anthropic', local: false })).not.toBeNull()
  })
  it('pasado el tope de gasto (bloquear), no sale nada más', () => {
    const { ctx } = contexto(pol({ gasto: { personaMes: 50 } }), { gasto: { dia: 1, mes: 50 } })
    expect(comprobarSalida(ctx, { proveedor: 'openai', local: false })).toContain('Este mes ya llevas')
  })
})

describe('permisoDeHerramienta', () => {
  it('vetada: negar; «preguntar»: preguntar siempre; el resto, lo de siempre', () => {
    const { ctx } = contexto(pol({ herramientas: { vetadas: ['delete'], preguntar: ['execute'] } }))
    expect(permisoDeHerramienta(ctx, 'delete')).toBe('negar')
    expect(permisoDeHerramienta(ctx, 'execute')).toBe('preguntar')
    expect(permisoDeHerramienta(ctx, 'edit')).toBeNull()
    expect(permisoDeHerramienta(ctx, undefined)).toBeNull()
    expect(permisoDeHerramienta(contexto(null).ctx, 'delete')).toBeNull()
  })
})
