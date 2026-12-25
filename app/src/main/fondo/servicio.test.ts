import { describe, expect, it, vi } from 'vitest'
import { Fondo, type DepsFondo } from './servicio'
import { PREFERENCIAS_FONDO, type PreferenciasFondo } from './preferencias'
import type { TareaAviso } from './avisos'

const AHORA = Date.UTC(2026, 10, 13, 8)
const tarea = (x: Partial<TareaAviso> = {}): TareaAviso => ({ id: 'a1', titulo: 'Arreglar el login', estado: 'lista', motorNombre: 'Claude', permiso: null, cambios: null, inicio: AHORA - 1000, ...x })

function montar(o: { tareas?: TareaAviso[]; prefs?: Partial<PreferenciasFondo>; atendida?: boolean; programados?: number; arranque?: boolean; disponible?: boolean } = {}) {
  let prefs: PreferenciasFondo = { ...PREFERENCIAS_FONDO, ...o.prefs }
  let tareas = o.tareas ?? []
  let enArranque = o.arranque ?? false
  const d = {
    preferencias: () => prefs, guardar: vi.fn((c: Partial<PreferenciasFondo>) => (prefs = { ...prefs, ...c })), tareas: () => tareas,
    programadas: () => ({ programados: o.programados ?? 0, proxima: null }), ventanaAtendida: () => o.atendida ?? false,
    notificar: vi.fn(), despierto: vi.fn(), retomar: vi.fn(async (_id: string) => {}), emitir: vi.fn(), ahora: () => AHORA,
    arranque: { disponible: o.disponible ?? true, activo: vi.fn(() => enArranque), poner: vi.fn((si: boolean) => { enArranque = si }) },
  } satisfies DepsFondo
  return { f: new Fondo(d), d, poner: (l: TareaAviso[]) => { tareas = l } }
}

describe('el servicio de Esme sin ti', () => {
  it('al volver no avisa de lo de antes, y retoma lo cortado', async () => {
    const cortada = tarea({ id: 'c', estado: 'parada', cortada: { cuando: AHORA - 60_000, por: 'apagado', caidas: 0 } })
    const { f, d } = montar({ tareas: [tarea(), cortada] })
    const r = await f.arrancar()
    expect(d.retomar).toHaveBeenCalledWith('c')
    expect(r.retomar).toEqual([{ id: 'c', titulo: 'Arreglar el login' }])
    expect(d.notificar).toHaveBeenCalledTimes(1)
    expect(d.notificar.mock.calls[0][0]).toMatchObject({ tipo: 'retomadas', tarea: 'c' })
    f.alCambiar(tarea())   // la que ya estaba lista no se vuelve a avisar
    expect(d.notificar).toHaveBeenCalledTimes(1)
    expect(f.estado().alVolver).toEqual({ cuando: AHORA, retomadas: [{ id: 'c', titulo: 'Arreglar el login' }], esperan: [] })
  })
  it('si retomar falla, la tarea te espera con el motivo', async () => {
    const { f, d } = montar({ tareas: [tarea({ id: 'c', estado: 'parada', cortada: { cuando: AHORA, por: 'cierre', caidas: 0 } })] })
    d.retomar.mockRejectedValueOnce(new Error('La IA «Claude» ya no está disponible.'))
    const r = await f.arrancar()
    expect(r.dejar).toEqual([{ id: 'c', titulo: 'Arreglar el login', motivo: 'La IA «Claude» ya no está disponible.' }])
    expect(d.notificar.mock.calls[0][0]).toMatchObject({ tipo: 'cortadas', urgente: true, tarea: 'c' })
  })
  it('avisa de lo que te necesita solo si no estás mirando la ventana', async () => {
    const vista = montar({ tareas: [tarea({ estado: 'trabajando' })], atendida: true })
    await vista.f.arrancar()
    vista.f.alCambiar(tarea({ estado: 'esperando', permiso: { titulo: 'npm test', opciones: [] } }))
    expect(vista.d.notificar).not.toHaveBeenCalled()
    const fuera = montar({ tareas: [tarea({ estado: 'trabajando' })] })
    await fuera.f.arrancar()
    fuera.f.alCambiar(tarea({ estado: 'esperando', permiso: { titulo: 'npm test', opciones: [] } }))
    expect(fuera.d.notificar).toHaveBeenCalledWith(expect.objectContaining({ tipo: 'permiso', tarea: 'a1' }))
  })
  it('con «solo lo que te necesita», lo terminado no avisa; con «nada», nada', async () => {
    const solo = montar({ tareas: [tarea({ estado: 'trabajando' })], prefs: { avisos: 'te-necesita' } })
    await solo.f.arrancar()
    solo.f.alCambiar(tarea({ estado: 'lista' }))
    expect(solo.d.notificar).not.toHaveBeenCalled()
    solo.f.alCambiar(tarea({ estado: 'error', error: 'x' }))
    expect(solo.d.notificar).toHaveBeenCalledTimes(1)
    const nada = montar({ tareas: [tarea({ estado: 'trabajando' })], prefs: { avisos: 'nada' } })
    await nada.f.arrancar()
    nada.f.alCambiar(tarea({ estado: 'error', error: 'x' }))
    expect(nada.d.notificar).not.toHaveBeenCalled()
  })
  it('mantiene despierto el ordenador solo mientras algo trabaja, y lo suelta al acabar', async () => {
    const { f, d, poner } = montar({ tareas: [tarea({ estado: 'lista' })] })
    await f.arrancar()
    expect(d.despierto).not.toHaveBeenCalled()
    poner([tarea({ estado: 'trabajando' })]); f.alCambiar(tarea({ estado: 'trabajando' }))
    poner([tarea({ estado: 'trabajando' })]); f.alCambiar(tarea({ estado: 'trabajando' }))
    expect(d.despierto.mock.calls).toEqual([[true]])
    expect(f.estado().despierto).toBe(true)
    poner([tarea({ estado: 'esperando', permiso: { titulo: 'x', opciones: [] } })]); f.alCambiar(tarea({ estado: 'esperando', permiso: { titulo: 'x', opciones: [] } }))
    expect(d.despierto.mock.calls).toEqual([[true], [false]])   // esperándote no gasta batería
    const nunca = montar({ tareas: [tarea({ estado: 'trabajando' })], prefs: { despierto: 'nunca' } })
    await nunca.f.arrancar()
    expect(nunca.d.despierto).not.toHaveBeenCalled()
  })
  it('en auto se apunta a arrancar con el ordenador mientras tiene algo que hacer, y se borra al quedarse sin nada', async () => {
    const { f, d, poner } = montar({ tareas: [tarea()] })
    await f.arrancar()
    expect(d.arranque.poner).not.toHaveBeenCalled()   // ni estaba ni hace falta: no se toca nada
    poner([tarea({ estado: 'trabajando' })]); f.alCambiar(tarea({ estado: 'trabajando' }))
    poner([tarea({ estado: 'trabajando' })]); f.alCambiar(tarea({ estado: 'trabajando' }))
    expect(d.arranque.poner.mock.calls).toEqual([[true]])
    poner([tarea({ estado: 'lista' })]); f.alCambiar(tarea({ estado: 'lista' }))
    expect(d.arranque.poner.mock.calls).toEqual([[true], [false]])
    expect(montar({ programados: 1 }).f.actualizar().arranque.activo).toBe(true)
  })
  it('ajustar valida, guarda y aplica en el momento', async () => {
    const { f, d } = montar({ tareas: [tarea({ estado: 'trabajando' })] })
    await f.arrancar()
    expect(f.ajustar({ conElOrdenador: 'nunca', despierto: 'nunca' })).toMatchObject({ ok: true, estado: { preferencias: { conElOrdenador: 'nunca', despierto: 'nunca' }, despierto: false } })
    expect(d.arranque.poner).toHaveBeenLastCalledWith(false)
    expect(d.despierto).toHaveBeenLastCalledWith(false)
    expect(f.ajustar({ retomar: 'luego' })).toEqual({ ok: false, error: '«luego» no es un valor de «retomar».' })
    expect(d.guardar).toHaveBeenCalledTimes(1)
  })
  it('donde no se puede arrancar con el ordenador, se dice por qué', () => {
    const { f } = montar({ disponible: false })
    ;(f as unknown as { d: { arranque: { motivo: string } } }).d.arranque.motivo = 'Solo en la app instalada.'
    expect(f.ajustar({ conElOrdenador: 'siempre' })).toEqual({ ok: false, error: 'Solo en la app instalada.' })
    expect(f.ajustar({ conElOrdenador: 'nunca' })).toMatchObject({ ok: true })
    expect(f.estado().arranque).toEqual({ disponible: false, activo: false, motivo: 'Solo en la app instalada.' })
  })
  it('el estado cuenta lo que te necesita y la línea del reloj', () => {
    const { f } = montar({ tareas: [tarea({ id: 'p', estado: 'esperando', permiso: { titulo: 'x', opciones: [] } }), tarea({ id: 'w', estado: 'trabajando' })], programados: 2 })
    const e = f.estado()
    expect(e.pendiente).toEqual({ trabajando: 1, teNecesitan: 1, programados: 2, proxima: null })
    expect(e.resumen).toBe('Esme · 1 te necesita · 1 tarea trabajando · 2 programadas')
    expect(e.teNecesitan).toEqual([{ id: 'p', titulo: 'Arreglar el login', frase: 'Claude pide permiso' }])
  })

  it('cada aviso sale también por «fuera» (el móvil), aunque mires la ventana o aquí no lo quieras', () => {
    const fuera = vi.fn()
    const { f, d } = montar({ atendida: true, prefs: { avisos: 'nada' } as Partial<PreferenciasFondo> })
    const conFuera = new Fondo({ ...d, fuera })
    conFuera.avisar({ tipo: 'noche', urgente: false, titulo: 'Esme probó un cambio esta noche' })
    expect(fuera).toHaveBeenCalledWith({ tipo: 'noche', urgente: false, titulo: 'Esme probó un cambio esta noche' })
    expect(d.notificar).not.toHaveBeenCalled()
    // y si fuera falla, lo de aquí sigue
    const roto = new Fondo({ ...d, ventanaAtendida: () => false, preferencias: () => ({ ...d.preferencias(), avisos: 'todo' }), fuera: () => { throw new Error('sin red') } })
    roto.avisar({ tipo: 'noche', urgente: false, titulo: 'x' })
    expect(d.notificar).toHaveBeenCalledTimes(1)
    void f
  })
})
