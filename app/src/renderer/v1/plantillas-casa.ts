// Las plantillas de casa de la v1 (spec 2026-10-31-esme-v1-colaboradores, §3). Cada una es un manifiesto del kit v2
// (`kind: template`, solo datos, con su `oficio`) más tres cosas que son solo de la app y no viajan en el manifiesto
// (`manifiestoDe` las quita): el equipo que enseña (en el kit, un agente lleva una receta en un fichero), las etiquetas que
// pone cada orden en sus tareas y lo que la plantilla trae sabido. El arnés del kit valida `manifiestoDe` de cada una.
import type { Oficio } from './oficio'
import type { ComandoPlantilla, TareaPlantilla } from './orden'
import type { CaracterOficio } from './caracter-oficio'

export type PlantillaCasa = {
  schema_version: 2; id: string; version: string; kind: 'template'; name: string; description: string; author: string; license: string
  contributes: { tasks: TareaPlantilla[]; commands: ComandoPlantilla[] }
  settings: { rumbo: string }
  success: { task: string }   // del kit: «cómo se ve que la plantilla funciona»; aquí, la primera tarea guiada de la bienvenida
  oficio: Oficio
  // solo de la app
  caracter: CaracterOficio   // letra, densidad, movimiento, sonido, vocabulario y equipo (con nombre, rol y carácter)
  etiquetas: Record<string, string[]>   // las que pone cada orden (por id de comando) en las tareas que encarga
  memoria: string[]                     // lo que la plantilla trae sabido; entra en la mente con su procedencia al instalarla
}

/** El manifiesto del kit de una plantilla de casa: lo mismo sin lo que es solo de la app. */
export function manifiestoDe(p: PlantillaCasa): Omit<PlantillaCasa, 'caracter' | 'etiquetas' | 'memoria'> {
  const { caracter: _c, etiquetas: _t, memoria: _m, ...manifiesto } = p
  return manifiesto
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
    etiquetas: {}, memoria: [] },
  { ...base, id: 'esme.casa.auditoria', name: 'Auditoría ofensiva',
    description: 'Para pentesters y equipos rojos, solo con permiso firmado y dentro del alcance acordado.',
    contributes: {
      tasks: [
        { id: 'objetivo', title: 'Nuevo objetivo', prompt: 'Añade un objetivo dentro del alcance firmado: {{objetivo}}.',
          inputs: [{ key: 'objetivo', description: 'el dominio o la IP, dentro del alcance', type: 'text' }] },
        { id: 'informe', title: 'Resumir hallazgos para el cliente', prompt: 'Resume los hallazgos abiertos para el cliente, con su CVSS.' }],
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
    etiquetas: { objetivo: ['objetivo'], informe: ['hallazgo'] },
    memoria: ['Solo se audita con permiso firmado y dentro de su alcance.'] },
  { ...base, id: 'esme.casa.despacho', name: 'Despacho', description: 'Para abogadas y abogados que llevan expedientes, plazos y escritos.',
    contributes: {
      tasks: [
        { id: 'burofax', title: 'Redactar un burofax', prompt: 'Redacta un burofax para {{destinatario}} sobre {{asunto}}, en tono {{tono}}.',
          inputs: [{ key: 'destinatario', description: 'a quién va', type: 'text' }, { key: 'asunto', description: 'de qué trata', type: 'text' },
            { key: 'tono', description: 'cómo suena', type: 'choice', options: ['cordial', 'firme', 'último aviso'], default: 'cordial' }] },
        { id: 'jurisprudencia', title: 'Buscar jurisprudencia', prompt: 'Busca jurisprudencia de los últimos {{anos}} años sobre {{tema}} y resume lo relevante.',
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
    etiquetas: { burofax: ['escrito'], jurisprudencia: ['jurisprudencia'] },
    memoria: [] },
  // la plantilla estrella (spec 2026-10-31-lienzo): pensar en el espacio, y que las uniones con orden trabajen
  { ...base, id: 'esme.casa.lienzo', name: 'Lienzo', description: 'Para pensar en el espacio: notas, uniones con nombre y flujos que Esme convierte en trabajo.',
    contributes: {
      tasks: [
        { id: 'investigar', title: 'Investigar un tema', prompt: 'Investiga {{tema}} y devuélveme lo esencial en notas cortas, una idea por nota, con su fuente.',
          inputs: [{ key: 'tema', description: 'qué quieres entender', type: 'text' }] },
        { id: 'plan', title: 'Convertir ideas en un plan', prompt: 'Convierte estas ideas en un plan de pasos concretos, con quién hace cada uno y qué falta decidir: {{ideas}}',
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
    etiquetas: { investigar: ['lienzo'], plan: ['lienzo'] },
    memoria: [] },
]
