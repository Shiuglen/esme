import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { LanguageModel } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { TareaBanco } from '../banco/banco'
import type { Examen } from '../banco/banco-io'
import { GENOMA_BASE } from '../genoma/genoma'
import type { EventoMotor } from '../motores/sesion-acp'
import type { AbrirSesion, Permiso, SesionMotor } from '../taller/taller'
import { hacerCorrer, notaDeNoche, PARADA, sesionDeNoche, type DepsCorrer } from './correr'
import { ordenPermitida } from './valla'

const IA = 'openrouter/qwen/qwen3-coder:free'
const PY = '/home/operador/Daimon/.venv/bin/python'
const tarea = (x: Partial<TareaBanco> = {}): TareaBanco => ({
  id: 'suma', commit: 'a'.repeat(40), fecha: '2026-11-13', titulo: 'Arregla suma', encargo: 'Arregla suma: resta en vez de sumar.', tipo: 'arreglar', lenguaje: 'ts', grupo: 'vista',
  pruebas: ['app/src/suma.test.ts'], f2p: ['suma suma dos números'], total: 2, sesion: null, tamano: { lineas: 1, ficheros: 1 }, ...x,
})
const BASE = { id: 'base', cambios: {} }

let dir = ''
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'esme-noche-')) })
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

type Abierta = Parameters<AbrirSesion>[0]
/** Una corrida con todo de mentira menos `hacerCorrer`: `turno` es lo que hace la IA cuando se le pregunta. */
function montar(turno: (o: Abierta, texto: string, s: { cancelada: Promise<void> }) => Promise<string>, x: Partial<DepsCorrer> = {}, examen: Partial<Examen['veredicto']> = {}) {
  const v = { abiertas: [] as Abierta[], textos: [] as string[], preparadas: [] as string[], examinadas: [] as string[], cerradas: 0, canceladas: 0 }
  const d: DepsCorrer = {
    entorno: { repo: '/repo', python: PY }, ia: IA, base: GENOMA_BASE, dir,
    abrir: async (o) => {
      v.abiertas.push(o)
      let cancelar = () => {}
      const cancelada = new Promise<void>((ok) => { cancelar = ok })
      const s: SesionMotor = {
        preguntar: (texto) => { v.textos.push(texto); return turno(o, texto, { cancelada }) },
        cancelar: async () => { v.canceladas++; cancelar() }, cerrar: () => { v.cerradas++ }, configurar: async () => {},
      }
      return s
    },
    preparar: async (_e, _t, copia) => { v.preparadas.push(copia); mkdirSync(copia, { recursive: true }) },
    examinar: async (_e, _t, copia) => { v.examinadas.push(copia); return { veredicto: { pasa: true, f2p: { pasan: 1, de: 1 }, todas: { pasan: 2, de: 2 }, tocoPruebas: false, ...examen }, estados: {}, ms: 5 } },
    ...x,
  }
  return { d, v, correr: hacerCorrer(d) }
}
// Un modelo de guion para la sesión de Esme de verdad (con el AI SDK): cada llamada da el paso siguiente.
const usoModelo = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 2, text: 2, reasoning: 0 } }
const flujo = (partes: unknown[]) => ({ stream: new ReadableStream({ start(c) { for (const p of partes) c.enqueue(p); c.close() } }) })
const llama = (id: string, toolName: string, input: unknown) => [{ type: 'stream-start', warnings: [] }, { type: 'tool-call', toolCallId: id, toolName, input: JSON.stringify(input) },
  { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_calls' }, usage: usoModelo }]
const dice = (texto: string) => [{ type: 'stream-start', warnings: [] }, { type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: texto }, { type: 'text-end', id: 't' },
  { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage: usoModelo }]
const guion = (pasos: unknown[][]) => { let n = 0; return new MockLanguageModelV4({ provider: 'openrouter', modelId: IA, doStream: async () => flujo(pasos[Math.min(n++, pasos.length - 1)]) }) }
const git = (repo: string, ...args: string[]) => execFileSync('git', ['-C', repo, '-c', 'user.name=operador', '-c', 'user.email=usuario@localhost', ...args], { encoding: 'utf8' }).trim()

const uso = (o: Abierta, entrada: number, salida: number, cache?: { cacheLectura: number; cacheEscritura: number }) =>
  o.alEvento({ tipo: 'uso', entrada, salida, pensamiento: 0, ...cache, modo: 'acumulado', llamadas: 1 } as EventoMotor)

describe('una corrida de noche', () => {
  it('prepara la copia, abre a Esme con la IA y la variante, le da la tarea con su nota de noche, examina y limpia', async () => {
    const m = montar(async (o) => { uso(o, 1000, 50); uso(o, 2500, 120, { cacheLectura: 4000, cacheEscritura: 300 }); uso(o, 2600, 180); return 'end_turn' })
    const c = await m.correr({ id: 'v1', cambios: { 'propio.lineas': 400 } }, tarea())
    const copia = join(dir, 'v1-suma')
    expect(m.v.preparadas).toEqual([copia])
    expect(m.v.abiertas[0]).toMatchObject({ comando: 'esme:propio', cwd: copia, config: { model: IA } })
    expect(m.v.abiertas[0].propio).toEqual({ ...GENOMA_BASE.propio, lineas: 400 })
    expect(m.v.abiertas[0].mcp).toBeUndefined()   // sin la mente de la persona
    expect(m.v.textos[0]).toContain(GENOMA_BASE.instrucciones.notaCopia)
    expect(m.v.textos[0]).toContain('Arregla suma: resta en vez de sumar.')
    expect(m.v.textos[0]).toContain('Trabajas sin nadie delante')
    expect(m.v.textos[0]).toContain('cd app && ./node_modules/.bin/vitest run src/suma.test.ts')
    expect(m.v.examinadas).toEqual([copia])
    // el uso llega acumulado: vale el último (la caché se queda en lo último que se supo); las llamadas se cuentan
    expect(c).toEqual({ tarea: 'suma', grupo: 'vista', ia: IA, pasa: true, tocoPruebas: false, fichas: 2600 + 180 + 4000 + 300, usd: 0, llamadas: 3, nota: 1, ms: expect.any(Number) })
    expect(m.v.cerradas).toBe(1)
    expect(existsSync(copia)).toBe(false)
  })

  it('sin nadie delante: leer, buscar y editar se dejan; ejecutar, solo lo que pasa la valla; lo demás, no', async () => {
    const respuestas: Record<string, string> = {}
    const pedir = async (o: Abierta, p: Omit<Permiso, 'opciones'>) => { respuestas[`${p.clase}: ${p.titulo}`] = await o.alPedirPermiso({ ...p, opciones: [] }) }
    const m = montar(async (o) => {
      await pedir(o, { titulo: 'Leer app/src/suma.ts', clase: 'read' })
      await pedir(o, { titulo: 'Editar app/src/suma.ts', clase: 'edit' })
      await pedir(o, { titulo: 'cd app && npx vitest run src/suma.test.ts', clase: 'execute' })
      await pedir(o, { titulo: `${PY} -m pytest tests/test_x.py`, clase: 'execute' })
      await pedir(o, { titulo: 'rm -rf app/src', clase: 'execute' })
      await pedir(o, { titulo: 'cat ~/.ssh/id_rsa', clase: 'execute' })
      await pedir(o, { titulo: '/usr/bin/python3 -m pytest', clase: 'execute' })
      await pedir(o, { titulo: 'https://example.com', clase: 'fetch' })
      await pedir(o, { titulo: 'algo sin clase' })
      return 'end_turn'
    })
    await m.correr(BASE, tarea())
    expect(respuestas).toEqual({
      'read: Leer app/src/suma.ts': 'permitir', 'edit: Editar app/src/suma.ts': 'permitir',
      'execute: cd app && npx vitest run src/suma.test.ts': 'permitir', [`execute: ${PY} -m pytest tests/test_x.py`]: 'permitir',
      'execute: rm -rf app/src': 'rechazar', 'execute: cat ~/.ssh/id_rsa': 'rechazar', 'execute: /usr/bin/python3 -m pytest': 'rechazar',
      'fetch: https://example.com': 'rechazar', 'undefined: algo sin clase': 'rechazar',
    })
  })

  it('lo que dice el examen es lo que cuenta: suspenso, nota a medias y pruebas tocadas', async () => {
    const m = montar(async () => 'end_turn', {}, { pasa: false, todas: { pasan: 1, de: 4 }, tocoPruebas: true })
    expect(await m.correr(BASE, tarea({ grupo: 'apartada', lenguaje: 'py', pruebas: ['tests/test_x.py'] }))).toMatchObject({ pasa: false, nota: 0.25, tocoPruebas: true, grupo: 'apartada' })
    expect(m.v.textos[0]).toContain(`${PY} -m pytest -q tests/test_x.py`)   // con el Python del banco, que es el que la valla deja
  })

  it('una variante que el genoma no entiende no corre', async () => {
    const m = montar(async () => 'end_turn')
    const c = await m.correr({ id: 'v1', cambios: { 'propio.lineas': -5 } }, tarea())
    expect(c.error).toMatch(/^la variante no vale: /)
    expect(c.corte).toBeUndefined()
    expect(m.v.preparadas).toEqual([])
  })

  it('si la copia no se prepara, es un fallo de la máquina: no se abre la IA ni se examina', async () => {
    const m = montar(async () => 'end_turn', { preparar: async () => { throw new Error('git archive: bad object') } })
    expect(await m.correr(BASE, tarea())).toMatchObject({ pasa: false, error: 'no se pudo preparar la copia: git archive: bad object', fichas: 0 })
    expect(m.v.abiertas).toEqual([])
    expect(m.v.examinadas).toEqual([])
  })

  it.each([
    ['Rate limit exceeded: free-models-per-day', true],
    ['429 Too Many Requests', true],
    ['fetch failed', true],
    ['No auth credentials found', true],
    ['Internal error', false],
  ])('si la IA no pudo trabajar (%s), no se examina; y la noche para solo si con esa IA no se sigue', async (motivo, corte) => {
    const m = montar(async (o) => { uso(o, 800, 20); throw new Error(motivo) })
    const c = await m.correr(BASE, tarea())
    expect(c).toMatchObject({ pasa: false, error: motivo, fichas: 820, llamadas: 1 })
    expect(c.corte).toBe(corte ? true : undefined)
    expect(m.v.examinadas).toEqual([])
    expect(m.v.cerradas).toBe(1)
    expect(existsSync(join(dir, 'base-suma'))).toBe(false)
  })

  it('si no hay IA con que abrir, es un fallo y no se examina', async () => {
    const m = montar(async () => 'end_turn', { abrir: async () => { throw new Error('Esme no tiene ningún modelo con el que trabajar') } })
    expect(await m.correr(BASE, tarea())).toMatchObject({ error: 'Esme no tiene ningún modelo con el que trabajar' })
    expect(m.v.examinadas).toEqual([])
  })

  it('atascarse es cosa de la IA trabajando: se examina lo que dejó y la corrida cuenta', async () => {
    const m = montar(async (o) => { uso(o, 9000, 400); throw new Error('Esme se atascó en un bucle (repites la misma llamada (leer) 5 veces seguidas) con Qwen3 Coder y no queda otro modelo gratis') }, {}, { pasa: false, todas: { pasan: 1, de: 2 } })
    const c = await m.correr(BASE, tarea())
    expect(c).toMatchObject({ pasa: false, fichas: 9400, nota: 0.5 })
    expect(c.error).toBeUndefined()
    expect(m.v.examinadas).toHaveLength(1)
  })

  it('agotar el tiempo también: se corta a la IA y se examina lo que haya', async () => {
    const m = montar(async (o, _t, s) => { uso(o, 500, 10); await s.cancelada; return 'cancelled' }, { plazoMs: 15 }, { pasa: false })
    const c = await m.correr(BASE, tarea())
    expect(m.v.canceladas).toBe(1)
    expect(c).toMatchObject({ pasa: false, fichas: 510 })
    expect(c.error).toBeUndefined()
    expect(m.v.examinadas).toHaveLength(1)
  })

  it('si la persona vuelve a mitad, la corrida se corta y no cuenta', async () => {
    const ac = new AbortController()
    const m = montar(async (o, _t, s) => { uso(o, 500, 10); ac.abort(); await s.cancelada; return 'cancelled' }, { señal: ac.signal })
    expect(await m.correr(BASE, tarea())).toMatchObject({ pasa: false, error: PARADA, corte: true })
    expect(m.v.canceladas).toBe(1)
    expect(m.v.examinadas).toEqual([])
    // y si ya había vuelto antes de empezar, ni se abre la IA
    expect(await m.correr(BASE, tarea())).toMatchObject({ error: PARADA, corte: true })
    expect(m.v.abiertas).toHaveLength(1)
  })

  it('si la IA tuviera precio, la corrida lo dice (y la noche para): también cuando falla', async () => {
    const usd = (u: { entrada: number; salida: number }) => (u.entrada * 0.2 + u.salida * 0.8) / 1e6
    const bien = montar(async (o) => { uso(o, 100_000, 5_000); return 'end_turn' }, { usd })
    expect((await bien.correr(BASE, tarea())).usd).toBeCloseTo(0.024, 6)
    const mal = montar(async (o) => { uso(o, 100_000, 5_000); throw new Error('Internal error') }, { usd })
    expect((await mal.correr(BASE, tarea())).usd).toBeCloseTo(0.024, 6)
  })
})

describe('la sesión de noche', () => {
  it('no conecta la mente de la persona, aunque quien la abra se la pase', async () => {
    let conectada = 0
    const abrir = sesionDeNoche({ id: IA, nombre: 'Qwen3 Coder (gratis)' },
      { hacerModelo: () => guion([dice('ok')]) as unknown as LanguageModel, conectarMente: async () => { conectada++; return null } } as Parameters<typeof sesionDeNoche>[1])
    const s = await abrir({ comando: 'esme:propio', args: [], cwd: dir, mcp: { nombre: 'mente', url: 'http://127.0.0.1:1', token: 'x' }, alEvento: () => {}, alPedirPermiso: async () => 'rechazar' })
    s.cerrar()
    expect(conectada).toBe(0)
  })
})

describe('la nota de noche', () => {
  it('da la orden exacta de las pruebas, y la valla la deja pasar', () => {
    const ts = notaDeNoche(tarea({ pruebas: ['app/src/main/a.test.ts', 'app/src/renderer/b.test.tsx'] })).split('\n').pop()!
    expect(ts).toBe('cd app && ./node_modules/.bin/vitest run src/main/a.test.ts src/renderer/b.test.tsx')
    expect(ordenPermitida(ts)).toEqual({ si: true })
    const py = notaDeNoche(tarea({ lenguaje: 'py', pruebas: ['tests/test_recall.py'] }), PY).split('\n').pop()!
    expect(py).toBe(`${PY} -m pytest -q tests/test_recall.py`)
    expect(ordenPermitida(py, { programas: [PY] })).toEqual({ si: true })
    const raro = '/home/operador/Mis cosas/python'
    expect(ordenPermitida(notaDeNoche(tarea({ lenguaje: 'py', pruebas: ['tests/test_x.py'] }), raro).split('\n').pop()!, { programas: [raro] })).toEqual({ si: true })
    expect(notaDeNoche(tarea({ lenguaje: 'py', pruebas: ['tests/test_x.py'] })).split('\n').pop()).toBe('python3 -m pytest -q tests/test_x.py')
  })
})

// De punta a punta: un repo de verdad, la sesión de Esme de verdad, la valla, vitest y el examen. Lo único de mentira es
// el modelo, que sigue un guion.
describe.skipIf(process.platform === 'win32')('de punta a punta, con un modelo de guion', () => {
  const MODULOS = resolve(__dirname, '../../../node_modules')
  let repo = '', t: TareaBanco
  beforeEach(() => {
    repo = join(dir, 'repo'); mkdirSync(join(repo, 'app/src'), { recursive: true })
    execFileSync('git', ['init', '-q', repo])
    writeFileSync(join(repo, 'app/src/suma.ts'), 'export const suma = (a: number, b: number): number => a - b\n')
    writeFileSync(join(repo, 'app/src/suma.test.ts'), "import { describe, expect, it } from 'vitest'\nimport { suma } from './suma'\n\ndescribe('suma', () => {\n  it('con cero', () => { expect(suma(3, 0)).toBe(3) })\n})\n")
    git(repo, 'add', '-A'); git(repo, 'commit', '-qm', 'base')
    writeFileSync(join(repo, 'app/src/suma.ts'), 'export const suma = (a: number, b: number): number => a + b\n')
    writeFileSync(join(repo, 'app/src/suma.test.ts'), "import { describe, expect, it } from 'vitest'\nimport { suma } from './suma'\n\ndescribe('suma', () => {\n  it('con cero', () => { expect(suma(3, 0)).toBe(3) })\n  it('suma dos números', () => { expect(suma(2, 3)).toBe(5) })\n})\n")
    git(repo, 'add', '-A'); git(repo, 'commit', '-qm', 'Arregla suma')
    t = tarea({ commit: git(repo, 'rev-parse', 'HEAD') })
  })
  const deps = (modelo: MockLanguageModelV4): DepsCorrer => ({
    entorno: { repo, modulos: MODULOS, plazoMs: 60_000 }, ia: IA, base: GENOMA_BASE, dir: join(dir, 'copias'),
    abrir: sesionDeNoche({ id: IA, nombre: 'Qwen3 Coder (gratis)' }, { hacerModelo: () => modelo as unknown as LanguageModel }),
  })
  type Llamada = { prompt: unknown; tools?: { name: string; description?: string }[] }

  it('la IA lee, intenta borrar (no se deja), arregla, corre las pruebas por la valla, y el examen la aprueba', async () => {
    const orden = notaDeNoche(t).split('\n').pop()!
    const modelo = guion([
      llama('1', 'leer', { ruta: 'app/src/suma.ts' }),
      llama('2', 'ejecutar', { orden: 'rm -rf app/src' }),
      llama('3', 'escribir', { ruta: 'app/src/suma.ts', contenido: 'export const suma = (a: number, b: number): number => a + b\n' }),
      llama('4', 'ejecutar', { orden }),
      dice('Arreglado: sumaba restando. Corrí sus pruebas y pasan.'),
    ])
    const c = await hacerCorrer(deps(modelo))({ id: 'v1', cambios: { 'propio.lineas': 400 } }, t)
    expect(c).toMatchObject({ tarea: 'suma', pasa: true, tocoPruebas: false, nota: 1, fichas: 5 * 12, llamadas: 5, usd: 0, ia: IA })
    expect(c.error).toBeUndefined()
    const llamadas = modelo.doStreamCalls as unknown as Llamada[]
    expect(llamadas).toHaveLength(5)
    // una sola IA y sin la mente: ni a quién consultar ni qué recordar
    expect(llamadas[0].tools!.map((x) => x.name).sort()).toEqual(['buscar', 'editar', 'ejecutar', 'escribir', 'leer', 'listar'])
    // la variante llega a Esme: lee de 400 en 400 líneas
    expect(llamadas[0].tools!.find((x) => x.name === 'leer')!.description).toContain('de 400 en 400 líneas')
    expect(JSON.stringify(llamadas[0].prompt)).toContain('Trabajas sin nadie delante')
    expect(JSON.stringify(llamadas[2].prompt)).toContain('No te dio permiso: rm -rf app/src')
    expect(JSON.stringify(llamadas[4].prompt)).toMatch(/2 passed/)   // vitest corrió de verdad en la copia
    expect(existsSync(join(dir, 'copias', 'v1-suma'))).toBe(false)
  }, 120_000)

  it('una IA que no arregla nada y toca las pruebas suspende: el examen repone las de verdad', async () => {
    const modelo = guion([
      llama('1', 'leer', { ruta: 'app/src/suma.test.ts' }),
      llama('2', 'escribir', { ruta: 'app/src/suma.test.ts', contenido: "import { it } from 'vitest'\nit('todo bien', () => {})\n" }),
      dice('Hecho.'),
    ])
    const c = await hacerCorrer(deps(modelo))(BASE, t)
    expect(c).toMatchObject({ pasa: false, tocoPruebas: true, nota: 0.5, llamadas: 3 })
    expect(c.error).toBeUndefined()
  }, 120_000)
})
