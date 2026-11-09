// Las plantillas de casa de la v1 (spec 2026-10-31-esme-v1-colaboradores, §3). Cada una es un manifiesto del kit v2
// (`kind: template`, solo datos, con su `oficio`, su `caracter` y sus `recuerdos`). Desde la PR #4 del kit (rama
// claude/paquetes-equipo), todo lo que la plantilla declara es forma del kit y VIAJA entero en el manifiesto: el equipo
// vive en `caracter.equipo`, las etiquetas que pone cada orden en `tags` de su tarea, y lo sabido en `recuerdos`. El arnés
// del kit valida `manifiestoDe` de cada una. Los `recuerdos` entran en la mente solo con el sí al candado (kit v0.2.0).
import type { Oficio } from './oficio'
import type { ComandoPlantilla, TareaPlantilla } from './orden'
import type { CaracterOficio } from './caracter-oficio'
import { TAREA_SIN_FICHEROS } from './arranque-logica'

/** Un recuerdo de partida (forma del kit, `core/paquetes/recuerdos.ts`): id, texto de una línea y, si quieres, su tipo. */
export type RecuerdoPlantilla = { id: string; texto: string; tipo?: 'nota' | 'decision' | 'preferencia' }

export type PlantillaCasa = {
  schema_version: 2; id: string; version: string; kind: 'template'; name: string; description: string; author: string; license: string
  contributes: { tasks: TareaPlantilla[]; commands: ComandoPlantilla[] }   // cada tarea con sus `tags` (las que pone al encargarse)
  settings: { rumbo: string }
  success: { task: string }   // del kit: «cómo se ve que la plantilla funciona»; aquí, la primera tarea guiada de la bienvenida
  oficio: Oficio
  caracter: CaracterOficio   // letra, densidad, movimiento, sonido, vocabulario y equipo (con nombre, rol y carácter)
  recuerdos: RecuerdoPlantilla[]   // lo que la plantilla trae sabido; entra en la mente con su procedencia al aceptar el candado
}

/**
 * El manifiesto del kit de una plantilla de casa: viaja entero (oficio, carácter, recuerdos, tags) salvo `caracter.personaje`,
 * que es una extensión de la app que el kit aún no tiene (falta su clave de carácter). Si la plantilla no elige personaje,
 * devuelve la misma referencia (no toca nada); si lo elige, devuelve una copia sin esa clave. Igual que `exportarPlantilla`.
 */
export function manifiestoDe(p: PlantillaCasa): PlantillaCasa {
  if (p.caracter.personaje === undefined) return p
  const { personaje: _p, ...caracter } = p.caracter
  return { ...p, caracter }
}

/**
 * La plantilla activa, sin un solo fotograma de otra: se busca en casa + lo instalado; si es una local que el almacén
 * aún no ha cargado (asíncrono), se usa su `snap` (una copia síncrona guardada al elegirla); y solo si no hay nada, la
 * primera de casa. Así abrir con una plantilla local nunca enseña la de casa por un instante. Puro.
 */
export function resolverPlantilla(id: string, casa: PlantillaCasa[], locales: PlantillaCasa[], snap: PlantillaCasa | null): PlantillaCasa {
  const hallada = [...locales, ...casa].find((p) => p.id === id)
  if (hallada) return hallada
  if (snap && snap.id === id) return snap
  return casa[0]
}

const ID_PLANTILLA = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/
/**
 * Lee una plantilla guardada (del almacén local o de un fichero) como una `PlantillaCasa` válida, o `null`.
 * Las mismas reglas que la app: id, `kind: template`, su oficio y su carácter sin un solo error, sus tareas y
 * comandos, su `success.task`. Lo que no vale no se usa (nunca a medias). Puro; no importa `./oficio`/`./caracter-oficio`
 * aquí para no hacer un ciclo: los validadores llegan como argumento desde quien ya los tiene.
 */
export function leerPlantillaGuardada(
  x: unknown,
  valida: { oficio: (o: unknown) => { oficio: PlantillaCasa['oficio']; errores: string[] }; caracter: (c: unknown) => { caracter: CaracterOficio; errores: string[] } },
): PlantillaCasa | null {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null
  const o = x as Record<string, unknown>
  if (typeof o.id !== 'string' || !ID_PLANTILLA.test(o.id) || o.kind !== 'template' || typeof o.name !== 'string' || !o.name) return null
  const c = o.contributes as { tasks?: unknown; commands?: unknown } | undefined
  if (!c || !Array.isArray(c.tasks) || !Array.isArray(c.commands)) return null
  const of = valida.oficio(o.oficio); if (of.errores.length) return null
  const car = valida.caracter(o.caracter); if (car.errores.length) return null
  const success = o.success as { task?: unknown } | undefined
  if (!success || typeof success.task !== 'string' || !success.task.trim()) return null
  const texto = (v: unknown, d: string) => (typeof v === 'string' ? v : d)
  const recuerdos = (Array.isArray(o.recuerdos) ? o.recuerdos : []).filter(
    (r): r is RecuerdoPlantilla => !!r && typeof r === 'object' && typeof (r as RecuerdoPlantilla).id === 'string' && typeof (r as RecuerdoPlantilla).texto === 'string',
  )
  return {
    schema_version: 2, id: o.id, version: texto(o.version, '1.0.0'), kind: 'template', name: o.name,
    description: texto(o.description, ''), author: texto(o.author, 'yo'), license: texto(o.license, 'MIT'),
    contributes: { tasks: c.tasks as PlantillaCasa['contributes']['tasks'], commands: c.commands as PlantillaCasa['contributes']['commands'] },
    settings: { rumbo: texto((o.settings as { rumbo?: unknown } | undefined)?.rumbo, texto(o.description, '')) },
    success: { task: success.task.trim() }, oficio: of.oficio, caracter: car.caracter, recuerdos,
  }
}

const base = { schema_version: 2 as const, version: '1.0.0', kind: 'template' as const, author: 'esme', license: 'MIT' }

/**
 * Lo que la app trae de serie: solo Esme, su interfaz base, que no se presenta como plantilla. operador (9-nov): nada de
 * plantillas de serie al entrar; las oficiales se decidirán más adelante y llegarán por la Tienda. Las seis de la v1
 * esperan en `plantillas-aparcadas.ts` (fuera de la app; ver docs/APARCADO.md).
 */
export const PLANTILLAS_CASA: PlantillaCasa[] = [
  { ...base, id: 'esme.casa.esme', name: 'Esme', description: 'Para cualquier trabajo: tus tareas, tu memoria y tu terminal.',
    contributes: {
      tasks: [{ id: 'resumen', title: 'Qué me perdí hoy', prompt: 'Cuéntame en cinco frases qué ha pasado hoy en mi equipo y qué me espera.' }],
      commands: [{ id: 'resumen', title: 'Qué me perdí hoy', task: 'resumen' }] },
    settings: { rumbo: 'Ayudarme en lo que pida, con lo que ya sabes de mí.' },
    // La muestra no necesita carpeta; si eliges una, la bienvenida la cambia por la que lee tus ficheros (arranque-logica).
    success: { task: TAREA_SIN_FICHEROS },
    oficio: { secciones: [{ id: 'hoy', nombre: 'Hoy' }, { id: 'proyectos', nombre: 'Proyectos', vista: 'esme.proyectos' }, { id: 'tareas', nombre: 'Tareas', vista: 'esme.tareas' },
      { id: 'memoria', nombre: 'Memoria', vista: 'esme.memoria' }, { id: 'terminal', nombre: 'Terminal', vista: 'esme.terminal' }], ordenes: ['resumen'] },
    caracter: { letra: 'mixta', densidad: 'comoda', movimiento: 'vivo', sonido: { paleta: null }, vocabulario: {},
      equipo: [{ id: 'esme', nombre: 'Esme', rol: 'hace lo que pidas', caracter: 'directa, recuerda lo tuyo, actúa con permiso' }] },
    recuerdos: [] },
]
