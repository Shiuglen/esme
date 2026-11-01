// Las plantillas de casa de la v1 (spec 2026-10-31-esme-v1-colaboradores, §3). Cada una es un manifiesto del kit v2
// (`kind: template`, solo datos, con su `oficio`, su `caracter` y sus `recuerdos`). Desde la PR #4 del kit (rama
// claude/paquetes-equipo), todo lo que la plantilla declara es forma del kit y VIAJA entero en el manifiesto: el equipo
// vive en `caracter.equipo`, las etiquetas que pone cada orden en `tags` de su tarea, y lo sabido en `recuerdos`. El arnés
// del kit valida `manifiestoDe` de cada una. Los `recuerdos` entran en la mente solo con el sí al candado (kit v0.2.0).
import type { Oficio } from './oficio'
import type { ComandoPlantilla, TareaPlantilla } from './orden'
import type { CaracterOficio } from './caracter-oficio'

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

/** El manifiesto del kit de una plantilla de casa: ya no quita nada (todo es forma del kit y viaja entero). */
export function manifiestoDe(p: PlantillaCasa): PlantillaCasa {
  return p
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

export const PLANTILLAS_CASA: PlantillaCasa[] = [
  { ...base, id: 'esme.casa.esme', name: 'Esme', description: 'Para cualquier trabajo: tus tareas, tu memoria y tu terminal.',
    contributes: {
      tasks: [{ id: 'resumen', title: 'Qué me perdí hoy', prompt: 'Cuéntame en cinco frases qué ha pasado hoy en mi equipo y qué me espera.' }],
      commands: [{ id: 'resumen', title: 'Qué me perdí hoy', task: 'resumen' }] },
    settings: { rumbo: 'Ayudarme en lo que pida, con lo que ya sabes de mí.' },
    success: { task: 'Mira los ficheros de mi carpeta de trabajo y dime en cinco frases de qué va el proyecto y qué harías primero.' },
    oficio: { secciones: [{ id: 'hoy', nombre: 'Hoy' }, { id: 'proyectos', nombre: 'Proyectos', vista: 'esme.proyectos' }, { id: 'tareas', nombre: 'Tareas', vista: 'esme.tareas' },
      { id: 'memoria', nombre: 'Memoria', vista: 'esme.memoria' }, { id: 'terminal', nombre: 'Terminal', vista: 'esme.terminal' }], ordenes: ['resumen'] },
    caracter: { letra: 'mixta', densidad: 'comoda', movimiento: 'vivo', sonido: { paleta: null }, vocabulario: {},
      equipo: [{ id: 'esme', nombre: 'Esme', rol: 'hace lo que pidas', caracter: 'directa, recuerda lo tuyo, actúa con permiso' }] },
    recuerdos: [] },
  { ...base, id: 'esme.casa.auditoria', name: 'Auditoría ofensiva',
    description: 'Para pentesters y equipos rojos, solo con permiso firmado y dentro del alcance acordado.',
    contributes: {
      tasks: [
        { id: 'objetivo', title: 'Nuevo objetivo', prompt: 'Añade un objetivo dentro del alcance firmado: {{objetivo}}.', tags: ['objetivo'],
          inputs: [{ key: 'objetivo', description: 'el dominio o la IP, dentro del alcance', type: 'text' }] },
        { id: 'informe', title: 'Resumir hallazgos para el cliente', prompt: 'Resume los hallazgos abiertos para el cliente, con su CVSS.', tags: ['hallazgo'] }],
      commands: [{ id: 'objetivo', title: 'Nuevo objetivo', task: 'objetivo' }, { id: 'informe', title: 'Resumir hallazgos', task: 'informe' }] },
    settings: { rumbo: 'Auditar solo lo que está dentro del alcance firmado, y documentar cada hallazgo con su prueba.' },
    success: { task: 'Prepara la plantilla de informe de auditoría (portada, alcance firmado, metodología OWASP, tabla de hallazgos con CVSS 4.0) sin tocar ningún objetivo.' },
    oficio: { secciones: [{ id: 'hoy', nombre: 'Hoy' }, { id: 'objetivos', nombre: 'Objetivos', vista: 'esme.tareas', filtro: 'etiqueta:objetivo' },
      { id: 'hallazgos', nombre: 'Hallazgos', vista: 'esme.tareas', filtro: 'etiqueta:hallazgo' }, { id: 'terminal', nombre: 'Terminal', vista: 'esme.terminal' }],
      ordenes: ['objetivo', 'informe'] },
    caracter: { letra: 'tecnica', densidad: 'compacta', movimiento: 'sobrio', sonido: { paleta: null },
      vocabulario: { hoy: 'Operación', tarea: 'objetivo', tareas: 'objetivos', 'te-necesita': 'Requiere decisión', equipo: 'El equipo rojo' },
      equipo: [{ id: 'recon', nombre: 'Reconocimiento', rol: 'mapea la superficie', caracter: 'exhaustivo, no asume nada' },
        { id: 'revisor', nombre: 'Revisor', rol: 'lee el código', caracter: 'escéptico, busca el camino que nadie mira' },
        { id: 'redactor', nombre: 'Redactor', rol: 'escribe el informe', caracter: 'claro, cada hallazgo con su prueba y su CVSS' }] },
    recuerdos: [{ id: 'alcance', texto: 'Solo se audita con permiso firmado y dentro del alcance acordado.', tipo: 'decision' }] },
  { ...base, id: 'esme.casa.despacho', name: 'Despacho', description: 'Para abogadas y abogados que llevan expedientes, plazos y escritos.',
    contributes: {
      tasks: [
        { id: 'burofax', title: 'Redactar un burofax', prompt: 'Redacta un burofax para {{destinatario}} sobre {{asunto}}, en tono {{tono}}.', tags: ['escrito'],
          inputs: [{ key: 'destinatario', description: 'a quién va', type: 'text' }, { key: 'asunto', description: 'de qué trata', type: 'text' },
            { key: 'tono', description: 'cómo suena', type: 'choice', options: ['cordial', 'firme', 'último aviso'], default: 'cordial' }] },
        { id: 'jurisprudencia', title: 'Buscar jurisprudencia', prompt: 'Busca jurisprudencia de los últimos {{anos}} años sobre {{tema}} y resume lo relevante.', tags: ['jurisprudencia'],
          inputs: [{ key: 'tema', description: 'el tema', type: 'text' }, { key: 'anos', description: 'cuántos años atrás', type: 'number', default: '5' }] }],
      commands: [{ id: 'burofax', title: 'Redactar un burofax', task: 'burofax' }, { id: 'jurisprudencia', title: 'Buscar jurisprudencia', task: 'jurisprudencia' }] },
    settings: { rumbo: 'Que ningún plazo se pase y que cada escrito salga revisado.' },
    success: { task: 'Prepara una tabla de plazos procesales civiles habituales (contestación, recurso de apelación, casación) con su plazo en días hábiles y su base legal.' },
    oficio: { secciones: [{ id: 'hoy', nombre: 'Hoy' }, { id: 'expedientes', nombre: 'Expedientes', vista: 'esme.tareas', filtro: 'etiqueta:expediente' },
      { id: 'escritos', nombre: 'Escritos', vista: 'esme.tareas', filtro: 'etiqueta:escrito' },
      { id: 'jurisprudencia', nombre: 'Jurisprudencia', vista: 'esme.tareas', filtro: 'etiqueta:jurisprudencia' }],
      ordenes: ['burofax', 'jurisprudencia'] },
    caracter: { letra: 'editorial', densidad: 'amplia', movimiento: 'vivo', sonido: { paleta: null },
      vocabulario: { hoy: 'Hoy en el despacho', tarea: 'asunto', tareas: 'asuntos', terminado: 'Resuelto hoy', equipo: 'El despacho', encargar: 'Encargar al despacho' },
      equipo: [{ id: 'pasante', nombre: 'Pasante', rol: 'busca jurisprudencia', caracter: 'meticuloso, cita siempre la fuente' },
        { id: 'redactora', nombre: 'Redactora', rol: 'prepara escritos', caracter: 'formal, cuida el tono y los plazos' },
        { id: 'agenda', nombre: 'Agenda', rol: 'vigila los plazos', caracter: 'puntual, no deja pasar ni un día' }] },
    recuerdos: [{ id: 'plazos', texto: 'Los plazos procesales se cuentan en días hábiles.', tipo: 'nota' }] },
  // la plantilla estrella (spec 2026-10-31-lienzo): pensar en el espacio, y que las uniones con orden trabajen
  { ...base, id: 'esme.casa.lienzo', name: 'Lienzo', description: 'Para pensar en el espacio: notas, uniones con nombre y flujos que Esme convierte en trabajo.',
    contributes: {
      tasks: [
        { id: 'investigar', title: 'Investigar un tema', prompt: 'Investiga {{tema}} y devuélveme lo esencial en notas cortas, una idea por nota, con su fuente.', tags: ['lienzo'],
          inputs: [{ key: 'tema', description: 'qué quieres entender', type: 'text' }] },
        { id: 'plan', title: 'Convertir ideas en un plan', prompt: 'Convierte estas ideas en un plan de pasos concretos, con quién hace cada uno y qué falta decidir: {{ideas}}', tags: ['lienzo'],
          inputs: [{ key: 'ideas', description: 'las ideas, como las tienes', type: 'text' }] }],
      commands: [{ id: 'investigar', title: 'Investigar un tema', task: 'investigar' }, { id: 'plan', title: 'Convertir ideas en un plan', task: 'plan' }] },
    settings: { rumbo: 'Ayudarme a pensar: unir lo que se parece, señalar lo que choca y convertir lo decidido en trabajo.' },
    success: { task: 'Mira los ficheros de mi carpeta de trabajo y dame las cinco ideas principales que hay en ella, una por línea, para empezar un lienzo con ellas.' },
    oficio: { secciones: [{ id: 'hoy', nombre: 'Hoy' }, { id: 'lienzo', nombre: 'Lienzo', vista: 'esme.lienzo' },
      { id: 'trabajo', nombre: 'Lo que hacen los flujos', vista: 'esme.tareas', filtro: 'etiqueta:lienzo' }, { id: 'memoria', nombre: 'Memoria', vista: 'esme.memoria' }],
      ordenes: ['investigar', 'plan'] },
    caracter: { letra: 'mixta', densidad: 'comoda', movimiento: 'vivo', sonido: { paleta: null },
      vocabulario: { hoy: 'En la mesa', tarea: 'hilo', tareas: 'hilos', equipo: 'Quien piensa contigo' },
      equipo: [{ id: 'esme', nombre: 'Esme', rol: 'une, sugiere y ejecuta los flujos', caracter: 'curiosa, ve relaciones y convierte lo pensado en trabajo' }] },
    recuerdos: [] },
]
