import { describe, expect, it } from 'vitest'
import { encargoDe, estadosDeJunit, estadosDeVitest, leerBanco, resumen, veredictoDe, type TareaBanco } from './banco'
import TAREAS from './tareas.json'

const tarea = (x: Partial<TareaBanco> = {}): TareaBanco => ({
  id: 'recibo-eco', commit: 'a'.repeat(40), fecha: '2026-11-12', titulo: 'Recibo: lee el eco final',
  encargo: 'Que el recibo lea el «echo $?» final.', tipo: 'arreglar', lenguaje: 'ts', grupo: 'vista',
  pruebas: ['app/src/main/taller/recibo.test.ts'], f2p: ['recibo > lee el eco', 'recibo > lee node --test'], total: 10,
  sesion: null, tamano: { lineas: 26, ficheros: 1 }, ...x,
})

describe('leerBanco', () => {
  it('acepta un banco bien formado y lo devuelve tal cual', () => {
    const b = leerBanco({ v: 1, tareas: [tarea()] })
    expect(b.tareas).toHaveLength(1)
    expect(b.errores).toEqual([])
  })
  it('una tarea rota no tira las demás y dice por qué', () => {
    const b = leerBanco({ v: 1, tareas: [tarea(), { id: 'rota' }, tarea({ id: 'otra' })] })
    expect(b.tareas.map((t) => t.id)).toEqual(['recibo-eco', 'otra'])
    expect(b.errores.join(' ')).toMatch(/rota/)
  })
  it('sin pruebas que fallen antes no hay examen: se rechaza', () => {
    expect(leerBanco({ v: 1, tareas: [tarea({ f2p: [] })] }).tareas).toEqual([])
  })
  it('una prueba que no es de pruebas no vale (el examen no puede ser código de la tarea)', () => {
    expect(leerBanco({ v: 1, tareas: [tarea({ pruebas: ['app/src/main/taller/recibo.ts'] })] }).tareas).toEqual([])
  })
  it('ids repetidos: se queda la primera', () => {
    const b = leerBanco({ v: 1, tareas: [tarea(), tarea({ titulo: 'otra' })] })
    expect(b.tareas).toHaveLength(1)
    expect(b.errores.join(' ')).toMatch(/repetid/)
  })
  it('otra versión del fichero no se lee a ciegas', () => {
    expect(leerBanco({ v: 2, tareas: [tarea()] }).tareas).toEqual([])
  })
})

describe('el banco de verdad', () => {
  const b = leerBanco(TAREAS)
  it('trae 30 tareas válidas, sin errores', () => {
    expect(b.errores).toEqual([])
    expect(b.tareas).toHaveLength(30)
  })
  it('un tercio queda apartado para juzgar lo que no se vio', () => {
    const apartadas = b.tareas.filter((t) => t.grupo === 'apartada')
    expect(apartadas.length).toBe(10)
    // apartadas de cada lenguaje y de cada tipo: si no, la variante que gana en lo visto no se mide en lo distinto
    for (const lenguaje of ['ts', 'py'] as const) expect(apartadas.some((t) => t.lenguaje === lenguaje)).toBe(true)
    for (const tipo of ['arreglar', 'construir'] as const) expect(apartadas.some((t) => t.tipo === tipo)).toBe(true)
  })
  it('cada encargo dice qué pruebas tiene que hacer pasar', () => {
    for (const t of b.tareas) for (const p of t.pruebas) expect(encargoDe(t)).toContain(p)
  })
})

describe('encargoDe', () => {
  it('pide lo de la tarea, señala las pruebas y prohíbe tocarlas', () => {
    const e = encargoDe(tarea())
    expect(e).toContain('Que el recibo lea el «echo $?» final.')
    expect(e).toContain('app/src/main/taller/recibo.test.ts')
    expect(e).toMatch(/sin tocar/i)
  })
})

describe('veredictoDe', () => {
  const t = tarea({ total: 3 })
  it('pasa si pasan todas, también las que fallaban antes', () => {
    const v = veredictoDe(t, { 'recibo > lee el eco': 'passed', 'recibo > lee node --test': 'passed', 'recibo > otra': 'passed' }, false)
    expect(v).toMatchObject({ pasa: true, f2p: { pasan: 2, de: 2 }, todas: { pasan: 3, de: 3 } })
  })
  it('una sola que falle, aunque sea de las de antes, no pasa', () => {
    const v = veredictoDe(t, { 'recibo > lee el eco': 'passed', 'recibo > lee node --test': 'passed', 'recibo > otra': 'failed' }, false)
    expect(v.pasa).toBe(false)
    expect(v.todas).toEqual({ pasan: 2, de: 3 })
  })
  it('una de las que fallaban que ya no aparece cuenta como fallada', () => {
    const v = veredictoDe(t, { 'recibo > lee el eco': 'passed', 'recibo > otra': 'passed', 'recibo > nueva': 'passed' }, false)
    expect(v.pasa).toBe(false)
    expect(v.f2p).toEqual({ pasan: 1, de: 2 })
  })
  it('menos pruebas de las que había no pasa (alguien quitó alguna)', () => {
    const v = veredictoDe(t, { 'recibo > lee el eco': 'passed', 'recibo > lee node --test': 'passed' }, false)
    expect(v.pasa).toBe(false)
  })
  it('si la IA tocó las pruebas se dice, aunque el examen corra con las de verdad', () => {
    const v = veredictoDe(t, { 'recibo > lee el eco': 'passed', 'recibo > lee node --test': 'passed', 'recibo > otra': 'passed' }, true)
    expect(v.tocoPruebas).toBe(true)
    expect(v.pasa).toBe(false)
  })
  it('las saltadas no cuentan como falladas (pytest salta lo que no tiene su dependencia)', () => {
    const v = veredictoDe(tarea({ total: 2, f2p: ['a'] }), { a: 'passed', b: 'skipped', c: 'passed' }, false)
    expect(v.pasa).toBe(true)
  })
  it('un fichero de pruebas que ni carga es un fallo, no un examen vacío', () => {
    expect(veredictoDe(t, {}, false).pasa).toBe(false)
  })
})

describe('resumen', () => {
  it('cuenta lo que pasa en cada grupo, para no mezclar lo visto con lo apartado', () => {
    const r = resumen([
      { tarea: tarea({ id: 'a' }), pasa: true }, { tarea: tarea({ id: 'b' }), pasa: false },
      { tarea: tarea({ id: 'c', grupo: 'apartada' }), pasa: true },
    ])
    expect(r).toEqual({ vista: { pasan: 1, de: 2 }, apartada: { pasan: 1, de: 1 }, todas: { pasan: 2, de: 3 } })
  })
})

describe('los informes de las pruebas', () => {
  it('vitest: cada prueba por su nombre completo, y un fichero que no carga es una fallada', () => {
    const e = estadosDeVitest({ testResults: [
      { name: '/x/app/src/a.test.ts', assertionResults: [{ fullName: 'a > uno', status: 'passed' }, { fullName: 'a > dos', status: 'failed' }] },
      { name: '/x/app/src/b.test.ts', assertionResults: [] },
    ] })
    expect(e).toEqual({ 'a > uno': 'passed', 'a > dos': 'failed', '__carga__:b.test.ts': 'failed' })
  })
  it('junit: pasada, fallada, error y saltada, con los nombres desescapados como los deja pytest', () => {
    const xml = `<testsuites><testsuite>
      <testcase classname="tests.test_a" name="test_uno" time="0.1"/>
      <testcase classname="tests.test_a" name="test_dos[&quot;x&quot; &amp; y]"><failure message="no">boom</failure></testcase>
      <testcase classname="tests.test_a" name="test_tres"><error message="e"/></testcase>
      <testcase classname="tests.test_a" name="test_cuatro"><skipped message="sin onnx"/></testcase>
    </testsuite></testsuites>`
    expect(estadosDeJunit(xml)).toEqual({
      'tests.test_a::test_uno': 'passed', 'tests.test_a::test_dos["x" & y]': 'failed',
      'tests.test_a::test_tres': 'failed', 'tests.test_a::test_cuatro': 'skipped',
    })
  })
  it('junit sin pruebas (no cargó) es una fallada, no un aprobado vacío', () => {
    expect(estadosDeJunit('<testsuites><testsuite errors="1"></testsuite></testsuites>')).toEqual({ __carga__: 'failed' })
  })
})
