import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { asignarRefs, hacerFoto, interactivosDe, memoriaRefs, textoPlano } from './foto'
import type { CrudoPagina, NodoPagina } from './tipos'

// Un árbol de verdad: lo sacó el guion de la foto (guiones.ts) de muestras/pagina.html, en el Electron de la app.
const MUESTRA: CrudoPagina = JSON.parse(readFileSync(new URL('./muestras/arbol.json', import.meta.url), 'utf8'))
const copia = (): CrudoPagina => JSON.parse(JSON.stringify(MUESTRA))
const boton = (pid: number, nombre: string): NodoPagina => ({ pid, rol: 'button', nombre })
const crudo = (doc: string, hijos: NodoPagina[]): CrudoPagina => ({ doc, url: 'https://x.ejemplo/', titulo: 'X', vista: { y: 0, alto: 500, v: 500 }, arbol: { rol: '', hijos } })

describe('la foto de la página', () => {
  it('un árbol de muestra da un texto compacto con una referencia por cosa que se toca', () => {
    const f = hacerFoto(MUESTRA, memoriaRefs())
    expect(f.texto.split('\n')).toEqual([
      'Tienda de prueba — https://tienda.ejemplo/ (vista 26 % de la página; hay más abajo)',
      '[navegación]',
      ' e1 enlace «Inicio»',
      ' e2 enlace «Ayuda»',
      '# Tienda de prueba',
      'Bienvenida a la tienda de prueba. Aquí no se cobra nada.',
      '[formulario]',
      ' e3 campo «Correo» (email, obligatorio)',
      ' e4 campo «Contraseña» (contraseña)',
      ' e5 casilla «Recordarme» (sin marcar)',
      ' e6 botón «Entrar» (envía el formulario)',
      '[formulario]',
      ' e7 campo «Número de tarjeta» (pago)',
      ' e8 lista «País» = "España" (España / Portugal / Francia)',
      ' e9 botón «Pagar 20 €» (envía el formulario)',
      '[formulario]',
      ' e10 buscador «Buscar productos»',
      ' e11 botón «Buscar» (envía el formulario)',
      'e12 botón «Añadir al carrito»',
      'e13 botón «Ver ofertas»',
    ])
    expect(f.texto.length).toBeLessThan(800)   // ~200 fichas por una página con tres formularios
    expect(f.texto).not.toContain('escondido')  // display:none no se ve, ni se toca
    expect(f.elementos).toHaveLength(13)
  })

  it('el texto lejos de la vista solo sale si se pide la foto entera', () => {
    expect(hacerFoto(MUESTRA, memoriaRefs()).texto).not.toContain('Texto al final')
    expect(hacerFoto(MUESTRA, memoriaRefs(), { todo: true }).texto).toContain('Texto al final de la página.')
    expect(textoPlano(MUESTRA)).toContain('Texto al final de la página.')
  })

  it('sabe qué formulario pide contraseña y cuál un pago', () => {
    const f = hacerFoto(MUESTRA, memoriaRefs())
    const de = (ref: string) => f.formularios.find((x) => x.pid === f.elementos.find((e) => e.ref === ref)!.form)
    expect(de('e6')).toMatchObject({ contrasena: true, pago: false })
    expect(de('e9')).toMatchObject({ contrasena: false, pago: true })
    expect(de('e11')).toMatchObject({ contrasena: false, pago: false })
  })

  it('con demasiados elementos se callan los de fuera de vista, y lo dice', () => {
    const hijos = Array.from({ length: 10 }, (_, i) => ({ ...boton(i + 1, `B${i}`), ...(i >= 5 ? { estados: ['fuera de vista'] } : {}) }))
    const f = hacerFoto(crudo('d', hijos), memoriaRefs(), { maxElementos: 7 })
    expect(f.texto).toContain('e5 botón «B4»')
    expect(f.texto).toContain('e7 botón «B6»')
    expect(f.texto).not.toContain('«B7»')
    expect(f.texto).toContain('(y 3 elementos más fuera de vista')
  })
})

describe('las referencias son estables entre dos fotos', () => {
  it('la misma página da las mismas referencias', () => {
    const mem = memoriaRefs()
    const a = hacerFoto(copia(), mem).elementos.map((e) => e.ref)
    const b = hacerFoto(copia(), mem).elementos.map((e) => e.ref)
    expect(b).toEqual(a)
  })

  it('si la página rehace un botón igual (React), conserva su referencia; lo nuevo estrena número', () => {
    const mem = memoriaRefs()
    hacerFoto(copia(), mem)
    const c = copia()
    const cambia = interactivosDe(c.arbol).find((n) => n.nombre === 'Añadir al carrito')!
    cambia.pid = 99                                    // el nodo es otro, el botón es el mismo
    ;(c.arbol!.hijos![1].hijos!).push(boton(100, 'Vaciar'))
    const f = hacerFoto(c, mem)
    expect(f.elementos.find((e) => e.pid === 99)!.ref).toBe('e12')
    expect(f.elementos.find((e) => e.pid === 100)!.ref).toBe('e14')
  })

  it('entre dos botones iguales, el que sigue vivo conserva la suya aunque el otro desaparezca', () => {
    const mem = memoriaRefs()
    hacerFoto(crudo('d', [boton(1, 'Más'), boton(2, 'Más')]), mem)
    const f = hacerFoto(crudo('d', [boton(2, 'Más')]), mem)
    expect(f.elementos[0].ref).toBe('e2')              // por su firma («Más», el primero) se habría llevado la e1
  })

  it('una referencia que se fue no se le da a otra cosa', () => {
    const mem = memoriaRefs()
    hacerFoto(crudo('d', [boton(1, 'Uno'), boton(2, 'Dos')]), mem)
    const f = hacerFoto(crudo('d', [boton(1, 'Uno'), boton(3, 'Tres')]), mem)
    expect(f.elementos.map((e) => e.ref)).toEqual(['e1', 'e3'])
  })

  it('en otro documento los números de la página no valen: manda la firma', () => {
    const mem = memoriaRefs()
    hacerFoto(crudo('d1', [boton(1, 'Inicio'), boton(2, 'Buscar')]), mem)
    const f = hacerFoto(crudo('d2', [boton(1, 'Salir'), boton(2, 'Buscar')]), mem)
    expect(f.elementos.map((e) => e.ref)).toEqual(['e3', 'e2'])   // «Salir» no hereda la e1 de «Inicio»
  })

  it('asignarRefs no repite una referencia en la misma foto', () => {
    const mem = memoriaRefs()
    const r = asignarRefs(mem, 'd', [boton(1, 'A'), boton(2, 'A'), boton(3, 'A')])
    expect(new Set(r.values()).size).toBe(3)
  })
})
