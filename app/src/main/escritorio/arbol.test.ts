import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { conFoco, fotoDesdeAgentDesktop, resolverRef, textoArbol } from './arbol'

// Un snapshot de agent-desktop fijo: aquí no hay bus de AT-SPI (at-spi-bus-launcher) para leer uno de verdad.
const MUESTRA = JSON.parse(readFileSync(join(__dirname, 'muestras', 'arbol-agent-desktop.json'), 'utf8'))

describe('el árbol de accesibilidad (snapshot de agent-desktop, de muestra)', () => {
  const r = fotoDesdeAgentDesktop(MUESTRA)
  if (!r.ok) throw new Error(r.error)
  const { foto, refs } = r
  it('cada elemento con ref corta, su rol, nombre, estados y caja', () => {
    expect(foto.app).toBe('gtk-demo-login')
    expect(foto.ventana).toBe('Iniciar sesión')
    expect(foto.elementos.map((e) => e.ref)).toEqual(['e1', 'e2', 'e3', 'e4', 'e5'])
    expect(foto.elementos[1]).toEqual({ ref: 'e2', rol: 'textfield', nombre: 'Contraseña', estados: ['secure'], caja: { x: 400, y: 310, ancho: 480, alto: 32 } })
    expect(foto.elementos[4].nombre).toBe('Cancelar y cerrar')   // sin name, su descripción
    expect(refs.get('e4')).toBe('@s8f3k2p9:e4')
  })
  it('el texto para la IA: sangría, estados en español, el valor de una contraseña nunca', () => {
    expect(foto.texto).toContain('gtk-demo-login — Iniciar sesión')
    expect(foto.texto).toContain('  e1 campo «Usuario» = «ana» [con foco] @(640, 276)')
    expect(foto.texto).toContain('e2 campo «Contraseña» [contraseña] @(640, 326)')
    expect(foto.texto).toContain('statictext «¿Olvidaste la contraseña?»')
    const conClave = fotoDesdeAgentDesktop({ ...MUESTRA, data: { ...MUESTRA.data, tree: { role: 'window', children: [{ ref_id: '@x:e1', role: 'textfield', name: 'Clave', value: 'secreto-falso', states: ['secure'] }] } } })
    expect(conClave.ok && conClave.foto.texto).not.toContain('secreto-falso')
  })
  it('las coordenadas, en el espacio de la captura que ve la IA', () => {
    expect(textoArbol(foto, { pantalla: { ancho: 1280, alto: 800 }, captura: { ancho: 1024, alto: 640 } })).toContain('e4 botón «Entrar» @(656, 446)')
  })
  it('una ref a su punto en la pantalla; lo desactivado, lo que no está y lo que no tiene caja se dicen', () => {
    expect(resolverRef('e4', foto)).toMatchObject({ ok: true, punto: { x: 820, y: 558 } })
    expect(resolverRef('e5', foto)).toMatchObject({ ok: false })
    expect(resolverRef('e9', foto)).toMatchObject({ ok: false })
    expect(resolverRef('e1', null)).toMatchObject({ ok: false })
    expect(conFoco(foto)?.ref).toBe('e1')
  })
  it('un sobre de error o sin árbol no es una foto', () => {
    expect(fotoDesdeAgentDesktop({ ok: false, error: { message: 'APP_NOT_FOUND' } })).toEqual({ ok: false, error: 'agent-desktop: APP_NOT_FOUND' })
    expect(fotoDesdeAgentDesktop(null)).toMatchObject({ ok: false })
  })
})
