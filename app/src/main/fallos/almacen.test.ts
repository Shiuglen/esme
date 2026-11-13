import { describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crearAlmacen } from './almacen'
import type { Fallo } from './nucleo'

const carpeta = () => mkdtempSync(join(tmpdir(), 'fallos-'))
const fallo = (huella: string, mensaje = 'algo'): Fallo => ({ huella, proceso: 'principal', tipo: 'excepcion', mensaje, pila: '' })
const v = { version: '0.2.0', tras_actualizar: false }

function conReloj() {
  let t = Date.parse('2026-11-13T06:00:00.000Z')
  const timers: (() => void)[] = []
  return {
    ahora: () => new Date(t),
    pasar(ms: number) { t += ms },
    reloj: { setTimeout: ((f: () => void) => { timers.push(f); return { unref() {} } }) as unknown as typeof setTimeout, clearTimeout: (() => {}) as typeof clearTimeout },
    disparar() { while (timers.length) timers.shift()!() },
  }
}

describe('el almacén de fallos', () => {
  it('agrupa por huella y versión: la misma suma veces, otra versión es otra fila', () => {
    const f = join(carpeta(), 'fallos.json')
    const a = crearAlmacen(() => f)
    expect(a.anotar(fallo('a'), v).nuevo).toBe(true)
    expect(a.anotar(fallo('a', 'otra vez'), v).nuevo).toBe(false)
    expect(a.anotar(fallo('a'), { ...v, version: '0.3.0' }).nuevo).toBe(true)
    const l = a.lista()
    expect(l).toHaveLength(2)
    expect(l.find((x) => x.version === '0.2.0')).toMatchObject({ veces: 2, mensaje: 'otra vez', enviadas: 0 })
  })

  it('se guarda en disco y se vuelve a leer', () => {
    const f = join(carpeta(), 'registro', 'fallos.json')
    const a = crearAlmacen(() => f)
    a.anotar(fallo('a'), v)
    a.volcar()
    const b = crearAlmacen(() => f)
    expect(b.lista()[0]).toMatchObject({ huella: 'a', veces: 1 })
    expect(JSON.parse(readFileSync(f, 'utf8')).formato).toBe(1)
  })

  it('un fichero roto no lanza: se empieza de cero', () => {
    const f = join(carpeta(), 'fallos.json')
    writeFileSync(f, '{ esto no es json')
    const a = crearAlmacen(() => f)
    expect(a.lista()).toEqual([])
    expect(() => a.anotar(fallo('a'), v)).not.toThrow()
    writeFileSync(f, JSON.stringify({ formato: 1, modo: 'raro', fallos: [{ nada: 1 }, null] }))
    const b = crearAlmacen(() => f)
    expect(b.lista()).toEqual([])
    expect(b.modo()).toBe('preguntar')
  })

  it('la ruta se pide al escribir, no al crear (Esme Dev cambia su carpeta de datos después de arrancar)', () => {
    const c = carpeta()
    let ruta = join(c, 'antes', 'fallos.json')
    const a = crearAlmacen(() => ruta)
    ruta = join(c, 'despues', 'fallos.json')
    a.anotar(fallo('a'), v)
    a.volcar()
    expect(existsSync(join(c, 'despues', 'fallos.json'))).toBe(true)
    expect(existsSync(join(c, 'antes', 'fallos.json'))).toBe(false)
  })

  it('un fallo en bucle no escribe mil veces: como mucho una por segundo, y lo último llega al disco', () => {
    const f = join(carpeta(), 'fallos.json')
    const r = conReloj()
    const a = crearAlmacen(() => f, { ahora: r.ahora, reloj: r.reloj })
    a.anotar(fallo('a'), v)                       // la primera, ya
    for (let i = 0; i < 50; i++) a.anotar(fallo('a'), v)
    expect(JSON.parse(readFileSync(f, 'utf8')).fallos[0].veces).toBe(1)
    r.pasar(1000); r.disparar()
    expect(JSON.parse(readFileSync(f, 'utf8')).fallos[0].veces).toBe(51)
  })

  it('pendientes: lo no enviado y lo que volvió a pasar; lo enviado cuenta hasta las veces que había al enviar', () => {
    const a = crearAlmacen(() => join(carpeta(), 'fallos.json'))
    a.anotar(fallo('a'), v); a.anotar(fallo('a'), v); a.anotar(fallo('b'), v)
    expect(a.pendientes().map((x) => x.huella).sort()).toEqual(['a', 'b'])
    a.marcarEnviados([{ huella: 'a', version: '0.2.0', veces: 2 }])
    expect(a.pendientes().map((x) => x.huella)).toEqual(['b'])
    a.anotar(fallo('a'), v)
    const p = a.pendientes().find((x) => x.huella === 'a')!
    expect(p.veces - p.enviadas).toBe(1)
  })

  it('tope de fallos distintos: se va primero lo enviado y lo más viejo', () => {
    const r = conReloj()
    const a = crearAlmacen(() => join(carpeta(), 'fallos.json'), { tope: 3, ahora: r.ahora, reloj: r.reloj })
    a.anotar(fallo('viejo-enviado'), v); r.pasar(10)
    a.anotar(fallo('viejo'), v); r.pasar(10)
    a.anotar(fallo('medio'), v); r.pasar(10)
    a.marcarEnviados([{ huella: 'viejo-enviado', version: '0.2.0', veces: 1 }])
    a.anotar(fallo('nuevo'), v)
    expect(a.lista().map((x) => x.huella).sort()).toEqual(['medio', 'nuevo', 'viejo'])
    a.anotar(fallo('otro'), v)
    expect(a.lista().map((x) => x.huella).sort()).toEqual(['medio', 'nuevo', 'otro'])
  })

  it('borrar vacía la lista pero se queda el modo', () => {
    const a = crearAlmacen(() => join(carpeta(), 'fallos.json'))
    a.ponerModo('siempre')
    a.anotar(fallo('a'), v)
    a.borrar()
    expect(a.lista()).toEqual([])
    expect(a.modo()).toBe('siempre')
  })
})
