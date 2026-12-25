import { spawn, type SpawnOptions } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { armarArgumentos, capacidadDePrograma, ejecutarPrograma, entornoMinimo, esquemaDePrograma, validarManifiesto, type Spawn } from './programas'
import type { ManifiestoPrograma } from './tipos'

// El «programa» de las pruebas es el propio node: imprime su argv y una variable de entorno, sin shell de por medio.
const ECO = 'process.stdout.write(JSON.stringify({ args: process.argv.slice(1), secreto: process.env.CLAVE_FALSA ?? null, permitida: process.env.MI_VAR ?? null }))'
const manifiesto = (o: Partial<ManifiestoPrograma> = {}): ManifiestoPrograma => ({
  nombre: 'eco', descripcion: 'Repite lo que le pasas', orden: process.execPath,
  argumentos: ['-e', ECO, '--', '{texto}', { si: 'fuerte', poner: ['--fuerte'] }, '--veces={veces}'],
  parametros: [
    { nombre: 'texto', tipo: 'texto', requerido: true, descripcion: 'Lo que repite' },
    { nombre: 'fuerte', tipo: 'booleano' },
    { nombre: 'veces', tipo: 'entero', min: 1, max: 5 },
    { nombre: 'modo', tipo: 'opcion', opciones: ['a', 'b'] },
  ],
  tiempoMs: 10_000, ...o,
})
const salida = (texto: string) => JSON.parse(texto) as { args: string[]; secreto: string | null; permitida: string | null }

describe('el manifiesto', () => {
  it('valida lo que importa', () => {
    expect(validarManifiesto(manifiesto())).toBeNull()
    expect(validarManifiesto(manifiesto({ nombre: 'con espacios' }))).toMatch(/nombre/)
    expect(validarManifiesto(manifiesto({ descripcion: '' }))).toMatch(/descripción/)
    expect(validarManifiesto(manifiesto({ argumentos: ['{nadie}'] }))).toMatch(/nadie/)
    expect(validarManifiesto(manifiesto({ argumentos: [{ si: 'nadie', poner: ['x'] }] }))).toMatch(/nadie/)
    expect(validarManifiesto(manifiesto({ parametros: [{ nombre: 'm', tipo: 'opcion' }] , argumentos: [] }))).toMatch(/opciones/)
    expect(validarManifiesto(manifiesto({ tiempoMs: 0 }))).toMatch(/tiempo/)
    expect(validarManifiesto(manifiesto({ entorno: ['MAL NOMBRE'] }))).toMatch(/entorno/)
  })
  it('da un JSON Schema con tipos, rangos y opciones', () => {
    expect(esquemaDePrograma(manifiesto())).toEqual({ type: 'object', additionalProperties: false, required: ['texto'], properties: {
      texto: { type: 'string', maxLength: 4000, description: 'Lo que repite' }, fuerte: { type: 'boolean' },
      veces: { type: 'integer', minimum: 1, maximum: 5 }, modo: { type: 'string', enum: ['a', 'b'] } } })
  })
})

describe('los argumentos', () => {
  it('cada valor es un elemento de argv; los grupos y lo opcional solo si vienen', () => {
    expect(armarArgumentos(manifiesto(), { texto: 'hola mundo' })).toEqual({ ok: true, args: ['-e', ECO, '--', 'hola mundo'] })
    expect(armarArgumentos(manifiesto(), { texto: 'x', fuerte: true, veces: 3 })).toEqual({ ok: true, args: ['-e', ECO, '--', 'x', '--fuerte', '--veces=3'] })
    expect(armarArgumentos(manifiesto(), { texto: 'x', fuerte: false })).toEqual({ ok: true, args: ['-e', ECO, '--', 'x'] })
  })
  it('un valor no se vuelve a expandir', () => {
    const m = manifiesto({ argumentos: ['{texto}', '{modo}'] })
    expect(armarArgumentos(m, { texto: '{modo}', modo: 'a' })).toEqual({ ok: true, args: ['{modo}', 'a'] })
  })
  it('rechaza tipos, rangos, opciones, lo que no es un parámetro y un guion al principio', () => {
    const m = manifiesto()
    expect(armarArgumentos(m, {})).toMatchObject({ ok: false, error: expect.stringContaining('Falta') })
    expect(armarArgumentos(m, { texto: 3 })).toMatchObject({ ok: false })
    expect(armarArgumentos(m, { texto: 'x', veces: 9 })).toMatchObject({ ok: false, error: expect.stringContaining('mayor') })
    expect(armarArgumentos(m, { texto: 'x', veces: 1.5 })).toMatchObject({ ok: false })
    expect(armarArgumentos(m, { texto: 'x', modo: 'c' })).toMatchObject({ ok: false })
    expect(armarArgumentos(m, { texto: 'x', otro: 1 })).toMatchObject({ ok: false, error: expect.stringContaining('otro') })
    expect(armarArgumentos(m, { texto: '--exec=rm' })).toMatchObject({ ok: false, error: expect.stringContaining('«-»') })
    const conGuion = manifiesto({ parametros: [{ nombre: 'texto', tipo: 'texto', guion: true }] , argumentos: ['{texto}'] })
    expect(armarArgumentos(conGuion, { texto: '-v' })).toEqual({ ok: true, args: ['-v'] })
    const conPatron = manifiesto({ parametros: [{ nombre: 'texto', tipo: 'texto', patron: '^[a-z]+$' }], argumentos: ['{texto}'] })
    expect(armarArgumentos(conPatron, { texto: 'abc1' })).toMatchObject({ ok: false })
  })
})

describe('ejecutar', () => {
  const env = { PATH: process.env.PATH, CLAVE_FALSA: 'sk-falsa-no-debe-viajar', MI_VAR: 'si' }

  it('LA INYECCIÓN: «; echo INYECTADO» llega literal como un argumento y no se ejecuta nada más', async () => {
    const malo = 'hola; echo INYECTADO && $(echo OTRO) `echo TRES` | cat'
    const r = await ejecutarPrograma(manifiesto(), { texto: malo }, { spawn, env })
    expect(r.ok).toBe(true)
    const o = salida(r.texto)
    expect(o.args.at(-1)).toBe(malo)                      // un solo elemento, intacto
    expect(r.texto.split('\n')).toHaveLength(1)           // nada imprimió «INYECTADO» por su cuenta
  })
  it('nunca con shell, y el entorno es el mínimo más lo permitido', async () => {
    let visto: SpawnOptions | undefined
    const espia: Spawn = (orden, args, o) => { visto = o; return spawn(orden, args, o) }
    const r = await ejecutarPrograma(manifiesto({ entorno: ['MI_VAR'] }), { texto: 'x' }, { spawn: espia, env })
    expect(visto?.shell).toBe(false)
    expect(salida(r.texto)).toMatchObject({ secreto: null, permitida: 'si' })
    expect(entornoMinimo(manifiesto(), env)).toEqual({ PATH: process.env.PATH })
  })
  it('una entrada mala no arranca nada', async () => {
    let arrancado = false
    const espia: Spawn = (o, a, op) => { arrancado = true; return spawn(o, a, op) }
    expect(await ejecutarPrograma(manifiesto(), { texto: '-rf' }, { spawn: espia, env })).toMatchObject({ ok: false, fallo: 'entrada' })
    expect(arrancado).toBe(false)
  })
  it('un código distinto de 0 es un fallo con su salida de error', async () => {
    const m = manifiesto({ argumentos: ['-e', 'console.error("se rompió"); process.exit(3)'], parametros: [] })
    const r = await ejecutarPrograma(m, {}, { spawn, env })
    expect(r).toMatchObject({ ok: false, fallo: 'rechazo', datos: { codigo: 3 } })
    expect(r.texto).toContain('se rompió')
  })
  it('el plazo para el programa', async () => {
    const m = manifiesto({ argumentos: ['-e', 'setTimeout(() => {}, 60000)'], parametros: [], tiempoMs: 300 })
    const t0 = Date.now()
    expect(await ejecutarPrograma(m, {}, { spawn, env })).toMatchObject({ ok: false, fallo: 'tiempo' })
    expect(Date.now() - t0).toBeLessThan(5000)
  })
  it('un programa que no existe', async () => {
    expect(await ejecutarPrograma(manifiesto({ orden: '/no/existe/esto', argumentos: [], parametros: [] }), {}, { spawn, env }))
      .toMatchObject({ ok: false, fallo: 'otro', texto: expect.stringContaining('No encuentro') })
  })
  it('recorta la salida larga', async () => {
    const m = manifiesto({ argumentos: ['-e', 'process.stdout.write("x".repeat(50000))'], parametros: [] })
    const r = await ejecutarPrograma(m, {}, { spawn, env, tope: 1000 })
    expect(r.texto.length).toBeLessThan(1100)
    expect(r.texto).toContain('recortado')
  })
  it('como capacidad: clase execute e id estable', async () => {
    const c = capacidadDePrograma(manifiesto(), 'eco', { spawn, env })
    expect(c).toMatchObject({ id: 'programa:eco:eco', origen: 'programa', clase: 'execute' })
    expect(salida((await c.ejecutar({ texto: 'hola' }, {})).texto).args.at(-1)).toBe('hola')
  })
})
