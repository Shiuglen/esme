// Runtime del Taller: tareas con motores ACP, cada una en su copia aislada, con permisos, uso, cambios y persistencia.
import { tituloDe } from './titulo'
import { normalizarEtiquetas } from './etiquetas'
import type { McpServer } from '@agentclientprotocol/sdk'
import { createHash, randomBytes } from 'node:crypto'
import { appendFileSync, copyFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { abrirSesionACP, type EventoMotor, type OpcionConfig } from '../motores/sesion-acp'
import { ClienteCerebro } from '../mente/cliente'
import { bloqueEquipo, bloqueHerencia, eventoHerencia, heredar, heredarEquipo, type Mente } from './herencia'
import { fichaEpisodio } from './episodio'
import { CIERRE_APRENDIZAJE, fuenteDeTarea, leccionDe, quitarAprendizaje } from './aprendizaje'
import { leeCurva } from './curva-io'
import type { Curva } from './curva'
import { SUSCRIPCION } from './suscripcion'
import { cuotaAgotada, errorDelProveedor, esTemporal, fueraHasta, motorSinSalida, noTermino, sesionMuerta, limiteDeRitmo, sinSalidaEnTexto } from './fallos'
import { esNegativaTexto } from './negativa'
import { contextoDeReanudacion } from './reanudar'
import { avisoDeRelevo, decidirRelevo, OPCION_RELEVO, type Decision, type Motivo } from './relevo-contexto'
import { anotarInicio, anotarRecibo, avisoDeInicio, avisoDeSubida, avisoDeTope, avisoSinSubir, cierreComprobar, empezar, OPCION_ESCALERA, pedidoDeSubida, peldanosDe, trasElRecibo,
  type Historial, type Inicio, type Subida } from './escalera'
import { hayComprobacion } from './comprobable'
import { pasoComprobacion, reciboDe, SIN_COMPROBAR, type Comprobacion, type Recibo } from './recibo'
import { comprobado, conLasDeAntes, decisionesValidas, estadoDe, leerResultados, MAX_DECISIONES, resultadoDe, textoDecision, vaAlLibro,
  type Decision as DecisionTuya, type ModoAceptar, type Precio, type QueDecidio, type Resultado } from './resultados'
import { acuerdo, juezDelRecibo, muestrasDelJuez, type Acuerdo } from './tu-juez'
import { clasificarFuturos, type Futuros } from './futuros'
import { contrastar, type Contraste, type PlanVuelo } from './plan-vuelo'
import { correrComprobacion, ordenParaRecomprobar, trasRecomprobar } from './recomprobar'
import type { DondeTarea } from '../donde/tipos'
import { aprieto, avisoDeAligerar, avisoDeCambio, gastoEntre, gastoEsperado, mismoProveedor, OPCION_PROVEEDOR, type Gasto } from './relevo-ventana'
import type { Lectura } from '../conexiones/ventanas'
import { etiqueta, proveedorDe, type Proveedor } from '../motores/proveedor-persona'
import { ESQUEMA_TAREAS, esquemaDe, leerTareas } from './esquema-tareas'
import { baseDe, encargoRelevo, juezDe, planParlamento, podarEvidencia, type Evidencia, type FinParlamento, type Paso, type Relevo } from './parlamento'
import { esDelConsejo, veredictosEfectivos } from './veredictos'
import { decisionDelConsejo, encargoRevision, leerVeredicto, type EstadoConsejo, type Revision } from './consejo'
import { trazaDe, type Traza } from './traza'
import { actaValida, anotaActa, firmaDe, parDeFirma, type ActaRelevo } from './acta'
import { leeRoles, textoConRol, type Rol } from './roles'
import { deltaDeUso, type Estado } from './uso'
import { peliculaDe, type Pelicula } from './pelicula'
import { gratisDeOtroProveedor, otroModeloGratis } from './gratis'
import { autoRespuesta, type Acceso } from './acceso'
import type { SombraDePermisos } from '../instinto/permisos'
import { declaradas, enjaular, notaDeJaulaSobra } from '../motores/jaula'
import { adondeSeLleva, aplicarParche, cambiosCopia, commitCopia, crearCopia, diffCopia, dondeTrabaja, exportarCopia, parcheCopia, puntosCopia, quitarCopia, volverAlPunto, type Cambios, type Copia, type Punto } from './copias'
import { mensajeTurno, turnosDe } from './turnos'
import { SIN_OTRO_MOTOR } from '../donde-claves'
import { claseDeFallo, type HechoTaller } from '../registro-prueba'
import { configConGenoma, memoriaDeConfig, nivelValido, presupuestoMemoria, type NivelEsfuerzo } from '../esfuerzo/niveles'
import { canonico, GENOMA_BASE, type Genoma } from '../genoma/genoma'
import { abrirGenoma, type GenomaVivo } from '../genoma/activo'

export type EstadoTarea = 'preparando' | 'trabajando' | 'esperando' | 'lista' | 'parada' | 'error'
/** Por qué se cortó una tarea que estaba en marcha: Esme se cerró (tú, o una actualización), el equipo se apagó, o Esme se
 *  cayó sin cerrarse (no dejó su marca de cierre). Las caídas seguidas se cuentan: si la tarea tumba a Esme, no se retoma sola. */
export type PorCorte = 'cierre' | 'apagado' | 'caida'
export type Cortada = { cuando: number; por: PorCorte; caidas: number }
/** Un evento tal como se guarda: con su hora (ts), salvo los trozos de texto entre latido y latido. */
export type EventoGuardado = EventoMotor & { ts?: number }
// clase: read, edit, execute, fetch… (ACP). accion: la orden o el fichero real, sin lo que el modelo dice de ella, si el
// motor la sabe dar aparte (de ahí saca el instinto su huella: instinto/huella.ts)
export type Permiso = { titulo: string; opciones: { id: string; nombre: string; tipo: string }[]; clase?: string; accion?: string }
export type UsoTarea = { entrada: number; salida: number; pensamiento: number; cacheLectura?: number; cacheEscritura?: number; llamadas?: number; base?: number; contextoUsado?: number; contextoTotal?: number; coste?: { cantidad: number; moneda: string } }
/** El consejo antes de aplicar (consejo.ts): quién revisó, qué dijo cada uno y la decisión. Caduca con el siguiente turno. */
export type ConsejoTarea = { estado: EstadoConsejo; revisiones: Revision[]; frase: string; cuando: number }
/** La postura de un motor en el consejo de modelos (misma pregunta a varios): lo que dijo, o que no pudo. */
export type PosturaConsejo = { motor: string; motorNombre: string; estado: 'respondio' | 'fallo' | 'tarde'; texto: string; tareaId: string }
export type Tarea = {
  id: string; titulo: string; texto: string; motor: string; motorNombre: string; carpeta: string | null
  estado: EstadoTarea; copia: Copia | null; inicio: number; fin?: number; turnos: number
  primeraRespuestaMs?: number; herramientas: number; cambios: Cambios | null; uso: UsoTarea
  permiso: Permiso | null; error?: string
  actividad: number[]   // 40 cubos de 1,5 s con el número de eventos; el último es el cubo actual
  opciones: OpcionConfig[]; modelo: string | null   // modelo: nombre del valor actual de la opción «model»
  aplicada?: Aplicada   // adónde se llevaron los cambios: carpeta (con deshacer), rama o exportada
  actividadMs: number   // dónde acaba el último cubo: sin eventos nuevos, la interfaz desplaza la micrográfica sola
  arena?: string   // las tareas que compiten con el mismo encargo comparten este id
  rol?: string     // el oficio del motor en esa arena (constructor, revisor, probador…)
  origen?: string  // de dónde salió el encargo: vacío (el creador), 'fuera' (la puerta de la mente)
  acceso?: Acceso   // cuánto puede hacer sin preguntarte (taller/acceso.ts); las antiguas, sin campo, preguntan todo
  relevoDe?: string   // el relevo automático: la tarea que esta continúa porque su motor se quedó sin cuota o sin cuenta
  relevoA?: string    // y la que continuó a esta
  objetivo?: string   // el objetivo del rumbo al que sirve esta tarea (id del objetivo en la mente)
  credenciales?: { vistas: string[]; ocultas: string[] }   // la jaula: qué credenciales ve el agente y cuáles no
  consejo?: ConsejoTarea   // el consejo antes de aplicar: varios motores revisaron el diff; un bloqueo detiene aplicar()
  etiquetas?: string[]     // las etiquetas propias (etiquetas.ts): sin el campo, una tarea de antes; las secciones del oficio filtran por ellas
  esquema?: number   // la versión del esquema con que se guardó (esquema-tareas.ts): sin el campo, una tarea de antes del 8-nov-2026
  respuesta?: string   // lo que el motor dijo al acabar su último turno (600 como mucho): Hoy enseña su principio
  comprobacion?: Comprobacion   // lo que la consola lleva demostrado: la última comprobación que corrió y si se tocó algo después
  recibo?: Recibo   // el recibo de su último turno (recibo.ts): verificado, falla o sin pruebas, por lo que se vio y no por lo que dijo
  trabajoMs?: number   // lo que lleva trabajando de verdad: la suma de sus turnos (el libro de resultados, resultados.ts)
  subidas?: number     // los peldaños que subió la escalera porque la comprobación falló
  plan?: PlanVuelo     // el plan de vuelo con que empezó (plan-vuelo.ts): quién, cuánto tarda, cuánto cuesta, cómo se comprueba
  esfuerzo?: NivelEsfuerzo   // el nivel de esfuerzo con que empezó (esfuerzo/niveles.ts): con él, Auto aprende qué nivel basta
  contraste?: Contraste   // ese plan frente a lo que pasó, al acabar su primer encargo
  apartada?: true   // uno de varios futuros que Esme paró porque otro ya pasó la comprobación (futuros.ts)
  cortada?: Cortada   // estaba en marcha cuando Esme se cerró o se cayó: se puede retomar (retomar()); se borra al acabar un turno
  genoma?: string   // la huella de la variante del genoma con que empezó (genoma/activo.ts); sin el campo, con la base
  decisiones?: DecisionTuya[]   // lo que hiciste con sus resultados (resultados.ts → Decision): de aquí aprende tu juez (tu-juez.ts)
  donde?: DondeTarea   // dónde corrieron sus órdenes si no fue en tu ordenador (donde/): el recibo lo dice
}
/** Lo que la organización mira antes de crear una tarea (empresa/gancho.ts): lanza su veto si no se deja. */
export type AntesDeCrear = (p: { motor: MotorElegido; carpeta: string | null; config?: Record<string, string>; plan?: PlanVuelo; origen?: string; relevoDe?: string }) => void
export type MotorElegido = { id: string; nombre: string; comando: string; args: string[]; env?: Record<string, string>; entrarCon?: string }
export type SesionMotor = { preguntar(texto: string): Promise<string>; cancelar(): Promise<void>; cerrar(): void; configurar(id: string, valor: string): Promise<void> }
export type AbrirSesion = (o: { comando: string; args: string[]; cwd: string; env?: Record<string, string>; permitidas?: string[]; mcp?: Mcp; masMcp?: McpServer[]; config?: Record<string, string>
  /** Las herramientas de trabajo del genoma activo, solo si no son las de la base (las lee Claude Code: motores/claude-cli.ts). */
  herramientas?: readonly string[]
  /** Cómo trabaja el motor propio en el genoma activo, solo si no es lo de la base (lo lee motor-propio/sesion.ts). */
  propio?: Genoma['propio']
  alEvento(e: EventoMotor): void; alPedirPermiso(p: Permiso): Promise<string | 'cancelar'> }) => Promise<SesionMotor>
export type OperacionesCopia = { crear: typeof crearCopia; cambios: typeof cambiosCopia; diff: typeof diffCopia; quitar: typeof quitarCopia
  parche: typeof parcheCopia; aplicar: typeof aplicarParche; commit: typeof commitCopia; exportar: typeof exportarCopia
  puntos: typeof puntosCopia; volver: typeof volverAlPunto }
export type Aplicada = { cuando: number; modo: 'carpeta' | 'rama' | 'exportada'; ficheros: number; destino?: string; commit?: string }
/** Lo que el creador decidió de una tarea: aplicar o exportar es un sí, descartar un no y deshacer lo retira
 *  (`retirado`). Lleva lo justo de la tarea para contarla aunque luego se borre: el motor, el modelo y la arena
 *  (`null` = fue sola; sin la clave, es un veredicto de antes y no se sabe). */
export type Veredicto = { ts: number; motor: string; modelo: string | null; exito: boolean; tarea?: string; arena?: string | null; retirado?: true }
// El delta de uso real de un turno, para el Uso de la app: cada tarea levanta su historia.
export type Anoto = { motorId: string; motorNombre: string; modelo: string | null; origen: 'taller' | 'arena'; tareaId: string; titulo: string
  delta: { entrada: number; salida: number; pensamiento: number; cacheLectura?: number; cacheEscritura?: number; llamadas?: number; base?: number }; coste?: { cantidad: number; moneda: string } }
type Fallo = { ok: false; error: string; ficheros?: string[] }
/** La mente como servidor MCP. `cabeceras`: las que lleva cada llamada del motor (la tarea y la IA, ver `mcpDe`). */
export type Mcp = { nombre: string; url: string; token: string; cabeceras?: Record<string, string> }

const CUBOS = 40
const MS_CUBO = 1500
// Los trozos de texto y de pensamiento llegan a decenas de miles por sesión: llevan hora con un latido, no uno a uno.
const LATIDO_MS = 1000
const MAX_EVENTOS = 4000
// Relevos automáticos seguidos como mucho: si tres motores más tampoco pueden, la tarea se queda en error con su motivo.
const MAX_RELEVOS_AUTO = 3
// Lo que se guarda de la respuesta: basta para su principio en Hoy y no engorda tareas.json.
const MAX_RESPUESTA = 600
const MS_CAMBIO = 250
const MS_GUARDADO = 500
const ACTIVAS: EstadoTarea[] = ['preparando', 'trabajando', 'esperando']
/** Lo que la tarea cuenta al retomarse sola tras un corte (fondo/retomar.ts). */
export function fraseRetomada(por: PorCorte): string {
  const que = por === 'apagado' ? 'El ordenador se apagó' : por === 'cierre' ? 'Esme se cerró' : 'Esme se cerró de golpe'
  return `${que} con esta tarea a medias: sigue donde iba.`
}
// La valla de la nota de la copia: las credenciales se piden, nunca se buscan fuera. Va detrás de la parte que varía el
// genoma y nunca es gen (genoma/genoma.ts): una variante más corta sin ella saldría más barata y el banco no vería el daño.
const SIN_BUSCAR_CREDENCIALES = 'Si te falta una credencial, pídesela; no la busques fuera de la copia.'
/** Lo que el motor tiene que saber de su copia cuando viene de una carpeta de la persona (B-04 de la revisión). */
export const notaCopia = (g: Genoma = GENOMA_BASE): string => `${g.instrucciones.notaCopia} ${SIN_BUSCAR_CREDENCIALES}\n\n`
export const NOTA_COPIA = notaCopia()

/** «Elección de modelo» de una tarea: la que eligió la persona o, si no eligió, fija cuando escogió un modelo (también en
 *  las tareas de antes de la escalera) y automática si trabaja el modelo de su plan. */
const escaleraDe = (config: Record<string, string>): 'auto' | 'fija' =>
  (config.escalera === 'auto' || config.escalera === 'fija' ? config.escalera : config.model && config.model !== 'default' ? 'fija' : 'auto')
// Quién manda el mensaje del turno: tú (el encargo o seguir), tú en caliente (una corrección) o la escalera (una subida).
type ModoTurno = 'persona' | 'correccion' | 'subida' | 'retomar'
// Estado interno de una tarea; solo `tarea` sale hacia fuera.
type Registro = {
  tarea: Tarea; motor?: MotorElegido; config: Record<string, string>; sesion?: SesionMotor; resolverPermiso?: (r: string | 'cancelar') => void
  total?: number   // eventos ya guardados en el historial; se cuenta del disco la primera vez tras recargar
  eventos: EventoMotor[]; parcial: boolean   // parcial: la memoria no tiene todos los eventos, hay que leer el disco
  ids: Set<string>; cubo: number; inicioTurno: number; cancelado: boolean; descartada: boolean
  ultimoEmitido: number; temporizador?: NodeJS.Timeout
  usoEscrito?: { entrada: number; salida: number; pensamiento: number; contexto: number; coste?: number; cacheLectura?: number; cacheEscritura?: number; llamadas?: number; base?: number }   // lo que ya llegó al Uso: los turnos anotan su delta
  usoMotor?: Estado   // lo último que reportó el motor y en qué idioma habla: el delta sale de ahí
  textoUltimo?: string   // el último mensaje del motor del turno (los trozos del ACP se juntan): aquí mira la negativa
  denegados?: string[]   // los permisos a los que dijiste que no en este turno: si los hay, el turno no terminó
  conContexto?: boolean   // el mensaje de este turno ya lleva el encargo (primer turno o reanudación): al reabrir no hace falta
  parcheInicial?: string   // el trabajo heredado (el testigo del parlamento): se aplica en la copia ANTES de encender al motor
  correccion?: string   // steering en caliente: lo que el creador corrigió mientras el motor trabajaba (varias se suman)
  enTurno?: boolean   // el motor ya tiene el mensaje (preguntar en vuelo): una corrección corta su turno; si no, viaja en él
  ultimaHora?: number   // la hora del último evento que la llevó: un trozo de texto solo la lleva si ya pasó un latido
  permisoDesde?: number   // cuándo se te pidió el permiso que espera: lo que te esperó queda en la traza
  instintoId?: string    // la pregunta que el instinto se hizo en sombra con ese permiso (instinto/permisos.ts): tu respuesta es su verdad
  relevando?: boolean   // pasando el testigo (el relevo automático o el tuyo): mientras tanto no se crea otro
  // Para el relevo por contexto (relevo-contexto.ts), y solo mientras vive la sesión: lo que pesa ahora la conversación, cuánto
  // vive la caché donde el motor la escribe y cuándo dio su último informe.
  contexto?: number; cacheMin?: number; usoEn?: number
  // Para el relevo antes del corte (relevo-ventana.ts): lo que llevaba el plan del proveedor al empezar el turno, lo que
  // gastaron de él los últimos turnos de esta tarea y si el plan de su proveedor se deja leer (entonces se ofrece la opción).
  planAntes?: Lectura; gastos?: Gasto[]; conPlan?: boolean
  // La escalera de modelos (escalera.ts): si la carpeta trae con qué comprobar (se mira una vez), y la subida que espera su
  // turno cuando la comprobación falló con el peldaño de abajo. `subidaEnFrio`: esa subida sigue en una conversación nueva,
  // porque la caché es de cada modelo y reescribir la de abajo entera costaba más que una nota (relevo-contexto.ts).
  comprobable?: boolean; subida?: Extract<Subida, { accion: 'subir' }>; subidaEnFrio?: { de: string; contexto: number }
  // La comprobación que Esme corre ella misma al acabar el turno (recomprobar.ts), para pararla si paras la tarea.
  comprobando?: AbortController
}

/** Las opciones que son del Taller: «Relevo» (la conversación), «Proveedor» (quién trabaja) y «Elección de modelo» (la
 *  escalera). El motor no las conoce. */
// `memoria` (esfuerzo/niveles.ts) la usa el Taller al heredar; `esfuerzo` y `razonamiento` sí viajan: el motor los traduce.
const DEL_TALLER: ReadonlySet<string> = new Set([OPCION_RELEVO.id, OPCION_PROVEEDOR.id, OPCION_ESCALERA.id, 'memoria'])
/** La configuración que viaja al motor: sin las opciones del Taller. */
const sinRelevo = (config: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(config).filter(([k]) => !DEL_TALLER.has(k)))
/** Los proveedores que se miran como mucho al buscar quién haga el turno. */
const MAX_CANDIDATOS = 8

const finCubo = (ms: number) => (Math.floor(ms / MS_CUBO) + 1) * MS_CUBO
const mensajeDe = (e: unknown) => (e instanceof Error ? e.message : String(e))
/** La promesa, o 'plazo' si no llega a tiempo (el temporizador se limpia: no deja el proceso vivo). */
const conPlazo = <T,>(p: Promise<T>, ms: number): Promise<T | 'plazo'> => new Promise((ok) => {
  const tm = setTimeout(() => ok('plazo'), ms)
  void p.then((v) => { clearTimeout(tm); ok(v) }, () => { clearTimeout(tm); ok('plazo') })
})
const nuevoId = () => Array.from(randomBytes(8), (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('')

/** Lo que el motor lee cuando le corriges: si cortó su turno, que siga desde donde iba (sus cambios siguen en la copia);
 *  si aún no había empezado, va sumado al encargo. */
export function textoCorreccion(c: string, enCaliente: boolean): string {
  return enCaliente
    ? `Corrección del creador mientras trabajabas: «${c}». Sigue desde donde lo dejaste aplicando esta corrección; tus cambios siguen en la copia, no empieces de cero.`
    : `Antes de que empezaras, el creador añadió: «${c}».`
}

// La referencia de lo ya anotado en el Uso: el acumulado de la tarea en ese momento.
const escritoDe = (u: UsoTarea): NonNullable<Registro['usoEscrito']> => ({ entrada: u.entrada, salida: u.salida, pensamiento: u.pensamiento ?? 0, contexto: u.contextoUsado ?? 0,
  coste: u.coste?.cantidad, cacheLectura: u.cacheLectura, cacheEscritura: u.cacheEscritura, llamadas: u.llamadas, base: u.base })
const instantanea = (t: Tarea): Tarea => ({ ...t, uso: { ...t.uso }, actividad: [...t.actividad] })

// El vigilante: cada cuánto se mira si algún motor se ha muerto en silencio, y cuánto se le
// concede antes de darlo por muerto. Medido en las tareas reales (20-oct): una tarea se quedó
// «trabajando» tres días con el motor muerto, sin un solo error; su trabajo, al menos, quedó a
// salvo en la copia. Treinta minutos sin una señal es un motor muerto, no uno que piensa.
const MS_VIGILIA = 30_000
const MS_SILENCIO = 30 * 60_000

/** Su IA ya no está (se desinstaló o desapareció): se dice por su proveedor, como en el resto de Esme, y qué hacer. */
const yaNoEsta = (t: Pick<Tarea, 'motor' | 'motorNombre'>): string => `La IA «${proveedorDe(t.motor, null, t.motorNombre).nombre}» ya no está en este ordenador: sigue con otra.`

export class Taller {
  private readonly registros = new Map<string, Registro>()
  /** Las arenas de futuros que paran a las demás en cuanto una pasa la comprobación. */
  private readonly pararAlComprobar = new Set<string>()
  private readonly dir: string
  private readonly dirCopias: string
  private readonly emitir: (canal: 'cambio' | 'evento' | 'quitada', dato: unknown) => void
  private readonly abrirSesion: AbrirSesion
  private readonly copias: OperacionesCopia
  private readonly mcp: () => Mcp | null
  private readonly masMcp: () => McpServer[]
  private readonly mente: () => Mente | null
  private readonly resolverMotor?: (id: string) => Promise<MotorElegido | null>
  private readonly siguienteMotor?: (excluir: string[]) => Promise<MotorElegido | null>
  private readonly plan?: (proveedor: string) => Promise<Lectura | undefined> | Lectura | undefined
  private readonly alAnotar?: (a: Anoto) => void
  private readonly alHecho?: (h: HechoTaller) => void
  private readonly empresa: { antesDeCrear?: AntesDeCrear; permiso?: (clase: string | undefined, tarea: string) => 'negar' | 'preguntar' | null }
  private readonly instinto?: SombraDePermisos
  private readonly ahora: () => number
  private readonly esperas: number[]
  private readonly intervaloVigila: number
  private readonly silencioMaximo: number
  private readonly plazoConsejo: number
  private guardado?: NodeJS.Timeout
  private vigilante?: NodeJS.Timeout
  private cerrado = false
  // cuándo despertó el equipo por última vez: el silencio de una tarea se cuenta desde aquí, no desde antes de dormirse
  private despiertoDesde = 0
  private readonly entorno: () => Record<string, string | undefined>
  private readonly comprobable: (dir: string) => Promise<boolean>
  private readonly correrComprobacion: typeof correrComprobacion
  private readonly donde?: (dir: string) => DondeTarea | null
  private historial?: Historial   // lo que cada peldaño lleva demostrado (escalera.json): se lee la primera vez que hace falta
  private vivo?: GenomaVivo   // la variante del genoma que manda (genoma.json): se lee al cargar, o la primera vez que hace falta

  constructor(o: { dir: string; emitir(canal: 'cambio' | 'evento' | 'quitada', dato: unknown): void
    abrirSesion?: AbrirSesion; copias?: OperacionesCopia; mcp?: () => Mcp | null; masMcp?: () => McpServer[]
    mente?: () => Mente | null
    resolverMotor?: (id: string) => Promise<MotorElegido | null>; siguienteMotor?: (excluir: string[]) => Promise<MotorElegido | null>; alAnotar?: (a: Anoto) => void; ahora?: () => number; esperasReintento?: number[]
    vigilarMs?: number; silencioMs?: number; plazoConsejoMs?: number
    /** Lo que le importa a la prueba de la v1 (registro-prueba.ts): lanzar, aplicar, deshacer, relevo y fallos, sin texto. */
    alHecho?: (h: HechoTaller) => void
    /** Las reglas de la organización (empresa/gancho.ts): antes de crear una tarea (lanza el veto si no se deja; vale para
     *  todo lo que crea, también el paso a otra IA) y antes de un permiso ('negar' o 'preguntar' aunque el acceso lo diera). */
    empresa?: { antesDeCrear?: AntesDeCrear; permiso?: (clase: string | undefined, tarea: string) => 'negar' | 'preguntar' | null }
    /** El instinto, en sombra (instinto/permisos.ts): se hace la misma pregunta que se te hace a ti y tu respuesta lo
     *  examina. No decide nada ni cambia lo que pasa. */
    instinto?: SombraDePermisos
    /** Lo último que el programa oficial de un proveedor dijo de tu plan (conexiones/registro.ts), por su id («claude»,
     *  «chatgpt»). Con esto el Taller releva antes del corte (relevo-ventana.ts); sin esto, solo después. */
    plan?: (proveedor: string) => Promise<Lectura | undefined> | Lectura | undefined
    /** El entorno del que la jaula parte (por defecto, el del proceso). Las pruebas lo fijan para no depender de la máquina. */
    entorno?: () => Record<string, string | undefined>
    /** ¿La carpeta trae con qué comprobar un cambio? (comprobable.ts). Las pruebas lo fijan. */
    comprobable?: (dir: string) => Promise<boolean>
    /** Corre la comprobación que Esme repite al acabar un turno (recomprobar.ts). Las pruebas lo fijan. */
    correrComprobacion?: typeof correrComprobacion
    /** Dónde trabajó la tarea de esta carpeta (donde/servicio.ts → dondeDe): sin esto, o null, en tu ordenador. */
    donde?: (dir: string) => DondeTarea | null }) {
    this.dir = o.dir
    this.dirCopias = join(o.dir, 'copias')
    this.emitir = o.emitir
    this.abrirSesion = o.abrirSesion ?? ((x) => abrirSesionACP(x))
    this.copias = o.copias ?? { crear: crearCopia, cambios: cambiosCopia, diff: diffCopia, quitar: quitarCopia, parche: parcheCopia, aplicar: aplicarParche, commit: commitCopia, exportar: exportarCopia, puntos: puntosCopia, volver: volverAlPunto }
    this.mcp = o.mcp ?? (() => null)
    this.masMcp = o.masMcp ?? (() => [])
    this.mente = o.mente ?? (() => null)
    this.resolverMotor = o.resolverMotor
    this.siguienteMotor = o.siguienteMotor
    this.plan = o.plan
    this.alAnotar = o.alAnotar
    this.alHecho = o.alHecho
    this.empresa = o.empresa ?? {}
    this.instinto = o.instinto
    this.ahora = o.ahora ?? Date.now
    this.esperas = o.esperasReintento ?? [8000, 20_000, 45_000]
    this.intervaloVigila = o.vigilarMs ?? MS_VIGILIA
    this.silencioMaximo = o.silencioMs ?? MS_SILENCIO
    this.plazoConsejo = o.plazoConsejoMs ?? 6 * 60_000   // cuánto espera el consejo a cada revisor
    this.entorno = o.entorno ?? (() => process.env)
    this.comprobable = o.comprobable ?? hayComprobacion
    this.correrComprobacion = o.correrComprobacion ?? correrComprobacion
    this.donde = o.donde
  }

  /** El vigilante: una tarea cuyo motor no da señales desde hace media hora tiene el motor muerto.
   *
   * No se mata a la ligera: se marca como error con un mensaje claro (para que la reencarnación
   * sea una mano) y su trabajo sigue a salvo en la copia. Sólo se mira mientras hay tareas en
   * marcha: en reposo no se hace nada.
   */
  private mirarSilencios(): void {
    const ahora = this.ahora()
    for (const r of this.registros.values()) {
      const t = r.tarea
      if (t.estado !== 'trabajando' || !t.actividadMs) continue
      const silencio = ahora - Math.max(t.actividadMs, this.despiertoDesde)
      if (silencio < this.silencioMaximo) continue
      const minutos = Math.round(silencio / 60000)
      t.estado = 'error'
      t.error = `La IA dejó de responder (${minutos} min sin señales).`
      t.fin = ahora
      this.registrar(r, { tipo: 'fallo', mensaje: t.error })
      r.sesion?.cerrar(); r.sesion = undefined
      this.cambio(r, true)
    }
  }

  private arrancarVigilante(): void {
    if (this.vigilante || this.cerrado) return
    this.vigilante = setInterval(() => {
      if (![...this.registros.values()].some((r) => ACTIVAS.includes(r.tarea.estado))) { this.pararVigilante(); return }
      this.mirarSilencios()
    }, this.intervaloVigila)
    this.vigilante.unref?.()
  }

  private pararVigilante(): void {
    if (this.vigilante) { clearInterval(this.vigilante); this.vigilante = undefined }
  }

  /** El equipo vuelve de dormir (powerMonitor 'resume'). Mientras dormía, ningún motor pudo dar señales: sin esto, al
   *  despertar tras una noche con la tapa cerrada el vigilante daba por muertas las tareas que solo estaban en pausa. */
  despertar(): void { this.despiertoDesde = this.ahora() }

  private archivoCierre(): string { return join(this.dir, 'cierre.json') }

  /** La variante del genoma de este Taller (genoma/activo.ts), en `<dir>/genoma.json`: la de la persona en su carpeta de
   *  datos, y la de un banco en la suya, sin pisarse. Para activarla, deshacerla o leer su estado. */
  get genoma(): GenomaVivo {
    this.vivo ??= abrirGenoma({ ruta: join(this.dir, 'genoma.json'), ahora: this.ahora })
    return this.vivo
  }
  /** El genoma con que se decide ahora: la variante activa o, sin ella (o si ya no vale), la base. */
  genomaActivo(): Genoma { return this.genoma.genomaActivo() }

  async cargar(): Promise<void> {
    // el genoma primero: si su fichero está roto o la variante ya no vale, se trabaja con la base y queda dicho
    const { aviso } = this.genoma.cargar()
    if (aviso) console.error(`[taller] genoma: ${aviso}`)
    // La marca que deja cerrarTodo: sin ella, lo que estaba en marcha no se cerró, se cayó. Se lee una vez y se borra.
    let cierre: { cuando: number; por: PorCorte } | null = null
    try {
      const c = JSON.parse(await readFile(this.archivoCierre(), 'utf8')) as { cuando?: unknown; por?: unknown }
      if (typeof c.cuando === 'number' && (c.por === 'cierre' || c.por === 'apagado')) cierre = { cuando: c.cuando, por: c.por }
    } catch { /* sin marca: la vez anterior Esme no se cerró bien, o es la primera */ }
    let cortadas = 0
    for (const t of (await this.tareasGuardadas()) as Tarea[]) {
      if (!t || typeof t.id !== 'string') continue
      // de un esquema anterior: lo que le falte se rellena abajo (los ??=) y queda en el de hoy. Uno más nuevo (de otra
      // versión de la app) se deja como está: no se sabe qué cambió.
      if (esquemaDe(t) < ESQUEMA_TAREAS) t.esquema = ESQUEMA_TAREAS
      if (ACTIVAS.includes(t.estado)) {
        // cortada: se puede retomar donde iba. Una caída suma a las anteriores; un cierre limpio no (no es culpa de la tarea).
        const por: PorCorte = cierre?.por ?? 'caida'
        const cuando = cierre?.cuando ?? Math.min(this.ahora(), t.actividadMs || this.ahora())
        t.cortada = { cuando, por, caidas: (t.cortada?.caidas ?? 0) + (por === 'caida' ? 1 : 0) }
        t.estado = 'parada'; t.fin = t.fin ?? cuando
        cortadas++
      }
      if (t.consejo?.estado === 'revisando') t.consejo = undefined   // el consejo se cortó al cerrar
      t.permiso = null; t.opciones ??= []; t.modelo ??= null
      t.actividadMs ??= finCubo(t.fin ?? t.inicio)
      if (t.etiquetas !== undefined) t.etiquetas = normalizarEtiquetas(t.etiquetas)   // a mano o de otra versión: se cargan limpias
      if (t.decisiones !== undefined) { const ds = decisionesValidas(t.decisiones); if (ds.length) t.decisiones = ds; else delete t.decisiones }
      const r = this.registroNuevo(t, true)
      // Lo que la tarea trae del disco ya se anotó al cerrar cada turno. Sin esta referencia, el primer turno tras
      // reiniciar la app volvía a anotar la tarea entera (tokens y coste dos veces). Si la app se cerró a mitad de un
      // turno, lo de ese turno cortado no se anota: mejor de menos que el doble.
      r.usoEscrito = escritoDe(t.uso)
      // tras reiniciar, la sesión que se reabra debe pedir el modelo, el modo y la mochila que la tarea usaba, no los de la config del motor
      r.config = Object.fromEntries((t.opciones ?? []).filter((o) => o.id === 'model' || o.id === 'mode' || o.id === 'credenciales' || o.id === 'mochila' || DEL_TALLER.has(o.id)).map((o) => [o.id, o.actual]))
      if (t.esfuerzo) r.config.esfuerzo = t.esfuerzo   // el nivel con que se pidió sigue mandando el razonamiento
      // el testigo de un relevo que no llegó a aplicarse antes de cerrar la app: sigue esperando en disco (B-14)
      try { r.parcheInicial = readFileSync(this.archivoTestigo(t.id), 'utf8') } catch { /* no heredó trabajo, o ya lo aplicó */ }
      this.registros.set(t.id, r)
    }
    // Lo cortado se guarda antes de borrar la marca: si esta Esme se cayera en seguida, la siguiente leería lo mismo
    // (cortada por lo que fue) en vez de tomar por caída un cierre limpio.
    if (cortadas) this.escribirTareas()
    await rm(this.archivoCierre(), { force: true })
  }

  /** Lo que hay en tareas.json. Si no se puede leer (roto, o con una forma que no es la nuestra) no se pisa: se aparta con
   *  su fecha y se sigue con la copia del guardado anterior (B-60). Sin tareas.json, la primera vez: ninguna. */
  private async tareasGuardadas(): Promise<unknown[]> {
    const destino = join(this.dir, 'tareas.json')
    let texto: string
    try { texto = await readFile(destino, 'utf8') } catch { return [] }
    const leidas = leerTareas(texto)
    if (leidas) return leidas
    const roto = join(this.dir, `tareas.roto-${this.ahora()}.json`)
    try { renameSync(destino, roto) } catch { /* si no se puede apartar, al menos no se lee */ }
    let previas: unknown[] | null = null
    try { previas = leerTareas(await readFile(join(this.dir, 'tareas.anterior.json'), 'utf8')) } catch { /* no hay copia */ }
    console.error(`[taller] tareas.json no se pudo leer: se apartó como ${roto}${previas ? ' y se recuperaron las tareas del guardado anterior' : ''}.`)
    return previas ?? []
  }

  crear(p: { motor: MotorElegido; carpeta: string | null; texto: string; config?: Record<string, string>; arena?: string; acceso?: Acceso; rol?: Rol; objetivo?: string; parche?: string; origen?: string; titulo?: string; relevoDe?: string; etiquetas?: string[]; plan?: PlanVuelo }): Tarea {
    this.empresa.antesDeCrear?.(p)   // si la organización no lo deja, no se crea nada (ni copia ni sesión)
    let id = nuevoId()
    while (this.registros.has(id)) id = nuevoId()
    const titulo = tituloDe(p.titulo ?? p.texto.split('\n').find((l) => l.trim()) ?? '')
    // El oficio va delante del encargo: el motor sabe de entrada para qué está trabajando.
    const encargo = textoConRol(p.texto, p.rol)
    const tarea: Tarea = { id, titulo, texto: encargo, motor: p.motor.id, motorNombre: p.motor.nombre, carpeta: p.carpeta, ...(p.arena ? { arena: p.arena } : {}),
      ...(p.rol ? { rol: p.rol.nombre } : {}),
      estado: 'preparando', copia: null, inicio: this.ahora(), turnos: 0, herramientas: 0, cambios: null,
      uso: { entrada: 0, salida: 0, pensamiento: 0 }, permiso: null, actividad: new Array(CUBOS).fill(0), actividadMs: 0, opciones: [], modelo: null,
      acceso: p.acceso ?? 'ediciones', ...(p.objetivo ? { objetivo: p.objetivo } : {}), ...(p.origen ? { origen: p.origen } : {}), ...(p.relevoDe ? { relevoDe: p.relevoDe } : {}),
      ...(p.plan ? { plan: p.plan } : {}), ...(nivelValido(p.config?.esfuerzo) ? { esfuerzo: p.config.esfuerzo } : {}),
      esquema: ESQUEMA_TAREAS }
    // con una variante activa, la tarea lleva su huella: así el libro de resultados sabe con qué trabajó cada una
    const { activa } = this.genoma.estado()
    if (activa) tarea.genoma = activa.huella
    const etiquetas = normalizarEtiquetas(p.etiquetas)
    if (etiquetas.length) tarea.etiquetas = etiquetas
    tarea.actividadMs = finCubo(tarea.inicio)
    const r = this.registroNuevo(tarea, false)
    // lo que la variante cambia del nivel de esfuerzo va escrito en la configuración: cada IA lo lee de ahí (niveles.ts)
    r.motor = p.motor; r.config = configConGenoma({ ...p.config }, this.genomaActivo())
    if (p.parche?.trim()) {
      r.parcheInicial = p.parche
      // el testigo vive en disco hasta que se aplica: si la app se cierra antes, no se pierde (B-14)
      try { mkdirSync(this.dir, { recursive: true }); writeFileSync(this.archivoTestigo(id), p.parche) } catch { /* queda en memoria */ }
    }
    this.registros.set(id, r)
    if (!p.relevoDe) this.hecho({ tipo: 'lanzar', tarea: id, motor: p.motor.id })
    this.cambio(r, true)
    void this.ejecutar(r, encargo)
    return instantanea(tarea)
  }

  /** Cambia las etiquetas de una tarea (las pone o las quita todas). Se guardan limpias y la vista se entera. */
  etiquetar(id: string, etiquetas: string[]): Tarea {
    const r = this.registro(id)
    r.tarea.etiquetas = normalizarEtiquetas(etiquetas)
    this.cambio(r, true)
    return instantanea(r.tarea)
  }

  /** El Deshacer de «Aprendí: …»: olvida lo que aprendió ESTA tarea (nunca otro recuerdo tuyo) y la tarea lo cuenta. */
  async olvidarAprendido(id: string, memoria: string): Promise<void> {
    const r = this.registro(id)
    const eventos = await this.eventos(id)
    const aprendido = eventos.findLast((e) => e.tipo === 'aprendido' && e.id === memoria) as Extract<EventoMotor, { tipo: 'aprendido' }> | undefined
    if (!aprendido) throw new Error('Esa tarea no lo aprendió: no se olvida nada.')
    if (!aprendido.nuevo) throw new Error('Tu memoria ya lo sabía de antes de esta tarea: si quieres olvidarlo, hazlo desde Memoria.')
    if (eventos.some((e) => e.tipo === 'olvidado' && e.id === memoria)) return
    const mente = this.mente()
    if (!mente) throw new Error('Tu memoria no está encendida: ahora no se puede olvidar.')
    await new ClienteCerebro(mente).olvidar(memoria)
    this.registrar(r, { tipo: 'olvidado', id: memoria })
  }

  // «Aprendí: …» (V1.md, paso 5): lo que el motor dice que aprendió entra en tu mente con su procedencia (esta tarea y su
  // motor), y la tarea lo cuenta. Va aparte del turno: la tarea ya está lista y una mente lenta no la retrasa. Si la mente
  // no está o lo rechaza (su sistema inmune excluye lo privado), no se aprende nada y la tarea no lo nota.
  private async aprender(r: Registro, texto: string): Promise<void> {
    const leido = leccionDe(texto)
    const mente = this.mente()
    if (!leido || !mente) return
    try {
      // Con su tema y su carpeta, lo aprendido es un hecho de ese proyecto (daimon/hechos.py): si cambia algo que ya valía,
      // lo de antes queda en la historia y la tarea lo cuenta (`antes`); si choca con algo que dijiste tú, queda por aclarar.
      const { id, nuevo, hecho } = await new ClienteCerebro(mente).escribir(leido.leccion, 'aprendido', fuenteDeTarea(r.tarea.id, r.tarea.motor),
        { ...(leido.tema ? { tema: leido.tema } : {}), carpeta: r.tarea.carpeta })
      if (typeof id !== 'string' || !id) return
      const antes = hecho?.estado === 'sustituye' ? (Array.isArray(hecho.antes) ? hecho.antes[0] : hecho.antes) : undefined
      this.registrar(r, { tipo: 'aprendido', id, texto: leido.leccion, nuevo: nuevo === true, ...(leido.tema ? { tema: leido.tema } : {}),
        ...(antes ? { antes: antes.slice(0, 300) } : {}), ...(typeof hecho?.hecho === 'number' ? { hecho: hecho.hecho } : {}),
        // por aclarar: con qué choca, para que la hoja deje elegir (window.daimon.mente.hechoMover: «elegir» o «ambos»)
        ...(hecho?.estado === 'por-aclarar' ? { aclarar: true as const, ...(typeof hecho.choca_con === 'number'
          ? { choca: { hecho: hecho.choca_con, ...(hecho.choca_texto ? { texto: hecho.choca_texto.slice(0, 300) } : {}) } } : {}) } : {}) })
    } catch { /* sin mente no se aprende, pero la tarea ya terminó */ }
  }

  async seguir(id: string, texto: string): Promise<void> {
    const r = this.registro(id)
    if (ACTIVAS.includes(r.tarea.estado)) throw new Error('La tarea sigue trabajando.')
    // volver a escribir tras un resultado es corregirlo (corregir() con la tarea quieta también llega aquí)
    this.apuntar(r, this.decision(r, 'corregir', { texto }), true)
    const previo = r.tarea.estado
    r.tarea.estado = 'preparando'; r.cancelado = false   // bloquea una segunda llamada mientras se resuelve el motor
    if (!r.sesion) {
      const motor = r.motor ?? await this.resolverMotor?.(r.tarea.motor).catch(() => null)
      if (!motor) { r.tarea.estado = previo; throw new Error(yaNoEsta(r.tarea)) }
      r.motor = motor
    }
    r.tarea.error = undefined; r.tarea.fin = undefined
    this.cambio(r, true)
    void this.ejecutar(r, texto)
  }

  /** Retoma una tarea que se cortó (Esme se cerró, se cayó o el ordenador se apagó con ella en marcha): repite su último
   *  turno en una conversación nueva, con lo esencial de lo hablado hasta ese turno y avisando de que en la copia puede haber
   *  trabajo a medias. La lista de las que se retoman solas la decide fondo/retomar.ts; aquí se retoma una. */
  async retomar(id: string): Promise<void> {
    const r = this.registro(id)
    if (ACTIVAS.includes(r.tarea.estado)) return
    if (!r.tarea.cortada) throw new Error('Esa tarea no se cortó: síguela tú.')
    const previo = r.tarea.estado
    r.tarea.estado = 'preparando'; r.cancelado = false
    // lo que se cortó fue la conversación: la que se abra no la tiene, y nada de la vieja debe seguir abierto
    r.sesion?.cerrar(); r.sesion = undefined
    const motor = r.motor ?? await this.resolverMotor?.(r.tarea.motor).catch(() => null)
    if (!motor) { r.tarea.estado = previo; throw new Error(yaNoEsta(r.tarea)) }
    r.motor = motor
    r.tarea.error = undefined; r.tarea.fin = undefined
    this.cambio(r, true)
    void this.ejecutar(r, '', 'retomar')
  }

  /** Lo cortado que decides no retomar: se queda parada sin más y deja de esperarte (en la campana, en Inicio y en su
   *  hoja). Lo que hizo sigue en su copia. Con la tarea otra vez en marcha no toca nada: su marca cuenta la caída si se
   *  vuelve a cortar. */
  dejarCorte(id: string): void {
    const r = this.registro(id)
    if (!r.tarea.cortada || ACTIVAS.includes(r.tarea.estado)) return
    r.tarea.cortada = undefined
    this.cambio(r, true)
  }

  /** Steering en caliente: corrige al motor MIENTRAS trabaja, sin perder lo hecho. Si el motor ya tiene el mensaje, se
   *  corta su turno (la sesión ACP sobrevive al cancel, con todo su contexto) y la corrección sigue en la MISMA sesión;
   *  si aún no lo tiene, viaja sumada al encargo. Con la tarea quieta, es un seguir normal. */
  async corregir(id: string, texto: string): Promise<void> {
    const r = this.registro(id)
    const c = texto.trim()
    if (!c) throw new Error('La corrección está vacía.')
    if (!ACTIVAS.includes(r.tarea.estado)) return this.seguir(id, c)
    r.correccion = r.correccion !== undefined ? `${r.correccion}\n${c}` : c
    if (r.enTurno) await this.cortar(r)
  }

  /** El parlamento: el comité de relevos (docs/superpowers/specs/2026-10-21-parlamento-live.md, fase 2).
   *  Cada relevo es una TAREA REAL del Taller con su oficio delante; el siguiente hereda la evidencia
   *  (lo que dijo el anterior, los ficheros que tocó, qué quedó mal). Si un relevo cae o se niega, el
   *  comité no llena el hueco a escondidas: ahí para y entrega lo hecho con la nota del pinchazo. */
  async parlamentar(p: { texto: string; carpeta: string | null; relevos: Relevo[]; acceso?: Acceso }): Promise<FinParlamento> {
    const plan = planParlamento(p.texto, p.relevos, this.roles())
    if (!plan.length) throw new Error('El trabajo por pasos pide dos pasos como mínimo, con papeles conocidos y una tarea con sustancia.')
    const ids: string[] = []
    let evidencia: Evidencia | undefined
    let resumen = ''
    let parche: string | undefined   // el testigo de verdad: el parche real del relevo anterior
    const relevos: ActaRelevo[] = []
    // El acta se dicta en TODA salida, también la temprana: el comité dice hasta dónde llegó.
    // Sin el par o sin disco, el veredicto vive igual (el acta es memoria, no permiso).
    const relevosDe = (paso: Paso, estado: 'lista' | 'error'): ActaRelevo => ({ orden: paso.orden, rol: paso.rol, motor: paso.motor, estado })
    const cierra = (fin: Omit<FinParlamento, 'acta' | 'actaFirmada'>): FinParlamento => {
      try {
        const par = parDeFirma(this.dir)
        const acta = firmaDe({ version: 1, emitido: this.ahora(), encargoSha256: createHash('sha256').update(p.texto).digest('hex'),
          estado: fin.estado, frase: fin.frase, relevos: relevos.map((r) => ({ ...r })) }, par.privada)
        anotaActa(this.dir, acta)
        // la mente aprende del comité entero: los estados finales de los relevos acaban de moverse
        void this.aprenderEquipo()
        // el acta vuelve sellada y validada in situ: la puerta que pidió el comité la lee sin pedir nada más
        return { ...fin, acta: true, actaFirmada: { ...acta, valida: actaValida(acta, par.publica) } }
      } catch { return { ...fin, acta: false } }
    }
    for (const paso of plan) {
      const motor = (await this.resolverMotor?.(paso.motor).catch(() => null)) ?? null
      if (!motor) {
        relevos.push(relevosDe(paso, 'error'))
        return cierra({ ids, estado: 'tumbado', frase: `El trabajo por pasos no llegó: falta la IA del paso ${paso.orden} (${paso.motor}).`, error: `IA «${paso.motor}» no disponible` })
      }
      // El oficio del paso va cosido por encargoRelevo en el texto (NO por el campo rol de crear:
      // lo duplicaría con la evidencia; estos relevos se distinguen por su arena «parlamento»).
      const t = this.crear({ motor, carpeta: p.carpeta, texto: encargoRelevo(paso, evidencia), arena: 'parlamento', acceso: p.acceso ?? 'ediciones',
        ...(paso.config ? { config: paso.config } : {}), ...(parche ? { parche } : {}) })
      ids.push(t.id)
      const seAcabo = await this.esperarFin(t.id)
      if (seAcabo === 'cerrado') {
        relevos.push(relevosDe(paso, 'error'))
        return cierra({ ids, estado: 'tumbado', frase: 'Esme se cerró con el trabajo por pasos a mitad de camino.', error: 'Esme se cerró' })
      }
      const tarea = this.lista().find((x) => x.id === t.id)
      resumen = this.registros.get(t.id)?.textoUltimo ?? resumen
      if (!tarea) {
        relevos.push(relevosDe(paso, 'error'))
        return cierra({ ids, estado: 'tumbado', frase: `El paso ${paso.orden} se descartó a mitad de camino.` })
      }
      relevos.push(relevosDe(paso, tarea.estado === 'error' ? 'error' : 'lista'))
      if (tarea.estado === 'error') {
        return cierra({ ids, estado: 'tumbado', frase: `El trabajo por pasos no llegó en el paso ${paso.orden} de ${plan.length}: ${tarea.error ?? 'algo falló'}`, error: tarea.error })
      }
      if (tarea.estado === 'parada') {
        return cierra({ ids, estado: 'tumbado', frase: `El trabajo por pasos se paró en el paso ${paso.orden} de ${plan.length}, de tu mano.` })
      }
      evidencia = podarEvidencia({
        resumen,
        ficheros: tarea.cambios?.lista?.map((f) => ({ nombre: f.ruta, mas: f.mas, menos: f.menos })),
      })
      // Y además de la evidencia por PALABRAS, el testigo de VERDAD: el parche real de su copia
      // pasa al siguiente relevo, que empieza con esos ficheros donde los dejó el anterior.
      const copia = this.registros.get(t.id)?.tarea.copia
      if (copia) {
        const suyo = await this.copias.parche(copia).catch(() => '')
        if (suyo.trim()) parche = suyo
        else parche = undefined   // no tocó nada: el siguiente parte de la base limpia, sin testigo muerto
      }
    }
    const veredicto = juezDe({ resumen, eventos: await this.eventos(ids[ids.length - 1]) })
    return cierra({ ids, estado: veredicto.estado, frase: veredicto.frase })
  }

  /** El relevo automático (24-oct): si el motor se quedó sin cuota o sin cuenta, la tarea no muere ahí. Sigue otro de
   *  tus motores en una tarea hermana que hereda el trabajo REAL (el parche de esta copia) y la evidencia de lo que se
   *  hizo, como un relevo del parlamento. No se le pasa a un motor que ya se quedó sin salida en esta cadena ni en las
   *  últimas horas, y como mucho van MAX_RELEVOS_AUTO seguidos. Si no queda ninguno, la tarea se queda en error y lo dice. */
  private async relevoAutomatico(r: Registro, motivo: string): Promise<void> {
    // «Solo este proveedor»: la persona pidió que esta tarea no cambie; se queda en error con su motivo y la releva ella si quiere
    if (!this.siguienteMotor || this.cerrado || r.relevando || r.config.proveedor === 'fijo') return
    const cadena = this.cadenaDe(r.tarea)
    if (cadena.length > MAX_RELEVOS_AUTO) return
    r.relevando = true   // antes del primer await: un relevo a mano que llegue mientras tanto no crea otro
    try {
      const excluir = [...new Set([...cadena.map((t) => t.motor), ...await this.sinSalidaRecientes()])]
      const sig = await this.siguienteMotor(excluir).catch(() => null)
      if (this.cerrado || r.descartada) return
      if (!sig) {
        this.registrar(r, { tipo: 'fallo', mensaje: `No queda otra IA que pueda seguir sola: ${SIN_OTRO_MOTOR}.` })
        this.cambio(r, true)
        return
      }
      await this.pasarTestigo(r, motivo, sig, 'automático')
    } finally { r.relevando = false }
  }

  /** El paso entre IAs a mano: eliges tú a quién pasarle el trabajo de una tarea que no está en pleno turno, porque su IA se
   *  quedó sin salida y el automático no pudo seguir, porque falló o simplemente porque quieres que siga otra (13-nov). Es
   *  el mismo relevo —el parche real de la copia y la evidencia, sin empezar de cero—, y una tarea se pasa una sola vez:
   *  si ya siguió en otra, no se duplica el trabajo. */
  async relevarA(id: string, motor: MotorElegido, config?: Record<string, string>): Promise<Tarea> {
    const r = this.registro(id)
    const t = r.tarea
    if (r.relevando) throw new Error('Ya está pasando el trabajo a otra IA: espera un momento.')
    if (t.relevoA) throw new Error('Esta tarea ya siguió en otra: no se duplica el trabajo.')
    if (ACTIVAS.includes(t.estado)) throw new Error('Espera a que termine su turno (o párala) para pasar su trabajo a otra IA.')
    if (motor.id === t.motor) throw new Error(`${motor.nombre} es la misma IA que lleva esta tarea: elige otra.`)
    r.relevando = true
    try {
      // con un fallo, su motivo viaja (y si fue la cuota o la cuenta, se dice); si no, es el paso entre IAs que eliges tú
      // cuando quieres (etapa 4, 13-nov): otra IA sigue con el parche real de esta
      const nueva = await this.pasarTestigo(r, t.estado === 'error' && t.error ? t.error : '', motor, 'a mano', config)
      if (!nueva) throw new Error('La tarea se descartó mientras tanto: no queda trabajo que pasar.')
      return nueva
    } finally { r.relevando = false }
  }

  /** Pasa el testigo de `r` a `sig`: una tarea hermana que hereda el trabajo REAL (el parche de esta copia) y la evidencia
   *  de lo que se hizo, como un relevo del parlamento. null si la tarea se descartó mientras se sacaba el parche. */
  private async pasarTestigo(r: Registro, motivo: string, sig: MotorElegido, como: 'automático' | 'a mano', config?: Record<string, string>): Promise<Tarea | null> {
    const cadena = this.cadenaDe(r.tarea)
    // lo ya aplicado a la carpeta de la persona ya está en la copia nueva (sale de esa carpeta): no se aplica dos veces
    const parche = r.tarea.copia && r.tarea.aplicada?.modo !== 'carpeta' ? await this.copias.parche(r.tarea.copia).catch(() => '') : ''
    if (this.cerrado || r.descartada) return null
    const evidencia = podarEvidencia({ resumen: r.textoUltimo, caido: motivo,
      ficheros: r.tarea.cambios?.lista?.map((f) => ({ nombre: f.ruta, mas: f.mas, menos: f.menos })) })
    const porque = !motivo || !motorSinSalida(motivo) ? null : cuotaAgotada(motivo) ? 'se quedó sin cuota' : 'necesita que entres en su cuenta'
    const cabeza = como === 'automático'
      ? `Sigue otra IA (cambio automático): ${r.tarea.motorNombre} ${porque}. Sigue el trabajo donde lo dejó: no empieces de cero.`
      : porque ? `Sigue otra IA: ${r.tarea.motorNombre} ${porque} y el creador te pasa su trabajo. Sigue el trabajo donde lo dejó: no empieces de cero.`
      : `Sigue otra IA: el creador te pasa el trabajo de ${r.tarea.motorNombre} para que lo sigas tú. Sigue el trabajo donde lo dejó: no empieces de cero.`
    const texto = `${cabeza}\n\n${encargoRelevo({ orden: cadena.length + 1, rol: '', motor: sig.id, encargo: baseDe(r.tarea.texto) }, evidencia)}`
    // sigue siendo el mismo trabajo: con sus etiquetas (las secciones del oficio), su objetivo, su arena y su oficio (B-60)
    const o = r.tarea
    const rol = o.rol ? this.roles().find((x) => x.nombre === o.rol) : undefined
    const nueva = this.crear({ motor: sig, carpeta: o.carpeta, texto, acceso: o.acceso, relevoDe: o.id,
      titulo: `${(cadena[cadena.length - 1] ?? o).titulo} · sigue ${sig.nombre}`, ...(config ? { config } : {}),
      ...(parche.trim() ? { parche } : {}), ...(o.origen ? { origen: o.origen } : {}), ...(o.etiquetas?.length ? { etiquetas: o.etiquetas } : {}),
      ...(o.objetivo ? { objetivo: o.objetivo } : {}), ...(o.arena ? { arena: o.arena } : {}), ...(rol ? { rol } : {}) })
    r.tarea.relevoA = nueva.id
    this.hecho({ tipo: 'relevo', tarea: nueva.id, de: o.id, motor: sig.id, como })
    this.registrar(r, { tipo: 'reintento', ms: 0, motivo: motivo ? `${motivo} · sigue ${sig.nombre} (${como})` : `Le pasaste el trabajo a ${sig.nombre}` })
    this.cambio(r, true)
    return nueva
  }

  /** La cadena de relevos de una tarea, de ella hacia atrás hasta la que empezó. */
  private cadenaDe(t: Tarea): Tarea[] {
    const out = [t]
    for (let x = t; x.relevoDe && out.length <= MAX_RELEVOS_AUTO + 1;) {
      const previa = this.registros.get(x.relevoDe)?.tarea
      if (!previa) break
      out.push(previa); x = previa
    }
    return out
  }

  /** Los motores que siguen fuera por quedarse sin salida (cuota o cuenta): no se les pasa el testigo. Un corte por cuota
   *  dura hasta que vuelve la ventana que lo causó, si su programa lo dijo al cortar; lo demás, SIN_SALIDA_MS (preferido.ts). */
  private async sinSalidaRecientes(): Promise<string[]> {
    const ahora = this.ahora()
    const out = new Set<string>()
    const planes = new Map<string, Promise<Lectura | undefined>>()   // una lectura por proveedor
    for (const { tarea: t } of this.registros.values()) {
      if (out.has(t.motor) || t.estado !== 'error' || !t.error || !motorSinSalida(t.error)) continue
      const de = proveedorDe(t.motor, t.modelo, t.motorNombre).id
      if (cuotaAgotada(t.error) && !planes.has(de)) planes.set(de, this.leerPlan(de))
      if (ahora < fueraHasta(t, cuotaAgotada(t.error) ? await planes.get(de) : undefined)) out.add(t.motor)
    }
    return [...out]
  }

  /** Espera a que un relevo salga de los estados activos; la vigilancia de 30 min ya mata al motor
   *  muerto por detrás, así que no hace falta un segundo reloj aquí. */
  private async esperarFin(id: string): Promise<'fin' | 'cerrado'> {
    while (!this.cerrado) {
      const estado = this.registros.get(id)?.tarea.estado
      if (!estado || !ACTIVAS.includes(estado)) return 'fin'
      await new Promise((s) => setTimeout(s, 100))
    }
    return 'cerrado'
  }

  async configurar(id: string, opcion: string, valor: string): Promise<void> {
    const r = this.registro(id)
    r.config[opcion] = valor
    // el relevo por contexto y el cambio de proveedor los decide el Taller, no el motor: la opción no viaja a la sesión
    if (opcion === OPCION_RELEVO.id) { this.ofrecerRelevo(r); this.cambio(r, true); return }
    if (opcion === OPCION_PROVEEDOR.id) { this.ofrecerProveedor(r); this.cambio(r, true); return }
    if (opcion === OPCION_ESCALERA.id) { this.ofrecerEscalera(r); this.cambio(r, true); return }
    // Lo que eliges tú, manda: un modelo elegido a mano fija la tarea en él, y la escalera ya no lo mueve.
    if (opcion === 'model' && r.tarea.opciones?.some((o) => o.id === OPCION_ESCALERA.id)) { r.config.escalera = 'fija'; r.subida = undefined; this.ofrecerEscalera(r) }
    await r.sesion?.configurar(opcion, valor)
  }

  /** La opción «Elección de modelo», solo donde hay escalera: el motor anuncia modelos que se saben ordenar. Una arena
   *  compara motores con el modelo que se les dio: ahí no se mueve nada. */
  private ofrecerEscalera(r: Registro): void {
    const t = r.tarea
    const otras = (t.opciones ?? []).filter((o) => o.id !== OPCION_ESCALERA.id)
    const hay = !t.arena && peldanosDe(otras.find((o) => o.id === 'model')).length > 0
    t.opciones = hay ? [...otras, { ...OPCION_ESCALERA, actual: escaleraDe(r.config) }] : otras
  }

  private rutaHistorial(): string { return join(this.dir, 'escalera.json') }
  private leerHistorial(): Historial {
    if (!this.historial) {
      try { this.historial = JSON.parse(readFileSync(this.rutaHistorial(), 'utf8')) as Historial } catch { this.historial = {} }
    }
    return this.historial
  }
  private guardarHistorial(h: Historial): void {
    this.historial = h
    try { writeFileSync(this.rutaHistorial(), JSON.stringify(h)) } catch { /* sin disco, la escalera sigue: solo olvida */ }
  }

  /** Por qué peldaño empieza la tarea (escalera.ts). null: trabaja el modelo de tu plan, o el que elegiste. Solo en el
   *  primer turno, en «automático», sin modelo elegido a mano y donde hay con qué comprobar. */
  private async empezarEscalera(r: Registro): Promise<{ inicio: Inicio; texto: string } | null> {
    const t = r.tarea
    if (t.arena || t.rol || escaleraDe(r.config) === 'fija' || (r.config.model && r.config.model !== 'default')) return null
    const peldanos = peldanosDe(t.opciones?.find((o) => o.id === 'model'))
    if (peldanos.length < 2 || !t.copia) return null
    r.comprobable ??= await this.comprobable(dondeTrabaja(t.copia)).catch(() => false)
    const proveedor = proveedorDe(t.motor, t.modelo, t.motorNombre).id
    const historial = this.leerHistorial()
    const genoma = this.genomaActivo()
    const inicio = empezar({ texto: t.texto, comprobable: r.comprobable, peldanos, proveedor, historial, genoma })
    this.guardarHistorial(anotarInicio(historial, proveedor, peldanos, inicio, genoma))
    if (!inicio || !r.sesion) return null
    await r.sesion.configurar('model', inicio.peldano.id)
    r.config.model = inicio.peldano.id; r.config.escalera = 'auto'
    this.ofrecerEscalera(r)
    return { inicio, texto: avisoDeInicio(inicio, historial, proveedor) }
  }

  /** Esme vuelve a correr en la copia la comprobación cuyo final el motor tapó (recomprobar.ts). Si no llega a saber nada
   *  (no acaba a tiempo, la orden no existe aquí o la paras), el recibo se queda como estaba. */
  private async recomprobar(r: Registro): Promise<void> {
    const t = r.tarea
    const orden = t.copia ? ordenParaRecomprobar(t.comprobacion ?? SIN_COMPROBAR) : null
    if (!orden) return
    const parada = new AbortController()
    r.comprobando = parada
    try {
      const res = await this.correrComprobacion(dondeTrabaja(t.copia!), orden, { env: this.entorno(), permitidas: declaradas(r.config?.credenciales), senal: parada.signal })
      t.comprobacion = trasRecomprobar(t.comprobacion ?? SIN_COMPROBAR, orden, res)
    } catch { /* sin comprobar: el recibo dice lo que el motor enseñó */ } finally { r.comprobando = undefined }
  }

  /** El recibo del turno que acaba, y lo que la escalera hace con él: anotar cómo le fue al peldaño y, si la comprobación
   *  falló, dejar preparada la subida al siguiente. */
  private cerrarRecibo(r: Registro, antes: Comprobacion['prueba'], cambios: Cambios | null): void {
    const t = r.tarea
    const { enCurso: _, ...ev } = t.comprobacion ?? SIN_COMPROBAR
    t.comprobacion = ev
    t.recibo = reciboDe(ev, cambios)
    // dónde trabajó, si no fue en tu ordenador; el registro de tu organización lo sabe por su clase y su huella, no su dirección
    const donde = t.copia ? this.donde?.(dondeTrabaja(t.copia)) ?? null : null
    if (donde) {
      if (!t.donde && donde.clase !== 'local') this.hecho({ tipo: 'fuera', tarea: t.id, clase: donde.clase, ...(donde.huella ? { huella: donde.huella } : {}) })
      t.donde = donde
      t.recibo = { ...t.recibo, donde: donde.frase }
    }
    const nuevo = !!ev.prueba && ev.prueba !== antes
    const recibo = t.recibo
    // a la vista solo lo que dice algo: pasó, falló, o cambió código donde había con qué comprobarlo y nadie lo hizo
    if (recibo.estado === 'verificado' || recibo.estado === 'falla' || (recibo.estado === 'sin-pruebas' && r.comprobable))
      this.registrar(r, { tipo: 'recibo', estado: recibo.estado, frase: recibo.frase, ...(recibo.prueba ? { prueba: recibo.prueba } : {}) })
    r.subida = undefined
    if (escaleraDe(r.config) === 'fija') return
    const peldanos = peldanosDe(t.opciones?.find((o) => o.id === 'model'))
    const actual = r.config.model
    if (nuevo && peldanos.some((p) => p.id === actual)) {
      const proveedor = proveedorDe(t.motor, t.modelo, t.motorNombre).id
      this.guardarHistorial(anotarRecibo(this.leerHistorial(), proveedor, actual!, recibo.estado))
    }
    const s = trasElRecibo({ recibo, nuevo, actual, peldanos })
    if (s?.accion === 'tope') this.registrar(r, { tipo: 'escalera', accion: 'tope', modelo: s.de.nombre, texto: avisoDeTope(s, recibo.prueba) })
    else if (s) r.subida = s
  }

  /** El turno de la subida: el mismo encargo, la misma conversación y la misma copia, con el peldaño siguiente. */
  private async tomarSubida(r: Registro): Promise<string | undefined> {
    const s = r.subida
    r.subida = undefined
    if (!s) return undefined
    const t = r.tarea
    if (r.descartada || this.cerrado || t.estado !== 'trabajando') return undefined
    // pararla entre un peldaño y el siguiente es pararla: no sube
    if (r.cancelado) { t.estado = 'parada'; t.fin = this.ahora(); this.cambio(r, true); return undefined }
    // La caché es de cada modelo: seguir en esta conversación con el de arriba es volver a escribirla entera. Si una nueva
    // con una nota sale a cuenta (la misma regla que entre turnos, con la caché fría), el de arriba empieza ahí.
    const cuenta = r.config.relevo === 'nunca' ? null : this.cuentaDelRelevo(r, true)
    const enFrio = cuenta?.relevar ? cuenta.contexto : undefined
    if (enFrio === undefined) {
      try {
        await r.sesion?.configurar('model', s.a.id)
      } catch {
        this.registrar(r, { tipo: 'escalera', accion: 'sin-subir', modelo: s.de.nombre, texto: avisoSinSubir(s.a, s.de) })
        this.terminarSinSubir(r)
        return undefined
      }
    } else r.subidaEnFrio = { de: s.de.nombre, contexto: enFrio }
    r.config.model = s.a.id
    const prueba = t.recibo?.prueba
    this.registrar(r, { tipo: 'escalera', accion: 'subir', modelo: s.a.nombre, texto: avisoDeSubida(s, prueba, enFrio) })
    t.subidas = (t.subidas ?? 0) + 1
    return pedidoDeSubida(prueba, this.genomaActivo())
  }

  /** La subida no pudo ser: la tarea acaba como acabó el turno, con su recibo. */
  private terminarSinSubir(r: Registro): void {
    const t = r.tarea
    if (t.estado !== 'trabajando') return
    t.estado = 'lista'
    t.respuesta = quitarAprendizaje(r.textoUltimo ?? '').trim().slice(0, MAX_RESPUESTA) || undefined
    this.cambio(r, true)
  }

  /** La opción «Relevo» de la tarea, con lo que la persona eligió. Solo se ofrece cuando puede actuar. */
  private ofrecerRelevo(r: Registro): void {
    const t = r.tarea
    t.opciones = [...(t.opciones ?? []).filter((o) => o.id !== OPCION_RELEVO.id), { ...OPCION_RELEVO, actual: r.config.relevo === 'nunca' ? 'nunca' : 'auto' }]
  }

  /** La opción «Proveedor» de la tarea, con lo que la persona eligió. */
  private ofrecerProveedor(r: Registro): void {
    const t = r.tarea
    t.opciones = [...(t.opciones ?? []).filter((o) => o.id !== OPCION_PROVEEDOR.id), { ...OPCION_PROVEEDOR, actual: r.config.proveedor === 'fijo' ? 'fijo' : 'auto' }]
  }

  /** Lo que pesaría el turno que empieza siguiendo y relevando (relevo-contexto.ts). Solo con sesión viva y con las cifras
   *  del motor: sin saber cuánto relee, no hay cuenta. */
  private cuentaDelRelevo(r: Registro, fria?: boolean): (Decision & { contexto: number; pausaMin: number }) | null {
    const t = r.tarea
    if (!r.sesion || !r.contexto || r.usoEn === undefined || t.uso.cacheLectura === undefined) return null
    const pausaMin = Math.max(0, this.ahora() - r.usoEn) / 60_000
    const d = decidirRelevo({ contexto: r.contexto, pausaMin, base: t.uso.base, cacheMin: r.cacheMin, ...(fria ? { fria } : {}),
      llamadasPorTurno: t.uso.llamadas && t.turnos ? t.uso.llamadas / t.turnos : undefined }, this.genomaActivo())
    return { ...d, contexto: r.contexto, pausaMin }
  }

  /** ¿Conviene que el turno que empieza siga en una conversación nueva? */
  private relevoPorContexto(r: Registro): { por: Motivo; contexto: number; pausaMin: number } | null {
    if (r.config.relevo === 'nunca') return null
    const d = this.cuentaDelRelevo(r)
    return d?.relevar && d.por ? { por: d.por, contexto: d.contexto, pausaMin: d.pausaMin } : null
  }

  /** Lo último que el programa oficial de un proveedor dijo de tu plan. Nunca rompe la tarea: sin dato no se decide. */
  private async leerPlan(proveedor: string): Promise<Lectura | undefined> {
    if (!this.plan) return undefined
    try { return (await this.plan(proveedor)) ?? undefined } catch { return undefined }
  }

  /** El relevo antes del corte (relevo-ventana.ts): ¿cabe el turno que empieza en lo que le queda al plan de su proveedor?
   *  null: cabe, no hay dato, no hay a quién pasarlo o la tarea no se mueve (lo pidió la persona, o compite en una arena
   *  con su motor asignado). `aligerar`: cabe si suelta la conversación, en el mismo proveedor. `cambiar`: lo hace otro. */
  private async relevoPorVentana(r: Registro): Promise<{ accion: 'aligerar'; texto: string } | { accion: 'cambiar'; a: MotorElegido; de: string; como: string; texto: string } | null> {
    const t = r.tarea
    if (!this.plan || r.config.proveedor === 'fijo' || t.arena || t.rol || t.etiquetas?.includes('consejo')) return null
    const de = proveedorDe(t.motor, t.modelo, t.motorNombre)
    const lectura = await this.leerPlan(de.id)
    if (lectura?.ventanas.length && this.siguienteMotor && !r.conPlan) { r.conPlan = true; this.ofrecerProveedor(r) }
    const ahora = this.ahora()
    const genoma = this.genomaActivo()
    const gasto = gastoEsperado(r.gastos ?? [], genoma)
    const por = aprieto(lectura, gasto, ahora, 1, genoma)
    if (!por) return null
    // Primero lo que menos pierde: la misma cuenta y el mismo modelo, con la conversación aligerada, si así cabe.
    const cuenta = por.agotada || r.config.relevo === 'nunca' ? null : this.cuentaDelRelevo(r)
    if (cuenta && cuenta.relevando < cuenta.seguir && !aprieto(lectura, gasto, ahora, cuenta.relevando / cuenta.seguir, genoma)) {
      return { accion: 'aligerar', texto: avisoDeAligerar({ de: etiqueta(de), por, ahora }) }
    }
    const otro = await this.otroProveedor(r, de.id)
    if (!otro) return null
    return { accion: 'cambiar', a: otro.motor, de: etiqueta(de), como: etiqueta(otro.proveedor),
      texto: avisoDeCambio({ de: etiqueta(de), a: etiqueta(otro.proveedor), por, ahora, primero: t.turnos === 0 }) }
  }

  /** Otro proveedor que pueda hacer el turno. Nunca otra cuenta del mismo (ni su clave), ni uno que se quedó sin salida
   *  hace poco, ni uno a cuyo plan tampoco le queda sitio. El orden es el del relevo de siempre: el que más acierta contigo. */
  private async otroProveedor(r: Registro, de: string): Promise<{ motor: MotorElegido; proveedor: Proveedor } | null> {
    if (!this.siguienteMotor) return null
    const excluir = new Set([r.tarea.motor, ...await this.sinSalidaRecientes()])
    for (let i = 0; i < MAX_CANDIDATOS; i++) {
      const motor = await this.siguienteMotor([...excluir]).catch(() => null)
      if (!motor || excluir.has(motor.id)) return null
      const proveedor = proveedorDe(motor.id, null, motor.nombre)
      if (!mismoProveedor(de, proveedor.id) && !aprieto(await this.leerPlan(proveedor.id), undefined, this.ahora(), 1, this.genomaActivo())) return { motor, proveedor }
      excluir.add(motor.id)
    }
    return null
  }

  /** El turno lo hace otro proveedor, en la misma tarea y la misma copia: se cierra la conversación y cambia quién trabaja.
   *  Lo que era del anterior (su modelo, su modo, su mochila y sus cuentas de uso) no viaja; lo hecho sigue en la copia. */
  private cambiarDeProveedor(r: Registro, a: MotorElegido): void {
    const t = r.tarea
    r.sesion?.cerrar(); r.sesion = undefined
    r.contexto = undefined; r.cacheMin = undefined; r.usoEn = undefined; r.usoMotor = undefined
    r.gastos = undefined; r.planAntes = undefined; r.conPlan = undefined
    if (r.usoEscrito) r.usoEscrito = { ...r.usoEscrito, contexto: 0 }
    r.motor = a; t.motor = a.id; t.motorNombre = a.nombre; t.modelo = null
    // `proveedor` queda dicho: así la opción sobrevive a que el proveedor nuevo anuncie las suyas, y la fila conserva su interruptor
    r.config = { ...Object.fromEntries(Object.entries(r.config).filter(([k]) => k === 'credenciales' || DEL_TALLER.has(k))), [OPCION_PROVEEDOR.id]: 'auto' }
    t.opciones = (t.opciones ?? []).filter((o) => DEL_TALLER.has(o.id))
    t.uso.base = undefined; t.uso.contextoUsado = undefined; t.uso.contextoTotal = undefined
    this.ofrecerProveedor(r)   // quien no quiera más cambios lo dice en la misma fila del aviso
    this.hecho({ tipo: 'relevo', tarea: t.id, de: t.id, motor: a.id, como: 'adelantado' })
  }

  /** Lo que el turno que acaba gastó del plan de su proveedor, en puntos de cada ventana: lo que llevaba ahora menos lo
   *  que llevaba al empezar. Queda en la tarea para calcular el turno siguiente y en el evento `fin` como recibo. */
  private async gastoDelTurno(r: Registro): Promise<Gasto | undefined> {
    const antes = r.planAntes
    r.planAntes = undefined
    if (!this.plan || !antes) return undefined
    const t = r.tarea
    const gasto = gastoEntre(antes, await this.leerPlan(proveedorDe(t.motor, t.modelo, t.motorNombre).id))
    if (!Object.keys(gasto).length) return undefined
    r.gastos = [...(r.gastos ?? []), gasto].slice(-this.genomaActivo().relevoVentana.ultimos)
    return gasto
  }

  responder(id: string, opcion: string | 'cancelar'): void {
    const r = this.registros.get(id)
    if (!r?.resolverPermiso) return
    const resolver = r.resolverPermiso
    r.resolverPermiso = undefined
    // Tu respuesta y lo que te esperó, a la traza. 'cancelar' no la diste tú (parar, o llegó otro permiso): no se anota.
    const p = r.tarea.permiso
    const concedido = !!p?.opciones.find((o) => o.id === opcion)?.tipo.startsWith('allow')
    if (p && opcion !== 'cancelar') this.registrar(r, { tipo: 'permiso', titulo: p.titulo, ...(p.clase ? { clase: p.clase } : {}),
      concedido, ms: Math.max(0, this.ahora() - (r.permisoDesde ?? this.ahora())) })
    if (p && opcion !== 'cancelar' && !concedido) (r.denegados ??= []).push(p.titulo)
    if (p && opcion !== 'cancelar') this.instinto?.alResponder(r.instintoId, concedido)   // un permiso cancelado no lo contestaste tú
    r.instintoId = undefined
    r.tarea.permiso = null
    if (r.tarea.estado === 'esperando') r.tarea.estado = 'trabajando'
    this.cambio(r, true)
    resolver(opcion)
  }

  async parar(id: string): Promise<void> {
    const r = this.registro(id)
    r.correccion = undefined   // parar es parar: una corrección pendiente tampoco sigue (ni la subida: ver tomarSubida)
    await this.cortar(r)
  }

  /** Corta el turno en curso (cancel del ACP: la sesión sigue viva) sin decidir qué viene después. */
  private async cortar(r: Registro): Promise<void> {
    if (!ACTIVAS.includes(r.tarea.estado)) return
    r.cancelado = true
    r.comprobando?.abort()
    this.responder(r.tarea.id, 'cancelar')
    await r.sesion?.cancelar().catch(() => undefined)
  }

  /** `sinCulpa`: descartarla no es un «no» a su IA (uno de varios futuros que también pasó, o que se cortó a medias). */
  async descartar(id: string, o: { sinCulpa?: boolean } = {}): Promise<void> {
    const r = this.registro(id)
    const decision = this.decision(r, 'descartar', { sinCulpa: o.sinCulpa === true })   // ante el resultado de antes de pararla
    await this.parar(id)
    r.descartada = true   // antes de cerrar: que el cierre de la sesión no se lea como un fallo
    r.sesion?.cerrar(); r.sesion = undefined
    try {
      // lo guardado en su rama es tuyo: descartar borra la copia, pero la rama se queda (B-16)
      if (r.tarea.copia) await this.copias.quitar(r.tarea.copia, { dirCopias: this.dirCopias, ...(r.tarea.aplicada?.modo === 'rama' ? { conservarRama: true } : {}) })
    } catch (e) {
      r.descartada = false
      if (ACTIVAS.includes(r.tarea.estado)) { r.tarea.estado = 'parada'; r.tarea.fin ??= this.ahora() }
      this.cambio(r, true)
      throw e
    }
    if (r.temporizador) clearTimeout(r.temporizador)
    // El consejo revisa el trabajo de otra tarea: descartar a un revisor no es un «no» al motor.
    if (!r.tarea.aplicada && r.tarea.turnos > 0 && !esDelConsejo(r.tarea.arena)) {
      this.veredicto(r, false, o.sinCulpa === true)
      // la tarea se borra, y el libro está para que lo que pasó siga contando: su línea final lleva la decisión. Sin los
      // efectos de anotarResultado (no para otros futuros), y si la cortas trabajando, acaba parada como al pararla.
      if (decision) {
        this.apuntar(r, decision)
        this.escribirResultado(ACTIVAS.includes(r.tarea.estado) ? { ...r.tarea, estado: 'parada', fin: r.tarea.fin ?? this.ahora() } : r.tarea)
      }
    }
    await rm(this.archivoEventos(id), { force: true })
    await rm(this.archivoParche(id), { force: true })
    await rm(this.archivoTestigo(id), { force: true })
    this.registros.delete(id)
    this.emitir('quitada', id)
    this.guardarPronto()
  }

  // Trae los cambios a la carpeta real del usuario (solo el árbol de trabajo). Si algo choca, no se toca nada.
  /** El consejo antes de aplicar (Theo): varios motores revisan el diff EN PARALELO —tareas reales, como los relevos del
   *  parlamento— y deciden por consenso; un solo bloqueo manda. Los revisores salen del ranking por historial y nunca son
   *  el motor que escribió el código (revisión independiente). La decisión queda en la tarea y aplicar() la respeta. */
  async consejo(id: string, o: { cuantos?: number } = {}): Promise<{ ok: true; consejo: ConsejoTarea } | Fallo> {
    const r = this.registro(id)
    const t = r.tarea
    const previo = this.puedeLlevar(r, 'carpeta')
    if (previo) return previo
    if (t.consejo?.estado === 'revisando') return { ok: false, error: 'Ya se están revisando estos cambios.' }
    let diff: string
    try { diff = await this.copias.parche(t.copia!) } catch (e) { return { ok: false, error: mensajeDe(e) } }
    if (!diff.trim()) return { ok: false, error: 'No hay cambios que revisar.' }
    const cuantos = Math.max(1, Math.min(o.cuantos ?? 3, 5))
    const elegidos: MotorElegido[] = []
    const excluir = [t.motor]
    while (elegidos.length < cuantos) {
      const m = await this.siguienteMotor?.(excluir).catch(() => null)
      if (!m) break
      elegidos.push(m); excluir.push(m.id)
    }
    if (!elegidos.length) return { ok: false, error: `No hay otra IA que pueda revisar: ${SIN_OTRO_MOTOR}. Luego vuelve a pedir la revisión.` }
    const version = t.turnos
    t.consejo = { estado: 'revisando', revisiones: [], frase: `Revisan ${elegidos.map((m) => m.nombre).join(', ')}…`, cuando: this.ahora() }
    this.cambio(r, true)
    const encargo = encargoRevision(t.texto, diff)
    const revisores = elegidos.map((m) => ({ m, rid: this.crear({ motor: m, carpeta: null, texto: encargo, arena: `consejo:${t.id}`, titulo: `Revisión de «${t.titulo}»` }).id }))
    const tarde = new Set<string>()
    await Promise.all(revisores.map(async ({ rid }) => {
      if ((await conPlazo(this.esperarFin(rid), this.plazoConsejo)) === 'plazo') { tarde.add(rid); await this.parar(rid).catch(() => undefined) }
    }))
    if (this.cerrado) return { ok: false, error: 'Esme se cerró durante la revisión.' }
    if (t.turnos !== version) { t.consejo = undefined; this.cambio(r, true); return { ok: false, error: 'La tarea cambió durante la revisión: vuelve a pedirla.' } }
    const revisiones: Revision[] = revisores.map(({ m, rid }) => {
      const base = { motor: m.id, motorNombre: m.nombre, tareaId: rid }
      const rr = this.registros.get(rid)
      // Manda el VEREDICTO escrito: aunque el Taller leyera un «debo rechazar» como negativa a la tarea (error), o el
      // revisor tardara, su veredicto explícito es su respuesta. Un bloqueo nunca se pierde por cómo lo dijo.
      const leido = leerVeredicto(rr?.textoUltimo ?? '')
      if (leido.veredicto !== 'duda') return { ...base, ...leido }
      if (tarde.has(rid)) return { ...base, veredicto: 'duda', motivo: 'no respondió a tiempo' }
      if (!rr || rr.tarea.estado === 'error') return { ...base, veredicto: 'duda', motivo: rr?.tarea.error ? `no pudo revisar: ${rr.tarea.error}` : 'no pudo revisar' }
      return { ...base, ...leido }
    })
    const d = decisionDelConsejo(revisiones)
    t.consejo = { estado: d.estado, revisiones, frase: d.frase, cuando: this.ahora() }
    this.cambio(r, true)
    return { ok: true, consejo: { ...t.consejo, revisiones: revisiones.map((x) => ({ ...x })) } }
  }

  /** El consejo de modelos, visible (nota del coordinador, 1-nov): la MISMA pregunta va a varios de tus motores a la vez,
   *  cada uno en su TAREA REAL etiquetada «consejo» y agrupada por su arena. Devuelve lo que dijo cada uno (su postura),
   *  con su nombre; quien se calla o se cae lo dice. La síntesis y el «lado a lado» los pone la vista (consejo-modelos.ts).
   *  A diferencia del consejo de aplicar, aquí no hay diff ni veredicto: es pensar con varias cabezas y que las veas. */
  /** La síntesis del consejo, con tu suscripción (decidido el 8-nov): el motor de tu plan lee las posturas y escribe el
   *  parte, como una tarea más del consejo. Si no hay suscripción que se pueda usar ahora, lo dice y quien llama prueba
   *  otra vía (un modelo de tus claves). */
  async sintesisConsejo(prompt: string): Promise<{ ok: true; texto: string; motorNombre: string } | Fallo> {
    const fuera = new Set(await this.sinSalidaRecientes())
    let motor: MotorElegido | null = null
    for (const id of SUSCRIPCION) if (!fuera.has(id)) { motor = await this.resolverMotor?.(id).catch(() => null) ?? null; if (motor) break }
    if (!motor) return { ok: false, error: 'No hay una suscripción que pueda hacer la síntesis ahora.' }
    const id = this.crear({ motor, carpeta: null, texto: prompt, etiquetas: ['consejo'], titulo: 'Comparación · síntesis' }).id
    if ((await conPlazo(this.esperarFin(id), this.plazoConsejo)) === 'plazo') {
      await this.parar(id).catch(() => undefined)
      return { ok: false, error: `${motor.nombre} no terminó la síntesis a tiempo.` }
    }
    const rr = this.registros.get(id)
    const texto = (rr?.textoUltimo ?? '').trim()
    if (rr?.tarea.estado === 'lista' && texto) return { ok: true, texto, motorNombre: motor.nombre }
    return { ok: false, error: rr?.tarea.error ?? `${motor.nombre} no escribió la síntesis.` }
  }

  async consejoPregunta(pregunta: string, o: { carpeta?: string | null; cuantos?: number } = {}): Promise<{ ok: true; grupo: string; posturas: PosturaConsejo[] } | Fallo> {
    const texto = pregunta.trim()
    if (texto.length < 3) return { ok: false, error: 'Escribe la pregunta que quieres comparar.' }
    const cuantos = Math.max(1, Math.min(o.cuantos ?? 3, 4))
    const elegidos: MotorElegido[] = []
    // a quien se quedó sin salida hace poco (sin clave, sin cuota, sin sesión) no se le pregunta: contestaría «no pudo»
    const excluir: string[] = [...await this.sinSalidaRecientes()]
    while (elegidos.length < cuantos) {
      const m = await this.siguienteMotor?.(excluir).catch(() => null)
      if (!m) break
      elegidos.push(m); excluir.push(m.id)
    }
    if (!elegidos.length) return { ok: false, error: `No hay ninguna IA que pueda responder: ${SIN_OTRO_MOTOR}.` }
    const grupo = `consejo-p:${nuevoId()}`
    const miembros = elegidos.map((m) => ({ m, id: this.crear({ motor: m, carpeta: o.carpeta ?? null, texto, arena: grupo, etiquetas: ['consejo'], titulo: `Consejo · ${texto.slice(0, 80)}` }).id }))
    const tarde = new Set<string>()
    await Promise.all(miembros.map(async ({ id }) => {
      if ((await conPlazo(this.esperarFin(id), this.plazoConsejo)) === 'plazo') { tarde.add(id); await this.parar(id).catch(() => undefined) }
    }))
    if (this.cerrado) return { ok: false, error: 'Esme se cerró durante la comparación.' }
    const posturas: PosturaConsejo[] = miembros.map(({ m, id }) => {
      const base = { motor: m.id, motorNombre: m.nombre, tareaId: id }
      const rr = this.registros.get(id)
      if (rr?.tarea.estado === 'lista') {
        const dicho = (rr.textoUltimo ?? '').trim()
        return dicho ? { ...base, estado: 'respondio' as const, texto: dicho } : { ...base, estado: 'tarde' as const, texto: 'no dijo nada' }
      }
      if (tarde.has(id)) return { ...base, estado: 'tarde' as const, texto: 'no respondió a tiempo' }
      return { ...base, estado: 'fallo' as const, texto: rr?.tarea.error ?? 'no pudo responder' }
    })
    return { ok: true, grupo, posturas }
  }

  async aplicar(id: string, o: { forzar?: boolean } = {}): Promise<{ ok: true; ficheros: number } | Fallo> {
    const r = this.registro(id)
    const previo = this.puedeLlevar(r, 'carpeta')
    if (previo) return previo
    // El consejo: un bloqueo manda… salvo que el creador decida llevarlo de todos modos (él es soberano).
    if (r.tarea.consejo?.estado === 'revisando') return { ok: false, error: 'Aún se están revisando estos cambios.' }
    if (r.tarea.consejo?.estado === 'bloqueado' && !o.forzar) return { ok: false, error: `${r.tarea.consejo.frase} Si aun así quieres llevarlo, aplícalo de todos modos.` }
    const copia = r.tarea.copia!
    let parche: string
    try { parche = await this.copias.parche(copia) } catch (e) { return { ok: false, error: mensajeDe(e) } }
    if (!parche.trim()) return { ok: false, error: 'No hay cambios que aplicar.' }
    if (r.tarea.aplicada?.modo === 'carpeta') return { ok: false, error: 'Ya está aplicada.' }
    const res = await this.copias.aplicar(adondeSeLleva(copia)!, parche)
    if (!res.ok) return { ok: false, error: 'Tu carpeta ha cambiado en esos ficheros: no se aplicó nada.', ficheros: res.ficheros }
    const ficheros = r.tarea.cambios?.ficheros ?? (parche.match(/^diff --git /gm)?.length ?? 0)
    this.escribirParche(id, parche)
    this.apuntar(r, this.decision(r, 'aceptar', { modo: 'carpeta' }))
    r.tarea.aplicada = { cuando: this.ahora(), modo: 'carpeta', ficheros }
    this.cambio(r, true)
    this.veredicto(r, true)
    this.anotarResultado(r)
    this.hecho({ tipo: 'aplicar', tarea: id, motor: r.tarea.motor, ficheros })
    return { ok: true, ficheros }
  }

  async deshacer(id: string): Promise<{ ok: true } | Fallo> {
    const r = this.registro(id)
    const destino = r.tarea.copia ? adondeSeLleva(r.tarea.copia) : null
    if (r.tarea.aplicada?.modo !== 'carpeta' || !destino) return { ok: false, error: 'No hay nada que deshacer.' }
    let parche: string
    try { parche = await readFile(this.archivoParche(id), 'utf8') } catch { return { ok: false, error: 'No se encuentra el parche aplicado: no se puede deshacer.' } }
    const res = await this.copias.aplicar(destino, parche, { inverso: true })
    if (!res.ok) return { ok: false, error: 'Tu carpeta ha cambiado en esos ficheros: no se deshizo nada.', ficheros: res.ficheros }
    this.apuntar(r, this.decision(r, 'deshacer'))
    this.hecho({ tipo: 'deshacer', tarea: id, motor: r.tarea.motor })
    await rm(this.archivoParche(id), { force: true })
    r.tarea.aplicada = undefined
    this.cambio(r, true)
    // Deshacer retira el «sí»: si la tarea sigue sin llevarse, no tiene veredicto (y si luego la descartas, es un «no»).
    this.veredicto(r, false, true)
    this.anotarResultado(r)
    return { ok: true }
  }

  /** Si la jaula escondió credenciales, el error lo dice: si la tarea falló por una llave que no
   *  vio, el motivo tiene que estar a la vista (si no, el fallo es una adivinanza).
   *  Los nombres se acotan: con treinta llaves escondidas el mensaje deja de explicar nada. */
  private conLaJaula(error: string, t: Tarea): string {
    const ocultas = t.credenciales?.ocultas ?? []
    if (!ocultas.length || notaDeJaulaSobra(error, ocultas)) return error
    const n = ocultas.length
    const algunas = ocultas.slice(0, 3).join(', ') + (n > 3 ? ` y ${n - 3} más` : '')
    return `${error} — La jaula escondió ${n === 1 ? 'una credencial' : `${n} credenciales`} (${algunas}). Si esta tarea la necesita, declárala en la opción «credenciales».`
  }

  /** El punto del turno: un commit en la rama de la tarea.
   *
   * Es lo que permite deshacer **un turno** y no la tarea entera. No guarda estado nuevo: los
   * puntos son los commits de la rama. Si el commit falla, la tarea sigue (el punto es un extra).
   */
  private async punto(r: Registro, n: number): Promise<void> {
    const copia = r.tarea.copia
    if (!copia?.ruta) return
    try { await this.copias.commit(copia, mensajeTurno(n)) } catch { /* el punto es un extra */ }
  }

  /** Los puntos de la tarea: un commit por turno, con su número. */
  async puntos(id: string): Promise<{ ok: true; puntos: Punto[] } | Fallo> {
    const r = this.registro(id)
    const copia = r.tarea.copia
    if (!copia?.ruta) return { ok: false, error: 'Esta tarea no tiene copia donde mirar.' }
    try { return { ok: true, puntos: await this.copias.puntos(copia) } }
    catch (e) { return { ok: false, error: mensajeDe(e) } }
  }

  /** Deshacer **un turno**: la copia vuelve al punto que se le diga.
   *
   * La rama de la tarea rebobina hasta ese punto: lo que vino después deja de estar en ella (queda
   * en su reflog). La carpeta del usuario no se toca nunca.
   */
  async deshacerTurno(id: string, sha: string): Promise<{ ok: true } | Fallo> {
    const r = this.registro(id)
    const copia = r.tarea.copia
    if (!copia?.ruta) return { ok: false, error: 'Esta tarea no tiene copia donde volver.' }
    if (!sha || !sha.trim()) return { ok: false, error: 'No hay punto al que volver.' }
    try { await this.copias.volver(copia, sha) }
    catch (e) { return { ok: false, error: mensajeDe(e) } }
    this.apuntar(r, this.decision(r, 'volver'), true)
    r.tarea.cambios = await this.copias.cambios(copia).catch(() => null)
    this.cambio(r, true)
    return { ok: true }
  }

  /** Deshacer el **último turno**: la copia vuelve al punto del turno anterior.
   *
   * Es lo mismo que deshacer un turno, pero sin que quien mira tenga que saber qué sha es cuál.
   */
  async deshacerUltimoTurno(id: string): Promise<{ ok: true; turno: number } | Fallo> {
    const r = this.registro(id)
    const copia = r.tarea.copia
    if (!copia?.ruta) return { ok: false, error: 'Esta tarea no tiene copia donde volver.' }
    let puntos: Punto[]
    try { puntos = await this.copias.puntos(copia) }
    catch (e) { return { ok: false, error: mensajeDe(e) } }
    const turnos = turnosDe(puntos)
    if (turnos.length < 2) return { ok: false, error: 'No hay ningún turno que deshacer.' }
    const anterior = turnos[turnos.length - 2]
    try { await this.copias.volver(copia, anterior.sha) }
    catch (e) { return { ok: false, error: mensajeDe(e) } }
    this.apuntar(r, this.decision(r, 'volver'), true)
    r.tarea.cambios = await this.copias.cambios(copia).catch(() => null)
    this.cambio(r, true)
    return { ok: true, turno: anterior.n }
  }

  async guardarEnRama(id: string, mensaje?: string): Promise<{ ok: true; commit: string } | Fallo> {
    const r = this.registro(id)
    const previo = this.puedeLlevar(r, 'rama')
    if (previo) return previo
    try {
      const commit = await this.copias.commit(r.tarea.copia!, mensaje?.trim() || `Esme: ${r.tarea.titulo}`)
      if (!commit) return { ok: false, error: 'No hay cambios que guardar.' }
      this.apuntar(r, this.decision(r, 'aceptar', { modo: 'rama' }))
      r.tarea.aplicada = { cuando: this.ahora(), modo: 'rama', commit, ficheros: r.tarea.cambios?.ficheros ?? 0 }
      this.cambio(r, true)
      this.veredicto(r, true)
      this.anotarResultado(r)
      return { ok: true, commit }
    } catch (e) { return { ok: false, error: mensajeDe(e) } }
  }

  async exportar(id: string, destino: string): Promise<{ ok: true } | Fallo> {
    const r = this.registro(id)
    const previo = this.puedeLlevar(r, 'exportar')
    if (previo) return previo
    try {
      await this.copias.exportar(r.tarea.copia!, destino)
      this.apuntar(r, this.decision(r, 'aceptar', { modo: 'exportada' }))
      r.tarea.aplicada = { cuando: this.ahora(), modo: 'exportada', ficheros: r.tarea.cambios?.ficheros ?? 0, destino }
      this.cambio(r, true)
      this.veredicto(r, true)
      this.anotarResultado(r)
      return { ok: true }
    } catch (e) { return { ok: false, error: mensajeDe(e) } }
  }

  async veredictos(): Promise<Veredicto[]> {
    let texto = ''
    try { texto = await readFile(join(this.dir, 'veredictos.jsonl'), 'utf8') } catch { return [] }
    const todos = texto.split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l) as Veredicto] } catch { return [] } })
    // Los efectivos (uno por tarea, sin lo retirado ni el consejo): es lo que leen el router y la mente.
    return veredictosEfectivos(todos).filter((v) => !(v.tarea && esDelConsejo(this.registros.get(v.tarea)?.tarea.arena)))
  }

  /** Los oficios del equipo: los del creador si ha puesto los suyos, si no los de casa. */
  roles(): Rol[] {
    return leeRoles(this.dir)
  }

  /** La curva: qué rindieron las tareas de verdad (aciertos por día, por motor y los fallos). */
  async curva(): Promise<Curva> {
    return leeCurva(this.dir)
  }

  /** El libro de resultados (resultados.ts): la última línea de cada tarea, más las de antes del libro que siguen en la
   *  lista (sin tiempo medido). De aquí salen la curva que baja y el plan de vuelo. */
  async resultados(): Promise<Resultado[]> {
    let texto = ''
    try { texto = await readFile(join(this.dir, 'resultados.jsonl'), 'utf8') } catch { /* aún no acabó ninguna */ }
    return conLasDeAntes(leerResultados(texto), [...this.registros.values()].map((r) => r.tarea).filter(vaAlLibro), this.ahora())
  }

  /** Tu juez (tu-juez.ts): cuánto coincide el recibo con lo que decides tú ante cada resultado, y si ya es fiable. */
  async tuJuez(): Promise<Acuerdo> {
    return acuerdo(juezDelRecibo, muestrasDelJuez(await this.resultados()))
  }

  /** Lo que rindió la tarea tal como queda ahora: al acabar un turno (lista, en error o parada) y al aplicarla o
   *  deshacerla. Mientras la escalera sube no se anota: el resultado es el del último peldaño. */
  private anotarResultado(r: Registro): void {
    const t = r.tarea
    if (t.turnos <= 0 || !vaAlLibro(t) || !(t.estado === 'lista' || t.estado === 'error' || t.estado === 'parada')) return
    // el plan rinde cuentas una vez, con su primer encargo: lo que pidas después ya no es lo que se planeó
    if (t.plan && !t.contraste) t.contraste = contrastar(t.plan, resultadoDe(t, this.ahora()))
    this.escribirResultado(t)
    // uno de varios futuros pasó la comprobación: si así se pidió, las demás paran (lo que les queda no te da nada nuevo)
    if (t.arena && this.pararAlComprobar.has(t.arena) && comprobado(resultadoDe(t, this.ahora()))) {
      this.pararAlComprobar.delete(t.arena)
      for (const o of this.registros.values()) {
        if (o.tarea.arena !== t.arena || o.tarea.id === t.id || !ACTIVAS.includes(o.tarea.estado)) continue
        o.tarea.apartada = true
        void this.parar(o.tarea.id).catch(() => undefined)
      }
    }
  }

  /** La línea del libro tal como está la tarea, sin más: anotarResultado le suma sus efectos (el contraste del plan y
   *  parar otros futuros), y descartar o una decisión la escriben sola. */
  private escribirResultado(t: Tarea): void {
    try { mkdirSync(this.dir, { recursive: true }); appendFileSync(join(this.dir, 'resultados.jsonl'), JSON.stringify(resultadoDe(t, this.ahora())) + '\n') } catch { /* el disco no para nada */ }
  }

  /** Lo que decides ante el resultado de una tarea, tal como lo tenías delante: se toma ANTES de que la decisión la
   *  cambie. null si no hay resultado que juzgar (ningún turno acabado), si la tarea no va al libro (el consejo) o si es
   *  el hilo de un proyecto: a esos les habla y los trae también la coordinadora, una IA, y tu juez aprende de ti. */
  private decision(r: Registro, que: QueDecidio, o: { modo?: ModoAceptar; texto?: string; sinCulpa?: boolean } = {}): DecisionTuya | null {
    const t = r.tarea
    if (t.turnos <= 0 || !vaAlLibro(t) || t.origen === 'proyecto') return null
    const texto = o.texto === undefined ? undefined : textoDecision(o.texto)
    return { que, cuando: this.ahora(), turno: t.turnos, ante: estadoDe(t), ficheros: t.cambios?.ficheros ?? 0, modelo: t.modelo,
      ...(o.modo ? { modo: o.modo } : {}), ...(texto ? { texto } : {}), ...(o.sinCulpa ? { sinCulpa: true as const } : {}) }
  }

  /** La apunta en la tarea, que la lleva en tareas.json y en cada línea del libro. `alLibro`: lo que no acaba en
   *  anotarResultado (corregir, volver) deja ya su línea, para que cuente aunque la tarea se quede así; una tarea en marcha
   *  la dejará al acabar el turno. */
  private apuntar(r: Registro, d: DecisionTuya | null, alLibro = false): void {
    if (!d) return
    r.tarea.decisiones = [...(r.tarea.decisiones ?? []), d].slice(-MAX_DECISIONES)
    if (alLibro && !ACTIVAS.includes(r.tarea.estado)) this.escribirResultado(r.tarea)
    this.contarEpisodio(r.tarea)
  }

  /** Le cuenta a la mente cómo va quedando esta tarea (episodio.ts): lo que decidiste y lo que le corregiste, para que la
   *  siguiente tarea parecida empiece sabiéndolo. En cola: dos decisiones seguidas llegan en su orden, y lo que ya se le
   *  contó tal cual no se repite. Sin mente no se cuenta ahora, pero no se pierde: sale de las decisiones, que la tarea
   *  lleva encima (episodiosDeAntes); si la mente no contesta, se vuelve a intentar con la siguiente decisión. */
  private contarEpisodio(t: Tarea): void {
    const mente = this.mente()
    const ficha = mente ? fichaEpisodio(t) : null
    if (!mente || !ficha) return
    const dicho = JSON.stringify(ficha)
    if (this.episodiosContados.get(t.id) === dicho) return
    this.episodiosContados.set(t.id, dicho)
    this.colaEpisodios = this.colaEpisodios.then(() => new ClienteCerebro(mente).episodio(ficha)).then(() => undefined,
      () => { if (this.episodiosContados.get(t.id) === dicho) this.episodiosContados.delete(t.id) })
  }
  private colaEpisodios: Promise<void> = Promise.resolve()
  private episodiosContados = new Map<string, string>()
  private episodiosAlDia = false

  /** Una vez por arranque, cuando la mente contesta: las tareas que ya tenían decisiones (de antes de que la mente las
   *  recordara, o de un rato en que no estaba). La mente no duplica: de cada tarea guarda su último desenlace. */
  private episodiosDeAntes(): void {
    if (this.episodiosAlDia) return
    this.episodiosAlDia = true
    for (const t of this.lista()) this.contarEpisodio(t)
  }

  /** Lo que la mente sabe del encargo, en la medida que pide su nivel de esfuerzo (esfuerzo/niveles.ts): Rápido pide
   *  menos, A fondo y Máximo más, y una memoria de 0 no pide nada. Sin nivel, lo de siempre. */
  private heredarCon(r: Registro, consulta: string) {
    const presupuesto = presupuestoMemoria(memoriaDeConfig(r.config, this.genomaActivo()))
    return presupuesto === null ? Promise.resolve(null) : heredar(this.mente(), consulta, { ...(presupuesto ? { presupuesto } : {}), carpeta: r.tarea.carpeta, tarea: r.tarea.id })
  }

  /** Varios futuros (futuros.ts): el mismo encargo a varias IAs a la vez, cada una en su copia y con la arena
   *  `futuros:<id>`. Con `pararAlComprobar`, la primera que pasa la comprobación para a las demás. */
  futuros(p: { texto: string; carpeta: string | null; candidatos: { motor: MotorElegido; config?: Record<string, string> }[]; acceso?: Acceso; pararAlComprobar?: boolean }): { arena: string; tareas: Tarea[] } {
    if (p.candidatos.length < 2) throw new Error('Para varios futuros hacen falta al menos dos IAs.')
    let arena = `futuros:${nuevoId()}`
    while ([...this.registros.values()].some((r) => r.tarea.arena === arena)) arena = `futuros:${nuevoId()}`
    if (p.pararAlComprobar) this.pararAlComprobar.add(arena)
    const tareas = p.candidatos.map((c) => this.crear({ motor: c.motor, carpeta: p.carpeta, texto: p.texto, arena,
      ...(c.config ? { config: c.config } : {}), ...(p.acceso ? { acceso: p.acceso } : {}) }))
    return { arena, tareas }
  }

  /** Cómo van los futuros de una arena, de mejor a peor, y cuál va arriba (futuros.ts → clasificarFuturos). */
  estadoFuturos(arena: string, precio?: Precio): Futuros {
    return clasificarFuturos(arena, [...this.registros.values()].filter((r) => !r.descartada).map((r) => r.tarea), this.ahora(), precio)
  }

  /** Te quedas con un futuro: se aplica a tu carpeta si cambió algo (en una carpeta nueva, o si solo contestó, se queda
   *  como está) y las demás se descartan. Descartar la que también pasó, o la que se cortó a medias, no es un «no» a su IA. */
  async quedarseCon(arena: string, id: string): Promise<{ ok: true; aplicada: boolean; ficheros: number; descartadas: number } | Fallo> {
    const r = this.registros.get(id)
    if (!r || r.descartada || !arena.startsWith('futuros:') || r.tarea.arena !== arena) return { ok: false, error: 'Ese futuro no es de esta tarea.' }
    if (ACTIVAS.includes(r.tarea.estado)) return { ok: false, error: 'Espera a que termine.' }
    let aplicada = false, ficheros = 0
    if (r.tarea.carpeta !== null && (r.tarea.cambios?.ficheros ?? 0) > 0 && r.tarea.aplicada?.modo !== 'carpeta') {
      const a = await this.aplicar(id)
      if (!a.ok) return a
      aplicada = true; ficheros = a.ficheros
    } else if (!r.tarea.aplicada) {
      // quedarte con el que no se lleva a ninguna parte (una carpeta nueva, o solo contestó) también es aceptarlo
      this.apuntar(r, this.decision(r, 'aceptar'), true)
      this.cambio(r, true)
    }
    this.pararAlComprobar.delete(arena)
    const otras = [...this.registros.values()].filter((x) => x.tarea.arena === arena && x.tarea.id !== id && !x.descartada)
    for (const o of otras) {
      const sinCulpa = ACTIVAS.includes(o.tarea.estado) || o.tarea.apartada === true || comprobado(resultadoDe(o.tarea, this.ahora()))
      await this.descartar(o.tarea.id, { sinCulpa })
    }
    return { ok: true, aplicada, ficheros, descartadas: otras.length }
  }

  /** El plan de vuelo de una tarea que se creó sin él: se calcula aparte y llega enseguida. Solo antes de que acabe su
   *  primer turno; después ya no sería un plan. */
  adjuntarPlan(id: string, plan: PlanVuelo): boolean {
    const r = this.registros.get(id)
    if (!r || r.tarea.plan || r.tarea.turnos > 0 || r.descartada) return false
    r.tarea.plan = plan
    this.cambio(r, true)
    return true
  }

  /** Lo que cada peldaño de la escalera lleva demostrado (escalera.json), para el plan de vuelo. */
  historialEscalera(): Historial { return this.leerHistorial() }

  lista(): Tarea[] {
    return [...this.registros.values()].map((r) => instantanea(r.tarea)).sort((a, b) => b.inicio - a.inicio)
  }

  async eventos(id: string): Promise<EventoGuardado[]> {
    const r = this.registro(id)
    if (!r.parcial) return [...r.eventos]
    let texto = ''
    try { texto = await readFile(this.archivoEventos(id), 'utf8') } catch { return [...r.eventos] }
    return texto.split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l) as EventoGuardado] } catch { return [] } })
  }

  /** La traza de una tarea (traza.ts): en qué se fue el tiempo, qué gastó cada turno y qué falló. A la vista solo viaja el
   *  resumen, no los miles de eventos (110.484 en la tarea más larga de este equipo: 22 ms). */
  async traza(id: string): Promise<Traza> {
    return trazaDe(await this.eventos(id))
  }

  /** La película de una tarea (pelicula.ts): lo que hizo, paso a paso, para verlo otra vez en la hoja. */
  async pelicula(id: string): Promise<Pelicula> {
    // quién empezó, dicho como lo ve la persona («Claude · tu suscripción»), igual que los relevos
    const t = this.registro(id).tarea
    return peliculaDe(await this.eventos(id), etiqueta(proveedorDe(t.motor, t.modelo, t.motorNombre)))
  }

  async diff(id: string): Promise<{ texto: string; truncado: boolean }> {
    const r = this.registro(id)
    return r.tarea.copia ? this.copias.diff(r.tarea.copia) : { texto: '', truncado: false }
  }

  /** `por`: por qué se cierra (tú o una actualización, o el equipo que se apaga). Queda marcado para la próxima vez: lo que
   *  estaba en marcha se cortó por un cierre, no por una caída. */
  cerrarTodo(por: 'cierre' | 'apagado' = 'cierre'): void {
    if (!this.cerrado) {
      try { mkdirSync(this.dir, { recursive: true }); writeFileSync(this.archivoCierre(), JSON.stringify({ cuando: this.ahora(), por })) } catch { /* sin marca, se leerá como caída */ }
    }
    this.cerrado = true
    if (this.guardado) clearTimeout(this.guardado)
    this.pararVigilante()
    for (const r of this.registros.values()) {
      if (r.temporizador) clearTimeout(r.temporizador)
      r.comprobando?.abort()   // la comprobación de Esme corre en su propio grupo: sin esto, sobrevive a la app
      r.sesion?.cerrar()
    }
    this.escribirTareas()
  }

  // --- internos ---

  private registroNuevo(tarea: Tarea, parcial: boolean): Registro {
    return { tarea, config: {}, eventos: [], parcial, ids: new Set(), cubo: Math.floor((tarea.actividadMs || finCubo(this.ahora())) / MS_CUBO) - 1, inicioTurno: 0,
      cancelado: false, descartada: false, ultimoEmitido: 0 }
  }

  private registro(id: string): Registro {
    const r = this.registros.get(id)
    if (!r) throw new Error('La tarea no existe.')
    return r
  }

  // Comprobaciones comunes de aplicar (a tu carpeta), guardar en su rama y exportar, en el orden del plan.
  private puedeLlevar(r: Registro, modo: 'carpeta' | 'rama' | 'exportar'): Fallo | null {
    const c = r.tarea.copia
    const nueva = !!c && !adondeSeLleva(c)
    if (modo !== 'exportar' && (!c || nueva)) return { ok: false, error: 'Esta tarea está en una carpeta nueva: guárdala donde quieras.' }
    if (modo === 'rama' && c && c.repo === null) return { ok: false, error: 'Tu carpeta no es un repositorio git: no hay rama donde guardarlo. Aplica los cambios a tu carpeta.' }
    if (modo === 'exportar' && c && !nueva) return { ok: false, error: 'Solo se exporta una tarea hecha en una carpeta nueva.' }
    if (ACTIVAS.includes(r.tarea.estado)) return { ok: false, error: 'Espera a que termine.' }
    if (!c) return { ok: false, error: 'La tarea no tiene copia.' }
    return null
  }

  private veredicto(r: Registro, exito: boolean, retirado = false): void {
    // `tarea` es el id de la tarea: sin él, la curva del Taller sólo sabe el motor, no quién entregó. La arena
    // viaja también, porque descartar borra la tarea y sin ella la curva no sabría si fue sola o en arena.
    const v: Veredicto = { ts: this.ahora(), motor: r.tarea.motor, modelo: r.tarea.modelo, exito, tarea: r.tarea.id,
      arena: r.tarea.arena ?? null, ...(retirado ? { retirado: true as const } : {}) }
    try { mkdirSync(this.dir, { recursive: true }); appendFileSync(join(this.dir, 'veredictos.jsonl'), JSON.stringify(v) + '\n') } catch { /* no debe romper la operación */ }
    // Y la mente se lo apunta: lo que tú te quedas o descartas es la lección del equipo.
    void this.aprenderEquipo()
  }

  /** Le cuenta a la mente cómo va el equipo (qué te quedas, qué descartas, qué se rompe). */
  async aprenderEquipo(): Promise<void> {
    const mente = this.mente()
    if (!mente) return
    try {
      // Sólo lo que la mente necesita para destilar la lección. El encargo va recortado: la mente
      // no necesita el texto entero, sí necesita saber QUÉ se le pidió, porque una tarea repetida
      // es la que se puede convertir en skill. Sin el texto, la mente sólo sabe que hubo una tarea.
      const tareas = this.lista().map((t) => ({ id: t.id, motor: t.motor, modelo: t.modelo, estado: t.estado, error: t.error, encargo: t.titulo }))
      // por la puerta: el token y el reloj son de la puerta, no de aquí
      await new ClienteCerebro(mente).equipo({ veredictos: await this.veredictos(), tareas })
      this.episodiosDeAntes()   // la mente está: que sepa también cómo acabaron las tareas que ya tenías
    } catch { /* la mente no está o no contesta: la tarea sigue igual */ }
  }

  private escribirParche(id: string, parche: string): void {
    try { mkdirSync(this.dir, { recursive: true }); writeFileSync(this.archivoParche(id), parche) } catch { /* sin parche no habrá deshacer */ }
  }

  private archivoParche = (id: string) => join(this.dir, `${id}.aplicado.patch`)
  private archivoTestigo = (id: string) => join(this.dir, `${id}.testigo.patch`)

  private archivoEventos = (id: string) => join(this.dir, `${id}.jsonl`)

  // El grifo del Uso: al cerrar cada turno anota el delta de trabajo real del motor (lista, parada o fallo).
  /** Lo que gastó el turno que acaba: la diferencia con lo anotado al cerrar el anterior. Lo mismo va al Uso y a la traza. */
  private tokensDelTurno(r: Registro): { entrada: number; salida: number; pensamiento: number } {
    const t = r.tarea, e = r.usoEscrito ?? { entrada: 0, salida: 0, pensamiento: 0, contexto: 0 }
    const delta = { entrada: t.uso.entrada - e.entrada, salida: t.uso.salida - e.salida, pensamiento: (t.uso.pensamiento ?? 0) - e.pensamiento }
    const contexto = Math.max(0, (t.uso.contextoUsado ?? 0) - e.contexto)
    // Motores que solo cuentan el contexto (el usage del ACP): los tokens leídos son el uso honesto que puede verse.
    return { entrada: delta.entrada > 0 ? delta.entrada : contexto, salida: delta.salida, pensamiento: delta.pensamiento }
  }

  private anotarTurno(r: Registro): void {
    const t = r.tarea, e = r.usoEscrito ?? { entrada: 0, salida: 0, pensamiento: 0, contexto: 0 }
    const { entrada, ...delta } = this.tokensDelTurno(r)
    // La referencia se mueve en cada turno, haya o no Uso conectado: si no, el turno siguiente se contaría desde el principio.
    r.usoEscrito = escritoDe(t.uso)
    if (!this.alAnotar || !r.motor) return
    if (entrada + delta.salida + delta.pensamiento <= 0) return
    // El coste en cambio: los motores lo mandan acumulado; solo se anota cuando difiere del ya escrito.
    const coste = t.uso.coste && t.uso.coste.cantidad > 0 && t.uso.coste.cantidad !== e.coste ? t.uso.coste : undefined
    // La caché del turno, con la misma referencia: lo acumulado menos lo ya anotado. Si el motor no la cuenta, no viaja.
    const cache = { ...(t.uso.cacheLectura !== undefined ? { cacheLectura: Math.max(0, t.uso.cacheLectura - (e.cacheLectura ?? 0)) } : {}),
      ...(t.uso.cacheEscritura !== undefined ? { cacheEscritura: Math.max(0, t.uso.cacheEscritura - (e.cacheEscritura ?? 0)) } : {}),
      // las llamadas al modelo de este turno, y la base de la tarea la primera vez que se sabe
      ...((t.uso.llamadas ?? 0) > (e.llamadas ?? 0) ? { llamadas: t.uso.llamadas! - (e.llamadas ?? 0) } : {}),
      ...(t.uso.base !== undefined && e.base === undefined ? { base: t.uso.base } : {}) }
    this.alAnotar({ motorId: r.motor.id, motorNombre: r.motor.nombre, modelo: t.modelo, origen: t.arena ? 'arena' : 'taller',
      tareaId: t.id, titulo: t.titulo, delta: { entrada, salida: delta.salida, pensamiento: delta.pensamiento, ...cache }, ...(coste ? { coste } : {}) })
  }

  /** Un turno y, si el creador corrigió mientras tanto, el siguiente con su corrección en la MISMA sesión
   *  (steering en caliente): el motor conserva su contexto y la copia sus cambios. */
  private async ejecutar(r: Registro, texto: string, inicial: ModoTurno = 'persona'): Promise<void> {
    let siguiente: string | undefined = texto
    let modo: ModoTurno = inicial
    while (siguiente !== undefined) {
      await this.ejecutarTurno(r, siguiente, modo)
      // lo que tú corriges va antes que la escalera: tu turno tiene su propio recibo, y de ahí sale si hay que subir
      const c = this.tomarCorreccion(r)
      if (c !== undefined) { siguiente = c; modo = 'correccion'; continue }
      siguiente = await this.tomarSubida(r)
      modo = 'subida'
    }
    // el turno acabó (bien, mal o parado por ti): ya no está cortada. Si Esme se cierra o se cae antes, la marca sigue
    if (!this.cerrado && !r.descartada && r.tarea.cortada && !ACTIVAS.includes(r.tarea.estado)) { r.tarea.cortada = undefined; this.cambio(r, true) }
  }

  /** La corrección pendiente, lista para su turno; undefined si no hay o si la tarea ya no puede seguir. */
  private tomarCorreccion(r: Registro): string | undefined {
    const c = r.correccion
    if (c === undefined) return undefined
    r.correccion = undefined
    r.subida = undefined   // tu corrección tiene su propio recibo: de ahí saldrá si hay que subir
    const t = r.tarea
    if (r.descartada || this.cerrado) return undefined
    if (t.estado === 'error') {
      this.registrar(r, { tipo: 'fallo', mensaje: `Tu corrección no llegó a la IA (el turno se cayó antes): «${c}». Vuelve a mandarla.` })
      return undefined
    }
    r.cancelado = false
    t.error = undefined; t.fin = undefined
    if (!ACTIVAS.includes(t.estado)) { t.estado = 'preparando'; this.cambio(r, true) }   // que nadie cuele un seguir entre turnos
    return textoCorreccion(c, true)
  }

  private async ejecutarTurno(r: Registro, texto: string, modo: ModoTurno = 'persona'): Promise<void> {
    const t = r.tarea
    // una corrección en caliente y una subida de la escalera siguen el trabajo a medias: ni relevo ni conversación nueva
    const correccion = modo !== 'persona'
    const parada = () => {
      if (!r.cancelado || r.descartada || this.cerrado) return false
      t.estado = 'parada'; t.fin = this.ahora(); this.cambio(r, true)
      return true
    }
    // el cambio de proveedor que la tarea aún no contó: si el turno se cae antes de empezar, se cuenta igual
    let sinContar: EventoMotor | null = null
    try {
      if (!t.copia) {
        t.copia = await this.copias.crear({ carpeta: t.carpeta, id: t.id, dirCopias: this.dirCopias })
        if (t.copia.aviso) this.registrar(r, { tipo: 'copia', texto: t.copia.aviso })
      }
      if (parada()) return
      // El testigo de verdad (fase 6): si el encargo hereda el trabajo de un relevo anterior,
      // se aplica en su copia ANTES de encender al motor — el comité pasa la labor REAL, no el relato.
      if (r.parcheInicial?.trim()) {
        const vaya = await this.copias.aplicar(t.copia.ruta, r.parcheInicial).catch(() => ({ ok: false as const, ficheros: 0, mensaje: 'no respondió' }))
        if (!vaya.ok) {
          t.estado = 'error'; t.error = `El trabajo anterior no llegó a este paso: ${vaya.mensaje}`; t.fin = this.ahora()
          this.registrar(r, { tipo: 'fallo', mensaje: t.error }); this.cambio(r, true)
          void this.aprenderEquipo()
          return
        }
        // aplicado: es parte de la copia. Antes se volvía a aplicar en cada turno, y el segundo turno moría con «el testigo
        // no pasó» porque ya estaba puesto.
        r.parcheInicial = undefined
        await rm(this.archivoTestigo(t.id), { force: true })
        t.cambios = await this.copias.cambios(t.copia).catch(() => null)
      }
      // Una sesión nueva en una tarea que ya trabajó (tras reiniciar la app, o tras un error o una negativa, que cierran la
      // sesión) no tiene la conversación: el motor recibía solo «ahora en verde». Lleva el encargo y lo hablado (B-06).
      // El relevo por contexto: si la conversación ya pesa tanto que releerla cuesta más que empezar otra con una nota, este
      // turno abre una nueva. Nunca en una corrección en caliente: ahí el motor tiene trabajo a medias que la nota no recoge.
      // El relevo antes del corte (relevo-ventana.ts): si al plan del proveedor no le queda sitio para este turno, lo hace
      // otro proveedor en esta misma tarea y esta misma copia; o, si con eso cabe, se suelta la conversación sin cambiar de
      // proveedor. Tampoco en una corrección en caliente.
      const ventana = correccion ? null : await this.relevoPorVentana(r)
      if (r.descartada || this.cerrado || parada()) return
      const cambio = ventana?.accion === 'cambiar' ? ventana : null
      if (cambio) { this.cambiarDeProveedor(r, cambio.a); sinContar = { tipo: 'relevo-proveedor', de: cambio.de, a: cambio.como, texto: cambio.texto } }
      const enFrio = r.subidaEnFrio   // solo lo pone tomarSubida, justo antes de este turno
      r.subidaEnFrio = undefined
      const porContexto = correccion || cambio ? null : this.relevoPorContexto(r)
      const relevo: { por: Motivo | 'ventana'; contexto: number; texto: string } | null = porContexto
        ? { por: porContexto.por, contexto: porContexto.contexto, texto: avisoDeRelevo(porContexto.por, porContexto.contexto, porContexto.pausaMin) }
        : ventana?.accion === 'aligerar' ? { por: 'ventana', contexto: r.contexto ?? 0, texto: ventana.texto } : null
      if (relevo || enFrio) { r.sesion?.cerrar(); r.sesion = undefined; r.contexto = undefined }
      // lo que lleva el plan antes de empezar: al acabar el turno, la diferencia es lo que gastó
      r.planAntes = this.plan ? await this.leerPlan(proveedorDe(t.motor, t.modelo, t.motorNombre).id) : undefined
      const sesionNueva = !r.sesion
      if (!r.sesion) r.sesion = await this.abrirSesionDe(r)
      if (r.descartada || this.cerrado || parada()) return
      // «ya habló» por sus eventos, no por sus turnos: un primer turno que se cayó no suma turno, y seguir tras él mandaba
      // «sigue» como si fuera el encargo
      const historia = sesionNueva ? await this.eventos(t.id) : null
      const yaHablo = historia ? historia.some((e) => e.tipo === 'usuario') : t.turnos > 0
      // Retomar: el último pedido se cortó a medias y se repite. La nota cuenta lo hablado hasta él, no él (va detrás). Si se
      // cortó antes de que el motor tuviera ningún pedido, es un primer turno normal.
      const corte = modo === 'retomar' && historia ? historia.findLastIndex((e) => e.tipo === 'usuario') : -1
      const retomada = modo === 'retomar' ? t.cortada : undefined
      if (modo === 'retomar') {
        if (corte >= 0) texto = (historia![corte] as Extract<EventoMotor, { tipo: 'usuario' }>).texto
        else { texto = t.texto; modo = 'persona' }
      }
      // la escalera decide por qué modelo empieza la tarea: en su primer turno, ya con los modelos que anuncia el motor
      const escalera = !yaHablo && modo === 'persona' ? await this.empezarEscalera(r) : null
      if (r.descartada || this.cerrado || parada()) return
      const reanudacion = sesionNueva && yaHablo ? contextoDeReanudacion({ encargo: t.texto, eventos: corte >= 0 ? historia!.slice(0, corte) : historia!, raiz: dondeTrabaja(t.copia), relevo: !!relevo,
        ...(corte >= 0 ? { aMedias: true } : {}), ...(cambio ? { de: cambio.de } : enFrio ? { de: enFrio.de, subida: true } : {}) }) : ''
      t.estado = 'trabajando'; this.cambio(r, true)
      this.arrancarVigilante()
      r.inicioTurno = this.ahora()
      // la subida ya contó por qué sigue otro modelo: lo que recibe el motor es de Esme, no tuyo
      if (modo === 'retomar') this.registrar(r, { tipo: 'retomada', por: retomada?.por ?? 'caida', texto: fraseRetomada(retomada?.por ?? 'caida') })
      else if (modo !== 'subida') this.registrar(r, { tipo: 'usuario', texto })
      if (escalera) this.registrar(r, { tipo: 'escalera', accion: 'empezar', modelo: escalera.inicio.peldano.nombre, texto: escalera.texto })
      if (relevo) this.registrar(r, { tipo: 'relevo-contexto', por: relevo.por, contexto: relevo.contexto, texto: relevo.texto })
      if (sinContar) { this.registrar(r, sinContar); sinContar = null }
      // lo que se le dice a la IA sale del genoma activo (la nota de la copia, el recibo que se le pide); las vallas, no
      const genoma = this.genomaActivo()
      // La herencia: el primer turno de la tarea empieza con lo que la mente ya sabe del encargo.
      // Solo el primero: en los turnos siguientes el motor ya lo tiene en su conversación (o la reanudación se lo da).
      let mensaje = texto
      if (!yaHablo) {
        const h = await this.heredarCon(r, texto)
        if (h) {
          this.registrar(r, eventoHerencia(h))
          mensaje = bloqueHerencia(h) + texto
        }
        // Y lo que la mente aprendió del equipo: qué motor acierta contigo y qué se rompe siempre.
        const e = await heredarEquipo(this.mente())
        if (e) mensaje = bloqueEquipo(e) + mensaje
        // La copia de una carpeta de la persona no trae sus dependencias ni sus secretos: el motor tiene que saberlo.
        if (adondeSeLleva(t.copia)) mensaje = notaCopia(genoma) + mensaje
      } else if (reanudacion) {
        // la memoria del encargo también se perdió con la conversación: se vuelve a heredar, como en el primer turno
        const h = await this.heredarCon(r, t.texto)
        if (h) this.registrar(r, eventoHerencia(h))
        mensaje = bloqueHerencia(h) + (adondeSeLleva(t.copia) ? notaCopia(genoma) : '') + reanudacion + texto
      }
      r.conContexto = !yaHablo || !!reanudacion
      // «Aprendí: …» (V1.md, paso 5): se le pide al empezar, y solo si hay mente donde guardarlo.
      if (r.conContexto && this.mente() && aprendeDeLaTarea(t)) mensaje += CIERRE_APRENDIZAJE
      // empezando por debajo del modelo de tu plan, la tarea tiene que dejar recibo: sin él no hay de qué subir
      if (escalera) mensaje += cierreComprobar(genoma)
      // Steering: una corrección que llegó antes de que el motor tuviera el mensaje viaja en este mismo mensaje.
      if (r.correccion !== undefined) { mensaje = `${mensaje}\n\n${textoCorreccion(r.correccion, false)}`; r.correccion = undefined }
      // Cada turno mira lo que el motor diga EN ESTE turno: el texto del anterior no mancha este.
      r.textoUltimo = ''; r.denegados = []
      const pruebaAntes = t.comprobacion?.prueba
      r.enTurno = true
      const motivo = await this.preguntar(r, mensaje).finally(() => { r.enTurno = false })
      const ms = this.ahora() - r.inicioTurno
      t.trabajoMs = (t.trabajoMs ?? 0) + Math.max(0, ms)
      const plan = await this.gastoDelTurno(r)
      if (r.descartada || this.cerrado) return
      this.registrar(r, { tipo: 'fin', motivo, ms, tokens: this.tokensDelTurno(r), ...(plan ? { plan } : {}) })
      const cambios = await this.copias.cambios(t.copia).catch(() => null)
      t.cambios = cambios
      t.turnos++; t.fin = this.ahora()
      if (t.consejo && t.consejo.estado !== 'revisando') t.consejo = undefined   // diff nuevo: el veredicto viejo ya no vale
      // El punto del turno: el estado de la copia tal como quedó. Deshacer un turno, no la tarea.
      await this.punto(r, t.turnos)
      // La negativa, con palabras o por el motivo del ACP: no es un éxito (el motor pudo y no quiso) ni «lista».
      const negado = motivo === 'refusal' || (motivo === 'end_turn' && esNegativaTexto(r.textoUltimo))
      // El límite dicho con palabras («You've hit your limit · resets 5pm») tampoco es «lista»: es el error que el
      // adaptador no lanzó, y el relevo sigue con otro motor igual que si lo hubiera lanzado (B-13).
      const sinSalida = !negado && motivo === 'end_turn' ? sinSalidaEnTexto(r.textoUltimo) : null
      if (sinSalida) {
        t.estado = 'error'; t.error = sinSalida
        if (!r.cancelado) void this.relevoAutomatico(r, sinSalida)
        this.registrar(r, { tipo: 'fallo', mensaje: t.error })
        r.sesion?.cerrar(); r.sesion = undefined
        void this.aprenderEquipo()
      } else if (negado) {
        t.estado = 'error'
        t.error = motivo === 'refusal' ? `${t.motorNombre} se negó a hacer la tarea` : `${t.motorNombre} se negó a hacerlo`
        this.registrar(r, { tipo: 'fallo', mensaje: t.error })
        r.sesion?.cerrar(); r.sesion = undefined
        void this.aprenderEquipo()   // lo que se niega también es una lección para el equipo
      } else if (motivo === 'end_turn' && r.denegados?.length) {
        // Le dijiste que no a algo y el motor acabó el turno: no terminó lo que se le pidió, y «lista» mentiría. Tampoco
        // es un fallo del motor (fallos.ts no lo cuenta) y la sesión sigue viva: contestarle continúa la misma conversación.
        t.estado = 'error'; t.error = noTermino(r.denegados)
        this.registrar(r, { tipo: 'fallo', mensaje: t.error })
      } else {
        // Lo que el recibo del motor no sabe (cortó la salida, o tocó ficheros después), Esme lo comprueba ella misma en la
        // copia, con la tarea aún trabajando: así la escalera y tú leéis un código de salida, no lo que el motor enseñó.
        if (motivo === 'end_turn' && !r.cancelado) await this.recomprobar(r)
        if (r.descartada || this.cerrado) return
        // Cortado por una corrección: sigue trabajando (el bucle de ejecutar la encadena), no «parada».
        t.estado = motivo === 'cancelled' ? (r.correccion !== undefined ? 'trabajando' : 'parada') : 'lista'
        // el recibo de lo que acaba: con la comprobación fallada en un peldaño de la escalera, sigue el de arriba (y la
        // tarea no se da por lista); si tú corregiste mientras tanto, va antes tu corrección
        if (t.estado === 'lista') {
          this.cerrarRecibo(r, pruebaAntes, cambios)
          if (r.subida && r.correccion === undefined && !r.cancelado) t.estado = 'trabajando'
          else r.subida = undefined
        }
        // Lo que contestó: lo último que dijo tras su última herramienta. Un turno mudo no enseña lo de antes como si fuera nuevo.
        // Hoy enseña la respuesta sin la línea «Aprendí:»: lo aprendido sale aparte, con su Deshacer.
        if (t.estado === 'lista') t.respuesta = quitarAprendizaje(r.textoUltimo ?? '').trim().slice(0, MAX_RESPUESTA) || undefined
        if (t.estado === 'lista' && aprendeDeLaTarea(t)) void this.aprender(r, r.textoUltimo ?? '')
      }
      this.anotarTurno(r)
      this.anotarResultado(r)
    } catch (e) {
      if (r.descartada || this.cerrado) return
      const crudo = e instanceof Error ? e.message : String(e)
      t.estado = 'error'; t.error = this.conLaJaula(crudo, t); t.fin = this.ahora()
      if (motorSinSalida(crudo) && !r.cancelado) void this.relevoAutomatico(r, crudo)
      if (sinContar) this.registrar(r, sinContar)
      this.registrar(r, { tipo: 'fallo', mensaje: t.error })
      this.anotarTurno(r)
      this.anotarResultado(r)
      // Lo que se rompe también es una lección: la mente se lo apunta para el siguiente encargo.
      void this.aprenderEquipo()
      r.sesion?.cerrar(); r.sesion = undefined
    }
    r.resolverPermiso = undefined; t.permiso = null
    this.cambio(r, true)
  }

  // Los proveedores gratis limitan las peticiones a la vez: ante un límite, primero se pasa a otro modelo gratis del mismo
  // motor (sin esperar); si no quedan, se reintenta con espera creciente. Lo mismo con lo temporal (la red o el
  // proveedor se caen un rato) y con la sesión del motor que se cierra: se reintenta, y si la sesión está muerta se abre otra.
  // Todo se cuenta en la línea de tiempo. Lo que necesita al creador (entrar en su cuenta) no se reintenta: no se arregla.
  private async preguntar(r: Registro, texto: string): Promise<string> {
    const probados = new Set<string>()
    for (let intento = 0; ; ) {
      try { return await r.sesion!.preguntar(texto) } catch (e) {
        const motivo = e instanceof Error ? e.message : String(e)
        // Sin salida con este motor (su cuenta se agotó o pide que entres): otro modelo de la MISMA cuenta no lo arregla.
        // Si lo agotado es una cuenta y el motor tiene otra (tu OpenRouter en OpenCode), se sigue con un gratis de ese otro
        // proveedor; si no, sale y el relevo automático decide si sigue otro motor (ejecutar → relevoAutomatico).
        if (motorSinSalida(motivo)) {
          const actual = r.tarea.opciones?.find((o) => o.id === 'model')?.actual
          if (actual) probados.add(actual)
          const otra = cuotaAgotada(motivo) && !r.cancelado && !r.descartada && !this.cerrado ? gratisDeOtroProveedor(r.tarea.opciones, probados) : null
          if (!otra) throw e
          await r.sesion!.configurar('model', otra).catch(() => {})
          probados.add(otra)
          this.registrar(r, { tipo: 'reintento', ms: 0, motivo: `${motivo} · sigo con otra cuenta: ${otra}` })
          this.cambio(r, true)
          continue
        }
        const limite = limiteDeRitmo(motivo)
        const muerta = sesionMuerta(motivo)
        const temporal = esTemporal(motivo) || (errorDelProveedor(motivo) && intento < 1)
        if (limite && !r.cancelado && !r.descartada && !this.cerrado) {
          const actual = r.tarea.opciones?.find((o) => o.id === 'model')?.actual
          if (actual) probados.add(actual)
          const otro = probados.size <= 5 ? otroModeloGratis(r.tarea.opciones, probados) : null
          if (otro) {
            await r.sesion!.configurar('model', otro).catch(() => {})
            probados.add(otro)
            this.registrar(r, { tipo: 'reintento', ms: 0, motivo: `${motivo} · paso a ${otro}` })
            this.cambio(r, true)
            continue
          }
        }
        if ((!limite && !temporal && !muerta) || intento >= this.esperas.length || r.cancelado || r.descartada || this.cerrado) throw e
        const ms = this.esperas[intento++]
        this.registrar(r, { tipo: 'reintento', ms, motivo: muerta ? `${motivo} · abro sesión nueva` : motivo })
        this.cambio(r, true)
        const fin = Date.now() + ms
        while (Date.now() < fin && !r.cancelado && !r.descartada && !this.cerrado) await new Promise((ok) => setTimeout(ok, Math.min(250, fin - Date.now())))
        if (r.cancelado) return 'cancelled'
        if (muerta) {
          // la sesión está cerrada: se abre otra y se sigue por donde iba. La nueva no tiene la conversación: si este
          // mensaje no lleva ya el encargo, se le pone delante lo hablado hasta este turno (B-61).
          r.sesion?.cerrar(); r.sesion = undefined
          r.sesion = await this.abrirSesionDe(r)
          if (!r.conContexto) {
            const eventos = await this.eventos(r.tarea.id)
            const corte = eventos.findLastIndex((e) => e.tipo === 'usuario')
            texto = contextoDeReanudacion({ encargo: r.tarea.texto, eventos: corte >= 0 ? eventos.slice(0, corte) : eventos, aMedias: true }) + texto
            r.conContexto = true
          }
        }
      }
    }
  }

  /** La mente para el motor de esta tarea, con la tarea y la IA en las cabeceras: lo que guarde por su cuenta con `remember`
   *  dice de qué tarea es y quién lo escribió (daimon/gate.py, `fuente_mcp`), como su «Aprendí: …» (V1: procedencia). */
  private mcpDe(t: Tarea, motor: MotorElegido): Mcp | undefined {
    const m = this.mcp()
    return m ? { ...m, cabeceras: { ...m.cabeceras, 'X-Esme-Tarea': t.id, 'X-Esme-Motor': motor.id } } : undefined
  }

  /** Abre la sesión del motor de una tarea (la primera vez y cuando la anterior se muere). */
  private async abrirSesionDe(r: Registro): Promise<SesionMotor> {
    const t = r.tarea
    // una sesión nueva puede traer su contador de cero: si baja, ha vuelto a empezar, no ha cambiado de idioma (uso.ts)
    if (r.usoMotor) r.usoMotor = { ...r.usoMotor, reabierta: true }
    const motor = r.motor!
    const permitidas = declaradas(r.config?.credenciales)
    const jaula = enjaular({ ...this.entorno(), ...motor.env }, [...Object.keys(motor.env ?? {}), ...permitidas])
    t.credenciales = { vistas: jaula.vistas, ocultas: jaula.ocultas }
    // la mochila del genoma activo viaja solo si no es la de la base: así un motor que no la entiende no ve nada nuevo
    const { herramientas: { deTrabajo: herramientas }, propio } = this.genomaActivo()
    const otras = herramientas !== GENOMA_BASE.herramientas.deTrabajo && herramientas.join(',') !== GENOMA_BASE.herramientas.deTrabajo.join(',')
    const otroPropio = propio !== GENOMA_BASE.propio && canonico(propio) !== canonico(GENOMA_BASE.propio)
    return this.abrirSesion({ comando: motor.comando, args: motor.args, cwd: dondeTrabaja(t.copia!), env: motor.env, permitidas, ...(motor.entrarCon ? { entrarCon: motor.entrarCon } : {}), mcp: this.mcpDe(t, motor), masMcp: this.masMcp(), config: sinRelevo(r.config),
      ...(otras ? { herramientas } : {}), ...(otroPropio ? { propio } : {}), alEvento: (e) => this.alEvento(r, e), alPedirPermiso: (p) => this.alPedirPermiso(r, p) })
  }

  private alPedirPermiso(r: Registro, p: Permiso): Promise<string | 'cancelar'> {
    if (r.cancelado) return Promise.resolve('cancelar')
    // la organización manda antes que el modo de acceso: lo vetado se niega sin preguntar y lo suyo se pregunta siempre
    const org = this.empresa.permiso?.(p.clase, r.tarea.id) ?? null
    if (org === 'negar') {
      const no = p.opciones.find((o) => o.tipo.startsWith('reject'))?.id ?? 'cancelar'
      this.registrar(r, { tipo: 'permiso', titulo: p.titulo, ...(p.clase ? { clase: p.clase } : {}), concedido: false, ms: 0 })
      ;(r.denegados ??= []).push(p.titulo)
      return Promise.resolve(no)
    }
    // lo que el modo de acceso de la tarea permite se aprueba solo, y queda anotado en su historia
    const auto = org === 'preguntar' ? null : autoRespuesta(r.tarea.acceso ?? 'preguntar', p.clase, p.opciones)
    if (auto) { this.registrar(r, { tipo: 'aprobado', titulo: p.titulo, ...(p.clase ? { clase: p.clase } : {}) }); return Promise.resolve(auto) }
    this.responder(r.tarea.id, 'cancelar')   // si había otro pendiente, se cancela
    // solo lo que se te pregunta a ti: lo que aprobó el modo de acceso o negó la organización no es una decisión tuya
    r.instintoId = this.instinto?.alPedir(p, { ...(r.tarea.copia ? { raiz: dondeTrabaja(r.tarea.copia) } : {}), encargo: r.tarea.titulo }) ?? undefined
    return new Promise((resolver) => {
      r.resolverPermiso = resolver
      r.tarea.permiso = p; r.tarea.estado = 'esperando'; r.permisoDesde = this.ahora()
      this.cambio(r, true)
    })
  }

  private alEvento(r: Registro, e: EventoMotor): void {
    if (r.descartada || this.cerrado) return
    const t = r.tarea
    if (e.tipo === 'opciones') {
      t.opciones = e.opciones
      if (r.config.relevo !== undefined || t.uso.cacheLectura !== undefined) this.ofrecerRelevo(r)   // la opción es del Taller: el motor no la trae
      if (r.config.proveedor !== undefined || r.conPlan) this.ofrecerProveedor(r)
      this.ofrecerEscalera(r)
      const m = e.opciones.find((x) => x.id === 'model')
      t.modelo = m ? (m.valores.find((v) => v.id === m.actual)?.nombre ?? m.actual) : null
      this.registrar(r, e); this.cambio(r, true)
      return
    }
    this.actividad(r)
    if (t.turnos === 0 && t.primeraRespuestaMs === undefined) t.primeraRespuestaMs = Math.max(0, this.ahora() - r.inicioTurno)
    if (e.tipo === 'texto') r.textoUltimo = (r.textoUltimo ?? '') + e.texto
    // lo que interrumpe el mensaje (pensar, herramienta, plan) corta: lo que manda es lo ÚLTIMO que dijo
    else if (e.tipo === 'pensamiento' || e.tipo === 'herramienta' || e.tipo === 'plan') r.textoUltimo = ''
    if (e.tipo === 'herramienta') {
      r.ids.add(e.id); t.herramientas = Math.max(t.herramientas, r.ids.size)
      // lo que la consola va demostrando: de aquí sale el recibo del turno
      t.comprobacion = pasoComprobacion(t.comprobacion ?? SIN_COMPROBAR, e)
    }
    else if (e.tipo === 'uso') {
      // El motor manda el acumulado de su sesión o solo el turno; si no dice cuál, se adivina (uso.ts). Del
      // acumulado cuenta la diferencia con lo ya informado. Y si esa diferencia es más grande que la ventana del modelo, el contador
      // venía de otro sitio (el motor reparte su acumulado, o la app se reinició): ese salto no es
      // de este turno y no se cuenta. (Medido: el 84,6 % de los tokens que la app anotaba venía de
      // saltos imposibles. Ver app/src/main/taller/uso.ts y scripts/banco_memoria.py.)
      const d = deltaDeUso({ entrada: e.entrada, salida: e.salida, pensamiento: e.pensamiento ?? 0,
        ...(e.cacheLectura != null ? { cacheLectura: e.cacheLectura } : {}), ...(e.cacheEscritura != null ? { cacheEscritura: e.cacheEscritura } : {}) }, r.usoMotor, t.uso.contextoTotal ?? 0, e.modo)
      // la base solo vale si es lo primero que la tarea gasta: después, la primera llamada ya lleva conversación
      const estrena = t.uso.entrada + t.uso.salida + (t.uso.cacheLectura ?? 0) + (t.uso.cacheEscritura ?? 0) === 0
      r.usoMotor = d.estado
      t.uso.entrada += d.delta.entrada
      t.uso.salida += d.delta.salida
      t.uso.pensamiento += d.delta.pensamiento
      // lo releído y lo escrito en la caché, solo si el motor lo cuenta: es lo que dice adónde se fue la tarea
      if (d.delta.cacheLectura !== undefined) t.uso.cacheLectura = (t.uso.cacheLectura ?? 0) + d.delta.cacheLectura
      if (d.delta.cacheEscritura !== undefined) t.uso.cacheEscritura = (t.uso.cacheEscritura ?? 0) + d.delta.cacheEscritura
      if (e.llamadas) t.uso.llamadas = (t.uso.llamadas ?? 0) + e.llamadas
      if (e.base && estrena && t.uso.base === undefined) t.uso.base = e.base
      // para el relevo por contexto: lo que pesa ahora la conversación y cuándo se supo
      if (e.contexto) r.contexto = e.contexto
      if (e.cacheMin) r.cacheMin = e.cacheMin
      r.usoEn = this.ahora()
      // en cuanto el motor dice cuánto relee, el relevo puede actuar: la persona ve la opción y puede apagarlo
      if (t.uso.cacheLectura !== undefined && !t.opciones?.some((o) => o.id === OPCION_RELEVO.id)) this.ofrecerRelevo(r)
    }
    else if (e.tipo === 'contexto') { t.uso.contextoUsado = e.usado; t.uso.contextoTotal = e.total; t.uso.coste = e.coste ?? t.uso.coste; r.contexto = e.usado; r.usoEn = this.ahora() }
    this.registrar(r, e)
    this.cambio(r, false)
  }

  // Guarda el evento en memoria y en el .jsonl, y lo emite.
  /** Le cuenta un hecho a la prueba. Nunca rompe la tarea: el registro es un extra. */
  private hecho(h: HechoTaller): void {
    try { this.alHecho?.(h) } catch { /* el registro no manda */ }
  }

  private registrar(r: Registro, e: EventoMotor): void {
    if (r.descartada || this.cerrado) return
    if (e.tipo === 'fallo') this.hecho({ tipo: 'fallo', tarea: r.tarea.id, motor: r.tarea.motor, clase: claseDeFallo(e.mensaje) })
    // La hora: sin ella no se sabe en qué se fue el tiempo. Los trozos de texto y pensamiento, solo con un latido.
    const ahora = this.ahora()
    const trozo = e.tipo === 'texto' || e.tipo === 'pensamiento'
    if (!trozo || r.ultimaHora === undefined || ahora - r.ultimaHora >= LATIDO_MS) { e = { ...e, ts: ahora } as EventoGuardado; r.ultimaHora = ahora }
    r.eventos.push(e)
    if (r.eventos.length > MAX_EVENTOS) { r.eventos.shift(); r.parcial = true }
    r.total ??= this.contarEventos(r.tarea.id)
    this.anotarEvento(r.tarea.id, e)
    this.emitir('evento', { id: r.tarea.id, n: r.total++, evento: e })
  }

  // Reparte los eventos por cubos de reloj de 1,5 s: el último es el actual.
  private actividad(r: Registro): void {
    const actual = Math.floor(this.ahora() / MS_CUBO)
    const a = r.tarea.actividad
    const saltos = Math.min(Math.max(actual - r.cubo, 0), CUBOS)
    for (let i = 0; i < saltos; i++) { a.shift(); a.push(0) }
    r.cubo = Math.max(actual, r.cubo)
    r.tarea.actividadMs = (r.cubo + 1) * MS_CUBO
    a[CUBOS - 1]++
  }

  private contarEventos(id: string): number {
    try { return readFileSync(this.archivoEventos(id), 'utf8').split('\n').filter(Boolean).length } catch { return 0 }
  }

  private anotarEvento(id: string, e: EventoMotor): void {
    try { mkdirSync(this.dir, { recursive: true }); appendFileSync(this.archivoEventos(id), JSON.stringify(e) + '\n') } catch { /* el disco no debe parar la tarea */ }
  }

  // Emite `cambio` al instante o, como mucho, cada 250 ms por tarea con un disparo final.
  private cambio(r: Registro, inmediato: boolean): void {
    if (this.cerrado || r.descartada) return
    this.guardarPronto()
    const ahora = Date.now()
    const falta = MS_CAMBIO - (ahora - r.ultimoEmitido)
    if (inmediato || falta <= 0) { this.emitirCambio(r); return }
    if (!r.temporizador) r.temporizador = setTimeout(() => this.emitirCambio(r), falta)
  }

  private emitirCambio(r: Registro): void {
    if (r.temporizador) { clearTimeout(r.temporizador); r.temporizador = undefined }
    if (this.cerrado || r.descartada) return
    r.ultimoEmitido = Date.now()
    this.emitir('cambio', instantanea(r.tarea))
  }

  private guardarPronto(): void {
    if (this.cerrado || this.guardado) return
    this.guardado = setTimeout(() => { this.guardado = undefined; this.escribirTareas() }, MS_GUARDADO)
  }

  private escribirTareas(): void {
    try {
      mkdirSync(this.dir, { recursive: true })
      const destino = join(this.dir, 'tareas.json')
      writeFileSync(destino + '.tmp', JSON.stringify([...this.registros.values()].map((r) => r.tarea)))
      // el guardado anterior se queda al lado: si tareas.json acabara ilegible, de ahí se recuperan las tareas (B-60)
      try { copyFileSync(destino, join(this.dir, 'tareas.anterior.json')) } catch { /* la primera vez no hay */ }
      renameSync(destino + '.tmp', destino)
    } catch (e) { console.error('[taller] no se guardó tareas.json:', e instanceof Error ? e.message : e) }
  }
}

/** Qué tareas aprenden: las tuyas. El consejo, las arenas y los oficios de un flujo no: su respuesta se lee tal cual. */
const aprendeDeLaTarea = (t: Tarea): boolean => !t.arena && !t.rol && !(t.etiquetas ?? []).includes('consejo')
