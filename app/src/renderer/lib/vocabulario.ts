// El glosario de Esme: cada palabra que nombra algo en la ventana, en un solo sitio y en los dos idiomas.
// Decidido con operador el 9-nov (https://example.invalid/doc): una palabra por concepto en toda la app;
// en los botones, la que la gente ya conoce de ChatGPT, Claude o Cursor; lo poético, solo para la marca. Los nombres de
// dentro (Taller, Faro, Tálamo, Lente, Espejo, Forja, Oficio, las vistas `esme.*` del kit) siguen en el código: nadie los ve.
// La prueba (vocabulario.test.ts) falla si un texto visible vuelve a decir una palabra vieja (scripts/textos-visibles.mjs).
// Una sola voz: Esme habla en primera persona solo donde es ella quien habla (la muesca, la conversación, la voz, la
// bienvenida y lo que cuenta en la línea de una tarea); el resto de la ventana habla de ella en tercera persona y a ti de tú.
// Y el humor de la muesca espera a que la conozcas (una semana desde el primer uso: v1/gestos-esme.ts).
import { useEffect, useState } from 'react'

export type Idioma = 'es' | 'en'
type Entrada = Readonly<Record<Idioma, string>>

export const GLOSARIO = {
  // la barra
  inicio: { es: 'Inicio', en: 'Home' },
  proyectos: { es: 'Proyectos', en: 'Projects' },
  tareas: { es: 'Tareas', en: 'Tasks' },
  memoria: { es: 'Memoria', en: 'Memory' },
  terminal: { es: 'Terminal', en: 'Terminal' },
  extensiones: { es: 'Extensiones', en: 'Extensions' },
  ajustes: { es: 'Ajustes', en: 'Settings' },
  personalizarEspacio: { es: 'Personalizar este espacio', en: 'Customize this space' },
  pendiente: { es: 'Pendiente', en: 'Pending' },
  // las cosas
  tarea: { es: 'tarea', en: 'task' },
  tareasMinuscula: { es: 'tareas', en: 'tasks' },
  espacio: { es: 'espacio', en: 'space' },
  ia: { es: 'IA', en: 'AI' },
  tusIAs: { es: 'Tus IAs', en: 'Your AIs' },
  tusAgentes: { es: 'Tus agentes', en: 'Your agents' },
  recuerdos: { es: 'recuerdos', en: 'memories' },
  pizarra: { es: 'Pizarra', en: 'Board' },
  atajos: { es: 'Atajos', en: 'Shortcuts' },
  programadas: { es: 'Programadas', en: 'Scheduled' },
  papel: { es: 'Papel', en: 'Role' },
  // los botones
  empezar: { es: 'Empezar', en: 'Start' },
  aplicarATuCarpeta: { es: 'Aplicar a tu carpeta', en: 'Apply to your folder' },
  reintentarConOtraIA: { es: 'Reintentar con otra IA', en: 'Retry with another AI' },
  comparar: { es: 'Comparar', en: 'Compare' },
  pedirRevision: { es: 'Pedir revisión', en: 'Ask for a review' },
  porPasos: { es: 'Por pasos', en: 'Step by step' },
  crearHerramienta: { es: 'Crear una herramienta', en: 'Build a tool' },
  anadirAMemoria: { es: 'Añadir a la memoria', en: 'Add to memory' },
  // los estados de una tarea: una sola lista en toda la app
  teNecesita: { es: 'Te necesita', en: 'Needs you' },
  trabajando: { es: 'Trabajando', en: 'Working' },
  paraRevisar: { es: 'Para revisar', en: 'To review' },
  fallo: { es: 'Falló', en: 'Failed' },
  terminada: { es: 'Terminada', en: 'Done' },
  terminadasHoy: { es: 'Terminadas hoy', en: 'Done today' },
  parada: { es: 'Paradas', en: 'Stalled' },
  archivada: { es: 'Archivada', en: 'Archived' },
  // las pestañas de una tarea
  enVivo: { es: 'En vivo', en: 'Live' },
  cambios: { es: 'Cambios', en: 'Changes' },
  vistaPrevia: { es: 'Vista previa', en: 'Preview' },
  tiempoYCoste: { es: 'Tiempo y coste', en: 'Time and cost' },
  // Extensiones
  conectores: { es: 'Conectores', en: 'Connectors' },
  skills: { es: 'Skills', en: 'Skills' },
  suscripciones: { es: 'Suscripciones', en: 'Subscriptions' },
  espacios: { es: 'Espacios', en: 'Spaces' },
  disenos: { es: 'Diseños', en: 'Designs' },
  peticiones: { es: 'Peticiones', en: 'Requests' },
  modulos: { es: 'Módulos', en: 'Modules' },
  // Ajustes
  gasto: { es: 'Gasto', en: 'Spending' },
  apariencia: { es: 'Apariencia', en: 'Appearance' },
  // la cuenta con la que entras (el Faro, PR #6) y, aparte, tu plan y tu equipo (13-nov: antes era una sola, «Cuenta y equipo»)
  cuenta: { es: 'Cuenta', en: 'Account' },
  planYEquipo: { es: 'Plan y equipo', en: 'Plan and team' },
  sistema: { es: 'Sistema', en: 'System' },
  analizarPrograma: { es: 'Analizar un programa', en: 'Analyze a program' },
  // Memoria
  tusObjetivos: { es: 'Tus objetivos', en: 'Your goals' },
  resumenDelDia: { es: 'Resumen del día', en: 'Daily summary' },
  memoriaCargando: { es: 'La memoria se está cargando…', en: 'Memory is loading…' },
  memoriaSinConexion: { es: 'Memoria sin conexión', en: 'Memory offline' },
  loQueSabe: { es: 'Lo que sabe', en: 'What it knows' },
  tuOrdenador: { es: 'tu ordenador', en: 'your computer' },
} as const satisfies Record<string, Entrada>

export type Clave = keyof typeof GLOSARIO

const CLAVE_IDIOMA = 'esme:idioma'
const EVENTO = 'esme:interfaz'   // el mismo que v1/interfaz.ts (EVENTO_INTERFAZ): la ventana se repinta con él

/** El idioma elegido. El inglés aún cubre solo el glosario (la barra, las pestañas, los estados y los botones). */
export function idiomaActual(): Idioma {
  try { return globalThis.localStorage?.getItem(CLAVE_IDIOMA) === 'en' ? 'en' : 'es' } catch { return 'es' }
}
export function guardarIdioma(i: Idioma) {
  try { globalThis.localStorage?.setItem(CLAVE_IDIOMA, i) } catch { /* sin almacén: se queda en español */ }
  try { globalThis.dispatchEvent?.(new Event(EVENTO)) } catch { /* fuera de la ventana */ }
}

/** La palabra de la clave, en el idioma elegido. */
export const vocablo = (clave: Clave, idioma: Idioma = idiomaActual()): string => GLOSARIO[clave][idioma]

/** El idioma, vivo: cambia en cuanto alguien lo elige en Ajustes. */
export function useIdioma(): Idioma {
  const [idioma, setIdioma] = useState(idiomaActual)
  useEffect(() => { const f = () => setIdioma(idiomaActual()); addEventListener(EVENTO, f); return () => removeEventListener(EVENTO, f) }, [])
  return idioma
}
