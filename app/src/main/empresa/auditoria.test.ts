import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { existsSync, readdirSync, readFileSync, writeFileSync, appendFileSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { aCsv, Auditoria, encadenar, GENESIS, huellaCarpeta, limpiar, verificar, type HechoAuditoria } from './auditoria'

const T0 = Date.UTC(2026, 10, 14, 10, 0, 0)
let dir = ''
let reloj = T0
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'esme-auditoria-')); reloj = T0 })
afterEach(async () => { await rm(dir, { recursive: true, force: true }) })

const lanzar = (tarea: string): HechoAuditoria => ({ tipo: 'lanzar', tarea, proveedor: 'claude', modelo: 'claude-sonnet-4-5', esfuerzo: 'normal', carpeta: huellaCarpeta('/home/ana/web', 'acme'), coste: 0.12 })
const cadena = (n: number) => {
  const lineas: string[] = []
  let antes: { n: number; h: string } | null = null
  for (let i = 0; i < n; i++) {
    const r: NonNullable<ReturnType<typeof encadenar>> = encadenar(antes, lanzar(`t${i}`), 'ana', T0 + i * 1000)!
    lineas.push(r.linea); antes = { n: r.entrada.n, h: r.entrada.h }
  }
  return lineas
}

describe('limpiar: solo clases, ids y números', () => {
  it('lo que no está en la lista no llega al disco: ni el texto de la tarea ni rutas', () => {
    const x = limpiar({ tipo: 'lanzar', tarea: 'k3x9', texto: 'arregla el login de clientes.txt', ruta: '/home/ana/secreto' } as never)
    expect(x).toEqual({ tipo: 'lanzar', tarea: 'k3x9' })
  })
  it('un id con espacios o saltos (texto libre) se cae; un número raro, también', () => {
    expect(limpiar({ tipo: 'bloqueo', regla: 'proveedor vetado\nsecreto', coste: Number.NaN, ficheros: -1 })).toEqual({ tipo: 'bloqueo' })
  })
  it('un tipo que no conoce no se anota', () => {
    expect(limpiar({ tipo: 'charla' } as never)).toBeNull()
  })
  it('la carpeta va por su huella, que no deja leer la ruta', () => {
    const h = huellaCarpeta('/home/ana/web', 'acme')
    expect(h).toMatch(/^[0-9a-f]{16}$/)
    expect(h).toBe(huellaCarpeta('/home/ana/web', 'acme'))
    expect(h).not.toBe(huellaCarpeta('/home/ana/otra', 'acme'))
  })
})

describe('la cadena', () => {
  it('cada entrada lleva el sha256 de la anterior; la primera, el génesis', () => {
    const ls = cadena(3).map((l) => JSON.parse(l))
    expect(ls[0].prev).toBe(GENESIS)
    expect(ls[1].prev).toBe(ls[0].h)
    expect(ls[2].prev).toBe(ls[1].h)
    expect(ls.map((e) => e.n)).toEqual([1, 2, 3])
  })
  it('intacta, verifica entera', () => {
    expect(verificar(cadena(5))).toMatchObject({ ok: true, entradas: 5, cabeza: { n: 5 } })
  })
  it('un byte cambiado en la línea 3: se rompe en la 3', () => {
    const ls = cadena(5)
    ls[2] = ls[2].replace('"coste":0.12', '"coste":0.13')
    expect(verificar(ls)).toMatchObject({ ok: false, linea: 3, entradas: 2 })
  })
  it('cualquier byte de la línea 4 que se cambie la rompe en la 4', () => {
    const original = cadena(6)
    for (let k = 0; k < original[3].length; k++) {
      const ls = [...original]
      const c = ls[3].charCodeAt(k)
      ls[3] = ls[3].slice(0, k) + String.fromCharCode(c === 0x61 ? 0x62 : 0x61) + ls[3].slice(k + 1)
      if (ls[3] === original[3]) continue
      const r = verificar(ls)
      expect(r.ok, `byte ${k}`).toBe(false)
      expect(!r.ok && r.linea, `byte ${k}`).toBe(4)
    }
  })
  it('recalcular la huella de una línea retocada no basta: la siguiente ya no la sigue', () => {
    const ls = cadena(4)
    const e = JSON.parse(ls[1]); e.coste = 99
    const { h: _, ...cuerpo } = e
    const r = encadenar({ n: 1, h: JSON.parse(ls[0]).h }, { ...cuerpo }, 'ana', Date.parse(e.t))!
    ls[1] = r.linea
    expect(verificar(ls)).toMatchObject({ ok: false, linea: 3, motivo: expect.stringContaining('no sigue') })
  })
  it('un número que salta, aunque enlace bien, se nota', () => {
    const ls = cadena(1)
    const h1 = JSON.parse(ls[0]).h
    ls.push(encadenar({ n: 4, h: h1 }, lanzar('x'), 'ana', T0 + 5000)!.linea)
    expect(verificar(ls)).toMatchObject({ ok: false, linea: 2, motivo: expect.stringContaining('salta') })
  })
  it('quitar una línea o cambiar dos de sitio se nota', () => {
    const ls = cadena(5)
    expect(verificar([ls[0], ls[2], ls[3]])).toMatchObject({ ok: false, linea: 2 })
    expect(verificar([ls[0], ls[2], ls[1], ls[3]])).toMatchObject({ ok: false, linea: 2 })
  })
  it('espacios añadidos (mismo JSON, otros bytes) también se notan', () => {
    const ls = cadena(3)
    ls[1] = ls[1].replace('{', '{ ')
    expect(verificar(ls)).toMatchObject({ ok: false, linea: 2, motivo: expect.stringContaining('retocada') })
  })
})

describe('CSV', () => {
  it('cabecera fija y una fila por entrada, con sus huellas', () => {
    const es = cadena(2).map((l) => JSON.parse(l))
    const csv = aCsv(es).trim().split('\n')
    expect(csv[0].split(',').slice(0, 4)).toEqual(['n', 't', 'quien', 'tipo'])
    expect(csv).toHaveLength(3)
    expect(csv[1]).toContain(es[0].h)
  })
  it('lo que empieza por = no se ejecuta en una hoja de cálculo', () => {
    expect(aCsv([{ n: 1, t: 'x', quien: '=HYPERLINK("a")', tipo: 'lanzar', v: 1, prev: '', h: '' }])).toContain(`"'=HYPERLINK(""a"")"`)
  })
})

describe('Auditoria: guardado, rotación y poda', () => {
  const nueva = (tope?: number) => new Auditoria(dir, { ahora: () => reloj, ...(tope ? { topeBytes: tope } : {}) })

  it('anota solo-añadir y verifica', () => {
    const a = nueva()
    for (let i = 0; i < 4; i++) { a.anotar(lanzar(`t${i}`), 'ana'); reloj += 1000 }
    expect(a.verificar()).toMatchObject({ ok: true, entradas: 4 })
    expect(a.leer()).toHaveLength(4)
    expect(a.cabeza()?.n).toBe(4)
  })
  it('otra instancia sigue la cadena donde iba (al reiniciar Esme)', () => {
    nueva().anotar(lanzar('a'), 'ana')
    const b = nueva(); b.anotar(lanzar('b'), 'ana')
    expect(b.verificar()).toMatchObject({ ok: true, entradas: 2 })
  })
  it('rota por tamaño con la cadena enlazada entre ficheros', () => {
    const a = nueva(600)
    for (let i = 0; i < 10; i++) a.anotar(lanzar(`t${i}`), 'ana')
    const fs = a.ficheros()
    expect(fs.length).toBeGreaterThan(2)
    const primeraDelSegundo = JSON.parse(readFileSync(fs[1].ruta, 'utf8').split('\n')[0])
    const lineasPrimero = readFileSync(fs[0].ruta, 'utf8').trim().split('\n')
    expect(primeraDelSegundo.prev).toBe(JSON.parse(lineasPrimero.at(-1)!).h)
    expect(a.verificar()).toMatchObject({ ok: true, entradas: 10 })
  })
  it('un byte cambiado en el segundo fichero: dice la línea y el fichero', () => {
    const a = nueva(600)
    for (let i = 0; i < 10; i++) a.anotar(lanzar(`t${i}`), 'ana')
    const f = a.ficheros()[1]
    const ls = readFileSync(f.ruta, 'utf8').split('\n')
    ls[0] = ls[0].replace('"t', '"x')
    writeFileSync(f.ruta, ls.join('\n'))
    const total = readFileSync(a.ficheros()[0].ruta, 'utf8').trim().split('\n').length
    expect(a.verificar()).toMatchObject({ ok: false, linea: total + 1, fichero: 'auditoria-000002.jsonl' })
  })
  it('borrar un fichero del medio se nota', () => {
    const a = nueva(600)
    for (let i = 0; i < 12; i++) a.anotar(lanzar(`t${i}`), 'ana')
    const fs = a.ficheros()
    unlinkSync(fs[1].ruta)
    expect(nueva(600).verificar()).toMatchObject({ ok: false, motivo: expect.stringContaining('no sigue') })
  })
  it('una línea cortada (corte de luz) se señala y lo siguiente empieza en su línea', () => {
    const a = nueva()
    a.anotar(lanzar('a'), 'ana')
    appendFileSync(a.ficheros()[0].ruta, '{"n":2,"t":')
    const b = nueva(); b.anotar(lanzar('b'), 'ana')
    expect(b.verificar()).toMatchObject({ ok: false, linea: 2 })
    expect(b.leer()).toHaveLength(2)
  })
  it('la poda borra ficheros enteros pasada la retención y la cadena sigue verificando', () => {
    const a = nueva(600)
    for (let i = 0; i < 6; i++) a.anotar(lanzar(`viejo${i}`), 'ana')
    reloj += 400 * 86_400_000
    for (let i = 0; i < 3; i++) a.anotar(lanzar(`nuevo${i}`), 'ana')
    const antes = a.ficheros().length
    const borrados = a.podar(365)
    expect(borrados).toBeGreaterThan(0)
    expect(a.ficheros().length).toBe(antes - borrados)
    expect(existsSync(join(dir, 'poda.json'))).toBe(true)
    expect(a.verificar()).toMatchObject({ ok: true })
    const quedan = a.leer().map((e) => e.tarea)
    expect(quedan.slice(-3)).toEqual(['nuevo0', 'nuevo1', 'nuevo2'])
    expect(quedan.length).toBeLessThan(9)
  })
  it('sin poda.json, que falte el primer fichero se nota', () => {
    const a = nueva(600)
    for (let i = 0; i < 8; i++) a.anotar(lanzar(`t${i}`), 'ana')
    unlinkSync(a.ficheros()[0].ruta)
    expect(nueva(600).verificar()).toMatchObject({ ok: false, motivo: expect.stringContaining('faltan') })
  })
  it('exporta JSONL que vuelve a verificar, y CSV', () => {
    const a = nueva(600)
    for (let i = 0; i < 5; i++) a.anotar(lanzar(`t${i}`), 'ana')
    const jsonl = a.exportar('jsonl')
    expect(verificar(jsonl.split('\n'))).toMatchObject({ ok: true, entradas: 5 })
    expect(a.exportar('csv').trim().split('\n')).toHaveLength(6)
  })
  it('lee por fechas', () => {
    const a = nueva()
    a.anotar(lanzar('a'), 'ana'); reloj += 10_000; a.anotar(lanzar('b'), 'ana')
    expect(a.leer({ desde: T0 + 5000 }).map((e) => e.tarea)).toEqual(['b'])
    expect(a.leer({ hasta: T0 + 5000 }).map((e) => e.tarea)).toEqual(['a'])
  })
  it('sin poder escribir, no rompe a quien anota', () => {
    writeFileSync(join(dir, 'tapon'), 'x')
    const a = new Auditoria(join(dir, 'tapon', 'dentro'))
    expect(a.anotar(lanzar('a'), 'ana')).toBeNull()
    expect(readdirSync(dir)).toEqual(['tapon'])
  })
})
