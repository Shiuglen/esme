import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CADENA_VACIA, GENESIS, huella, leer, sellar, type Cadena, type Sellable } from './registro'
import { reducir } from './reductor'

const FIX = join(__dirname, 'fixtures')
const OPERADOR = { tipo: 'persona' as const, nombre: 'operador' }

/** Sella una lista de eventos (cada uno con su aparato) y devuelve el texto y la cadena. */
function escribir(evs: Array<[Sellable, string]>, c: Cadena = CADENA_VACIA) {
  const lineas: string[] = []
  for (const [e, de] of evs) { const s = sellar(c, e, de); lineas.push(s.linea); c = s.cadena }
  return { texto: lineas.join('\n') + '\n', lineas, cadena: c }
}
const base: Array<[Sellable, string]> = [
  [{ tipo: 'dueno', sesion: 'p1', ts: 10 }, 'pc'],
  [{ tipo: 'proyecto', id: 'p1', nombre: 'P', objetivo: 'O', por: OPERADOR, ts: 11 }, 'pc'],
  [{ tipo: 'hilo', id: 'a', titulo: 'A', encargo: 'Haz A', por: OPERADOR, ts: 12 }, 'pc'],
  [{ tipo: 'hilo-estado', hilo: 'a', estado: 'trabajando', ts: 13 }, 'pc'],
]

describe('el registro es el del contrato de sesiones del kit', () => {
  const texto = readFileSync(join(FIX, 'registro-kit.jsonl'), 'utf8')
  const cabeza = readFileSync(join(FIX, 'registro-kit.jsonl.cabeza'), 'utf8').trim()

  it('lee un registro sellado por el código del kit, con su cabeza y su mudanza', () => {
    const l = leer(texto)
    expect(l.problemas).toEqual([])
    expect(l.valida).toBe(true)
    expect(l.cadena.cabeza).toBe(cabeza)
    expect(l.sesion).toBe('p-kit')
    // el traspaso y el dueño que llega son del registro: el proyecto no los ve, pero la época sube y escribe el 101
    expect(l.cadena).toMatchObject({ epoca: 2, dueno: 'servidor-remoto', cerrada: false })
    expect(l.mudandose).toBeNull()
    expect(l.eventos.map((e) => [e.n, e.tipo, e.ts])).toEqual([[1, 'proyecto', 1001], [2, 'hilo', 1002], [3, 'hilo-estado', 1003], [4, 'nota', 1004], [7, 'hilo-estado', 1007]])
    expect(reducir(l.eventos)!.hilos.a.estado).toBe('hecho')
  })

  it('sella lo mismo que el kit, byte a byte (acentos, emoji y el orden de las claves incluidos)', () => {
    const kit = texto.trimEnd().split('\n')
    let c: Cadena = CADENA_VACIA
    for (const linea of kit) {
      const { n: _n, epoca: _e, de, ant: _a, ...ev } = JSON.parse(linea)
      const s = sellar(c, ev, de)
      expect(s.linea).toBe(linea)
      c = s.cadena
    }
    expect(c.cabeza).toBe(cabeza)
  })

  it('la huella es sha256(anterior + salto + línea) en UTF-8', () => {
    // calculado aparte (python: hashlib.sha256(('0'*64 + '\\nñ').encode()).hexdigest())
    expect(huella(GENESIS, 'ñ')).toBe('48b1ecd678d7b9a6efa7afb20089b558d5baf1887d06045edaccee10ad2f1a21')
  })
})

describe('sellar: un solo escritor', () => {
  it('lo primero es un dueño', () => {
    expect(() => sellar(CADENA_VACIA, { tipo: 'proyecto', id: 'p', nombre: 'P', objetivo: 'O', por: OPERADOR }, 'pc')).toThrow(/dueno/)
  })
  it('solo escribe el dueño, y tras el cierre solo cabe un dueño que lo reabra', () => {
    const { cadena } = escribir(base)
    expect(() => sellar(cadena, { tipo: 'hilo-tarea', hilo: 'a', tarea: 't' }, 'portatil')).toThrow(/no es el dueño/)
    const cerrado = sellar(cadena, { tipo: 'cierre' }, 'pc').cadena
    expect(() => sellar(cerrado, { tipo: 'hilo-tarea', hilo: 'a', tarea: 't' }, 'pc')).toThrow(/cerrado/)
    const reabierto = sellar(cerrado, { tipo: 'dueno' }, 'portatil').cadena
    expect(reabierto).toMatchObject({ epoca: 2, dueno: 'portatil', cerrada: false })
  })
  it('las claves del sobre no pueden ser campos de un evento', () => {
    const { cadena } = escribir(base)
    for (const k of ['n', 'epoca', 'de', 'ant']) {
      expect(() => sellar(cadena, { tipo: 'hilo-tarea', hilo: 'a', tarea: 't', [k]: 1 } as unknown as Sellable, 'pc')).toThrow(/sobre/)
    }
  })
})

describe('leer: lo que no cuadra se dice, y una sola vez', () => {
  it('una línea cambiada se nota en la siguiente, y solo ahí', () => {
    const { lineas } = escribir([...base, [{ tipo: 'hilo-tarea', hilo: 'a', tarea: 't1', ts: 14 }, 'pc'], [{ tipo: 'hilo-tarea', hilo: 'a', tarea: 't2', ts: 15 }, 'pc']])
    lineas[2] = lineas[2].replace('Haz A', 'Haz B')
    const l = leer(lineas.join('\n'))
    expect(l.valida).toBe(false)
    expect(l.problemas).toHaveLength(1)
    expect(l.problemas[0].linea).toBe(3)
    // lo que no casa con la cadena se queda: no se sabe qué línea cambió
    expect(l.eventos.map((e) => e.tipo)).toEqual(['proyecto', 'hilo', 'hilo-estado', 'hilo-tarea', 'hilo-tarea'])
  })
  it('una línea quitada se nota, y se sigue desde lo que dicen las de detrás', () => {
    const { lineas } = escribir([...base, [{ tipo: 'hilo-tarea', hilo: 'a', tarea: 't1', ts: 14 }, 'pc'], [{ tipo: 'hilo-tarea', hilo: 'a', tarea: 't2', ts: 15 }, 'pc']])
    lineas.splice(3, 1)
    const l = leer(lineas.join('\n') + '\n')
    expect(l.problemas).toHaveLength(1)
    expect(l.problemas[0].problema).toMatch(/dice ser la 4/)
  })
  it('lo que escribe un dueño viejo tras la mudanza se rechaza', () => {
    const { texto, cadena } = escribir([...base, [{ tipo: 'traspaso', a: '101', ts: 14 }, 'pc'], [{ tipo: 'dueno', ts: 15 }, '101']])
    // el portátil despierta con la cadena de antes de mudarse y escribe con su época 1
    const viejo = JSON.stringify({ n: cadena.n, epoca: 1, de: 'pc', ts: 16, ant: cadena.cabeza, tipo: 'hilo-estado', hilo: 'a', estado: 'parado' })
    const l = leer(texto + viejo + '\n')
    expect(l.problemas.map((p) => p.problema)).toEqual([expect.stringMatching(/época vieja/)])
    expect(reducir(l.eventos)!.hilos.a.estado).toBe('trabajando')
  })
  it('un dueño que no sube la época no toma el proyecto, y tras el cierre nadie más escribe', () => {
    const { texto, cadena } = escribir(base)
    const mismo = JSON.stringify({ n: cadena.n, epoca: 1, de: 'intruso', ts: 14, ant: cadena.cabeza, tipo: 'dueno' })
    const l = leer(texto + mismo + '\n')
    expect(l.problemas.map((p) => p.problema)).toEqual([expect.stringMatching(/subir la época/)])
    expect(l.cadena.dueno).toBe('pc')
    const cerrado = escribir([[{ tipo: 'cierre', ts: 14 }, 'pc']], cadena)
    const tarde = JSON.stringify({ n: cerrado.cadena.n, epoca: 1, de: 'pc', ts: 15, ant: cerrado.cadena.cabeza, tipo: 'hilo-estado', hilo: 'a', estado: 'parado' })
    const l2 = leer(texto + cerrado.texto + tarde + '\n')
    expect(l2.problemas.map((p) => p.problema)).toEqual([expect.stringMatching(/tras el cierre/)])
    expect(reducir(l2.eventos)!.hilos.a.estado).toBe('trabajando')
  })
  it('a mitad de una mudanza, el registro dice a quién se muda', () => {
    const { texto } = escribir([...base, [{ tipo: 'traspaso', a: '101', ts: 14 }, 'pc']])
    expect(leer(texto).mudandose).toBe('101')
  })
  it('una última línea cortada por un apagón se deja fuera y se dice dónde acaba lo bueno', () => {
    const { texto } = escribir(base)
    const l = leer(texto + '{"n":4,"epoca":1,"de":"pc","ts":1')
    expect(l.valida).toBe(true)
    expect(l.cortada).toBe(true)
    expect(l.aceptado).toBe(texto.length)
    expect(l.eventos).toHaveLength(3)
  })
  it('una línea rota en medio es un problema, no un corte', () => {
    const { lineas } = escribir(base)
    const l = leer([lineas[0], lineas[1], 'esto no es json', lineas[2], lineas[3]].join('\n') + '\n')
    expect(l.cortada).toBe(false)
    expect(l.problemas.some((p) => /no es JSON/.test(p.problema))).toBe(true)
  })
  it('CRLF de Windows, el BOM y las líneas en blanco no cambian nada', () => {
    const { texto, cadena } = escribir(base)
    const l = leer('﻿' + texto.replace(/\n/g, '\r\n\r\n'))
    expect(l.valida).toBe(true)
    expect(l.cadena.cabeza).toBe(cadena.cabeza)
  })
  it('un tipo del futuro se conserva en el registro y el proyecto lo cuenta como ignorado', () => {
    const { texto } = escribir([...base, [{ tipo: 'holograma', algo: 1, ts: 14 } as unknown as Sellable, 'pc']])
    const l = leer(texto)
    expect(l.valida).toBe(true)
    expect(l.eventos.at(-1)!.tipo).toBe('holograma')
    expect(reducir(l.eventos)!.ignorados).toBe(1)
  })
  it('sin hora en el sobre, el evento hereda la última que se vio', () => {
    const { texto } = escribir([...base, [{ tipo: 'hilo-tarea', hilo: 'a', tarea: 't' }, 'pc']])
    expect(leer(texto).eventos.at(-1)!.ts).toBe(13)
  })
  it('un registro vacío es un registro sin dueño', () => {
    expect(leer('')).toMatchObject({ eventos: [], valida: true, cadena: { n: 0, cabeza: GENESIS, dueno: null } })
  })
})
