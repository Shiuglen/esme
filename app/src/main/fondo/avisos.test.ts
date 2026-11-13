import { describe, expect, it } from 'vitest'
import { avisosAlVolver, avisosDeCambio, pasaElFiltro, resumenFondo, teNecesitan, type TareaAviso } from './avisos'

const base: TareaAviso = { id: 'a1', titulo: 'Arreglar el login', estado: 'trabajando', motorNombre: 'Claude', permiso: null, cambios: null, inicio: 1000 }
const con = (x: Partial<TareaAviso>): TareaAviso => ({ ...base, ...x })

describe('los avisos fuera de la ventana', () => {
  it('un permiso te necesita, y se avisa una vez', () => {
    const espera = con({ estado: 'esperando', permiso: { titulo: 'Ejecutar npm test', opciones: [] } })
    expect(avisosDeCambio(base, espera)).toEqual([{ tipo: 'permiso', tarea: 'a1', urgente: true, titulo: 'Claude te necesita en «Arreglar el login»', cuerpo: 'Pide permiso: Ejecutar npm test' }])
    expect(avisosDeCambio(espera, espera)).toEqual([])
    // otro permiso distinto en la misma espera sí es otro aviso
    expect(avisosDeCambio(espera, con({ estado: 'esperando', permiso: { titulo: 'Borrar dist', opciones: [] } }))).toHaveLength(1)
  })
  it('un fallo te necesita', () => {
    expect(avisosDeCambio(base, con({ estado: 'error', error: 'Sin cuota hasta las 17:00' })))
      .toEqual([{ tipo: 'error', tarea: 'a1', urgente: true, titulo: 'Claude no pudo con «Arreglar el login»', cuerpo: 'Sin cuota hasta las 17:00' }])
  })
  it('lo terminado dice si salió comprobado; si la comprobación falla, te necesita', () => {
    const ok = avisosDeCambio(base, con({ estado: 'lista', recibo: { estado: 'verificado', frase: '42 pruebas pasan' } }))
    expect(ok).toEqual([{ tipo: 'lista', tarea: 'a1', urgente: false, titulo: 'Claude terminó «Arreglar el login»', cuerpo: 'Comprobado: 42 pruebas pasan' }])
    expect(avisosDeCambio(base, con({ estado: 'lista', recibo: { estado: 'falla', frase: '2 fallan' } }))[0]).toMatchObject({ urgente: true, cuerpo: 'La comprobación falla: 2 fallan' })
    expect(avisosDeCambio(base, con({ estado: 'lista', cambios: { ficheros: 3, mas: 1, menos: 1, lista: [] } }))[0].cuerpo).toBe('3 ficheros cambiados: míralo antes de aplicarlo.')
  })
  it('sin instantánea anterior, de las revisiones internas o de lo que siguió con otra IA, nada', () => {
    expect(avisosDeCambio(undefined, con({ estado: 'error' }))).toEqual([])
    expect(avisosDeCambio(base, con({ estado: 'error', arena: 'consejo:x1' }))).toEqual([])
    expect(avisosDeCambio(base, con({ estado: 'error', relevoA: 'b2' }))).toEqual([])
  })
  it('el cuerpo se recorta y no lleva saltos de línea', () => {
    const c = avisosDeCambio(base, con({ estado: 'error', error: `línea\n${'x'.repeat(400)}` }))[0].cuerpo!
    expect(c.length).toBe(180); expect(c).not.toContain('\n'); expect(c.endsWith('…')).toBe(true)
  })
  it('al volver: lo que sigue solo y lo que te espera', () => {
    expect(avisosAlVolver({ retomar: [{ id: 'a', titulo: 'A' }], dejar: [] })).toEqual([{ tipo: 'retomadas', urgente: false, tarea: 'a', titulo: 'Sigo con «A», que se cortó a medias', cuerpo: '«A»' }])
    const dos = avisosAlVolver({ retomar: [{ id: 'a', titulo: 'A' }, { id: 'b', titulo: 'B' }], dejar: [{ id: 'c', titulo: 'C', motivo: 'Mírala.' }] })
    expect(dos).toEqual([
      { tipo: 'retomadas', urgente: false, titulo: 'Sigo con 2 tareas que se cortaron a medias', cuerpo: '«A», «B»' },
      { tipo: 'cortadas', urgente: true, tarea: 'c', titulo: '«C» se cortó y te espera', cuerpo: 'Mírala.' },
    ])
    expect(avisosAlVolver({ retomar: [], dejar: [] })).toEqual([])
  })
  it('el filtro: todo, solo lo que te necesita, o nada', () => {
    const urgente = { tipo: 'permiso' as const, titulo: 'x', urgente: true }, no = { tipo: 'lista' as const, titulo: 'x', urgente: false }
    expect([pasaElFiltro(urgente, 'todo'), pasaElFiltro(no, 'todo')]).toEqual([true, true])
    expect([pasaElFiltro(urgente, 'te-necesita'), pasaElFiltro(no, 'te-necesita')]).toEqual([true, false])
    expect([pasaElFiltro(urgente, 'nada'), pasaElFiltro(no, 'nada')]).toEqual([false, false])
  })
})

describe('lo que te necesita y la línea junto al reloj', () => {
  it('permisos, fallos y lo cortado, lo más nuevo primero', () => {
    const l = teNecesitan([
      con({ id: 'p', estado: 'esperando', permiso: { titulo: 'x', opciones: [] }, inicio: 3 }),
      con({ id: 'e', estado: 'error', inicio: 1, fin: 9 }),
      con({ id: 'c', estado: 'parada', cortada: { cuando: 5, por: 'caida', caidas: 2 }, inicio: 2, fin: 5 }),
      con({ id: 'yo', estado: 'parada', inicio: 8 }), con({ id: 'l', estado: 'lista', inicio: 7 }), con({ id: 'r', estado: 'error', arena: 'consejo:1', inicio: 10 }),
    ])
    expect(l).toEqual([
      { id: 'e', titulo: 'Arreglar el login', frase: 'Claude no pudo' },
      { id: 'c', titulo: 'Arreglar el login', frase: 'Se cortó a medias' },
      { id: 'p', titulo: 'Arreglar el login', frase: 'Claude pide permiso' },
    ])
  })
  it('la línea dice primero lo que te necesita', () => {
    expect(resumenFondo({ teNecesitan: 2, trabajando: 1, programados: 3, proxima: new Date(2026, 10, 13, 7, 5).getTime() }))
      .toBe('Esme · 2 te necesitan · 1 tarea trabajando · 3 programadas (la próxima a las 7:05)')
    expect(resumenFondo({ teNecesitan: 1, trabajando: 0, programados: 0, proxima: null })).toBe('Esme · 1 te necesita')
    expect(resumenFondo({ teNecesitan: 0, trabajando: 0, programados: 0, proxima: null })).toBe('Esme')
  })
})
