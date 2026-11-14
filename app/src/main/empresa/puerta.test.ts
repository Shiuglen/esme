// La puerta de fuera (puerta/nucleo.ts) pide tareas por el mismo sitio que todo (encargarDesdeChat → Taller.crear), así
// que la regla de la organización ya la frena; aquí se comprueba que el programa de fuera recibe un «rechazada» con la
// frase, no un «fallo».
import { describe, it, expect } from 'vitest'
import { crearNucleo } from '../puerta/nucleo'
import { POLITICA_DE_SERIE } from '../puerta/politica'
import { tallerFalso } from '../puerta/taller-falso'
import { VetoDeOrganizacion } from './gancho'

describe('la puerta de fuera ante una regla de la organización', () => {
  it('una tarea vetada vuelve como «rechazada», con la frase de la organización', async () => {
    const taller = tallerFalso()
    taller.encargar = async () => { throw new VetoDeOrganizacion('Tu organización (Acme) no deja usar Claude.', 'proveedor-vetado') }
    const n = crearNucleo({ taller, politica: () => ({ ...POLITICA_DE_SERIE, encendida: true, carpetas: [], clientes: [] }), ahora: () => 1_000 })
    const r = await n.hazlo({ texto: 'Arregla el login', quien: { id: 'aaaaaaaaaaaa', nombre: 'Claude Code' } })
    expect(r).toEqual({ ok: false, codigo: 'rechazada', error: 'Tu organización (Acme) no deja usar Claude.' })
  })
  it('un fallo de verdad sigue siendo «fallo»', async () => {
    const taller = tallerFalso()
    taller.encargar = async () => { throw new Error('disco lleno') }
    const n = crearNucleo({ taller, politica: () => ({ ...POLITICA_DE_SERIE, encendida: true, carpetas: [], clientes: [] }), ahora: () => 1_000 })
    expect(await n.hazlo({ texto: 'x', quien: { id: 'aaaaaaaaaaaa', nombre: 'Claude Code' } })).toMatchObject({ ok: false, codigo: 'fallo' })
  })
})
