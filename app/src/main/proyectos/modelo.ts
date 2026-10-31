// Proyectos: el modelo. Un proyecto es un objetivo con su coordinadora (la que conversa contigo y reparte el
// trabajo), sus hilos (cada uno, un agente trabajando en paralelo con su motor, en tu PC o en otra máquina), su
// memoria compartida, sus decisiones y su biblioteca de resultados. Spec: docs/superpowers/specs/2026-10-31-proyectos.md.
//
// El proyecto ES su registro: un eventos.jsonl al que solo se añade (registro.ts), con el mismo sobre que el
// contrato de sesiones del kit (estandar/sesion.spec.yaml: n, época, aparato, hora y la huella de lo anterior).
// El estado no se guarda: sale de leer el registro (reductor.ts). Así cualquier aparato que tenga una copia
// enseña el mismo proyecto, y mudarlo a otra máquina es cambiar de dueño, no copiar estado.
// Sin dependencias de Node: la usan el proceso principal y la ventana.

/** Quién hizo algo. `hilo` lleva el id del hilo; `persona`, su nombre si lo hay (el modo equipo). */
export type Autor = { tipo: 'persona' | 'coordinadora' | 'hilo' | 'esme'; id?: string; nombre?: string }

/** El estado de un hilo, contado como lo entiende quien lo mira, no como lo lleva el motor:
 *  - en-cola: espera a que acaben los hilos de los que depende, o a que haya hueco (el cupo);
 *  - trabajando: su agente está en marcha;
 *  - te-espera: necesita algo tuyo (un permiso, una respuesta);
 *  - para-revisar: el agente acabó y hay algo que mirar (cambios sin traer a casa, una prueba sin pasar);
 *  - hecho: entregado (los cambios se trajeron, o no había nada que traer);
 *  - fallido: no se pudo, con su motivo (y ningún motor de relevo pudo seguir);
 *  - parado: lo paraste tú o la coordinadora. */
export type EstadoHilo = 'en-cola' | 'trabajando' | 'te-espera' | 'para-revisar' | 'hecho' | 'fallido' | 'parado'
export const ESTADOS_HILO: readonly EstadoHilo[] = ['en-cola', 'trabajando', 'te-espera', 'para-revisar', 'hecho', 'fallido', 'parado']
/** Los que ocupan sitio en el cupo: su agente está vivo. */
export const VIVOS: readonly EstadoHilo[] = ['trabajando', 'te-espera']
/** Los que ya no van a moverse solos. */
export const QUIETOS: readonly EstadoHilo[] = ['hecho', 'fallido', 'parado']
/** Los que ya acabaron su trabajo: los hilos que dependen de ellos pueden empezar. Si aún no se trajo a casa
 *  (para-revisar), el que depende empieza con ese trabajo dentro de su copia (el testigo, como en el parlamento del
 *  Taller): una cadena de hilos no se para a esperar a que revises cada eslabón. */
export const LISTOS: readonly EstadoHilo[] = ['hecho', 'para-revisar']

/** Un paso de la lista que ves de cada hilo. Sale del plan que el propio motor cuenta por ACP (Claude Code, Gemini,
 *  Qwen… mandan su lista de tareas) o de lo que el hilo apunta él mismo. */
export type Paso = { texto: string; estado: 'hecho' | 'en-curso' | 'pendiente' }

/** Lo que un hilo entrega: un fichero, un enlace, un commit, una rama o una PR. */
export type Resultado = { tipo: 'fichero' | 'enlace' | 'commit' | 'rama' | 'pr'; ref: string; titulo?: string; hilo?: string; ts: number }

export type Uso = { entrada: number; salida: number; coste: number }

export type Hilo = {
  id: string
  titulo: string          // empieza por el verbo del objetivo: «Arreglar el botón de exportar en Safari»
  encargo: string         // lo que se le pide al agente, entero
  dependeDe: string[]     // los hilos que tienen que estar hechos antes de que este arranque
  zonas: string[]         // las rutas que va a tocar (globs): dos hilos con zonas que se pisan no corren a la vez
  motor?: string          // el motor elegido; sin él, lo elige Esme (lo gratis primero, la curva del Taller)
  ejecutor: string        // dónde corre: 'pc' (tu PC, por defecto) o el id de otra máquina tuya (el 101, un VPS…)
  estado: EstadoHilo
  motivo?: string         // por qué está así (el error, quién lo paró, qué espera)
  tareas: string[]        // las tareas del Taller que lo llevan, en orden: la última es la viva (un relevo añade otra)
  lleva: string[]         // los hilos cuyo trabajo empezó dentro de su copia (el testigo): traerlo a casa los trae a ellos
  checklist: Paso[]
  ficheros: string[]      // los que ha tocado de verdad (de los cambios de su copia)
  resultados: Resultado[]
  uso: Uso
  usoTareas: Record<string, Uso>   // la última cuenta de cada tarea del Taller (uso ya las incluye)
  creado: number
  actualizado: number
  por: Autor              // quién lo creó
}

/** Lo que una opción hace cuando se elige: pararlo, volver a ponerlo en cola, ajustar el proyecto o anotar algo. Así una
 *  decisión no depende de que alguien se acuerde de hacer lo que prometía su opción: elegirla ya lo hace. */
export type Efecto =
  | { tipo: 'hilo-estado'; hilo: string; estado: 'parado' | 'en-cola'; motivo?: string }
  | { tipo: 'ajuste'; cambios: Partial<Pick<Proyecto, 'cupo' | 'presupuesto' | 'autonomia' | 'estado' | 'reglas'>> }
  | { tipo: 'nota'; tema: string; texto: string }
export type Opcion = { etiqueta: string; consecuencia: string; efectos?: Efecto[] }
/** Una pregunta con opciones, una de ellas recomendada. Mientras está abierta, el trabajo sigue por la recomendada
 *  salvo que lo que viene no tenga vuelta atrás (entonces el hilo se queda esperando: `bloquea`). */
export type Decision = {
  id: string; pregunta: string; opciones: Opcion[]; recomendada: number; motivo?: string
  hilo?: string; bloquea: boolean; por: Autor; ts: number
  estado: 'abierta' | 'elegida' | 'retirada'; elegida?: number; quien?: Autor; cuando?: number
}

/** La memoria del proyecto: una nota por tema (no una por dato), con su versión y quién la escribió. Escribir otra vez
 *  el mismo tema crea la versión siguiente; la anterior queda en el registro (nada se pisa en silencio). */
export type Nota = { tema: string; texto: string; version: number; autor: Autor; ts: number }

/** A quién va un mensaje: al proyecto (la conversación con la coordinadora) o a un hilo. */
export type Destino = { proyecto: true } | { hilo: string }
export type Mensaje = { id: string; por: Autor; a: Destino; texto: string; ts: number; respondeA?: string }

/** Cuánto decide sola la coordinadora:
 *  - pregunta: te enseña el plan y espera tu sí antes de lanzar nada;
 *  - equilibrio: lanza lo que tiene vuelta atrás y pregunta lo que no (por defecto);
 *  - manos-libres: decide todo lo reversible sin preguntar y te cuenta; lo irreversible siempre pregunta. */
export type Autonomia = 'pregunta' | 'equilibrio' | 'manos-libres'
export const AUTONOMIAS: readonly Autonomia[] = ['pregunta', 'equilibrio', 'manos-libres']

export type EstadoProyectoGlobal = 'activo' | 'pausado' | 'hecho' | 'archivado'

export type Proyecto = {
  id: string
  nombre: string
  objetivo: string
  reglas: string[]        // las reglas de siempre de este proyecto (las del creador ganan a las de la plantilla)
  carpetas: string[]      // dónde trabaja: repos o carpetas
  autonomia: Autonomia
  cupo: number            // cuántos hilos trabajan a la vez como mucho
  presupuesto?: { tope: number; moneda: string }   // al llegar al tope no se lanza nada nuevo sin preguntarte
  plantilla?: string      // de qué plantilla salió (id@versión)
  coordinadora?: { motor?: string; modelo?: string }
  estado: EstadoProyectoGlobal
  creado: number
}

/** Lo que viaja en el registro. Cada evento lleva, además, el sobre del contrato de sesiones (registro.ts), y por eso
 *  quien hizo algo va en `por`: `de`, `n`, `epoca` y `ant` son del sobre (`de` es el aparato que escribió la línea).
 *  Un tipo que no se conoce se conserva y no se aplica: un aparato viejo no rompe un registro nuevo. */
export type EventoProyecto =
  | { tipo: 'proyecto'; id: string; nombre: string; objetivo: string; reglas?: string[]; carpetas?: string[]; autonomia?: Autonomia; cupo?: number; presupuesto?: { tope: number; moneda: string }; plantilla?: string; coordinadora?: { motor?: string; modelo?: string }; por: Autor }
  | { tipo: 'ajuste'; cambios: Partial<Pick<Proyecto, 'nombre' | 'objetivo' | 'reglas' | 'carpetas' | 'autonomia' | 'cupo' | 'presupuesto' | 'coordinadora' | 'estado'>>; por: Autor }
  | { tipo: 'hilo'; id: string; titulo: string; encargo: string; dependeDe?: string[]; zonas?: string[]; motor?: string; ejecutor?: string; por: Autor }
  | { tipo: 'hilo-estado'; hilo: string; estado: EstadoHilo; motivo?: string }
  | { tipo: 'hilo-tarea'; hilo: string; tarea: string }
  | { tipo: 'testigo'; hilo: string; desde: string[] }
  | { tipo: 'checklist'; hilo: string; pasos: Paso[] }
  | { tipo: 'ficheros'; hilo: string; rutas: string[] }
  | { tipo: 'resultado'; hilo?: string; resultado: Omit<Resultado, 'ts' | 'hilo'> }
  // con `tarea`, es la cuenta entera de esa tarea del Taller hasta ahora (la última manda: repetirla no suma dos veces,
  // y el director puede volver a contarla tras reiniciarse); sin `tarea`, se suma. Sin `hilo`, es de la coordinadora
  | { tipo: 'uso'; hilo?: string; tarea?: string; entrada: number; salida: number; coste?: number }
  | { tipo: 'mensaje'; id: string; por: Autor; a: Destino; texto: string; respondeA?: string }
  | { tipo: 'decision'; id: string; pregunta: string; opciones: Opcion[]; recomendada: number; motivo?: string; hilo?: string; bloquea?: boolean; por: Autor }
  | { tipo: 'decidido'; decision: string; elegida?: number; quien: Autor }
  | { tipo: 'nota'; tema: string; texto: string; autor: Autor }

export type TipoEvento = EventoProyecto['tipo']
export const TIPOS_EVENTO: readonly TipoEvento[] = ['proyecto', 'ajuste', 'hilo', 'hilo-estado', 'hilo-tarea', 'testigo', 'checklist', 'ficheros', 'resultado', 'uso', 'mensaje', 'decision', 'decidido', 'nota']

/** Un evento tal como sale del registro: con su número y su hora (del sobre). */
export type EventoLeido = EventoProyecto & { n: number; ts: number }

/** El proyecto reproducido: lo que se enseña. */
export type EstadoProyecto = {
  proyecto: Proyecto
  hilos: Record<string, Hilo>
  orden: string[]                       // los hilos en el orden en que se crearon
  mensajes: Mensaje[]
  decisiones: Record<string, Decision>
  memoria: Record<string, Nota>         // la última versión de cada tema
  resultados: Resultado[]               // la biblioteca: lo que entregó cada hilo y el proyecto entero
  uso: Uso                              // todo lo gastado: los hilos y la coordinadora
  ultimo: number                        // la hora del último evento
  ignorados: number                     // eventos que no se aplicaron (tipo desconocido, hilo que no existe, valor fuera de rango)
}
