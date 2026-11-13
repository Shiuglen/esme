import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { opcionesDePermiso } from './permiso'

describe('las opciones de un permiso, iguales en el Taller, en Hoy y en el documento', () => {
  it('se ordenan por lo que hacen (permitir una vez primero) y se nombran en español, sea cual sea el orden del motor', () => {
    const motor = [
      { id: 'b', nombre: 'Yes, and bypass permissions', tipo: 'allow_always' },
      { id: 'n', nombre: 'No, and tell Claude what to do', tipo: 'reject_once' },
      { id: 'y', nombre: 'Yes', tipo: 'allow_once' },
    ]
    const r = opcionesDePermiso(motor)
    expect(r.map((o) => o.id)).toEqual(['y', 'b', 'n'])
    expect(r.map((o) => o.etiqueta)).toEqual(['Permitir', 'Permitir siempre', 'Rechazar'])
    // el nombre del motor no se pierde: va como pista
    expect(r[1].pista).toBe('Yes, and bypass permissions')
    expect(r.map((o) => o.principal)).toEqual([true, false, false])
  })
  it('un tipo que no se conoce conserva su nombre, va al final y nunca es la principal', () => {
    const r = opcionesDePermiso([{ id: 'x', nombre: 'Maybe', tipo: 'algo_nuevo' }, { id: 'y', nombre: 'Yes', tipo: 'allow_once' }])
    expect(r.map((o) => [o.id, o.etiqueta, o.principal])).toEqual([['y', 'Permitir', true], ['x', 'Maybe', false]])
  })
  it('sin «permitir una vez», ninguna opción se pinta como la principal (lo peligroso no se rellena)', () => {
    const r = opcionesDePermiso([{ id: 'b', nombre: 'Bypass', tipo: 'allow_always' }, { id: 'n', nombre: 'No', tipo: 'reject_once' }])
    expect(r.some((o) => o.principal)).toBe(false)
  })
})

describe('todos los que piden tu decisión pasan por aquí', () => {
  // Guarda: la tarjeta de la conversación enseñaba la primera opción del motor, en inglés, como botón principal, y esa
  // podía ser «Yes, and bypass permissions». Falla si alguien vuelve a pintar las opciones del motor tal cual.
  const leer = (r: string) => readFileSync(join(__dirname, '..', r), 'utf8')
  it.each(['taller/Detalle.tsx', 'v1/FinDeConversacion.tsx'])('%s ordena y nombra con opcionesDePermiso', (f) => {
    const src = leer(f)
    expect(src).toContain('opcionesDePermiso(t.permiso.opciones)')
    expect(src).not.toMatch(/permiso\??\.opciones(\]\.sort|\.map)/)
  })
})
