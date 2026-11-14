import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { intervaloWilson, leerLineas, LibroDeUsos, lineaDeUso, notaParaElegir, ranking, resumir, seEstropea, usosDe, wilson, type Uso } from './fiabilidad'

const dirs: string[] = []
const carpeta = () => { const d = mkdtempSync(join(tmpdir(), 'esme-cap-')); dirs.push(d); return d }
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })
const racha = (c: string, oks: boolean[], t0 = 0): Uso[] => oks.map((ok, i) => ({ t: t0 + i, c, ok, ms: 100 + i }))
const veces = (n: number, ok: boolean) => Array.from({ length: n }, () => ok)

describe('la cota de Wilson', () => {
  it('da las cifras conocidas', () => {
    expect(wilson(8, 10)).toBeCloseTo(0.4902, 3)
    expect(intervaloWilson(8, 10).alto).toBeCloseTo(0.9433, 3)
    expect(wilson(10, 10)).toBeCloseTo(0.7225, 3)       // 10 de 10 no es «100 %»
    expect(wilson(0, 10)).toBe(0)
    expect(wilson(95, 100)).toBeCloseTo(0.8882, 3)
  })
  it('sin usos no promete nada', () => {
    expect(wilson(0, 0)).toBe(0)
    expect(intervaloWilson(0, 0)).toEqual({ bajo: 0, alto: 1 })
  })
  it('con la misma tasa, más usos dan más fiabilidad', () => {
    expect(wilson(2, 2)).toBeLessThan(wilson(20, 20))
    expect(wilson(20, 20)).toBeLessThan(wilson(200, 200))
    expect(wilson(2, 2)).toBeLessThan(0.5)              // 2 de 2 todavía no gana a lo nuevo
  })
})

describe('se está estropeando', () => {
  it('lo dice cuando las últimas van peor que su historia', () => {
    expect(seEstropea([...veces(30, true), ...veces(5, true), ...veces(5, false)])).toBe(true)
    expect(seEstropea([...veces(30, true), ...veces(10, false)])).toBe(true)
  })
  it('una mala racha corta no es una tendencia: hace falta un mínimo de usos', () => {
    expect(seEstropea([...veces(9, true), ...veces(10, false)])).toBe(false)     // 19 usos
    expect(seEstropea([...veces(10, true), ...veces(10, false)])).toBe(true)     // 20
  })
  it('un fallo suelto entre las últimas no basta', () => {
    expect(seEstropea([...veces(30, true), ...veces(9, true), false])).toBe(false)
  })
  it('lo que siempre fue mal no «se estropea»: ya lo dice su fiabilidad', () => {
    expect(seEstropea(veces(40, false))).toBe(false)
    expect(seEstropea([...veces(15, true), ...veces(15, false), ...veces(5, true), ...veces(5, false)])).toBe(false)
  })
})

describe('las cuentas', () => {
  it('resume cada capacidad: usos, aciertos, clases de fallo, mediana y últimas', () => {
    const usos: Uso[] = [...racha('a', [true, true, true, false]), { t: 9, c: 'a', ok: false, fallo: 'tiempo', ms: 5000 }, ...racha('b', [true])]
    usos[3].fallo = 'red'
    const [a] = resumir(usos).filter((f) => f.id === 'a')
    expect(a).toMatchObject({ usos: 5, bien: 3, tasa: 0.6, fallos: { red: 1, tiempo: 1 }, ultimo: 9, recientes: { usos: 5, bien: 3 }, estropeandose: false })
    expect(a.fiabilidad).toBeCloseTo(wilson(3, 5), 3)
    expect(a.ms).toBe(102)                                // la mediana de 100, 101, 102, 103 y 5000: un atasco no la mueve
  })
  it('una entrada mal puesta también cuenta como fallo, y se ve aparte', () => {
    const [f] = resumir([...racha('a', veces(4, true)), { t: 5, c: 'a', ok: false, fallo: 'entrada', ms: 1 }])
    expect(f).toMatchObject({ usos: 5, bien: 4, fallos: { entrada: 1 } })
  })
  it('ordena de más fiable a menos, y a igualdad gana la más usada', () => {
    const fs = resumir([...racha('pocas', veces(3, true)), ...racha('muchas', veces(40, true)), ...racha('mala', [...veces(5, true), ...veces(5, false)])])
    expect(ranking(fs).map((f) => f.id)).toEqual(['muchas', 'pocas', 'mala'])
  })
  it('para elegir, lo nuevo entra con 0,5 y lo que se estropea vale la mitad', () => {
    expect(notaParaElegir(null)).toBe(0.5)
    const [buena] = resumir(racha('a', veces(40, true)))
    expect(notaParaElegir(buena)).toBeCloseTo(buena.fiabilidad, 5)
    const [rota] = resumir(racha('a', [...veces(30, true), ...veces(10, false)]))
    expect(rota.estropeandose).toBe(true)
    expect(notaParaElegir(rota)).toBeCloseTo(rota.fiabilidad / 2, 5)
  })
  it('los usos de una tarea heredan cómo acabó: comprobada o no', () => {
    const lineas = leerLineas([
      '{"v":1,"k":"uso","t":1,"c":"a","ok":1,"ms":10,"tarea":"t1"}',
      '{"v":1,"k":"uso","t":2,"c":"b","ok":1,"ms":10,"tarea":"t1"}',
      '{"v":1,"k":"fin","t":3,"tarea":"t1","ok":1}',
      '{"v":1,"k":"uso","t":4,"c":"a","ok":1,"ms":10,"tarea":"t2"}',
      '{"v":1,"k":"fin","t":5,"tarea":"t2","ok":0}',
      '{"v":1,"k":"uso","t":6,"c":"a","ok":1,"ms":10,"tarea":"t3"}',   // su tarea aún no ha acabado
      '{"v":1,"k":"uso","t":7,"c":"a","ok":1,"ms":10}',
    ].join('\n'))
    const usos = usosDe(lineas)
    expect(usos.map((u) => u.comprobada)).toEqual([true, true, false, undefined, undefined])
    const a = resumir(usos).find((f) => f.id === 'a')!
    expect(a.tareas).toEqual({ comprobadas: 1, fallidas: 1 })
  })
})

describe('el libro de usos', () => {
  it('apunta solo números: ni la entrada, ni la salida, ni el mensaje del fallo llegan al disco', () => {
    const dir = carpeta(), libro = new LibroDeUsos(dir, { ahora: () => 1_700_000_000_000 })
    const conDeMas = { c: 'openapi:tienda:crear_pedido', ok: false, fallo: 'servidor' as const, ms: 321.7, tarea: 'ab12cd',
      entrada: { tarjeta: '4111-secreto' }, salida: 'el cliente Pepe debe 30 €', error: 'token sk-falso-123 rechazado' }
    libro.apuntar(conDeMas)
    const texto = readFileSync(join(dir, 'usos.jsonl'), 'utf8')
    expect(JSON.parse(texto)).toEqual({ v: 1, k: 'uso', t: 1_700_000_000_000, c: 'openapi:tienda:crear_pedido', ok: 0, f: 'servidor', ms: 322, tarea: 'ab12cd' })
    for (const prohibido of ['4111', 'Pepe', 'sk-falso', 'entrada', 'salida', 'error']) expect(texto).not.toContain(prohibido)
  })
  it('una clave de tarea que no es una clave corta (una ruta, por ejemplo) no se guarda', () => {
    expect(lineaDeUso({ c: 'a', ok: true, ms: 1, tarea: '/home/pepe/proyecto secreto' }, 1)).toEqual({ v: 1, k: 'uso', t: 1, c: 'a', ok: 1, ms: 1 })
    expect(lineaDeUso({ c: '', ok: true, ms: 1 }, 1)).toBeNull()
    expect(lineaDeUso({ c: 'a\n{"v":1}', ok: true, ms: 1 }, 1)).toBeNull()
  })
  it('lo apuntado se lee al volver a abrir, y la fiabilidad sale de ahí', () => {
    const dir = carpeta()
    const uno = new LibroDeUsos(dir)
    for (let i = 0; i < 10; i++) uno.apuntar({ c: 'a', ok: i !== 3, ms: 50, ...(i === 3 ? { fallo: 'red' as const } : {}) })
    uno.apuntar({ c: 'b', ok: true, ms: 5 })
    const otro = new LibroDeUsos(dir)
    expect(otro.de('a')).toMatchObject({ usos: 10, bien: 9, fallos: { red: 1 } })
    expect(otro.fiabilidad().map((f) => f.id)).toEqual(['a', 'b'])      // 9 de 10 gana a 1 de 1
    expect(otro.de('nadie')).toBeNull()
  })
  it('cierra una tarea una sola vez, y solo si tuvo usos', () => {
    const dir = carpeta(), libro = new LibroDeUsos(dir)
    libro.cerrarTarea('sinusos', true)
    expect(existsSync(join(dir, 'usos.jsonl'))).toBe(false)
    libro.apuntar({ c: 'a', ok: true, ms: 1, tarea: 't1' })
    libro.cerrarTarea('t1', true); libro.cerrarTarea('t1', true)
    expect(readFileSync(join(dir, 'usos.jsonl'), 'utf8').trim().split('\n')).toHaveLength(2)
    expect(libro.de('a')!.tareas).toEqual({ comprobadas: 1, fallidas: 0 })
    libro.apuntar({ c: 'a', ok: true, ms: 1, tarea: 't1' })                 // otro turno de la misma tarea
    libro.cerrarTarea('t1', false)
    expect(libro.de('a')!.tareas).toEqual({ comprobadas: 0, fallidas: 1 })   // vale su último veredicto
  })
  it('rota por tamaño: guarda una generación anterior y no crece sin fin', () => {
    const dir = carpeta(), libro = new LibroDeUsos(dir, { topeBytes: 600 })
    for (let i = 0; i < 40; i++) libro.apuntar({ c: 'a', ok: true, ms: i })
    const actual = readFileSync(join(dir, 'usos.jsonl'), 'utf8'), anterior = readFileSync(join(dir, 'usos.1.jsonl'), 'utf8')
    expect(actual.length).toBeLessThanOrEqual(600)
    expect(anterior.length).toBeLessThanOrEqual(600)
    const total = new LibroDeUsos(dir).de('a')!.usos
    expect(total).toBeGreaterThan(5)
    expect(total).toBeLessThan(40)                                           // lo más viejo se fue
    expect(libro.de('a')!.usos).toBe(total)                                  // y la memoria dice lo mismo que el disco
    expect(leerLineas(actual).at(-1)).toMatchObject({ ms: 39 })              // lo último siempre queda
  })
  it('un fichero con líneas rotas o de otra versión no tumba la lectura', () => {
    const dir = carpeta()
    writeFileSync(join(dir, 'usos.jsonl'), '{"v":1,"k":"uso","t":1,"c":"a","ok":1,"ms":3}\nno es json\n{"v":9,"k":"uso","t":1,"c":"a","ok":1,"ms":3}\n{"v":1,"k":"uso","t":2,"c":"a","ok":')
    expect(new LibroDeUsos(dir).de('a')!.usos).toBe(1)
  })
  it('si no puede escribir, calla y sigue contando en memoria', () => {
    const dir = carpeta()
    writeFileSync(join(dir, 'no-es-carpeta'), 'x')
    const libro = new LibroDeUsos(join(dir, 'no-es-carpeta', 'dentro'))
    expect(() => libro.apuntar({ c: 'a', ok: true, ms: 1 })).not.toThrow()
    expect(libro.de('a')!.usos).toBe(1)
  })
})
