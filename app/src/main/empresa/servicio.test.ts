import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { generateKeyPairSync } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Taller, type AbrirSesion, type MotorElegido, type OperacionesCopia, type SesionMotor } from '../taller/taller'
import type { Consumo } from '../uso/registro'
import { firmarPolitica, huellaDe } from './firma'
import { antesDeCrearTarea, fijarControl, hechoDeFuera, permisoDeEmpresa, VetoDeOrganizacion } from './gancho'
import { ServicioEmpresa, rutasDeSistema } from './servicio'
import { verificar } from './auditoria'

// Llaves de usar y tirar, hechas aquí. Ninguna llave real.
const par = () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  return { pub: publicKey.export({ type: 'spki', format: 'pem' }).toString(), priv: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() }
}
const ORG = par(), OTRA = par()
const politica = (version: number, extra: object = {}, llaves = ORG) =>
  firmarPolitica({ formato: 'esme-politica/1', organizacion: { id: 'acme', nombre: 'Acme' }, version, ...extra }, llaves.priv, llaves.pub)

const AHORA = new Date(2026, 10, 14, 12, 0, 0).getTime()
let dir = ''
let consumos: Consumo[] = []
let t: Taller | null = null
const gasto = (usd: number, tarea?: string): Consumo => ({ ts: AHORA - 1000, proveedor: 'p', modelo: 'm', entrada: 0, salida: 0, origen: 'taller', costeDirecto: { cantidad: usd, moneda: 'USD' }, ...(tarea ? { tarea } : {}) })
const servicio = (o: { sistema?: string[] } = {}) => new ServicioEmpresa({
  dir: join(dir, 'empresa'), consumos: () => consumos, precio: () => undefined, quien: () => 'ana', casa: '/home/ana', sinMayusculas: false,
  ahora: () => AHORA, local: (id) => id === 'ollama', tarea: (id) => t?.lista().find((x) => x.id === id), ...(o.sistema ? { sistema: o.sistema } : {}),
})

beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'esme-empresa-')); consumos = [] })
afterEach(async () => { t?.cerrarTodo(); t = null; fijarControl(null); await rm(dir, { recursive: true, force: true }) })

describe('sin organización, Esme sola no cambia', () => {
  it('sin política: nada vetado, nada anotado, se puede «quitar» (no hay nada)', () => {
    const s = servicio()
    expect(s.estado()).toMatchObject({ organizacion: null, version: null, reglas: [], aviso: null, gestionada: false, registro: { entradas: 0 } })
    expect(s.antesDeLanzar({ motor: 'claude-code', carpeta: '/x', esfuerzo: 'maximo' }).permitido).toBe(true)
    s.alHecho({ tipo: 'lanzar', tarea: 't1', motor: 'claude-code' })
    expect(s.auditoria.leer()).toEqual([])
    expect(s.quitar().ok).toBe(true)
  })
})

describe('cargar, guardar y quitar la política', () => {
  it('carga una firmada, la guarda, la enseña en frases y lo anota', () => {
    const s = servicio()
    const r = s.cargarPolitica(politica(2, { esfuerzoMaximo: 'normal' }))
    expect(r).toMatchObject({ ok: true, estado: { organizacion: { id: 'acme', nombre: 'Acme' }, version: 2, huella: huellaDe(ORG.pub), sePuedeQuitar: false } })
    expect(r.ok && r.estado.reglas).toContain('Esfuerzo hasta «Normal».')
    expect(s.auditoria.leer()).toEqual([expect.objectContaining({ tipo: 'politica', organizacion: 'acme', version: 2, quien: 'ana' })])
    // al abrir otra vez Esme sigue en vigor
    expect(servicio().estado()).toMatchObject({ version: 2, aviso: null })
  })
  it('una tarea que trabajó fuera (donde/) queda anotada por la clase del sitio y una huella mezclada con la organización', () => {
    const s = servicio()
    s.cargarPolitica(politica(1, {}))
    s.alHecho({ tipo: 'fuera', tarea: 't1', clase: 'ssh', huella: '0123456789abcdef' })
    const e = s.auditoria.leer().find((x) => x.tipo === 'fuera')!
    expect(e).toMatchObject({ tipo: 'fuera', tarea: 't1', donde: 'ssh' })
    expect(e.huella).toMatch(/^[0-9a-f]{16}$/)
    expect(e.huella).not.toBe('0123456789abcdef')
  })
  it('con la huella que dio la organización, otra llave no entra ni la primera vez', () => {
    expect(servicio().cargarPolitica(politica(1, {}, OTRA), huellaDe(ORG.pub))).toMatchObject({ ok: false })
  })
  it('anti-retroceso: ni una versión más vieja ni otra llave, aunque estén bien firmadas', () => {
    const s = servicio()
    s.cargarPolitica(politica(5))
    expect(s.cargarPolitica(politica(4, { permitirQuitar: true }))).toMatchObject({ ok: false, error: expect.stringContaining('más vieja') })
    expect(s.cargarPolitica(politica(9, { permitirQuitar: true }, OTRA))).toMatchObject({ ok: false, error: expect.stringContaining('otra llave') })
    expect(s.estado().version).toBe(5)
  })
  it('no se quita si la política no lo deja; una versión nueva que lo deje, sí', () => {
    const s = servicio()
    s.cargarPolitica(politica(1))
    expect(s.quitar()).toMatchObject({ ok: false, error: expect.stringContaining('no deja quitar') })
    s.cargarPolitica(politica(2, { permitirQuitar: true }))
    expect(s.quitar()).toMatchObject({ ok: true, estado: { organizacion: null } })
    expect(s.auditoria.leer().map((e) => e.tipo)).toEqual(['politica', 'politica', 'quitar'])
    expect(s.verificarAuditoria()).toMatchObject({ ok: true, entradas: 3 })
  })
  it('una política guardada y retocada a mano no vale: no empieza nada hasta cargar una buena', () => {
    servicio().cargarPolitica(politica(1, { proveedores: { vetados: ['claude'] } }))
    const f = join(dir, 'empresa', 'politica.json')
    const g = JSON.parse(readFileSync(f, 'utf8'))
    g.sobre = g.sobre.replace('"claude"', '"nadie"')
    writeFileSync(f, JSON.stringify(g))
    const s = servicio()
    expect(s.estado().aviso).toContain('no cuadra')
    expect(s.antesDeLanzar({ motor: 'codex', carpeta: null })).toMatchObject({ permitido: false, regla: 'politica-danada' })
    expect(s.quitar().ok).toBe(false)
    // la buena de la organización lo arregla, y la versión anclada sigue mandando
    expect(s.cargarPolitica(politica(1, { proveedores: { vetados: ['claude'] } })).ok).toBe(true)
    expect(s.antesDeLanzar({ motor: 'codex', carpeta: null }).permitido).toBe(true)
  })
  it('la que pone el administrador en el sistema manda: no se cambia ni se quita desde Esme', () => {
    const ruta = join(dir, 'sistema', 'politica.json')
    mkdirSync(join(dir, 'sistema')); writeFileSync(ruta, politica(3, { permitirQuitar: true, proveedores: { vetados: ['claude'] } }))
    const s = servicio({ sistema: [ruta] })
    expect(s.estado()).toMatchObject({ gestionada: true, version: 3, sePuedeQuitar: false })
    expect(s.cargarPolitica(politica(4)).ok).toBe(false)
    expect(s.quitar().ok).toBe(false)
    expect(s.antesDeLanzar({ motor: 'claude-code', carpeta: null }).permitido).toBe(false)
  })
  it('las rutas de sistema de cada plataforma', () => {
    expect(rutasDeSistema('linux', {})).toEqual(['/etc/esme/politica.json'])
    expect(rutasDeSistema('win32', { ProgramData: 'D:\\PD' })[0]).toContain('Esme')
    expect(rutasDeSistema('darwin', {})).toEqual(['/Library/Application Support/Esme/politica.json'])
  })
})

describe('el gasto', () => {
  it('avisa al 80 % y llega al tope al 100 %, con su frase', () => {
    const s = servicio()
    s.cargarPolitica(politica(1, { gasto: { personaDia: 10 } }))
    consumos = [gasto(8)]
    expect(s.gasto()).toMatchObject({ dia: 8, estado: 'aviso', frase: 'Llevas 8,00 $ de 10,00 $ al día (80 %).' })
    consumos = [gasto(10)]
    const s2 = servicio()   // sin la lectura de hace un momento
    expect(s2.gasto()).toMatchObject({ estado: 'tope', frase: expect.stringContaining('no empieza nada nuevo') })
    expect(s2.antesDeLanzar({ motor: 'codex', carpeta: null })).toMatchObject({ permitido: false, regla: 'gasto-dia' })
  })
  it('el tope por tarea para la tarea que lo pasa, una vez, y queda anotado; el aviso de gasto también', () => {
    const s = servicio()
    s.cargarPolitica(politica(1, { gasto: { personaDia: 10, tarea: 1 } }))
    expect(s.trasGastar('t1', 0.6)).toBe(false)
    consumos = [gasto(8.5)]
    expect(s.trasGastar('t1', 0.6)).toBe(true)
    expect(s.trasGastar('t1', 0.6)).toBe(false)
    const tipos = s.auditoria.leer().map((e) => [e.tipo, e.regla ?? e.periodo])
    expect(tipos).toEqual([['politica', undefined], ['aviso-gasto', 'dia'], ['bloqueo', 'gasto-tarea']])
  })
})

describe('exportar', () => {
  it('a JSONL que verifica y a CSV; nunca pisa un fichero ni escribe donde no toca', () => {
    const s = servicio()
    s.cargarPolitica(politica(1))
    const jsonl = join(dir, 'registro.jsonl')
    expect(s.exportar('jsonl', jsonl)).toMatchObject({ ok: true, entradas: 1 })
    expect(verificar(readFileSync(jsonl, 'utf8').split('\n')).ok).toBe(true)
    expect(s.exportar('jsonl', jsonl)).toMatchObject({ ok: false, error: expect.stringContaining('elige otro') })
    expect(s.exportar('csv', join(dir, 'registro.csv')).ok).toBe(true)
    expect(s.exportar('csv', join(dir, 'registro.txt')).ok).toBe(false)
    expect(s.exportar('csv', 'relativo.csv').ok).toBe(false)
    expect(s.exportar('pdf', join(dir, 'x.pdf')).ok).toBe(false)
  })
})

// ── Con el Taller de verdad: una tarea vetada no llega a lanzarse ──

const copiasFalsas = (): OperacionesCopia => ({
  crear: vi.fn(async (o: { id: string; dirCopias: string; carpeta: string | null }) => ({ id: o.id, ruta: join(o.dirCopias, o.id), rama: null, base: 'b', repo: null })) as never,
  cambios: vi.fn(async () => ({ ficheros: 0, mas: 0, menos: 0, lista: [] })), diff: vi.fn(async () => ({ texto: '', truncado: false })), quitar: vi.fn(async () => {}),
  parche: vi.fn(async () => ''), aplicar: vi.fn(async () => ({ ok: true as const })), commit: vi.fn(async () => 'abc'), exportar: vi.fn(async () => {}),
  puntos: vi.fn(async () => []), volver: vi.fn(async () => {}),
})
const CLAUDE: MotorElegido = { id: 'claude-code', nombre: 'Claude', comando: 'claude', args: [] }
const OTRO: MotorElegido = { id: 'falso', nombre: 'Falso', comando: 'falso', args: [] }

const conTaller = (s: ServicioEmpresa, guion: (o: Parameters<AbrirSesion>[0]) => Promise<string> = async () => 'end_turn') => {
  fijarControl(s)
  const ops = copiasFalsas()
  const abrir = vi.fn<AbrirSesion>(async (o) => ({ preguntar: () => guion(o), cancelar: async () => {}, cerrar: () => {}, configurar: async () => {} } satisfies SesionMotor))
  t = new Taller({ dir: join(dir, 'taller'), emitir: (canal, dato) => s.alTaller(canal, dato), abrirSesion: abrir, copias: ops, ahora: () => AHORA,
    entorno: () => ({ PATH: '/usr/bin', HOME: '/home/prueba' }), alHecho: (h) => s.alHecho(h),
    empresa: { antesDeCrear: antesDeCrearTarea, permiso: permisoDeEmpresa } })
  return { t, abrir, ops }
}

describe('el punto de control en el Taller', () => {
  it('una tarea con una IA vetada no se crea: ni copia, ni sesión, ni tarea; se dice por qué y queda anotado', async () => {
    const s = servicio()
    s.cargarPolitica(politica(1, { proveedores: { vetados: ['anthropic'] } }))
    const { t, abrir, ops } = conTaller(s)
    let error: unknown
    try { t.crear({ motor: CLAUDE, carpeta: '/home/ana/web', texto: 'arregla el login' }) } catch (e) { error = e }
    expect(error).toBeInstanceOf(VetoDeOrganizacion)
    expect((error as Error).message).toBe('Tu organización (Acme) no deja usar Claude.')
    expect(t.lista()).toEqual([])
    await new Promise((r) => setTimeout(r, 30))
    expect(abrir).not.toHaveBeenCalled()
    expect(ops.crear).not.toHaveBeenCalled()
    const ultima = s.auditoria.leer().at(-1)!
    expect(ultima).toMatchObject({ tipo: 'bloqueo', regla: 'proveedor-vetado', proveedor: 'claude', donde: 'tarea' })
    expect(JSON.stringify(s.auditoria.leer())).not.toContain('arregla el login')
  })
  it('con el esfuerzo por encima del máximo, tampoco', () => {
    const s = servicio()
    s.cargarPolitica(politica(1, { esfuerzoMaximo: 'normal' }))
    const { t } = conTaller(s)
    expect(() => t.crear({ motor: OTRO, carpeta: null, texto: 'x', config: { esfuerzo: 'maximo' } })).toThrow('«Normal»')
    expect(t.lista()).toEqual([])
  })
  it('una permitida se lanza y su vida queda en el registro: lanzar y cómo acabó, con su recibo', async () => {
    const s = servicio()
    s.cargarPolitica(politica(1, { proveedores: { vetados: ['anthropic'] } }))
    const { t } = conTaller(s)
    const tarea = t.crear({ motor: OTRO, carpeta: null, texto: 'x' })
    await vi.waitFor(() => expect(t.lista()[0].estado).toBe('lista'), { timeout: 3000 })
    const tipos = s.auditoria.leer().map((e) => e.tipo)
    expect(tipos).toEqual(['politica', 'lanzar', 'resultado'])
    expect(s.auditoria.leer()[1]).toMatchObject({ tarea: tarea.id, proveedor: 'agente:falso' })
    expect(s.auditoria.leer()[2]).toMatchObject({ tarea: tarea.id, estado: 'lista' })
    expect(s.verificarAuditoria().ok).toBe(true)
  })
  it('una clase de herramienta vetada se niega sola, sin preguntarte, y queda anotada como de la organización', async () => {
    const s = servicio()
    s.cargarPolitica(politica(1, { herramientas: { vetadas: ['execute'] } }))
    const op = [{ id: 'si', nombre: 'Sí', tipo: 'allow_once' }, { id: 'no', nombre: 'No', tipo: 'reject_once' }]
    const respuestas: string[] = []
    const { t } = conTaller(s, async (o) => { respuestas.push(await o.alPedirPermiso!({ titulo: 'rm -rf build', clase: 'execute', opciones: op })); return 'end_turn' })
    const tarea = t.crear({ motor: OTRO, carpeta: null, texto: 'x', acceso: 'todo' })
    await vi.waitFor(() => expect(respuestas).toEqual(['no']), { timeout: 3000 })
    expect(t.lista()[0].permiso).toBeNull()
    await vi.waitFor(() => expect(s.auditoria.leer().some((e) => e.tipo === 'permiso')).toBe(true), { timeout: 3000 })
    expect(s.auditoria.leer().find((e) => e.tipo === 'permiso')).toMatchObject({ tarea: tarea.id, clase: 'execute', concedido: false, por: 'politica' })
  })
  it('una clase de «preguntar siempre» te pregunta aunque el acceso de la tarea la aprobara sola', async () => {
    const s = servicio()
    s.cargarPolitica(politica(1, { herramientas: { preguntar: ['edit'] } }))
    const op = [{ id: 'si', nombre: 'Sí', tipo: 'allow_once' }, { id: 'no', nombre: 'No', tipo: 'reject_once' }]
    const { t } = conTaller(s, async (o) => { await o.alPedirPermiso!({ titulo: 'editar a.txt', clase: 'edit', opciones: op }); return 'end_turn' })
    const tarea = t.crear({ motor: OTRO, carpeta: null, texto: 'x', acceso: 'ediciones' })
    await vi.waitFor(() => expect(t.lista()[0].estado).toBe('esperando'), { timeout: 3000 })
    t.responder(tarea.id, 'si')
    await vi.waitFor(() => expect(s.auditoria.leer().find((e) => e.tipo === 'permiso')).toMatchObject({ clase: 'edit', concedido: true, por: 'persona' }), { timeout: 3000 })
  })
  it('sin política, el Taller sigue como siempre (las ediciones se aprueban solas)', async () => {
    const s = servicio()
    const op = [{ id: 'si', nombre: 'Sí', tipo: 'allow_once' }]
    const respuestas: string[] = []
    const { t } = conTaller(s, async (o) => { respuestas.push(await o.alPedirPermiso!({ titulo: 'editar', clase: 'edit', opciones: op })); return 'end_turn' })
    t.crear({ motor: CLAUDE, carpeta: null, texto: 'x', acceso: 'ediciones' })
    await vi.waitFor(() => expect(respuestas).toEqual(['si']), { timeout: 3000 })
    expect(existsSync(join(dir, 'empresa', 'auditoria'))).toBe(false)
  })
})

describe('lo hecho desde un chat (mensajeria/)', () => {
  it('con organización se anota con las huellas de quién y dónde, en la cadena; sin ella, nada', () => {
    const s = servicio()
    fijarControl(s)
    hechoDeFuera({ t: 1, canal: 'telegram', chat: 'a1b2c3d4e5f6', accion: 'permiso', tarea: 't1' })
    expect(s.auditoria.leer()).toEqual([])
    s.cargarPolitica(politica(1))
    hechoDeFuera({ t: 2, canal: 'telegram', chat: 'a1b2c3d4e5f6', autor: '0f0f0f0f0f0f', accion: 'permiso', tarea: 't1', concedido: true, clase: 'execute' })
    expect(s.auditoria.leer().at(-1)).toMatchObject({ tipo: 'fuera', donde: 'telegram', de: 'a1b2c3d4e5f6', por: '0f0f0f0f0f0f', estado: 'permiso', tarea: 't1', concedido: true, clase: 'execute', quien: 'ana' })
    expect(s.auditoria.verificar()).toMatchObject({ ok: true })
  })
})
