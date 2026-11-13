import { describe, expect, it } from 'vitest'
import { recogerFallosDeLaVentana } from './fallos-ventana'

function ventanaDeMentira() {
  const oyentes = new Map<string, Set<(e: Event) => void>>()
  return {
    addEventListener: ((t: string, f: (e: Event) => void) => { oyentes.set(t, (oyentes.get(t) ?? new Set()).add(f)) }) as Window['addEventListener'],
    removeEventListener: ((t: string, f: (e: Event) => void) => { oyentes.get(t)?.delete(f) }) as Window['removeEventListener'],
    emitir(t: string, e: unknown) { for (const f of oyentes.get(t) ?? []) f(e as Event) },
  }
}

describe('lo que falla en la ventana llega al informe de fallos', () => {
  it('un error sin atender y una promesa rechazada, con su nombre, su mensaje y su pila', () => {
    const w = ventanaDeMentira(), vistos: any[] = []
    recogerFallosDeLaVentana({ ventana: w, anotar: (x) => vistos.push(x) })
    w.emitir('error', { error: new TypeError('x no es una función'), message: 'Uncaught TypeError' })
    w.emitir('unhandledrejection', { reason: 'se acabó' })
    expect(vistos[0]).toMatchObject({ tipo: 'excepcion', nombre: 'TypeError', mensaje: 'x no es una función' })
    expect(vistos[0].pila).toContain('TypeError')
    expect(vistos[1]).toMatchObject({ tipo: 'promesa', mensaje: 'se acabó' })
  })

  it('sin objeto de error (un script de otro origen), vale el mensaje del evento', () => {
    const w = ventanaDeMentira(), vistos: any[] = []
    recogerFallosDeLaVentana({ ventana: w, anotar: (x) => vistos.push(x) })
    w.emitir('error', { error: null, message: 'Script error.' })
    expect(vistos[0]).toMatchObject({ tipo: 'excepcion', mensaje: 'Script error.' })
  })

  it('el aviso de ResizeObserver no es un fallo', () => {
    const w = ventanaDeMentira(), vistos: unknown[] = []
    recogerFallosDeLaVentana({ ventana: w, anotar: (x) => vistos.push(x) })
    w.emitir('error', { error: null, message: 'ResizeObserver loop completed with undelivered notifications.' })
    expect(vistos).toEqual([])
  })

  it('con tope: el mismo error en cada fotograma no pasa de 20 por minuto', () => {
    let t = 0
    const w = ventanaDeMentira(), vistos: unknown[] = []
    recogerFallosDeLaVentana({ ventana: w, anotar: (x) => vistos.push(x), ahora: () => t })
    for (let i = 0; i < 500; i++) w.emitir('error', { error: new Error('bucle') })
    expect(vistos).toHaveLength(20)
    t = 60_000
    w.emitir('error', { error: new Error('bucle') })
    expect(vistos).toHaveLength(21)
  })

  it('si anotar lanza, no se convierte en otro error; y se puede dejar de escuchar', () => {
    const w = ventanaDeMentira()
    let n = 0
    const quitar = recogerFallosDeLaVentana({ ventana: w, anotar: () => { n++; throw new Error('puente roto') } })
    expect(() => w.emitir('error', { error: new Error('a') })).not.toThrow()
    quitar()
    w.emitir('error', { error: new Error('b') })
    expect(n).toBe(1)
  })
})
