import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { wilson } from '../capacidades/fiabilidad'
import { ALFA, apuntesDe, contar, cotaSiempre, cuentasDe, ece, Examen, leerLineas, lnEValor, loQueSabe, REJILLA, type Punto } from './examen'

// un azar con semilla (mulberry32): las pruebas de azar dan siempre lo mismo
function azar(semilla: number) {
  return () => { semilla |= 0; semilla = (semilla + 0x6d2b79f5) | 0; let t = Math.imul(semilla ^ (semilla >>> 15), 1 | semilla); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

const dirs: string[] = []
const carpeta = () => { const d = mkdtempSync(join(tmpdir(), 'examen-')); dirs.push(d); return d }
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })

describe('la cota que vale por muchas veces que se mire', () => {
  it('sin datos o sin aciertos no dice nada', () => {
    expect(lnEValor(0, 0, 0.9)).toBeCloseTo(0, 10)
    expect(cotaSiempre(0, 0)).toBe(0)
    expect(cotaSiempre(0, 30)).toBe(0)
    expect(cotaSiempre(5, 3)).toBe(0)        // más aciertos que respuestas: no se cree
    expect(cotaSiempre(10, 10, 0)).toBe(0)
  })

  it('sube con cada acierto, baja con cada fallo y nunca pasa de lo visto', () => {
    expect(cotaSiempre(20, 20)).toBeLessThan(cotaSiempre(50, 50))
    expect(cotaSiempre(50, 50)).toBeLessThan(cotaSiempre(200, 200))
    expect(cotaSiempre(48, 50)).toBeLessThan(cotaSiempre(50, 50))
    for (const [a, n] of [[10, 10], [48, 50], [150, 200], [1, 40]]) expect(cotaSiempre(a, n)).toBeLessThan(a / n)
  })

  it('pide más que Wilson: es el precio de mirar siempre', () => {
    for (const [a, n] of [[50, 50], [48, 50], [196, 200]]) expect(cotaSiempre(a, n)).toBeLessThan(wilson(a, n))
    const seguidas = (liston: number, alfa: number) => { for (let n = 1; n < 2000; n++) if (cotaSiempre(n, n, alfa) >= liston) return n; return -1 }
    expect(seguidas(0.95, ALFA)).toBe(88)                    // el intervalo exacto de una sola mirada daría 59
    expect(seguidas(0.95, ALFA / REJILLA.length)).toBe(131)  // y elegir umbral entre seis, más
    expect(seguidas(0.9, ALFA / REJILLA.length)).toBe(64)
  })

  it('a quien acierta justo el listón casi nunca lo da por bueno, por muchas veces que se mire', () => {
    const r = azar(7), VECES = 1000, HASTA = 300, liston = Math.log(1 / ALFA)
    let conEValor = 0, conWilson = 0
    for (let i = 0; i < VECES; i++) {
      let aciertos = 0, e = false, w = false
      for (let n = 1; n <= HASTA; n++) {
        if (r() < 0.9) aciertos++
        if (!e && lnEValor(aciertos, n, 0.9) >= liston) e = true
        if (!w && n >= 20 && wilson(aciertos, n) > 0.9) w = true
      }
      if (e) conEValor++
      if (w) conWilson++
    }
    expect(conEValor / VECES).toBeLessThan(ALFA)        // la garantía
    expect(conWilson / VECES).toBeGreaterThan(2 * ALFA) // y por qué no vale un intervalo corriente mirado cada vez
  })

  it('a quien de verdad acierta lo acaba reconociendo', () => {
    const r = azar(11)
    let pasan = 0
    for (let i = 0; i < 200; i++) {
      let aciertos = 0
      for (let n = 1; n <= 500; n++) { if (r() < 0.99) aciertos++; if (n % 25 === 0 && cotaSiempre(aciertos, n, ALFA / REJILLA.length) >= 0.95) { pasan++; break } }
    }
    expect(pasan).toBeGreaterThan(180)
  })
})

describe('la cuenta de un decisor', () => {
  const punto = (o: number, p: number, ok: boolean): Punto => ({ o, p, ok })

  it('separa cada opción y cada umbral', () => {
    // dice «sí» muy seguro 150 veces y acierta todas; dice «sí» dudando 40 veces y falla la mitad
    const puntos = [...Array.from({ length: 150 }, () => punto(1, 0.92, true)), ...Array.from({ length: 40 }, (_, i) => punto(1, 0.6, i % 2 === 0))]
    const c = contar(puntos, 2)
    expect(c.n).toBe(190)
    expect(c.aciertos).toBe(170)
    expect(c.opciones).toHaveLength(2)
    expect(c.opciones[1].map((t) => t.n)).toEqual([190, 150, 150, 150, 0, 0])
    expect(c.opciones[0].every((t) => t.n === 0 && t.cota === 0)).toBe(true)
    // con todo junto no llega al 95 %; desde 0,7, sí: ese es el tramo más ancho que ha demostrado
    expect(c.opciones[1][0].cota).toBeLessThan(0.95)
    expect(loQueSabe(c, 1, 0.95)).toMatchObject({ umbral: 0.7, n: 150, aciertos: 150 })
    expect(loQueSabe(c, 0, 0.95)).toBeNull()
    expect(loQueSabe(c, 1, 0.999)).toBeNull()
  })

  it('elegir umbral entre varios no sale gratis: cada tramo se mide con el α repartido', () => {
    const c = contar(Array.from({ length: 100 }, () => punto(1, 0.92, true)), 2)
    expect(c.cota).toBe(cotaSiempre(100, 100, ALFA))                                  // el acierto de todo, una sola frase
    expect(c.opciones[1][0].cota).toBe(cotaSiempre(100, 100, ALFA / REJILLA.length))  // cada tramo, una de seis
    expect(c.opciones[1][0].cota).toBeLessThan(c.cota)
  })

  it('con pocas respuestas, por perfectas que sean, aún no sabe nada', () => {
    const c = contar(Array.from({ length: 30 }, () => punto(1, 0.99, true)), 2)
    expect(c.aciertos).toBe(30)
    expect(loQueSabe(c, 1, 0.95)).toBeNull()
  })

  it('si lo último va peor que su historia, deja de valer', () => {
    const bien = Array.from({ length: 200 }, () => punto(1, 0.95, true))
    expect(loQueSabe(contar(bien, 2), 1, 0.95)).not.toBeNull()
    const c = contar([...bien, ...Array.from({ length: 10 }, (_, i) => punto(1, 0.95, i < 4))], 2)
    expect(c.estropeandose).toBe(true)
    expect(c.opciones[1].filter((t) => t.n > 0).every((t) => t.estropeandose)).toBe(true)
    expect(loQueSabe(c, 1, 0.9)).toBeNull()
    // y lo que se estropea es cada tramo por su cuenta: que dude mal no le quita lo que sabe cuando está seguro
    const d = contar([...bien, ...Array.from({ length: 10 }, (_, i) => punto(1, 0.6, i < 4))], 2)
    expect(d.estropeandose).toBe(true)
    expect(loQueSabe(d, 1, 0.95)).toMatchObject({ umbral: 0.7, n: 200 })
  })

  it('mide la calibración: quien dice 0,9 y acierta la mitad está mal calibrado', () => {
    expect(ece(Array.from({ length: 100 }, (_, i) => punto(1, 0.9, i % 10 !== 0)))).toBeCloseTo(0, 5)
    expect(ece(Array.from({ length: 100 }, (_, i) => punto(1, 0.9, i % 2 === 0)))).toBeCloseTo(0.4, 5)
    expect(ece([])).toBe(0)
    expect(contar(Array.from({ length: 100 }, (_, i) => punto(1, 0.9, i % 2 === 0)), 2).brier).toBeCloseTo(0.41, 2)
  })

  it('dice lo que tardó y cómo van las últimas', () => {
    const c = contar(Array.from({ length: 80 }, (_, i) => ({ o: 1, p: 0.8, ok: i >= 20, ms: i < 40 ? 10 : 30 })), 2)
    expect(c.ms).toBe(20)
    expect(c.ultimas).toEqual({ n: 50, aciertos: 50 })
  })
})

describe('el libro del examen', () => {
  const con = (dir: string, o: { topeBytes?: number } = {}) => { let i = 0; return new Examen(dir, { ahora: () => 1_700_000_000_000, nuevoId: () => `id${String(++i).padStart(4, '0')}`, ...o }) }

  it('apunta la pregunta, lo que dijo cada decisor y lo que fue verdad', () => {
    const dir = carpeta(), e = con(dir)
    const id = e.pregunta({ clase: 'permiso:execute', opciones: 2, huella: 'a'.repeat(16) })!
    expect(e.prediccion(id, 'costumbre', [0.1, 0.9], 3)).toBe(true)
    expect(e.prediccion(id, 's1:winnow:e4b@127.0.0.1:11435', [0.7, 0.3], 113)).toBe(true)
    expect(e.cuentas()).toEqual([])                      // sin verdad no cuenta: ni a favor ni en contra
    expect(e.verdad(id, 1)).toBe(true)
    const cuentas = e.cuentas()
    expect(cuentas.map((c) => [c.decisor, c.n, c.aciertos])).toEqual(expect.arrayContaining([['costumbre', 1, 1], ['s1:winnow:e4b@127.0.0.1:11435', 1, 0]]))
    expect(cuentas[0]).toMatchObject({ clase: 'permiso:execute', preguntas: 1, reparto: [0, 1] })
    // y otro Examen sobre la misma carpeta lee lo mismo
    expect(con(dir).cuentas()).toEqual(cuentas)
  })

  it('en el disco solo hay números, la clase, el decisor y la huella sellada', () => {
    const dir = carpeta(), e = con(dir)
    const id = e.pregunta({ clase: 'permiso:execute', opciones: 2, huella: '0123456789abcdef', orden: 'rm -rf ~/secreto', estado: { nota: 'esto-es-privado' } } as never)!
    e.prediccion(id, 'costumbre', [0.25, 0.75])
    e.verdad(id, 0)
    const texto = readFileSync(join(dir, 'examen.jsonl'), 'utf8')
    expect(texto).not.toMatch(/secreto|privado|rm -rf/)
    expect(texto.trim().split('\n').map((l) => JSON.parse(l))).toEqual([
      { v: 1, k: 'q', t: 1_700_000_000_000, id: 'id0001', c: 'permiso:execute', n: 2, h: '0123456789abcdef' },
      { v: 1, k: 'p', id: 'id0001', d: 'costumbre', o: 1, p: 0.75 },
      { v: 1, k: 'v', id: 'id0001', o: 0 },
    ])
  })

  it('la primera verdad manda y de cada decisor vale lo primero que dijo', () => {
    const e = con(carpeta())
    const id = e.pregunta({ clase: 'ruta', opciones: 3 })!
    expect(e.prediccion(id, 'a', [0.2, 0.2, 0.6])).toBe(true)
    expect(e.prediccion(id, 'a', [0.9, 0.05, 0.05])).toBe(false)
    expect(e.verdad(id, 2)).toBe(true)
    expect(e.verdad(id, 0)).toBe(false)
    expect(e.cuentas()[0]).toMatchObject({ decisor: 'a', n: 1, aciertos: 1, reparto: [0, 0, 1] })
  })

  it('no apunta lo que no cuadra', () => {
    const e = con(carpeta())
    expect(e.pregunta({ clase: 'Con Espacios', opciones: 2 })).toBeNull()
    expect(e.pregunta({ clase: 'x', opciones: 1 })).toBeNull()
    const id = e.pregunta({ clase: 'x', opciones: 2, huella: 'no-es-una-huella' })!
    expect(e.prediccion(id, 'a', [0.5, 0.3, 0.2])).toBe(false)        // otro número de opciones
    expect(e.prediccion(id, 'a', [0.5, NaN])).toBe(false)
    expect(e.prediccion(id, 'con espacio', [0.5, 0.5])).toBe(false)
    expect(e.prediccion('no-existe', 'a', [0.5, 0.5])).toBe(false)
    expect(e.verdad(id, 2)).toBe(false)                               // una opción que no hay
    expect(e.verdad('no-existe', 0)).toBe(false)
    expect(e.historia('x', 'no-es-una-huella')).toEqual([])
  })

  it('lee sin fiarse: lo roto, lo de otra versión y lo huérfano se saltan', () => {
    const dir = carpeta()
    writeFileSync(join(dir, 'examen.jsonl'), [
      '{"v":1,"k":"q","t":1,"id":"bien1","c":"x","n":2}',
      '{"v":1,"k":"p","id":"bien1","d":"a","o":1,"p":0.8}',
      '{"v":1,"k":"p","id":"bien1","d":"a","o":0,"p":0.9}',        // repetida: no vale
      '{"v":1,"k":"p","id":"bien1","d":"b","o":5,"p":0.9}',        // una opción que no hay
      '{"v":1,"k":"p","id":"bien1","d":"c","o":1,"p":1.7}',        // no es una probabilidad
      '{"v":2,"k":"v","id":"bien1","o":0}',                        // otra versión
      '{"v":1,"k":"v","id":"huerfana","o":1}',                     // su pregunta ya no está
      '{"v":1,"k":"v","id":"bien1","o":1',                         // a medias
      'esto no es json',
      '{"v":1,"k":"v","id":"bien1","o":1}',
      '{"v":1,"k":"v","id":"bien1","o":0}',                        // una segunda verdad: manda la primera
    ].join('\n'))
    const apuntes = apuntesDe(leerLineas(readFileSync(join(dir, 'examen.jsonl'), 'utf8')))
    expect([...apuntes.keys()]).toEqual(['bien1'])
    expect(cuentasDe(apuntes).map((c) => [c.decisor, c.n, c.aciertos])).toEqual([['a', 1, 1]])
    expect(new Examen(dir).cuentas()).toHaveLength(1)
  })

  it('rota al pasar del tope y guarda una generación anterior', () => {
    const dir = carpeta(), e = con(dir, { topeBytes: 600 })
    const ids: string[] = []
    for (let i = 0; i < 12; i++) { const id = e.pregunta({ clase: 'x', opciones: 2 })!; ids.push(id); e.prediccion(id, 'a', [0.2, 0.8]); e.verdad(id, 1) }
    expect(readdirSync(dir).sort()).toEqual(['examen.1.jsonl', 'examen.jsonl'])
    const enMemoria = e.cuentas()[0].n
    expect(enMemoria).toBeLessThan(12)                 // lo más viejo se fue
    expect(enMemoria).toBeGreaterThan(0)
    expect(con(dir).cuentas()[0].n).toBe(enMemoria)    // y la memoria dice lo mismo que el disco
  })

  it('sin disco sigue contando en memoria', () => {
    const dir = carpeta()
    writeFileSync(join(dir, 'ocupado'), '')
    const e = con(join(dir, 'ocupado', 'dentro'))      // una carpeta que no se puede crear
    const id = e.pregunta({ clase: 'x', opciones: 2 })!
    e.prediccion(id, 'a', [0.1, 0.9]); e.verdad(id, 1)
    expect(e.cuentas()[0]).toMatchObject({ n: 1, aciertos: 1 })
  })

  it('recuerda lo que contestaste a cada huella, en orden y solo con verdad', () => {
    const e = con(carpeta()), h = 'f'.repeat(16)
    for (const v of [1, 1, 0]) e.verdad(e.pregunta({ clase: 'permiso:execute', opciones: 2, huella: h })!, v)
    e.pregunta({ clase: 'permiso:execute', opciones: 2, huella: h })           // sin contestar
    e.verdad(e.pregunta({ clase: 'permiso:fetch', opciones: 2, huella: h })!, 0)   // otra clase
    expect(e.historia('permiso:execute', h)).toEqual([1, 1, 0])
    expect(e.historia('permiso:fetch', h)).toEqual([0])
    expect(e.historia('permiso:execute', 'e'.repeat(16))).toEqual([])
  })
})
