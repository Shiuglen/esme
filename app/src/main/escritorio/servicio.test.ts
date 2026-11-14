import { describe, expect, it } from 'vitest'
import { PantallaFalsa } from './pantalla-falsa'
import type { Propuesta } from './propuesta'
import { ServicioEscritorio, type DepsServicio } from './servicio'
import type { AvisoPaso } from './tipos'

function servicio(o: Partial<DepsServicio> & { propuestas?: Propuesta[] } = {}) {
  const pantallas: PantallaFalsa[] = []
  const avisos: AvisoPaso[] = []
  const rastros: string[] = []
  const capturas: string[] = []
  let t = 0
  const propuestas = [...(o.propuestas ?? [{ tipo: 'hecho', porque: 'ya' }])]
  const s = new ServicioEscritorio({
    disponible: () => ({ ok: true, como: 'xvfb', arbol: false }),
    abrirPantalla: async () => { const p = new PantallaFalsa(); pantallas.push(p); return p },
    secretos: () => ['clave-falsa-larga'],
    programas: () => ['xmessage'],
    modelo: async () => ({ nombre: 'acme · ojo', empresa: 'acme', precio: { entrada: 1, salida: 1 },
      proponer: async () => ({ propuesta: propuestas.shift() ?? { tipo: 'rendirse', porque: 'sin más' }, fichas: { entrada: 10, salida: 1 } }) }),
    juez: async (empresa) => (empresa === 'acme' ? { nombre: 'otra · juez', juzgar: async () => ({ veredicto: 'se-cumple' as const, porque: 'se ve', fichas: { entrada: 5, salida: 1 } }) } : null),
    guardarRastro: (id) => { rastros.push(id) },
    guardarCaptura: (sha) => { capturas.push(sha) },
    alPaso: (a) => { avisos.push(a) },
    reloj: () => t,
    ...o,
  })
  return { s, pantallas, avisos, rastros, capturas, avanzar: (ms: number) => { t += ms } }
}
const si = async () => true, no = async () => false

describe('el servicio del escritorio aislado', () => {
  it('sin escritorio aislado aquí, abrir dice por qué', async () => {
    const { s } = servicio({ disponible: () => ({ ok: false, porque: 'En macOS todavía no hay escritorio aislado' }) })
    expect(await s.abrir()).toEqual({ ok: false, error: 'En macOS todavía no hay escritorio aislado' })
  })

  it('la ventana abre, captura y actúa; cada acción deja su paso, su captura y su aviso', async () => {
    const { s, pantallas, avisos, capturas } = servicio()
    const a = await s.abrir()
    if (!a.ok) throw new Error(a.error)
    expect(a).toMatchObject({ ancho: 200, alto: 100 })
    const c = await s.captura(a.id)
    expect(c).toMatchObject({ ok: true, ancho: 200, alto: 100 })
    const r = await s.accion(a.id, { op: 'clic', x: 60, y: 50 }, no)
    expect(r).toMatchObject({ ok: true, paso: { n: 1, op: 'clic', cambio: true } })
    expect(pantallas[0].pulsado).toBe(1)
    expect(avisos).toHaveLength(1)
    expect(avisos[0]).toMatchObject({ id: a.id, paso: { n: 1 }, captura: expect.any(String) })
    expect(capturas).toHaveLength(1)
    expect(await s.accion(a.id, { op: 'volar' }, no)).toMatchObject({ ok: false })
    expect(await s.captura('no-existe')).toMatchObject({ ok: false })
  })

  it('lo que tiene consecuencias vuelve «te necesita» sin tu sí; lo que no se hace nunca, no se hace', async () => {
    const { s, pantallas } = servicio()
    const a = await s.abrir()
    if (!a.ok) throw new Error(a.error)
    expect(await s.accion(a.id, { op: 'abrir', programa: 'xterm' }, no)).toMatchObject({ ok: false, teNecesita: { clase: 'programa' } })
    expect(await s.accion(a.id, { op: 'abrir', programa: 'xterm' }, si)).toMatchObject({ ok: true })
    expect(await s.accion(a.id, { op: 'abrir', programa: 'xmessage' }, no)).toMatchObject({ ok: true })
    expect(await s.accion(a.id, { op: 'escribir', texto: 'la clave-falsa-larga' }, si)).toMatchObject({ ok: false, error: expect.stringContaining('no se teclea nunca') })
    expect(pantallas[0].abiertos).toEqual(['xterm', 'xmessage'])
    expect(pantallas[0].texto).toBe('')
  })

  it('usar: el bucle con la IA de la persona y el juez de OTRA empresa; el rastro queda al cerrar', async () => {
    const { s, pantallas, rastros, avisos } = servicio({ propuestas: [{ tipo: 'accion', accion: { op: 'clic', x: 60, y: 50 } }, { tipo: 'hecho', porque: 'gris' }] })
    const r = await s.usar({ objetivo: 'pulsa el botón', id: 'tarea-1', declarada: true }, no)
    if (!r.ok) throw new Error(r.error)
    expect(r).toMatchObject({ id: 'tarea-1', fin: 'cumplido', modelo: 'acme · ojo', recibo: { estado: 'verificado' } })
    expect(r.juez).toContain('otra · juez')
    expect(pantallas[0].pulsado).toBe(1)
    expect(avisos.map((x) => x.paso.op)).toEqual(['clic', 'comprobar'])
    expect(s.rastro('tarea-1')?.recibo.estado).toBe('verificado')
    await s.cerrar('tarea-1')
    expect(rastros).toEqual(['tarea-1'])
    expect(pantallas[0].cerrada).toBe(true)
    expect(s.rastro('tarea-1')).toBeNull()
  })

  it('usar sin declarar y sin tu sí: no hace nada', async () => {
    const { s, pantallas } = servicio({ propuestas: [{ tipo: 'accion', accion: { op: 'clic', x: 60, y: 50 } }] })
    const r = await s.usar({ objetivo: 'pulsa', id: 't' }, no)
    expect(r).toMatchObject({ ok: true, fin: 'denegado' })
    expect(pantallas[0].hechas).toEqual([])
  })

  it('sin una IA con visión lo dice; con el escritorio trabajando, no se pisa', async () => {
    expect(await servicio({ modelo: async () => null }).s.usar({ objetivo: 'x' }, si)).toEqual({ ok: false, error: expect.stringContaining('IA con visión') })
    let soltar: () => void = () => {}
    const { s } = servicio({ modelo: async () => ({ nombre: 'a', empresa: 'a', proponer: () => new Promise((r) => { soltar = () => r({ propuesta: { tipo: 'hecho', porque: '' }, fichas: { entrada: 0, salida: 0 } }) }) }) })
    const primero = s.usar({ objetivo: 'x', id: 'm', declarada: true }, si)
    await new Promise((r) => setTimeout(r, 10))
    expect(await s.usar({ objetivo: 'y', id: 'm' }, si)).toEqual({ ok: false, error: 'Ese escritorio ya está trabajando.' })
    soltar()
    expect(await primero).toMatchObject({ ok: true })
  })

  it('se cierra solo a los 10 minutos sin uso, y en reposo no queda nada', async () => {
    const { s, pantallas, avanzar } = servicio()
    const a = await s.abrir()
    if (!a.ok) throw new Error(a.error)
    avanzar(9 * 60_000); await s.podar()
    expect(s.ids()).toEqual([a.id])
    avanzar(2 * 60_000); await s.podar()
    expect(s.ids()).toEqual([])
    expect(pantallas[0].cerrada).toBe(true)
  })
})
