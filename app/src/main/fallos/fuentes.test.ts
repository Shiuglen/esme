import { describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { colaDe, deCerebro, deLaVentana, deProcesoHijo, deVentanaCaida, ritmo, trasActualizarDe, volcadosNuevos } from './fuentes'

describe('qué cuenta como fallo', () => {
  it('una ventana que se cierra bien no; una que se cae, sí', () => {
    expect(deVentanaCaida({ reason: 'clean-exit', exitCode: 0 })).toBeNull()
    expect(deVentanaCaida({ reason: 'crashed', exitCode: 139 })).toMatchObject({ proceso: 'ventana', tipo: 'caida' })
    expect(deVentanaCaida({ reason: 'oom', exitCode: -1 })).toMatchObject({ tipo: 'caida' })
  })

  it('un proceso hijo que paramos nosotros o que acaba bien no; la tarjeta gráfica que se cae, sí', () => {
    expect(deProcesoHijo({ type: 'Utility', reason: 'killed', exitCode: 9 })).toBeNull()
    expect(deProcesoHijo({ type: 'Utility', reason: 'clean-exit', exitCode: 0 })).toBeNull()
    expect(deProcesoHijo({ type: 'GPU', reason: 'crashed', exitCode: 1 })).toMatchObject({ proceso: 'gpu', tipo: 'caida' })
    expect(deProcesoHijo({ type: 'Utility', reason: 'launch-failed', exitCode: 1, name: 'pty-host' })).toMatchObject({ proceso: 'otro', tipo: 'arranque' })
  })

  it('la memoria: el nombre del error sale del traceback, y la pila es lo último que dijo', () => {
    const e = deCerebro({ codigo: 1, senal: null, motivo: 'la memoria se cerró (código 1)', cola: ['Traceback (most recent call last):', '  File "/x/daimon/cli.py", line 3, in main', "ModuleNotFoundError: No module named 'lancedb'"] })
    expect(e).toMatchObject({ proceso: 'cerebro', tipo: 'salida', nombre: 'ModuleNotFoundError' })
    expect(e.mensaje).toContain("No module named 'lancedb'")
    expect(e.pila).toContain('daimon/cli.py')
    expect(deCerebro({ codigo: null, senal: 'SIGSEGV', motivo: 'la memoria se cerró por la señal SIGSEGV', cola: [] })).toMatchObject({ tipo: 'caida', nombre: '' })
  })

  it('lo que cuenta la ventana se comprueba: solo dos tipos, con tope', () => {
    expect(deLaVentana({ tipo: 'otro', mensaje: 'x' })).toBeNull()
    expect(deLaVentana({ tipo: 'excepcion' })).toBeNull()
    expect(deLaVentana(null)).toBeNull()
    const e = deLaVentana({ tipo: 'promesa', nombre: 'Error', mensaje: 'a'.repeat(5000), pila: 'b' })!
    expect(e).toMatchObject({ proceso: 'ventana', tipo: 'promesa' })
    expect(e.mensaje.length).toBe(2000)
  })
})

describe('las piezas', () => {
  it('la cola guarda las últimas n líneas', () => {
    const c = colaDe(3)
    for (const l of ['1', '2', '3', '4']) c.meter(l)
    expect(c.leer()).toEqual(['2', '3', '4'])
  })

  it('el ritmo deja pasar n por ventana y luego vuelve a dejar', () => {
    let t = 0
    const r = ritmo(2, 1000, () => t)
    expect([r(), r(), r()]).toEqual([true, true, false])
    t = 1000
    expect(r()).toBe(true)
  })

  it('los volcados: la primera vez solo marca; después cuenta los .dmp nuevos (en subcarpetas también)', () => {
    const c = mkdtempSync(join(tmpdir(), 'volcados-'))
    mkdirSync(join(c, 'completed'))
    const viejo = join(c, 'completed', 'a.dmp'); writeFileSync(viejo, 'x'); utimesSync(viejo, 1000, 1000)
    expect(volcadosNuevos(c, null, 5_000_000)).toEqual({ nuevos: 0, hasta: 5_000_000 })
    const nuevo = join(c, 'completed', 'b.dmp'); writeFileSync(nuevo, 'x'); utimesSync(nuevo, 6000, 6000)
    writeFileSync(join(c, 'completed', 'c.meta'), 'x')
    const r = volcadosNuevos(c, 5_000_000, 7_000_000)
    expect(r.nuevos).toBe(1)
    expect(r.hasta).toBe(6_000_000)
    expect(volcadosNuevos(c, r.hasta, 8_000_000).nuevos).toBe(0)
    expect(volcadosNuevos(join(c, 'no-existe'), 1, 2).nuevos).toBe(0)
  })

  it('tras actualizar: si la versión que corre es la que llegó y, ya avisada, hace menos de 24 h de su primer arranque', () => {
    const c = mkdtempSync(join(tmpdir(), 'hecha-'))
    const f = join(c, 'hecha.json')
    const ahora = Date.parse('2026-11-13T08:00:00.000Z')
    const DIA = 24 * 60 * 60 * 1000
    expect(trasActualizarDe(f, '0.2.0', ahora)).toBe(false)
    // avisada: `cuando` es el primer arranque de la nueva, y cuenta un día
    writeFileSync(f, JSON.stringify({ de: '0.1.1', a: '0.2.0', cuando: '2026-11-13T07:00:00.000Z', notas: '…', avisada: true }))
    expect(trasActualizarDe(f, '0.2.0', ahora)).toBe(true)
    expect(trasActualizarDe(f, '0.2.1', ahora)).toBe(false)
    expect(trasActualizarDe(f, '0.2.0', ahora + DIA)).toBe(false)
    // sin avisar aún (un fallo muy temprano, o instalada al salir y abierta días después): `cuando` es la hora de
    // instalar y puede ser vieja; sigue siendo «tras actualizar»
    writeFileSync(f, JSON.stringify({ de: '0.1.1', a: '0.2.0', cuando: '2026-11-01T07:00:00.000Z', notas: '…' }))
    expect(trasActualizarDe(f, '0.2.0', ahora)).toBe(true)
    expect(trasActualizarDe(f, '0.2.1', ahora)).toBe(false)
    writeFileSync(f, JSON.stringify({ de: '0.1.1', a: '0.2.0', cuando: '2026-11-01T07:00:00.000Z', avisada: false }))
    expect(trasActualizarDe(f, '0.2.0', ahora)).toBe(true)
    // avisada y con una fecha rota o del futuro: no
    writeFileSync(f, JSON.stringify({ a: '0.2.0', cuando: 'ayer', avisada: true }))
    expect(trasActualizarDe(f, '0.2.0', ahora)).toBe(false)
    writeFileSync(f, '{ roto')
    expect(trasActualizarDe(f, '0.2.0', ahora)).toBe(false)
    writeFileSync(f, 'null')
    expect(trasActualizarDe(f, '0.2.0', ahora)).toBe(false)
  })
})
