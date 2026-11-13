import { describe, expect, it, vi } from 'vitest'
import { join, sep } from 'node:path'
import { crearNucleo, estadoFuera, MAX_DIFF, type Quien } from './nucleo'
import { POLITICA_DE_SERIE, type PoliticaPuerta } from './politica'
import { tallerFalso, terminada } from './taller-falso'

const RAIZ = sep === '\\' ? 'C:\\' : '/'
const WEB = join(RAIZ, 'p', 'web')
const CLAUDE: Quien = { id: 'aaaaaaaaaaaa', nombre: 'Claude Code' }
const CODEX: Quien = { id: 'bbbbbbbbbbbb', nombre: 'Codex' }

function montar(mas: Partial<PoliticaPuerta> = {}, o: { preguntar?: (p: unknown) => Promise<boolean>; diff?: string } = {}) {
  const taller = tallerFalso({ diff: o.diff })
  let politica: PoliticaPuerta = { ...POLITICA_DE_SERIE, encendida: true, carpetas: [WEB], clientes: [], ...mas }
  const nucleo = crearNucleo({ taller, politica: () => politica, ahora: () => 1_000, ...(o.preguntar ? { preguntar: o.preguntar } : {}) })
  return { taller, nucleo, cambiar: (p: Partial<PoliticaPuerta>) => { politica = { ...politica, ...p } } }
}
const pedir = async (n: ReturnType<typeof crearNucleo>, quien = CLAUDE, mas: Record<string, unknown> = {}) => {
  const r = await n.hazlo({ texto: 'Arregla el login', quien, ...mas })
  if (!r.ok) throw new Error(r.error)
  return r.id
}

describe('los estados de fuera', () => {
  it('cada estado del Taller tiene el suyo', () => {
    expect(estadoFuera({ estado: 'preparando' })).toBe('trabajando')
    expect(estadoFuera({ estado: 'trabajando' })).toBe('trabajando')
    expect(estadoFuera({ estado: 'esperando' })).toBe('te-necesita')
    expect(estadoFuera({ estado: 'lista' })).toBe('para-revisar')
    expect(estadoFuera({ estado: 'error' })).toBe('fallo')
    expect(estadoFuera({ estado: 'parada' })).toBe('parada')
  })
})

describe('hazlo', () => {
  it('crea la tarea con quién la pidió, en una carpeta nueva si no se da ninguna', async () => {
    const { taller, nucleo } = montar()
    const id = await pedir(nucleo)
    expect(taller.hechos).toEqual([`encargar ${id} nueva - puerta:${CLAUDE.id}:Claude Code`])
  })

  it('con la puerta apagada no hace nada', async () => {
    const { taller, nucleo } = montar({ encendida: false })
    const r = await nucleo.hazlo({ texto: 'x', quien: CLAUDE })
    expect(r).toMatchObject({ ok: false, codigo: 'apagada' })
    expect(taller.hechos).toEqual([])
    expect(nucleo.recientes(CLAUDE)).toMatchObject({ ok: false, codigo: 'apagada' })
  })

  it('una carpeta no permitida se rechaza con un error claro y no se crea nada', async () => {
    const { taller, nucleo } = montar()
    const r = await nucleo.hazlo({ texto: 'x', carpeta: join(RAIZ, 'casa'), quien: CLAUDE })
    expect(r).toMatchObject({ ok: false, codigo: 'rechazada', error: expect.stringContaining(WEB) })
    expect(taller.hechos).toEqual([])
    await pedir(nucleo, CLAUDE, { carpeta: join(WEB, 'src') })
    expect(taller.hechos[0]).toContain(join(WEB, 'src'))
  })

  it('sin texto o con demasiado no hay tarea', async () => {
    const { nucleo } = montar()
    expect(await nucleo.hazlo({ texto: '  ', quien: CLAUDE })).toMatchObject({ ok: false, codigo: 'invalida' })
    expect(await nucleo.hazlo({ texto: 42, quien: CLAUDE })).toMatchObject({ ok: false, codigo: 'invalida' })
    expect(await nucleo.hazlo({ texto: 'x'.repeat(20_001), quien: CLAUDE })).toMatchObject({ ok: false, codigo: 'invalida' })
  })

  it('el esfuerzo se recorta al tope y se avisa', async () => {
    const { taller, nucleo } = montar({ esfuerzoMax: 'normal' })
    const r = await nucleo.hazlo({ texto: 'x', esfuerzo: 'maximo', quien: CLAUDE })
    expect(r).toMatchObject({ ok: true, aviso: expect.stringContaining('normal') })
    expect(taller.hechos[0]).toContain(' normal ')
    expect(await nucleo.hazlo({ texto: 'x', esfuerzo: 'turbo', quien: CLAUDE })).toMatchObject({ ok: false, codigo: 'invalida' })
  })

  it('no pasa del tope a la vez, contando las que se están creando y las de todos los programas', async () => {
    const { taller, nucleo } = montar({ maxALaVez: 2 })
    const [a, b, c] = await Promise.all([nucleo.hazlo({ texto: '1', quien: CLAUDE }), nucleo.hazlo({ texto: '2', quien: CODEX }), nucleo.hazlo({ texto: '3', quien: CLAUDE })])
    expect([a.ok, b.ok, c.ok]).toEqual([true, true, false])
    // al acabar una, cabe otra
    taller.mover(a.ok ? a.id : '', { estado: 'lista' })
    expect((await nucleo.hazlo({ texto: '4', quien: CLAUDE })).ok).toBe(true)
  })

  it('las tareas de la persona no cuentan para el tope de fuera', async () => {
    const { taller, nucleo } = montar({ maxALaVez: 1 })
    taller.tareas.set('persona', { id: 'persona', titulo: 'suya', estado: 'trabajando', carpeta: null, inicio: 1, motorNombre: 'Claude', modelo: null,
      cambios: null, uso: { entrada: 0, salida: 0, pensamiento: 0 }, permiso: null })
    expect((await nucleo.hazlo({ texto: 'x', quien: CLAUDE })).ok).toBe(true)
    expect((await nucleo.hazlo({ texto: 'y', quien: CLAUDE })).ok).toBe(false)
  })

  it('si el Taller no puede, el error vuelve tal cual', async () => {
    const { taller, nucleo } = montar()
    taller.encargar = async () => { throw new Error('No hay ninguna IA con sitio.') }
    expect(await nucleo.hazlo({ texto: 'x', quien: CLAUDE })).toEqual({ ok: false, codigo: 'fallo', error: 'No hay ninguna IA con sitio.' })
  })
})

describe('cada programa ve solo lo suyo', () => {
  it('otro programa no encuentra la tarea, ni la de la persona', async () => {
    const { taller, nucleo } = montar()
    const id = await pedir(nucleo)
    for (const r of [await nucleo.ver(id, CODEX), await nucleo.parar(id, CODEX), await nucleo.aplicar(id, CODEX), await nucleo.deshacer(id, CODEX), await nucleo.esperar(id, CODEX, 10)])
      expect(r).toMatchObject({ ok: false, codigo: 'no-encontrada' })
    expect(taller.hechos.filter((h) => !h.startsWith('encargar'))).toEqual([])
    taller.tareas.set('persona', { ...taller.tareas.get(id)!, id: 'persona', origen: undefined })
    expect(await nucleo.ver('persona', CLAUDE)).toMatchObject({ ok: false, codigo: 'no-encontrada' })
    expect(nucleo.recientes(CODEX)).toEqual({ ok: true, tareas: [] })
    const r = nucleo.recientes(CLAUDE)
    expect(r.ok && r.tareas.map((t) => t.id)).toEqual([id])
  })
})

describe('ver', () => {
  it('mientras trabaja: recibo pendiente, sin diff, y se puede esperar o parar', async () => {
    const { nucleo } = montar()
    const id = await pedir(nucleo)
    const r = await nucleo.ver(id, CLAUDE)
    if (!r.ok) throw new Error(r.error)
    expect(r.tarea).toMatchObject({ estado: 'trabajando', final: false, recibo: { estado: 'pendiente' }, pidio: 'Claude Code', puedes: ['ver', 'esperar', 'parar'] })
    expect(r.tarea.diff).toBeUndefined()
  })

  it('al acabar: el recibo, los ficheros, el diff recortado, coste y tiempo', async () => {
    const { taller, nucleo } = montar({ aplicar: 'siempre' }, { diff: 'x'.repeat(MAX_DIFF + 100) })
    const id = await pedir(nucleo, CLAUDE, { carpeta: WEB })
    taller.mover(id, terminada())
    const r = await nucleo.ver(id, CLAUDE)
    if (!r.ok) throw new Error(r.error)
    expect(r.tarea).toMatchObject({ estado: 'para-revisar', final: true, recibo: { estado: 'verificado', prueba: 'npm test' },
      cambios: { ficheros: 2, mas: 10, menos: 3, recortada: false }, coste: { cantidad: 0.012, moneda: 'USD' }, fichas: { entrada: 1200, salida: 300 }, tiempoMs: 60_000,
      puedes: ['ver', 'aplicar'] })
    expect(r.tarea.diff).toEqual({ texto: 'x'.repeat(MAX_DIFF), truncado: true })
  })

  it('sin recibo guardado, lo calcula de lo que se vio; y uno que falló lo dice', async () => {
    const { taller, nucleo } = montar()
    const id = await pedir(nucleo)
    taller.mover(id, { ...terminada(), recibo: undefined, comprobacion: { editoDespues: false } })
    const r = await nucleo.ver(id, CLAUDE)
    expect(r.ok && r.tarea.recibo.estado).toBe('sin-pruebas')
    taller.mover(id, { estado: 'error', error: 'se acabó la cuota', recibo: undefined })
    const f = await nucleo.ver(id, CLAUDE)
    expect(f.ok && f.tarea).toMatchObject({ estado: 'fallo', final: true, frase: expect.stringContaining('se acabó la cuota') })
  })

  it('si espera un permiso, lo dice: solo la persona puede darlo', async () => {
    const { taller, nucleo } = montar()
    const id = await pedir(nucleo)
    taller.mover(id, { estado: 'esperando', permiso: { titulo: 'npm install', opciones: [] } })
    const r = await nucleo.ver(id, CLAUDE)
    expect(r.ok && r.tarea).toMatchObject({ estado: 'te-necesita', final: false, frase: expect.stringContaining('npm install') })
  })

  it('la lista de ficheros se recorta', async () => {
    const { taller, nucleo } = montar()
    const id = await pedir(nucleo)
    taller.mover(id, terminada(80))
    const r = await nucleo.ver(id, CLAUDE, { diff: false })
    expect(r.ok && r.tarea.cambios).toMatchObject({ ficheros: 80, recortada: true })
    expect(r.ok && r.tarea.cambios!.lista.length).toBe(50)
    expect(taller.hechos.some((h) => h.startsWith('diff'))).toBe(false)
  })
})

describe('esperar', () => {
  it('vuelve en cuanto acaba, oyendo, sin preguntar en bucle, y deja de oír', async () => {
    const { taller, nucleo } = montar()
    const id = await pedir(nucleo)
    const lista = vi.spyOn(taller, 'lista')
    const p = nucleo.esperar(id, CLAUDE, 60_000)
    await new Promise((r) => setTimeout(r, 30))
    const llamadasEsperando = lista.mock.calls.length
    expect(llamadasEsperando).toBeLessThan(6)   // nada de sondear mientras espera
    expect(taller.oyentes()).toBe(1)
    taller.mover(id, { estado: 'trabajando', turnos: 1 } as never)   // un cambio que no acaba: sigue esperando
    taller.mover(id, terminada())
    const r = await p
    expect(r).toMatchObject({ ok: true, agotado: false, tarea: { estado: 'para-revisar' } })
    expect(taller.oyentes()).toBe(0)
  })

  it('vuelve también si necesita a la persona', async () => {
    const { taller, nucleo } = montar()
    const id = await pedir(nucleo)
    const p = nucleo.esperar(id, CLAUDE, 60_000)
    taller.mover(id, { estado: 'esperando' })
    expect(await p).toMatchObject({ ok: true, agotado: false, tarea: { estado: 'te-necesita' } })
  })

  it('al plazo, vuelve con lo que haya y dice que se agotó', async () => {
    const { taller, nucleo } = montar()
    const id = await pedir(nucleo)
    expect(await nucleo.esperar(id, CLAUDE, 20)).toMatchObject({ ok: true, agotado: true, tarea: { estado: 'trabajando' } })
    expect(await nucleo.esperar(id, CLAUDE, 0)).toMatchObject({ ok: true, agotado: true })
    expect(taller.oyentes()).toBe(0)
  })

  it('si ya acabó, vuelve en el acto', async () => {
    const { taller, nucleo } = montar()
    const id = await pedir(nucleo)
    taller.mover(id, terminada())
    expect(await nucleo.esperar(id, CLAUDE, 60_000)).toMatchObject({ ok: true, agotado: false })
  })
})

describe('aplicar según la política', () => {
  const lista = async (mas: Partial<PoliticaPuerta>, o: { preguntar?: (p: unknown) => Promise<boolean> } = {}) => {
    const m = montar(mas, o)
    const id = await pedir(m.nucleo, CLAUDE, { carpeta: WEB })
    m.taller.mover(id, terminada())
    return { ...m, id }
  }

  it('nunca (lo de serie): no se aplica y se dice por qué', async () => {
    const { taller, nucleo, id } = await lista({ aplicar: 'nunca' })
    expect(await nucleo.aplicar(id, CLAUDE)).toMatchObject({ ok: false, codigo: 'rechazada', error: expect.stringContaining('no deja aplicar') })
    expect(taller.hechos).not.toContain(`aplicar ${id}`)
    const v = await nucleo.ver(id, CLAUDE)
    expect(v.ok && v.tarea.puedes).not.toContain('aplicar')
  })

  it('siempre: se aplica y luego se puede deshacer', async () => {
    const { taller, nucleo, id } = await lista({ aplicar: 'siempre' })
    const r = await nucleo.aplicar(id, CLAUDE)
    expect(r).toMatchObject({ ok: true, tarea: { aplicacion: { estado: 'aplicada', ficheros: 2 }, puedes: ['ver', 'deshacer'] } })
    expect(taller.hechos).toContain(`aplicar ${id}`)
    expect(await nucleo.aplicar(id, CLAUDE)).toMatchObject({ ok: false, error: 'Ya está aplicada.' })
    expect(await nucleo.deshacer(id, CLAUDE)).toMatchObject({ ok: true, tarea: { aplicacion: null } })
    expect(taller.hechos).toContain(`deshacer ${id}`)
  })

  it('preguntar: no aplica hasta que la persona dice que sí, y si dice que no, no', async () => {
    let contestar: (si: boolean) => void = () => {}
    const preguntar = vi.fn(() => new Promise<boolean>((r) => { contestar = r }))
    const { taller, nucleo, id } = await lista({ aplicar: 'preguntar' }, { preguntar })
    expect(await nucleo.aplicar(id, CLAUDE)).toMatchObject({ ok: true, tarea: { aplicacion: { estado: 'pedida' } } })
    expect(taller.hechos).not.toContain(`aplicar ${id}`)
    await nucleo.aplicar(id, CLAUDE)   // pedirlo otra vez no pregunta dos veces
    expect(preguntar).toHaveBeenCalledTimes(1)
    contestar(true)
    await new Promise((r) => setTimeout(r, 0))
    expect(taller.hechos).toContain(`aplicar ${id}`)

    const otro = await lista({ aplicar: 'preguntar' }, { preguntar: async () => false })
    await otro.nucleo.aplicar(otro.id, CLAUDE)
    await new Promise((r) => setTimeout(r, 0))
    expect(otro.taller.hechos).not.toContain(`aplicar ${otro.id}`)
    const v = await otro.nucleo.ver(otro.id, CLAUDE)
    expect(v.ok && v.tarea.aplicacion).toMatchObject({ estado: 'rechazada' })
  })

  it('no aplica lo que aún trabaja ni lo que se hizo en una carpeta nueva', async () => {
    const m = montar({ aplicar: 'siempre' })
    const id = await pedir(m.nucleo, CLAUDE, { carpeta: WEB })
    expect(await m.nucleo.aplicar(id, CLAUDE)).toMatchObject({ ok: false, error: expect.stringContaining('no ha terminado') })
    const nueva = await pedir(m.nucleo)
    m.taller.mover(nueva, terminada())
    expect(await m.nucleo.aplicar(nueva, CLAUDE)).toMatchObject({ ok: false, error: expect.stringContaining('carpeta nueva') })
    expect(m.taller.hechos.filter((h) => h.startsWith('aplicar'))).toEqual([])
  })
})

describe('parar', () => {
  it('para lo que trabaja y deja en paz lo que ya acabó', async () => {
    const { taller, nucleo } = montar()
    const id = await pedir(nucleo)
    expect(await nucleo.parar(id, CLAUDE)).toMatchObject({ ok: true, tarea: { estado: 'parada', final: true } })
    const otra = await pedir(nucleo)
    taller.mover(otra, terminada())
    await nucleo.parar(otra, CLAUDE)
    expect(taller.hechos.filter((h) => h.startsWith('parar'))).toEqual([`parar ${id}`])
  })
})
