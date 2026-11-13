import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { hayComprobacion } from './comprobable'
import { MUESTRAS, REPROBAR, anotarInicio, anotarRecibo, avisoDeInicio, avisoDeSubida, avisoDeTope, empezar, flojo, nivelPorNombre, peldanosDe, pideCambio,
  trasElRecibo, type Historial } from './escalera'

const CLAUDE = { id: 'model', nombre: 'Modelo', actual: 'default', valores: [
  { id: 'default', nombre: 'El de tu plan' }, { id: 'opus', nombre: 'Opus' }, { id: 'sonnet', nombre: 'Sonnet' }, { id: 'haiku', nombre: 'Haiku' }] }
const P = peldanosDe(CLAUDE)
const [HAIKU, SONNET, OPUS] = P
const falla = (prueba = 'npm test') => ({ estado: 'falla' as const, frase: '', prueba })
const cuenta = (pasa: number, fallas: number, saltos = 0): Historial => ({ 'claude|haiku': { pasa, falla: fallas, saltos } })
const base = { texto: 'Arregla el cálculo del IVA en factura.ts', comprobable: true, peldanos: P, proveedor: 'claude' }

describe('los peldaños: solo lo que se sabe ordenar sin adivinar', () => {
  it('los modelos de Claude, de abajo arriba, sin «el de tu plan»', () => {
    expect(P.map((p) => `${p.id}:${p.nivel}`)).toEqual(['haiku:bajo', 'sonnet:medio', 'opus:alto'])
  })

  it('por nombre: lo conocido tiene nivel y lo demás no', () => {
    expect(nivelPorNombre('gemini-3-flash-lite')).toBe('bajo')
    expect(nivelPorNombre('gemini-3-flash')).toBe('medio')
    expect(nivelPorNombre('gemini-3-pro')).toBe('alto')
    expect(nivelPorNombre('gpt-6-mini')).toBe('bajo')
    expect(nivelPorNombre('gemini')).toBeNull()        // «mini» dentro de «gemini» no cuenta
    expect(nivelPorNombre('claude-fable-5-2')).toBeNull()   // cuesta el doble que el grande: nunca se sube a él solo
    expect(nivelPorNombre('qwen3-coder')).toBeNull()
  })

  it('sin dos niveles, o con dos modelos en el mismo, no hay escalera', () => {
    expect(peldanosDe(undefined)).toEqual([])
    // el de tu plan no es un peldaño aunque su nombre diga qué modelo es: no se sabe si mañana será otro
    expect(peldanosDe({ ...CLAUDE, valores: [{ id: 'default', nombre: 'Opus (el de tu plan)' }, { id: 'haiku', nombre: 'Haiku' }] })).toEqual([])
    expect(peldanosDe({ ...CLAUDE, valores: [{ id: 'default', nombre: 'El de tu plan' }, { id: 'opus', nombre: 'Opus' }] })).toEqual([])
    expect(peldanosDe({ ...CLAUDE, valores: [{ id: 'gpt-6-mini', nombre: 'mini' }, { id: 'gpt-6-nano', nombre: 'nano' }, { id: 'o-pro', nombre: 'pro' }] })).toEqual([])
    expect(peldanosDe({ ...CLAUDE, valores: [{ id: 'x/qwen3-coder', nombre: 'Qwen' }, { id: 'y/glm-5', nombre: 'GLM' }] })).toEqual([])
  })
})

describe('pideCambio: solo ahí habrá algo que comprobar', () => {
  it.each(['Arregla el cálculo del IVA', 'añade una prueba para el login', 'Implementa la paginación', 'haz que pase el typecheck', 'Refactoriza el módulo de pagos',
    'fix the flaky test in auth', 'Add a retry to the uploader', 'El botón no guarda: corrígelo', 'crea un script que exporte a CSV'])('«%s» pide un cambio', (t) => {
    expect(pideCambio(t)).toBe(true)
  })

  it.each(['¿Qué cambia este commit?', 'Explica cómo funciona el router', 'qué hace crear()', 'How does the build work?', 'Resume este fichero', 'hola',
    'Dime por qué falla el login', 'What is the address of the server', 'el terminal no abre', '¿Puedes arreglar el login?'])('«%s» no', (t) => {
    expect(pideCambio(t)).toBe(false)
  })
})

describe('empezar: por dónde arranca una tarea', () => {
  it('con qué comprobar y un cambio pedido: por el modelo ligero, con el siguiente a la vista', () => {
    expect(empezar(base)).toEqual({ peldano: HAIKU, siguiente: SONNET, saltados: [], reprueba: false })
  })

  it('sin con qué comprobar, sin cambio pedido o sin escalera: no se toca nada (trabaja el modelo de tu plan)', () => {
    expect(empezar({ ...base, comprobable: false })).toBeNull()
    expect(empezar({ ...base, texto: '¿Por qué falla el cálculo del IVA?' })).toBeNull()
    expect(empezar({ ...base, peldanos: [] })).toBeNull()
    expect(empezar({ ...base, peldanos: [OPUS] })).toBeNull()
  })

  it('un peldaño que falla dos de cada tres veces se salta, y con pocos recibos todavía no se juzga', () => {
    expect(empezar({ ...base, historial: cuenta(1, MUESTRAS - 2) })!.peldano).toBe(HAIKU)   // 4 recibos: aún no
    expect(flojo({ pasa: 0, falla: MUESTRAS - 1, saltos: 0 })).toBe(false)   // cuatro fallos seguidos tampoco bastan
    expect(flojo({ pasa: 1, falla: 4, saltos: 0 })).toBe(true)
    expect(empezar({ ...base, historial: cuenta(1, 4) })).toEqual({ peldano: SONNET, siguiente: OPUS, saltados: [HAIKU], reprueba: false })
    expect(flojo({ pasa: 2, falla: 3, saltos: 0 })).toBe(false)   // 3 de 7 con la media prudente: se queda
    expect(empezar({ ...base, historial: cuenta(2, 3) })!.peldano).toBe(HAIKU)
  })

  it('si todos los de abajo están flojos, no se fuerza el de arriba: trabaja el modelo de tu plan', () => {
    const h: Historial = { 'claude|haiku': { pasa: 0, falla: 6, saltos: 0 }, 'claude|sonnet': { pasa: 0, falla: 6, saltos: 0 } }
    expect(empezar({ ...base, historial: h })).toBeNull()
  })

  it('el historial es de cada proveedor', () => {
    expect(empezar({ ...base, proveedor: 'gemini', historial: cuenta(0, 9) })!.peldano).toBe(HAIKU)
  })

  it('cada tantas tareas saltadas, el flojo tiene otra oportunidad, y su cuenta de saltos vuelve a cero', () => {
    let h = cuenta(1, 4)
    for (let i = 0; i < REPROBAR; i++) {
      const inicio = empezar({ ...base, historial: h })
      expect(inicio!.peldano).toBe(SONNET)
      h = anotarInicio(h, 'claude', P, inicio)
    }
    expect(h['claude|haiku'].saltos).toBe(REPROBAR)
    const otra = empezar({ ...base, historial: h })
    expect(otra).toMatchObject({ peldano: HAIKU, reprueba: true })
    expect(anotarInicio(h, 'claude', P, otra)['claude|haiku'].saltos).toBe(0)
  })
})

describe('anotarRecibo: lo que cada peldaño lleva demostrado', () => {
  it('cuentan «pasó» y «falló»; lo que no dice nada no cuenta', () => {
    let h: Historial = {}
    h = anotarRecibo(h, 'claude', 'haiku', 'verificado')
    h = anotarRecibo(h, 'claude', 'haiku', 'falla')
    const igual = anotarRecibo(h, 'claude', 'haiku', 'sin-pruebas')
    expect(igual).toBe(h)
    expect(anotarRecibo(h, 'claude', 'haiku', 'sin-cambios')).toBe(h)
    expect(h).toEqual({ 'claude|haiku': { pasa: 1, falla: 1, saltos: 0 } })
  })

  it('lo reciente pesa más: al llenarse, la cuenta se parte por dos', () => {
    let h: Historial = { 'claude|haiku': { pasa: 30, falla: 9, saltos: 2 } }
    h = anotarRecibo(h, 'claude', 'haiku', 'falla')
    expect(h['claude|haiku']).toEqual({ pasa: 15, falla: 5, saltos: 2 })
  })
})

describe('trasElRecibo: subir solo si la comprobación de este turno falló', () => {
  it('falla en un peldaño: al siguiente', () => {
    expect(trasElRecibo({ recibo: falla(), nuevo: true, actual: 'haiku', peldanos: P })).toEqual({ accion: 'subir', de: HAIKU, a: SONNET })
    expect(trasElRecibo({ recibo: falla(), nuevo: true, actual: 'sonnet', peldanos: P })).toEqual({ accion: 'subir', de: SONNET, a: OPUS })
  })

  it('arriba del todo no se insiste: se avisa', () => {
    expect(trasElRecibo({ recibo: falla(), nuevo: true, actual: 'opus', peldanos: P })).toEqual({ accion: 'tope', de: OPUS })
  })

  it('sin recibo nuevo en el turno no hay subida: un fallo viejo no vuelve a contar', () => {
    expect(trasElRecibo({ recibo: falla(), nuevo: false, actual: 'haiku', peldanos: P })).toBeNull()
  })

  it.each(['verificado', 'sin-pruebas', 'texto', 'sin-cambios'] as const)('con «%s» no se sube', (estado) => {
    expect(trasElRecibo({ recibo: { estado, frase: '' }, nuevo: true, actual: 'haiku', peldanos: P })).toBeNull()
  })

  it('el modelo de tu plan y los que no son de la escalera no se mueven', () => {
    expect(trasElRecibo({ recibo: falla(), nuevo: true, actual: 'default', peldanos: P })).toBeNull()
    expect(trasElRecibo({ recibo: falla(), nuevo: true, actual: undefined, peldanos: P })).toBeNull()
    expect(trasElRecibo({ recibo: null, nuevo: true, actual: 'haiku', peldanos: P })).toBeNull()
  })
})

describe('lo que lee la persona', () => {
  it('al empezar, al subir y al llegar arriba', () => {
    expect(avisoDeInicio(empezar(base)!, undefined, 'claude')).toBe('Empiezo con Haiku: aquí hay con qué comprobar el resultado. Si la comprobación falla, sigo con Sonnet.')
    const h = cuenta(1, 4)
    expect(avisoDeInicio(empezar({ ...base, historial: h })!, h, 'claude')).toBe('Empiezo con Sonnet: con Haiku la comprobación falló 4 de las últimas 5 veces. Si la comprobación falla, sigo con Opus.')
    expect(avisoDeSubida({ accion: 'subir', de: HAIKU, a: SONNET }, 'npm test')).toBe('La comprobación falló con Haiku («npm test»): sigo con Sonnet.')
    // en una conversación nueva: la caché es de cada modelo, y se dice con la cifra
    expect(avisoDeSubida({ accion: 'subir', de: HAIKU, a: SONNET }, 'npm test', 101_021)).toBe('La comprobación falló con Haiku («npm test»): sigo con Sonnet '
      + 'en una conversación nueva con una nota. La caché es de cada modelo: seguir en la de Haiku era volver a pagar sus 101.021 fichas enteras. Lo que cambió sigue en la copia.')
    expect(avisoDeTope({ accion: 'tope', de: OPUS }, 'npm test')).toBe('La comprobación sigue fallando con Opus («npm test»), el modelo más capaz de esta escalera. Aquí hace falta que lo mires tú.')
  })
})

describe('hayComprobacion: ¿la carpeta trae con qué comprobar un cambio?', () => {
  const carpeta = (ficheros: Record<string, string>) => {
    const d = mkdtempSync(join(tmpdir(), 'esme-comprobable-'))
    for (const [ruta, texto] of Object.entries(ficheros)) { mkdirSync(join(d, ruta, '..'), { recursive: true }); writeFileSync(join(d, ruta), texto) }
    return d
  }

  it('un package.json con pruebas o tipos, también una carpeta más abajo', async () => {
    expect(await hayComprobacion(carpeta({ 'package.json': '{"scripts":{"test":"vitest run"}}' }))).toBe(true)
    expect(await hayComprobacion(carpeta({ 'package.json': '{"scripts":{"typecheck":"tsc --noEmit"}}' }))).toBe(true)
    expect(await hayComprobacion(carpeta({ 'LEEME.md': '', 'app/package.json': '{"scripts":{"test:unit":"jest"}}' }))).toBe(true)
  })

  it('el «test» de fábrica de npm, un package.json sin guiones o roto, y solo lint: no', async () => {
    expect(await hayComprobacion(carpeta({ 'package.json': '{"scripts":{"test":"echo \\"Error: no test specified\\" && exit 1"}}' }))).toBe(false)
    expect(await hayComprobacion(carpeta({ 'package.json': '{"name":"x"}' }))).toBe(false)
    expect(await hayComprobacion(carpeta({ 'package.json': '{roto' }))).toBe(false)
    expect(await hayComprobacion(carpeta({ 'package.json': '{"scripts":{"lint":"eslint .","start":"node ."}}' }))).toBe(false)
  })

  it('otros lenguajes: lo que por sí solo ya trae corredor', async () => {
    expect(await hayComprobacion(carpeta({ 'Cargo.toml': '' }))).toBe(true)
    expect(await hayComprobacion(carpeta({ 'go.mod': '' }))).toBe(true)
    expect(await hayComprobacion(carpeta({ 'pyproject.toml': '[tool.pytest.ini_options]\n' }))).toBe(true)
    expect(await hayComprobacion(carpeta({ 'pyproject.toml': '[project]\nname = "x"\n' }))).toBe(false)
    expect(await hayComprobacion(carpeta({ 'Makefile': 'build:\n\tgcc a.c\ntest:\n\t./a.out\n' }))).toBe(true)
    expect(await hayComprobacion(carpeta({ 'Makefile': 'build:\n\tgcc a.c\n' }))).toBe(false)
  })

  it('una carpeta de notas, una vacía o una que no existe: no', async () => {
    expect(await hayComprobacion(carpeta({ 'notas.md': '# hola', 'plan.txt': '' }))).toBe(false)
    expect(await hayComprobacion(carpeta({}))).toBe(false)
    expect(await hayComprobacion(join(tmpdir(), 'esme-no-existe-de-verdad'))).toBe(false)
    // lo que vive en node_modules no es de la carpeta
    expect(await hayComprobacion(carpeta({ 'node_modules/package.json': '{"scripts":{"test":"x"}}', 'notas.md': '' }))).toBe(false)
  })
})
