// Las plantillas de casa de la v1 (spec 2026-10-31-esme-v1-colaboradores, §3): la forma de una plantilla del kit v2
// (`kind: template`, solo datos) más la clave `oficio` que se propone al kit. Lo que traen de código (herramientas,
// vistas, memoria) llegará con los paquetes que usen, cuando el kit v2 esté en la app.
import type { Oficio } from './oficio'

export type AgentePlantilla = { id: string; nombre: string; puesto: string }
// los argumentos de una orden son campos con tipo (regla del kit); en el prompt van como {clave}
export type CampoOrden = { key: string; description: string; tipo: 'texto' | 'numero' | 'eleccion'; opciones?: string[] }
// las etiquetas de una orden van en las tareas que encarga: así caen en su sección del oficio
export type OrdenPlantilla = { id: string; title: string; prompt: string; campos?: CampoOrden[]; etiquetas?: string[] }
export type PlantillaCasa = {
  schema_version: 2; id: string; version: string; kind: 'template'; name: string; description: string; author: string; license: string
  contributes: { agents: AgentePlantilla[]; commands: OrdenPlantilla[] }
  settings: { rumbo: string }
  success: { task: string }   // del kit: «cómo se ve que la plantilla funciona»; aquí, la primera tarea guiada de la bienvenida
  oficio: Oficio
  memoria: string[]   // lo que la plantilla trae sabido; entra en la mente con su procedencia al instalarla
}

const base = { schema_version: 2 as const, version: '1.0.0', kind: 'template' as const, author: 'esme', license: 'MIT' }

export const PLANTILLAS_CASA: PlantillaCasa[] = [
  { ...base, id: 'esme.casa.esme', name: 'Esme', description: 'Para cualquier trabajo: tus tareas, tu memoria y tu terminal.',
    contributes: { agents: [], commands: [{ id: 'resumen', title: 'Qué me perdí hoy', prompt: '¿Qué me perdí hoy?' }] },
    settings: { rumbo: '' },
    success: { task: 'Mira los ficheros de mi carpeta de trabajo y dime en cinco frases de qué va el proyecto y qué harías primero.' },
    oficio: { secciones: [{ id: 'hoy', nombre: 'Hoy' }, { id: 'proyectos', nombre: 'Proyectos', vista: 'esme.proyectos' }, { id: 'tareas', nombre: 'Tareas', vista: 'esme.tareas' },
      { id: 'memoria', nombre: 'Memoria', vista: 'esme.memoria' }, { id: 'terminal', nombre: 'Terminal', vista: 'esme.terminal' }], ordenes: ['resumen'] },
    memoria: [] },
  { ...base, id: 'esme.casa.auditoria', name: 'Auditoría ofensiva',
    description: 'Para pentesters y equipos rojos, solo con permiso firmado y dentro del alcance acordado.',
    contributes: {
      agents: [{ id: 'recon', nombre: 'Reconocimiento', puesto: 'mapea la superficie' }, { id: 'revisor', nombre: 'Revisor', puesto: 'lee el código' },
        { id: 'redactor', nombre: 'Redactor', puesto: 'escribe el informe' }],
      commands: [{ id: 'objetivo', title: 'Nuevo objetivo', prompt: 'Añade un objetivo dentro del alcance firmado: {objetivo}', campos: [{ key: 'objetivo', description: 'el dominio o la IP, dentro del alcance', tipo: 'texto' }], etiquetas: ['objetivo'] },
        { id: 'informe', title: 'Resumir hallazgos para el cliente', prompt: 'Resume los hallazgos abiertos para el cliente, con su CVSS.', etiquetas: ['hallazgo'] }] },
    settings: { rumbo: 'Auditar solo lo que está dentro del alcance firmado, y documentar cada hallazgo con su prueba.' },
    success: { task: 'Prepara la plantilla de informe de auditoría (portada, alcance firmado, metodología OWASP, tabla de hallazgos con CVSS 4.0) sin tocar ningún objetivo.' },
    oficio: { secciones: [{ id: 'hoy', nombre: 'Hoy' }, { id: 'objetivos', nombre: 'Objetivos', vista: 'esme.tareas', filtro: 'etiqueta:objetivo' },
      { id: 'hallazgos', nombre: 'Hallazgos', vista: 'esme.tareas', filtro: 'etiqueta:hallazgo' }, { id: 'terminal', nombre: 'Terminal', vista: 'esme.terminal' }],
      ordenes: ['objetivo', 'informe'] },
    memoria: ['Solo se audita con permiso firmado y dentro de su alcance.'] },
  { ...base, id: 'esme.casa.despacho', name: 'Despacho', description: 'Para abogadas y abogados que llevan expedientes, plazos y escritos.',
    contributes: {
      agents: [{ id: 'pasante', nombre: 'Pasante', puesto: 'busca jurisprudencia' }, { id: 'redactora', nombre: 'Redactora', puesto: 'prepara escritos' },
        { id: 'agenda', nombre: 'Agenda', puesto: 'vigila los plazos' }],
      commands: [{ id: 'burofax', title: 'Redactar un burofax', prompt: 'Redacta un burofax para {destinatario} sobre {asunto}, en tono {tono}.', campos: [{ key: 'destinatario', description: 'a quién va', tipo: 'texto' },
          { key: 'asunto', description: 'de qué trata', tipo: 'texto' }, { key: 'tono', description: 'cómo suena', tipo: 'eleccion', opciones: ['cordial', 'firme', 'último aviso'] }], etiquetas: ['escrito'] },
        { id: 'jurisprudencia', title: 'Buscar jurisprudencia', prompt: 'Busca jurisprudencia de los últimos {anos} años sobre {tema} y resume lo relevante.', campos: [{ key: 'tema', description: 'el tema', tipo: 'texto' },
          { key: 'anos', description: 'cuántos años atrás', tipo: 'numero' }], etiquetas: ['jurisprudencia'] }] },
    settings: { rumbo: 'Que ningún plazo se pase y que cada escrito salga revisado.' },
    success: { task: 'Prepara una tabla de plazos procesales civiles habituales (contestación, recurso de apelación, casación) con su plazo en días hábiles y su base legal.' },
    oficio: { secciones: [{ id: 'hoy', nombre: 'Hoy' }, { id: 'expedientes', nombre: 'Expedientes', vista: 'esme.tareas', filtro: 'etiqueta:expediente' },
      { id: 'escritos', nombre: 'Escritos', vista: 'esme.tareas', filtro: 'etiqueta:escrito' }, { id: 'jurisprudencia', nombre: 'Jurisprudencia', vista: 'esme.tareas', filtro: 'etiqueta:jurisprudencia' }],
      ordenes: ['burofax', 'jurisprudencia'] },
    memoria: [] },
]
