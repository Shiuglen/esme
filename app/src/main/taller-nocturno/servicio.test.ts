import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { TareaBanco } from '../banco/banco'
import { abrirGenoma, type GenomaVivo } from '../genoma/activo'
import { GENOMA_BASE } from '../genoma/genoma'
import { BASE, contiene, leerArchivo, lineaDe, type Variante } from './archivo'
import type { Corrida } from './juzgar'
import { leerGuardado, PREFERENCIAS_NOCHE, type AvisoNoche, type Guardado, type PreferenciasNoche } from './preferencias'
import { ServicioNoche, type BancoDeNoche, type EstadoNoche, type IaDeNoche } from './servicio'

const tarea = (id: string, grupo: 'vista' | 'apartada'): TareaBanco => ({
  id, commit: 'a'.repeat(40), fecha: '2026-11-13', titulo: id, encargo: id, tipo: 'arreglar', lenguaje: 'ts', grupo,
  pruebas: ['app/src/x.test.ts'], f2p: ['x'], total: 1, sesion: null, tamano: { lineas: 10, ficheros: 1 },
})
const TAREAS = [...Array.from({ length: 10 }, (_, i) => tarea(`v${i}`, 'vista')), ...Array.from({ length: 5 }, (_, i) => tarea(`a${i}`, 'apartada'))]
const TODAS = TAREAS.length * 2   // lo que cuesta juzgar del todo a la primera retadora: las dos corren todas
const GRATIS: IaDeNoche = { id: 'openrouter/qwen:free', nombre: 'Qwen (gratis) · OpenRouter' }
const LOCAL: IaDeNoche = { id: 'ollama/qwen3#gratis', nombre: 'Qwen 3 (gratis) · Ollama' }
const a = (dia: number, hora: number) => new Date(2026, 10, dia, hora, 0).getTime()

type Variantes = { id: string; cambios: Record<string, unknown> }
const dirs: string[] = []
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })

/** Cada cambio que lleva una variante le quita un 40 % de gasto: toda hija gana a su madre. */
const cadaCambioAhorra = (v: Variantes): Partial<Corrida> => ({ fichas: 1000 * 0.6 ** Object.keys(v.cambios).length })

function montar(o: { rinde?: (v: Variantes, t: TareaBanco, n: number) => Partial<Corrida> | Promise<Partial<Corrida>>; prefs?: Partial<PreferenciasNoche>; guardado?: Partial<Guardado>
  archivo?: Variante[]; ias?: IaDeNoche[]; banco?: BancoDeNoche; sinGenoma?: boolean; alCorrer?: (n: number, señal: AbortSignal) => Promise<void> | void } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'noche-servicio-'))
  dirs.push(dir)
  const m = {
    reloj: a(13, 2), libre: true, presente: false, ias: o.ias ?? [GRATIS, LOCAL],
    banco: o.banco ?? ({ ok: true, entorno: { repo: '/repo' }, tareas: TAREAS } as BancoDeNoche),
    guardado: leerGuardado({ v: 1, preferencias: { ...PREFERENCIAS_NOCHE, encendido: true, ia: GRATIS.id, corridas: 40, ...o.prefs }, ...o.guardado }),
    texto: (o.archivo ?? []).map(lineaDe).join(''), corridas: [] as string[], conIa: [] as string[], avisos: [] as AvisoNoche[], estados: [] as EstadoNoche[],
    genoma: null as GenomaVivo | null,
  }
  m.genoma = o.sinGenoma ? null : abrirGenoma({ ruta: join(dir, 'genoma.json'), ahora: () => m.reloj })
  const s = new ServicioNoche({
    leer: () => m.guardado, escribir: (g) => { m.guardado = g },
    archivo: () => leerArchivo(m.texto), guardarVariante: (v) => { m.texto += lineaDe(v) },
    ias: async () => m.ias, banco: async () => m.banco, genoma: () => m.genoma, base: GENOMA_BASE,
    correr: ({ ia, señal }) => async (v, t) => {
      const n = m.corridas.length + 1
      m.corridas.push(`${v.id}:${t.id}`); m.conIa.push(ia)
      await o.alCorrer?.(n, señal)
      const c: Corrida = { tarea: t.id, grupo: t.grupo, pasa: true, fichas: 1000, usd: 0, ms: 10, tocoPruebas: false, ia, ...(await (o.rinde ?? cadaCambioAhorra)(v, t, n)) }
      return señal.aborted ? { ...c, pasa: false, corte: true, error: 'se paró a mitad' } : c
    },
    libre: () => m.libre, presente: () => m.presente,
    avisar: (x) => { m.avisos.push(x) }, emitir: (e) => { m.estados.push(e) }, ahora: () => m.reloj++,
  })
  const archivo = () => leerArchivo(m.texto)
  /** Un latido, y esperar a que la noche que haya empezado termine. */
  const latido = async () => { await s.revisar(); await s.terminado() }
  return { s, m, archivo, latido }
}

describe('cuándo trabaja', () => {
  it('apagado (como viene) no hace nada, aunque sea de noche y no estés', async () => {
    const { m, latido } = montar({ prefs: { encendido: false } })
    await latido()
    expect(m.corridas).toEqual([])
    expect(m.guardado.noche).toBeNull()
  })
  it('encendido, de noche y sin ti: prueba un cambio, se lo queda si gana y lo deja activo', async () => {
    const { s, m, archivo, latido } = montar()
    await latido()
    expect(m.corridas).toHaveLength(TODAS)
    expect(new Set(m.conIa)).toEqual(new Set([GRATIS.id]))
    const promovida = archivo().find((v) => v.estado === 'promovida')!
    expect(Object.keys(promovida.cambios)).toHaveLength(1)
    expect(m.genoma!.estado().activa).toMatchObject({ cambios: promovida.cambios, huella: promovida.huella })
    expect(m.genoma!.estado().activa!.motivo).toMatch(/^Me mejoré de noche: [a-zñ].*\. En tus tareas apartadas comprueba lo mismo \(5 de 5\) con un 40 % menos de gasto$/)
    const e = await s.estado()
    expect(e).toMatchObject({ trabajando: false, falta: null, tareas: 15, probando: null, mejora: { frase: promovida.frase } })
    expect(e.historia[0]).toMatchObject({ noche: '2026-11-13', ia: GRATIS.id, resultado: 'promovida', corridas: TODAS, variante: promovida.id })
    expect(e.historia[0].frase).toMatch(/^Esta noche me he mejorado: /)
    // una mejora por noche: aunque quede tope, esa noche ya no prueba más
    expect(m.guardado.noche).toEqual({ clave: '2026-11-13', corridas: TODAS, cerrada: true })
    await latido()
    expect(m.corridas).toHaveLength(TODAS)
  })
  it.each([
    ['de día', (m: ReturnType<typeof montar>['m']) => { m.reloj = a(13, 12) }],
    ['si estás usando el ordenador', (m: ReturnType<typeof montar>['m']) => { m.libre = false }],
  ])('%s no empieza', async (_n, poner) => {
    const { m, latido } = montar()
    poner(m)
    await latido()
    expect(m.corridas).toEqual([])
    expect(m.guardado.historia).toEqual([])
  })
  it('respeta el tope de cada noche y la siguiente sigue con el mismo cambio, sin repetir tareas', async () => {
    const { s, m, archivo, latido } = montar({ prefs: { corridas: 8 } })
    await latido()
    expect(m.corridas).toHaveLength(8)
    expect(m.guardado.noche).toEqual({ clave: '2026-11-13', corridas: 8, cerrada: true })
    expect((await s.estado()).probando).toMatchObject({ tareas: 4 })
    expect(m.guardado.historia[0]).toMatchObject({ resultado: 'a-medias', corridas: 8 })
    await latido()
    expect(m.corridas).toHaveLength(8)   // esa noche ya no da más
    const nueva = archivo().find((v) => v.estado === 'nueva')!.id
    for (let dia = 14; dia <= 16; dia++) { m.reloj = a(dia, 2); await latido() }
    expect(m.corridas).toHaveLength(TODAS)
    expect(new Set(m.corridas).size).toBe(TODAS)
    expect(archivo().find((v) => v.id === nueva)!.estado).toBe('promovida')
    expect(m.guardado.noche).toEqual({ clave: '2026-11-16', corridas: TODAS - 24, cerrada: true })
  })
  it('si un cambio pierde, esa misma noche prueba otro mientras quede tope; lo que corrió la que manda no se repite', async () => {
    const { m, archivo, latido } = montar({ rinde: (v) => ({ fichas: v.id === BASE ? 1000 : 1100 }), prefs: { corridas: 30 } })
    await latido()
    // cada retadora gasta más y cae en la criba (6 tareas suyas); la que manda solo corre las de cada criba que no tenía
    expect(m.corridas).toHaveLength(30)
    expect(new Set(m.corridas).size).toBe(30)
    const descartadas = archivo().filter((v) => v.estado === 'descartada')
    expect(descartadas.length).toBeGreaterThanOrEqual(2)
    expect(new Set(descartadas.map((v) => v.huella)).size).toBe(descartadas.length)
    expect(m.genoma!.estado().activa).toBeNull()
    expect(m.guardado.historia.filter((h) => h.resultado === 'descartada')).toHaveLength(descartadas.length)
    expect(m.guardado.noche).toMatchObject({ corridas: 30, cerrada: true })
    expect(m.guardado.porDecir).toBeNull()   // probar y no quedarse nada no es algo que haya que decirte
  })
  it('con la que manda ya medida, cada cambio que pierde cuesta 6 tareas: con un tope de 60, diez cambios en una noche', async () => {
    const corrida = (t: TareaBanco, huella: string): Corrida => ({ tarea: t.id, grupo: t.grupo, pasa: true, fichas: 1000, usd: 0, ms: 1, tocoPruebas: false, ia: GRATIS.id, cuando: 1 })
    const huella = montar().m.genoma!.estado().base
    const base: Variante = { v: 1, id: BASE, padre: null, cambios: {}, huella, base: huella, frase: 'La configuración de serie', creada: 1, corridas: TAREAS.map((t) => corrida(t, huella)), estado: 'probada' }
    const { m, archivo, latido } = montar({ rinde: () => ({ fichas: 1100 }), prefs: { corridas: 60 }, archivo: [base] })
    await latido()
    expect(m.corridas).toHaveLength(60)
    expect(m.corridas.every((c) => !c.startsWith(`${BASE}:`))).toBe(true)
    expect(archivo().filter((v) => v.estado === 'descartada')).toHaveLength(10)
    expect(m.guardado.historia).toHaveLength(10)
  })
  it('si vuelves a mitad, para (la tarea en curso no cuenta), y sigue cuando te vas otra vez', async () => {
    let soltar = () => {}
    const { s, m, archivo } = montar({ alCorrer: (n, señal) => (n === 4 ? new Promise<void>((ok) => { soltar = ok; señal.addEventListener('abort', () => ok()) }) : undefined) })
    await s.revisar()
    await new Promise((ok) => setTimeout(ok, 20))
    expect((await s.estado()).trabajando).toBe(true)
    m.libre = false
    await s.revisar()   // el latido ve que has vuelto y para
    expect((await s.estado()).trabajando).toBe(false)
    expect(m.corridas).toHaveLength(4)
    expect(m.guardado.noche).toEqual({ clave: '2026-11-13', corridas: 4, cerrada: false })
    expect(m.guardado.historia[0]).toMatchObject({ resultado: 'a-medias' })
    const cortada = archivo().flatMap((v) => v.corridas).filter((c) => c.corte)
    expect(cortada).toHaveLength(1)
    // sigues delante: no empieza
    await s.revisar(); await s.terminado()
    expect(m.corridas).toHaveLength(4)
    // te vas: sigue esa misma noche, y repite la tarea que se cortó
    m.libre = true; soltar()
    await s.revisar(); await s.terminado()
    expect(m.corridas[4]).toBe(m.corridas[3])
    expect(archivo().some((v) => v.estado === 'promovida')).toBe(true)
  })
  it('si se acaba la noche a mitad, para igual; y apagarlo también lo para', async () => {
    for (const cortar of ['amanece', 'apagar'] as const) {
      const { s, m } = montar({ alCorrer: (n, señal) => (n === 3 ? new Promise<void>((ok) => { señal.addEventListener('abort', () => ok()) }) : undefined) })
      await s.revisar()
      await new Promise((ok) => setTimeout(ok, 20))
      if (cortar === 'amanece') { m.reloj = a(13, 7); await s.revisar() } else expect(await s.ajustar({ encendido: false })).toMatchObject({ ok: true })
      expect((await s.estado()).trabajando).toBe(false)
      expect(m.corridas).toHaveLength(3)
    }
  })
  it('sin tus tareas cargadas, sin banco o sin IA no empieza, dice qué falta y no da la noche por hecha', async () => {
    const casos: [Parameters<typeof montar>[0], RegExp][] = [
      [{ sinGenoma: true }, /aún se están cargando/],
      [{ banco: { ok: false, falta: 'Aún no tengo tareas tuyas de examen.' } }, /Aún no tengo tareas tuyas de examen/],
      [{ ias: [] }, /necesito una IA gratis o una de tu ordenador/],
      [{ guardado: { preferencias: { ...PREFERENCIAS_NOCHE, encendido: true, ia: null } } }, /Elige con qué IA/],
    ]
    for (const [o, falta] of casos) {
      const { s, m, latido } = montar(o)
      await latido()
      expect(m.corridas).toEqual([])
      expect((await s.estado()).falta).toMatch(falta)
      expect(m.guardado.noche?.cerrada ?? false).toBe(false)
      expect(await s.ahoraMismo()).toMatchObject({ ok: false, error: expect.stringMatching(falta) })
    }
  })
})

describe('no gasta tu dinero', () => {
  it('solo se puede elegir una IA gratis o de tu ordenador, y no se enciende sin elegirla', async () => {
    const { s, m } = montar({ prefs: { encendido: false, ia: null } })
    expect(await s.ajustar({ ia: 'anthropic/claude-opus-5-5' })).toEqual({ ok: false, error: 'De noche solo trabajo con una IA gratis o de tu ordenador, y esa no lo es.' })
    expect(await s.ajustar({ encendido: true })).toEqual({ ok: false, error: 'Elige antes con qué IA me pruebo de noche.' })
    expect(m.guardado.preferencias).toMatchObject({ encendido: false, ia: null })
    expect(await s.ajustar({ ia: LOCAL.id, encendido: true })).toMatchObject({ ok: true, estado: { preferencias: { encendido: true, ia: LOCAL.id }, falta: null } })
    expect(await s.ajustar({ ia: null })).toMatchObject({ ok: false })
    expect(await s.ajustar({ corridas: 0 })).toMatchObject({ ok: false })
    expect(m.guardado.preferencias).toMatchObject({ encendido: true, ia: LOCAL.id, corridas: 40 })
  })
  it('si la IA elegida deja de ser gratis (o desaparece), no trabaja ni la cambia por otra: te pide que elijas', async () => {
    const { s, m, latido } = montar()
    m.ias = [LOCAL]
    await latido()
    expect(m.corridas).toEqual([])
    expect((await s.estado()).falta).toMatch(/ya no está entre las gratis o las de tu ordenador: elige otra/)
  })
  it('si una tarea dice que costó dinero, para, se apaga solo y te lo dice con urgencia', async () => {
    const { s, m, latido } = montar({ rinde: (_v, _t, n) => (n === 3 ? { usd: 0.02 } : {}) })
    await latido()
    expect(m.corridas).toHaveLength(3)
    expect(m.guardado.preferencias.encendido).toBe(false)
    expect(m.guardado.historia[0]).toMatchObject({ resultado: 'gasto', corridas: 3 })
    m.presente = true
    await s.revisar()
    expect(m.avisos).toHaveLength(1)
    expect(m.avisos[0]).toMatchObject({ titulo: 'He dejado de mejorarme de noche', urgente: true })
    expect(m.avisos[0].cuerpo).toMatch(/costó 0,0200 \$ y de noche no gasto tu dinero\. Lo he apagado/)
    m.presente = false; m.reloj = a(14, 2)
    await latido()
    expect(m.corridas).toHaveLength(3)   // apagado: la noche siguiente no corre
  })
})

describe('te lo dice y se deshace', () => {
  it('la mejora se te dice cuando vuelves, una vez, y aunque Esme se haya cerrado entre medias', async () => {
    const { s, m, latido } = montar()
    await latido()
    expect(m.avisos).toEqual([])   // a las dos de la madrugada no se avisa a nadie
    expect(m.guardado.porDecir).toMatchObject({ titulo: 'Esta noche me he mejorado', urgente: false, deshacer: true })
    expect(m.guardado.porDecir!.cuerpo).toMatch(/^[A-ZÁÉÍÓÚ].*Si no te convence, se deshace con un gesto\.$/)
    // Esme se cierra y se abre: otro servicio con lo mismo guardado
    const otra = montar({ guardado: m.guardado, archivo: leerArchivo(m.texto) })
    otra.m.presente = true; otra.m.reloj = a(13, 9)
    await otra.s.revisar()
    expect(otra.m.avisos).toEqual([m.guardado.porDecir])
    await otra.s.revisar()
    expect(otra.m.avisos).toHaveLength(1)
    expect(otra.m.guardado.porDecir).toBeNull()
    void s
  })
  it('deshacer: vuelve lo de antes, queda apuntado y ese cambio no se vuelve a proponer, ni solo ni dentro de otro', async () => {
    const { s, m, archivo, latido } = montar({ prefs: { corridas: 60 } })
    await latido()
    const mejora = archivo().find((v) => v.estado === 'promovida')!
    const r = await s.deshacer()
    expect(r).toMatchObject({ ok: true, estado: { mejora: null } })
    expect(m.genoma!.estado().activa).toBeNull()
    expect(archivo().find((v) => v.id === mejora.id)).toMatchObject({ estado: 'retirada', motivo: 'la deshiciste' })
    expect(m.guardado.porDecir).toBeNull()   // lo que ya deshiciste no se anuncia
    expect(await s.deshacer()).toEqual({ ok: false, error: 'No hay ninguna mejora de noche que deshacer.' })
    for (let dia = 14; dia <= 19; dia++) { m.reloj = a(dia, 2); await latido() }
    const despues = archivo().filter((v) => v.creada > mejora.creada)
    expect(despues.length).toBeGreaterThanOrEqual(3)
    expect(despues.filter((v) => contiene(v.cambios, mejora.cambios))).toEqual([])
    const activa = m.genoma!.estado().activa
    expect(activa && contiene(activa.cambios, mejora.cambios)).toBeFalsy()
  })
  it('deshacer la segunda mejora deja la primera, y la retadora a medias que la llevaba dentro se descarta', async () => {
    const { s, m, archivo, latido } = montar({ prefs: { corridas: 60 } })
    await latido()
    m.reloj = a(14, 2); await latido()
    const [p1, p2] = archivo().filter((v) => v.estado === 'promovida')
    expect(m.genoma!.estado().huella).toBe(p2.huella)
    // tercera noche, con poco tope: queda una retadora a medias, hija de alguna de las de antes
    await s.ajustar({ corridas: 4 })
    m.reloj = a(15, 2); await latido()
    const aMedias = archivo().find((v) => v.estado === 'nueva')!
    expect(await s.deshacer()).toMatchObject({ ok: true, estado: { mejora: { frase: p1.frase } } })
    expect(m.genoma!.estado().huella).toBe(p1.huella)
    expect(archivo().find((v) => v.id === p2.id)!.estado).toBe('retirada')
    const queFue = archivo().find((v) => v.id === aMedias.id)!
    expect(queFue.estado).toBe(contiene(aMedias.cambios, p2.cambios) ? 'descartada' : 'nueva')
  })
  it('lo que elegiste tú a mano no es una mejora de noche: no se ofrece deshacerlo desde aquí, y las siguientes se miden contra ello', async () => {
    const { s, m, archivo, latido } = montar({ prefs: { corridas: 4 } })
    expect(m.genoma!.activar({ 'propio.pasos': 30 }, 'lo elegí yo').ok).toBe(true)
    await latido()
    const tuya = archivo().find((v) => v.estado === 'promovida')!
    expect(tuya).toMatchObject({ padre: null, motivo: 'la elegiste tú', cambios: { 'propio.pasos': 30 } })
    expect((await s.estado()).mejora).toBeNull()
    expect(await s.deshacer()).toEqual({ ok: false, error: 'No hay ninguna mejora de noche que deshacer.' })
    expect(m.genoma!.estado().activa).not.toBeNull()
    expect(m.corridas.every((c) => !c.startsWith(`${BASE}:`))).toBe(true)   // la que manda es la tuya, no la de serie
  })
  it('si bajas el tope por debajo de lo que ya corrió esa noche, no vuelve a empezar', async () => {
    let soltar = () => {}
    const { s, m } = montar({ alCorrer: (n, señal) => (n === 5 ? new Promise<void>((ok) => { soltar = ok; señal.addEventListener('abort', () => ok()) }) : undefined) })
    await s.revisar()
    await new Promise((ok) => setTimeout(ok, 20))
    m.libre = false; await s.revisar()   // vuelves: la noche queda abierta con 5 corridas
    expect(m.guardado.noche).toEqual({ clave: '2026-11-13', corridas: 5, cerrada: false })
    expect(await s.ajustar({ corridas: 4 })).toMatchObject({ ok: true })
    m.libre = true; m.estados.length = 0; soltar()
    await s.revisar(); await s.terminado()
    expect(m.corridas).toHaveLength(5)
    expect(m.estados.some((e) => e.trabajando)).toBe(false)
  })
  it('si la deshiciste por otro lado (el genoma ya no la tiene), la noche siguiente lo apunta antes de probar nada', async () => {
    const { m, archivo, latido } = montar()
    await latido()
    const mejora = archivo().find((v) => v.estado === 'promovida')!
    expect(m.genoma!.deshacer().ok).toBe(true)
    m.reloj = a(14, 2); await latido()
    expect(archivo().find((v) => v.id === mejora.id)!.estado).toBe('retirada')
    expect(archivo().filter((v) => v.creada > mejora.creada && contiene(v.cambios, mejora.cambios))).toEqual([])
  })
  it('deshacer mientras está probando: primero para, y lo que probaba encima no sigue', async () => {
    const { s, m, archivo, latido } = montar({ prefs: { corridas: 60 } })
    await latido()
    const mejora = archivo().find((v) => v.estado === 'promovida')!
    const lenta = montar({ guardado: m.guardado, archivo: leerArchivo(m.texto), prefs: { corridas: 60 },
      alCorrer: (n, señal) => (n === 2 ? new Promise<void>((ok) => { señal.addEventListener('abort', () => ok()) }) : undefined) })
    expect(lenta.m.genoma!.activar(mejora.cambios, 'la de anoche').ok).toBe(true)
    lenta.m.reloj = a(14, 2)
    await lenta.s.revisar()
    await new Promise((ok) => setTimeout(ok, 20))
    expect((await lenta.s.estado()).trabajando).toBe(true)
    expect(await lenta.s.deshacer()).toMatchObject({ ok: true, estado: { trabajando: false, mejora: null } })
    expect(lenta.m.genoma!.estado().activa).toBeNull()
    expect(lenta.archivo().find((v) => v.id === mejora.id)!.estado).toBe('retirada')
  })
  it('con una IA que no comprueba ninguna tarea lo dice una vez, sigue midiendo las que faltan y no llena la historia', async () => {
    const { s, m, latido } = montar({ rinde: () => ({ pasa: false }) })
    await latido()
    expect(m.corridas).toHaveLength(12)
    expect(m.guardado.noche).toMatchObject({ corridas: 12, cerrada: true })
    m.presente = true; await s.revisar()
    expect(m.avisos).toHaveLength(1)
    expect(m.avisos[0]).toMatchObject({ titulo: `Con ${GRATIS.nombre} no puedo mejorarme de noche`, urgente: false })
    expect(m.avisos[0].cuerpo).toMatch(/\(0 de 12\)/)
    m.presente = false
    for (let dia = 14; dia <= 17; dia++) { m.reloj = a(dia, 2); await latido() }
    expect(m.corridas).toHaveLength(15)   // las 3 que faltaban, y nada más
    m.presente = true; await s.revisar()
    expect(m.avisos).toHaveLength(1)
    // 13-nov (0 de 12), 14-nov (0 de 15) y la última vez que se dijo lo mismo sin correr nada
    expect(m.guardado.historia.map((h) => [h.noche, h.corridas])).toEqual([['2026-11-13', 12], ['2026-11-14', 3], ['2026-11-17', 0]])
  })
  it('si no se pudo dejar activa la mejora, lo dice, no la da por puesta y la noche siguiente lo vuelve a intentar', async () => {
    const { m, archivo, latido } = montar()
    const de = m.genoma!
    let falla = true
    m.genoma = { ...de, activar: (c, motivo) => (falla ? { ok: false, errores: ['No se pudo guardar el genoma: disco lleno'] } : de.activar(c, motivo)) }
    await latido()
    expect(m.guardado.historia[0]).toMatchObject({ resultado: 'fallo', frase: 'Esta noche no pude terminar la prueba: No se pudo guardar el genoma: disco lleno' })
    expect(m.guardado.noche!.cerrada).toBe(true)
    expect(archivo().some((v) => v.estado === 'promovida')).toBe(false)
    expect(m.guardado.porDecir).toBeNull()
    falla = false; m.reloj = a(14, 2)
    await latido()
    expect(m.corridas).toHaveLength(TODAS)   // no repite nada: solo vuelve a juzgar
    expect(archivo().some((v) => v.estado === 'promovida')).toBe(true)
    expect(de.estado().activa).not.toBeNull()
  })
})

describe('ahora mismo', () => {
  it('prueba aunque sea de día y estés delante, sin gastar el tope de la noche; y te lo dice al acabar', async () => {
    const { s, m, archivo } = montar({ prefs: { encendido: false } })
    m.reloj = a(13, 12); m.libre = false; m.presente = true
    expect(await s.ahoraMismo()).toEqual({ ok: true })
    expect(await s.ahoraMismo()).toEqual({ ok: false, error: 'Ya estoy en ello.' })
    await s.revisar()   // el latido no para lo que pediste tú
    await s.terminado()
    expect(m.corridas).toHaveLength(TODAS)
    expect(archivo().some((v) => v.estado === 'promovida')).toBe(true)
    expect(m.guardado.noche).toBeNull()
    expect(m.avisos).toHaveLength(1)
    expect(m.avisos[0]).toMatchObject({ titulo: 'Esta noche me he mejorado', deshacer: true })
    expect(m.estados[0].trabajando).toBe(true)
    expect(m.estados[m.estados.length - 1].trabajando).toBe(false)
  })
  it('se puede parar, y lo hecho queda guardado', async () => {
    const { s, m, archivo } = montar({ alCorrer: (n, señal) => (n === 5 ? new Promise<void>((ok) => { señal.addEventListener('abort', () => ok()) }) : undefined) })
    expect(await s.ahoraMismo()).toEqual({ ok: true })
    await new Promise((ok) => setTimeout(ok, 20))
    await s.parar()
    expect((await s.estado()).trabajando).toBe(false)
    expect(m.corridas).toHaveLength(5)
    expect(archivo().flatMap((v) => v.corridas).filter((c) => !c.error)).toHaveLength(4)
  })
})
