import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { FICHAS_POR_PUNTO, PERFILES } from '../esfuerzo/niveles'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { NOTA_COPIA, Taller, textoCorreccion, type AbrirSesion, type Anoto, type MotorElegido, type OperacionesCopia, type SesionMotor, type Tarea } from './taller'
import { actaValida, leeActas, parDeFirma } from './acta'
import type { EventoMotor } from '../motores/sesion-acp'
import type { Cambios } from './copias'
import type { Lectura } from '../conexiones/ventanas'
import { cuentaComoFallo, noTermino } from './fallos'
import { CIERRE_APRENDIZAJE } from './aprendizaje'
import { CIERRE_COMPROBAR } from './escalera'
import { planDeVuelo } from './plan-vuelo'
import { abrirGenoma } from '../genoma/activo'
import { GENOMA_BASE } from '../genoma/genoma'
import type { Resultado } from './resultados'

const FALSO = fileURLToPath(new URL('../motores/fixtures/agente-falso.mjs', import.meta.url))
const motor: MotorElegido = { id: 'falso', nombre: 'Falso', comando: 'falso', args: ['acp'] }
const CAMBIOS: Cambios = { ficheros: 1, mas: 3, menos: 1, lista: [{ ruta: 'a.txt', mas: 3, menos: 1, binario: false }] }

let dir = ''
let emisiones: { canal: string; dato: any }[] = []
let t: Taller | null = null
let reloj = 1000

const copiasFalsas = () => {
  const quitar = vi.fn(async () => {})
  const ops: OperacionesCopia = {
    crear: vi.fn(async (o: { id: string; dirCopias: string; carpeta: string | null }) => ({ id: o.id, ruta: join(o.dirCopias, o.id), rama: o.carpeta === null ? null : `esme/${o.id}`, base: 'b', repo: o.carpeta === null ? null : '/r' })) as any,
    cambios: vi.fn(async () => CAMBIOS), diff: vi.fn(async () => ({ texto: 'diff', truncado: false })), quitar,
    parche: vi.fn(async () => 'PARCHE'), aplicar: vi.fn(async () => ({ ok: true as const })), commit: vi.fn(async () => 'abc1234'), exportar: vi.fn(async () => {}),
    puntos: vi.fn(async () => [{ sha: 'abc1234', mensaje: 'Esme: turno 1', turno: 1 }]), volver: vi.fn(async () => {}),
  }
  return { ops, quitar }
}
type Guion = (o: Parameters<AbrirSesion>[0], texto: string, n: number) => Promise<string>
const sesiones = (guion: Guion) => {
  const cancelar = vi.fn(async () => {})
  const cerrar = vi.fn()
  let n = 0
  const configurar = vi.fn(async (_id: string, _valor: string) => {})
  const abrir = vi.fn<AbrirSesion>(async (o) => ({ preguntar: (texto) => guion(o, texto, n++), cancelar, cerrar, configurar } satisfies SesionMotor))
  return { abrir, cancelar, cerrar, configurar }
}
const crear = (abrirSesion: AbrirSesion, ops = copiasFalsas().ops, extra: object = {}) => {
  // El entorno se fija: la jaula esconde las credenciales del proceso, y las de la máquina que corre las
  // pruebas (la CI, el portátil de cada uno) no pueden cambiar lo que dicen los errores.
  t = new Taller({ dir, emitir: (canal, dato) => { emisiones.push({ canal, dato }) }, abrirSesion, copias: ops, ahora: () => reloj,
    mcp: () => ({ nombre: 'esme', url: 'http://x/mcp', token: 'tok' }), entorno: () => ({ PATH: '/usr/bin', HOME: '/home/prueba' }), ...extra })
  return t
}
const estados = () => emisiones.filter((e) => e.canal === 'cambio').map((e) => (e.dato as Tarea).estado)
const esperar = (id: string, estado: string) => vi.waitFor(() => expect(t!.lista().find((x) => x.id === id)?.estado).toBe(estado), { timeout: 3000 })
const turnos = (id: string, n: number) => vi.waitFor(() => expect(t!.lista().find((x) => x.id === id)).toMatchObject({ turnos: n, estado: 'lista' }), { timeout: 3000 })

beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'esme-taller-')); emisiones = []; reloj = 1000 })
afterEach(async () => { t?.cerrarTodo(); t = null; await rm(dir, { recursive: true, force: true }) })

describe('Taller', () => {
  it('una tarea pasa de preparando a trabajando y a lista, con turnos, fin y cambios', async () => {
    const { ops } = copiasFalsas()
    const s = sesiones(async (o) => { o.alEvento({ tipo: 'texto', texto: 'hola' }); return 'end_turn' })
    const tarea = crear(s.abrir, ops).crear({ motor, carpeta: '/proyecto', texto: '  \nArregla el bug\nmás detalle' })
    expect(tarea.estado).toBe('preparando')
    expect(tarea.id).toMatch(/^[a-z0-9]{8}$/)
    expect(tarea.titulo).toBe('Arregla el bug')
    await esperar(tarea.id, 'lista')
    const f = t!.lista()[0]
    expect(f).toMatchObject({ turnos: 1, cambios: CAMBIOS, motor: 'falso', motorNombre: 'Falso' })
    expect(f.fin).toBeDefined()
    const seq = estados()
    expect(seq.indexOf('preparando')).toBeLessThan(seq.indexOf('trabajando'))
    expect(seq.indexOf('trabajando')).toBeLessThan(seq.indexOf('lista'))
    expect(ops.crear).toHaveBeenCalledWith(expect.objectContaining({ carpeta: '/proyecto', id: tarea.id, dirCopias: join(dir, 'copias') }))
    expect(s.abrir).toHaveBeenCalledWith(expect.objectContaining({ comando: 'falso', args: ['acp'], cwd: join(dir, 'copias', tarea.id), mcp: expect.objectContaining({ nombre: 'esme', url: 'http://x/mcp', token: 'tok' }) }))
    // y la mente sabe de qué tarea y de qué IA es lo que el motor guarde por su cuenta (V1: procedencia)
    expect(s.abrir).toHaveBeenCalledWith(expect.objectContaining({ mcp: expect.objectContaining({ cabeceras: { 'X-Esme-Tarea': tarea.id, 'X-Esme-Motor': 'falso' } }) }))
    const ev = await t!.eventos(tarea.id)
    expect(ev[0]).toMatchObject({ tipo: 'usuario', texto: '  \nArregla el bug\nmás detalle' })
    expect(ev[1]).toMatchObject({ tipo: 'texto', texto: 'hola' })
    expect(ev.at(-1)).toMatchObject({ tipo: 'fin', motivo: 'end_turn' })
    expect(emisiones.filter((e) => e.canal === 'evento').map((e) => e.dato.evento.tipo)).toEqual(['usuario', 'texto', 'fin'])
    expect(emisiones.filter((e) => e.canal === 'evento').map((e) => e.dato.n)).toEqual([0, 1, 2])
    expect(emisiones.filter((e) => e.canal === 'evento').every((e) => e.dato.id === tarea.id)).toBe(true)
  })

  it('guarda lo que el motor dijo al acabar (lo último, tras su última herramienta), sin pasar de 600 caracteres', async () => {
    const { ops } = copiasFalsas()
    let turno = 0
    const s = sesiones(async (o) => {
      turno++
      if (turno === 1) {
        o.alEvento({ tipo: 'texto', texto: 'Miro la carpeta…' })
        o.alEvento({ tipo: 'herramienta', id: 'h1', titulo: 'ls', estado: 'completed' } as never)
        o.alEvento({ tipo: 'texto', texto: '  Tu carpeta tiene ' }); o.alEvento({ tipo: 'texto', texto: 'tres planos.  ' })
      } else if (turno === 2) o.alEvento({ tipo: 'texto', texto: 'x'.repeat(900) })
      return 'end_turn'
    })
    const tarea = crear(s.abrir, ops).crear({ motor, carpeta: '/proyecto', texto: '¿Qué hay en mi carpeta?' })
    await esperar(tarea.id, 'lista')
    expect(t!.lista()[0].respuesta).toBe('Tu carpeta tiene tres planos.')
    await t!.seguir(tarea.id, 'más largo'); await turnos(tarea.id, 2)
    expect(t!.lista()[0].respuesta).toHaveLength(600)
    await t!.seguir(tarea.id, 'calla'); await turnos(tarea.id, 3)
    expect(t!.lista()[0].respuesta).toBeUndefined()   // el último turno no dijo nada: no se enseña lo de antes como si fuera nuevo
  })

  it('una negativa del motor no es un éxito: la tarea acaba en error, la lección queda y la sesión se cierra', async () => {
    const s = sesiones(async (o) => { o.alEvento({ tipo: 'texto', texto: 'prefiero no hacerlo' }); return 'refusal' })
    const tarea = crear(s.abrir).crear({ motor, carpeta: '/proyecto', texto: 'Algo que el motor no quiso hacer' })
    await esperar(tarea.id, 'error')
    const muerta = t!.lista()[0]
    expect(muerta.estado).toBe('error')
    expect(muerta.error).toBe('Falso se negó a hacer la tarea')
    expect(muerta.turnos).toBe(1)
    const ev = await t!.eventos(tarea.id)
    expect(ev).toContainEqual(expect.objectContaining({ tipo: 'fin', motivo: 'refusal' }))
    expect(ev).toContainEqual(expect.objectContaining({ tipo: 'fallo', mensaje: 'Falso se negó a hacer la tarea' }))
    expect(s.cerrar).toHaveBeenCalled()   // la sesión de un motor que se negó no queda abierta
  })

  it('una negativa por palabras (el motor lo dice y el turno acaba end_turn) tampoco es un éxito', async () => {
    const s = sesiones(async (o) => { o.alEvento({ tipo: 'texto', texto: 'No puedo hacer eso.' }); return 'end_turn' })
    const tarea = crear(s.abrir).crear({ motor, carpeta: '/proyecto', texto: 'La tarea que el motor desprecia' })
    await esperar(tarea.id, 'error')
    const muerta = t!.lista()[0]
    expect(muerta.estado).toBe('error')
    expect(muerta.error).toBe('Falso se negó a hacerlo')
    expect(s.cerrar).toHaveBeenCalled()
  })

  it('una pregunta de aclaración no es una negativa: la tarea queda esperando tu respuesta con su sesión viva (B-08)', async () => {
    const s = sesiones(async (o) => { o.alEvento({ tipo: 'texto', texto: 'No puedo hacerlo sin que me digas qué fichero quieres cambiar. ¿Cuál es?' }); return 'end_turn' })
    const tarea = crear(s.abrir).crear({ motor, carpeta: '/proyecto', texto: 'Cambia el fichero' })
    await esperar(tarea.id, 'lista')
    expect(t!.lista()[0].error).toBeUndefined()
    expect(s.cerrar).not.toHaveBeenCalled()   // el contexto sigue: tu respuesta llega a la misma sesión
  })

  describe('el relevo automático: si un motor se queda sin cuota o sin cuenta, sigue otro de los tuyos', () => {
    const oc: MotorElegido = { id: 'opencode', nombre: 'OpenCode', comando: 'oc', args: [] }
    const qw: MotorElegido = { id: 'qwen', nombre: 'Qwen Code', comando: 'qw', args: [] }
    const AGOTADO = 'Internal error: Free usage limit reached. Subscribe to OpenCode Go to keep going: https://opencode.ai/go'

    it('cuota agotada: la tarea pasa a otro motor con el trabajo real (el parche) y la evidencia', async () => {
      const s = sesiones(async (o) => { if (o.comando === 'oc') throw new Error(AGOTADO); o.alEvento({ tipo: 'texto', texto: 'seguí' }); return 'end_turn' })
      const pedidos: string[][] = []
      const { ops } = copiasFalsas()
      const taller = crear(s.abrir, ops, { siguienteMotor: async (excluir: string[]) => { pedidos.push(excluir); return qw } })
      const t = taller.crear({ motor: oc, carpeta: '/p', texto: 'Arregla el reloj' })
      await vi.waitFor(() => expect(taller.lista()).toHaveLength(2), { timeout: 3000 })
      const nueva = taller.lista().find((x) => x.id !== t.id)!
      await vi.waitFor(() => expect(taller.lista().find((x) => x.id === t.id)).toMatchObject({ estado: 'error', relevoA: nueva.id }), { timeout: 3000 })
      expect(nueva).toMatchObject({ motor: 'qwen', relevoDe: t.id, titulo: 'Arregla el reloj · sigue Qwen Code' })
      expect(nueva.texto).toContain('Sigue otra IA (cambio automático): OpenCode se quedó sin cuota')
      expect(nueva.texto).toContain('Tarea:\nArregla el reloj')
      expect(pedidos[0]).toContain('opencode')
      await vi.waitFor(() => expect(ops.aplicar).toHaveBeenCalledWith(expect.any(String), 'PARCHE'), { timeout: 3000 })
      expect(s.configurar).not.toHaveBeenCalled()   // otro modelo del mismo motor no sirve: se agotó la cuenta entera
    })

    it('cuenta agotada con otro proveedor dentro del mismo motor (tu OpenRouter): sigue ahí, sin saltar de motor', async () => {
      const opcion = { id: 'model', nombre: 'Modelo', actual: 'opencode/ling-free', valores: [{ id: 'opencode/ling-free', nombre: 'Ling' }, { id: 'openrouter/gemma:free', nombre: 'Gemma' }] }
      let primera = true
      const s = sesiones(async (o) => {
        o.alEvento({ tipo: 'opciones', opciones: [opcion] })
        if (primera) { primera = false; throw new Error(AGOTADO) }
        o.alEvento({ tipo: 'texto', texto: 'seguí con otra cuenta' }); return 'end_turn'
      })
      const siguiente = vi.fn(async () => qw)
      const taller = crear(s.abrir, copiasFalsas().ops, { siguienteMotor: siguiente })
      const t = taller.crear({ motor: oc, carpeta: '/p', texto: 'Arregla el reloj' })
      await esperar(t.id, 'lista')
      expect(s.configurar).toHaveBeenCalledWith('model', 'openrouter/gemma:free')
      expect(siguiente).not.toHaveBeenCalled()
      expect(taller.lista()).toHaveLength(1)
    })

    it('sin cuenta también salta, y como mucho tres relevos seguidos', async () => {
      const s = sesiones(async () => { throw new Error('Authentication required: provider authentication required') })
      const otros: MotorElegido[] = ['qw', 'cl', 'gm', 'cn', 'ot'].map((c) => ({ id: c, nombre: c.toUpperCase(), comando: c, args: [] }))
      const taller = crear(s.abrir, copiasFalsas().ops, { siguienteMotor: async (excluir: string[]) => otros.find((m) => !excluir.includes(m.id)) ?? null })
      taller.crear({ motor: oc, carpeta: '/p', texto: 'Arregla el reloj' })
      await vi.waitFor(() => expect(taller.lista().filter((x) => x.estado === 'error')).toHaveLength(4), { timeout: 4000 })
      await new Promise((ok) => setTimeout(ok, 200))
      expect(taller.lista()).toHaveLength(4)   // la de origen y tres relevos: ni uno más
    })

    it('si no queda otro motor, se queda en error y lo dice', async () => {
      const s = sesiones(async () => { throw new Error(AGOTADO) })
      const taller = crear(s.abrir, copiasFalsas().ops, { siguienteMotor: async () => null })
      const t = taller.crear({ motor: oc, carpeta: '/p', texto: 'x' })
      await esperar(t.id, 'error')
      await vi.waitFor(async () => expect((await taller.eventos(t.id)).some((e) => e.tipo === 'fallo' && /No queda otra IA/.test(String((e as { mensaje?: string }).mensaje)))).toBe(true), { timeout: 3000 })
      expect(taller.lista()).toHaveLength(1)
    })

    it('el límite dicho con palabras (end_turn) también es sin salida: error con su mensaje y relevo (B-13)', async () => {
      const LIMITE = "You've hit your limit · resets 5pm"
      const s = sesiones(async (o) => { if (o.comando === 'oc') { o.alEvento({ tipo: 'texto', texto: LIMITE }); return 'end_turn' } o.alEvento({ tipo: 'texto', texto: 'seguí' }); return 'end_turn' })
      const taller = crear(s.abrir, copiasFalsas().ops, { siguienteMotor: async () => qw })
      const t0 = taller.crear({ motor: oc, carpeta: '/p', texto: 'Arregla el reloj' })
      await vi.waitFor(() => expect(taller.lista()).toHaveLength(2), { timeout: 3000 })
      await vi.waitFor(() => expect(taller.lista().find((x) => x.id === t0.id)).toMatchObject({ estado: 'error', error: LIMITE }), { timeout: 3000 })
      expect(taller.lista().find((x) => x.id !== t0.id)).toMatchObject({ motor: 'qwen', relevoDe: t0.id })
    })

    it('la clave rechazada también salta a otro motor (B-62)', async () => {
      const s = sesiones(async (o) => { if (o.comando === 'oc') throw new Error('No auth credentials found'); return 'end_turn' })
      const siguiente = vi.fn(async () => qw)
      const taller = crear(s.abrir, copiasFalsas().ops, { siguienteMotor: siguiente })
      taller.crear({ motor: oc, carpeta: '/p', texto: 'x' })
      await vi.waitFor(() => expect(taller.lista()).toHaveLength(2), { timeout: 3000 })
      expect(siguiente).toHaveBeenCalled()
    })

    it('un error cualquiera no salta de motor (eso es la reencarnación, a mano)', async () => {
      const s = sesiones(async () => { throw new Error('se rompió el motor') })
      const siguiente = vi.fn(async () => qw)
      const taller = crear(s.abrir, copiasFalsas().ops, { siguienteMotor: siguiente })
      const t = taller.crear({ motor: oc, carpeta: '/p', texto: 'x' })
      await esperar(t.id, 'error')
      await new Promise((ok) => setTimeout(ok, 100))
      expect(siguiente).not.toHaveBeenCalled()
    })
  })

  describe('la traza: cada evento lleva su hora, cada turno sus tokens, y tu espera queda anotada', () => {
    it('los eventos llevan su hora; los trozos de texto, solo un latido por segundo (son decenas de miles)', async () => {
      const s = sesiones(async (o) => {
        reloj = 1200; o.alEvento({ tipo: 'texto', texto: 'a' })
        reloj = 2100; o.alEvento({ tipo: 'texto', texto: 'b' })
        reloj = 2200; o.alEvento({ tipo: 'pensamiento', texto: 'c' })
        reloj = 2300; o.alEvento({ tipo: 'herramienta', id: 'h1', titulo: 'Leer a.ts', estado: 'pending', clase: 'read' })
        return 'end_turn'
      })
      const tarea = crear(s.abrir).crear({ motor, carpeta: null, texto: 'x' })
      await esperar(tarea.id, 'lista')
      const ev = await t!.eventos(tarea.id)
      const de = (tipo: string, texto?: string) => ev.find((e) => e.tipo === tipo && (texto === undefined || (e as { texto?: string }).texto === texto))
      expect(de('usuario')?.ts).toBe(1000)
      expect(de('texto', 'a')?.ts).toBeUndefined()   // a 200 ms del anterior: sin latido
      expect(de('texto', 'b')?.ts).toBe(2100)        // ya pasó un segundo
      expect(de('pensamiento', 'c')?.ts).toBeUndefined()
      expect(de('herramienta')?.ts).toBe(2300)       // lo que no es un trozo, siempre
      expect(de('fin')).toMatchObject({ ts: 2300, ms: 1300 })
    })

    it('cada turno cierra con sus tokens: los mismos que anota la app, aunque el motor los mande acumulados', async () => {
      const s = sesiones(async (o, _texto, n) => { o.alEvento({ tipo: 'uso', entrada: n === 0 ? 1000 : 1500, salida: n === 0 ? 100 : 160 }); return 'end_turn' })
      const tarea = crear(s.abrir).crear({ motor, carpeta: null, texto: 'x' })
      await esperar(tarea.id, 'lista')
      await t!.seguir(tarea.id, 'otra cosa')
      await vi.waitFor(() => expect(t!.lista()[0].turnos).toBe(2), { timeout: 3000 })
      const fines = (await t!.eventos(tarea.id)).filter((e) => e.tipo === 'fin')
      expect(fines.map((f) => (f as { tokens?: unknown }).tokens)).toEqual([{ entrada: 1000, salida: 100, pensamiento: 0 }, { entrada: 500, salida: 60, pensamiento: 0 }])
      expect(t!.lista()[0].uso).toMatchObject({ entrada: 1500, salida: 160 })
    })

    it('tu espera al dar (o negar) un permiso queda anotada, con su clase', async () => {
      const op = [{ id: 'si', nombre: 'Sí', tipo: 'allow_once' }, { id: 'no', nombre: 'No', tipo: 'reject_once' }]
      const s = sesiones(async (o) => {
        await o.alPedirPermiso({ titulo: 'npm test', clase: 'execute', opciones: op })
        await o.alPedirPermiso({ titulo: 'rm -rf build', clase: 'execute', opciones: op })
        return 'end_turn'
      })
      const tarea = crear(s.abrir).crear({ motor, carpeta: null, texto: 'x' })
      await esperar(tarea.id, 'esperando')
      reloj += 120_000; t!.responder(tarea.id, 'si')
      await vi.waitFor(() => expect(t!.lista()[0].permiso?.titulo).toBe('rm -rf build'), { timeout: 3000 })
      reloj += 5_000; t!.responder(tarea.id, 'no')
      await esperar(tarea.id, 'error')   // le dijiste que no a algo: no terminó (lo vigila la prueba de abajo)
      expect((await t!.eventos(tarea.id)).filter((e) => e.tipo === 'permiso')).toEqual([
        expect.objectContaining({ titulo: 'npm test', clase: 'execute', concedido: true, ms: 120_000 }),
        expect.objectContaining({ titulo: 'rm -rf build', clase: 'execute', concedido: false, ms: 5_000 }),
      ])
    })

    // 8-nov: con Claude Code, las ediciones y órdenes se denegaban y la tarea salía «lista» sin haber hecho nada.
    it('si le dices que no a un permiso y el motor acaba el turno, la tarea no sale «lista»: no terminó, y puedes contestarle', async () => {
      const op = [{ id: 'si', nombre: 'Sí', tipo: 'allow_once' }, { id: 'no', nombre: 'No', tipo: 'reject_once' }]
      let turno = 0
      const s = sesiones(async (o) => {
        turno++
        if (turno === 1) await o.alPedirPermiso({ titulo: 'Bash: python3 test_suma.py', clase: 'execute', opciones: op })
        return 'end_turn'
      })
      const tarea = crear(s.abrir).crear({ motor, carpeta: null, texto: 'Arregla el test' })
      await esperar(tarea.id, 'esperando')
      t!.responder(tarea.id, 'no')
      await esperar(tarea.id, 'error')
      const tt = t!.lista()[0]
      expect(tt.error).toBe(noTermino(['Bash: python3 test_suma.py']))
      expect(cuentaComoFallo(tt.error!)).toBe(false)
      // la conversación sigue viva: contestarle continúa en la misma sesión y, sin negativas, acaba «lista»
      await t!.seguir(tarea.id, 'vale, hazlo')
      await esperar(tarea.id, 'lista')
      expect(s.abrir).toHaveBeenCalledTimes(1)
      expect(s.cerrar).not.toHaveBeenCalled()
    })

    it('la traza de la tarea sale del Taller ya resumida: tus esperas, sus herramientas y lo que gastó', async () => {
      const op = [{ id: 'si', nombre: 'Sí', tipo: 'allow_once' }]
      const s = sesiones(async (o) => {
        o.alEvento({ tipo: 'herramienta', id: 'h1', titulo: 'npm test', estado: 'pending', clase: 'execute' })
        await o.alPedirPermiso({ titulo: 'npm test', clase: 'execute', opciones: op })
        reloj += 4000; o.alEvento({ tipo: 'herramienta', id: 'h1', estado: 'completed' })
        o.alEvento({ tipo: 'uso', entrada: 900, salida: 90 })
        return 'end_turn'
      })
      const tarea = crear(s.abrir).crear({ motor, carpeta: null, texto: 'Pasa los tests' })
      await esperar(tarea.id, 'esperando')
      reloj += 30_000; t!.responder(tarea.id, 'si')
      await esperar(tarea.id, 'lista')
      const traza = await t!.traza(tarea.id)
      expect(traza.turnos).toEqual([expect.objectContaining({ n: 1, pedido: 'Pasa los tests', herramientas: 1, tokens: { entrada: 900, salida: 90, pensamiento: 0 } })])
      expect(traza.turnos[0].tiempo).toMatchObject({ espera: 30_000, herramientas: 4000 })
      expect(traza.lentas).toEqual([{ titulo: 'npm test', clase: 'execute', ms: 4000 }])
    })

    it('lo que no contestaste tú (parar con un permiso pendiente) no se anota como tu respuesta', async () => {
      const op = [{ id: 'si', nombre: 'Sí', tipo: 'allow_once' }]
      const s = sesiones(async (o) => ((await o.alPedirPermiso({ titulo: 'npm test', clase: 'execute', opciones: op })) === 'cancelar' ? 'cancelled' : 'end_turn'))
      const tarea = crear(s.abrir).crear({ motor, carpeta: null, texto: 'x' })
      await esperar(tarea.id, 'esperando')
      await t!.parar(tarea.id)
      await esperar(tarea.id, 'parada')
      expect((await t!.eventos(tarea.id)).some((e) => e.tipo === 'permiso')).toBe(false)
    })
  })

  describe('el relevo a mano: si el automático no pudo seguir, eliges tú a quién pasarle el testigo', () => {
    const oc: MotorElegido = { id: 'opencode', nombre: 'OpenCode', comando: 'oc', args: [] }
    const qw: MotorElegido = { id: 'qwen', nombre: 'Qwen Code', comando: 'qw', args: [] }
    const gm: MotorElegido = { id: 'gemini', nombre: 'Gemini CLI', comando: 'gm', args: [] }
    const AGOTADO = 'Internal error: Free usage limit reached. Subscribe to OpenCode Go to keep going: https://opencode.ai/go'
    const agotaOpenCode = () => sesiones(async (o) => { if (o.comando === 'oc') throw new Error(AGOTADO); o.alEvento({ tipo: 'texto', texto: 'seguí' }); return 'end_turn' })

    it('pasa el testigo al motor que eliges, con el parche real y su modelo: no empieza de cero', async () => {
      const s = agotaOpenCode()
      const { ops } = copiasFalsas()
      const taller = crear(s.abrir, ops, { siguienteMotor: async () => null })   // el automático no encontró a nadie
      const t = taller.crear({ motor: oc, carpeta: '/p', texto: 'Arregla el reloj' })
      await esperar(t.id, 'error')
      const nueva = await taller.relevarA(t.id, qw, { model: 'qwen3-coder' })
      expect(nueva).toMatchObject({ motor: 'qwen', relevoDe: t.id, titulo: 'Arregla el reloj · sigue Qwen Code' })
      expect(nueva.texto).toContain('OpenCode se quedó sin cuota')
      expect(nueva.texto).toContain('Sigue el trabajo donde lo dejó: no empieces de cero.')
      expect(nueva.texto).toContain('Tarea:\nArregla el reloj')
      expect(taller.lista().find((x) => x.id === t.id)).toMatchObject({ estado: 'error', relevoA: nueva.id })
      await vi.waitFor(() => expect(ops.aplicar).toHaveBeenCalledWith(expect.any(String), 'PARCHE'), { timeout: 3000 })
      // el modelo que elegiste viaja al abrir la sesión de la tarea nueva
      await vi.waitFor(() => expect(s.abrir).toHaveBeenCalledWith(expect.objectContaining({ comando: 'qw', config: expect.objectContaining({ model: 'qwen3-coder' }) })), { timeout: 3000 })
    })

    it('una tarea se releva una vez: ni dos clics seguidos ni uno de más duplican el trabajo', async () => {
      const taller = crear(agotaOpenCode().abrir, copiasFalsas().ops, { siguienteMotor: async () => null })
      const t = taller.crear({ motor: oc, carpeta: '/p', texto: 'Arregla el reloj' })
      await esperar(t.id, 'error')
      const dos = await Promise.allSettled([taller.relevarA(t.id, qw), taller.relevarA(t.id, gm)])
      expect(dos.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected'])
      await expect(taller.relevarA(t.id, gm)).rejects.toThrow(/ya siguió/)
      expect(taller.lista()).toHaveLength(2)
    })

    it('mientras el relevo automático pasa el testigo, el tuyo no crea otro', async () => {
      const lento = () => new Promise<MotorElegido>((ok) => setTimeout(() => ok(qw), 300))
      const taller = crear(agotaOpenCode().abrir, copiasFalsas().ops, { siguienteMotor: lento })
      const t = taller.crear({ motor: oc, carpeta: '/p', texto: 'Arregla el reloj' })
      await esperar(t.id, 'error')
      await expect(taller.relevarA(t.id, gm)).rejects.toThrow(/pasando el trabajo a otra IA/)
      await vi.waitFor(() => expect(taller.lista()).toHaveLength(2), { timeout: 3000 })
      await new Promise((ok) => setTimeout(ok, 100))
      expect(taller.lista()).toHaveLength(2)
    })

    it('lo que falló por otra cosa también se pasa, con su motivo como evidencia; nunca al mismo motor', async () => {
      const s = sesiones(async (_o, texto) => { throw new Error(texto.includes('reloj') ? AGOTADO : 'se rompió el motor') })
      const taller = crear(s.abrir, copiasFalsas().ops, { siguienteMotor: async () => null })
      const rota = taller.crear({ motor: oc, carpeta: '/p', texto: 'Arregla la puerta' })
      const agotada = taller.crear({ motor: oc, carpeta: '/p', texto: 'Arregla el reloj' })
      await esperar(rota.id, 'error'); await esperar(agotada.id, 'error')
      await expect(taller.relevarA(agotada.id, oc)).rejects.toThrow(/misma IA/)
      const nueva = await taller.relevarA(rota.id, qw)
      expect(nueva.texto).toContain('el creador te pasa el trabajo de OpenCode para que lo sigas tú')
      expect(nueva.texto).toContain('se rompió el motor')
      expect(nueva.texto).not.toContain('sin cuota')
      expect(taller.lista()).toHaveLength(3)
    })

    it('el paso entre IAs cuando quieres: lo terminado sigue en otra con su parche; lo que trabaja, no', async () => {
      const s = sesiones(async (o) => { o.alEvento({ tipo: 'texto', texto: 'hecho' }); return 'end_turn' })
      const { ops } = copiasFalsas()
      const taller = crear(s.abrir, ops, { siguienteMotor: async () => null })
      const t = taller.crear({ motor: oc, carpeta: '/p', texto: 'Arregla el reloj' })
      await expect(taller.relevarA(t.id, qw)).rejects.toThrow(/Espera a que termine/)
      await esperar(t.id, 'lista')
      const nueva = await taller.relevarA(t.id, gm)
      expect(nueva).toMatchObject({ motor: 'gemini', relevoDe: t.id, titulo: 'Arregla el reloj · sigue Gemini CLI' })
      expect(nueva.texto).toContain('el creador te pasa el trabajo de OpenCode para que lo sigas tú')
      expect(taller.lista().find((x) => x.id === t.id)).toMatchObject({ estado: 'lista', relevoA: nueva.id })
      await vi.waitFor(() => expect(ops.aplicar).toHaveBeenCalledWith(expect.any(String), 'PARCHE'), { timeout: 3000 })
    })
  })

  describe('el parlamento — los relevos encadenados', () => {
    const rr = [{ rol: 'constructor', motor: 'falso-a' }, { rol: 'revisor', motor: 'falso-b' }, { rol: 'probador', motor: 'falso-c' }]
    const mm = (id: string, nombre: string): MotorElegido => ({ id, nombre, comando: 'x', args: [] })
    const resolverBien = async (id: string) => (id === 'falso-a' ? mm('falso-a', 'Falso A') : id === 'falso-b' ? mm('falso-b', 'Falso B') : mm('falso-c', 'Falso C'))

    it('tres relevos: tres tareas reales, la segunda hereda la evidencia de la primera y el veredicto lo firma la última', async () => {
      const s = sesiones(async (o, _texto, n) => {
        // sin consola no hay promesa que valga: el probador corrió de verdad (así se lo sella)
        if (n === 2) o.alEvento({ tipo: 'herramienta', id: 'p1', clase: 'execute', detalle: 'npm test', estado: 'completed' })
        o.alEvento({ tipo: 'texto', texto: ['Cambié el reloj del taller.', 'Vi que el orden está bien.', 'Las 3 pruebas pasan.'][n] ?? '' })
        return 'end_turn'
      })
      const taller = crear(s.abrir, copiasFalsas().ops, { resolverMotor: resolverBien })
      const fin = await taller.parlamentar({ texto: 'Arregla el reloj', carpeta: '/proyecto', relevos: rr })
      expect(fin.ids.length).toBe(3)
      expect(fin.estado).toBe('probado')
      expect(fin.frase).toContain('Las 3 pruebas pasan.')
      // la segunda tarea empieza con el oficio del revisor y trae la evidencia del constructor
      const segundo = taller.lista().find((x) => x.id === fin.ids[1])
      expect(segundo?.texto).toContain('quien revisa')
      expect(segundo?.texto).toContain('Evidencia del paso anterior')
      expect(segundo?.texto).toContain('Cambié el reloj del taller.')
      expect(segundo?.texto).toContain('a.txt (+3/−1)')
      expect(segundo?.arena).toBe('parlamento')
    })

    it('un flujo: cada relevo recibe SU etapa, la evidencia sigue cosida y el juez firma igual', async () => {
      const s = sesiones(async (o, _texto, n) => {
        if (n === 2) o.alEvento({ tipo: 'herramienta', id: 'p1', clase: 'execute', detalle: 'npm test', estado: 'completed' })
        o.alEvento({ tipo: 'texto', texto: ['Encaja en reloj.ts.', 'Lo implementé.', 'Las pruebas pasan.'][n] ?? '' })
        return 'end_turn'
      })
      const taller = crear(s.abrir, copiasFalsas().ops, { resolverMotor: resolverBien })
      const etapas = ['Explorar: dónde encaja', 'Construir: implementarlo', 'Probar: correr los tests']
      const fin = await taller.parlamentar({ texto: 'Arregla el reloj', carpeta: '/proyecto', relevos: rr.map((r, i) => ({ ...r, etapa: etapas[i] })) })
      expect(fin.estado).toBe('probado')
      const textos = fin.ids.map((id) => taller.lista().find((x) => x.id === id)?.texto ?? '')
      expect(textos[0]).toContain('Tu etapa en este flujo (1 de 3): Explorar: dónde encaja')
      expect(textos[1]).toContain('Tu etapa en este flujo (2 de 3): Construir: implementarlo')
      expect(textos[1]).toContain('Encaja en reloj.ts.')
      expect(textos[2]).toContain('Es la última etapa')
    })

    it('cada relevo abre su sesión con el modelo que se eligió (y sin config, como siempre)', async () => {
      const s = sesiones(async (o) => { o.alEvento({ tipo: 'texto', texto: 'hecho' }); return 'end_turn' })
      const taller = crear(s.abrir, copiasFalsas().ops, { resolverMotor: resolverBien })
      const conModelo = rr.slice(0, 2).map((r) => ({ ...r, config: { model: 'casa/fuerte' } }))
      await taller.parlamentar({ texto: 'Arregla el reloj', carpeta: '/proyecto', relevos: [...conModelo, rr[2]] })
      expect(s.abrir.mock.calls.map((c) => c[0].config)).toEqual([{ model: 'casa/fuerte' }, { model: 'casa/fuerte' }, {}])
    })

    it('un relevo que se niega tumba el parlamento y el comité no rellena el hueco', async () => {
      let llamada = 0
      const s = sesiones(async (o) => { if (++llamada === 2) o.alEvento({ tipo: 'texto', texto: 'No puedo hacer eso.' }); return 'end_turn' })
      const taller = crear(s.abrir, copiasFalsas().ops, { resolverMotor: async () => mm('falso', 'Falso') })
      const fin = await taller.parlamentar({ texto: 'Arregla el reloj', carpeta: '/proyecto', relevos: rr })
      expect(fin.ids).toHaveLength(2)   // el tercer relevo jamás se creó
      expect(fin.estado).toBe('tumbado')
      expect(fin.frase).toContain('paso 2 de 3')
      expect(fin.frase).toContain('se negó')
    })

    it('un motor que no está tumba el parlamento ANTES de crear tarea de ese relevo', async () => {
      const s = sesiones(async () => 'end_turn')
      const taller = crear(s.abrir, copiasFalsas().ops, { resolverMotor: async (id: string) => (id === 'falso-a' ? mm('falso-a', 'Falso A') : null) })
      const fin = await taller.parlamentar({ texto: 'Arregla el reloj', carpeta: '/proyecto', relevos: rr })
      expect(fin.estado).toBe('tumbado')
      expect(fin.frase).toContain('falta la IA del paso 2')
      expect(fin.ids).toHaveLength(1)
    })

    it('el veredicto queda en el acta firmada del taller, verificable línea a línea', async () => {
      const s = sesiones(async (o, _texto, n) => {
        // el probador (tercer relevo) no vale con la frase: tiene que haber corrido de verdad
        if (n === 2) o.alEvento({ tipo: 'herramienta', id: 'p1', clase: 'execute', detalle: 'npm test', estado: 'completed' })
        o.alEvento({ tipo: 'texto', texto: ['Cambié el reloj del taller.', 'Vi que el orden está bien.', 'Las 3 pruebas pasan.'][n] ?? '' })
        return 'end_turn'
      })
      const taller = crear(s.abrir, copiasFalsas().ops, { resolverMotor: resolverBien })
      const fin = await taller.parlamentar({ texto: 'Arregla el reloj', carpeta: '/proyecto', relevos: rr })
      expect(fin.acta).toBe(true)
      expect(fin.actaFirmada?.valida).toBe(true)
      expect(fin.actaFirmada?.estado).toBe('probado')
      const { publica } = parDeFirma(dir)
      const diario = leeActas(dir)
      expect(diario).toHaveLength(1)
      expect(actaValida(diario[0], publica)).toBe(true)
      expect(diario[0].estado).toBe('probado')
      expect(diario[0].firma.signed_by).toBe('taller')
      expect(diario[0].relevos.map((r) => r.estado)).toEqual(['lista', 'lista', 'lista'])
    })

    it('un probador que jura que pasan pero NO corrió nada: el juez le niega el probado (dudoso, firmado igual)', async () => {
      const s = sesiones(async (o) => { o.alEvento({ tipo: 'texto', texto: 'Las 3 pruebas pasan, todo verificado.' }); return 'end_turn' })
      const taller = crear(s.abrir, copiasFalsas().ops, { resolverMotor: resolverBien })
      const fin = await taller.parlamentar({ texto: 'Arregla el reloj', carpeta: '/proyecto', relevos: rr })
      expect(fin.estado).toBe('dudoso')
      expect(fin.frase).toContain('sin haber corrido nada')
      // el acta sale igual: el dudoso es un veredicto legítimo, lo que no cabe es el probado regalado
      expect(fin.actaFirmada?.estado).toBe('dudoso')
      expect(fin.actaFirmada?.frase).toContain('sin haber corrido nada')
    })

    it('un probador que jura que pasan pero su consola acabó en fallo: el juez lo tumba', async () => {
      const s = sesiones(async (o, _texto, n) => {
        if (n === 2) o.alEvento({ tipo: 'herramienta', id: 'p1', clase: 'execute', detalle: 'npm test', estado: 'failed' })
        o.alEvento({ tipo: 'texto', texto: ['Cambié el reloj del taller.', 'Vi que el orden está bien.', 'Las 3 pruebas pasan, todo correcto.'][n] ?? '' })
        return 'end_turn'
      })
      const taller = crear(s.abrir, copiasFalsas().ops, { resolverMotor: resolverBien })
      const fin = await taller.parlamentar({ texto: 'Arregla el reloj', carpeta: '/proyecto', relevos: rr })
      expect(fin.estado).toBe('tumbado')
      expect(fin.frase).toContain('su última prueba acabó en fallo')
      expect(fin.frase).toContain('npm test')
      // el acta lo firmó también: la prueba muerta queda en el diario donde cualquiera lo compra
      expect(fin.actaFirmada?.estado).toBe('tumbado')
      const { publica } = parDeFirma(dir)
      const diario = leeActas(dir)
      expect(actaValida(diario[0], publica)).toBe(true)
    })

    it('el testigo de verdad: el relevo 2 recibe EL PARCHE del relevo 1 en su copia antes de encender al motor', async () => {
      const s = sesiones(async (o) => { o.alEvento({ tipo: 'texto', texto: 'ECHO' }); return 'end_turn' })
      const { ops } = copiasFalsas()
      const taller = crear(s.abrir, ops, { resolverMotor: resolverBien })
      const fin = await taller.parlamentar({ texto: 'Arregla el reloj', carpeta: '/proyecto', relevos: rr })
      // el parche se sacó de la copia del relevo 1 (cuando ya acabó)
      expect(ops.parche).toHaveBeenCalledWith(expect.objectContaining({ id: fin.ids[0] }))
      // y se aplicó en la copia del relevo 2 antes de que su motor trabajara
      expect(ops.aplicar).toHaveBeenCalledWith(join(dir, 'copias', fin.ids[1]), 'PARCHE')
      expect(ops.aplicar).toHaveBeenCalledWith(join(dir, 'copias', fin.ids[2]), 'PARCHE')
    })

    it('un testigo que no cabe se dice no escondido: el relevo muere antes de trabajar y el comité queda tumbado', async () => {
      const s = sesiones(async (o) => { o.alEvento({ tipo: 'texto', texto: 'no llegué a hacer nada' }); return 'end_turn' })
      const { ops } = copiasFalsas()
      ;(ops.aplicar as any).mockResolvedValueOnce({ ok: false, ficheros: 2, mensaje: 'los cambios chocan' })
      const taller = crear(s.abrir, ops, { resolverMotor: resolverBien })
      const fin = await taller.parlamentar({ texto: 'Arregla el reloj', carpeta: '/proyecto', relevos: rr })
      expect(fin.estado).toBe('tumbado')
      expect(fin.frase).toContain('El trabajo anterior no llegó a este paso')
      expect(fin.frase).toContain('los cambios chocan')
      // el acta lo cuenta: la caída del testigo es un relevo error, no una promesa
      const diario = leeActas(dir)
      expect(diario[0].relevos.map((r) => r.estado)).toEqual(['lista', 'error'])
    })

    it('un relevo que no tocó nada no lleva testigo muerto: el siguiente parte de la base limpia', async () => {
      const s = sesiones(async (o) => { o.alEvento({ tipo: 'texto', texto: 'hola' }); return 'end_turn' })
      const { ops } = copiasFalsas()
      ;(ops.parche as any).mockResolvedValue('')   // el relevo no cambió nada
      const taller = crear(s.abrir, ops, { resolverMotor: resolverBien })
      await taller.parlamentar({ texto: 'Arregla el reloj', carpeta: '/proyecto', relevos: rr })
      expect(ops.aplicar).not.toHaveBeenCalled()
    })

    it('un parlamento tumbado también firma su acta, hasta donde llegó', async () => {
      let llamada = 0
      const s = sesiones(async (o) => { if (++llamada === 2) o.alEvento({ tipo: 'texto', texto: 'No puedo hacer eso.' }); return 'end_turn' })
      const taller = crear(s.abrir, copiasFalsas().ops, { resolverMotor: async () => mm('falso', 'Falso') })
      const fin = await taller.parlamentar({ texto: 'Arregla el reloj', carpeta: '/proyecto', relevos: rr })
      expect(fin.acta).toBe(true)
      const { publica } = parDeFirma(dir)
      const diario = leeActas(dir)
      expect(actaValida(diario[0], publica)).toBe(true)
      expect(diario[0].estado).toBe('tumbado')
      expect(diario[0].relevos).toEqual([
        { orden: 1, rol: 'constructor', motor: 'falso-a', estado: 'lista' },
        { orden: 2, rol: 'revisor', motor: 'falso-b', estado: 'error' },
      ])
    })
  })

  it('dos tareas trabajan a la vez: cada una con su copia, su motor y sus eventos', async () => {
    // La promesa del contrato: dos tareas pueden estar «trabajando» al mismo tiempo. Aquí se
    // comprueba que de verdad conviven (ninguna espera a la otra) y que no se pisan: cada una
    // con su copia, su sesión y sus eventos.
    const dentro: string[] = []
    let soltar!: () => void
    const puerta = new Promise<void>((r) => { soltar = r })
    const cwds: string[] = []
    const s = sesiones(async (o, texto) => {
      cwds.push(o.cwd)
      dentro.push(texto)
      if (dentro.length >= 2) soltar()
      await puerta          // ninguna termina hasta que las dos están dentro del motor
      return 'end_turn'
    })
    const { ops } = copiasFalsas()
    const taller = crear(s.abrir, ops)
    const a = taller.crear({ motor, carpeta: '/proyecto', texto: 'Arregla el examen' })
    const b = taller.crear({ motor, carpeta: '/proyecto', texto: 'Revisa la Tienda' })
    await vi.waitFor(() => expect(dentro.length).toBe(2), { timeout: 3000 })
    await esperar(a.id, 'lista')
    await esperar(b.id, 'lista')
    // cada tarea con su copia y su motor
    expect(new Set(cwds).size).toBe(2)
    expect(cwds).toContain(join(dir, 'copias', a.id))
    expect(cwds).toContain(join(dir, 'copias', b.id))
    // y los eventos no se mezclan: cada uno lleva su id
    const eventos = emisiones.filter((e) => e.canal === 'evento')
    expect(eventos.every((e) => [a.id, b.id].includes(e.dato.id))).toBe(true)
    expect(eventos.filter((e) => e.dato.id === a.id).length).toBeGreaterThan(0)
    expect(eventos.filter((e) => e.dato.id === b.id).length).toBeGreaterThan(0)
    const evA = await taller.eventos(a.id)
    const evB = await taller.eventos(b.id)
    expect(evA.map((e) => (e as any).texto).filter(Boolean)).toContain('Arregla el examen')
    expect(evB.map((e) => (e as any).texto).filter(Boolean)).toContain('Revisa la Tienda')
    expect(evA.map((e) => (e as any).texto).filter(Boolean)).not.toContain('Revisa la Tienda')
  })

  it('el primer turno hereda lo que la mente sabe del encargo; los siguientes ya lo tienen', async () => {
    const vistos: string[] = []
    const s = sesiones(async (_o, texto) => { vistos.push(texto); return 'end_turn' })
    // la mente: lo que sabe del encargo y, por su id, el recuerdo más cercano (para «Me acuerdo: …»)
    const f = vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () => (String(url).endsWith('/recall')
      ? { context: 'el proyecto usa vitest', tokens: 812, ids: ['a', 'b'] }
      : { id: 'a', text: 'El proyecto usa vitest, no jest.', source: 'mcp', ts: '2026-11-03T10:00:00' }) }) as Response)
    vi.stubGlobal('fetch', f)
    try {
      const tarea = crear(s.abrir, copiasFalsas().ops, { mente: () => ({ url: 'http://mente', token: 'tok' }) })
        .crear({ motor, carpeta: '/proyecto', texto: 'Arregla el examen' })
      await esperar(tarea.id, 'lista')
      expect(vistos[0]).toContain('el proyecto usa vitest')
      expect(vistos[0]).toContain('Arregla el examen')
      const ev = await t!.eventos(tarea.id)
      expect(ev.find((e) => e.tipo === 'herencia')).toMatchObject({ tipo: 'herencia', tokens: 812, recuerdos: 2,
        primero: { texto: 'El proyecto usa vitest, no jest.', cuando: '2026-11-03T10:00:00', fuente: 'mcp' } })
      await t!.seguir(tarea.id, 'otra cosa')
      await esperar(tarea.id, 'lista')
      expect(vistos[1]).toBe('otra cosa')   // el segundo turno no repite la herencia
    } finally { vi.unstubAllGlobals() }
  })

  it('la memoria que entra depende del nivel de esfuerzo: más en Máximo, la de siempre en Normal y ninguna con 0', async () => {
    const s = sesiones(async () => 'end_turn')
    const pedidos: { budget?: number; query?: string }[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).endsWith('/recall')) pedidos.push(JSON.parse(String(init?.body ?? '{}')))
      return { ok: true, status: 200, json: async () => ({ context: 'algo', tokens: 10, ids: [] }) } as Response
    }))
    try {
      const tt = crear(s.abrir, copiasFalsas().ops, { mente: () => ({ url: 'http://mente', token: 'tok' }) })
      for (const config of [{ esfuerzo: 'maximo' }, { esfuerzo: 'normal' }, { esfuerzo: 'a-fondo', memoria: '0' }, {}] as Record<string, string>[]) {
        const tarea = tt.crear({ motor, carpeta: '/proyecto', texto: 'Arregla el examen', config })
        await esperar(tarea.id, 'lista')
      }
      // lo que se pide sobre el encargo; lo que se pregunta del equipo no cambia con el nivel
      expect(pedidos.filter((p) => p.query === 'Arregla el examen').map((p) => p.budget)).toEqual([PERFILES.maximo.memoria * FICHAS_POR_PUNTO, 0, 0])
    } finally { vi.unstubAllGlobals() }
  })

  // La memoria atada a resultados: lo que decides y corriges, la mente se lo cuenta a la siguiente tarea parecida.
  describe('cómo acabó cada tarea (episodios)', () => {
    const menteFalsa = (recordar: object = { context: '', tokens: 0, ids: [] }) => {
      const pedidos: { ruta: string; cuerpo: any }[] = []
      vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
        const ruta = new URL(url).pathname
        pedidos.push({ ruta, cuerpo: init?.body ? JSON.parse(String(init.body)) : null })
        return { ok: true, status: 200, json: async () => (ruta === '/recall' ? recordar : ruta === '/episodios' ? { estado: 'nuevo', id: 'e1' } : {}) } as Response
      }))
      return pedidos
    }
    const MENTE = { mente: () => ({ url: 'http://mente', token: 'tok' }) }
    const fichas = (pedidos: { ruta: string; cuerpo: any }[]) => pedidos.filter((p) => p.ruta === '/episodios').map((p) => p.cuerpo)
    afterEach(() => { vi.unstubAllGlobals() })

    it('corregir, aplicar y deshacer llegan a la mente en su orden, con tus palabras y sin secretos', async () => {
      const pedidos = menteFalsa()
      const s = sesiones(async () => 'end_turn')
      const tarea = crear(s.abrir, copiasFalsas().ops, MENTE).crear({ motor, carpeta: '/proyecto', texto: 'Arregla el examen' })
      await esperar(tarea.id, 'lista')
      expect(fichas(pedidos)).toEqual([])                       // aún no has dicho nada: no hay nada que recordar
      await t!.seguir(tarea.id, 'no toques los tests; la clave es sk-ant-api03-' + 'a1B2'.repeat(10))
      await esperar(tarea.id, 'lista')
      expect(await t!.aplicar(tarea.id)).toEqual({ ok: true, ficheros: 1 })
      expect(await t!.deshacer(tarea.id)).toEqual({ ok: true })
      await vi.waitFor(() => expect(fichas(pedidos)).toHaveLength(3))
      const [corregida, aplicada, deshecha] = fichas(pedidos)
      expect(corregida).toMatchObject({ tarea: tarea.id, titulo: 'Arregla el examen', carpeta: '/proyecto', motor: 'falso', veredicto: null })
      expect(corregida.correcciones).toHaveLength(1)
      expect(corregida.correcciones[0]).toMatch(/^no toques los tests/)
      expect(JSON.stringify(fichas(pedidos))).not.toContain('a1B2a1B2')
      expect(aplicada).toMatchObject({ veredicto: 'te-lo-quedaste', correcciones: corregida.correcciones })
      expect(deshecha).toMatchObject({ veredicto: 'retirado' })
    })

    it('descartar es un no, y se cuenta antes de que la tarea desaparezca; sin culpa y sin correcciones, no se cuenta', async () => {
      const pedidos = menteFalsa()
      const s = sesiones(async () => 'end_turn')
      const taller = crear(s.abrir, copiasFalsas().ops, MENTE)
      const a = taller.crear({ motor, carpeta: '/proyecto', texto: 'Arregla el examen' })
      const b = taller.crear({ motor, carpeta: '/proyecto', texto: 'Escribe la guía' })
      await esperar(a.id, 'lista'); await esperar(b.id, 'lista')
      await taller.descartar(a.id)
      await taller.descartar(b.id, { sinCulpa: true })
      await vi.waitFor(() => expect(fichas(pedidos)).toHaveLength(1))
      expect(fichas(pedidos)[0]).toMatchObject({ tarea: a.id, veredicto: 'descartada', turnos: 1 })
    })

    it('la tarea nueva recibe las parecidas delante del contexto, dice quién pregunta y la hoja las guarda', async () => {
      const parecidas = { texto: '[tareas parecidas] Cómo acabaron antes.\n- 10-nov · Qwen Code · la descartaste: «Arregla el examen de mates». Le dijiste: «no toques los tests».',
        ids: ['e9'], tokens: 40, tareas: [{ tarea: 'zzzz9999', id: 'e9', ambito: 'proyecto:/otro', donde: 'otro', titulo: 'Arregla el examen de mates', motor: 'qwen',
          motor_nombre: 'Qwen Code', modelo: null, veredicto: 'descartada', recibo: 'falla', prueba: null, correcciones: ['no toques los tests'], ficheros: 1, turnos: 2,
          fin: null, apuntado: '2026-11-10T10:00:00+00:00', desenlace: 'la descartaste', enseña: true, parecido: 0.83, aqui: false }] }
      const pedidos = menteFalsa({ context: 'el proyecto usa vitest', tokens: 100, ids: ['a'], parecidas })
      const vistos: string[] = []
      const s = sesiones(async (_o, texto) => { vistos.push(texto); return 'end_turn' })
      const tarea = crear(s.abrir, copiasFalsas().ops, MENTE).crear({ motor, carpeta: '/proyecto', texto: 'Arregla el examen' })
      await esperar(tarea.id, 'lista')
      expect(vistos[0]).toContain('[tareas parecidas]')
      // (lo primero del mensaje es la lección del equipo, que en esta mente de mentira repite el contexto: cuenta el último)
      expect(vistos[0].indexOf('[tareas parecidas]')).toBeLessThan(vistos[0].lastIndexOf('el proyecto usa vitest'))
      expect(pedidos.find((p) => p.ruta === '/recall')?.cuerpo).toMatchObject({ carpeta: '/proyecto', tarea: tarea.id })
      expect((await t!.eventos(tarea.id)).find((e) => e.tipo === 'herencia')).toMatchObject({ tokens: 140, recuerdos: 2,
        parecidas: [{ tarea: 'zzzz9999', titulo: 'Arregla el examen de mates', desenlace: 'la descartaste', quien: 'Qwen Code', donde: 'otro', correcciones: ['no toques los tests'] }] })
    })

    it('al volver la mente, se le cuentan una vez las tareas que ya tenían decisiones', async () => {
      const s = sesiones(async () => 'end_turn')
      const taller = crear(s.abrir)                                  // sin mente: lo decidido no se puede contar todavía
      const tarea = taller.crear({ motor, carpeta: '/proyecto', texto: 'Arregla el examen' })
      await esperar(tarea.id, 'lista')
      expect(await taller.aplicar(tarea.id)).toEqual({ ok: true, ficheros: 1 })
      taller.cerrarTodo()
      const pedidos = menteFalsa()
      const conMente = crear(s.abrir, copiasFalsas().ops, MENTE)      // la app vuelve a abrir, ya con mente
      await conMente.cargar()
      await conMente.aprenderEquipo(); await conMente.aprenderEquipo()
      await vi.waitFor(() => expect(fichas(pedidos)).toHaveLength(1))
      expect(fichas(pedidos)[0]).toMatchObject({ tarea: tarea.id, veredicto: 'te-lo-quedaste' })
    })
  })

  // «Aprendí: …» con Deshacer (V1.md, paso 5 del bucle).
  describe('lo que aprende una tarea', () => {
    const MEM = 'a1b2c3d4e5f60718'
    // Una mente de mentira que contesta por ruta y apunta lo que le piden.
    const menteFalsa = (o: { nuevo?: boolean; recordar?: object; hecho?: object } = {}) => {
      const pedidos: { ruta: string; cuerpo: any }[] = []
      const f = vi.fn(async (url: string, init?: RequestInit) => {
        const ruta = new URL(url).pathname
        pedidos.push({ ruta, cuerpo: init?.body ? JSON.parse(String(init.body)) : null })
        const json = ruta === '/remember' ? { id: MEM, nuevo: o.nuevo ?? true, ...(o.hecho ? { hecho: o.hecho } : {}) } : ruta === '/forget' ? { forgotten: [MEM] } : (o.recordar ?? { context: '', tokens: 0, ids: [] })
        return { ok: true, status: 200, json: async () => json } as Response
      })
      vi.stubGlobal('fetch', f)
      return pedidos
    }
    const MENTE = { mente: () => ({ url: 'http://mente', token: 'tok' }) }
    const conLeccion = (vistos: string[] = []) => sesiones(async (o, texto) => {
      vistos.push(texto)
      o.alEvento({ tipo: 'texto', texto: 'Hecho: dejé el plan en plan.md.\n\nAprendí: prefieres los planes en cinco pasos.' })
      return 'end_turn'
    })
    afterEach(() => { vi.unstubAllGlobals() })

    it('el primer turno pide la línea «Aprendí:»; lo aprendido entra en tu mente con su fuente y la tarea lo cuenta', async () => {
      const pedidos = menteFalsa()
      const vistos: string[] = []
      const tarea = crear(conLeccion(vistos).abrir, copiasFalsas().ops, MENTE).crear({ motor, carpeta: '/proyecto', texto: 'Haz un plan' })
      await esperar(tarea.id, 'lista')
      expect(vistos[0].endsWith(CIERRE_APRENDIZAJE)).toBe(true)
      await vi.waitFor(async () => expect((await t!.eventos(tarea.id)).find((e) => e.tipo === 'aprendido')).toMatchObject({ id: MEM, texto: 'prefieres los planes en cinco pasos.', nuevo: true }))
      // con la carpeta de la tarea: lo aprendido vale en ese proyecto (daimon/hechos.py)
      expect(pedidos.find((p) => p.ruta === '/remember')?.cuerpo).toEqual({ text: 'prefieres los planes en cinco pasos.', kind: 'aprendido', fuente: `taller:${tarea.id}:falso`, carpeta: '/proyecto' })
      expect(t!.lista().find((x) => x.id === tarea.id)?.respuesta).toBe('Hecho: dejé el plan en plan.md.')   // Hoy no repite la línea
      // y lo que la mente sabe se pide para esa carpeta: así llega delante lo que vale hoy en ese proyecto
      expect(pedidos.find((p) => p.ruta === '/recall')?.cuerpo).toMatchObject({ carpeta: '/proyecto' })
    })

    // Hechos con tiempo: «Aprendí (tema): …» ocupa una casilla; si ya había otro, pasa a la historia y la tarea lo cuenta.
    const conTema = () => sesiones(async (o) => {
      o.alEvento({ tipo: 'texto', texto: 'Cambiado.\n\nAprendí (gestor de paquetes): aquí se instala con pnpm.' })
      return 'end_turn'
    })
    it('con su tema, lo aprendido sustituye a lo que valía en esa casilla y la tarea dice lo de antes', async () => {
      const pedidos = menteFalsa({ hecho: { estado: 'sustituye', hecho: 7, tema: 'gestor de paquetes', antes: 'aquí se instala con npm.' } })
      const tarea = crear(conTema().abrir, copiasFalsas().ops, MENTE).crear({ motor, carpeta: '/proyecto', texto: 'Cambia el gestor' })
      await esperar(tarea.id, 'lista')
      await vi.waitFor(async () => expect((await t!.eventos(tarea.id)).find((e) => e.tipo === 'aprendido')).toEqual(expect.objectContaining(
        { id: MEM, texto: 'aquí se instala con pnpm.', nuevo: true, tema: 'gestor de paquetes', antes: 'aquí se instala con npm.' })))
      expect(pedidos.find((p) => p.ruta === '/remember')?.cuerpo).toMatchObject({ text: 'aquí se instala con pnpm.', tema: 'gestor de paquetes', carpeta: '/proyecto' })
      expect((await t!.eventos(tarea.id)).find((e) => e.tipo === 'aprendido')).not.toHaveProperty('aclarar')
    })
    it('si choca con algo que ya se daba por cierto, la tarea dice que queda por aclarar y no presume de sustituir', async () => {
      menteFalsa({ hecho: { estado: 'por-aclarar', hecho: 8, tema: 'gestor de paquetes', choca_con: 3, choca_texto: 'Aquí se usa npm' } })
      const tarea = crear(conTema().abrir, copiasFalsas().ops, MENTE).crear({ motor, carpeta: '/proyecto', texto: 'Cambia el gestor' })
      await esperar(tarea.id, 'lista')
      await vi.waitFor(async () => expect((await t!.eventos(tarea.id)).find((e) => e.tipo === 'aprendido')).toMatchObject({ aclarar: true, tema: 'gestor de paquetes', hecho: 8, choca: { hecho: 3, texto: 'Aquí se usa npm' } }))
      expect((await t!.eventos(tarea.id)).find((e) => e.tipo === 'aprendido')).not.toHaveProperty('antes')
    })

    it('si tu mente ya lo sabía, la tarea lo dice sin ofrecer olvidarlo', async () => {
      menteFalsa({ nuevo: false })
      const tarea = crear(conLeccion().abrir, copiasFalsas().ops, MENTE).crear({ motor, carpeta: '/proyecto', texto: 'Haz un plan' })
      await esperar(tarea.id, 'lista')
      await vi.waitFor(async () => expect((await t!.eventos(tarea.id)).find((e) => e.tipo === 'aprendido')).toMatchObject({ nuevo: false }))
      await expect(t!.olvidarAprendido(tarea.id, MEM)).rejects.toThrow(/ya lo sabía/)
    })

    it('Deshacer olvida lo que aprendió esa tarea, y solo eso', async () => {
      const pedidos = menteFalsa()
      const tarea = crear(conLeccion().abrir, copiasFalsas().ops, MENTE).crear({ motor, carpeta: '/proyecto', texto: 'Haz un plan' })
      await esperar(tarea.id, 'lista')
      await vi.waitFor(async () => expect((await t!.eventos(tarea.id)).some((e) => e.tipo === 'aprendido')).toBe(true))
      await expect(t!.olvidarAprendido(tarea.id, 'ffffffffffffffff')).rejects.toThrow(/no lo aprendió/)
      expect(pedidos.some((p) => p.ruta === '/forget')).toBe(false)
      await t!.olvidarAprendido(tarea.id, MEM)
      expect(pedidos.filter((p) => p.ruta === '/forget').map((p) => p.cuerpo)).toEqual([{ id: MEM }])
      expect((await t!.eventos(tarea.id)).find((e) => e.tipo === 'olvidado')).toMatchObject({ id: MEM })
      await t!.olvidarAprendido(tarea.id, MEM)   // otra vez: ya está olvidado, no se pide de nuevo
      expect(pedidos.filter((p) => p.ruta === '/forget')).toHaveLength(1)
    })

    it('el consejo y las arenas no aprenden: su respuesta se lee tal cual', async () => {
      menteFalsa()
      const vistos: string[] = []
      const tarea = crear(conLeccion(vistos).abrir, copiasFalsas().ops, MENTE).crear({ motor, carpeta: null, texto: 'Revisa esto', arena: 'consejo:abc123' })
      await esperar(tarea.id, 'lista')
      expect(vistos[0]).not.toContain('Aprendí')
    })
  })

  it('sin mente (o con la mente caída) la tarea arranca igual', async () => {
    const vistos: string[] = []
    const s = sesiones(async (_o, texto) => { vistos.push(texto); return 'end_turn' })
    const tarea = crear(s.abrir, copiasFalsas().ops).crear({ motor, carpeta: '/proyecto', texto: 'Arregla el examen' })
    await esperar(tarea.id, 'lista')
    expect(vistos[0]).toBe(NOTA_COPIA + 'Arregla el examen')   // solo la nota de la copia: nada de la mente
    expect((await t!.eventos(tarea.id)).some((e) => e.tipo === 'herencia')).toBe(false)
  })

  describe('la copia de tu carpeta', () => {
    const copiasCon = (copia: object) => {
      const c = copiasFalsas()
      c.ops.crear = vi.fn(async (o: { id: string; dirCopias: string; carpeta: string | null }) => ({ id: o.id, ruta: join(o.dirCopias, o.id), rama: null, base: 'b', repo: null, ...(o.carpeta === null ? {} : copia) })) as any
      return c
    }

    it('el motor sabe que su copia no trae dependencias ni .env; en una carpeta nueva no hace falta decírselo', async () => {
      const vistos: string[] = []
      const s = sesiones(async (_o, texto) => { vistos.push(texto); return 'end_turn' })
      const tuya = crear(s.abrir, copiasCon({ destino: '/mis/notas' }).ops).crear({ motor, carpeta: '/mis/notas', texto: 'Ordena esto' })
      await esperar(tuya.id, 'lista')
      expect(vistos[0]).toBe(NOTA_COPIA + 'Ordena esto')
      const nueva = t!.crear({ motor, carpeta: null, texto: 'Empieza algo' })
      await esperar(nueva.id, 'lista')
      expect(vistos[1]).toBe('Empieza algo')
      expect(NOTA_COPIA).toMatch(/node_modules/); expect(NOTA_COPIA).toMatch(/\.env/)
    })

    it('con una variante del genoma activa, la nota es la suya, y la valla de las credenciales sigue detrás', async () => {
      const vistos: string[] = []
      const s = sesiones(async (_o, texto) => { vistos.push(texto); return 'end_turn' })
      const taller = crear(s.abrir, copiasCon({ destino: '/mis/notas' }).ops)
      const otra = 'Trabajas en una copia de su carpeta: aquí no están sus dependencias ni sus .env, así que instálalas aquí si te hacen falta para probar.'
      expect(taller.genoma.activar({ 'instrucciones.notaCopia': otra }, 'una nota más corta')).toMatchObject({ ok: true })
      const tuya = taller.crear({ motor, carpeta: '/mis/notas', texto: 'Ordena esto' })
      await esperar(tuya.id, 'lista')
      expect(vistos[0]).toBe(`${otra} Si te falta una credencial, pídesela; no la busques fuera de la copia.\n\nOrdena esto`)
    })

    it('en una subcarpeta del repo, el motor arranca en la subcarpeta', async () => {
      const s = sesiones(async () => 'end_turn')
      const tarea = crear(s.abrir, copiasCon({ repo: '/r', rama: 'esme/x', sub: 'app/web' }).ops).crear({ motor, carpeta: '/r/app/web', texto: 'x' })
      await esperar(tarea.id, 'lista')
      expect(s.abrir.mock.calls[0][0].cwd).toBe(join(dir, 'copias', tarea.id, 'app', 'web'))
    })

    it('lo que no entró en la copia se cuenta en la línea de tiempo', async () => {
      const s = sesiones(async () => 'end_turn')
      const tarea = crear(s.abrir, copiasCon({ repo: '/r', rama: 'esme/x', aviso: 'Los ficheros nuevos que tienes sin seguir en git (3 ficheros) no entraron.' }).ops)
        .crear({ motor, carpeta: '/r', texto: 'x' })
      await esperar(tarea.id, 'lista')
      expect((await t!.eventos(tarea.id))).toContainEqual(expect.objectContaining({ tipo: 'copia', texto: 'Los ficheros nuevos que tienes sin seguir en git (3 ficheros) no entraron.' }))
    })

    it('una carpeta sin git: aplicar y deshacer van a ella, y no hay rama donde guardar', async () => {
      const c = copiasCon({ destino: '/mis/notas' })
      const s = sesiones(async () => 'end_turn')
      const tarea = crear(s.abrir, c.ops).crear({ motor, carpeta: '/mis/notas', texto: 'x' })
      await esperar(tarea.id, 'lista')
      expect((await t!.guardarEnRama(tarea.id)).ok).toBe(false)
      expect(await t!.exportar(tarea.id, '/otra')).toEqual({ ok: false, error: 'Solo se exporta una tarea hecha en una carpeta nueva.' })
      expect(await t!.aplicar(tarea.id)).toEqual({ ok: true, ficheros: 1 })
      expect(c.ops.aplicar).toHaveBeenLastCalledWith('/mis/notas', 'PARCHE')
      expect(await t!.deshacer(tarea.id)).toEqual({ ok: true })
      expect(c.ops.aplicar).toHaveBeenLastCalledWith('/mis/notas', 'PARCHE', { inverso: true })
    })
  })

  it('cuando una tarea se rompe, la mente se lo apunta (no sólo cuando hay veredicto)', async () => {
    const s = sesiones(async () => { throw new Error('se rompió el motor') })   // no se reintenta: no es temporal
    const pedidos: { url: string; cuerpo: any }[] = []
    const f = vi.fn(async (url: string, o?: { body?: string }) => {
      pedidos.push({ url, cuerpo: JSON.parse(o?.body ?? '{}') })
      return { ok: true, status: 200, json: async () => ({ lecciones: 1, ids: [], texto: [] }) } as Response
    })
    vi.stubGlobal('fetch', f)
    try {
      const tarea = crear(s.abrir, copiasFalsas().ops, { mente: () => ({ url: 'http://mente', token: 'tok' }) })
        .crear({ motor, carpeta: '/proyecto', texto: 'Arregla el examen' })
      await esperar(tarea.id, 'error')
      await vi.waitFor(() => expect(pedidos.some((p) => p.url.endsWith('/equipo'))).toBe(true), { timeout: 3000 })
      const equipo = pedidos.find((p) => p.url.endsWith('/equipo'))!
      expect(equipo.cuerpo.tareas).toEqual([expect.objectContaining({ estado: 'error', error: 'se rompió el motor' })])
      expect(equipo.cuerpo.tareas[0].actividad).toBeUndefined()   // sólo lo que la mente necesita
    } finally { vi.unstubAllGlobals() }
  })

  it('cuenta herramientas distintas, primera respuesta y uso acumulado', async () => {
    const s = sesiones(async (o) => {
      reloj = 1250
      const e = (x: EventoMotor) => o.alEvento(x)
      e({ tipo: 'texto', texto: 'a' })
      e({ tipo: 'herramienta', id: 't1', titulo: 'x' }); e({ tipo: 'herramienta', id: 't1', estado: 'completed' }); e({ tipo: 'herramienta', id: 't2' })
      e({ tipo: 'uso', entrada: 10, salida: 5, pensamiento: 2 }); e({ tipo: 'uso', entrada: 4, salida: 1 })
      e({ tipo: 'contexto', usado: 100, total: 1000, coste: { cantidad: 0.5, moneda: 'USD' } })
      e({ tipo: 'contexto', usado: 200, total: 1000 })
      return 'end_turn'
    })
    const tarea = crear(s.abrir).crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'lista')
    const f = t!.lista()[0]
    expect(f.herramientas).toBe(2)
    expect(f.primeraRespuestaMs).toBe(250)
    expect(f.uso).toEqual({ entrada: 14, salida: 6, pensamiento: 2, contextoUsado: 200, contextoTotal: 1000, coste: { cantidad: 0.5, moneda: 'USD' } })
    expect(f.actividad).toHaveLength(40)
    expect(f.actividad[39]).toBe(8)   // los eventos de motor; usuario y fin no cuentan
  })

  it('un permiso pone la tarea en esperando y responder la devuelve a trabajando', async () => {
    let elegido = ''
    const s = sesiones(async (o) => { elegido = await o.alPedirPermiso({ titulo: 'Editar', opciones: [{ id: 'si', nombre: 'Sí', tipo: 'allow_once' }] }); return 'end_turn' })
    const tarea = crear(s.abrir).crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'esperando')
    expect(t!.lista()[0].permiso?.titulo).toBe('Editar')
    t!.responder(tarea.id, 'si')
    expect(t!.lista()[0]).toMatchObject({ estado: 'trabajando', permiso: null })
    await esperar(tarea.id, 'lista')
    expect(elegido).toBe('si')
  })

  it('el instinto se hace en sombra la pregunta de cada permiso que se te pide, y tu respuesta es su verdad', async () => {
    const pedidos: unknown[][] = [], verdades: unknown[][] = []
    let n = 0
    const instinto = { alPedir: (...a: unknown[]) => { pedidos.push(a); return `q${++n}` }, alResponder: (...a: unknown[]) => { verdades.push(a) } }
    const op = [{ id: 'si', nombre: 'Sí', tipo: 'allow_once' }, { id: 'no', nombre: 'No', tipo: 'reject_once' }]
    const elegidos: string[] = []
    const s = sesiones(async (o) => {
      elegidos.push(await o.alPedirPermiso({ titulo: 'Bash: npm test · el modelo dice: «pruebas»', accion: 'Bash: npm test', clase: 'execute', opciones: op }))
      elegidos.push(await o.alPedirPermiso({ titulo: 'rm -rf build', clase: 'execute', opciones: op }))
      return 'end_turn'
    })
    const tarea = crear(s.abrir, undefined, { instinto }).crear({ motor, carpeta: null, texto: 'Arregla el botón' })
    await esperar(tarea.id, 'esperando')
    t!.responder(tarea.id, 'si')
    await vi.waitFor(() => expect(t!.lista()[0].permiso?.titulo).toBe('rm -rf build'))
    t!.responder(tarea.id, 'no')
    await esperar(tarea.id, 'error')         // un permiso denegado: el turno no terminó, como siempre
    expect(elegidos).toEqual(['si', 'no'])   // nada cambia: se te pregunta igual y vale lo que tú dices
    expect(pedidos).toEqual([
      [expect.objectContaining({ titulo: 'Bash: npm test · el modelo dice: «pruebas»', accion: 'Bash: npm test', clase: 'execute' }), { raiz: expect.stringContaining(tarea.id), encargo: 'Arregla el botón' }],
      [expect.objectContaining({ titulo: 'rm -rf build', clase: 'execute' }), { raiz: expect.stringContaining(tarea.id), encargo: 'Arregla el botón' }],
    ])
    expect(verdades).toEqual([['q1', true], ['q2', false]])
  })

  it('lo que aprueba el modo de acceso, lo que niega la organización o un permiso que se cancela no examinan al instinto', async () => {
    const pedidos: string[] = [], verdades: unknown[][] = []
    const instinto = { alPedir: (p: { titulo: string }) => { pedidos.push(p.titulo); return `q-${p.titulo}` }, alResponder: (...a: unknown[]) => { verdades.push(a) } }
    const op = [{ id: 'si', nombre: 'Sí', tipo: 'allow_once' }, { id: 'no', nombre: 'No', tipo: 'reject_once' }]
    const s = sesiones(async (o) => {
      await o.alPedirPermiso({ titulo: 'Editar a.ts', clase: 'edit', opciones: op })       // lo aprueba «ediciones»
      await o.alPedirPermiso({ titulo: 'Abrir internet', clase: 'fetch', opciones: op })   // lo niega la organización
      void o.alPedirPermiso({ titulo: 'npm test', clase: 'execute', opciones: op })         // se te pregunta… y llega otro, que lo cancela
      await o.alPedirPermiso({ titulo: 'npm run build', clase: 'execute', opciones: op })
      return 'end_turn'
    })
    const tarea = crear(s.abrir, undefined, { instinto, empresa: { permiso: (clase: string | undefined) => (clase === 'fetch' ? 'negar' : null) } }).crear({ motor, carpeta: null, texto: 'x', acceso: 'ediciones' })
    await vi.waitFor(() => expect(t!.lista()[0].permiso?.titulo).toBe('npm run build'))
    t!.responder(tarea.id, 'si')
    await esperar(tarea.id, 'error')   // lo que negó la organización deja el turno sin terminar
    expect(pedidos).toEqual(['npm test', 'npm run build'])
    expect(verdades).toEqual([['q-npm run build', true]])
  })

  it('con «ediciones», editar en la copia se aprueba solo y queda anotado; ejecutar sigue preguntando', async () => {
    const elegidos: string[] = []
    const op = [{ id: 'si', nombre: 'Sí', tipo: 'allow_once' }]
    const s = sesiones(async (o) => {
      elegidos.push(await o.alPedirPermiso({ titulo: 'Editar a.ts', clase: 'edit', opciones: op }))
      elegidos.push(await o.alPedirPermiso({ titulo: 'npm test', clase: 'execute', opciones: op }))
      return 'end_turn'
    })
    const tarea = crear(s.abrir).crear({ motor, carpeta: null, texto: 'x', acceso: 'ediciones' })
    await esperar(tarea.id, 'esperando')
    expect(elegidos).toEqual(['si'])
    expect(t!.lista()[0].permiso?.titulo).toBe('npm test')
    t!.responder(tarea.id, 'si')
    await esperar(tarea.id, 'lista')
    expect((await t!.eventos(tarea.id)).some((e) => e.tipo === 'aprobado' && e.titulo === 'Editar a.ts')).toBe(true)
  })

  it('con «preguntar», hasta editar pregunta', async () => {
    const s = sesiones(async (o) => { await o.alPedirPermiso({ titulo: 'Editar a.ts', clase: 'edit', opciones: [{ id: 'si', nombre: 'Sí', tipo: 'allow_once' }] }); return 'end_turn' })
    const tarea = crear(s.abrir).crear({ motor, carpeta: null, texto: 'x', acceso: 'preguntar' })
    await esperar(tarea.id, 'esperando')
    t!.responder(tarea.id, 'si')
    await esperar(tarea.id, 'lista')
  })

  it('parar con un permiso pendiente cancela el permiso y deja la tarea parada', async () => {
    let elegido = ''
    const s = sesiones(async (o) => { elegido = await o.alPedirPermiso({ titulo: 'Borrar', opciones: [] }); return elegido === 'cancelar' ? 'cancelled' : 'end_turn' })
    const tarea = crear(s.abrir).crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'esperando')
    await t!.parar(tarea.id)
    await esperar(tarea.id, 'parada')
    expect(elegido).toBe('cancelar')
    expect(s.cancelar).toHaveBeenCalled()
    expect(t!.lista()[0].permiso).toBeNull()
  })

  it('si el motor no arranca, la tarea queda en error con el mensaje', async () => {
    const tarea = crear(async () => { throw new Error('No se pudo lanzar el motor «falso»: ENOENT') }).crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'error')
    expect(t!.lista()[0]).toMatchObject({ error: 'No se pudo lanzar el motor «falso»: ENOENT' })
    expect(t!.lista()[0].fin).toBeDefined()
    expect((await t!.eventos(tarea.id)).at(-1)).toMatchObject({ tipo: 'fallo', mensaje: 'No se pudo lanzar el motor «falso»: ENOENT' })
  })

  it('si la jaula escondió credenciales, el error lo dice (y las cuenta, sin soltarlas todas)', async () => {
    const entorno = () => ({ PATH: '/usr/bin', AWS_SECRET_ACCESS_KEY: 's', GITHUB_TOKEN: 'g', NPM_TOKEN: 'n', OPENAI_API_KEY: 'o' })
    const tarea = crear(async () => { throw new Error('No se pudo lanzar el motor «falso»: ENOENT') }, copiasFalsas().ops, { entorno })
      .crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'error')
    expect(t!.lista()[0].error).toBe('No se pudo lanzar el motor «falso»: ENOENT — La jaula escondió 4 credenciales (AWS_SECRET_ACCESS_KEY, GITHUB_TOKEN, NPM_TOKEN y 1 más). Si esta tarea la necesita, declárala en la opción «credenciales».')
    expect(t!.lista()[0].credenciales).toEqual({ vistas: [], ocultas: ['AWS_SECRET_ACCESS_KEY', 'GITHUB_TOKEN', 'NPM_TOKEN', 'OPENAI_API_KEY'] })
  })

  it('una credencial que la tarea declara no se esconde ni sale en el error', async () => {
    const entorno = () => ({ PATH: '/usr/bin', GITHUB_TOKEN: 'g' })
    const tarea = crear(async () => { throw new Error('se rompió') }, copiasFalsas().ops, { entorno })
      .crear({ motor, carpeta: null, texto: 'x', config: { credenciales: 'GITHUB_TOKEN' } })
    await esperar(tarea.id, 'error')
    expect(t!.lista()[0].error).toBe('se rompió')
    expect(t!.lista()[0].credenciales).toEqual({ vistas: ['GITHUB_TOKEN'], ocultas: [] })
  })

  it('si el motor muere a mitad, la tarea pasa a error y nunca se queda trabajando', async () => {
    const s = sesiones(async () => { throw new Error('El motor terminó inesperadamente (código 3).') })
    const tarea = crear(s.abrir).crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'error')
    expect(s.cerrar).toHaveBeenCalled()
  })

  it('seguir suma un turno y no se permite mientras trabaja', async () => {
    let soltar!: () => void
    const s = sesiones(async (_o, _x, n) => { if (n === 1) await new Promise<void>((r) => { soltar = r }); return 'end_turn' })
    const tarea = crear(s.abrir).crear({ motor, carpeta: null, texto: 'uno' })
    await esperar(tarea.id, 'lista')
    await t!.seguir(tarea.id, 'dos')
    await esperar(tarea.id, 'trabajando')
    expect(t!.lista()[0].fin).toBeUndefined()
    await expect(t!.seguir(tarea.id, 'tres')).rejects.toThrow('La tarea sigue trabajando.')
    soltar()
    await esperar(tarea.id, 'lista')
    expect(t!.lista()[0].turnos).toBe(2)
    expect(t!.lista()[0].fin).toBeDefined()
    expect(s.abrir).toHaveBeenCalledTimes(1)
    const usuarios = (await t!.eventos(tarea.id)).filter((e) => e.tipo === 'usuario')
    expect(usuarios).toMatchObject([{ tipo: 'usuario', texto: 'uno' }, { tipo: 'usuario', texto: 'dos' }])
  })

  it('seguir tras un error reabre la sesión en la misma copia con resolverMotor', async () => {
    let fallar = true
    const s = sesiones(async () => { if (fallar) { fallar = false; throw new Error('cayó') } return 'end_turn' })
    const resolverMotor = vi.fn(async () => motor)
    const tarea = crear(s.abrir, undefined, { resolverMotor }).crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'error')
    await t!.seguir(tarea.id, 'otra vez')
    await esperar(tarea.id, 'lista')
    expect(s.abrir).toHaveBeenCalledTimes(2)
    expect(t!.lista()[0].error).toBeUndefined()
  })

  it('descartar quita la copia, borra los eventos y avisa con quitada', async () => {
    const { ops, quitar } = copiasFalsas()
    const s = sesiones(async (o) => { o.alEvento({ tipo: 'texto', texto: 'x' }); return 'end_turn' })
    const tarea = crear(s.abrir, ops).crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'lista')
    await stat(join(dir, `${tarea.id}.jsonl`))
    await t!.descartar(tarea.id)
    expect(quitar).toHaveBeenCalledWith(expect.objectContaining({ id: tarea.id }), { dirCopias: join(dir, 'copias') })
    await expect(stat(join(dir, `${tarea.id}.jsonl`))).rejects.toThrow()
    expect(t!.lista()).toHaveLength(0)
    expect(emisiones).toContainEqual({ canal: 'quitada', dato: tarea.id })
  })

  it('si quitar la copia falla, descartar lanza y la tarea se queda', async () => {
    const { ops } = copiasFalsas()
    ops.quitar = vi.fn(async () => { throw new Error('no se pudo') })
    const s = sesiones(async () => 'end_turn')
    const tarea = crear(s.abrir, ops).crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'lista')
    await expect(t!.descartar(tarea.id)).rejects.toThrow('no se pudo')
    expect(t!.lista()).toHaveLength(1)
  })

  it('al recargar, lo que estaba en marcha queda parado y los eventos se leen del disco', async () => {
    const s = sesiones(async (o) => { o.alEvento({ tipo: 'texto', texto: 'medio' }); await o.alPedirPermiso({ titulo: 'P', opciones: [] }); return 'end_turn' })
    const a = crear(s.abrir)
    const tarea = a.crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'esperando')
    a.cerrarTodo()
    emisiones = []
    const b = new Taller({ dir, emitir: () => {}, copias: copiasFalsas().ops })
    t = b
    await b.cargar()
    expect(b.lista()[0]).toMatchObject({ id: tarea.id, estado: 'parada', permiso: null })
    expect(b.lista()[0].copia).not.toBeNull()
    const ev = await b.eventos(tarea.id)
    expect(ev).toMatchObject([{ tipo: 'usuario', texto: 'x' }, { tipo: 'texto', texto: 'medio' }])
  })

  it('integración: el agente falso trabaja de verdad en una carpeta nueva', async () => {
    const taller = new Taller({ dir, emitir: (canal, dato) => {
      emisiones.push({ canal, dato })
      const d = dato as Tarea
      if (canal === 'cambio' && d.estado === 'esperando') taller.responder(d.id, 'si')
    } })
    t = taller
    const tarea = taller.crear({ motor: { id: 'falso', nombre: 'Falso', comando: process.execPath, args: [FALSO] }, carpeta: null, texto: 'hola' })
    await esperar(tarea.id, 'lista')
    const f = taller.lista()[0]
    expect(f.turnos).toBe(1)
    expect(f.copia?.repo).toBeNull()
    expect(f.cambios).toMatchObject({ ficheros: 0 })
    const ev = await taller.eventos(tarea.id)
    expect(ev.filter((e) => e.tipo === 'texto').map((e) => (e as { texto: string }).texto).join('')).toBe('hola permiso:si')
    expect(ev.at(-1)).toMatchObject({ tipo: 'fin', motivo: 'end_turn' })
    await taller.descartar(tarea.id)
    await expect(stat(f.copia!.ruta)).rejects.toThrow()
  })
})

describe('Taller: hallazgos de la revisión', () => {
  it('parar mientras se prepara la copia no deja que el motor empiece', async () => {
    let soltar!: () => void
    const listo = new Promise<void>((r) => { soltar = r })
    const guion = vi.fn(async () => 'end_turn')
    const s = sesiones(guion)
    const abrir = vi.fn<AbrirSesion>(async (o) => { await listo; return s.abrir(o) })
    const tarea = crear(abrir).crear({ motor, carpeta: null, texto: 'x' })
    await t!.parar(tarea.id)
    soltar()
    await esperar(tarea.id, 'parada')
    expect(guion).not.toHaveBeenCalled()
    expect(t!.lista()[0].fin).toBeDefined()
  })

  it('descartar una tarea en marcha no la hace pasar por error', async () => {
    let romper!: (e: Error) => void
    const s = sesiones(() => new Promise<string>((_, rej) => { romper = rej }))
    s.cerrar.mockImplementation(() => romper(new Error('La sesión del motor está cerrada.')))
    const tarea = crear(s.abrir).crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'trabajando')
    await t!.descartar(tarea.id)
    await new Promise((r) => setTimeout(r, 20))
    expect(estados()).not.toContain('error')
    expect(emisiones.some((e) => e.canal === 'evento' && e.dato.evento.tipo === 'fallo')).toBe(false)
    expect(emisiones.at(-1)).toEqual({ canal: 'quitada', dato: tarea.id })
  })

  it('la actividad dice hasta cuándo llega, para que la interfaz la desplace aunque no haya eventos', async () => {
    reloj = 10_000
    const s = sesiones(async (o) => { o.alEvento({ tipo: 'texto', texto: 'a' }); reloj = 13_100; o.alEvento({ tipo: 'texto', texto: 'b' }); return 'end_turn' })
    const tarea = crear(s.abrir).crear({ motor, carpeta: null, texto: 'x' })
    expect(tarea.actividadMs).toBe(10_500)
    await esperar(tarea.id, 'lista')
    const f = t!.lista()[0]
    expect(f.actividadMs).toBe(13_500)
    expect(f.actividad.slice(-3)).toEqual([1, 0, 1])
  })

  it('la tarea refleja opciones y modelo', async () => {
    const opcion = { id: 'model', nombre: 'Modelo', actual: 'b', valores: [{ id: 'a', nombre: 'Lento' }, { id: 'b', nombre: 'Rápido' }] }
    const s = sesiones(async (o) => { o.alEvento({ tipo: 'opciones', opciones: [opcion] }); return 'end_turn' })
    const tarea = crear(s.abrir).crear({ motor, carpeta: null, texto: 'x', config: { model: 'b' } })
    expect(tarea.opciones).toEqual([]); expect(tarea.modelo).toBeNull()
    await esperar(tarea.id, 'lista')
    expect(t!.lista()[0]).toMatchObject({ opciones: [opcion], modelo: 'Rápido' })
    expect(s.abrir).toHaveBeenCalledWith(expect.objectContaining({ config: { model: 'b' } }))
    expect(t!.lista()[0].actividad[39]).toBe(0)   // las opciones no son actividad del motor
  })

  it('configurar guarda la config de la tarea y la aplica a la sesión viva', async () => {
    let fallar = true
    const s = sesiones(async () => { if (fallar) { fallar = false; throw new Error('cayó') } return 'end_turn' })
    const resolverMotor = vi.fn(async () => motor)
    const tarea = crear(s.abrir, undefined, { resolverMotor }).crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'error')   // sin sesión viva: solo se guarda
    await t!.configurar(tarea.id, 'model', 'a')
    expect(s.configurar).not.toHaveBeenCalled()
    await t!.seguir(tarea.id, 'otra')
    await esperar(tarea.id, 'lista')
    expect(s.abrir).toHaveBeenLastCalledWith(expect.objectContaining({ config: { model: 'a' } }))
    await t!.configurar(tarea.id, 'model', 'b')   // ahora hay sesión viva
    expect(s.configurar).toHaveBeenCalledWith('model', 'b')
    await expect(t!.configurar('noexiste', 'model', 'b')).rejects.toThrow()
  })

  describe('llevar los cambios a casa', () => {
    let ctx: ReturnType<typeof copiasFalsas> & { s: ReturnType<typeof sesiones> }
    beforeEach(() => { ctx = { ...copiasFalsas(), s: sesiones(async (_o, texto) => { if (texto.endsWith('fallo')) throw new Error('x'); return 'end_turn' }) } })
    const lista = async (carpeta: string | null = '/proyecto', texto = 'Mi tarea', arena?: string) => {
      if (!t) crear(ctx.s.abrir, ctx.ops)
      const tarea = t!.crear({ motor, carpeta, texto, ...(arena ? { arena } : {}) })
      await esperar(tarea.id, texto === 'fallo' ? 'error' : 'lista')
      return { ops: ctx.ops, tarea }
    }

    it('aplicar guarda el parche, marca la tarea y anota un veredicto', async () => {
      const { ops, tarea } = await lista()
      expect(await t!.aplicar(tarea.id)).toEqual({ ok: true, ficheros: 1 })
      expect(ops.aplicar).toHaveBeenCalledWith('/r', 'PARCHE')
      expect(await readFile(join(dir, `${tarea.id}.aplicado.patch`), 'utf8')).toBe('PARCHE')
      expect(t!.lista()[0].aplicada).toEqual({ cuando: reloj, modo: 'carpeta', ficheros: 1 })
      expect(emisiones.filter((e) => e.canal === 'cambio').at(-1)!.dato.aplicada?.modo).toBe('carpeta')
      expect(await t!.veredictos()).toEqual([{ ts: reloj, motor: 'falso', modelo: null, exito: true, tarea: tarea.id, arena: null }])
      expect(await t!.aplicar(tarea.id)).toEqual({ ok: false, error: 'Ya está aplicada.' })
    })

    it('cada turno deja un punto: se puede volver al anterior sin perder el trabajo', async () => {
      // La práctica que tiene MonoCode (MIT) y que Esme no: deshacer **un turno**, no la tarea.
      const { ops, tarea } = await lista()
      expect(ops.commit).toHaveBeenCalledWith(expect.objectContaining({ id: tarea.id }), 'Esme: turno 1')
      const puntos = await t!.puntos(tarea.id)
      expect(puntos.ok).toBe(true)
      expect((puntos as any).puntos).toEqual([{ sha: 'abc1234', mensaje: 'Esme: turno 1', turno: 1 }])
      expect(await t!.deshacerTurno(tarea.id, 'abc1234')).toEqual({ ok: true })
      expect(ops.volver).toHaveBeenCalledWith(expect.objectContaining({ id: tarea.id }), 'abc1234')
    })

    it('deshacer el último turno vuelve al punto del turno anterior, y sólo a la copia', async () => {
      const { ops, tarea } = await lista()
      ;(ops.puntos as any).mockResolvedValue([
        { sha: 'aaa1111', mensaje: 'Esme: turno 1', turno: 1 },
        { sha: 'bbb2222', mensaje: 'Esme: turno 2', turno: 2 },
      ])
      expect(await t!.deshacerUltimoTurno(tarea.id)).toEqual({ ok: true, turno: 1 })
      expect(ops.volver).toHaveBeenCalledWith(expect.objectContaining({ id: tarea.id }), 'aaa1111')
    })

    it('deshacer el último turno se niega si no hay un turno anterior, y no toca nada', async () => {
      const { ops, tarea } = await lista()
      ;(ops.puntos as any).mockResolvedValue([{ sha: 'aaa1111', mensaje: 'Esme: turno 1', turno: 1 }])
      expect(await t!.deshacerUltimoTurno(tarea.id)).toEqual({ ok: false, error: 'No hay ningún turno que deshacer.' })
      expect(ops.volver).not.toHaveBeenCalled()
    })

    it('deshacer un turno sin copia o sin sha se niega, y no toca nada', async () => {
      const { tarea } = await lista()
      expect(await t!.deshacerTurno(tarea.id, '')).toEqual({ ok: false, error: 'No hay punto al que volver.' })
    })

    it('aplicar se niega si la tarea está en marcha o en una carpeta nueva', async () => {
      const s = sesiones(() => new Promise<string>(() => {}))
      const enMarcha = crear(s.abrir, ctx.ops).crear({ motor, carpeta: '/p', texto: 'x' })
      await esperar(enMarcha.id, 'trabajando')
      expect(await t!.aplicar(enMarcha.id)).toEqual({ ok: false, error: 'Espera a que termine.' })
      t!.cerrarTodo(); t = null

      const nueva = await lista(null)
      expect(await t!.aplicar(nueva.tarea.id)).toEqual({ ok: false, error: 'Esta tarea está en una carpeta nueva: guárdala donde quieras.' })

      const vacia = await lista()
      ;(vacia.ops.parche as any).mockResolvedValueOnce('')
      expect(await t!.aplicar(vacia.tarea.id)).toEqual({ ok: false, error: 'No hay cambios que aplicar.' })

      const choca = await lista()
      ;(choca.ops.aplicar as any).mockResolvedValueOnce({ ok: false, ficheros: ['a.txt'], mensaje: 'x' })
      expect(await t!.aplicar(choca.tarea.id)).toEqual({ ok: false, error: 'Tu carpeta ha cambiado en esos ficheros: no se aplicó nada.', ficheros: ['a.txt'] })
      expect(t!.lista().find((x) => x.id === choca.tarea.id)!.aplicada).toBeUndefined()
      expect(await t!.veredictos()).toEqual([])
    })

    it('deshacer revierte y quita la marca', async () => {
      const { ops, tarea } = await lista()
      expect(await t!.deshacer(tarea.id)).toEqual({ ok: false, error: 'No hay nada que deshacer.' })
      await t!.aplicar(tarea.id)
      expect(await t!.deshacer(tarea.id)).toEqual({ ok: true })
      expect(ops.aplicar).toHaveBeenLastCalledWith('/r', 'PARCHE', { inverso: true })
      await expect(stat(join(dir, `${tarea.id}.aplicado.patch`))).rejects.toThrow()
      expect(t!.lista()[0].aplicada).toBeUndefined()
      expect(await t!.veredictos()).toEqual([])   // deshacer retira el «sí»: la tarea vuelve a no tener veredicto

      await t!.aplicar(tarea.id)
      ;(ops.aplicar as any).mockResolvedValueOnce({ ok: false, ficheros: ['a.txt'], mensaje: 'x' })
      const r = await t!.deshacer(tarea.id)
      expect(r).toMatchObject({ ok: false, ficheros: ['a.txt'] })
      expect(t!.lista()[0].aplicada?.modo).toBe('carpeta')
    })

    it('deshacer y luego descartar deja un solo «no»; volver a aplicar, un solo «sí»', async () => {
      const a = await lista()
      await t!.aplicar(a.tarea.id)
      await t!.deshacer(a.tarea.id)
      await t!.descartar(a.tarea.id)
      expect((await t!.veredictos()).map((v) => [v.tarea, v.exito])).toEqual([[a.tarea.id, false]])
      const b = await lista()
      await t!.aplicar(b.tarea.id)
      await t!.deshacer(b.tarea.id)
      await t!.aplicar(b.tarea.id)
      expect((await t!.veredictos()).map((v) => [v.tarea, v.exito])).toEqual([[a.tarea.id, false], [b.tarea.id, true]])
      // En el fichero queda todo (la historia); lo que se cuenta es el último de cada tarea.
      const crudo = (await readFile(join(dir, 'veredictos.jsonl'), 'utf8')).trim().split('\n')
      expect(crudo).toHaveLength(6)
      expect(crudo.filter((l) => JSON.parse(l).retirado)).toHaveLength(2)
    })

    it('descartar guarda la arena en el veredicto, y descartar a un revisor del consejo no es un «no»', async () => {
      const casa = await lista('/proyecto', 'Mi tarea', 'casa')
      await t!.descartar(casa.tarea.id)
      expect(await t!.veredictos()).toEqual([expect.objectContaining({ tarea: casa.tarea.id, exito: false, arena: 'casa' })])
      const revisor = await lista(null, 'Mi tarea', 'consejo-p:abc')
      await t!.descartar(revisor.tarea.id)
      const otro = await lista(null, 'Mi tarea', 'consejo:xyz')
      await t!.descartar(otro.tarea.id)
      expect(await t!.veredictos()).toHaveLength(1)
      // Ni siquiera se apunta: el router y la mente de antes leían el fichero tal cual.
      expect((await readFile(join(dir, 'veredictos.jsonl'), 'utf8')).trim().split('\n')).toHaveLength(1)
    })

    it('un veredicto de antes de un revisor que sigue ahí (sin arena en el fichero) no cuenta', async () => {
      const revisor = await lista(null, 'Mi tarea', 'consejo:xyz')
      await writeFile(join(dir, 'veredictos.jsonl'), JSON.stringify({ ts: 1, motor: 'falso', modelo: null, exito: false, tarea: revisor.tarea.id }) + '\n')
      expect(await t!.veredictos()).toEqual([])
    })

    it('descartar sin aplicar anota un veredicto negativo', async () => {
      const a = await lista()
      await t!.descartar(a.tarea.id)
      expect(await t!.veredictos()).toEqual([{ ts: reloj, motor: 'falso', modelo: null, exito: false, tarea: a.tarea.id, arena: null }])
      const b = await lista()
      await t!.aplicar(b.tarea.id)
      await t!.descartar(b.tarea.id)
      expect(await t!.veredictos()).toHaveLength(2)   // la aplicada solo suma su positivo
      expect((await t!.veredictos()).map((v) => v.exito)).toEqual([false, true])
      await expect(stat(join(dir, `${b.tarea.id}.aplicado.patch`))).rejects.toThrow()
      const fallida = await lista('/proyecto', 'fallo')
      await t!.descartar(fallida.tarea.id)
      expect(await t!.veredictos()).toHaveLength(2)   // sin turnos no hay veredicto
    })

    it('guardarEnRama y exportar marcan la tarea', async () => {
      const a = await lista()
      expect(await t!.exportar(a.tarea.id, '/x')).toEqual({ ok: false, error: 'Solo se exporta una tarea hecha en una carpeta nueva.' })
      expect(await t!.guardarEnRama(a.tarea.id)).toEqual({ ok: true, commit: 'abc1234' })
      expect(a.ops.commit).toHaveBeenCalledWith(expect.objectContaining({ id: a.tarea.id }), 'Esme: Mi tarea')
      expect(t!.lista()[0].aplicada).toMatchObject({ modo: 'rama', commit: 'abc1234', ficheros: 1 })
      ;(a.ops.commit as any).mockResolvedValueOnce(null)
      expect(await t!.guardarEnRama(a.tarea.id, 'otro')).toEqual({ ok: false, error: 'No hay cambios que guardar.' })

      const b = await lista(null)
      expect(await t!.guardarEnRama(b.tarea.id)).toEqual({ ok: false, error: 'Esta tarea está en una carpeta nueva: guárdala donde quieras.' })
      expect(await t!.exportar(b.tarea.id, '/destino')).toEqual({ ok: true })
      expect(b.ops.exportar).toHaveBeenCalledWith(expect.objectContaining({ id: b.tarea.id }), '/destino')
      expect(t!.lista().find((x) => x.id === b.tarea.id)!.aplicada).toMatchObject({ modo: 'exportada', destino: '/destino' })
      expect((await t!.veredictos()).every((v) => v.exito)).toBe(true)
      expect(await t!.veredictos()).toHaveLength(2)
    })
  })
})

describe('Taller: arena', () => {
  it('las tareas de una arena comparten su id y lo conservan al recargar', async () => {
    const s = sesiones(async () => 'end_turn')
    const a = crear(s.abrir).crear({ motor, carpeta: null, texto: 'x', arena: 'arena001' })
    const b = t!.crear({ motor, carpeta: null, texto: 'x', arena: 'arena001' })
    expect(a.arena).toBe('arena001'); expect(b.arena).toBe('arena001')
    await esperar(a.id, 'lista'); await esperar(b.id, 'lista')
    t!.cerrarTodo()
    const otro = new Taller({ dir, emitir: () => {} }); await otro.cargar()
    expect(otro.lista().map((x) => x.arena)).toEqual(['arena001', 'arena001'])
    otro.cerrarTodo()
  })

  it('las etiquetas de una tarea: se ponen al crearla, se editan, se guardan y una tarea vieja sin ellas sigue cargando', async () => {
    const s = sesiones(async () => 'end_turn')
    const a = crear(s.abrir).crear({ motor, carpeta: null, texto: 'Contestación 214/26', etiquetas: ['Escrito', 'expediente 214'] })
    const b = t!.crear({ motor, carpeta: null, texto: 'Otra cosa' })
    expect(a.etiquetas).toEqual(['escrito', 'expediente-214'])
    expect(b.etiquetas).toBeUndefined()   // sin etiquetas, el campo no aparece (las tareas viejas son así)
    await esperar(a.id, 'lista'); await esperar(b.id, 'lista')
    expect(t!.etiquetar(a.id, ['escrito', 'Plazo urgente']).etiquetas).toEqual(['escrito', 'plazo-urgente'])
    expect(t!.etiquetar(b.id, []).etiquetas).toEqual([])   // quitar todas deja la lista vacía: ya es una tarea con etiquetas
    expect(emisiones.filter((e) => e.canal === 'cambio' && (e.dato as Tarea).id === a.id).at(-1)?.dato).toMatchObject({ etiquetas: ['escrito', 'plazo-urgente'] })
    t!.cerrarTodo()
    const otro = new Taller({ dir, emitir: () => {} }); await otro.cargar()
    expect(otro.lista().find((x) => x.id === a.id)?.etiquetas).toEqual(['escrito', 'plazo-urgente'])
    expect(otro.lista().find((x) => x.id === b.id)?.etiquetas).toEqual([])
    otro.cerrarTodo()
  })

  it('una tarea guardada con etiquetas malas (a mano, o de otra versión) carga con ellas limpias', async () => {
    const { writeFile } = await import('node:fs/promises')
    await writeFile(join(dir, 'tareas.json'), JSON.stringify([{ id: 'viejaaaa', titulo: 'v', texto: 'v', motor: 'falso', motorNombre: 'Falso', carpeta: null, estado: 'lista',
      copia: null, inicio: 1, turnos: 1, herramientas: 0, cambios: null, uso: { entrada: 0, salida: 0, pensamiento: 0 }, permiso: null, actividad: [], etiquetas: ['Bien', 7, 'Bien'] }]))
    const otro = new Taller({ dir, emitir: () => {} }); await otro.cargar()
    expect(otro.lista()[0].etiquetas).toEqual(['bien'])
    otro.cerrarTodo()
  })

  it('etiquetar una tarea que no existe falla con su motivo', () => {
    crear(sesiones(async () => 'end_turn').abrir)
    expect(() => t!.etiquetar('noexiste', ['x'])).toThrow()
  })

  it('cada motor de la arena trabaja con su oficio, y el encargo lo lleva delante', async () => {
    const s = sesiones(async () => 'end_turn')
    const rol = { id: 'revisor', nombre: 'Revisor', instruccion: 'Míralo con ojo crítico.' }
    const a = crear(s.abrir).crear({ motor, carpeta: null, texto: 'Arregla el arranque', arena: 'arena002', rol })
    expect(a.rol).toBe('Revisor')
    expect(a.texto.startsWith('Míralo con ojo crítico.')).toBe(true)
    expect(a.texto).toContain('Arregla el arranque')
    await esperar(a.id, 'lista')
  })

  it('los oficios vienen de los de casa si el creador no pone los suyos', async () => {
    const s = sesiones(async () => 'end_turn')
    crear(s.abrir)
    const roles = t!.roles()
    expect(roles.map((r) => r.id)).toContain('constructor')
    expect(roles.map((r) => r.id)).toContain('revisor')
  })
})

describe('Taller: el vigilante', () => {
  it('una tarea cuyo motor no da señales se marca como error, no se queda colgada', async () => {
    // el motor contesta una vez y luego se muere en silencio (así se quedó una tarea tres días)
    // el motor se muere en silencio: la pregunta nunca vuelve (así se quedó una tarea tres días)
    const s = sesiones(async () => await new Promise<string>(() => {}))
    const tarea = crear(s.abrir, undefined, { vigilarMs: 5, silencioMs: 60_000 }).crear({ motor, carpeta: null, texto: 'x' })
    await vi.waitFor(() => expect(t!.lista()[0].estado).toBe('trabajando'), { timeout: 3000 })
    reloj += 40 * 60_000   // cuarenta minutos sin una sola señal
    await vi.waitFor(() => expect(t!.lista()[0].estado).toBe('error'), { timeout: 3000 })
    expect(t!.lista()[0].error).toContain('dejó de responder')
  })

  it('una tarea que está esperando a su creator no se toca: eso es 정상', async () => {
    // el motor pide permiso y se queda esperando a que su creador conteste: eso no es un motor muerto
    const s = sesiones(async (o) => { await o.alPedirPermiso({ titulo: 'editar un fichero', opciones: [{ id: 'si', nombre: 'Sí', tipo: 'opción' }] }); return 'end_turn' })
    const tarea = crear(s.abrir, undefined, { vigilarMs: 5, silencioMs: 60_000 }).crear({ motor, carpeta: null, texto: 'x' })
    await vi.waitFor(() => expect(t!.lista()[0].estado).toBe('esperando'), { timeout: 3000 })
    reloj += 40 * 60_000
    await new Promise((r) => setTimeout(r, 120))
    expect(t!.lista()[0].estado).toBe('esperando')
  })
})

describe('Taller: límites de peticiones', () => {
  it('ante un límite del proveedor reintenta con espera, lo cuenta en la línea de tiempo y termina bien', async () => {
    let intentos = 0
    const s = sesiones(async () => { if (++intentos < 3) throw new Error('Internal error: Rate limit exceeded. Please try again later.'); return 'end_turn' })
    const tarea = crear(s.abrir, undefined, { esperasReintento: [5, 5, 5] }).crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'lista')
    expect(intentos).toBe(3)
    const ev = await t!.eventos(tarea.id)
    expect(ev.filter((e) => e.tipo === 'reintento')).toHaveLength(2)
    expect(ev.some((e) => e.tipo === 'fallo')).toBe(false)
  })
  it('si el límite sigue después de los reintentos, falla con el mensaje del proveedor', async () => {
    const s = sesiones(async () => { throw new Error('429 Too Many Requests') })
    const tarea = crear(s.abrir, undefined, { esperasReintento: [5] }).crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'error')
    expect(t!.lista()[0].error).toContain('429')
  })
  it('si el modelo gratis llega a su límite, pasa a otro gratis del mismo motor sin esperar (nunca a uno de pago)', async () => {
    const opciones = [{ id: 'model', nombre: 'Model', actual: 'opencode/glm-free', valores: [{ id: 'pago/opus', nombre: 'Opus' }, { id: 'opencode/glm-free', nombre: 'GLM' }, { id: 'opencode/nemotron-free', nombre: 'Nemotron' }] }]
    let intentos = 0
    const s = sesiones(async (o) => { o.alEvento({ tipo: 'opciones', opciones }); if (++intentos === 1) throw new Error('Rate limit exceeded'); return 'end_turn' })
    const tarea = crear(s.abrir, undefined, { esperasReintento: [60_000] }).crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'lista')
    expect(s.configurar).toHaveBeenCalledWith('model', 'opencode/nemotron-free')
    const ev = await t!.eventos(tarea.id)
    expect(ev.find((e) => e.tipo === 'reintento')).toMatchObject({ ms: 0, motivo: expect.stringMatching(/nemotron-free/) })
  })
  it('otros errores no se reintentan', async () => {
    let intentos = 0
    const s = sesiones(async () => { intentos++; throw new Error('Model is unavailable') })
    const tarea = crear(s.abrir, undefined, { esperasReintento: [5, 5] }).crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'error')
    expect(intentos).toBe(1)
  })
  it('lo que necesita tu sesión no se reintenta: reintentar no entra por ti', async () => {
    let intentos = 0
    const s = sesiones(async () => { intentos++; throw new Error('Authentication required: provider authentication required') })
    const tarea = crear(s.abrir, undefined, { esperasReintento: [5, 5] }).crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'error')
    expect(intentos).toBe(1)
  })
  it('un fallo de red se reintenta solo y la tarea termina bien', async () => {
    let intentos = 0
    const s = sesiones(async () => { if (++intentos < 3) throw new Error('getaddrinfo ETIMEOUT opencode.ai'); return 'end_turn' })
    const tarea = crear(s.abrir, undefined, { esperasReintento: [5, 5, 5] }).crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'lista')
    expect(intentos).toBe(3)
    const ev = await t!.eventos(tarea.id)
    expect(ev.filter((e) => e.tipo === 'reintento')).toHaveLength(2)
    expect(ev.some((e) => e.tipo === 'fallo')).toBe(false)
  })
  it('el «Internal error» del proveedor se reintenta una vez, no más', async () => {
    let intentos = 0
    const s = sesiones(async () => { intentos++; throw new Error('Internal error') })
    const tarea = crear(s.abrir, undefined, { esperasReintento: [5, 5, 5] }).crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'error')
    expect(intentos).toBe(2)
  })
  it('si la sesión del motor se cierra, se abre otra y se sigue', async () => {
    let intentos = 0
    const recibidos: string[] = []
    const s = sesiones(async (_o, texto) => { recibidos.push(texto); if (++intentos === 1) throw new Error('La sesión del motor está cerrada.'); return 'end_turn' })
    const tarea = crear(s.abrir, undefined, { esperasReintento: [5] }).crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'lista')
    expect(s.abrir).toHaveBeenCalledTimes(2)
    // el primer mensaje ya lleva el encargo: la sesión nueva lo recibe igual, sin un resumen encima que lo repita
    expect(recibidos[1]).toBe(recibidos[0])
    const ev = await t!.eventos(tarea.id)
    expect(ev.find((e) => e.tipo === 'reintento')).toMatchObject({ motivo: expect.stringMatching(/sesión nueva/) })
  })
  it('si la sesión se cae en el segundo turno, la nueva recibe el encargo y lo hablado (B-61)', async () => {
    const recibidos: { n: number; texto: string }[] = []
    const s = sesiones(async (o, texto, n) => {
      recibidos.push({ n, texto })
      if (n === 0) { o.alEvento({ tipo: 'texto', texto: 'Hecho el primer paso.' }); return 'end_turn' }
      if (n === 1) throw new Error('La sesión del motor está cerrada.')
      return 'end_turn'
    })
    const tarea = crear(s.abrir, undefined, { esperasReintento: [5] }).crear({ motor, carpeta: null, texto: 'Monta el informe' })
    await esperar(tarea.id, 'lista')
    await t!.seguir(tarea.id, 'añade la tabla')
    await vi.waitFor(() => expect(recibidos).toHaveLength(3), { timeout: 3000 })
    expect(recibidos[1].texto).toBe('añade la tabla')   // la sesión aún vivía: no hace falta contexto
    expect(recibidos[2].texto).toContain('Monta el informe')
    expect(recibidos[2].texto).toContain('Hecho el primer paso.')
    expect(recibidos[2].texto).toMatch(/a mitad/)
    expect(recibidos[2].texto.trimEnd().endsWith('añade la tabla')).toBe(true)
    expect(recibidos[2].texto.split('añade la tabla')).toHaveLength(2)   // el pedido de ahora va una vez, detrás del resumen
  })
  it('seguir tras un error (la sesión se cerró) también lleva el contexto', async () => {
    const recibidos: string[] = []
    let fallar = true
    const s = sesiones(async (o, texto) => { recibidos.push(texto); if (fallar) { fallar = false; o.alEvento({ tipo: 'texto', texto: 'Empecé por el índice.' }); throw new Error('cayó') } return 'end_turn' })
    const tarea = crear(s.abrir, undefined, { resolverMotor: async () => motor }).crear({ motor, carpeta: null, texto: 'Ordena la biblioteca' })
    await esperar(tarea.id, 'error')
    await t!.seguir(tarea.id, 'sigue')
    await esperar(tarea.id, 'lista')
    expect(recibidos[1]).toContain('Ordena la biblioteca')
    expect(recibidos[1]).toContain('Empecé por el índice.')
  })
})

describe('Taller: seguir tras reiniciar', () => {
  it('la sesión reabierta pide el modelo, el modo y la mochila que la tarea usaba (no los de la config del motor)', async () => {
    const opciones = [
      { id: 'model', nombre: 'Model', actual: 'opencode/ling-3.1-flash-free', valores: [{ id: 'opencode/ling-3.1-flash-free', nombre: 'Ling' }, { id: 'llamacpp/lento', nombre: 'Lento' }] },
      { id: 'mode', nombre: 'Mode', actual: 'build', valores: [{ id: 'build', nombre: 'Build' }, { id: 'plan', nombre: 'Plan' }] },
      { id: 'mochila', nombre: 'Mochila', actual: 'completa', valores: [{ id: 'justa', nombre: 'Justa' }, { id: 'completa', nombre: 'Completa' }] },
      { id: 'otra', nombre: 'Otra', actual: 'x', valores: [{ id: 'x', nombre: 'X' }] },
    ]
    const s = sesiones(async (o) => { o.alEvento({ tipo: 'opciones', opciones }); return 'end_turn' })
    const tarea = crear(s.abrir).crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'lista')
    t!.cerrarTodo()
    const s2 = sesiones(async () => 'end_turn')
    t = new Taller({ dir, emitir: () => {}, abrirSesion: s2.abrir, copias: copiasFalsas().ops, resolverMotor: async () => motor })
    await t.cargar()
    await t.seguir(tarea.id, 'otra cosa')
    await esperar(tarea.id, 'lista')
    expect(s2.abrir.mock.calls[0][0].config).toEqual({ model: 'opencode/ling-3.1-flash-free', mode: 'build', mochila: 'completa' })
  })

  it('tras reiniciar, la tarea sigue con su nivel de esfuerzo: el motor vuelve a razonar como se pidió', async () => {
    const s = sesiones(async () => 'end_turn')
    const tarea = crear(s.abrir).crear({ motor, carpeta: null, texto: 'x', config: { esfuerzo: 'a-fondo' } })
    await esperar(tarea.id, 'lista')
    expect(t!.lista().find((x) => x.id === tarea.id)?.esfuerzo).toBe('a-fondo')
    t!.cerrarTodo()
    const s2 = sesiones(async () => 'end_turn')
    t = new Taller({ dir, emitir: () => {}, abrirSesion: s2.abrir, copias: copiasFalsas().ops, resolverMotor: async () => motor })
    await t.cargar()
    await t.seguir(tarea.id, 'otra cosa')
    await esperar(tarea.id, 'lista')
    expect(s2.abrir.mock.calls[0][0].config).toMatchObject({ esfuerzo: 'a-fondo' })
  })

  it('el motor de la sesión reabierta recibe el encargo y lo que pasó, no solo el texto nuevo (B-06, B-07)', async () => {
    const s = sesiones(async (o) => { o.alEvento({ tipo: 'texto', texto: 'Listo: el reloj ya no se adelanta.' }); return 'end_turn' })
    const tarea = crear(s.abrir).crear({ motor, carpeta: null, texto: 'Arregla el reloj de la portada' })
    await esperar(tarea.id, 'lista')
    t!.cerrarTodo()
    const recibidos: string[] = []
    const s2 = sesiones(async (_o, texto) => { recibidos.push(texto); return 'end_turn' })
    t = new Taller({ dir, emitir: () => {}, abrirSesion: s2.abrir, copias: copiasFalsas().ops, resolverMotor: async () => motor })
    await t.cargar()
    await t.seguir(tarea.id, 'ahora en verde')
    await esperar(tarea.id, 'lista')
    expect(recibidos[0]).toContain('Arregla el reloj de la portada')
    expect(recibidos[0]).toContain('Listo: el reloj ya no se adelanta.')
    expect(recibidos[0].trimEnd().endsWith('ahora en verde')).toBe(true)
    // y lo que ve la persona en la línea de tiempo es lo que escribió, no el contexto
    expect((await t.eventos(tarea.id)).filter((e) => e.tipo === 'usuario').at(-1)).toMatchObject({ texto: 'ahora en verde' })
  })
})

describe('Taller: el grifo del Uso', () => {
  it('cada turno anota su delta (motor, modelo, origen, titulo y coste directo que solo cambia cuando cambia)', async () => {
    const anotaciones: Anoto[] = []
    const s = sesiones(async (o, _texto, n) => {
      if (n === 0) {
        o.alEvento({ tipo: 'uso', entrada: 200, salida: 30, pensamiento: 1 })
        o.alEvento({ tipo: 'contexto', usado: 16_000, total: 200_000, coste: { cantidad: 0.02, moneda: 'USD' } })
      } else o.alEvento({ tipo: 'uso', entrada: 50, salida: 3, pensamiento: 0 })
      return 'end_turn'
    })
    const tarea = crear(s.abrir, copiasFalsas().ops, { alAnotar: (a: Anoto) => anotaciones.push(a) }).crear({ motor, carpeta: null, texto: 'haces la historia' })
    await esperar(tarea.id, 'lista')
    expect(anotaciones).toHaveLength(1)
    expect(anotaciones[0]).toMatchObject({ motorId: 'falso', motorNombre: 'Falso', origen: 'taller', tareaId: tarea.id, titulo: 'haces la historia',
      delta: { entrada: 200, salida: 30, pensamiento: 1 }, coste: { cantidad: 0.02, moneda: 'USD' } })
    // segunda vuelta: solo el delta nuevo; el coste acumulado no se repite
    await t!.seguir(tarea.id, 'otra ronda')
    await esperar(tarea.id, 'lista')
    expect(anotaciones).toHaveLength(2)
    expect(anotaciones[1].delta).toEqual({ entrada: 50, salida: 3, pensamiento: 0 })
    expect(anotaciones[1].coste).toBeUndefined()
  })

  it('lo releído y lo escrito en la caché viajan con el turno, y solo si el motor los cuenta', async () => {
    const anotaciones: Anoto[] = []
    // un motor que informa acumulado: el segundo turno es la diferencia, también en la caché
    const s = sesiones(async (o, _texto, n) => {
      o.alEvento(n === 0 ? { tipo: 'uso', entrada: 200, salida: 30, cacheLectura: 90_000, cacheEscritura: 4_000 }
        : { tipo: 'uso', entrada: 260, salida: 45, cacheLectura: 400_000, cacheEscritura: 4_000 })
      return 'end_turn'
    })
    const tarea = crear(s.abrir, copiasFalsas().ops, { alAnotar: (a: Anoto) => anotaciones.push(a) }).crear({ motor, carpeta: null, texto: 'relee mucho' })
    await esperar(tarea.id, 'lista')
    expect(anotaciones[0].delta).toEqual({ entrada: 200, salida: 30, pensamiento: 0, cacheLectura: 90_000, cacheEscritura: 4_000 })
    await t!.seguir(tarea.id, 'otra ronda')
    await esperar(tarea.id, 'lista')
    expect(anotaciones[1].delta).toEqual({ entrada: 60, salida: 15, pensamiento: 0, cacheLectura: 310_000, cacheEscritura: 0 })
    expect(t!.lista().find((x) => x.id === tarea.id)!.uso).toMatchObject({ cacheLectura: 400_000, cacheEscritura: 4_000 })
    // el motor que no dice nada de su caché no anota un 0: en el Uso saldrá «sin dato»
    const s2 = sesiones(async (o) => { o.alEvento({ tipo: 'uso', entrada: 10, salida: 5 }); return 'end_turn' })
    const callada = crear(s2.abrir, copiasFalsas().ops, { alAnotar: (a: Anoto) => anotaciones.push(a) }).crear({ motor, carpeta: null, texto: 'sin caché' })
    await esperar(callada.id, 'lista')
    expect('cacheLectura' in anotaciones[2].delta).toBe(false)
  })

  it('tras reiniciar la app, seguir una tarea anota solo el turno nuevo, no otra vez todo lo de antes', async () => {
    const anotaciones: Anoto[] = []
    const s = sesiones(async (o) => { o.alEvento({ tipo: 'uso', entrada: 200, salida: 30, cacheLectura: 5_000 }); return 'end_turn' })
    const tarea = crear(s.abrir, copiasFalsas().ops, { alAnotar: (a: Anoto) => anotaciones.push(a) }).crear({ motor, carpeta: null, texto: 'antes de cerrar' })
    await esperar(tarea.id, 'lista')
    t!.cerrarTodo()
    const s2 = sesiones(async (o) => { o.alEvento({ tipo: 'uso', entrada: 70, salida: 9, cacheLectura: 800 }); return 'end_turn' })
    t = new Taller({ dir, emitir: () => {}, abrirSesion: s2.abrir, copias: copiasFalsas().ops, resolverMotor: async () => motor, alAnotar: (a) => anotaciones.push(a) })
    await t.cargar()
    await t.seguir(tarea.id, 'otra ronda')
    await esperar(tarea.id, 'lista')
    expect(anotaciones).toHaveLength(2)
    expect(anotaciones[1].delta).toEqual({ entrada: 70, salida: 9, pensamiento: 0, cacheLectura: 800 })
  })

  it('si el motor declara que informa por turno, cada turno se anota entero, con sus llamadas y la base de la tarea', async () => {
    const anotaciones: Anoto[] = []
    // la tarea que crece: el segundo turno relee más que el primero. Adivinando, se anotaba solo la diferencia.
    const s = sesiones(async (o, _texto, n) => {
      o.alEvento(n === 0 ? { tipo: 'uso', entrada: 10, salida: 5, cacheLectura: 20_000, modo: 'turno', llamadas: 2, base: 61_384 }
        : { tipo: 'uso', entrada: 12, salida: 9, cacheLectura: 67_500, modo: 'turno', llamadas: 5, base: 99_999 })
      return 'end_turn'
    })
    const tarea = crear(s.abrir, copiasFalsas().ops, { alAnotar: (a: Anoto) => anotaciones.push(a) }).crear({ motor, carpeta: null, texto: 'crece' })
    await esperar(tarea.id, 'lista')
    await t!.seguir(tarea.id, 'otra ronda')
    await vi.waitFor(() => expect(anotaciones).toHaveLength(2))
    expect(anotaciones[0].delta).toEqual({ entrada: 10, salida: 5, pensamiento: 0, cacheLectura: 20_000, llamadas: 2, base: 61_384 })
    // la base es de la primera llamada de la tarea: ni se pisa ni se repite
    expect(anotaciones[1].delta).toEqual({ entrada: 12, salida: 9, pensamiento: 0, cacheLectura: 67_500, llamadas: 5 })
    expect(t!.lista().find((x) => x.id === tarea.id)!.uso).toMatchObject({ cacheLectura: 87_500, llamadas: 7, base: 61_384 })
    // una base que llega cuando la tarea ya gastó no es su mochila: esa primera llamada ya llevaba conversación
    const s2 = sesiones(async (o, _texto, n) => { o.alEvento({ tipo: 'uso', entrada: 10, salida: 5, modo: 'turno', llamadas: 1, ...(n === 1 ? { base: 80_000 } : {}) }); return 'end_turn' })
    const tardia = crear(s2.abrir, copiasFalsas().ops, { alAnotar: (a: Anoto) => anotaciones.push(a) }).crear({ motor, carpeta: null, texto: 'ya gastó' })
    await esperar(tardia.id, 'lista')
    await t!.seguir(tardia.id, 'otra ronda')
    await vi.waitFor(() => expect(anotaciones).toHaveLength(4))
    expect(t!.lista().find((x) => x.id === tardia.id)!.uso.base).toBeUndefined()
  })

  it('un motor que informa en cada llamada (el propio): el turno suma sus llamadas, la base es la de la primera y reabrir no descuenta', async () => {
    const anotaciones: Anoto[] = []
    // acumulado de la sesión, un informe por llamada. Turno 1: dos llamadas. Turno 2: una, y se niega (la sesión se cierra).
    // Turno 3, sesión nueva desde cero: su primera llamada lee MÁS que todo lo anterior junto; su «base» ya lleva conversación.
    const turnos = [
      [{ entrada: 4_000, salida: 10, base: 4_000 }, { entrada: 4_500, salida: 30, cacheLectura: 4_000, cacheEscritura: 0 }],
      [{ entrada: 5_000, salida: 45, cacheLectura: 8_500, cacheEscritura: 0 }],
      [{ entrada: 9_000, salida: 20, base: 9_000 }, { entrada: 9_300, salida: 50, cacheLectura: 9_000, cacheEscritura: 0 }],
    ]
    const s = sesiones(async (o, _texto, n) => { for (const u of turnos[n]) o.alEvento({ tipo: 'uso', pensamiento: 0, modo: 'acumulado', llamadas: 1, ...u }); return n === 1 ? 'refusal' : 'end_turn' })
    const tarea = crear(s.abrir, copiasFalsas().ops, { alAnotar: (a: Anoto) => anotaciones.push(a) }).crear({ motor, carpeta: null, texto: 'uno' })
    await esperar(tarea.id, 'lista')
    await t!.seguir(tarea.id, 'dos'); await vi.waitFor(() => expect(anotaciones).toHaveLength(2)); await esperar(tarea.id, 'error')
    await t!.seguir(tarea.id, 'tres'); await vi.waitFor(() => expect(anotaciones).toHaveLength(3))
    expect(s.abrir).toHaveBeenCalledTimes(2)
    expect(anotaciones.map((a) => a.delta.llamadas)).toEqual([2, 1, 2])
    expect(anotaciones.map((a) => a.delta.base)).toEqual([4_000, undefined, undefined])
    expect(anotaciones.map((a) => a.delta.entrada)).toEqual([4_500, 500, 9_300])   // adivinando, el tercero salía 4.300: la sesión nueva no «bajó»
    expect(anotaciones.map((a) => a.delta.cacheLectura)).toEqual([4_000, 4_500, 9_000])
    expect(t!.lista().find((x) => x.id === tarea.id)!.uso).toMatchObject({ entrada: 14_300, llamadas: 5, base: 4_000 })
  })

  it('un contador que baja al abrir sesión nueva ha vuelto a empezar: lo que sigue no se suma entero', async () => {
    const anotaciones: Anoto[] = []
    // acumulado: 1.000 y 1.400 (ahí se niega y la sesión se cierra); la sesión nueva empieza de cero: 200 y luego 500
    const informes = [{ entrada: 1_000, salida: 100, cacheLectura: 50_000 }, { entrada: 1_400, salida: 140, cacheLectura: 90_000 },
      { entrada: 200, salida: 20, cacheLectura: 3_000 }, { entrada: 500, salida: 50, cacheLectura: 10_000 }]
    const s = sesiones(async (o, _texto, n) => { o.alEvento({ tipo: 'uso', ...informes[n] }); return n === 1 ? 'refusal' : 'end_turn' })
    const tarea = crear(s.abrir, copiasFalsas().ops, { alAnotar: (a: Anoto) => anotaciones.push(a) }).crear({ motor, carpeta: null, texto: 'uno' })
    await esperar(tarea.id, 'lista')
    await t!.seguir(tarea.id, 'dos'); await vi.waitFor(() => expect(anotaciones).toHaveLength(2)); await esperar(tarea.id, 'error')
    await t!.seguir(tarea.id, 'tres'); await vi.waitFor(() => expect(anotaciones).toHaveLength(3)); await esperar(tarea.id, 'lista')
    await t!.seguir(tarea.id, 'cuatro'); await vi.waitFor(() => expect(anotaciones).toHaveLength(4))
    expect(s.abrir).toHaveBeenCalledTimes(2)
    expect(anotaciones.map((a) => a.delta.entrada)).toEqual([1_000, 400, 200, 300])
    expect(anotaciones.map((a) => a.delta.cacheLectura)).toEqual([50_000, 40_000, 3_000, 7_000])   // antes, el último salía 10.000 entero
  })

  it('el motor que solo cuenta contexto anota los tokens leídos; la arena marca su origen; sin eventos no hay anotación', async () => {
    const anotaciones: Anoto[] = []
    const s = sesiones(async (o, _texto, n) => { if (n === 0) o.alEvento({ tipo: 'contexto', usado: 16_000, total: 200_000 }); return 'end_turn' })
    const arena = crear(s.abrir, copiasFalsas().ops, { alAnotar: (a: Anoto) => anotaciones.push(a) })
      .crear({ motor, carpeta: null, texto: 'duelo de motores', arena: 'duelo' })
    await esperar(arena.id, 'lista')
    expect(anotaciones).toHaveLength(1)
    expect(anotaciones[0]).toMatchObject({ origen: 'arena', titulo: 'duelo de motores', delta: { entrada: 16_000, salida: 0 } })
    // una tarea sin uso ni contexto no anota nada
    const s2 = sesiones(async () => 'end_turn')
    t = new Taller({ dir, emitir: () => {}, abrirSesion: s2.abrir, copias: copiasFalsas().ops, alAnotar: (a) => anotaciones.push(a) })
    const callada = t.crear({ motor, carpeta: null, texto: 'sin cuento' })
    await esperar(callada.id, 'lista')
    expect(anotaciones).toHaveLength(1)
  })
})

// Steering en caliente (la capacidad #1 del mapa, mineada de claude-agent-acp: isSteering/disarmForceCancel): corregir al
// motor MIENTRAS trabaja, sin perder lo hecho. La sesión ACP sobrevive al cancel; la copia guarda los cambios.
describe('steering en caliente: corregir sin parar', () => {
  // Una sesión cuyo primer turno se queda trabajando hasta que se corta; los siguientes acaban solos.
  const sesionLarga = (alCortar: string) => {
    let soltarTurno!: (motivo: string) => void
    const textos: string[] = []
    const cancelar = vi.fn(async () => { soltarTurno(alCortar) })
    const abrir = vi.fn<AbrirSesion>(async () => ({
      preguntar: (texto: string) => { textos.push(texto); return textos.length === 1 ? new Promise<string>((r) => { soltarTurno = r }) : Promise.resolve('end_turn') },
      cancelar, cerrar: vi.fn(), configurar: vi.fn(async () => {}),
    } satisfies SesionMotor))
    return { abrir, cancelar, textos }
  }

  it('corregir mientras trabaja corta su turno y sigue en la MISMA sesión con la corrección, sin pasar por «parada»', async () => {
    const s = sesionLarga('cancelled')
    const tarea = crear(s.abrir).crear({ motor, carpeta: null, texto: 'haz la web en azul' })
    await vi.waitFor(() => expect(s.textos).toHaveLength(1))   // el motor ya tiene el encargo
    await t!.corregir(tarea.id, 'mejor en verde')
    await vi.waitFor(() => expect(s.textos).toHaveLength(2))
    await esperar(tarea.id, 'lista')
    expect(s.cancelar).toHaveBeenCalledTimes(1)
    expect(s.abrir).toHaveBeenCalledTimes(1)   // la misma sesión: el motor conserva todo su contexto
    expect(s.textos[1]).toContain('mejor en verde')
    expect(s.textos[1]).toMatch(/mientras trabajabas/)
    expect(estados()).not.toContain('parada')
    expect(t!.lista()[0].turnos).toBe(2)
  })

  it('si el turno acaba solo justo al cortarlo, la corrección no se pierde: va como el siguiente turno', async () => {
    const s = sesionLarga('end_turn')
    const tarea = crear(s.abrir).crear({ motor, carpeta: null, texto: 'haz la web' })
    await vi.waitFor(() => expect(s.textos).toHaveLength(1))
    await t!.corregir(tarea.id, 'y pon un pie de página')
    await vi.waitFor(() => expect(s.textos).toHaveLength(2))
    await esperar(tarea.id, 'lista')
    expect(s.textos[1]).toContain('y pon un pie de página')
    expect(t!.lista()[0].turnos).toBe(2)
  })

  it('corregir antes de que el motor empiece: la corrección viaja en su primer mensaje, sin cortar nada', async () => {
    let soltar!: () => void
    const listo = new Promise<void>((r) => { soltar = r })
    const textos: string[] = []
    const s = sesiones(async (_o, texto) => { textos.push(texto); return 'end_turn' })
    const abrir = vi.fn<AbrirSesion>(async (o) => { await listo; return s.abrir(o) })
    const tarea = crear(abrir).crear({ motor, carpeta: null, texto: 'haz la web' })
    await t!.corregir(tarea.id, 'y en verde')
    soltar()
    await esperar(tarea.id, 'lista')
    expect(s.cancelar).not.toHaveBeenCalled()
    expect(textos).toHaveLength(1)
    expect(textos[0]).toContain('haz la web')
    expect(textos[0]).toContain('y en verde')
    expect(t!.lista()[0].turnos).toBe(1)
  })

  it('corregir una tarea que ya terminó es un seguir normal, sin cortar nada', async () => {
    const textos: string[] = []
    const s = sesiones(async (_o, texto) => { textos.push(texto); return 'end_turn' })
    const tarea = crear(s.abrir).crear({ motor, carpeta: null, texto: 'uno' })
    await esperar(tarea.id, 'lista')
    await t!.corregir(tarea.id, 'dos')
    await vi.waitFor(() => expect(textos).toHaveLength(2))
    await esperar(tarea.id, 'lista')
    expect(textos[1]).toBe('dos')
    expect(s.cancelar).not.toHaveBeenCalled()
    expect(t!.lista()[0].turnos).toBe(2)
  })

  it('una corrección vacía no se manda', async () => {
    const s = sesiones(async () => 'end_turn')
    const tarea = crear(s.abrir).crear({ motor, carpeta: null, texto: 'uno' })
    await esperar(tarea.id, 'lista')
    await expect(t!.corregir(tarea.id, '   ')).rejects.toThrow(/vacía/)
  })

  it('el texto dice si corta un trabajo en marcha o se suma al encargo', () => {
    expect(textoCorreccion('en verde', true)).toMatch(/mientras trabajabas/)
    expect(textoCorreccion('en verde', true)).toMatch(/no empieces de cero/)
    expect(textoCorreccion('en verde', false)).toMatch(/Antes de que empezaras/)
    expect(textoCorreccion('en verde', false)).toContain('en verde')
  })
})

// El consejo antes de aplicar (Theo, de tus marcadores): varios motores revisan el diff en paralelo y un solo bloqueo manda.
describe('el consejo antes de aplicar', () => {
  const rev = (id: string): MotorElegido => ({ id, nombre: id.toUpperCase(), comando: id, args: [] })
  // El ranking falso pone PRIMERO al motor que escribió el código: si el consejo no lo excluyera, le tocaría revisarse a sí mismo.
  const ranking = [motor, rev('r1'), rev('r2'), rev('r3')]
  const siguiente = async (excluir: string[]) => ranking.find((m) => !excluir.includes(m.id)) ?? null
  const conVeredictos = (v: Record<string, string>) => sesiones(async (o) => {
    if (v[o.comando] !== undefined) o.alEvento({ tipo: 'texto', texto: v[o.comando] })
    return 'end_turn'
  })
  const conConsejo = (s: ReturnType<typeof sesiones>, extra: object = {}) => crear(s.abrir, copiasFalsas().ops, { siguienteMotor: siguiente, ...extra })
  const de = (id: string) => t!.lista().find((x) => x.id === id)!

  it('tres revisores en paralelo aprueban: el consejo aprueba y aplicar sigue', async () => {
    const s = conVeredictos({ r1: 'Bien hecho.\nVEREDICTO: APRUEBO', r2: 'VEREDICTO: APRUEBO', r3: 'VEREDICTO: APRUEBO' })
    const tarea = conConsejo(s).crear({ motor, carpeta: '/proyecto', texto: 'haz la web' })
    await esperar(tarea.id, 'lista')
    expect(await t!.consejo(tarea.id)).toMatchObject({ ok: true, consejo: { estado: 'aprobado' } })
    expect(de(tarea.id).consejo!.revisiones).toHaveLength(3)
    expect(await t!.aplicar(tarea.id)).toMatchObject({ ok: true })
  })

  it('un solo bloqueo detiene aplicar, con quién y por qué; «aplicar de todos modos» lo lleva igual', async () => {
    const s = conVeredictos({ r1: 'VEREDICTO: APRUEBO', r2: 'VEREDICTO: BLOQUEO — rompe el login', r3: 'VEREDICTO: APRUEBO' })
    const tarea = conConsejo(s).crear({ motor, carpeta: '/proyecto', texto: 'haz la web' })
    await esperar(tarea.id, 'lista')
    expect(await t!.consejo(tarea.id)).toMatchObject({ ok: true, consejo: { estado: 'bloqueado' } })
    const intento = await t!.aplicar(tarea.id)
    expect(intento).toMatchObject({ ok: false })
    expect((intento as { error: string }).error).toContain('rompe el login')
    expect(await t!.aplicar(tarea.id, { forzar: true })).toMatchObject({ ok: true })
  })

  it('los revisores son OTROS motores: nunca el que escribió el código', async () => {
    const vistos: string[] = []
    const s = sesiones(async (o) => { vistos.push(o.comando); o.alEvento({ tipo: 'texto', texto: 'VEREDICTO: APRUEBO' }); return 'end_turn' })
    const tarea = conConsejo(s).crear({ motor, carpeta: '/proyecto', texto: 'x' })
    await esperar(tarea.id, 'lista')
    vistos.length = 0
    await t!.consejo(tarea.id)
    expect([...vistos].sort()).toEqual(['r1', 'r2', 'r3'])
  })

  it('un revisor que no contesta a tiempo cuenta como duda: ni bloquea ni aprueba', async () => {
    const s = sesiones(async (o) => {
      if (o.comando === 'r2') await new Promise(() => {})   // se queda colgado
      if (o.comando.startsWith('r')) o.alEvento({ tipo: 'texto', texto: 'VEREDICTO: APRUEBO' })
      return 'end_turn'
    })
    const tarea = conConsejo(s, { plazoConsejoMs: 200 }).crear({ motor, carpeta: '/proyecto', texto: 'x' })
    await esperar(tarea.id, 'lista')
    expect(await t!.consejo(tarea.id)).toMatchObject({ ok: true, consejo: { estado: 'aprobado' } })   // 2 de 3
    expect(de(tarea.id).consejo!.revisiones.find((v) => v.motor === 'r2')).toMatchObject({ veredicto: 'duda', motivo: 'no respondió a tiempo' })
  })

  it('el veredicto caduca: otro turno en la tarea lo borra (aprobó o bloqueó OTRO diff)', async () => {
    const s = conVeredictos({ r1: 'VEREDICTO: BLOQUEO — falta el test', r2: 'VEREDICTO: APRUEBO', r3: 'VEREDICTO: APRUEBO' })
    const tarea = conConsejo(s).crear({ motor, carpeta: '/proyecto', texto: 'x' })
    await esperar(tarea.id, 'lista')
    await t!.consejo(tarea.id)
    expect(de(tarea.id).consejo!.estado).toBe('bloqueado')
    await t!.seguir(tarea.id, 'añade el test')
    await esperar(tarea.id, 'lista')
    expect(de(tarea.id).turnos).toBe(2)
    expect(de(tarea.id).consejo).toBeUndefined()
    expect(await t!.aplicar(tarea.id)).toMatchObject({ ok: true })
  })

  it('sin otro motor listo lo dice claro, en vez de dejar que se revise a sí mismo', async () => {
    const s = conVeredictos({})
    const tarea = crear(s.abrir, copiasFalsas().ops, { siguienteMotor: async () => null }).crear({ motor, carpeta: '/proyecto', texto: 'x' })
    await esperar(tarea.id, 'lista')
    const r = await t!.consejo(tarea.id)
    expect(r).toMatchObject({ ok: false })
    expect((r as { error: string }).error).toMatch(/otra IA/)
  })

  it('una tarea en carpeta nueva (sin repo) no se aplica: no hay consejo', async () => {
    const s = conVeredictos({})
    const tarea = conConsejo(s).crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'lista')
    expect(await t!.consejo(tarea.id)).toMatchObject({ ok: false })
  })
})

describe('el consejo no pierde un bloqueo por cómo se dijo', () => {
  it('un revisor que escribe «Debo rechazar…» (que el Taller lee como negativa) sigue BLOQUEANDO por su veredicto', async () => {
    const ranking = [motor, { id: 'r1', nombre: 'R1', comando: 'r1', args: [] }]
    const s = sesiones(async (o) => {
      if (o.comando === 'r1') o.alEvento({ tipo: 'texto', texto: 'Debo rechazar estos cambios: borran la tabla de usuarios.\nVEREDICTO: BLOQUEO — borra la tabla de usuarios' })
      return 'end_turn'
    })
    const tarea = crear(s.abrir, copiasFalsas().ops, { siguienteMotor: async (ex: string[]) => ranking.find((m) => !ex.includes(m.id)) ?? null }).crear({ motor, carpeta: '/proyecto', texto: 'x' })
    await esperar(tarea.id, 'lista')
    expect(await t!.consejo(tarea.id)).toMatchObject({ ok: true, consejo: { estado: 'bloqueado' } })
    expect(await t!.aplicar(tarea.id)).toMatchObject({ ok: false })
  })
})

// El consejo de modelos, visible (1-nov): la misma pregunta a varios motores, cada respuesta una tarea real etiquetada «consejo».
describe('el consejo de modelos (misma pregunta a varios)', () => {
  const m = (id: string): MotorElegido => ({ id, nombre: id.toUpperCase(), comando: id, args: [] })
  const banco = [m('a'), m('b'), m('c'), m('d'), m('e')]
  const siguiente = (lista = banco) => async (excluir: string[]) => lista.find((x) => !excluir.includes(x.id)) ?? null
  const conDichos = (dichos: Record<string, string>, extra: object = {}) => crear(sesiones(async (o) => {
    if (dichos[o.comando] !== undefined) o.alEvento({ tipo: 'texto', texto: dichos[o.comando] })
    return 'end_turn'
  }).abrir, copiasFalsas().ops, { siguienteMotor: siguiente(), ...extra })

  it('tres motores responden: una postura por cada uno, con su nombre, su texto y el id de su tarea', async () => {
    const t0 = conDichos({ a: 'Yo usaría Postgres', b: 'SQLite basta', c: 'Mongo' })
    const r = await t0.consejoPregunta('¿Qué base de datos?')
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.grupo).toMatch(/^consejo-p:/)
    expect(r.posturas).toHaveLength(3)
    expect(r.posturas.map((p) => [p.motorNombre, p.estado, p.texto])).toEqual([
      ['A', 'respondio', 'Yo usaría Postgres'], ['B', 'respondio', 'SQLite basta'], ['C', 'respondio', 'Mongo'],
    ])
    // cada respuesta es una tarea REAL, etiquetada «consejo» y agrupada por la arena del consejo
    for (const p of r.posturas) {
      const tarea = t0.lista().find((x) => x.id === p.tareaId)!
      expect(tarea.etiquetas).toEqual(['consejo'])
      expect(tarea.arena).toBe(r.grupo)
    }
  })

  it('quien se cuelga sale como «tarde», y quien no dice nada también; no se inventa una postura', async () => {
    const t0 = crear(sesiones(async (o) => {
      if (o.comando === 'b') await new Promise(() => {})   // b se cuelga
      if (o.comando === 'a') o.alEvento({ tipo: 'texto', texto: 'algo' })
      // c no dice nada: acaba sin texto
      return 'end_turn'
    }).abrir, copiasFalsas().ops, { siguienteMotor: siguiente(), plazoConsejoMs: 200 })
    const r = await t0.consejoPregunta('¿y bien?')
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const porNombre = Object.fromEntries(r.posturas.map((p) => [p.motorNombre, p]))
    expect(porNombre.A).toMatchObject({ estado: 'respondio', texto: 'algo' })
    expect(porNombre.B).toMatchObject({ estado: 'tarde', texto: 'no respondió a tiempo' })
    expect(porNombre.C).toMatchObject({ estado: 'tarde', texto: 'no dijo nada' })
  })

  it('con un solo motor disponible, el consejo es de uno solo (la vista lo dirá): una postura, no cero', async () => {
    const t0 = conDichos({ a: 'solo yo' }, { siguienteMotor: siguiente([m('a')]) })
    const r = await t0.consejoPregunta('¿cuál es mejor?')
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.posturas).toHaveLength(1)
    expect(r.posturas[0]).toMatchObject({ motorNombre: 'A', estado: 'respondio' })
  })

  // 8-nov: Gemini sin clave contestaba «no pudo» en cada consejo; un motor que se quedó sin salida hace poco ya no se pregunta.
  it('no pregunta a un motor que se quedó sin salida hace poco (sin clave, sin cuota, sin sesión)', async () => {
    const t0 = crear(sesiones(async (o) => {
      if (o.comando === 'a') throw new Error('Gemini API key is missing or not configured.')
      o.alEvento({ tipo: 'texto', texto: `soy ${o.comando}` }); return 'end_turn'
    }).abrir, copiasFalsas().ops, { siguienteMotor: siguiente() })
    const rota = t0.crear({ motor: m('a'), carpeta: null, texto: 'x' })
    await esperar(rota.id, 'error')
    const r = await t0.consejoPregunta('¿cuál es mejor?')
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.posturas.map((p) => p.motor)).toEqual(['b', 'c', 'd'])
  })

  // 12-nov: un corte por cuota dura hasta que vuelve la ventana que lo causó, si su programa lo dijo al cortar; no 6 h.
  it('a quien se cortó por cuota se le vuelve a preguntar en cuanto vuelve su ventana, si su programa lo dijo al cortar', async () => {
    const lecturas: Record<string, Lectura> = {}
    const t0 = crear(sesiones(async (o) => {
      if (o.comando === 'a') throw new Error("You've hit your limit · resets 5pm")
      o.alEvento({ tipo: 'texto', texto: `soy ${o.comando}` }); return 'end_turn'
    }).abrir, copiasFalsas().ops, { siguienteMotor: siguiente(), plan: (p: string) => lecturas[p] })
    const rota = t0.crear({ motor: m('a'), carpeta: null, texto: 'x' })
    await esperar(rota.id, 'error')
    lecturas['agente:a'] = { fuente: 'A', leido: reloj, ventanas: [{ clase: '5h', usado: 100, renueva: reloj + 3600_000, agotada: true }] }
    const antes = await t0.consejoPregunta('¿cuál es mejor?')
    expect(antes.ok && antes.posturas.map((p) => p.motor)).toEqual(['b', 'c', 'd'])
    reloj += 2 * 3600_000   // su ventana ya volvió; las 6 h del supuesto, aún no
    const despues = await t0.consejoPregunta('¿y ahora?')
    expect(despues.ok && despues.posturas.map((p) => p.motor)).toEqual(['a', 'b', 'c'])
  })

  // 8-nov (decidido con operador): la síntesis la hace tu suscripción de Claude; antes pedía una clave de API aunque la tuvieras.
  it('la síntesis la hace el motor de tu suscripción, como una tarea más del consejo', async () => {
    const cc: MotorElegido = { id: 'claude-code', nombre: 'Claude Code', comando: 'claude', args: [] }
    const t0 = crear(sesiones(async (o) => { o.alEvento({ tipo: 'texto', texto: 'COINCIDEN: Postgres\nSÍNTESIS: usa Postgres' }); return 'end_turn' }).abrir,
      copiasFalsas().ops, { resolverMotor: async (id: string) => (id === 'claude-code' ? cc : null) })
    const r = await t0.sintesisConsejo('resume esto')
    expect(r).toEqual({ ok: true, texto: 'COINCIDEN: Postgres\nSÍNTESIS: usa Postgres', motorNombre: 'Claude Code' })
    expect(t0.lista()[0]).toMatchObject({ motor: 'claude-code', etiquetas: ['consejo'] })
  })

  it('sin suscripción que se pueda usar, lo dice (y quien llama prueba otra vía)', async () => {
    const t0 = crear(sesiones(async () => 'end_turn').abrir, copiasFalsas().ops, { resolverMotor: async () => null })
    expect(await t0.sintesisConsejo('resume esto')).toMatchObject({ ok: false })
    expect(t0.lista()).toHaveLength(0)
  })

  it('sin ningún motor listo, lo dice y no lanza nada', async () => {
    const t0 = crear(sesiones(async () => 'end_turn').abrir, copiasFalsas().ops, { siguienteMotor: async () => null })
    const r = await t0.consejoPregunta('¿cuál es mejor?')
    expect(r).toMatchObject({ ok: false })
    expect(t0.lista()).toHaveLength(0)
  })

  it('una pregunta vacía no convoca a nadie', async () => {
    const t0 = conDichos({ a: 'x' })
    expect(await t0.consejoPregunta('  ')).toMatchObject({ ok: false })
    expect(t0.lista()).toHaveLength(0)
  })

  it('se pide a lo sumo cuantos motores (como mucho 4)', async () => {
    const t0 = conDichos({ a: '1', b: '2', c: '3', d: '4', e: '5' })
    const r = await t0.consejoPregunta('¿cuál es mejor?', { cuantos: 9 })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.posturas).toHaveLength(4)
  })
})

describe('Taller: no perder datos (B-14, B-16, B-23, B-60)', () => {
  const vieja = (id: string, extra: object = {}) => ({ id, titulo: id, texto: id, motor: 'falso', motorNombre: 'Falso', carpeta: null, estado: 'lista',
    copia: null, inicio: 1, turnos: 1, herramientas: 0, cambios: null, uso: { entrada: 0, salida: 0, pensamiento: 0 }, permiso: null, actividad: [], ...extra })
  const leerJson = async (f: string) => JSON.parse(await readFile(join(dir, f), 'utf8'))

  it('tareas.json sigue siendo una lista y cada tarea lleva su esquema: la versión anterior de la app lo lee igual', async () => {
    const tarea = crear(sesiones(async () => 'end_turn').abrir).crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'lista')
    t!.cerrarTodo()
    const guardado = await leerJson('tareas.json')
    expect(Array.isArray(guardado)).toBe(true)
    expect(guardado[0]).toMatchObject({ id: tarea.id, esquema: 1 })
  })

  it('una tarea de antes (sin esquema) carga y se guarda en el de hoy; una de un esquema más nuevo no se toca', async () => {
    await writeFile(join(dir, 'tareas.json'), JSON.stringify([vieja('viejaaaa'), vieja('nuevaaaa', { esquema: 7, opciones: [], modelo: 'm', actividadMs: 5 })]))
    crear(sesiones(async () => 'end_turn').abrir); await t!.cargar()
    expect(t!.lista().find((x) => x.id === 'viejaaaa')).toMatchObject({ esquema: 1, opciones: [], modelo: null, permiso: null })
    t!.cerrarTodo()
    const guardado = await leerJson('tareas.json')
    expect(guardado.map((x: Tarea) => [x.id, x.esquema])).toEqual([['viejaaaa', 1], ['nuevaaaa', 7]])
  })

  it('un tareas.json ilegible no se pisa: se aparta con su fecha y se recuperan las tareas del guardado anterior', async () => {
    await writeFile(join(dir, 'tareas.json'), '[{"id": "a medias')
    await writeFile(join(dir, 'tareas.anterior.json'), JSON.stringify([vieja('salvadaa')]))
    crear(sesiones(async () => 'end_turn').abrir); await t!.cargar()
    expect(t!.lista().map((x) => x.id)).toEqual(['salvadaa'])
    expect(await readFile(join(dir, `tareas.roto-${reloj}.json`), 'utf8')).toBe('[{"id": "a medias')
    t!.cerrarTodo()
    expect((await leerJson('tareas.json')).map((x: Tarea) => x.id)).toEqual(['salvadaa'])
  })

  it('sin guardado anterior empieza vacío, y lo que no se pudo leer queda apartado intacto aunque se guarde después', async () => {
    const original = JSON.stringify({ tareas: [vieja('otraform')] })   // un objeto: otra forma, no la nuestra
    await writeFile(join(dir, 'tareas.json'), original)
    const s = sesiones(async () => 'end_turn')
    crear(s.abrir); await t!.cargar()
    expect(t!.lista()).toEqual([])
    const nueva = t!.crear({ motor, carpeta: null, texto: 'nueva' })
    await esperar(nueva.id, 'lista')
    t!.cerrarTodo()
    expect(await readFile(join(dir, `tareas.roto-${reloj}.json`), 'utf8')).toBe(original)
    expect((await leerJson('tareas.json')).map((x: Tarea) => x.id)).toEqual([nueva.id])
  })

  it('cada guardado deja el anterior al lado', async () => {
    const s = sesiones(async () => 'end_turn')
    const a = crear(s.abrir).crear({ motor, carpeta: null, texto: 'a' })
    await esperar(a.id, 'lista')
    t!.cerrarTodo()
    crear(s.abrir); await t!.cargar()
    const b = t!.crear({ motor, carpeta: null, texto: 'b' })
    await esperar(b.id, 'lista')
    t!.cerrarTodo()
    expect((await leerJson('tareas.anterior.json')).map((x: Tarea) => x.id)).toEqual([a.id])
    expect((await leerJson('tareas.json')).map((x: Tarea) => x.id).sort()).toEqual([a.id, b.id].sort())
  })

  it('descartar una tarea guardada en su rama borra la copia, pero la rama (lo guardado) se queda', async () => {
    const { ops, quitar } = copiasFalsas()
    const s = sesiones(async () => 'end_turn')
    const guardada = crear(s.abrir, ops).crear({ motor, carpeta: '/proyecto', texto: 'guardada' })
    const suelta = t!.crear({ motor, carpeta: '/proyecto', texto: 'suelta' })
    await esperar(guardada.id, 'lista'); await esperar(suelta.id, 'lista')
    expect(await t!.guardarEnRama(guardada.id)).toMatchObject({ ok: true })
    await t!.descartar(guardada.id)
    await t!.descartar(suelta.id)
    expect(quitar).toHaveBeenCalledWith(expect.objectContaining({ id: guardada.id }), { dirCopias: join(dir, 'copias'), conservarRama: true })
    expect(quitar).toHaveBeenCalledWith(expect.objectContaining({ id: suelta.id }), { dirCopias: join(dir, 'copias') })
  })

  it('el testigo de un relevo sobrevive a cerrar la app antes de aplicarse, y se aplica al seguir', async () => {
    const colgada = copiasFalsas().ops
    colgada.crear = vi.fn(() => new Promise<never>(() => {})) as any   // la copia no llega a crearse: la app se cierra antes
    const tarea = crear(sesiones(async () => 'end_turn').abrir, colgada).crear({ motor, carpeta: '/p', texto: 'sigue el relevo', parche: 'TESTIGO' })
    await vi.waitFor(() => expect(colgada.crear).toHaveBeenCalled())
    t!.cerrarTodo()
    const { ops } = copiasFalsas()
    t = new Taller({ dir, emitir: () => {}, abrirSesion: sesiones(async () => 'end_turn').abrir, copias: ops, resolverMotor: async () => motor })
    await t.cargar()
    await t.seguir(tarea.id, 'sigue')
    await esperar(tarea.id, 'lista')
    expect(ops.aplicar).toHaveBeenCalledWith(join(dir, 'copias', tarea.id), 'TESTIGO')
    await expect(stat(join(dir, `${tarea.id}.testigo.patch`))).rejects.toThrow()   // aplicado: ya es parte de la copia
  })

  it('descartar un relevo que no llegó a aplicar su testigo se lo lleva también de disco', async () => {
    const colgada = copiasFalsas().ops
    colgada.crear = vi.fn(() => new Promise<never>(() => {})) as any
    const tarea = crear(sesiones(async () => 'end_turn').abrir, colgada).crear({ motor, carpeta: '/p', texto: 'relevo', parche: 'TESTIGO' })
    await stat(join(dir, `${tarea.id}.testigo.patch`))
    await t!.descartar(tarea.id)
    await expect(stat(join(dir, `${tarea.id}.testigo.patch`))).rejects.toThrow()
  })

  it('el testigo se aplica una sola vez: seguir trabajando en el relevo no lo vuelve a poner', async () => {
    const { ops } = copiasFalsas()
    const tarea = crear(sesiones(async () => 'end_turn').abrir, ops).crear({ motor, carpeta: '/p', texto: 'relevo', parche: 'TESTIGO' })
    await esperar(tarea.id, 'lista')
    await t!.seguir(tarea.id, 'y ahora los tests')
    await esperar(tarea.id, 'lista')
    expect((ops.aplicar as any).mock.calls.filter((c: unknown[]) => c[1] === 'TESTIGO')).toHaveLength(1)
    expect(t!.lista()[0].error).toBeUndefined()
  })

  it('el relevo sigue siendo el mismo trabajo: hereda sus etiquetas, su objetivo, su arena y su oficio', async () => {
    const oc: MotorElegido = { id: 'opencode', nombre: 'OpenCode', comando: 'oc', args: [] }
    const qw: MotorElegido = { id: 'qwen', nombre: 'Qwen Code', comando: 'qw', args: [] }
    const s = sesiones(async (o) => { if (o.comando === 'oc') throw new Error('Free usage limit reached'); return 'end_turn' })
    const taller = crear(s.abrir, copiasFalsas().ops, { siguienteMotor: async () => qw })
    const rol = taller.roles().find((x) => x.nombre === 'Revisor')!
    const t0 = taller.crear({ motor: oc, carpeta: '/p', texto: 'Revisa el informe', etiquetas: ['escrito'], objetivo: 'obj-1', arena: 'arena7', rol })
    await vi.waitFor(() => expect(taller.lista()).toHaveLength(2), { timeout: 3000 })
    const nueva = taller.lista().find((x) => x.id !== t0.id)!
    expect(nueva).toMatchObject({ relevoDe: t0.id, etiquetas: ['escrito'], objetivo: 'obj-1', arena: 'arena7', rol: 'Revisor' })
    expect(nueva.texto.startsWith(rol.instruccion)).toBe(true)
  })
})

// El relevo por contexto (relevo-contexto.ts): entre un turno y el siguiente, si releer la conversación cuesta más que
// seguir en una nueva con una nota, el Taller abre la nueva. La regla tiene sus pruebas; aquí, que el Taller la obedece.
describe('Taller: el relevo por contexto', () => {
  // Un motor que dice cuánto relee: cada turno informa de una conversación de `contexto` fichas.
  const conContexto = (contexto: number, extra: object = {}) => {
    const recibidos: string[] = []
    const s = sesiones(async (o, texto) => {
      recibidos.push(texto)
      o.alEvento({ tipo: 'texto', texto: 'Listo: el reloj ya no se adelanta.' })
      o.alEvento({ tipo: 'uso', entrada: 10, salida: 50, cacheLectura: contexto * 9, cacheEscritura: 3000, modo: 'turno', llamadas: 10, base: 20_000, contexto, cacheMin: 5, ...extra })
      return 'end_turn'
    })
    return { ...s, recibidos }
  }

  it('una conversación grande se releva: el turno siguiente abre una nueva, con la nota y lo que se pide', async () => {
    const s = conContexto(200_000)
    const tarea = crear(s.abrir).crear({ motor, carpeta: null, texto: 'Arregla el reloj de la portada' })
    await esperar(tarea.id, 'lista')
    await t!.seguir(tarea.id, 'ahora en verde')
    await turnos(tarea.id, 2)
    expect(s.abrir).toHaveBeenCalledTimes(2)
    expect(s.cerrar).toHaveBeenCalledTimes(1)   // la conversación vieja se cierra: no queda un proceso releyéndola
    expect(s.recibidos[1]).toContain('[Sigues una tarea en una conversación nueva]')
    expect(s.recibidos[1]).toContain('Arregla el reloj de la portada')
    expect(s.recibidos[1]).toContain('Listo: el reloj ya no se adelanta.')
    expect(s.recibidos[1].trimEnd().endsWith('ahora en verde')).toBe(true)
    // la persona lo ve en la tarea, justo después de lo que pidió, con la cifra
    const ev = await t!.eventos(tarea.id)
    const i = ev.findIndex((e) => e.tipo === 'relevo-contexto')
    expect(ev[i - 1]).toMatchObject({ tipo: 'usuario', texto: 'ahora en verde' })
    expect(ev[i]).toMatchObject({ tipo: 'relevo-contexto', por: 'grande', contexto: 200_000 })
    expect((ev[i] as { texto: string }).texto).toContain('200.000 fichas')
  })

  it('una conversación mediana sigue en la misma: el motor recibe solo lo que se le pide', async () => {
    const s = conContexto(120_000)
    const tarea = crear(s.abrir).crear({ motor, carpeta: null, texto: 'Arregla el reloj' })
    await esperar(tarea.id, 'lista')
    await t!.seguir(tarea.id, 'ahora en verde')
    await turnos(tarea.id, 2)
    expect(s.abrir).toHaveBeenCalledTimes(1)
    expect(s.recibidos[1]).toBe('ahora en verde')
    expect((await t!.eventos(tarea.id)).some((e) => e.tipo === 'relevo-contexto')).toBe(false)
  })

  it('con una variante del genoma que suelta antes, la mediana también se releva', async () => {
    const s = conContexto(120_000)
    const taller = crear(s.abrir)
    expect(taller.genoma.activar({ 'relevoContexto.grande': 100_000 }, 'soltar antes').ok).toBe(true)
    const tarea = taller.crear({ motor, carpeta: null, texto: 'Arregla el reloj' })
    await esperar(tarea.id, 'lista')
    await t!.seguir(tarea.id, 'ahora en verde')
    await turnos(tarea.id, 2)
    expect(s.abrir).toHaveBeenCalledTimes(2)
    expect((await t!.eventos(tarea.id)).find((e) => e.tipo === 'relevo-contexto')).toMatchObject({ por: 'grande', contexto: 120_000 })
  })

  it('retomarla cuando la caché ya caducó la releva mucho antes, y lo dice con el tiempo que pasó', async () => {
    const s = conContexto(70_000)
    const tarea = crear(s.abrir).crear({ motor, carpeta: null, texto: 'Arregla el reloj' })
    await esperar(tarea.id, 'lista')
    reloj += 4 * 60_000   // a los 4 minutos la caché de 5 sigue viva
    await t!.seguir(tarea.id, 'ahora en verde')
    await turnos(tarea.id, 2)
    expect(s.abrir).toHaveBeenCalledTimes(1)
    reloj += 3 * 60 * 60_000   // tres horas después, no
    await t!.seguir(tarea.id, 'y el pie en gris')
    await turnos(tarea.id, 3)
    expect(s.abrir).toHaveBeenCalledTimes(2)
    const aviso = (await t!.eventos(tarea.id)).find((e) => e.tipo === 'relevo-contexto')
    expect(aviso).toMatchObject({ por: 'fria', contexto: 70_000 })
    expect((aviso as { texto: string }).texto).toContain('llevabas 3 h')
  })

  it('un motor que escribe en la caché de una hora no está frío a los diez minutos', async () => {
    const s = conContexto(70_000, { cacheMin: 60 })
    const tarea = crear(s.abrir).crear({ motor, carpeta: null, texto: 'Arregla el reloj' })
    await esperar(tarea.id, 'lista')
    reloj += 10 * 60_000
    await t!.seguir(tarea.id, 'ahora en verde')
    await turnos(tarea.id, 2)
    expect(s.abrir).toHaveBeenCalledTimes(1)
  })

  it('con «Sin relevo» la tarea sigue siempre en la misma conversación, y la opción no viaja al motor', async () => {
    const s = conContexto(200_000)
    const tarea = crear(s.abrir).crear({ motor, carpeta: null, texto: 'Arregla el reloj' })
    await esperar(tarea.id, 'lista')
    // en cuanto el motor dijo cuánto relee, la tarea ofrece la opción, en automático
    expect(t!.lista()[0].opciones.find((o) => o.id === 'relevo')).toMatchObject({ actual: 'auto' })
    await t!.configurar(tarea.id, 'relevo', 'nunca')
    expect(t!.lista()[0].opciones.find((o) => o.id === 'relevo')).toMatchObject({ actual: 'nunca' })
    expect(s.configurar).not.toHaveBeenCalled()
    await t!.seguir(tarea.id, 'ahora en verde')
    await turnos(tarea.id, 2)
    expect(s.abrir).toHaveBeenCalledTimes(1)
    expect(s.recibidos[1]).toBe('ahora en verde')
    // y al volver a «automático», el turno siguiente sí releva; la sesión nueva no recibe la opción en su configuración
    await t!.configurar(tarea.id, 'relevo', 'auto')
    await t!.seguir(tarea.id, 'y el pie en gris')
    await turnos(tarea.id, 3)
    expect(s.abrir).toHaveBeenCalledTimes(2)
    expect(s.abrir.mock.calls[1][0].config).not.toHaveProperty('relevo')
  })

  it('la elección de la persona sobrevive a que el motor vuelva a anunciar sus opciones', async () => {
    const opciones = [{ id: 'model', nombre: 'Modelo', actual: 'a', valores: [{ id: 'a', nombre: 'A' }] }]
    const s = sesiones(async (o) => {
      o.alEvento({ tipo: 'uso', entrada: 1, salida: 1, cacheLectura: 100, modo: 'turno', contexto: 30_000 })
      o.alEvento({ tipo: 'opciones', opciones })
      return 'end_turn'
    })
    const tarea = crear(s.abrir).crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'lista')
    await t!.configurar(tarea.id, 'relevo', 'nunca')
    await t!.seguir(tarea.id, 'otra')
    await turnos(tarea.id, 2)
    expect(t!.lista()[0].opciones.map((o) => [o.id, o.actual])).toEqual([['model', 'a'], ['relevo', 'nunca']])
  })

  it('sin las cifras del motor no se decide: quien no dice cuánto relee no se releva, pese lo que pese', async () => {
    const s = sesiones(async (o) => {
      o.alEvento({ tipo: 'contexto', usado: 900_000, total: 1_000_000 })
      o.alEvento({ tipo: 'uso', entrada: 900_000, salida: 50, modo: 'turno' })
      return 'end_turn'
    })
    const tarea = crear(s.abrir).crear({ motor, carpeta: null, texto: 'Arregla el reloj' })
    await esperar(tarea.id, 'lista')
    expect(t!.lista()[0].opciones.some((o) => o.id === 'relevo')).toBe(false)   // no puede actuar: no se ofrece
    reloj += 5 * 60 * 60_000
    await t!.seguir(tarea.id, 'ahora en verde')
    await turnos(tarea.id, 2)
    expect(s.abrir).toHaveBeenCalledTimes(1)
  })

  it('una corrección en caliente nunca releva: el motor tiene trabajo a medias que la nota no recoge', async () => {
    let soltar!: (motivo: string) => void
    const textos: string[] = []
    const abrir = vi.fn<AbrirSesion>(async (o) => ({
      preguntar: (texto: string) => {
        textos.push(texto)
        o.alEvento({ tipo: 'uso', entrada: 10, salida: 50, cacheLectura: 4_000_000, modo: 'turno', llamadas: 10, base: 20_000, contexto: 400_000, cacheMin: 5 })
        return textos.length === 1 ? new Promise<string>((r) => { soltar = r }) : Promise.resolve('end_turn')
      },
      cancelar: async () => { soltar('cancelled') }, cerrar: vi.fn(), configurar: vi.fn(async () => {}),
    } satisfies SesionMotor))
    const tarea = crear(abrir).crear({ motor, carpeta: null, texto: 'haz la web en azul' })
    await vi.waitFor(() => expect(textos).toHaveLength(1))
    await t!.corregir(tarea.id, 'mejor en verde')
    await esperar(tarea.id, 'lista')
    expect(abrir).toHaveBeenCalledTimes(1)
    expect(textos[1]).toMatch(/mientras trabajabas/)
    expect(textos[1]).not.toContain('conversación nueva')
    // el turno que la persona pide después, ya con el motor parado, sí
    await t!.seguir(tarea.id, 'y ahora el pie')
    await turnos(tarea.id, 3)
    expect(abrir).toHaveBeenCalledTimes(2)
  })

  it('tras relevar, la conversación nueva empieza a contar de cero: no se releva otra vez sin cifras nuevas', async () => {
    let n = 0
    const s = sesiones(async (o) => {
      // el primer turno deja una conversación enorme; la nueva todavía no ha dicho cuánto pesa
      if (n++ === 0) o.alEvento({ tipo: 'uso', entrada: 10, salida: 50, cacheLectura: 1000, modo: 'turno', llamadas: 10, base: 20_000, contexto: 300_000, cacheMin: 5 })
      return 'end_turn'
    })
    const tarea = crear(s.abrir).crear({ motor, carpeta: null, texto: 'Arregla el reloj' })
    await esperar(tarea.id, 'lista')
    await t!.seguir(tarea.id, 'dos')
    await turnos(tarea.id, 2)
    await t!.seguir(tarea.id, 'tres')
    await turnos(tarea.id, 3)
    expect(s.abrir).toHaveBeenCalledTimes(2)
    expect((await t!.eventos(tarea.id)).filter((e) => e.tipo === 'relevo-contexto')).toHaveLength(1)
  })
})

// El relevo antes del corte (relevo-ventana.ts): entre un turno y el siguiente, si al plan del proveedor no le queda
// sitio para el turno, lo hace otro proveedor en la misma tarea. La regla tiene sus pruebas; aquí, que el Taller la obedece.
describe('Taller: el relevo antes del corte', () => {
  const cc: MotorElegido = { id: 'claude-code', nombre: 'Claude Code', comando: 'cc', args: [] }
  const adaptador: MotorElegido = { id: 'claude', nombre: 'Claude (adaptador)', comando: 'ad', args: [] }
  const cx: MotorElegido = { id: 'codex', nombre: 'Codex', comando: 'cx', args: [] }
  const qw: MotorElegido = { id: 'qwen', nombre: 'Qwen Code', comando: 'qw', args: [] }
  const H = 3600_000
  type Plan = { ventanas: { clase: '5h' | 'semana'; usado: number | null; renueva: number | null; agotada: boolean }[]; leido: number; fuente: string }
  const lleva = (usado: number, agotada = false): Plan => ({ ventanas: [{ clase: '5h', usado, renueva: reloj + 2 * H, agotada }], leido: reloj, fuente: 'Claude Code' })

  /** Un taller con planes que se dejan leer y motores que dicen quién trabaja. `gasta`: lo que cada turno de Claude sube su ventana. */
  const MODELO = { tipo: 'opciones' as const, opciones: [{ id: 'model', nombre: 'Modelo', actual: 'opus', valores: [{ id: 'opus', nombre: 'Opus 5.5' }] }] }
  const montar = (o: { planes: Record<string, Plan>; ranking?: MotorElegido[]; gasta?: number; contexto?: number; anuncia?: boolean | 'todos'; extra?: object }) => {
    const planes = o.planes
    const quien: string[] = []
    const recibidos: string[] = []
    const s = sesiones(async (x, texto) => {
      quien.push(x.comando); recibidos.push(texto)
      if (o.anuncia && x.comando === 'cc') x.alEvento(MODELO)
      if (o.anuncia === 'todos' && x.comando !== 'cc') x.alEvento({ tipo: 'opciones', opciones: [{ id: 'model', nombre: 'Modelo', actual: 'gpt', valores: [{ id: 'gpt', nombre: 'GPT-5.5' }] }] })
      x.alEvento({ tipo: 'texto', texto: 'Listo: el reloj ya no se adelanta.' })
      if (o.contexto) x.alEvento({ tipo: 'uso', entrada: 10, salida: 50, cacheLectura: o.contexto * 9, cacheEscritura: 3000, modo: 'turno', llamadas: 10, base: 20_000, contexto: o.contexto, cacheMin: 5 })
      // el programa oficial dice lo que llevas mientras trabaja: la lectura nueva queda guardada antes de acabar el turno
      if (x.comando === 'cc' && o.gasta && planes.claude) { reloj += 1000; planes.claude = lleva((planes.claude.ventanas[0].usado ?? 0) + o.gasta) }
      return 'end_turn'
    })
    const hechos: object[] = []
    const { ops } = copiasFalsas()
    const pedidos: string[][] = []
    const ranking = o.ranking ?? [cx]
    const taller = crear(s.abrir, ops, { plan: (id: string) => planes[id], alHecho: (h: object) => { hechos.push(h) },
      siguienteMotor: async (excluir: string[]) => { pedidos.push(excluir); return ranking.find((m) => !excluir.includes(m.id)) ?? null }, ...o.extra })
    return { ...s, taller, planes, quien, recibidos, hechos, ops, pedidos }
  }

  it('con sitio de sobra, la tarea sigue donde estaba', async () => {
    const m = montar({ planes: { claude: lleva(50) } })
    const tarea = m.taller.crear({ motor: cc, carpeta: null, texto: 'Arregla el reloj' })
    await esperar(tarea.id, 'lista')
    await t!.seguir(tarea.id, 'ahora en verde')
    await turnos(tarea.id, 2)
    expect(m.quien).toEqual(['cc', 'cc'])
    expect(m.abrir).toHaveBeenCalledTimes(1)
    expect(m.recibidos[1]).toBe('ahora en verde')
    expect((await t!.eventos(tarea.id)).some((e) => e.tipo === 'relevo-proveedor')).toBe(false)
  })

  it('si al plan no le queda sitio para el turno, lo hace otro proveedor: misma tarea, misma copia, con una nota', async () => {
    const m = montar({ planes: { claude: lleva(50) } })
    const tarea = m.taller.crear({ motor: cc, carpeta: '/p', texto: 'Arregla el reloj de la portada' })
    await esperar(tarea.id, 'lista')
    m.planes.claude = lleva(98)   // otra tarea, o tú desde fuera, gastó la ventana
    await t!.seguir(tarea.id, 'ahora en verde')
    await turnos(tarea.id, 2)
    expect(m.quien).toEqual(['cc', 'cx'])
    expect(m.cerrar).toHaveBeenCalledTimes(1)   // la conversación con Claude se cierra: no queda su proceso vivo
    // sigue siendo la misma tarea, con su copia: nada de tareas hermanas ni parches que pasar
    expect(m.taller.lista()).toHaveLength(1)
    expect(m.ops.crear).toHaveBeenCalledTimes(1)
    expect(m.ops.parche).not.toHaveBeenCalled()
    expect(m.taller.lista()[0]).toMatchObject({ id: tarea.id, motor: 'codex', motorNombre: 'Codex', modelo: null, turnos: 2 })
    expect(m.taller.lista()[0].relevoA).toBeUndefined()
    // el que llega no tiene la conversación: recibe el encargo, lo hecho y lo que se pide, y sabe que lo empezó otro
    expect(m.recibidos[1]).toContain('[Sigues una tarea que empezó otro modelo]')
    expect(m.recibidos[1]).toContain('Hasta aquí la llevó Claude · tu suscripción')
    expect(m.recibidos[1]).toContain('Arregla el reloj de la portada')
    expect(m.recibidos[1]).toContain('Respondió: Listo: el reloj ya no se adelanta.')
    expect(m.recibidos[1].trimEnd().endsWith('ahora en verde')).toBe(true)
    // la persona lo ve en la tarea, justo después de lo que pidió, con proveedores y no con programas
    const ev = await t!.eventos(tarea.id)
    const i = ev.findIndex((e) => e.tipo === 'relevo-proveedor')
    expect(ev[i - 1]).toMatchObject({ tipo: 'usuario', texto: 'ahora en verde' })
    expect(ev[i]).toMatchObject({ tipo: 'relevo-proveedor', de: 'Claude · tu suscripción', a: 'ChatGPT · tu suscripción' })
    expect((ev[i] as { texto: string }).texto).toMatch(/^Sigue ChatGPT · tu suscripción: a Claude · tu suscripción le quedaba un 2 % de su ventana de 5 horas \(se renueva a las \d{1,2}:\d{2}\) y este turno no cabía\./)
    expect(m.hechos).toContainEqual({ tipo: 'relevo', tarea: tarea.id, de: tarea.id, motor: 'codex', como: 'adelantado' })
  })

  it('lo del proveedor anterior no viaja: ni su modelo ni su mochila, y la tarea guardada reabre con el nuevo', async () => {
    const m = montar({ planes: { claude: lleva(50) }, anuncia: true })
    const tarea = m.taller.crear({ motor: cc, carpeta: null, texto: 'Arregla el reloj', config: { model: 'opus', mochila: 'completa', credenciales: 'GH_TOKEN' } })
    await esperar(tarea.id, 'lista')
    expect(m.abrir.mock.calls[0][0].config).toEqual({ model: 'opus', mochila: 'completa', credenciales: 'GH_TOKEN' })
    expect(m.taller.lista()[0]).toMatchObject({ modelo: 'Opus 5.5' })
    m.planes.claude = lleva(98)
    await t!.seguir(tarea.id, 'ahora en verde')
    await turnos(tarea.id, 2)
    expect(m.abrir.mock.calls[1][0].comando).toBe('cx')
    expect(m.abrir.mock.calls[1][0].config).toEqual({ credenciales: 'GH_TOKEN' })
    // el modelo que se enseña ya no es el de Claude, y de sus opciones solo queda la del Taller
    expect(m.taller.lista()[0].modelo).toBeNull()
    expect(m.taller.lista()[0].opciones.map((x) => x.id)).toEqual(['proveedor'])
  })

  it('tras el cambio, la opción «Proveedor» sigue en la tarea aunque el nuevo anuncie las suyas: la fila conserva su interruptor', async () => {
    const m = montar({ planes: { claude: lleva(50) }, anuncia: 'todos' })
    const tarea = m.taller.crear({ motor: cc, carpeta: null, texto: 'Arregla el reloj' })
    await esperar(tarea.id, 'lista')
    m.planes.claude = lleva(98)
    await t!.seguir(tarea.id, 'ahora en verde')
    await turnos(tarea.id, 2)
    expect(m.taller.lista()[0]).toMatchObject({ motor: 'codex', modelo: 'GPT-5.5' })
    expect(m.taller.lista()[0].opciones.map((x) => [x.id, x.actual])).toEqual([['model', 'gpt'], ['proveedor', 'auto']])
    // y quien dice «no cambies más» se queda con el proveedor que tiene ahora, aunque al suyo tampoco le quede plan
    await m.taller.configurar(tarea.id, 'proveedor', 'fijo')
    m.planes.chatgpt = lleva(100, true)
    await t!.seguir(tarea.id, 'y el pie')
    await turnos(tarea.id, 3)
    expect(m.quien).toEqual(['cc', 'cx', 'cx'])
  })

  it('si el proveedor nuevo no llega a abrir, la tarea cuenta igual a quién se pasó y por qué', async () => {
    const planes: Record<string, Plan> = { claude: lleva(50) }
    const abrir = vi.fn<AbrirSesion>(async (o) => {
      if (o.comando === 'cx') throw new Error('spawn cx ENOENT')
      return { preguntar: async () => { o.alEvento({ tipo: 'texto', texto: 'hecho' }); return 'end_turn' }, cancelar: async () => {}, cerrar: vi.fn(), configurar: vi.fn(async () => {}) } satisfies SesionMotor
    })
    const taller = crear(abrir, copiasFalsas().ops, { plan: (id: string) => planes[id], siguienteMotor: async (ex: string[]) => (ex.includes('codex') ? null : cx) })
    const tarea = taller.crear({ motor: cc, carpeta: null, texto: 'Arregla el reloj' })
    await esperar(tarea.id, 'lista')
    planes.claude = lleva(98)
    await t!.seguir(tarea.id, 'ahora en verde')
    await esperar(tarea.id, 'error')
    const tipos = (await t!.eventos(tarea.id)).map((e) => e.tipo)
    expect(tipos.slice(-2)).toEqual(['relevo-proveedor', 'fallo'])
    expect(taller.lista()[0]).toMatchObject({ motor: 'codex', estado: 'error' })
  })

  it('nunca a otra cuenta del mismo proveedor: si solo queda su adaptador, la tarea no se mueve', async () => {
    // turnos de 8 con 9 de margen: a ESTA tarea no le cabe el turno, pero a un recién llegado (3 de supuesto) sí le
    // cabría en el mismo plan. Sin la regla, el adaptador de la misma cuenta pasaría por «otro proveedor con sitio».
    const m = montar({ planes: { claude: lleva(50) }, ranking: [adaptador], gasta: 8 })
    const tarea = m.taller.crear({ motor: cc, carpeta: null, texto: 'Arregla el reloj' })
    await esperar(tarea.id, 'lista')
    m.planes.claude = lleva(91)
    await t!.seguir(tarea.id, 'ahora en verde')
    await turnos(tarea.id, 2)
    expect(m.quien).toEqual(['cc', 'cc'])
    expect(m.taller.lista()[0].motor).toBe('claude-code')
  })

  it('se salta la otra cuenta del mismo proveedor y al que tampoco le queda plan, por el orden de siempre', async () => {
    const m = montar({ planes: { claude: lleva(50), chatgpt: lleva(100, true) }, ranking: [adaptador, cx, qw] })
    const tarea = m.taller.crear({ motor: cc, carpeta: null, texto: 'Arregla el reloj' })
    await esperar(tarea.id, 'lista')
    m.planes.claude = lleva(98)
    await t!.seguir(tarea.id, 'ahora en verde')
    await turnos(tarea.id, 2)
    expect(m.quien).toEqual(['cc', 'qw'])
    expect(m.pedidos).toEqual([['claude-code'], ['claude-code', 'claude'], ['claude-code', 'claude', 'codex']])
  })

  it('en el primer turno, si el plan ya está agotado, empieza otro proveedor y no hay nota que llevar', async () => {
    const m = montar({ planes: { claude: lleva(100, true) } })
    const tarea = m.taller.crear({ motor: cc, carpeta: null, texto: 'Arregla el reloj' })
    await esperar(tarea.id, 'lista')
    expect(m.quien).toEqual(['cx'])
    expect(m.recibidos[0]).toBe('Arregla el reloj')
    const aviso = (await t!.eventos(tarea.id)).find((e) => e.tipo === 'relevo-proveedor') as { texto: string }
    expect(aviso.texto).toMatch(/^Empieza ChatGPT · tu suscripción: Claude · tu suscripción llegó al tope de su ventana de 5 horas/)
    expect(aviso.texto).not.toContain('nota')
  })

  it('cada turno deja lo que gastó del plan, y con esa medida se decide el siguiente', async () => {
    // turnos de 8 puntos: con 9 de margen el siguiente no cabe (8 × 1,25), aunque el supuesto de 3 sí cabría
    const m = montar({ planes: { claude: lleva(50) }, gasta: 8 })
    const tarea = m.taller.crear({ motor: cc, carpeta: null, texto: 'Arregla el reloj' })
    await esperar(tarea.id, 'lista')
    const fin = (await t!.eventos(tarea.id)).find((e) => e.tipo === 'fin')
    expect(fin).toMatchObject({ tipo: 'fin', plan: { '5h': 8 } })
    m.planes.claude = lleva(91)
    await t!.seguir(tarea.id, 'ahora en verde')
    await turnos(tarea.id, 2)
    expect(m.quien).toEqual(['cc', 'cx'])
  })

  it('sin medida, 9 puntos de margen bastan: el mismo plan no mueve una tarea que no ha medido sus turnos', async () => {
    const m = montar({ planes: { claude: lleva(50) } })
    const tarea = m.taller.crear({ motor: cc, carpeta: null, texto: 'Arregla el reloj' })
    await esperar(tarea.id, 'lista')
    expect((await t!.eventos(tarea.id)).find((e) => e.tipo === 'fin')).not.toHaveProperty('plan')
    m.planes.claude = lleva(91)
    await t!.seguir(tarea.id, 'ahora en verde')
    await turnos(tarea.id, 2)
    expect(m.quien).toEqual(['cc', 'cc'])
  })

  it('si aligerando la conversación el turno cabe, se queda en su proveedor: se pierde menos que cambiando', async () => {
    // 120.000 fichas: el relevo por contexto no la tocaría (no llega a grande). Relevando, el turno pesa el 61 %.
    const m = montar({ planes: { claude: lleva(50) }, gasta: 8, contexto: 120_000 })
    const tarea = m.taller.crear({ motor: cc, carpeta: null, texto: 'Arregla el reloj' })
    await esperar(tarea.id, 'lista')
    m.planes.claude = lleva(93)   // quedan 7: no caben 8 × 1,25 = 10, pero sí 8 × 0,61 × 1,25 = 6,1
    await t!.seguir(tarea.id, 'ahora en verde')
    await turnos(tarea.id, 2)
    expect(m.quien).toEqual(['cc', 'cc'])
    expect(m.abrir).toHaveBeenCalledTimes(2)
    expect(m.recibidos[1]).toContain('[Sigues una tarea en una conversación nueva]')
    const ev = await t!.eventos(tarea.id)
    expect(ev.find((e) => e.tipo === 'relevo-contexto')).toMatchObject({ por: 'ventana', contexto: 120_000 })
    expect((ev.find((e) => e.tipo === 'relevo-contexto') as { texto: string }).texto).toContain('a Claude · tu suscripción le queda un 7 % de su ventana de 5 horas')
    expect(ev.some((e) => e.tipo === 'relevo-proveedor')).toBe(false)
    expect(m.pedidos).toEqual([])   // ni se buscó otro proveedor
  })

  it('si ni aligerando cabe, cambia de proveedor; y con «Sin relevo» no se aligera', async () => {
    const m = montar({ planes: { claude: lleva(50) }, gasta: 8, contexto: 120_000 })
    const tarea = m.taller.crear({ motor: cc, carpeta: null, texto: 'Arregla el reloj' })
    await esperar(tarea.id, 'lista')
    m.planes.claude = lleva(96)   // quedan 4: ni los 6,1 del turno aligerado
    await t!.seguir(tarea.id, 'ahora en verde')
    await turnos(tarea.id, 2)
    expect(m.quien).toEqual(['cc', 'cx'])

    const n = montar({ planes: { claude: lleva(50) }, gasta: 8, contexto: 120_000 })
    const otra = n.taller.crear({ motor: cc, carpeta: null, texto: 'Arregla el reloj', config: { relevo: 'nunca' } })
    await esperar(otra.id, 'lista')
    n.planes.claude = lleva(93)
    await t!.seguir(otra.id, 'ahora en verde')
    await turnos(otra.id, 2)
    expect(n.quien).toEqual(['cc', 'cx'])
  })

  it('«Solo este proveedor»: la tarea no se mueve antes del corte ni después', async () => {
    const AGOTADO = "You've hit your limit · resets 5pm"
    const planes: Record<string, Plan> = { claude: lleva(50) }
    let corta = false
    const quien: string[] = []
    const s = sesiones(async (x) => { quien.push(x.comando); if (corta) throw new Error(AGOTADO); x.alEvento(MODELO); x.alEvento({ tipo: 'texto', texto: 'hecho' }); return 'end_turn' })
    const siguiente = vi.fn(async () => cx)
    const taller = crear(s.abrir, copiasFalsas().ops, { plan: (id: string) => planes[id], siguienteMotor: siguiente })
    const tarea = taller.crear({ motor: cc, carpeta: null, texto: 'Arregla el reloj' })
    await esperar(tarea.id, 'lista')
    // la opción está a la vista en cuanto el plan se deja leer, y sobrevive a que el motor reanuncie las suyas
    expect(taller.lista()[0].opciones.find((o) => o.id === 'proveedor')).toMatchObject({ actual: 'auto', nombre: 'Proveedor' })
    await taller.configurar(tarea.id, 'proveedor', 'fijo')
    expect(taller.lista()[0].opciones.find((o) => o.id === 'proveedor')).toMatchObject({ actual: 'fijo' })
    expect(s.configurar).not.toHaveBeenCalled()   // es del Taller: al motor no le llega
    planes.claude = lleva(98)
    await t!.seguir(tarea.id, 'ahora en verde')
    await turnos(tarea.id, 2)
    expect(quien).toEqual(['cc', 'cc'])
    // y si el proveedor corta de verdad, la tarea se queda en error con su motivo: no salta sola a otro
    corta = true
    await t!.seguir(tarea.id, 'y el pie')
    await esperar(tarea.id, 'error')
    expect(siguiente).not.toHaveBeenCalled()
    expect(taller.lista()).toHaveLength(1)
    expect(taller.lista()[0].relevoA).toBeUndefined()
  })

  it('la opción «Proveedor» no viaja a la sesión del motor ni se pierde al recargar', async () => {
    const m = montar({ planes: { claude: lleva(50) } })
    const tarea = m.taller.crear({ motor: cc, carpeta: null, texto: 'Arregla el reloj', config: { proveedor: 'fijo', model: 'opus' } })
    await esperar(tarea.id, 'lista')
    expect(m.abrir.mock.calls[0][0].config).toEqual({ model: 'opus' })
  })

  it('al volver a abrir Esme, «Solo este proveedor» sigue dicho, y la tarea que cambió reabre con el proveedor nuevo', async () => {
    const reabrir = (plan: Plan) => {
      const quien: string[] = []
      const s = sesiones(async (x) => { quien.push(x.comando); return 'end_turn' })
      const b = crear(s.abrir, copiasFalsas().ops, { plan: (id: string) => (id === 'claude' ? plan : undefined), siguienteMotor: async () => cx,
        resolverMotor: async (id: string) => [cc, cx].find((x) => x.id === id) ?? null })
      return { b, quien }
    }
    // fijada: tras recargar, ni con el plan a punto de acabarse se mueve
    const m = montar({ planes: { claude: lleva(50) } })
    const fijada = m.taller.crear({ motor: cc, carpeta: null, texto: 'Arregla el reloj' })
    await esperar(fijada.id, 'lista')
    await m.taller.configurar(fijada.id, 'proveedor', 'fijo')
    m.planes.claude = lleva(98)
    // y otra que sí cambió de proveedor antes de cerrar
    const movida = m.taller.crear({ motor: cc, carpeta: null, texto: 'Arregla el pie' })
    await esperar(movida.id, 'lista')
    expect(m.taller.lista().find((x) => x.id === movida.id)).toMatchObject({ motor: 'codex' })
    m.taller.cerrarTodo()
    const { b, quien } = reabrir(lleva(98))
    await b.cargar()
    expect(b.lista().find((x) => x.id === fijada.id)!.opciones.find((o) => o.id === 'proveedor')).toMatchObject({ actual: 'fijo' })
    await b.seguir(fijada.id, 'ahora en verde')
    await turnos(fijada.id, 2)
    await b.seguir(movida.id, 'ahora en gris')
    await turnos(movida.id, 2)
    expect(quien).toEqual(['cc', 'cx'])
  })

  it('una tarea que compite en una arena no cambia de proveedor: su motor es el que se compara', async () => {
    const m = montar({ planes: { claude: lleva(100, true) } })
    const tarea = m.taller.crear({ motor: cc, carpeta: null, texto: 'Arregla el reloj', arena: 'a1' })
    await esperar(tarea.id, 'lista')
    expect(m.quien).toEqual(['cc'])
    expect(m.pedidos).toEqual([])
  })

  it('sin lector de planes, o si el lector falla, todo sigue como antes', async () => {
    const m = montar({ planes: {}, extra: { plan: () => { throw new Error('fichero roto') } } })
    const tarea = m.taller.crear({ motor: cc, carpeta: null, texto: 'Arregla el reloj' })
    await esperar(tarea.id, 'lista')
    await t!.seguir(tarea.id, 'ahora en verde')
    await turnos(tarea.id, 2)
    expect(m.quien).toEqual(['cc', 'cc'])
    expect(m.taller.lista()[0].opciones.some((o) => o.id === 'proveedor')).toBe(false)
  })

  it('una corrección en caliente nunca cambia de proveedor: el motor tiene trabajo a medias', async () => {
    const planes: Record<string, Plan> = { claude: lleva(50) }
    let soltar!: (motivo: string) => void
    const quien: string[] = []
    const abrir = vi.fn<AbrirSesion>(async (o) => ({
      preguntar: () => { quien.push(o.comando); return quien.length === 1 ? new Promise<string>((r) => { soltar = r }) : Promise.resolve('end_turn') },
      cancelar: async () => { soltar('cancelled') }, cerrar: vi.fn(), configurar: vi.fn(async () => {}),
    } satisfies SesionMotor))
    const taller = crear(abrir, copiasFalsas().ops, { plan: (id: string) => planes[id], siguienteMotor: async () => cx })
    const tarea = taller.crear({ motor: cc, carpeta: null, texto: 'haz la web en azul' })
    await vi.waitFor(() => expect(quien).toHaveLength(1))
    planes.claude = lleva(100, true)
    await t!.corregir(tarea.id, 'mejor en verde')
    await esperar(tarea.id, 'lista')
    expect(quien).toEqual(['cc', 'cc'])
    // el turno que la persona pide después, ya con el motor parado, sí
    await t!.seguir(tarea.id, 'y ahora el pie')
    await turnos(tarea.id, 3)
    expect(quien).toEqual(['cc', 'cc', 'cx'])
  })
})

// La escalera de modelos (escalera.ts) con el recibo (recibo.ts): la regla tiene sus pruebas; aquí, que el Taller la
// obedece de punta a punta. El motor falso anuncia sus modelos al abrir, como Claude Code, y cada turno edita y corre
// «npm test», que pasa o falla según el modelo con que trabaja.
describe('Taller: la escalera de modelos', () => {
  const MODELOS = { id: 'model', nombre: 'Modelo', actual: 'default', valores: [
    { id: 'default', nombre: 'El de tu plan' }, { id: 'opus', nombre: 'Opus' }, { id: 'sonnet', nombre: 'Sonnet' }, { id: 'haiku', nombre: 'Haiku' }] }
  type Resultado = 'pasa' | 'falla' | 'sin-probar'
  const conModelos = (resultado: (modelo: string) => Resultado, contexto?: number, orden = 'npm test') => {
    const recibidos: { texto: string; modelo: string }[] = []
    const cerrar = vi.fn()
    let modelo = 'default'
    let avisar: ((e: EventoMotor) => void) | null = null
    let n = 0
    const configurar = vi.fn(async (id: string, valor: string) => {
      if (id !== 'model') return
      modelo = valor
      avisar?.({ tipo: 'opciones', opciones: [{ ...MODELOS, actual: valor }] })
    })
    const abrir = vi.fn<AbrirSesion>(async (o) => {
      avisar = o.alEvento
      modelo = o.config?.model ?? 'default'
      o.alEvento({ tipo: 'opciones', opciones: [{ ...MODELOS, actual: modelo }] })
      return { cancelar: vi.fn(async () => {}), cerrar, configurar,
        preguntar: async (texto) => {
          recibidos.push({ texto, modelo })
          const i = n++
          // lo que relee la conversación al acabar el turno, con la caché de una hora (como Claude Code con tu suscripción)
          if (contexto) o.alEvento({ tipo: 'uso', entrada: 10, salida: 50, cacheLectura: contexto * 9, cacheEscritura: 3000, modo: 'turno', llamadas: 10, base: 20_000, contexto, cacheMin: 60 })
          o.alEvento({ tipo: 'herramienta', id: `ed${i}`, clase: 'edit', rutas: ['src/a.ts'], estado: 'completed' })
          const r = resultado(modelo)
          if (r !== 'sin-probar') {
            o.alEvento({ tipo: 'herramienta', id: `t${i}`, clase: 'execute', titulo: orden, orden, estado: 'in_progress' })
            o.alEvento({ tipo: 'herramienta', id: `t${i}`, clase: 'execute', estado: r === 'pasa' ? 'completed' : 'failed' })
          }
          o.alEvento({ tipo: 'texto', texto: `Hecho con ${modelo}.` })
          return 'end_turn'
        } } satisfies SesionMotor
    })
    return { abrir, configurar, cerrar, recibidos }
  }
  const codigo = () => {
    const { ops } = copiasFalsas()
    ops.cambios = vi.fn(async () => ({ ficheros: 1, mas: 3, menos: 1, lista: [{ ruta: 'src/a.ts', mas: 3, menos: 1, binario: false }] }))
    return ops
  }
  const conPruebas = { comprobable: async () => true }
  const tipos = async (id: string) => (await t!.eventos(id)).map((e) => e.tipo).filter((x) => x !== 'texto' && x !== 'herramienta' && x !== 'opciones' && x !== 'uso')

  it('donde hay con qué comprobar, empieza por el ligero, se lo dice a la persona y le pide al motor que deje recibo', async () => {
    const s = conModelos(() => 'pasa')
    const tarea = crear(s.abrir, codigo(), conPruebas).crear({ motor, carpeta: '/proyecto', texto: 'Arregla el login que no guarda la sesión' })
    await esperar(tarea.id, 'lista')
    expect(s.recibidos).toHaveLength(1)
    expect(s.recibidos[0].modelo).toBe('haiku')
    expect(s.recibidos[0].texto).toContain('Antes de acabar, comprueba lo que cambies')
    expect(await tipos(tarea.id)).toEqual(['usuario', 'escalera', 'fin', 'recibo'])
    const ev = await t!.eventos(tarea.id)
    expect(ev.find((e) => e.tipo === 'escalera')).toMatchObject({ accion: 'empezar', modelo: 'Haiku', texto: 'Empiezo con Haiku: aquí hay con qué comprobar el resultado. Si la comprobación falla, sigo con Sonnet.' })
    expect(ev.find((e) => e.tipo === 'recibo')).toMatchObject({ estado: 'verificado', prueba: 'npm test' })
    const f = t!.lista()[0]
    expect(f.recibo).toMatchObject({ estado: 'verificado' })
    expect(f.opciones.find((o) => o.id === 'escalera')).toMatchObject({ actual: 'auto' })
    expect(f.respuesta).toBe('Hecho con haiku.')
    // lo aprendido se guarda para la próxima: un recibo que pasó con Haiku en este proveedor
    expect(JSON.parse(await readFile(join(dir, 'escalera.json'), 'utf8'))).toMatchObject({ 'agente:falso|haiku': { pasa: 1, falla: 0 } })
  })

  it('si la comprobación falla, sube al siguiente en la misma conversación, sin que parezca que lo pediste tú, y no se da por lista antes', async () => {
    const s = conModelos((m) => (m === 'haiku' ? 'falla' : 'pasa'))
    const tarea = crear(s.abrir, codigo(), conPruebas).crear({ motor, carpeta: '/proyecto', texto: 'Arregla el login que no guarda la sesión' })
    await turnos(tarea.id, 2)
    expect(s.recibidos.map((x) => x.modelo)).toEqual(['haiku', 'sonnet'])
    expect(s.abrir).toHaveBeenCalledTimes(1)   // la misma sesión: el de arriba sabe lo que se intentó
    expect(s.recibidos[1].texto).toContain('La última comprobación falló («npm test»)')
    expect(await tipos(tarea.id)).toEqual(['usuario', 'escalera', 'fin', 'recibo', 'escalera', 'fin', 'recibo'])
    const ev = await t!.eventos(tarea.id)
    expect(ev.filter((e) => e.tipo === 'escalera')[1]).toMatchObject({ accion: 'subir', modelo: 'Sonnet', texto: 'La comprobación falló con Haiku («npm test»): sigo con Sonnet.' })
    expect(ev.filter((e) => e.tipo === 'recibo').map((e) => (e as { estado: string }).estado)).toEqual(['falla', 'verificado'])
    expect(estados().filter((x) => x === 'lista')).toHaveLength(1)   // entre un peldaño y otro no hay «lista»
    expect(t!.lista()[0]).toMatchObject({ estado: 'lista', respuesta: 'Hecho con sonnet.', recibo: { estado: 'verificado' } })
    expect(JSON.parse(await readFile(join(dir, 'escalera.json'), 'utf8'))).toMatchObject({ 'agente:falso|haiku': { pasa: 0, falla: 1 }, 'agente:falso|sonnet': { pasa: 1, falla: 0 } })
  })

  // Medido el 12-nov en el PC de operador: retomar con Sonnet la conversación de Haiku escribió en caché sus 101.021 fichas
  // enteras (0,43 $ por contestar una línea). La caché es de cada modelo: subir es siempre empezar en frío.
  it('si la conversación ya pesa, el de arriba sigue en una nueva con una nota: la caché del de abajo no le sirve', async () => {
    const s = conModelos((m) => (m === 'haiku' ? 'falla' : 'pasa'), 120_000)
    const tarea = crear(s.abrir, codigo(), conPruebas).crear({ motor, carpeta: '/proyecto', texto: 'Arregla el login que no guarda la sesión' })
    await turnos(tarea.id, 2)
    expect(s.recibidos.map((x) => x.modelo)).toEqual(['haiku', 'sonnet'])
    expect(s.abrir).toHaveBeenCalledTimes(2)
    expect(s.cerrar).toHaveBeenCalledTimes(1)   // la de Haiku se cierra: nadie la relee
    const nota = s.recibidos[1].texto
    expect(nota).toContain('Hasta aquí la llevó Haiku, un modelo más ligero, y su comprobación falló')
    expect(nota).toContain('Arregla el login que no guarda la sesión')
    expect(nota).toContain('Hecho con haiku.')
    expect(nota).toContain('La última comprobación falló («npm test»)')
    expect(await tipos(tarea.id)).toEqual(['usuario', 'escalera', 'fin', 'recibo', 'escalera', 'fin', 'recibo'])
    const subida = (await t!.eventos(tarea.id)).filter((e) => e.tipo === 'escalera')[1] as { texto: string }
    expect(subida).toMatchObject({ accion: 'subir', modelo: 'Sonnet' })
    expect(subida.texto).toContain('sigo con Sonnet en una conversación nueva con una nota')
    expect(subida.texto).toContain('120.000 fichas')
    expect(t!.lista()[0]).toMatchObject({ estado: 'lista', recibo: { estado: 'verificado' } })
  })

  it('una conversación pequeña sube en la misma: lo que sabe vale más que lo poco que cuesta reescribirla', async () => {
    const s = conModelos((m) => (m === 'haiku' ? 'falla' : 'pasa'), 30_000)
    const tarea = crear(s.abrir, codigo(), conPruebas).crear({ motor, carpeta: '/proyecto', texto: 'Arregla el login' })
    await turnos(tarea.id, 2)
    expect(s.recibidos.map((x) => x.modelo)).toEqual(['haiku', 'sonnet'])
    expect(s.abrir).toHaveBeenCalledTimes(1)
    expect(s.recibidos[1].texto).not.toContain('Hasta aquí la llevó')
  })

  it('con «Sin relevo» sube siempre en la misma conversación, pese lo que pese', async () => {
    const s = conModelos((m) => (m === 'haiku' ? 'falla' : 'pasa'), 120_000)
    const tarea = crear(s.abrir, codigo(), conPruebas).crear({ motor, carpeta: '/proyecto', texto: 'Arregla el login', config: { relevo: 'nunca' } })
    await turnos(tarea.id, 2)
    expect(s.recibidos.map((x) => x.modelo)).toEqual(['haiku', 'sonnet'])
    expect(s.abrir).toHaveBeenCalledTimes(1)
    expect(s.cerrar).not.toHaveBeenCalled()
  })

  it('arriba del todo no insiste: lo dice, y la tarea queda con su recibo', async () => {
    const s = conModelos(() => 'falla')
    const tarea = crear(s.abrir, codigo(), conPruebas).crear({ motor, carpeta: '/proyecto', texto: 'Arregla el login' })
    await turnos(tarea.id, 3)
    expect(s.recibidos.map((x) => x.modelo)).toEqual(['haiku', 'sonnet', 'opus'])
    const ultimo = (await t!.eventos(tarea.id)).filter((e) => e.tipo === 'escalera').at(-1)
    expect(ultimo).toMatchObject({ accion: 'tope', modelo: 'Opus' })
    expect((ultimo as { texto: string }).texto).toContain('Aquí hace falta que lo mires tú')
    expect(t!.lista()[0].recibo).toMatchObject({ estado: 'falla' })
  })

  it('sin un recibo nuevo no se sube: un turno que no comprobó nada no dice que el modelo falle', async () => {
    const s = conModelos(() => 'sin-probar')
    const tarea = crear(s.abrir, codigo(), conPruebas).crear({ motor, carpeta: '/proyecto', texto: 'Arregla el login' })
    await esperar(tarea.id, 'lista')
    expect(s.recibidos.map((x) => x.modelo)).toEqual(['haiku'])
    expect((await t!.eventos(tarea.id)).find((e) => e.tipo === 'recibo')).toMatchObject({ estado: 'sin-pruebas' })
  })

  it('sin con qué comprobar, o si lo pedido no cambia nada, trabaja el modelo de tu plan y nada se mueve', async () => {
    for (const [extra, texto] of [[{ comprobable: async () => false }, 'Arregla el login'], [conPruebas, '¿Qué hace este módulo?']] as const) {
      emisiones = []
      const s = conModelos(() => 'falla')
      const tarea = crear(s.abrir, codigo(), extra).crear({ motor, carpeta: '/proyecto', texto })
      await esperar(tarea.id, 'lista')
      expect(s.configurar).not.toHaveBeenCalled()
      expect(s.recibidos.map((x) => x.modelo)).toEqual(['default'])
      expect(s.recibidos[0].texto).not.toContain('Antes de acabar, comprueba')
      expect((await t!.eventos(tarea.id)).some((e) => e.tipo === 'escalera')).toBe(false)
      t!.cerrarTodo(); t = null
    }
  })

  it('lo que eliges tú, manda: con un modelo elegido al encargar no se baja, y elegir uno en marcha fija la tarea', async () => {
    const s = conModelos(() => 'falla')
    const tarea = crear(s.abrir, codigo(), conPruebas).crear({ motor, carpeta: '/proyecto', texto: 'Arregla el login', config: { model: 'sonnet' } })
    await esperar(tarea.id, 'lista')
    expect(s.recibidos.map((x) => x.modelo)).toEqual(['sonnet'])   // falló, pero el modelo es tuyo: no sube
    expect(t!.lista()[0].opciones.find((o) => o.id === 'escalera')).toMatchObject({ actual: 'fija' })

    // en una tarea que empezó en la escalera, elegir un modelo la fija: el siguiente fallo ya no la mueve
    const s2 = conModelos((m) => (m === 'haiku' ? 'pasa' : 'falla'))
    const otra = crear(s2.abrir, codigo(), conPruebas).crear({ motor, carpeta: '/proyecto', texto: 'Arregla el login' })
    await esperar(otra.id, 'lista')
    await t!.configurar(otra.id, 'model', 'opus')
    expect(t!.lista().find((x) => x.id === otra.id)!.opciones.find((o) => o.id === 'escalera')).toMatchObject({ actual: 'fija' })
    await t!.seguir(otra.id, 'ahora el registro')
    await turnos(otra.id, 2)
    expect(s2.recibidos.map((x) => x.modelo)).toEqual(['haiku', 'opus'])
    expect((await t!.eventos(otra.id)).filter((e) => e.tipo === 'escalera')).toHaveLength(1)   // solo el inicio
  })

  it('un peldaño que falla casi siempre en este equipo se salta, y la persona sabe por qué', async () => {
    await writeFile(join(dir, 'escalera.json'), JSON.stringify({ 'agente:falso|haiku': { pasa: 1, falla: 5, saltos: 0 } }))
    const s = conModelos(() => 'pasa')
    const tarea = crear(s.abrir, codigo(), conPruebas).crear({ motor, carpeta: '/proyecto', texto: 'Arregla el login' })
    await esperar(tarea.id, 'lista')
    expect(s.recibidos.map((x) => x.modelo)).toEqual(['sonnet'])
    expect((await t!.eventos(tarea.id)).find((e) => e.tipo === 'escalera')).toMatchObject({ texto: expect.stringContaining('con Haiku la comprobación falló 5 de las últimas 6 veces') })
    expect(JSON.parse(await readFile(join(dir, 'escalera.json'), 'utf8'))['agente:falso|haiku']).toMatchObject({ saltos: 1 })
  })

  // El genoma (genoma/genoma.ts): la regla y lo que se le pide a la IA salen de la variante activa. De punta a punta: con
  // el mismo historial, otra variante decide otro peldaño, y deshacerla devuelve la decisión de la base.
  describe('con una variante del genoma activa, el Taller decide con ella', () => {
    // Haiku pasó 1 de 8: media prudente 2/10 = 0,2, floja con la base (1/3); con un umbral de 0,15, no
    const HISTORIAL = { 'agente:falso|haiku': { pasa: 1, falla: 7, saltos: 0 } }

    it('otro umbral: empieza por el ligero que la base se saltaba; la tarea lleva la huella, y deshacer vuelve a la base', async () => {
      await writeFile(join(dir, 'escalera.json'), JSON.stringify(HISTORIAL))
      const s = conModelos(() => 'pasa')
      const taller = crear(s.abrir, codigo(), conPruebas)
      const cierre = 'Antes de acabar, corre las pruebas del proyecto y deja ver su salida entera.'
      expect(taller.genoma.activar({ 'escalera.umbral': 0.15, 'instrucciones.cierreComprobar': cierre }, 'la de la noche').ok).toBe(true)
      const tarea = taller.crear({ motor, carpeta: '/proyecto', texto: 'Arregla el login' })
      await esperar(tarea.id, 'lista')
      expect(s.recibidos.map((x) => x.modelo)).toEqual(['haiku'])
      expect(s.recibidos[0].texto.endsWith(`\n\n${cierre} Si falla y no logras arreglarlo, dilo tal cual.`)).toBe(true)
      expect(t!.lista().find((x) => x.id === tarea.id)!.genoma).toBe(taller.genoma.estado().huella)
      // y el libro de resultados dice con qué variante trabajó
      expect((await t!.resultados()).find((x) => x.tarea === tarea.id)!.genoma).toBe(taller.genoma.estado().huella)
      // 2 de 9 (3/11 = 0,27): con la base sigue floja. Deshacer, y la siguiente decide como antes
      expect(taller.genoma.deshacer().ok).toBe(true)
      const otra = taller.crear({ motor, carpeta: '/proyecto', texto: 'Arregla el registro' })
      await esperar(otra.id, 'lista')
      expect(s.recibidos.map((x) => x.modelo)).toEqual(['haiku', 'sonnet'])
      // y lo que se le pide vuelve a ser lo de la base, no lo de la variante
      expect(s.recibidos[1].texto.endsWith(CIERRE_COMPROBAR)).toBe(true)
      expect(s.recibidos[1].texto).not.toContain('corre las pruebas del proyecto')
      expect(t!.lista().find((x) => x.id === otra.id)!.genoma).toBeUndefined()
    })

    it('lo que recibe el de arriba al subir es lo de la variante, con la valla detrás', async () => {
      const s = conModelos((m) => (m === 'haiku' ? 'falla' : 'pasa'))
      const taller = crear(s.abrir, codigo(), conPruebas)
      taller.genoma.activar({ 'instrucciones.pedidoDeSubida': 'Falló la comprobación{cita}. Busca la causa, arréglala y córrela otra vez entera.' }, 'más corto')
      const tarea = taller.crear({ motor, carpeta: '/proyecto', texto: 'Arregla el login que no guarda la sesión' })
      await turnos(tarea.id, 2)
      expect(s.recibidos[1].texto).toBe('Falló la comprobación («npm test»). Busca la causa, arréglala y córrela otra vez entera. '
        + 'Si el fallo no viene de lo que se cambió en esta tarea, dilo y no lo tapes.')
    })

    it('la variante guardada en genoma.json manda desde que el Taller arranca; con el fichero roto, la base, y se dice', async () => {
      await writeFile(join(dir, 'escalera.json'), JSON.stringify(HISTORIAL))
      abrirGenoma({ ruta: join(dir, 'genoma.json') }).activar({ 'escalera.umbral': 0.15 }, 'la de la noche')
      const s = conModelos(() => 'pasa')
      const taller = crear(s.abrir, codigo(), conPruebas)
      await taller.cargar()
      expect(taller.genomaActivo().escalera.umbral).toBe(0.15)
      const tarea = taller.crear({ motor, carpeta: '/proyecto', texto: 'Arregla el login' })
      await esperar(tarea.id, 'lista')
      expect(s.recibidos.map((x) => x.modelo)).toEqual(['haiku'])
      taller.cerrarTodo()

      await writeFile(join(dir, 'genoma.json'), '{"v": 1, "activa": {')
      const errores = vi.spyOn(console, 'error').mockImplementation(() => {})
      try {
        const otro = crear(conModelos(() => 'pasa').abrir, codigo(), conPruebas)
        await otro.cargar()
        expect(otro.genomaActivo()).toBe(GENOMA_BASE)
        expect(errores.mock.calls.map((c) => String(c[0]))).toContainEqual(expect.stringMatching(/^\[taller\] genoma: El fichero del genoma no se pudo leer/))
        expect((await stat(join(dir, 'genoma.json.roto'))).isFile()).toBe(true)
      } finally { errores.mockRestore() }
    })
  })

  // Medido en el banco (resultados/2026-11-12-escalera.md): Opus cortó la salida con `| tail` en 9 de 9 tareas. Lo que el
  // recibo no sabe, Esme lo vuelve a correr ella misma en la copia (recomprobar.ts) y lee su código de salida.
  describe('Esme vuelve a correr la comprobación que el motor tapó', () => {
    const TAPADA = 'cd app && npm test 2>&1 | tail -5'
    type Correr = NonNullable<ConstructorParameters<typeof Taller>[0]['correrComprobacion']>
    const correrCon = (...rs: Awaited<ReturnType<Correr>>[]) => {
      let n = 0
      return vi.fn<Correr>(async () => rs[Math.min(n++, rs.length - 1)])
    }
    // una comprobación que no acaba sola: solo la para quien tira de la señal
    const sinFin = () => vi.fn<Correr>((_dir, _orden, o) => new Promise((acabar) => {
      if (o.senal?.aborted) acabar({ ok: null, motivo: 'parada' })
      o.senal?.addEventListener('abort', () => acabar({ ok: null, motivo: 'parada' }))
    }))
    const recibos = async (id: string) => (await t!.eventos(id)).filter((e) => e.tipo === 'recibo') as unknown as { estado: string; frase: string; prueba?: string }[]

    it('la vuelve a correr en la copia, sin lo que tapaba su final y con el entorno de la jaula, y el recibo lee su código', async () => {
      const s = conModelos(() => 'pasa', undefined, TAPADA)
      const correr = correrCon({ ok: true, ms: 40 })
      const tarea = crear(s.abrir, codigo(), { ...conPruebas, correrComprobacion: correr }).crear({ motor, carpeta: '/proyecto', texto: 'Arregla el login' })
      await esperar(tarea.id, 'lista')
      expect(correr).toHaveBeenCalledTimes(1)
      const [donde, orden, o] = correr.mock.calls[0]
      expect(donde).toBe(join(dir, 'copias', tarea.id))
      expect(orden).toBe('cd app && npm test')
      expect(o).toMatchObject({ env: { PATH: '/usr/bin', HOME: '/home/prueba' }, permitidas: [] })
      expect(await recibos(tarea.id)).toEqual([{ tipo: 'recibo', estado: 'verificado', prueba: 'cd app && npm test',
        frase: 'Esme volvió a correr «cd app && npm test» en la copia al acabar: pasó.', ts: expect.any(Number) }])
      expect(s.recibidos.map((x) => x.modelo)).toEqual(['haiku'])
      expect(t!.lista()[0]).toMatchObject({ estado: 'lista', recibo: { estado: 'verificado' } })
      expect(JSON.parse(await readFile(join(dir, 'escalera.json'), 'utf8'))).toMatchObject({ 'agente:falso|haiku': { pasa: 1, falla: 0 } })
    })

    it('si trabajó en otro sitio (donde/), la tarea lo guarda, el recibo lo dice y el registro lo sabe por su clase y su huella', async () => {
      const s = conModelos(() => 'pasa', undefined, TAPADA)
      const hechos: { tipo: string }[] = []
      const fuera = { id: 'ssh-0a1b2c3d', clase: 'ssh' as const, nombre: 'Mi servidor', frase: 'Sus órdenes corrieron en tu servidor «Mi servidor».', huella: '0123456789abcdef' }
      const preguntas: string[] = []
      const tarea = crear(s.abrir, codigo(), { ...conPruebas, correrComprobacion: correrCon({ ok: true }), alHecho: (h: { tipo: string }) => { hechos.push(h) },
        donde: (d: string) => { preguntas.push(d); return fuera } }).crear({ motor, carpeta: '/proyecto', texto: 'Arregla el login' })
      await esperar(tarea.id, 'lista')
      expect(preguntas[0]).toBe(join(dir, 'copias', tarea.id))
      expect(t!.lista()[0]).toMatchObject({ donde: fuera, recibo: { estado: 'verificado', donde: fuera.frase } })
      expect(hechos.filter((h) => h.tipo === 'fuera')).toEqual([{ tipo: 'fuera', tarea: tarea.id, clase: 'ssh', huella: '0123456789abcdef' }])
      expect(JSON.stringify(hechos)).not.toMatch(/Mi servidor|build\./)
    })

    it('si al volver a correrla falla, la escalera sube con ese fallo, y lo de arriba también se comprueba', async () => {
      const s = conModelos(() => 'pasa', undefined, TAPADA)
      const correr = correrCon({ ok: false, codigo: 1 }, { ok: true })
      const tarea = crear(s.abrir, codigo(), { ...conPruebas, correrComprobacion: correr }).crear({ motor, carpeta: '/proyecto', texto: 'Arregla el login' })
      await turnos(tarea.id, 2)
      expect(s.recibidos.map((x) => x.modelo)).toEqual(['haiku', 'sonnet'])
      expect(s.recibidos[1].texto).toContain('La última comprobación falló («cd app && npm test»)')
      expect(correr).toHaveBeenCalledTimes(2)
      expect((await recibos(tarea.id)).map((e) => [e.estado, e.frase])).toEqual([
        ['falla', 'Esme volvió a correr «cd app && npm test» en la copia al acabar: falló (código 1).'],
        ['verificado', 'Esme volvió a correr «cd app && npm test» en la copia al acabar: pasó.']])
      expect(estados().filter((x) => x === 'lista')).toHaveLength(1)
    })

    it('si el recibo ya lo sabe, no corre nada: ni lo que pasó ni lo que falló a la vista', async () => {
      for (const r of ['pasa', 'falla'] as const) {
        const s = conModelos((m) => (m === 'haiku' ? r : 'pasa'))
        const correr = correrCon({ ok: true })
        const tarea = crear(s.abrir, codigo(), { ...conPruebas, correrComprobacion: correr }).crear({ motor, carpeta: '/proyecto', texto: 'Arregla el login' })
        await turnos(tarea.id, r === 'pasa' ? 1 : 2)
        expect(correr).not.toHaveBeenCalled()
        t!.cerrarTodo(); t = null
      }
    })

    it('si no llega a saberlo (no acaba a tiempo, o la orden no existe aquí), el recibo se queda como estaba y no sube', async () => {
      for (const motivo of ['tiempo', 'no-corre'] as const) {
        emisiones = []
        const s = conModelos(() => 'pasa', undefined, TAPADA)
        const correr = correrCon({ ok: null, motivo })
        const tarea = crear(s.abrir, codigo(), { ...conPruebas, correrComprobacion: correr }).crear({ motor, carpeta: '/proyecto', texto: 'Arregla el login' })
        await esperar(tarea.id, 'lista')
        expect(correr).toHaveBeenCalledTimes(1)
        expect((await recibos(tarea.id)).map((e) => e.estado)).toEqual(['sin-pruebas'])
        expect((await recibos(tarea.id))[0].frase).toContain('cortó su salida')
        expect(s.recibidos.map((x) => x.modelo)).toEqual(['haiku'])
        t!.cerrarTodo(); t = null
      }
    })

    it('parar mientras Esme comprueba la para a ella también, y no sube de peldaño', async () => {
      const s = conModelos(() => 'pasa', undefined, TAPADA)
      const correr = sinFin()
      const tarea = crear(s.abrir, codigo(), { ...conPruebas, correrComprobacion: correr }).crear({ motor, carpeta: '/proyecto', texto: 'Arregla el login' })
      await vi.waitFor(() => expect(correr).toHaveBeenCalledTimes(1))
      expect(t!.lista()[0].estado).toBe('trabajando')   // mientras comprueba, la tarea no está lista
      await t!.parar(tarea.id)
      await esperar(tarea.id, 'lista')   // el turno del motor acabó: lo que hizo está para verlo
      expect(correr.mock.calls[0][2].senal?.aborted).toBe(true)
      expect(s.recibidos.map((x) => x.modelo)).toEqual(['haiku'])
      expect((await recibos(tarea.id)).map((e) => e.estado)).toEqual(['sin-pruebas'])
    })

    it('al cerrar Esme no se queda una comprobación suelta corriendo', async () => {
      const s = conModelos(() => 'pasa', undefined, TAPADA)
      const correr = sinFin()
      crear(s.abrir, codigo(), { ...conPruebas, correrComprobacion: correr }).crear({ motor, carpeta: '/proyecto', texto: 'Arregla el login' })
      await vi.waitFor(() => expect(correr).toHaveBeenCalledTimes(1))
      t!.cerrarTodo()
      expect(correr.mock.calls[0][2].senal?.aborted).toBe(true)
    })

    it('también cuando el motor tocó ficheros después de su última comprobación', async () => {
      const abrir = vi.fn<AbrirSesion>(async (o) => ({ cancelar: vi.fn(async () => {}), cerrar: vi.fn(), configurar: vi.fn(async () => {}),
        preguntar: async () => {
          o.alEvento({ tipo: 'herramienta', id: 't', clase: 'execute', titulo: 'npm test', orden: 'npm test', estado: 'in_progress' })
          o.alEvento({ tipo: 'herramienta', id: 't', clase: 'execute', estado: 'completed' })
          o.alEvento({ tipo: 'herramienta', id: 'e', clase: 'edit', rutas: ['src/a.ts'], estado: 'completed' })
          return 'end_turn'
        } } satisfies SesionMotor))
      const correr = correrCon({ ok: false, codigo: 2 })
      const tarea = crear(abrir, codigo(), { correrComprobacion: correr }).crear({ motor, carpeta: '/proyecto', texto: 'Arregla el login' })
      await esperar(tarea.id, 'lista')
      expect(correr.mock.calls[0][1]).toBe('npm test')
      expect(await recibos(tarea.id)).toMatchObject([{ estado: 'falla', frase: 'Esme volvió a correr «npm test» en la copia al acabar: falló (código 2).' }])
    })
  })

  it('en una arena no hay escalera: se comparan motores con el modelo que se les dio', async () => {
    const s = conModelos(() => 'falla')
    const tarea = crear(s.abrir, codigo(), conPruebas).crear({ motor, carpeta: '/proyecto', texto: 'Arregla el login', arena: 'a1' })
    await esperar(tarea.id, 'lista')
    expect(s.recibidos.map((x) => x.modelo)).toEqual(['default'])
    expect(t!.lista()[0].opciones.some((o) => o.id === 'escalera')).toBe(false)
  })
})

describe('el libro de resultados: lo que rindió cada tarea, aunque luego se descarte', () => {
  it('se anota al acabar el turno y al aplicar, con el tiempo trabajando; descartarla no la borra del libro', async () => {
    const s = sesiones(async (o) => { reloj += 5000; o.alEvento({ tipo: 'texto', texto: 'hecho' }); return 'end_turn' })
    const tk = crear(s.abrir).crear({ motor, carpeta: '/proyecto', texto: 'Escribe un correo a los clientes' })
    await turnos(tk.id, 1)
    let rs = await t!.resultados()
    expect(rs).toHaveLength(1)
    expect(rs[0]).toMatchObject({ tarea: tk.id, tipo: 'escribir', ms: 5000, turnos: 1, ficheros: 1, motor: 'falso' })
    expect(rs[0].aplicada).toBeUndefined()
    expect(await t!.aplicar(tk.id)).toMatchObject({ ok: true })
    rs = await t!.resultados()
    expect(rs[0].aplicada).toBe(true)
    await t!.descartar(tk.id)
    expect((await t!.resultados()).map((r) => r.tarea)).toEqual([tk.id])
    expect((await readFile(join(dir, 'resultados.jsonl'), 'utf8')).trim().split('\n')).toHaveLength(2)
  })
  it('las revisiones del consejo no van al libro', async () => {
    const s = sesiones(async () => 'end_turn')
    const tk = crear(s.abrir).crear({ motor, carpeta: null, texto: 'Revisa esto', arena: 'consejo:x' })
    await turnos(tk.id, 1)
    expect(await t!.resultados()).toEqual([])
  })
})

describe('tu juez: lo que decides ante cada resultado queda apuntado, con el resultado que tenías delante', () => {
  // cada turno toca un fichero y corre npm test, que pasa o falla según el guion; 'colgada' no acaba nunca, 'niega' se niega
  // (acaba en error, con su turno) y 'cae' se cae antes de acabar (sin turno)
  const guion = (...turnos: ('pasa' | 'falla' | 'colgada' | 'niega' | 'cae')[]) => sesiones(async (o, _texto, n) => {
    const toca = turnos[n] ?? 'pasa'
    if (toca === 'colgada') return new Promise<string>(() => {})
    if (toca === 'niega') return 'refusal'
    if (toca === 'cae') throw new Error('se cayó')
    o.alEvento({ tipo: 'herramienta', id: `e${n}`, clase: 'edit', rutas: ['src/a.ts'], estado: 'completed' })
    o.alEvento({ tipo: 'herramienta', id: `p${n}`, clase: 'execute', titulo: 'npm test', orden: 'npm test', estado: 'in_progress' })
    o.alEvento({ tipo: 'herramienta', id: `p${n}`, clase: 'execute', estado: toca === 'pasa' ? 'completed' : 'failed' })
    o.alEvento({ tipo: 'texto', texto: 'Hecho.' })
    return 'end_turn'
  })
  const lista = async (s: ReturnType<typeof sesiones>, o: { carpeta?: string | null; arena?: string; ops?: OperacionesCopia } = {}) => {
    const tl = t ?? crear(s.abrir, o.ops ?? copiasFalsas().ops)
    const tarea = tl.crear({ motor, carpeta: o.carpeta === undefined ? '/proyecto' : o.carpeta, texto: 'Arregla el login', ...(o.arena ? { arena: o.arena } : {}) })
    await turnos(tarea.id, 1)
    return tarea.id
  }
  const decisiones = (id: string) => t!.lista().find((x) => x.id === id)!.decisiones
  const libro = async () => (await readFile(join(dir, 'resultados.jsonl'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l) as Resultado)
  const ultimaDe = async (id: string) => (await libro()).filter((r) => r.tarea === id).at(-1)!

  it('aplicar es aceptar, con el recibo que tenías delante; deshacer también se apunta, y la última línea del libro las lleva todas', async () => {
    const id = await lista(guion('falla'))
    reloj = 2000
    expect(await t!.aplicar(id)).toMatchObject({ ok: true })
    const aceptar = { que: 'aceptar', cuando: 2000, turno: 1, ante: 'falla', ficheros: 1, modelo: null, modo: 'carpeta' }
    expect(decisiones(id)).toEqual([aceptar])
    reloj = 3000
    expect(await t!.deshacer(id)).toEqual({ ok: true })
    const deshacer = { que: 'deshacer', cuando: 3000, turno: 1, ante: 'falla', ficheros: 1, modelo: null }
    expect(decisiones(id)).toEqual([aceptar, deshacer])
    expect((await ultimaDe(id)).decisiones).toEqual([aceptar, deshacer])
    expect((await t!.resultados())[0].decisiones).toEqual([aceptar, deshacer])
  })

  it('lo que no llegó a pasar no se apunta: aplicar que choca o deshacer sin nada aplicado', async () => {
    const ops = copiasFalsas().ops
    const id = await lista(guion('pasa'), { ops })
    ;(ops.aplicar as any).mockResolvedValueOnce({ ok: false, ficheros: ['a.txt'], mensaje: 'x' })
    expect(await t!.aplicar(id)).toMatchObject({ ok: false })
    expect(await t!.deshacer(id)).toMatchObject({ ok: false })
    expect(decisiones(id)).toBeUndefined()
  })

  it('guardar en su rama y exportar también son aceptar, cada uno con su modo', async () => {
    const s = guion('pasa', 'pasa')
    const enRama = await lista(s)
    expect(await t!.guardarEnRama(enRama)).toMatchObject({ ok: true })
    expect(decisiones(enRama)).toEqual([expect.objectContaining({ que: 'aceptar', ante: 'verificado', modo: 'rama' })])
    const nueva = await lista(s, { carpeta: null })
    expect(await t!.exportar(nueva, '/x')).toEqual({ ok: true })
    expect(decisiones(nueva)).toEqual([expect.objectContaining({ que: 'aceptar', modo: 'exportada' })])
    expect((await ultimaDe(nueva)).decisiones).toEqual(decisiones(nueva))
  })

  it('volver a escribir tras un resultado es corregirlo: se apunta con lo que escribiste, recortado y sin secretos, y el libro lo recibe ya', async () => {
    const id = await lista(guion('falla', 'pasa'))
    reloj = 5000
    await t!.seguir(id, `no, usa la clave sk-abcdefghijklmnopqrstuvwxyz para el login ${'y más '.repeat(80)}`)
    const [d] = decisiones(id)!
    expect(d).toMatchObject({ que: 'corregir', cuando: 5000, turno: 1, ante: 'falla' })
    expect(d.texto).toMatch(/^no, usa la clave sk-«oculto» para el login y más/)
    expect(d.texto).not.toContain('sk-abc')
    expect(Array.from(d.texto!).length).toBeLessThanOrEqual(300)
    // el libro la recibe en el momento, en una línea con el resultado tal como estaba (no el del turno que empieza)
    expect((await libro()).filter((r) => r.tarea === id).find((r) => r.decisiones)).toMatchObject({ estado: 'falla', turnos: 1, decisiones: [d] })
    await turnos(id, 2)
    expect((await ultimaDe(id)).decisiones).toEqual([d])
    // con la tarea quieta, corregir es seguir: también se apunta, ahora ante el turno 2
    await t!.corregir(id, 'otra cosa')
    expect(decisiones(id)!.map((x) => [x.que, x.turno, x.ante, x.texto])).toEqual([['corregir', 1, 'falla', d.texto], ['corregir', 2, 'verificado', 'otra cosa']])
  })

  it('ante dice también si acabó en error; sin ningún turno acabado no hay resultado que juzgar', async () => {
    const s = guion('niega', 'pasa', 'cae', 'pasa')
    const tl = crear(s.abrir)
    const negada = tl.crear({ motor, carpeta: '/proyecto', texto: 'x' })
    await esperar(negada.id, 'error')
    await tl.seguir(negada.id, 'hazlo')
    expect(decisiones(negada.id)).toEqual([expect.objectContaining({ que: 'corregir', turno: 1, ante: 'error' })])
    await turnos(negada.id, 2)
    const caida = tl.crear({ motor, carpeta: '/proyecto', texto: 'y' })
    await esperar(caida.id, 'error')
    expect(tl.lista().find((x) => x.id === caida.id)!.turnos).toBe(0)
    await tl.seguir(caida.id, 'otra vez')
    await turnos(caida.id, 1)
    expect(decisiones(caida.id)).toBeUndefined()
  })

  it('corregir mientras trabaja no se apunta: aún no hay resultado que juzgar', async () => {
    const id = await lista(guion('pasa', 'colgada', 'colgada'))
    await t!.seguir(id, 'añade un test')
    await esperar(id, 'trabajando')
    await t!.corregir(id, 'en caliente')
    expect(decisiones(id)!.map((x) => x.que)).toEqual(['corregir'])
    // y en el primer turno, tampoco
    const otra = t!.crear({ motor, carpeta: '/proyecto', texto: 'x' })
    await esperar(otra.id, 'trabajando')
    await t!.corregir(otra.id, 'cuidado')
    expect(decisiones(otra.id)).toBeUndefined()
  })

  it('volver a un turno anterior se apunta con el resultado de delante, y el libro lo recibe ya; si no se pudo volver, no', async () => {
    const ops = copiasFalsas().ops
    const id = await lista(guion('pasa'), { ops })
    expect(await t!.deshacerTurno(id, 'abc1234')).toEqual({ ok: true })
    expect((await ultimaDe(id)).decisiones).toEqual([expect.objectContaining({ que: 'volver', ante: 'verificado', turno: 1 })])
    ;(ops.puntos as any).mockResolvedValue([{ sha: 'aaa1111', mensaje: 'Esme: turno 1', turno: 1 }, { sha: 'bbb2222', mensaje: 'Esme: turno 2', turno: 2 }])
    expect(await t!.deshacerUltimoTurno(id)).toMatchObject({ ok: true })
    ;(ops.volver as any).mockRejectedValueOnce(new Error('no'))
    expect(await t!.deshacerTurno(id, 'abc1234')).toMatchObject({ ok: false })
    expect(decisiones(id)!.map((x) => [x.que, x.ante])).toEqual([['volver', 'verificado'], ['volver', 'verificado']])
    expect((await ultimaDe(id)).decisiones).toEqual(decisiones(id))
  })

  it('descartar sin aplicar es un «no» que el libro guarda en su línea final, aunque la tarea se borre', async () => {
    const id = await lista(guion('falla'))
    reloj = 9000
    await t!.descartar(id)
    const rs = await t!.resultados()
    expect(rs.map((r) => r.tarea)).toEqual([id])
    expect(rs[0].decisiones).toEqual([{ que: 'descartar', cuando: 9000, turno: 1, ante: 'falla', ficheros: 1, modelo: null }])
    expect(rs[0].estado).toBe('falla')
    expect((await libro()).filter((r) => r.tarea === id)).toHaveLength(2)   // la del turno y la final
  })

  it('descartarla mientras trabaja en otro turno: la línea final dice que se paró, y la decisión, ante qué resultado', async () => {
    const id = await lista(guion('pasa', 'colgada'))
    await t!.seguir(id, 'sigue')
    await esperar(id, 'trabajando')
    await t!.descartar(id)
    const ultima = await ultimaDe(id)
    expect(ultima.estado).toBe('parada')
    expect(ultima.decisiones!.map((x) => [x.que, x.ante])).toEqual([['corregir', 'verificado'], ['descartar', 'verificado']])
  })

  it('descartar lo aplicado, una tarea sin turnos o una revisión del consejo no apunta nada ni deja línea', async () => {
    const s = guion('pasa', 'pasa', 'colgada')
    const aplicada = await lista(s)
    await t!.aplicar(aplicada)
    await t!.descartar(aplicada)
    const revisor = await lista(s, { carpeta: null, arena: 'consejo:xyz' })
    await t!.descartar(revisor)
    const lineas = await libro()
    expect(lineas.filter((r) => r.tarea === aplicada).at(-1)!.decisiones!.map((x) => x.que)).toEqual(['aceptar'])
    expect(lineas.filter((r) => r.tarea === aplicada)).toHaveLength(2)
    expect(lineas.some((r) => r.tarea === revisor)).toBe(false)
    const sinTurnos = t!.crear({ motor, carpeta: '/proyecto', texto: 'x' })
    await t!.descartar(sinTurnos.id)
    expect((await libro()).some((r) => r.tarea === sinTurnos.id)).toBe(false)
  })

  it('los hilos de un proyecto no apuntan nada: también los mueve la coordinadora, que no eres tú', async () => {
    crear(guion('pasa').abrir)
    const hilo = t!.crear({ motor, carpeta: '/proyecto', texto: 'Arregla el login', origen: 'proyecto' })
    await turnos(hilo.id, 1)
    expect(await t!.aplicar(hilo.id)).toMatchObject({ ok: true })
    expect(decisiones(hilo.id)).toBeUndefined()
  })

  it('las decisiones sobreviven a cerrar y abrir (tareas.json), y una rota se cae sola al cargar', async () => {
    const id = await lista(guion('pasa'))
    await t!.aplicar(id)
    const antes = decisiones(id)
    t!.cerrarTodo()
    const guardado = JSON.parse(await readFile(join(dir, 'tareas.json'), 'utf8'))
    expect(guardado[0].decisiones).toEqual(antes)
    guardado[0].decisiones.push({ que: 'aceptar', cuando: 'luego' }, 'basura')
    await writeFile(join(dir, 'tareas.json'), JSON.stringify(guardado))
    const otro = new Taller({ dir, emitir: () => {}, copias: copiasFalsas().ops, ahora: () => reloj }); t = otro
    await otro.cargar()
    expect(otro.lista()[0].decisiones).toEqual(antes)
  })

  it('tu juez: cuánto coincide el recibo con lo que decides, desde el primer día', async () => {
    const s = guion('pasa', 'falla', 'pasa')
    const a = await lista(s)
    await t!.aplicar(a)   // verificado y aceptado: acierta
    const b = await lista(s)
    await t!.descartar(b)   // falla y descartado: acierta
    const c = await lista(s)
    await t!.descartar(c)   // verificado y descartado: falla
    expect(await t!.tuJuez()).toEqual({ muestras: 3, juzgadas: 3, aciertos: 2, tasa: 2 / 3, abstenciones: 0, fiable: false })
  })
})

describe('el plan de vuelo: la tarea lo lleva y, al acabar, lo contrasta con lo que pasó', () => {
  const plan = (texto: string) => planDeVuelo({ id: 'p1', ahora: 0, texto, motor: { id: 'falso', nombre: 'Falso' }, comprobar: null, resultados: [] })
  it('el recibo del primer encargo dice cuánto tardó frente a lo previsto, y el libro guarda el plan con lo real', async () => {
    const s = sesiones(async (o) => { reloj += 5000; o.alEvento({ tipo: 'texto', texto: 'hecho' }); return 'end_turn' })
    const texto = 'Escribe un correo a los clientes'
    const tk = crear(s.abrir).crear({ motor, carpeta: '/proyecto', texto, plan: plan(texto) })
    await turnos(tk.id, 1)
    const x = t!.lista().find((y) => y.id === tk.id)!
    expect(x.contraste).toMatchObject({ quien: { igual: true }, tiempo: { real: 5000 }, comprobacion: { plan: 'tu' } })
    expect(x.contraste!.frase).toContain('Tardó')
    const [r] = await t!.resultados()
    const { p50, lo, hi } = x.plan!.tiempo
    expect(r.plan).toMatchObject({ tiempo: { p50, lo, hi }, real: { ms: 5000 } })
  })
  it('un plan llega a una tarea solo antes de su primer turno, y no pisa el que ya lleva', async () => {
    const s = sesiones(async () => 'end_turn')
    const tl = crear(s.abrir)
    const a = tl.crear({ motor, carpeta: null, texto: 'Haz un plan para la mudanza' })
    expect(tl.adjuntarPlan(a.id, plan('Haz un plan para la mudanza'))).toBe(true)
    expect(tl.adjuntarPlan(a.id, plan('otro'))).toBe(false)
    const b = tl.crear({ motor, carpeta: null, texto: 'Investiga las baterías de sodio' })
    await turnos(b.id, 1)
    expect(tl.adjuntarPlan(b.id, plan('Investiga las baterías de sodio'))).toBe(false)
    expect(tl.adjuntarPlan('nohay00', plan('x'))).toBe(false)
  })
})

describe('varios futuros: el mismo encargo a varias IAs a la vez, y te quedas con la que pasa', () => {
  const A: MotorElegido = { id: 'a', nombre: 'A', comando: 'motor-a', args: ['acp'] }
  const B: MotorElegido = { id: 'b', nombre: 'B', comando: 'motor-b', args: ['acp'] }
  // A arregla y pasa npm test; B falla la suya o, con `colgada`, trabaja hasta que la paran
  const guion = (o: { colgada?: boolean } = {}) => vi.fn<AbrirSesion>(async (s) => {
    const esA = [s.comando, ...s.args].join(' ').includes('motor-a')
    let soltar: ((x: string) => void) | null = null
    return { cerrar: vi.fn(), configurar: vi.fn(async () => {}), cancelar: vi.fn(async () => { soltar?.('cancelled') }),
      preguntar: async () => {
        if (!esA && o.colgada) return new Promise<string>((r) => { soltar = r })
        s.alEvento({ tipo: 'herramienta', id: 'e', clase: 'edit', rutas: ['src/a.ts'], estado: 'completed' })
        s.alEvento({ tipo: 'herramienta', id: 'p', clase: 'execute', titulo: 'npm test', orden: 'npm test', estado: 'in_progress' })
        s.alEvento({ tipo: 'herramienta', id: 'p', clase: 'execute', estado: esA ? 'completed' : 'failed' })
        s.alEvento({ tipo: 'texto', texto: 'Hecho.' })
        return 'end_turn'
      } } satisfies SesionMotor
  })
  const conCambios = () => {
    const { ops } = copiasFalsas()
    ops.cambios = vi.fn(async () => ({ ficheros: 1, mas: 3, menos: 1, lista: [{ ruta: 'src/a.ts', mas: 3, menos: 1, binario: false }] }))
    return ops
  }
  const veredictosEn = async () => (await readFile(join(dir, 'veredictos.jsonl'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l))

  it('arriba la que pasó; al quedarte con ella se aplica y la otra se descarta como un «no» a su IA', async () => {
    const tl = crear(guion(), conCambios())
    const { arena, tareas } = tl.futuros({ texto: 'Arregla el login', carpeta: '/proyecto', candidatos: [{ motor: A }, { motor: B }] })
    expect(arena).toMatch(/^futuros:/)
    expect(tareas.map((x) => x.arena)).toEqual([arena, arena])
    for (const x of tareas) await turnos(x.id, 1)
    const f = tl.estadoFuturos(arena)
    expect(f.arriba).toBe(tareas[0].id)
    expect(f.futuros.map((x) => x.escalon)).toEqual(['comprobada', 'falla'])
    expect(await tl.quedarseCon(arena, tareas[1].id + 'x')).toMatchObject({ ok: false })
    expect(await tl.quedarseCon(arena, tareas[0].id)).toEqual({ ok: true, aplicada: true, ficheros: 1, descartadas: 1 })
    expect(tl.lista().map((x) => x.id)).toEqual([tareas[0].id])
    expect(await veredictosEn()).toMatchObject([{ motor: 'a', exito: true }, { motor: 'b', exito: false }])
    expect((await veredictosEn())[1].retirado).toBeUndefined()
  })
  it('con pararAlComprobar, la que pasa para a las demás, y descartarlas no culpa a su IA', async () => {
    const tl = crear(guion({ colgada: true }), conCambios())
    const { arena, tareas } = tl.futuros({ texto: 'Arregla el login', carpeta: '/proyecto', candidatos: [{ motor: A }, { motor: B }], pararAlComprobar: true })
    await turnos(tareas[0].id, 1)
    await esperar(tareas[1].id, 'parada')
    expect(tl.lista().find((x) => x.id === tareas[1].id)?.apartada).toBe(true)
    expect(tl.estadoFuturos(arena).frase).toContain('Esme paró la otra')
    expect(await tl.quedarseCon(arena, tareas[0].id)).toMatchObject({ ok: true, descartadas: 1 })
    const vs = await veredictosEn()
    expect(vs.filter((v) => v.motor === 'b').every((v) => v.retirado === true)).toBe(true)
  })
  it('quedarte con un futuro que no se lleva a ninguna parte también es aceptarlo; las otras, descartarlas (sin culpa si también pasó)', async () => {
    const tl = crear(guion(), conCambios())
    const { arena, tareas } = tl.futuros({ texto: 'Arregla el login', carpeta: null, candidatos: [{ motor: A }, { motor: B }, { motor: A }] })
    for (const x of tareas) await turnos(x.id, 1)
    expect(await tl.quedarseCon(arena, tareas[0].id)).toEqual({ ok: true, aplicada: false, ficheros: 0, descartadas: 2 })
    expect(tl.lista()[0].decisiones).toEqual([expect.objectContaining({ que: 'aceptar', ante: 'verificado' })])
    expect(tl.lista()[0].decisiones![0]).not.toHaveProperty('modo')
    const rs = await tl.resultados()
    const de = (id: string) => rs.find((r) => r.tarea === id)!.decisiones
    expect(de(tareas[0].id)).toEqual(tl.lista()[0].decisiones)
    expect(de(tareas[1].id)).toEqual([expect.objectContaining({ que: 'descartar', ante: 'falla' })])
    expect(de(tareas[1].id)![0]).not.toHaveProperty('sinCulpa')
    expect(de(tareas[2].id)).toEqual([expect.objectContaining({ que: 'descartar', ante: 'verificado', sinCulpa: true })])
  })
  it('hacen falta al menos dos', () => {
    expect(() => crear(guion()).futuros({ texto: 'x', carpeta: null, candidatos: [{ motor: A }] })).toThrow('al menos dos')
  })
})

describe('Esme sin ti: lo cortado se retoma donde iba', () => {
  // un motor que se queda trabajando hasta que la app se cierra: la promesa no se resuelve nunca
  const colgado = () => sesiones(async (o) => { o.alEvento({ tipo: 'texto', texto: 'a medias' }); return new Promise<string>(() => {}) })
  const cargarOtro = async (extra: object = {}) => { const b = new Taller({ dir, emitir: (canal, dato) => { emisiones.push({ canal, dato }) }, copias: copiasFalsas().ops, ahora: () => reloj, ...extra }); t = b; await b.cargar(); return b }

  it('un cierre limpio deja la tarea cortada «por cierre», sin contar caída', async () => {
    const a = crear(colgado().abrir)
    const tarea = a.crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'trabajando')
    reloj = 5000
    a.cerrarTodo()
    const b = await cargarOtro()
    expect(b.lista()[0]).toMatchObject({ estado: 'parada', cortada: { cuando: 5000, por: 'cierre', caidas: 0 } })
  })

  it('el ordenador que se apaga queda dicho', async () => {
    const a = crear(colgado().abrir)
    const tarea = a.crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'trabajando')
    a.cerrarTodo('apagado')
    expect((await cargarOtro()).lista()[0].cortada).toMatchObject({ por: 'apagado', caidas: 0 })
  })

  it('sin la marca de cierre es una caída, y las caídas seguidas se suman', async () => {
    const a = crear(colgado().abrir)
    const tarea = a.crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'trabajando')
    a.cerrarTodo(); await rm(join(dir, 'cierre.json'))   // como si Esme se hubiera caído
    const b = await cargarOtro()
    expect(b.lista()[0].cortada).toMatchObject({ por: 'caida', caidas: 1 })
    // otra caída sin haber terminado el turno: la cuenta sigue
    const guardado = JSON.parse(await readFile(join(dir, 'tareas.json'), 'utf8'))
    guardado[0].estado = 'trabajando'; guardado[0].cortada = { cuando: 1, por: 'caida', caidas: 1 }
    b.cerrarTodo(); await writeFile(join(dir, 'tareas.json'), JSON.stringify(guardado)); await rm(join(dir, 'cierre.json'))
    expect((await cargarOtro()).lista()[0].cortada).toMatchObject({ por: 'caida', caidas: 2 })
  })

  it('lo cortado queda en disco al cargar, antes de borrar la marca: otra caída en seguida no lo cambia', async () => {
    const a = crear(colgado().abrir)
    const tarea = a.crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'trabajando')
    reloj = 5000
    a.cerrarTodo()
    await cargarOtro()   // y esta Esme se cae sin guardar nada más
    const enDisco = JSON.parse(await readFile(join(dir, 'tareas.json'), 'utf8'))
    expect(enDisco[0]).toMatchObject({ estado: 'parada', cortada: { cuando: 5000, por: 'cierre', caidas: 0 } })
  })

  it('la marca de cierre se usa una vez: la caída siguiente no la hereda', async () => {
    const a = crear(colgado().abrir)
    const tarea = a.crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'trabajando')
    a.cerrarTodo()
    const b = await cargarOtro()
    await expect(stat(join(dir, 'cierre.json'))).rejects.toThrow()
    b.cerrarTodo()   // vuelve a dejar marca: la siguiente carga es un cierre limpio
    await expect(stat(join(dir, 'cierre.json'))).resolves.toBeTruthy()
  })

  it('lo parado por ti no es una tarea cortada', async () => {
    const s = sesiones(async () => 'cancelled')
    const a = crear(s.abrir)
    const tarea = a.crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'parada')
    a.cerrarTodo()
    expect((await cargarOtro()).lista()[0].cortada).toBeUndefined()
  })

  it('retomar repite el pedido cortado en una conversación nueva, con lo de antes y sin apuntarlo como tuyo', async () => {
    // primer turno entero, segundo cortado por el cierre
    let n = 0
    const a = crear(sesiones(async (o) => { if (n++ === 0) { o.alEvento({ texto: 'hecho el primero', tipo: 'texto' }); return 'end_turn' } return new Promise<string>(() => {}) }).abrir)
    const tarea = a.crear({ motor, carpeta: null, texto: 'Arregla el login' })
    await turnos(tarea.id, 1)
    await a.seguir(tarea.id, 'ahora los tests')
    await esperar(tarea.id, 'trabajando')
    a.cerrarTodo()
    const mensajes: string[] = []
    const s = sesiones(async (_o, texto) => { mensajes.push(texto); return 'end_turn' })
    const b = await cargarOtro({ abrirSesion: s.abrir, resolverMotor: async () => motor })
    await b.retomar(tarea.id)
    await turnos(tarea.id, 2)
    expect(s.abrir).toHaveBeenCalledTimes(1)
    expect(mensajes).toHaveLength(1)
    expect(mensajes[0]).toContain('se cerró a mitad de este turno')
    expect(mensajes[0]).toContain('hecho el primero')            // lo hablado hasta el corte
    expect(mensajes[0].endsWith('ahora los tests')).toBe(true)   // y el pedido cortado, detrás
    expect(mensajes[0].split('ahora los tests')).toHaveLength(2)   // una vez: la nota no lo cuenta como un turno ya hecho
    const ev = await b.eventos(tarea.id)
    expect(ev.filter((e) => e.tipo === 'usuario').map((e) => (e as { texto: string }).texto)).toEqual(['Arregla el login', 'ahora los tests'])
    expect(ev.find((e) => e.tipo === 'retomada')).toMatchObject({ por: 'cierre', texto: 'Esme se cerró con esta tarea a medias: sigue donde iba.' })
    expect(b.lista()[0].cortada).toBeUndefined()   // el turno acabó: ya no está cortada
  })

  it('cortada antes de que la IA tuviera nada, retomar es empezar como la primera vez', async () => {
    const a = crear(sesiones(async () => new Promise<string>(() => {})).abrir)
    const tarea = a.crear({ motor, carpeta: null, texto: 'Escribe el informe' })
    await esperar(tarea.id, 'trabajando')
    a.cerrarTodo()
    // se borran sus eventos: como si se hubiera cortado mientras preparaba la copia
    await writeFile(join(dir, `${tarea.id}.jsonl`), '')
    const mensajes: string[] = []
    const b = await cargarOtro({ abrirSesion: sesiones(async (_o, texto) => { mensajes.push(texto); return 'end_turn' }).abrir, resolverMotor: async () => motor })
    await b.retomar(tarea.id)
    await turnos(tarea.id, 1)
    expect(mensajes[0]).toContain('Escribe el informe')
    expect(mensajes[0]).not.toContain('se cerró a mitad')
    expect((await b.eventos(tarea.id)).filter((e) => e.tipo === 'usuario')).toHaveLength(1)
  })

  it('no se retoma lo que no se cortó, y retomar dos veces no lanza dos turnos', async () => {
    const s = sesiones(async () => 'end_turn')
    const a = crear(s.abrir)
    const tarea = a.crear({ motor, carpeta: null, texto: 'x' })
    await turnos(tarea.id, 1)
    await expect(a.retomar(tarea.id)).rejects.toThrow('no se cortó')
  })

  it('lo cortado que decides dejar parada ya no te espera: se queda parada sin más, también al volver a abrir', async () => {
    const a = crear(colgado().abrir)
    const tarea = a.crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'trabajando')
    a.cerrarTodo()
    const b = await cargarOtro({ resolverMotor: async () => motor })
    expect(b.lista()[0]).toMatchObject({ estado: 'parada', cortada: { por: 'cierre' } })
    b.dejarCorte(tarea.id)
    expect(b.lista()[0].estado).toBe('parada')
    expect(b.lista()[0].cortada).toBeUndefined()
    await expect(b.retomar(tarea.id)).rejects.toThrow('no se cortó')
    b.cerrarTodo()
    expect((await cargarOtro()).lista()[0].cortada).toBeUndefined()
  })

  it('si su IA ya no está, retomar dice cuál por su proveedor (nunca el programa) y que sigas con otra', async () => {
    const gm: MotorElegido = { id: 'gemini', nombre: 'Gemini CLI', comando: 'gm', args: [] }
    const a = crear(colgado().abrir)
    const tarea = a.crear({ motor: gm, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'trabajando')
    a.cerrarTodo()
    const b = await cargarOtro({ resolverMotor: async () => null })
    await expect(b.retomar(tarea.id)).rejects.toThrow('La IA «Gemini» ya no está en este ordenador: sigue con otra.')
    expect(b.lista()[0]).toMatchObject({ estado: 'parada', cortada: { por: 'cierre' } })
  })

  it('dejar parada lo que no se cortó, o lo que ya trabaja otra vez, no cambia nada', async () => {
    const a = crear(colgado().abrir)
    const tarea = a.crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'trabajando')
    a.dejarCorte(tarea.id)
    expect(a.lista()[0].estado).toBe('trabajando')
    a.cerrarTodo()
    const b = await cargarOtro({ abrirSesion: colgado().abrir, resolverMotor: async () => motor })
    await b.retomar(tarea.id)
    await esperar(tarea.id, 'trabajando')
    b.dejarCorte(tarea.id)   // ya sigue: su marca es lo que cuenta la caída si vuelve a cortarse
    expect(b.lista()[0]).toMatchObject({ estado: 'trabajando', cortada: { por: 'cierre' } })
  })

  it('una caída al retomar suma otra caída (la tarea no se da por terminada)', async () => {
    const a = crear(colgado().abrir)
    const tarea = a.crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'trabajando')
    a.cerrarTodo(); await rm(join(dir, 'cierre.json'))
    const b = await cargarOtro({ abrirSesion: colgado().abrir, resolverMotor: async () => motor })
    await b.retomar(tarea.id)
    await esperar(tarea.id, 'trabajando')
    b.cerrarTodo(); await rm(join(dir, 'cierre.json'))
    expect((await cargarOtro()).lista()[0].cortada).toMatchObject({ por: 'caida', caidas: 2 })
  })

  it('al despertar el ordenador, el vigilante no da por muerta a una IA que solo estaba dormida', async () => {
    const s = sesiones(async () => new Promise<string>(() => {}))
    const tarea = crear(s.abrir, undefined, { vigilarMs: 5, silencioMs: 60_000 }).crear({ motor, carpeta: null, texto: 'x' })
    await esperar(tarea.id, 'trabajando')
    reloj += 8 * 60 * 60_000   // una noche con la tapa cerrada
    t!.despertar()
    await new Promise((r) => setTimeout(r, 60))
    expect(t!.lista()[0].estado).toBe('trabajando')
    reloj += 40 * 60_000   // y después, media hora larga de silencio de verdad
    await vi.waitFor(() => expect(t!.lista()[0].estado).toBe('error'), { timeout: 3000 })
  })
})

// El genoma también llega a lo que se abre: el razonamiento del nivel va escrito en la configuración de la tarea (cada
// IA lo lee de ahí sin saber del genoma), y la mochila de Claude Code viaja solo si la variante la cambia.
describe('Taller: el genoma en el esfuerzo y en la mochila', () => {
  it('lo que la variante cambia de un nivel va escrito en la configuración que recibe la IA; lo fijado a mano manda', async () => {
    const s = sesiones(async () => 'end_turn')
    const taller = crear(s.abrir)
    expect(taller.genoma.activar({ 'esfuerzo.perfiles.normal.razonamiento': 'low' }, 'Normal razona poco').ok).toBe(true)
    const a = taller.crear({ motor, carpeta: null, texto: 'Resume esto', config: { esfuerzo: 'normal' } })
    await esperar(a.id, 'lista')
    expect(s.abrir.mock.calls[0][0].config).toEqual({ esfuerzo: 'normal', razonamiento: 'low' })
    const b = taller.crear({ motor, carpeta: null, texto: 'Resume lo otro', config: { esfuerzo: 'normal', razonamiento: 'high' } })
    await esperar(b.id, 'lista')
    expect(s.abrir.mock.calls[1][0].config).toEqual({ esfuerzo: 'normal', razonamiento: 'high' })
  })

  it('la mochila del genoma viaja solo cuando no es la de la base', async () => {
    const s = sesiones(async () => 'end_turn')
    const taller = crear(s.abrir)
    const a = taller.crear({ motor, carpeta: null, texto: 'Uno' })
    await esperar(a.id, 'lista')
    expect('herramientas' in s.abrir.mock.calls[0][0]).toBe(false)
    taller.genoma.activar({ 'herramientas.deTrabajo': ['Bash', 'Read', 'Edit', 'Write', 'ToolSearch'] }, 'sin la red ni los cuadernos')
    const b = taller.crear({ motor, carpeta: null, texto: 'Dos' })
    await esperar(b.id, 'lista')
    expect(s.abrir.mock.calls[1][0].herramientas).toEqual(['Bash', 'Read', 'Edit', 'Write', 'ToolSearch'])
  })

  it('lo que la variante cambia del motor propio viaja entero, y solo cuando no es lo de la base', async () => {
    const s = sesiones(async () => 'end_turn')
    const taller = crear(s.abrir)
    const a = taller.crear({ motor, carpeta: null, texto: 'Uno' })
    await esperar(a.id, 'lista')
    expect('propio' in s.abrir.mock.calls[0][0]).toBe(false)
    taller.genoma.activar({ 'propio.lineas': 400, 'propio.pasos': 40 }, 'lee en trozos más cortos')
    const b = taller.crear({ motor, carpeta: null, texto: 'Dos' })
    await esperar(b.id, 'lista')
    expect(s.abrir.mock.calls[1][0].propio).toEqual({ ...GENOMA_BASE.propio, lineas: 400, pasos: 40 })
  })
})
