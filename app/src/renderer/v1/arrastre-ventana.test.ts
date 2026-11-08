// LA VENTANA SE ARRASTRA: Esme abre sin marco del sistema (titleBarStyle 'hidden' en main/index.ts), así que en Linux y
// Windows la ventana solo se mueve desde lo que lleva `barra-ventana` (app-region: drag, en styles/esme.css). La
// interfaz clásica la tenía en su barra superior; Oficio y la bienvenida del primer arranque, no, y la ventana no se
// podía mover (8-nov, en el portátil de operador, con Esme Dev instalada). Este test lo vigila en cada superficie que ocupa
// la ventana entera.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const RAIZ = join(import.meta.dirname, '..')
const leer = (ruta: string) => readFileSync(join(RAIZ, ruta), 'utf8')

describe('la ventana se arrastra desde cada superficie de pantalla completa', () => {
  it('la barra de arriba de Oficio es la barra de la ventana', () => {
    expect(leer('v1/OficioApp.tsx')).toMatch(/<header className="barra-ventana[ "]/)
  })

  it('la bienvenida del primer arranque deja una franja para arrastrar, con «Saltar» dentro', () => {
    const arranque = leer('v1/Arranque.tsx')
    const franja = arranque.indexOf('barra-ventana')
    expect(franja).toBeGreaterThan(-1)
    // «Saltar» vive en la franja (así no queda debajo de los botones de la ventana y no se arrastra al pulsarlo)
    expect(arranque.indexOf('aria-label="Saltar la bienvenida"')).toBeGreaterThan(franja)
  })

  it('lo que se pulsa o se escribe dentro de la barra no arrastra la ventana', () => {
    const css = leer('styles/esme.css')
    const regla = css.match(/\.barra-ventana :is\(([^)]*)\)\s*\{[^}]*no-drag/)
    expect(regla, 'falta la regla no-drag de .barra-ventana').not.toBeNull()
    for (const sel of ['button', 'a', 'input', 'select', 'textarea', '[role="menu"]', '[role="listbox"]']) expect(regla![1]).toContain(sel)
  })
})
