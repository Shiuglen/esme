// Canales IPC del Taller: motores detectados, tareas, permisos, diff y eventos en vivo hacia las ventanas.
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { capacidadesParaMotor } from './capacidades/ipc'
import { mcpDeEsme } from './mente/cliente'
import { equipoActivo } from './equipo/activo'
import { vigiaTablero } from './equipo/equipo'
import { spawn } from 'node:child_process'
import { access, constants, mkdtemp, rm, stat } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { type Cumplimiento } from './motores/acp-motores'
import { detectarDelEquipo, faltanProgramas, whichDelEquipo } from './motores/detectar-equipo'
import { ejecutarDeVerdad, entrarClaude, estadoClaude, instalarClaude } from './motores/claude-cuenta'
import { cargarRegistro } from './motores/catalogo-registry'
import { credencialesDe } from './motores/credenciales'
import { instaladosNpm, lanzarRegistro, paqueteDe, type GlobalesNpm } from './motores/registro-lanzar'
import { guardarEntrada, leerEntradas } from './motores/entrada'
import { actualizar, versionDe } from './motores/actualizar'
import { abrirSesionMotor, esClaudeCli, probarCuentaMotor } from './motores/claude-cli'
import { abrirSesionACP, metodosDeEntrada, type MetodoEntrada, type OpcionConfig, probarCuenta, type EstadoCuenta } from './motores/sesion-acp'
import { anotarConsumo, catalogoProveedores, precioDe } from './ipc-proveedores'
import { curvaCosteDe } from './taller/curva-coste'
import { porProveedorDe } from './taller/por-proveedor'
import { comoComprobar } from './taller/comprobable'
import { planDeVuelo, type PlanVuelo } from './taller/plan-vuelo'
import { esEsfuerzo, type Esfuerzo } from './taller/esfuerzo'
import { elegirFuturos, planFuturos, MAX_FUTUROS, MIN_FUTUROS, type CandidatoFuturo, type MotorParaFuturos, type PlanFuturos } from './taller/futuros'
import { SUSCRIPCION } from './taller/suscripcion'
import { tipoDeTarea, NOMBRE_TIPO, type Resultado } from './taller/resultados'
import { ELECCIONES, eleccionValida, FRASE_NIVEL, NIVELES, NOMBRE_NIVEL, perfilDe, type EleccionEsfuerzo, type NivelEsfuerzo } from './esfuerzo/niveles'
import { MIN as MIN_AUTO, nivelAuto } from './esfuerzo/auto'
import { aplicarCambio, cambioValido, eleccionPara, guardarPreferencias, leerPreferencias, type DeDonde } from './esfuerzo/preferencias'
import { precioDeNivel, prepararNivel, type PlanNivel } from './esfuerzo/preparar'
import { randomUUID } from 'node:crypto'
import { enchufe } from './enchufe/instancia'
import { antesDeCrearTarea, hechoDeTaller, motorPermitido, permisoDeEmpresa, trasGastar, vetoDeMotor } from './empresa/gancho'
import { sombraParaElTaller } from './instinto/ipc'
import { servicioDonde } from './donde/ipc'
import { correrComprobacion } from './taller/recomprobar'
import { abrirSesionPropia, MOTOR_PROPIO, type DepsPropio } from './motor-propio/sesion'
import { herramientasDeTareas } from './investigar/ipc'
import { herramientasDeMedios } from './medios/ipc'
import { herramientasDeDocumentos } from './documentos/ipc'
import { herramientasDeNavegador } from './navegador/ipc'
import { herramientasDeEscritorio } from './escritorio/ipc'
import { modeloDeId, modelosParaEsme } from './motor-propio/modelos'
import { generateText } from 'ai'
import { probarEsme } from './motor-propio/probar'
import { preferidoDe } from './taller/preferido'
import { ordenarPorPlan, type PlanDe } from './taller/reparto'
import { proveedorDe } from './motores/proveedor-persona'
import { AlmacenPlantillas } from './plantillas-usuario'
import { conectarMente } from './motor-propio/mente'
import { keys } from './keys'
import { Taller, type MotorElegido } from './taller/taller'
import { ordenarMotoresPorHistorial } from './taller/eleccion'
import { argsInstalar, prefijoMotores } from './motores/prefijo'
import { borraPlantilla, guardaPlantilla, leePlantillas, type NuevaPlantilla } from './taller/plantillas'
import { mcpParaTaller } from './herramientas/ipc'
import { servirCopia, type Servidor } from './taller/vista-previa'
import { accesoValido } from './taller/acceso'
import { carpetaValida } from './taller/carpeta'
import { DONDE_CLAVES, SIN_MOTOR_TALLER } from './donde-claves'
import { registroDeLaPrueba } from './ipc-prueba'
import { planDe } from './ipc-conexiones'
import { guardarAgenda, lanzarProgramadas, leerAgenda, nuevoIdProgramado, proximaVez, seRepite, validarProgramado, type Programado } from './taller/agenda'

export type MotorTaller = { id: string; nombre: string; instalado: boolean; cumplimiento: Cumplimiento; login: string; nota: string; via?: 'local' | 'registro' | 'propio'; instalacion?: string | null; credencia?: string | null }

const ID = /^[a-z0-9]{6,16}$/
const MAX_TEXTO = 20_000
let taller: Taller | null = null
// Proyectos (ipc-proyectos.ts) mira el Taller por aquí: sus tareas, sus avisos y cuándo terminó de cargar.
const oyentes = new Set<(canal: string, dato: unknown) => void>()
let listo: Promise<boolean> | null = null
export const oirTaller = (fn: (canal: string, dato: unknown) => void) => { oyentes.add(fn); return () => { oyentes.delete(fn) } }
export const tallerParaProyectos = { taller: () => taller, elegirMotor: (id: string) => elegirMotor(id), preferido: () => agentePreferido(), listo: () => listo ?? Promise.resolve(false),
  modelos: () => modelosDeEsme(), hacerModelo: (id: string) => depsPropio.hacerModelo(id) }
let relojAgenda: NodeJS.Timeout | null = null
let agenda: Programado[] = []
let alLanzarProgramado: (p: Programado, tarea: string) => void = () => {}
let alFallarProgramado: (p: Programado, motivo: string) => void = () => {}
let alCambiarProgramadas: () => void = () => {}
let revisarProgramadas: (() => Promise<void>) | null = null
/** Lo que tu equipo tiene pendiente (para decidir si Esme se queda junto al reloj al cerrar la ventana). */
export function pendienteTaller() {
  const ahora = Date.now(), proximas = agenda.map((p) => proximaVez(p, ahora)).filter((x): x is number => x !== null)
  return { programados: proximas.length, trabajando: taller?.lista().filter((x) => x.estado === 'trabajando' || x.estado === 'preparando').length ?? 0, proxima: proximas.length ? Math.min(...proximas) : null }
}
/** Tareas que un reinicio dejaría a medias: las que trabajan y las que esperan tu permiso con su motor abierto. */
export const tareasVivas = () => taller?.lista().filter((x) => x.estado === 'trabajando' || x.estado === 'preparando' || x.estado === 'esperando').length ?? 0
export const alLanzar = (fn: (p: Programado, tarea: string) => void) => { alLanzarProgramado = fn }
/** Lo programado que no pudo empezar (sin IA con sitio, sin la carpeta…): se avisa una vez, con su motivo. */
export const alNoEmpezar = (fn: (p: Programado, motivo: string) => void) => { alFallarProgramado = fn }
/** Cada vez que cambia lo programado (para que Esme sepa si tiene algo que hacer al encender el ordenador). */
export const alCambiarAgenda = (fn: () => void) => { alCambiarProgramadas = fn }
/** Mirar ya lo que toca (al despertar el ordenador: lo que venció mientras dormía no espera al siguiente minuto). */
export const revisarAgendaAhora = () => revisarProgramadas?.() ?? Promise.resolve()

// Para las manos de la conversación (main/herramientas/propias.ts): ver al equipo, encargarle y programar.
let programarInterno: ((p: unknown) => { ok: true } | { ok: false; error: string }) | null = null
/** Lo que el programa de cada motor dijo de su plan (lo mismo que enseña «Tus conexiones»), para repartir el trabajo:
 *  lo ya pagado con sitio, primero (taller/reparto.ts). Una lectura por proveedor, aunque llegue por dos motores. */
async function planesDe(ids: readonly string[], ahora = Date.now()): Promise<PlanDe> {
  const proveedores = [...new Set(ids.map((id) => proveedorDe(id).id))]
  const leidas = new Map(await Promise.all(proveedores.map(async (p) => [p, await planDe(p, ahora).catch(() => undefined)] as const)))
  return (id) => leidas.get(proveedorDe(id).id)
}
// tu plan ya pagado si tiene sitio; si no, el agente que mejor ha trabajado y sigue instalado (taller/preferido.ts)
async function agentePreferido(): Promise<string | null> {
  const motores = (await motoresTaller()).filter((m) => motorPermitido(m.id, m.nombre)), ahora = Date.now()   // lo que tu organización deja (empresa/)
  return preferidoDe(taller?.lista() ?? [], motores, ahora, await planesDe(motores.filter((m) => m.instalado).map((m) => m.id), ahora))
}
export const equipoParaChat = () => (taller?.lista() ?? []).slice().sort((a, b) => b.inicio - a.inicio).slice(0, 15)
  .map((x) => ({ titulo: x.titulo, estado: x.estado, agente: x.motorNombre }))
/** Un encargo de una frase (la conversación, el lanzador, Oficio). `carpeta`: la de la persona, donde trabajará la tarea
 *  en una copia aislada; null, en una carpeta nueva y vacía. */
export async function encargarDesdeChat(encargo: string, agente?: string, etiquetas?: string[], carpeta: string | null = null, o: { esfuerzo?: Esfuerzo; plan?: string; origen?: string } = {}) {
  if (!taller) throw new Error('Las tareas aún se están cargando.')
  if (carpeta !== null && !(await stat(carpeta).then((s) => s.isDirectory(), () => false))) throw new Error(`No encuentro la carpeta «${carpeta}». Elige otra.`)
  // el plan que viste junto a la caja, si es de este mismo encargo: trae su proveedor y su configuración (la del esfuerzo)
  const visto = o.plan ? planesRecientes.get(o.plan) : undefined
  const plan = visto && visto.texto === encargo && visto.carpeta === carpeta && (!agente || visto.plan.quien.motor === agente) ? visto : undefined
  if (plan) planesRecientes.delete(plan.plan.id)
  const id = plan?.plan.quien.motor ?? agente ?? await agentePreferido()
  if (!id) throw new Error(SIN_MOTOR_TALLER)
  const motor = await elegirMotor(id)
  if ('error' in motor) throw new Error(motor.error)
  const config = plan?.config ?? (o.esfuerzo ? configDelNivel(o.esfuerzo, (await opcionesDe(id, { sondear: false })).find((x) => x.id === 'model')) : undefined)
  const t = taller.crear({ motor, carpeta, texto: encargo, ...(config ? { config } : {}), ...(plan ? { plan: plan.plan } : {}), ...(etiquetas?.length ? { etiquetas } : {}), ...(o.origen ? { origen: o.origen } : {}) })
  if (!plan) planearDespues(t.id, { texto: encargo, carpeta, motor: id, ...(config ? { config } : {}), ...(agente ? {} : { elegidoPorTi: false }) })
  return { id: t.id, titulo: t.titulo, agente: t.motorNombre }
}
/** Tus agentes de este equipo, para hablar con ellos en la conversación (src/main/router/cerebro.ts). */
/** Para el panel de conexiones: todos los programas que Esme puede lanzar (los del equipo y los del catálogo), y si están. */
export const motoresParaConexiones = async () => (await motoresTaller()).map((m) => ({ id: m.id, instalado: m.instalado }))
/** Si el programa oficial de Claude tiene tu sesión (lo dice él, sin gastar). null: no está o no se sabe. */
export async function sesionDeClaude(): Promise<boolean | null> {
  const e = await estadoClaude({ buscar: async (bin) => (await whichDelEquipo(app.getPath('userData')))(bin), ejecutar: ejecutarDeVerdad })
  return e.instalado ? e.dentro : null
}
export const agentesParaConversar = async () => (await detectar()).map((m) => ({ id: m.id, nombre: m.nombre, instalado: m.instalado }))
// la conversación ya es Esme: ella no es un agente con el que conversar por ACP
export const motorParaConversar = async (id: string) => (id === 'esme' ? { error: 'Esme ya es quien conversa contigo: elige un modelo, no un agente.' } : vetoDeMotor(id) ? { error: vetoDeMotor(id)! } : elegirMotor(id))
// Esme, motor propio (spec 2026-10-25-esme-motor-propio): un motor más, sin programa ajeno detrás. Trabaja con los modelos
// de tus proveedores (tus claves; los locales no), lo gratis primero; si una cuenta se agota, el Taller pasa a otra.
const ESME: MotorElegido = { id: 'esme', nombre: 'Esme', comando: MOTOR_PROPIO, args: [] }
// las que Esme puede elegir sola (enchufe/servicio.ts): tus claves de cualquier proveedor del catálogo, tus direcciones y
// lo local que enciendas para eso. Se mira una vez por petición (no una por proveedor: el catálogo trae más de 200)
const usablesParaEsme = () => { const ids = new Set(enchufe().vista().filter((v) => v.automatica).map((v) => v.id)); return (id: string) => ids.has(id) }
// Qué modelos razonan, según el catálogo: un servidor compatible con OpenAI solo recibe el nivel de razonamiento si su
// modelo razona (esfuerzo/proveedores.ts). Se apunta cada vez que se piden los modelos.
const razonan = new Map<string, boolean>()
const depsPropio: DepsPropio = {
  modelos: async () => {
    await enchufe().locales().catch(() => [])
    const catalogo = await catalogoProveedores()
    for (const p of catalogo) for (const m of p.modelos) razonan.set(`${p.id}/${m.id}`, m.razonamiento)
    // solo los que tu organización deja recibir tu trabajo (empresa/): el motor propio no elige uno vetado
    return modelosParaEsme(catalogo, usablesParaEsme()).filter((m) => { const x = modeloDeId(m.id); return !enchufe().vetado(x.proveedor, x.modelo, { silencio: true }) })
  },
  hacerModelo: (id) => { const { proveedor, modelo } = modeloDeId(id); return enchufe().hacerModelo(proveedor, modelo) },
  razona: (id) => { const { proveedor, modelo } = modeloDeId(id); return razonan.get(`${proveedor}/${modelo}`) },
  conectarMente,   // tu cerebro, si está en marcha: Esme recuerda a mitad de la tarea
  herramientasExtra: (o) => ({ ...herramientasDeTareas(), ...herramientasDeMedios(o), ...herramientasDeDocumentos(o), ...herramientasDeNavegador(o), ...herramientasDeEscritorio(o) }),   // investigar y medios, si los encendiste; documentos, si la tarea los pide (investigar/, medios/ y documentos/ipc.ts)
  capacidades: capacidadesParaMotor,   // buscar_capacidad y usar_capacidad, si hay algo tuyo encendido
}
const modelosDeEsme = () => depsPropio.modelos().catch(() => [] as { id: string; nombre: string }[])
const SIN_PROVEEDOR = `Esme aún no tiene con qué trabajar: pega una clave en ${DONDE_CLAVES} (con una de OpenRouter hay modelos gratis).`

// «Crear una plantilla hablando»: un turno real de Esme (su modelo elegido, sin herramientas). Devuelve el texto del
// modelo; quien lo lee y valida es el renderer (plantilla-propuesta.ts), que nunca aplica algo a medias.
export async function proponerPlantilla(prompt: string, modeloPedido?: string): Promise<{ ok: true; texto: string } | { ok: false; error: string }> {
  try {
    const modelos = await modelosDeEsme()
    const id = (modeloPedido && modelos.some((m) => m.id === modeloPedido) ? modeloPedido : modelos[0]?.id)
    if (!id) return { ok: false, error: SIN_PROVEEDOR }
    const r = await generateText({ model: depsPropio.hacerModelo(id), prompt })
    return { ok: true, texto: r.text }
  } catch (e) { return { ok: false, error: e instanceof Error ? e.message : String(e) } }
}
const plantillasUsuario = () => new AlmacenPlantillas(join(app.getPath('userData'), 'plantillas-usuario'))

/** Con quién seguir si el cerebro de la conversación se agota: primero el agente que mejor ha trabajado, luego los demás instalados. */
export async function agentesDeRespaldo(): Promise<MotorElegido[]> {
  const mejor = await agentePreferido()
  // como el relevo del Taller: nunca un motor que pide aprobación (el adaptador de Claude)
  const ids = [...new Set([mejor, ...(await detectar()).filter((m) => m.instalado && m.cumplimiento !== 'requiere-aprobacion').map((m) => m.id)].filter((x): x is string => !!x))]
  const motores = await Promise.all(ids.map((id) => elegirMotor(id)))
  return motores.filter((m): m is MotorElegido => !('error' in m) && m.comando !== MOTOR_PROPIO)
}
/** La carpeta de trabajo (copia aislada) de una tarea, para la Forja. */
export const copiaDeTarea = (id: string) => taller?.lista().find((x) => x.id === id)?.copia?.ruta ?? null
export const estadoDeTarea = (id: string) => taller?.lista().find((x) => x.id === id)?.estado ?? null
export async function programarDesdeChat(p: { texto: string; cuando: unknown; agente?: string }) {
  if (!programarInterno) return { ok: false as const, error: 'Las tareas programadas aún se están cargando.' }
  // sin IA elegida, la elige Esme al lanzarse (la que tenga sitio entonces); que haya alguna se mira ya
  if (!p.agente && !(await agentePreferido())) return { ok: false as const, error: SIN_MOTOR_TALLER }
  return programarInterno({ motor: p.agente ?? null, carpeta: null, texto: p.texto, cuando: p.cuando })
}
const vistas = new Map<string, Servidor>()
const cerrarVista = (id: string) => { vistas.get(id)?.cerrar(); vistas.delete(id) }
// Dónde está la web dentro de la copia: la raíz o una de las carpetas habituales.
async function buscarIndice(raiz: string): Promise<string | null> {
  for (const dir of ['', 'public', 'dist', 'docs', 'site', 'www', 'src', 'build']) {
    if (await access(join(raiz, dir, 'index.html'), constants.R_OK).then(() => true, () => false)) return dir
  }
  return null
}

const cacheOpciones = new Map<string, OpcionConfig[]>()
const textoCorto = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 200
// las etiquetas que llegan de la ventana: una lista corta de textos cortos (se normalizan en el Taller, etiquetas.ts)
const etiquetasValidas = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 20 && v.every((x) => typeof x === 'string' && x.length <= 64)

// El parlamento: encargo con sustancia, carpeta real (o null) y de 2 a 5 relevos, cada uno con su
// oficio y su motor (nombres cortos; la verdad de los oficios la comprueba el plan en el runtime). En un
// flujo (flujo.ts) cada relevo trae además su etapa: texto, y con tope.
const etapaValida = (v: unknown) => v === undefined || (typeof v === 'string' && v.length <= 600)
function parlamentoValido(p: unknown): p is { texto: string; carpeta: string | null; relevos: { rol: string; motor: string; etapa?: string; config?: unknown }[]; acceso?: unknown } {
  if (!p || typeof p !== 'object') return false
  const x = p as { texto?: unknown; carpeta?: unknown; relevos?: unknown; acceso?: unknown }
  if (!textoValido(x.texto)) return false
  if (!(x.carpeta === null || (typeof x.carpeta === 'string' && x.carpeta.length > 0))) return false
  if (!Array.isArray(x.relevos) || x.relevos.length < 2 || x.relevos.length > 5) return false
  return x.relevos.every((r) => !!r && typeof r === 'object' && typeof (r as { rol?: unknown }).rol === 'string' && textoCorto((r as { rol: string }).rol) && typeof (r as { motor?: unknown }).motor === 'string' && textoCorto((r as { motor: string }).motor) && etapaValida((r as { etapa?: unknown }).etapa) && configValida((r as { config?: unknown }).config) !== null)
}

// config: objeto plano de hasta 10 claves con valores string cortos; undefined si no es válido.
function configValida(v: unknown): Record<string, string> | undefined | null {
  if (v === undefined || v === null) return undefined
  if (typeof v !== 'object' || Array.isArray(v)) return null
  const e = Object.entries(v)
  if (e.length > 10 || !e.every(([k, x]) => textoCorto(k) && textoCorto(x))) return null
  return Object.fromEntries(e) as Record<string, string>
}

// Abre el motor en una carpeta temporal, recoge sus opciones (600 ms tras la última, máx. 3 s) y lo cierra.
async function sondear(motor: MotorElegido): Promise<OpcionConfig[]> {
  const cwd = await mkdtemp(join(tmpdir(), 'esme-sondeo-'))
  let opciones: OpcionConfig[] = []
  let sesion: Awaited<ReturnType<typeof abrirSesionACP>> | null = null
  try {
    await new Promise<void>((fin) => {
      let calma: NodeJS.Timeout | undefined
      const tope = setTimeout(fin, 3000)
      const listo = () => { clearTimeout(tope); if (calma) clearTimeout(calma); fin() }
      abrirSesionMotor({ comando: motor.comando, args: motor.args, cwd, env: motor.env, alPedirPermiso: async () => 'cancelar',
        alEvento: (e) => { if (e.tipo === 'opciones') { opciones = e.opciones; if (calma) clearTimeout(calma); calma = setTimeout(listo, 600) } } })
        .then((x) => { sesion = x }, listo)
    })
  } finally {
    (sesion as { cerrar(): void } | null)?.cerrar()
    await rm(cwd, { recursive: true, force: true })
  }
  return opciones
}

/** Los modelos que anuncia un motor, como los ve el chip: Esme, los de tus proveedores; los demás, lo que dijeron al
 *  sondearlos, con memoria. `sondear: false` no abre otro proceso del motor (Claude Code no abre ninguno para decirlo). */
async function opcionesDe(motorId: string, o: { sondear: boolean } = { sondear: true }): Promise<OpcionConfig[]> {
  if (motorId === ESME.id) { const valores = await modelosDeEsme(); return valores.length ? [{ id: 'model', nombre: 'Modelo', actual: valores[0].id, valores }] : [] }
  const previo = cacheOpciones.get(motorId)
  if (previo) return previo
  const motor = await elegirMotor(motorId)
  if ('error' in motor || (!o.sondear && !esClaudeCli(motor.comando, motor.args))) return []
  try {
    const opciones = await sondear(motor)
    if (opciones.length) cacheOpciones.set(motorId, opciones)
    return opciones
  } catch { return [] }
}

// El plan de vuelo (taller/plan-vuelo.ts), con las mismas piezas que deciden: el reparto elige el proveedor, la escalera el
// modelo, el libro de resultados da las medidas y la carpeta dice cómo se comprobaría. Los planes que da Esme se recuerdan
// un rato para que `crear` los acepte por su id: la ventana nunca escribe un plan.
const planesRecientes = new Map<string, { plan: PlanVuelo; texto: string; carpeta: string | null; config?: Record<string, string> }>()
const MAX_PLANES = 50
const precioDeTarea = (motor: string, modelo: string | null) => precioDe(motor, modelo ?? '')
export async function planear(p: { texto: string; carpeta: string | null; motor?: string; config?: Record<string, string>; esfuerzo?: Esfuerzo; elegidoPorTi?: boolean }, o: { sondear: boolean; resultados?: Resultado[] } = { sondear: true }): Promise<PlanVuelo | { error: string }> {
  if (!taller) return { error: 'Las tareas aún se están cargando.' }
  const t = taller
  const auto = p.motor === undefined || p.elegidoPorTi === undefined ? await agentePreferido() : null
  const id = p.motor ?? auto
  if (!id) return { error: SIN_MOTOR_TALLER }
  const elegido = p.elegidoPorTi ?? (p.motor !== undefined && p.motor !== auto)
  const m = (await motoresTaller()).find((x) => x.id === id)
  if (!m) return { error: `La IA «${id}» no está en este ordenador: elige otra.` }
  if (!m.instalado) return { error: `«${m.nombre}» no está instalado en este equipo.` }
  const [opciones, comprobar, resultados] = await Promise.all([
    opcionesDe(id, o), p.carpeta ? comoComprobar(p.carpeta).catch(() => null) : Promise.resolve(null), o.resultados ? Promise.resolve(o.resultados) : t.resultados()])
  // el esfuerzo se traduce a la configuración de la tarea con los modelos de este proveedor (esfuerzo/preparar.ts); lo que
  // pidas tú en `config` manda sobre él
  if (p.esfuerzo) p = { ...p, config: { ...configDelNivel(p.esfuerzo, opciones.find((x) => x.id === 'model')), ...p.config } }
  const plan = planDeVuelo({ id: randomUUID(), ahora: Date.now(), texto: p.texto, motor: { id, nombre: m.nombre },
    porqueMotor: elegido ? 'Lo elegiste tú.' : SUSCRIPCION.has(id) ? 'Va a tu suscripción, que ya está pagada.' : 'Es el que mejor te ha trabajado de los que tienes.',
    ...(p.config ? { config: p.config } : {}), opcionModelo: opciones.find((x) => x.id === 'model'), comprobar,
    historial: t.historialEscalera(), resultados, precio: precioDeTarea })
  planesRecientes.set(plan.id, { plan, texto: p.texto, carpeta: p.carpeta, ...(p.config ? { config: p.config } : {}) })
  for (const k of planesRecientes.keys()) { if (planesRecientes.size <= MAX_PLANES) break; planesRecientes.delete(k) }
  return plan
}
// Varios futuros (taller/futuros.ts): tus IAs usables en el orden en que Esme las elegiría (lo pagado con sitio, luego la
// que más acierta), como el relevo, y de ahí uno por proveedor. Sin abrir otro proceso de ninguna para saber sus modelos.
async function motoresParaFuturos(): Promise<MotorParaFuturos[]> {
  const todos = await motoresTaller(), ahora = Date.now()
  const porMotor = taller ? (await taller.curva()).porMotor : []
  const porId = new Map(todos.map((m) => [m.id, m]))
  const plan = await planesDe(todos.filter((m) => m.instalado).map((m) => m.id), ahora)
  const ids = ordenarPorPlan(ordenarMotoresPorHistorial(todos.map((m) => m.id), porMotor), plan, ahora)
    .filter((id) => { const m = porId.get(id)!; return m.instalado && m.cumplimiento !== 'requiere-aprobacion' && cuentaUtil(id) })
  return Promise.all(ids.map(async (id) => ({ id, nombre: porId.get(id)!.nombre, opcionModelo: (await opcionesDe(id, { sondear: false })).find((o) => o.id === 'model') })))
}
const SIN_FUTUROS = 'Para varios futuros hacen falta dos IAs de proveedores distintos, o uno con varios modelos. Conecta otra en Tus conexiones.'
/** Quién va a cada futuro y lo que costará el conjunto. `motores`: los que elegiste tú (2 o 3 distintos, cada uno con su
 *  modelo de siempre); sin ellos, los elige Esme. */
async function prepararFuturos(p: { texto: string; carpeta: string | null; n?: number; motores?: string[] }): Promise<{ candidatos: CandidatoFuturo[]; planes: PlanVuelo[]; plan: PlanFuturos } | { error: string }> {
  if (!taller) return { error: 'Las tareas aún se están cargando.' }
  const t = taller
  const usables = await motoresParaFuturos()
  const candidatos = p.motores
    ? p.motores.map((id) => usables.find((m) => m.id === id)).filter((m): m is MotorParaFuturos => !!m)
      .map((m): CandidatoFuturo => ({ motor: m.id, motorNombre: m.nombre, proveedor: proveedorDe(m.id).id, modelo: null, modeloId: null, porque: 'La elegiste tú.' }))
    : elegirFuturos(usables, p.n ?? MAX_FUTUROS)
  if (p.motores && candidatos.length < p.motores.length) return { error: 'Alguna de las IAs que elegiste no está lista ahora.' }
  if (candidatos.length < MIN_FUTUROS) return { error: SIN_FUTUROS }
  const [comprobar, resultados] = await Promise.all([p.carpeta ? comoComprobar(p.carpeta).catch(() => null) : Promise.resolve(null), t.resultados()])
  const planes = candidatos.map((c) => planDeVuelo({ id: randomUUID(), ahora: Date.now(), texto: p.texto, motor: { id: c.motor, nombre: c.motorNombre }, porqueMotor: c.porque,
    config: { ...(c.modeloId ? { model: c.modeloId } : {}), escalera: 'fija' }, opcionModelo: usables.find((m) => m.id === c.motor)?.opcionModelo, comprobar,
    historial: t.historialEscalera(), resultados, precio: precioDeTarea }))
  return { candidatos, planes, plan: planFuturos(planes, resultados) }
}
const ARENA_FUTUROS = /^futuros:[a-z0-9]{6,16}$/
const futurosValidos = (p: unknown): p is { texto: string; carpeta: string | null; n?: number; motores?: string[]; pararAlComprobar?: boolean; acceso?: unknown; esfuerzo?: NivelEsfuerzo } => {
  if (!p || typeof p !== 'object') return false
  const x = p as { texto?: unknown; carpeta?: unknown; n?: unknown; motores?: unknown; pararAlComprobar?: unknown; esfuerzo?: unknown }
  return textoValido(x.texto) && (x.carpeta === null || (typeof x.carpeta === 'string' && x.carpeta.length > 0))
    && (x.n === undefined || (typeof x.n === 'number' && Number.isInteger(x.n) && x.n >= MIN_FUTUROS && x.n <= MAX_FUTUROS))
    && (x.motores === undefined || (Array.isArray(x.motores) && x.motores.length >= MIN_FUTUROS && x.motores.length <= MAX_FUTUROS
      && x.motores.every((m) => typeof m === 'string' && MOTOR.test(m)) && new Set(x.motores).size === x.motores.length))
    && (x.pararAlComprobar === undefined || typeof x.pararAlComprobar === 'boolean')
    && (x.esfuerzo === undefined || (eleccionValida(x.esfuerzo) && x.esfuerzo !== 'auto'))
}
/** Una tarea que empezó sin plan lo recibe en segundo plano, si llega antes de que acabe su primer turno. Nunca la frena. */
function planearDespues(id: string, p: Parameters<typeof planear>[0]) {
  void planear(p, { sondear: false }).then((plan) => { if (!('error' in plan)) taller?.adjuntarPlan(id, plan) }, () => {})
}

// El esfuerzo total (esfuerzo/): qué nivel toca a una tarea (lo que pediste, lo que elegiste para su carpeta o su tipo, o
// Auto, que aprende de tus recibos), con qué configuración se lanza y el precio de cada nivel antes de empezar.
const archivoEsfuerzo = () => join(app.getPath('userData'), 'esfuerzo.json')
/** La configuración de una tarea pedida con un nivel: el modelo con que empieza según los de este proveedor, cuánto razona y
 *  cuánta memoria entra, con lo que le cambiaste a ese nivel. */
function configDelNivel(e: Esfuerzo, opcionModelo?: OpcionConfig): Record<string, string> {
  return prepararNivel(perfilDe(e, leerPreferencias(archivoEsfuerzo()).ajustes[e]), opcionModelo).config
}
type PedidoEsfuerzo = { texto: string; carpeta: string | null; motor?: string; eleccion?: EleccionEsfuerzo }
function pedidoEsfuerzo(p: unknown): PedidoEsfuerzo | null {
  if (!p || typeof p !== 'object') return null
  const x = p as { texto?: unknown; carpeta?: unknown; motor?: unknown; eleccion?: unknown }
  if (!textoValido(x.texto) || !(x.carpeta === null || x.carpeta === undefined || (typeof x.carpeta === 'string' && x.carpeta.length > 0))) return null
  if (x.motor !== undefined && x.motor !== null && !(typeof x.motor === 'string' && MOTOR.test(x.motor))) return null
  if (x.eleccion !== undefined && x.eleccion !== null && !eleccionValida(x.eleccion)) return null
  return { texto: x.texto, carpeta: typeof x.carpeta === 'string' ? x.carpeta : null,
    ...(typeof x.motor === 'string' ? { motor: x.motor } : {}), ...(eleccionValida(x.eleccion) ? { eleccion: x.eleccion } : {}) }
}
const PORQUE_DE: Record<Exclude<DeDonde, 'auto'>, (tipo: string) => string> = {
  pedida: () => 'Lo elegiste para esta tarea.', carpeta: () => 'Es el que elegiste para esta carpeta.',
  tipo: (tipo) => `Es el que elegiste para las tareas de ${tipo}.`, siempre: () => 'Es el que elegiste para todo.',
}
export type NivelElegido = { nivel: NivelEsfuerzo; eleccion: EleccionEsfuerzo; de: DeDonde; porque: string; explora: boolean }
function elegirNivel(p: PedidoEsfuerzo, resultados: readonly Resultado[]): NivelElegido {
  const tipo = tipoDeTarea(p.texto)
  const { eleccion, de } = eleccionPara(leerPreferencias(archivoEsfuerzo()), { ...(p.eleccion ? { pedida: p.eleccion } : {}), carpeta: p.carpeta, tipo })
  if (eleccion !== 'auto' && de !== 'auto') return { nivel: eleccion, eleccion, de, porque: PORQUE_DE[de](NOMBRE_TIPO[tipo].toLowerCase()), explora: false }
  const a = nivelAuto({ texto: p.texto, resultados })
  return { nivel: a.nivel, eleccion: 'auto', de, porque: a.porque, explora: a.explora }
}
/** Cuántos intentos a la vez caben de verdad: hacen falta IAs de proveedores distintos (o uno con varios modelos). */
async function intentosPosibles(n: number): Promise<number> {
  if (n < MIN_FUTUROS) return 1
  const c = elegirFuturos(await motoresParaFuturos(), Math.min(n, MAX_FUTUROS)).length
  return c >= MIN_FUTUROS ? c : 1
}
const SIN_INTENTOS = 'Para varios intentos a la vez hace falta otra IA conectada: va uno solo.'
export type EsfuerzoPreparado = NivelElegido & { motor: string; config: Record<string, string>; futuros: number; pendientes: string[] }
async function prepararEsfuerzo(p: PedidoEsfuerzo): Promise<EsfuerzoPreparado | { error: string }> {
  if (!taller) return { error: 'Las tareas aún se están cargando.' }
  const id = p.motor ?? await agentePreferido()
  if (!id) return { error: SIN_MOTOR_TALLER }
  const elegido = elegirNivel(p, await taller.resultados())
  const perfil = perfilDe(elegido.nivel, leerPreferencias(archivoEsfuerzo()).ajustes[elegido.nivel])
  const prep = prepararNivel(perfil, (await opcionesDe(id, { sondear: false })).find((o) => o.id === 'model'))
  const futuros = await intentosPosibles(prep.futuros)
  return { ...elegido, motor: id, config: prep.config, futuros, pendientes: futuros < prep.futuros ? [...prep.pendientes, SIN_INTENTOS] : prep.pendientes }
}
export type PlanesEsfuerzo = { recomendado: NivelElegido; planes: (PlanNivel & { pendientes: string[] })[] }
async function planesEsfuerzo(p: PedidoEsfuerzo): Promise<PlanesEsfuerzo | { error: string }> {
  if (!taller) return { error: 'Las tareas aún se están cargando.' }
  const id = p.motor ?? await agentePreferido()
  if (!id) return { error: SIN_MOTOR_TALLER }
  const [resultados, opciones] = await Promise.all([taller.resultados(), opcionesDe(id)])
  const tipo = tipoDeTarea(p.texto)
  const ajustes = leerPreferencias(archivoEsfuerzo()).ajustes
  const disponibles = await intentosPosibles(MAX_FUTUROS)
  const planes: PlanesEsfuerzo['planes'] = []
  for (const n of NIVELES) {
    const perfil = perfilDe(n, ajustes[n])
    const prep = prepararNivel(perfil, opciones.find((o) => o.id === 'model'))
    const futuros = Math.min(perfil.futuros, disponibles)
    // con bastantes tareas de este tipo ya hechas en este nivel, el plan sale solo de ellas, sin supuestos
    const delNivel = resultados.filter((r) => r.esfuerzo === n)
    const medido = delNivel.filter((r) => r.tipo === tipo).length >= MIN_AUTO
    const plan = await planear({ texto: p.texto, carpeta: p.carpeta, motor: id, config: prep.config, elegidoPorTi: p.motor !== undefined },
      { sondear: false, ...(medido ? { resultados: delNivel } : {}) })
    if ('error' in plan) return plan
    planes.push({ ...precioDeNivel({ ...perfil, futuros }, plan, medido), pendientes: futuros < perfil.futuros ? [...prep.pendientes, SIN_INTENTOS] : prep.pendientes })
  }
  return { recomendado: elegirNivel(p, resultados), planes }
}

const emitir = (canal: string, dato: unknown) => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(canal, dato) }
const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e))
/** El oficio de una tarea: un id de los que hay (nunca texto suelto del renderer). */
const rolValido = (x: unknown): x is string => typeof x === 'string' && /^[a-z0-9_-]{1,32}$/.test(x)

const idValido = (v: unknown): v is string => typeof v === 'string' && ID.test(v)
const MOTOR = /^[a-z0-9][a-z0-9._-]{0,39}$/
/** El id de un recuerdo que guardó la mente (16 hex, daimon/gate.py → remember_event). */
const MEMORIA = /^[0-9a-f]{16}$/
const textoValido = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= MAX_TEXTO

// abierta desde el menú, Esme aún no conoce el PATH de tu terminal (mise, nvm, ~/.local/bin…), y los motores que
// instala Esme viven en su carpeta (prefijo.ts): detectar-equipo.ts junta las dos cosas, igual para Ajustes y la Tienda
const detectar = () => detectarDelEquipo(app.getPath('userData'))

async function motoresTaller(): Promise<MotorTaller[]> {
  // Locales: los 12 verificados con `which`. Registro: el catálogo vivo de ACP (42+); si su paquete npm ya
  // vive globalmente en el equipo, se marca instalado de verdad aun cuando su arranque aún no esté cableado.
  // Un local con el mismo id que uno del registro (OpenCode, Gemini) se instala como dice el registro; si el registro no
  // trae instalación npm, Esme no sabe instalarlo y la Tienda no lo ofrece (instalarMotor fallaría siempre).
  const registro = await cargarRegistro(app.getPath('userData')).catch(() => [])
  const locales = (await detectar())
    .map((m) => ({ id: m.id, nombre: m.nombre, instalado: m.instalado, cumplimiento: m.cumplimiento, login: m.login, nota: m.nota, via: 'local' as const,
      instalacion: registro.find((r) => r.id === m.id)?.instalacion ?? null }))
    .sort((a, b) => Number(b.instalado) - Number(a.instalado))
  const idsLocales = new Set(locales.map((m) => m.id))
  const globales = await globalesConMemo().catch(() => new Map())
  const delRegistro = registro
    .filter((m) => !idsLocales.has(m.id))
    .map((m) => {
      const paquete = m.instalacion ? paqueteDe(m.instalacion) : null
      const colocado = !!paquete && globales.has(paquete)
      const credencial = credencialesDe(m.id, (i) => keys.get(i), join(app.getPath('userData'), 'motores'))?.nota
      return {
        id: m.id, nombre: m.nombre, instalado: colocado, cumplimiento: 'permitido' as Cumplimiento, via: 'registro' as const, instalacion: m.instalacion,
        credencia: credencial ?? null,
        login: colocado
          ? 'Instalado de verdad (npm global): ya puedes darle tareas.'
          : m.repo ? `Código y sesión: ${m.repo}${m.instalacion ? ` · instalar así: \`${m.instalacion}\`` : ''}` : 'Revisa su repositorio para instalarlo.',
        nota: colocado
          ? credencial ? `Instalado y ${credencial}; ya puedes darle tareas.` : 'Instalado de verdad: ya puedes darle tareas.'
          : m.descripcion ? `${m.descripcion} (del registro ACP; no puede arrancar hasta que esté instalado).` : 'Agente del registro ACP; no puede arrancar hasta que esté instalado.',
      }
    })
  const modelos = await modelosDeEsme()
  const esme: MotorTaller = { id: ESME.id, nombre: ESME.nombre, instalado: modelos.length > 0, cumplimiento: 'permitido', via: 'propio',
    login: `Esme trabaja con las claves de tus proveedores (${DONDE_CLAVES}); con una de OpenRouter hay modelos gratis.`,
    nota: modelos.length ? `Lista: trabaja ella misma con ${modelos.length} modelos de tus proveedores; si uno se agota, sigue con otro.` : SIN_PROVEEDOR }
  return [esme, ...locales, ...delRegistro]
}

// Los paquetes globales npm, con memoria breve: 45 consultas serían un gasto, una cada minuto es un suspiro.
let globalesMemo: { cuando: number; nombres: GlobalesNpm } | null = null
function globalesConMemo(): Promise<GlobalesNpm> {
  if (globalesMemo && Date.now() - globalesMemo.cuando < 60_000) return Promise.resolve(globalesMemo.nombres)
  return Promise.all([instaladosNpm(), instaladosNpm(spawn, prefijoMotores(app.getPath('userData')))])
    .then(([globales, propios]) => { const nombres = new Map([...globales, ...propios]); globalesMemo = { cuando: Date.now(), nombres }; return nombres })
}

async function elegirMotor(id: unknown): Promise<MotorElegido | { error: string }> {
  const m = await elegirMotorSinEntrada(id)
  const entrarCon = typeof id === 'string' ? leerEntradas(ficheroEntradas())[id] : undefined
  return 'error' in m || !entrarCon ? m : { ...m, entrarCon }
}
const ficheroEntradas = () => join(app.getPath('userData'), 'motores', 'entrada.json')

async function elegirMotorSinEntrada(id: unknown): Promise<MotorElegido | { error: string }> {
  if (typeof id !== 'string') return { error: 'Agente no válido.' }
  if (id === ESME.id) return (await modelosDeEsme()).length ? ESME : { error: SIN_PROVEEDOR }
  const m = (await detectar()).find((x) => x.id === id)
  if (m) {
    if (!m.instalado || !m.ruta) return { error: `«${m.nombre}» no está instalado en este equipo.` }
    // también los locales reciben sus llaves del llavero (OpenCode y Qwen: tu OpenRouter), no solo los del registro
    const propia = credencialesDe(m.id, (i) => keys.get(i), join(app.getPath('userData'), 'motores'))
    return { id: m.id, nombre: m.nombre, comando: m.ruta, args: [...m.args, ...(propia?.argsExtra ?? [])], ...(propia ? { env: propia.env } : {}) }
  }
  // Escalón del registro: motor instalado por el propio Taller (`npm install -g`) y lanzado por el puente,
  // con las credenciales del llavero si el motor las pide y el llavero las tiene.
  const registro = await cargarRegistro(app.getPath('userData')).catch(() => [])
  const r = registro.find((x) => x.id === id)
  if (!r) return { error: `La IA «${id}» no está en este ordenador: elige otra.` }
  const globales = await globalesConMemo().catch(() => new Map())
  const lanzable = await lanzarRegistro(r, globales)
  if ('error' in lanzable) return { error: `«${r.nombre}»: ${lanzable.error}` }
  const carpetaMotores = join(app.getPath('userData'), 'motores')
  const credencial = credencialesDe(r.id, (i) => keys.get(i), carpetaMotores)
  return {
    id: r.id, nombre: r.nombre, comando: lanzable.comando,
    args: [...lanzable.args, ...(credencial?.argsExtra ?? [])],
    env: credencial ? { ...lanzable.env, ...credencial.env } : lanzable.env,
  }
}

// ---------- El instalador y el puente del registro: el catálogo deja de mirar y empieza a hacer ----------
const instancias = new Set<string>()
// Lo que dijo la última prueba de cuenta de cada motor: el relevo no le pasa el testigo a uno que hace poco pedía entrar o
// no tenía cuota (lo que no se ha probado sí cuenta: no se sabe que falle).
const cuentasProbadas = new Map<string, { estado: EstadoCuenta['estado']; cuando: number }>()
const cuentaUtil = (id: string) => { const c = cuentasProbadas.get(id); return !c || c.estado === 'lista' || Date.now() - c.cuando > 6 * 3600_000 }

/** Instala de verdad un motor del registro en la carpeta de motores de Esme (`npm install -g --prefix …`, prefijo.ts):
 *  así un cambio de versión de Node no lo borra. El detalle corre en vivo. */
export async function instalarMotor(id: unknown, lanzar: typeof spawn = spawn): Promise<{ ok: true; nombre: string } | { ok: false; error: string }> {
  if (typeof id !== 'string' || !id || id.length > 80) return { ok: false, error: 'Datos no válidos.' }
  if (instancias.has(id)) return { ok: false, error: 'Su instalación ya está corriendo.' }
  const registro = await cargarRegistro(app.getPath('userData')).catch(() => [])
  const m = registro.find((x) => x.id === id)
  if (!m) return { ok: false, error: 'Ese agente no está en el registro.' }
  const paquete = m.instalacion ? paqueteDe(m.instalacion) : null
  if (!paquete) return { ok: false, error: 'Este agente no declara instalación automática: revisa su repositorio.' }
  instancias.add(id)
  try {
    return await new Promise((res) => {
      const p = lanzar(process.platform === 'win32' ? 'npm.cmd' : 'npm', argsInstalar(paquete, prefijoMotores(app.getPath('userData'))), { env: process.env })
      let viviendo = true
      const reloj = setTimeout(() => { viviendo = false; p.kill('SIGKILL') }, 10 * 60_000)
      p.stdout?.on('data', (d: unknown) => emitir('taller:instalar-progreso', { id, trozo: String(d) }))
      p.stderr?.on('data', (d: unknown) => emitir('taller:instalar-progreso', { id, trozo: String(d) }))
      p.on('error', (e) => { clearTimeout(reloj); res({ ok: false, error: mensaje(e) }) })
      p.on('close', (code) => {
        clearTimeout(reloj)
        if (!viviendo) return res({ ok: false, error: 'La instalación agotó sus diez minutos.' })
        if (code === 0) { globalesMemo = null; emitir('taller:instalar-progreso', { id, listo: true }); return res({ ok: true, nombre: m.nombre }) }
        res({ ok: false, error: `npm terminó con código ${code}; mira su propio detalle en la terminal.` })
      })
    })
  } finally { instancias.delete(id) }
}

/** La mente se entera de cómo va el equipo (qué te quedas, qué descartas, qué se rompe). Se llama al
 *  despertar la mente y cuando algo se rompe: si no, la lección se queda sin escribir hasta que
 *  aplicas o descartas algo, y entonces no sirve de nada. */
export function aprenderEquipo() {
  return taller?.aprenderEquipo() ?? Promise.resolve()
}

// Una tarea nacida del tablero del equipo cuenta al equipo cómo acabó (equipo/equipo.ts).
const vigia = vigiaTablero(equipoActivo)

export function registerTaller(o: { brainInfo: () => { url: string; token: string } | null }) {  const t = new Taller({
    dir: join(app.getPath('userData'), 'taller'),
    // Esme trabaja dentro de la app; los demás motores, por ACP
    abrirSesion: (x) => (x.comando === MOTOR_PROPIO ? abrirSesionPropia(x, { ...depsPropio, ...servicioDonde().paraMotor(x) }) : abrirSesionMotor(x)),   // sus órdenes, en el sitio de la tarea (donde/)
    emitir: (canal, dato) => {
      if (canal === 'cambio') void vigia(dato as Parameters<typeof vigia>[0])
      for (const f of oyentes) try { f(canal, dato) } catch (e) { console.error('[taller] un oyente falló:', mensaje(e)) }
      emitir(`taller:${canal}`, dato)
    },
    mcp: () => mcpDeEsme(o.brainInfo()),
    // La herencia: la mente a la que el Taller le pregunta qué sabe del encargo antes de la primera pregunta.
    mente: () => o.brainInfo(),
    masMcp: () => { try { return mcpParaTaller() } catch { return [] } },
    resolverMotor: async (id) => { const m = await elegirMotor(id); return 'error' in m ? null : m },
    // El relevo automático (taller.ts): si un motor se queda sin cuota o sin cuenta, la tarea sigue con otro de los tuyos,
    // instalado y que no pida tu aprobación. No coge el primero de la lista: coge el que MÁS acierta según su
    // historial real (eleccion.ts, el Tálamo de los motores); los nuevos arrancan en 0,5 y se prueban igual. Antes que
    // eso, otro plan ya pagado con sitio (taller/reparto.ts): pasar a una clave o al uso extra es pagar.
    siguienteMotor: async (excluir) => {
      const todos = await motoresTaller(), ahora = Date.now()
      const porMotor = taller ? (await taller.curva()).porMotor : []
      const porId = new Map(todos.map((m) => [m.id, m]))
      const plan = await planesDe(todos.filter((m) => m.instalado && !excluir.includes(m.id)).map((m) => m.id), ahora)
      for (const id of ordenarPorPlan(ordenarMotoresPorHistorial(todos.map((m) => m.id), porMotor), plan, ahora)) {
        const m = porId.get(id)!
        if (!m.instalado || excluir.includes(m.id) || m.cumplimiento === 'requiere-aprobacion' || !cuentaUtil(m.id) || !motorPermitido(m.id, m.nombre)) continue
        const e = await elegirMotor(m.id)
        if (!('error' in e)) return e
      }
      return null
    },
    // El relevo antes del corte (taller/relevo-ventana.ts): lo que el programa oficial de cada proveedor dijo de tu plan.
    plan: (proveedor) => planDe(proveedor),
    // Cada turno que termina alimenta el Uso de la app: la historia del gasto real por tarea.
    // y si la tarea pasa el tope por tarea de tu organización, se para (su trabajo queda en la copia)
    alAnotar: (a) => { if (trasGastar(a.tareaId, anotarConsumo({ ts: Date.now(), proveedor: a.motorId, modelo: a.modelo ?? a.motorNombre, entrada: a.delta.entrada,
      salida: a.delta.salida + a.delta.pensamiento, origen: a.origen, tarea: a.tareaId, titulo: a.titulo,
      ...(a.delta.cacheLectura !== undefined ? { cacheLectura: a.delta.cacheLectura } : {}), ...(a.delta.cacheEscritura !== undefined ? { cacheEscritura: a.delta.cacheEscritura } : {}),
      ...(a.delta.llamadas ? { llamadas: a.delta.llamadas } : {}), ...(a.delta.base ? { base: a.delta.base } : {}),
      ...(a.coste ? { costeDirecto: { cantidad: a.coste.cantidad, moneda: a.coste.moneda } } : {}) }))) void taller?.parar(a.tareaId).catch(() => {}) },
    // La prueba de la v1: lanzar, aplicar, deshacer, relevo y fallos, en el registro local si el probador lo encendió
    alHecho: (h) => { registroDeLaPrueba().anotar(h); hechoDeTaller(h) },
    // las reglas de tu organización (empresa/): antes de crear cualquier tarea y antes de cada permiso
    empresa: { antesDeCrear: antesDeCrearTarea, permiso: permisoDeEmpresa },
    // el instinto, en sombra: se hace la pregunta de cada permiso que se te pide y tu respuesta lo examina (instinto/)
    instinto: sombraParaElTaller(),
    // la comprobación del recibo, en el mismo sitio donde trabajó la tarea; y el recibo dice cuál (donde/)
    correrComprobacion: (d, orden, o) => servicioDonde().comprobar(d, orden, o) ?? correrComprobacion(d, orden, o),
    donde: (d) => servicioDonde().dondeDe(d),
  })
  taller = t
  listo = t.cargar().then(() => true, (e) => { console.error('[taller] no cargó:', mensaje(e)); return false })

  const accion = async (f: () => Promise<unknown> | unknown) => {
    try { await f(); return { ok: true } } catch (e) { return { ok: false, error: mensaje(e) } }
  }
  const entrada = { ok: false, error: 'Datos no válidos.' }

  ipcMain.handle('taller:motores', () => motoresTaller())
  // los programas que pide un agente de la Tienda (node, git…) y que no están en este equipo: la Tienda lo dice antes
  ipcMain.handle('taller:faltan', async (_e, nombres: unknown) => faltanProgramas(nombres, await whichDelEquipo(app.getPath('userData'))))
  ipcMain.handle('taller:plantillas', () => leePlantillas(join(app.getPath('userData'), 'taller')))
  ipcMain.handle('taller:guardarPlantilla', (_e, p: unknown) => (p && typeof p === 'object' ? guardaPlantilla(join(app.getPath('userData'), 'taller'), p as NuevaPlantilla) : { ok: false as const, error: 'Datos no válidos.' }))
  ipcMain.handle('taller:borrarPlantilla', (_e, id: unknown) => (typeof id === 'string' ? borraPlantilla(join(app.getPath('userData'), 'taller'), id) : { ok: false as const, error: 'Datos no válidos.' }))
  // Entrar en un agente que pide sesión (Cline, OpenCode, Qwen…): primero cómo se entra; luego Esme llama a authenticate con
  // el método elegido (algunos abren tu navegador para que entres con tu cuenta) y, si funciona, lo recuerda para siempre.
  // tus agentes al día: qué versión tienes, si hay otra y actualizar (main/motores/actualizar.ts; idea de MonoCode y Deska)
  ipcMain.handle('agentes:versiones', async () => {
    const motores = (await detectar()).filter((m) => m.instalado && m.ruta)
    return Promise.all(motores.map((m) => versionDe({ id: m.id, comando: m.ruta! }).catch(() => ({ id: m.id, instalada: null, ultima: null, hayNueva: false, orden: null }))))
  })
  ipcMain.handle('agentes:actualizar', async (_e, id: unknown) => {
    const m = (await detectar()).find((x) => x.id === id && x.instalado && x.ruta)
    if (!m) return { ok: false, antes: null, despues: null, detalle: 'Ese agente no está instalado en este equipo.' }
    return actualizar({ id: m.id, comando: m.ruta! })
  })
  ipcMain.handle('agentes:metodos', async (_e, id: unknown): Promise<{ ok: true; metodos: MetodoEntrada[]; actual: string | null } | { ok: false; error: string }> => {
    if (id === ESME.id) return { ok: true, metodos: [], actual: null }   // Esme no entra en ninguna cuenta: usa tus proveedores
    const m = await elegirMotorSinEntrada(id)
    if ('error' in m) return { ok: false, error: m.error }
    try { return { ok: true, metodos: await metodosDeEntrada({ comando: m.comando, args: m.args, cwd: tmpdir(), env: m.env }), actual: leerEntradas(ficheroEntradas())[m.id] ?? null } }
    catch (e) { return { ok: false, error: mensaje(e) } }
  })
  // La prueba de cuenta (sesion-acp.ts → probarCuenta): ¿este motor puede trabajar ahora mismo? Gasta una palabra.
  ipcMain.handle('agentes:probar', async (_e, id: unknown): Promise<{ ok: true; cuenta: EstadoCuenta } | { ok: false; error: string }> => {
    if (id === ESME.id) {
      // como los demás: una pregunta de una palabra (antes se daba por lista sin preguntar)
      const cuenta = await probarEsme(await modelosDeEsme(), (m, abortSignal) => generateText({ model: depsPropio.hacerModelo(m), prompt: 'Responde solo con la palabra: ok', maxOutputTokens: 16, abortSignal, maxRetries: 0 }), SIN_PROVEEDOR)
      cuentasProbadas.set(ESME.id, { estado: cuenta.estado, cuando: Date.now() })
      return { ok: true, cuenta }
    }
    const m = await elegirMotor(id)
    if ('error' in m) return { ok: false, error: m.error }
    const cwd = await mkdtemp(join(tmpdir(), 'esme-cuenta-'))
    try {
      const cuenta = await probarCuentaMotor({ comando: m.comando, args: m.args, cwd, env: m.env, ...(m.entrarCon ? { entrarCon: m.entrarCon } : {}) })
      cuentasProbadas.set(m.id, { estado: cuenta.estado, cuando: Date.now() })
      return { ok: true, cuenta }
    } catch (e) { return { ok: false, error: mensaje(e) } }
    finally { void rm(cwd, { recursive: true, force: true }).catch(() => {}) }
  })
  ipcMain.handle('agentes:entrar', async (_e, id: unknown, metodo: unknown) => {
    if (id === ESME.id) return { ok: false, error: 'Esme no entra en ninguna cuenta: trabaja con tus proveedores de Ajustes.' }
    const m = await elegirMotorSinEntrada(id)
    if ('error' in m) return { ok: false, error: m.error }
    if (metodo === null) { guardarEntrada(ficheroEntradas(), m.id, null); return { ok: true } }
    if (!textoCorto(metodo)) return entrada
    let metodos: MetodoEntrada[]
    try { metodos = await metodosDeEntrada({ comando: m.comando, args: m.args, cwd: tmpdir(), env: m.env }) } catch (e) { return { ok: false, error: mensaje(e) } }
    const x = metodos.find((k) => k.id === metodo)
    if (!x) return { ok: false, error: 'Ese método no existe en este agente.' }
    if (x.terminal) return { ok: false, terminal: true, error: `«${x.nombre}» se hace en una terminal: abre Terminal y escribe «${m.comando.split('/').pop()} ${m.args.join(' ')}».` }
    const cwd = await mkdtemp(join(tmpdir(), 'esme-entrar-'))
    try {
      const s = await abrirSesionACP({ comando: m.comando, args: m.args, cwd, env: m.env, entrarCon: x.id, alEvento: () => {}, alPedirPermiso: async () => 'cancelar' })
      s.cerrar()
      guardarEntrada(ficheroEntradas(), m.id, x.id)
      return { ok: true }
    } catch (e) { return { ok: false, error: mensaje(e) } }
    finally { await rm(cwd, { recursive: true, force: true }).catch(() => {}) }
  })
  ipcMain.handle('plantilla:proponer', (_e, prompt: unknown, modelo: unknown) => (typeof prompt === 'string' && prompt.length > 10 ? proponerPlantilla(prompt, typeof modelo === 'string' ? modelo : undefined) : Promise.resolve({ ok: false as const, error: 'Datos no válidos.' })))
  ipcMain.handle('plantilla:usuario:lista', () => { try { return { ok: true as const, lista: plantillasUsuario().lista() } } catch (e) { return { ok: false as const, error: e instanceof Error ? e.message : String(e) } } })
  ipcMain.handle('plantilla:usuario:guardar', (_e, id: unknown, pl: unknown) => { try { plantillasUsuario().guardar(id as string, pl); return { ok: true as const } } catch (e) { return { ok: false as const, error: e instanceof Error ? e.message : String(e) } } })
  ipcMain.handle('plantilla:usuario:quitar', (_e, id: unknown) => { try { plantillasUsuario().quitar(id as string); return { ok: true as const } } catch (e) { return { ok: false as const, error: e instanceof Error ? e.message : String(e) } } })
  ipcMain.handle('taller:instalarMotor', (_e, id: unknown) => instalarMotor(id))
  // Claude Code con un botón (motores/claude-cuenta.ts): instalar el oficial y entrar con tu suscripción.
  const buscarClaude = async (bin: string) => (await whichDelEquipo(app.getPath('userData')))(bin)
  let claudeOcupado = false
  const unaVez = async <T>(f: () => Promise<T>): Promise<T | { ok: false; error: string }> => {
    if (claudeOcupado) return { ok: false, error: 'Ya estoy en ello.' }
    claudeOcupado = true
    try { return await f() } finally { claudeOcupado = false }
  }
  ipcMain.handle('claude:estado', () => estadoClaude({ buscar: buscarClaude, ejecutar: ejecutarDeVerdad }))
  ipcMain.handle('claude:instalar', () => unaVez(() => instalarClaude({ plataforma: process.platform, ejecutar: ejecutarDeVerdad, buscar: buscarClaude,
    alProgreso: (trozo) => emitir('claude:progreso', { fase: 'instalando', trozo }) })))
  ipcMain.handle('claude:entrar', () => unaVez(async () => {
    const e = await estadoClaude({ buscar: buscarClaude, ejecutar: ejecutarDeVerdad })
    if (!e.instalado) return { ok: false as const, error: 'Claude Code no está instalado.' }
    if (e.dentro) return { ok: true as const }
    return entrarClaude(e.ruta, { ejecutar: ejecutarDeVerdad, alEnlace: (enlace) => emitir('claude:progreso', { fase: 'entrando', enlace }) })
  }))
  ipcMain.handle('taller:lista', () => t.lista())
  ipcMain.handle('taller:eventos', async (_e, id: unknown) => (idValido(id) ? t.eventos(id).catch(() => []) : []))
  ipcMain.handle('taller:crear', async (_e, p: { motor?: unknown; carpeta?: unknown; texto?: unknown; config?: unknown; arena?: unknown; acceso?: unknown; rol?: unknown; objetivo?: unknown; origen?: unknown; etiquetas?: unknown; plan?: unknown } | null) => {
    const config = p ? configValida(p.config) : undefined
    if (!p || config === null || (p.etiquetas !== undefined && !etiquetasValidas(p.etiquetas)) || (p.arena !== undefined && !idValido(p.arena)) || !textoValido(p.texto) || !(p.carpeta === null || (typeof p.carpeta === 'string' && p.carpeta.length > 0)) || (p.origen !== undefined && !textoCorto(p.origen))) return entrada
    const motor = await elegirMotor(p.motor)
    if ('error' in motor) return { ok: false, error: motor.error }
    const rol = rolValido(p.rol) ? t.roles().find((r) => r.id === p.rol) ?? null : null
    // el plan que viste (si lo dio Esme para este mismo proveedor); si no, se hace solo, sin frenar la tarea. Las de una
    // arena o un oficio no lo llevan: su plan es el del conjunto.
    const solo = typeof p.arena !== 'string' && !rol
    const visto = solo && typeof p.plan === 'string' ? planesRecientes.get(p.plan) : undefined
    const mismo = !!visto && visto.texto === p.texto && visto.carpeta === p.carpeta && visto.plan.quien.motor === motor.id
      && visto.config?.model === config?.model && visto.config?.escalera === config?.escalera
    const plan = mismo ? visto.plan : undefined
    if (plan) planesRecientes.delete(plan.id)
    let tarea
    try { tarea = t.crear({ motor, carpeta: p.carpeta, texto: p.texto, config, ...(plan ? { plan } : {}), ...(typeof p.arena === 'string' ? { arena: p.arena } : {}), ...(accesoValido(p.acceso) ? { acceso: p.acceso } : {}), ...(rol ? { rol } : {}), ...(typeof p.objetivo === 'string' && p.objetivo ? { objetivo: p.objetivo } : {}), ...(typeof p.origen === 'string' && p.origen ? { origen: p.origen } : {}), ...(etiquetasValidas(p.etiquetas) ? { etiquetas: p.etiquetas } : {}) }) } catch (e) { return { ok: false, error: mensaje(e) } }
    if (solo && !plan) planearDespues(tarea.id, { texto: p.texto, carpeta: p.carpeta, motor: motor.id, ...(config ? { config } : {}) })
    return { ok: true, tarea }
  })
  ipcMain.handle('taller:roles', () => t.roles())
  // Las etiquetas propias de una tarea: las cambias tú (desde su documento); las secciones del oficio filtran por ellas.
  ipcMain.handle('taller:etiquetar', (_e, id: unknown, etiquetas: unknown) => (idValido(id) && etiquetasValidas(etiquetas) ? accion(() => { t.etiquetar(id, etiquetas) }) : entrada))
  // El Deshacer de «Aprendí: …»: la tarea olvida lo que aprendió ella (taller.ts → olvidarAprendido comprueba que fue ella).
  ipcMain.handle('taller:olvidarAprendido', (_e, id: unknown, memoria: unknown) => (idValido(id) && typeof memoria === 'string' && MEMORIA.test(memoria) ? accion(() => t.olvidarAprendido(id, memoria)) : entrada))
  ipcMain.handle('taller:seguir', (_e, id: unknown, texto: unknown) => (idValido(id) && textoValido(texto) ? accion(() => t.seguir(id, texto)) : entrada))
  // lo que se cortó (Esme se cerró, se cayó o el ordenador se apagó) sigue donde iba: en una conversación nueva, con lo hablado
  ipcMain.handle('taller:retomar', (_e, id: unknown) => (idValido(id) ? accion(() => t.retomar(id)) : entrada))
  // o se deja parada: ya no te espera (taller.ts → dejarCorte)
  ipcMain.handle('taller:dejar-corte', (_e, id: unknown) => (idValido(id) ? accion(() => t.dejarCorte(id)) : entrada))
  // Steering en caliente: corregir al motor mientras trabaja, sin perder lo hecho (taller.ts → corregir).
  ipcMain.handle('taller:corregir', (_e, id: unknown, texto: unknown) => (idValido(id) && textoValido(texto) ? accion(() => t.corregir(id, texto)) : entrada))
  // El relevo a mano: si el automático no pudo seguir, eliges a quién pasarle el testigo, sin perder lo hecho (taller.ts → relevarA).
  ipcMain.handle('taller:relevarA', async (_e, id: unknown, motor: unknown, modelo: unknown) => {
    if (!idValido(id) || (modelo !== undefined && modelo !== null && !textoCorto(modelo))) return entrada
    const m = await elegirMotor(motor)
    if ('error' in m) return { ok: false, error: m.error }
    try { return { ok: true, tarea: await t.relevarA(id, m, typeof modelo === 'string' ? { model: modelo } : undefined) } } catch (e) { return { ok: false, error: mensaje(e) } }
  })
  // El parlamento: relevos reales de 2 a 5, cada uno con su oficio y su motor (la elección la hace el creador).
  ipcMain.handle('taller:parlamentar', async (_e, p: unknown) => {
    if (!parlamentoValido(p)) return entrada
    try {
      return await t.parlamentar({ texto: p.texto, carpeta: p.carpeta, relevos: p.relevos.map((r) => { const config = configValida(r.config); return { rol: r.rol, motor: r.motor, ...(r.etapa?.trim() ? { etapa: r.etapa } : {}), ...(config ? { config } : {}) } }), ...(accesoValido(p.acceso) ? { acceso: p.acceso } : {}) })
    } catch (e) { return { ok: false, error: mensaje(e) } }
  })
  ipcMain.handle('taller:parar', (_e, id: unknown) => (idValido(id) ? accion(() => t.parar(id)) : entrada))
  ipcMain.handle('taller:descartar', (_e, id: unknown) => (idValido(id) ? accion(() => { cerrarVista(id); return t.descartar(id) }) : entrada))
  ipcMain.handle('taller:configurar', (_e, id: unknown, opcion: unknown, valor: unknown) =>
    (idValido(id) && textoCorto(opcion) && textoCorto(valor) ? accion(() => t.configurar(id, opcion, valor)) : entrada))
  ipcMain.handle('taller:opcionesMotor', (_e, motorId: unknown): Promise<OpcionConfig[]> => (typeof motorId === 'string' ? opcionesDe(motorId) : Promise.resolve([])))
  ipcMain.handle('taller:aplicar', (_e, id: unknown, forzar: unknown) => (idValido(id) ? t.aplicar(id, { forzar: forzar === true }) : entrada))
  // El consejo antes de aplicar: otros motores revisan el diff en paralelo; un bloqueo manda (taller.ts → consejo).
  ipcMain.handle('taller:consejo', (_e, id: unknown) => (idValido(id) ? t.consejo(id) : entrada))
  // El consejo de modelos (misma pregunta a varios motores): cada respuesta es una tarea real etiquetada «consejo».
  // La síntesis del consejo con tu suscripción (8-nov): el prompt lo arma la vista con las posturas como dato.
  ipcMain.handle('taller:sintesisConsejo', (_e, prompt: unknown) =>
    (typeof prompt === 'string' && prompt.trim().length >= 3 && textoValido(prompt) ? t.sintesisConsejo(prompt) : entrada))
  ipcMain.handle('taller:consejoPregunta', (_e, pregunta: unknown, carpeta: unknown, cuantos: unknown) =>
    (typeof pregunta === 'string' ? t.consejoPregunta(pregunta, { carpeta: typeof carpeta === 'string' ? carpeta : null, cuantos: typeof cuantos === 'number' ? cuantos : undefined }) : entrada))
  // La traza: en qué se fue el tiempo de una tarea (taller.ts → traza). Solo el resumen cruza a la vista.
  ipcMain.handle('taller:traza', async (_e, id: unknown) => {
    if (!idValido(id)) return entrada
    try { return { ok: true, traza: await t.traza(id) } } catch (e) { return { ok: false, error: mensaje(e) } }
  })
  // La película: lo que hizo una tarea, paso a paso (pelicula.ts). Cruza la película, no los miles de eventos.
  ipcMain.handle('taller:pelicula', async (_e, id: unknown) => {
    if (!idValido(id)) return entrada
    try { return { ok: true, pelicula: await t.pelicula(id) } } catch (e) { return { ok: false, error: mensaje(e) } }
  })
  ipcMain.handle('taller:deshacer', (_e, id: unknown) => (idValido(id) ? t.deshacer(id) : entrada))
  ipcMain.handle('taller:puntos', (_e, id: unknown) => (idValido(id) ? t.puntos(id) : entrada))
  ipcMain.handle('taller:deshacerTurno', (_e, id: unknown, sha: unknown) =>
    (idValido(id) && typeof sha === 'string' && sha.length > 0 ? t.deshacerTurno(id, sha) : entrada))
  ipcMain.handle('taller:deshacerUltimoTurno', (_e, id: unknown) => (idValido(id) ? t.deshacerUltimoTurno(id) : entrada))
  ipcMain.handle('taller:guardarRama', (_e, id: unknown, mensaje: unknown) => {
    if (!idValido(id) || !(mensaje === undefined || mensaje === null || (typeof mensaje === 'string' && mensaje.length <= 300))) return entrada
    return t.guardarEnRama(id, typeof mensaje === 'string' ? mensaje : undefined)
  })
  ipcMain.handle('taller:exportar', async (_e, id: unknown) => {
    if (!idValido(id)) return entrada
    const tarea = t.lista().find((x) => x.id === id)
    if (!tarea) return { ok: false, error: 'La tarea no existe.' }
    const documentos = join(homedir(), 'Documentos')
    const base = await access(documentos).then(() => documentos, () => homedir())
    const slug = tarea.titulo.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'tarea'
    const r = await dialog.showSaveDialog({ defaultPath: join(base, slug) })
    if (r.canceled || !r.filePath) return { ok: false, error: 'cancelado' }
    return t.exportar(id, r.filePath)
  })
  ipcMain.handle('taller:veredictos', () => t.veredictos())
  ipcMain.handle('taller:curva', () => t.curva())
  // El libro de resultados y la curva que baja (taller/resultados.ts, taller/curva-coste.ts): lo que rindió cada tarea, y
  // lo que cuesta cada resultado comprobado por tipo de tarea a lo largo del tiempo. Sin el coste del motor, el del catálogo.
  ipcMain.handle('taller:resultados', () => t.resultados())
  // Tu juez (taller/tu-juez.ts): cuánto coincide el recibo con lo que decides ante cada resultado, y si ya es fiable.
  ipcMain.handle('taller:tuJuez', () => t.tuJuez())
  // El plan de vuelo antes de encargar: quién la hará, cuánto tardará y costará, y cómo se comprobará. Su id va luego en
  // `crear` (plan), y al acabar la tarea su recibo lo contrasta con lo que pasó (taller.ts → contraste).
  ipcMain.handle('taller:planDeVuelo', async (_e, p: { texto?: unknown; carpeta?: unknown; motor?: unknown; config?: unknown; esfuerzo?: unknown } | null) => {
    const config = p ? configValida(p.config) : undefined
    if (!p || config === null || !textoValido(p.texto) || !(p.carpeta === null || p.carpeta === undefined || (typeof p.carpeta === 'string' && p.carpeta.length > 0))
      || (p.esfuerzo !== undefined && !esEsfuerzo(p.esfuerzo))
      || (p.motor !== undefined && p.motor !== null && !(typeof p.motor === 'string' && MOTOR.test(p.motor)))) return entrada
    try {
      const plan = await planear({ texto: p.texto, carpeta: typeof p.carpeta === 'string' ? p.carpeta : null, ...(typeof p.motor === 'string' ? { motor: p.motor } : {}), ...(config ? { config } : {}), ...(esEsfuerzo(p.esfuerzo) ? { esfuerzo: p.esfuerzo } : {}) })
      // con la configuración que sale del esfuerzo: crear() la pide igual para dar por bueno este plan
      return 'error' in plan ? { ok: false, error: plan.error } : { ok: true, plan, config: planesRecientes.get(plan.id)?.config ?? {} }
    } catch (e) { return { ok: false, error: mensaje(e) } }
  })
  // Varios futuros: antes, quién iría y lo que costaría el conjunto; luego, lanzarlos, ver cómo van y quedarse con uno.
  ipcMain.handle('taller:planFuturos', async (_e, p: unknown) => {
    if (!futurosValidos(p)) return entrada
    try {
      const r = await prepararFuturos(p)
      return 'error' in r ? { ok: false, error: r.error } : { ok: true, candidatos: r.candidatos, planes: r.planes, plan: r.plan }
    } catch (e) { return { ok: false, error: mensaje(e) } }
  })
  ipcMain.handle('taller:futuros', async (_e, p: unknown) => {
    if (!futurosValidos(p)) return entrada
    try {
      const r = await prepararFuturos(p)
      if ('error' in r) return { ok: false, error: r.error }
      const candidatos: { motor: MotorElegido; config?: Record<string, string> }[] = []
      // con un nivel de esfuerzo, cada intento lleva su razonamiento y su memoria; el modelo de cada uno lo eligió el reparto
      const perfil = p.esfuerzo ? perfilDe(p.esfuerzo, leerPreferencias(archivoEsfuerzo()).ajustes[p.esfuerzo]) : null
      for (const c of r.candidatos) {
        const m = await elegirMotor(c.motor)
        if ('error' in m) return { ok: false, error: m.error }
        const config = perfil ? prepararNivel(perfil, (await opcionesDe(c.motor, { sondear: false })).find((o) => o.id === 'model'), c.modeloId).config
          : c.modeloId ? { model: c.modeloId } : undefined
        candidatos.push({ motor: m, ...(config ? { config } : {}) })
      }
      const { arena, tareas } = t.futuros({ texto: p.texto, carpeta: p.carpeta, candidatos, ...(accesoValido(p.acceso) ? { acceso: p.acceso } : {}), ...(p.pararAlComprobar ? { pararAlComprobar: true } : {}) })
      return { ok: true, arena, tareas, candidatos: r.candidatos, plan: r.plan }
    } catch (e) { return { ok: false, error: mensaje(e) } }
  })
  ipcMain.handle('taller:futurosEstado', (_e, arena: unknown) => (typeof arena === 'string' && ARENA_FUTUROS.test(arena) ? t.estadoFuturos(arena, precioDeTarea) : null))
  ipcMain.handle('taller:quedarseCon', async (_e, arena: unknown, id: unknown) => {
    if (typeof arena !== 'string' || !ARENA_FUTUROS.test(arena) || !idValido(id)) return entrada
    try { return await t.quedarseCon(arena, id) } catch (e) { return { ok: false, error: mensaje(e) } }
  })
  // El esfuerzo total: los niveles (con lo que les cambiaste), lo que eliges por tipo y por carpeta, el nivel que toca a
  // una tarea, su configuración para lanzarla (va en `crear` o en `futuros` con `esfuerzo`) y el precio de cada nivel.
  ipcMain.handle('esfuerzo:niveles', () => {
    const ajustes = leerPreferencias(archivoEsfuerzo()).ajustes
    return ELECCIONES.map((e) => ({ id: e, nombre: NOMBRE_NIVEL[e], frase: FRASE_NIVEL[e], perfil: e === 'auto' ? null : perfilDe(e, ajustes[e]) }))
  })
  ipcMain.handle('esfuerzo:preferencias', () => leerPreferencias(archivoEsfuerzo()))
  ipcMain.handle('esfuerzo:fijar', (_e, c: unknown) => {
    const cambio = cambioValido(c)
    if (!cambio) return entrada
    try {
      const preferencias = aplicarCambio(leerPreferencias(archivoEsfuerzo()), cambio)
      guardarPreferencias(archivoEsfuerzo(), preferencias)
      return { ok: true, preferencias }
    } catch (e) { return { ok: false, error: mensaje(e) } }
  })
  ipcMain.handle('esfuerzo:preparar', async (_e, p: unknown) => {
    const pedido = pedidoEsfuerzo(p)
    if (!pedido) return entrada
    try { const r = await prepararEsfuerzo(pedido); return 'error' in r ? { ok: false, error: r.error } : { ok: true, ...r } } catch (e) { return { ok: false, error: mensaje(e) } }
  })
  ipcMain.handle('esfuerzo:planes', async (_e, p: unknown) => {
    const pedido = pedidoEsfuerzo(p)
    if (!pedido) return entrada
    try { const r = await planesEsfuerzo(pedido); return 'error' in r ? { ok: false, error: r.error } : { ok: true, ...r } } catch (e) { return { ok: false, error: mensaje(e) } }
  })
  ipcMain.handle('taller:curvaCoste', async () => curvaCosteDe(await t.resultados(), { ahora: Date.now(), precio: (motor, modelo) => precioDe(motor, modelo ?? '') }))
  // Con quién aciertas (taller/por-proveedor.ts): de lo que le diste a cada proveedor, cuánto salió bien y lo que costó cada acierto.
  ipcMain.handle('taller:porProveedor', async () => porProveedorDe(await t.resultados(), { precio: (motor, modelo) => precioDe(motor, modelo ?? '') }))
  ipcMain.handle('taller:responder', (_e, id: unknown, opcion: unknown) => {
    if (!idValido(id) || typeof opcion !== 'string' || opcion.length === 0 || opcion.length > 200) return entrada
    t.responder(id, opcion)
    return { ok: true }
  })
  ipcMain.handle('taller:diff', async (_e, id: unknown) => {
    if (!idValido(id)) return { texto: '', truncado: false }
    try { return await t.diff(id) } catch { return { texto: '', truncado: false } }
  })
  // Encargar desde Oficio (la muesca, el primer arranque, la paleta, el Lienzo), en la carpeta de trabajo de la persona.
  // `motor`: el proveedor elegido junto a la caja de la conversación (el motor que Esme lanza por él); sin él, decide el
  // Taller (tu suscripción primero). Un motor que no existe o no está instalado vuelve con su motivo, no con otro motor.
  ipcMain.handle('taller:encargar', async (_e, texto: unknown, etiquetas: unknown, carpeta: unknown, motor: unknown, opciones: unknown) => {
    if (typeof texto !== 'string' || texto.trim().length < 3) return { ok: false, error: 'Escribe qué tiene que hacer tu equipo.' }
    if (!textoValido(texto)) return { ok: false, error: 'La tarea es demasiado larga.' }
    if ((etiquetas !== undefined && etiquetas !== null && !etiquetasValidas(etiquetas)) || !carpetaValida(carpeta ?? null)) return entrada
    if (motor !== undefined && motor !== null && !(typeof motor === 'string' && MOTOR.test(motor))) return entrada
    const o = (opciones ?? {}) as { esfuerzo?: unknown; plan?: unknown }
    if (typeof o !== 'object' || (o.esfuerzo !== undefined && !esEsfuerzo(o.esfuerzo)) || (o.plan !== undefined && !idValido(o.plan))) return entrada
    try { return { ok: true, ...(await encargarDesdeChat(texto.trim(), typeof motor === 'string' ? motor : undefined, etiquetasValidas(etiquetas) ? etiquetas : undefined, (carpeta ?? null) as string | null,
      { ...(esEsfuerzo(o.esfuerzo) ? { esfuerzo: o.esfuerzo } : {}), ...(typeof o.plan === 'string' ? { plan: o.plan } : {}) })) } }
    catch (e) { return { ok: false, error: mensaje(e) } }
  })
  ipcMain.handle('taller:carpeta', async () => {
    const r = await dialog.showOpenDialog({ properties: ['openDirectory'] })
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0]
  })
  // Vista previa: un servidor por tarea (solo 127.0.0.1) que sirve su copia, abierto en su index.html.
  ipcMain.handle('taller:vistaPrevia', async (_e, id: unknown) => {
    if (!idValido(id)) return entrada
    const copia = t.lista().find((x) => x.id === id)?.copia
    if (!copia) return { ok: false, error: 'La tarea no tiene copia.' }
    const dir = await buscarIndice(copia.ruta)
    if (dir === null) return { ok: false, error: 'No encuentro un index.html en la copia: la vista previa es para webs.' }
    try {
      let s = vistas.get(id)
      if (!s) { s = await servirCopia(copia.ruta); vistas.set(id, s) }
      return { ok: true, url: s.url + (dir ? `${dir}/` : '') }
    } catch (e) { return { ok: false, error: mensaje(e) } }
  })
  ipcMain.handle('taller:cerrarVista', (_e, id: unknown) => { if (idValido(id)) cerrarVista(id); return { ok: true } })
  ipcMain.handle('taller:abrir', async (_e, id: unknown) => {
    if (!idValido(id)) return entrada
    const copia = t.lista().find((x) => x.id === id)?.copia
    if (!copia) return { ok: false, error: 'La tarea no tiene copia.' }
    const fallo = await shell.openPath(copia.ruta)
    return fallo ? { ok: false, error: fallo } : { ok: true }
  })
  // La agenda: encargos que tu equipo hace solo. Cada minuto se lanza lo que toca como una tarea normal.
  const ficheroAgenda = join(app.getPath('userData'), 'taller', 'agenda.json')
  agenda = leerAgenda(ficheroAgenda)
  const conProxima = () => agenda.map((p) => ({ ...p, proxima: proximaVez(p, Date.now()) }))
  const guardar = () => { guardarAgenda(ficheroAgenda, agenda); emitir('taller:agenda', conProxima()); alCambiarProgramadas() }
  // Como un encargo tuyo: la IA elegida o, sin ella, la que tenga sitio al lanzarse; con su esfuerzo y su plan.
  const enMarcha = (id: string) => { const e = t.lista().find((x) => x.id === id)?.estado; return e === 'trabajando' || e === 'preparando' || e === 'esperando' }
  const revisarAgenda = async () => {
    const cambiadas = await lanzarProgramadas(agenda, Date.now(), { enMarcha, alLanzar: (p, id) => alLanzarProgramado(p, id), alFallar: (p, motivo) => alFallarProgramado(p, motivo),
      encargar: (p) => encargarDesdeChat(p.texto, p.motor ?? undefined, undefined, p.carpeta, p.esfuerzo ? { esfuerzo: p.esfuerzo } : {}) })
    if (cambiadas) guardar()
  }
  revisarProgramadas = revisarAgenda
  relojAgenda = setInterval(() => { void revisarAgenda() }, 60_000)
  setTimeout(() => { void revisarAgenda() }, 15_000)   // al abrir, lo atrasado mientras el equipo estuvo apagado
  ipcMain.handle('taller:agenda', () => conProxima())
  programarInterno = (v: unknown) => {
    const r = validarProgramado(v)
    if (!r.ok) return { ok: false, error: r.motivo }
    if (agenda.length >= 50) return { ok: false, error: 'Ya tienes 50 tareas programadas: quita alguna.' }
    agenda.push({ id: nuevoIdProgramado(), ...r.valor, activo: true, creado: Date.now() }); guardar()
    return { ok: true }
  }
  ipcMain.handle('taller:programar', (_e, v: unknown) => programarInterno!(v))
  ipcMain.handle('taller:pausarProgramado', (_e, id: unknown, activo: unknown) => {
    const p = agenda.find((x) => x.id === id)
    if (!p || typeof activo !== 'boolean') return entrada
    // al reanudar una que se repite, cuenta desde ahora: lo perdido en pausa no sale de golpe
    p.activo = activo; if (activo && seRepite(p.cuando)) p.ultima = Date.now(); guardar(); return { ok: true }
  })
  ipcMain.handle('taller:quitarProgramado', (_e, id: unknown) => {
    const antes = agenda.length; agenda = agenda.filter((x) => x.id !== id)
    if (agenda.length === antes) return entrada
    guardar(); return { ok: true }
  })
}

/** `por`: Esme se cierra (tú o una actualización) o el ordenador se apaga; queda dicho en lo que estaba en marcha. */
export function cerrar(por: 'cierre' | 'apagado' = 'cierre') { if (relojAgenda) clearInterval(relojAgenda); for (const s of vistas.values()) s.cerrar(); vistas.clear(); taller?.cerrarTodo(por) }
