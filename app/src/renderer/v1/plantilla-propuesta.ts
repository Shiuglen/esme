// Crear una plantilla hablando (spec v1): la persona dice «soy arquitecta, llevo obras» y Esme propone una plantilla
// completa (secciones, vocabulario, equipo, 3-5 órdenes y una success.task). La llamada al modelo va por el camino normal
// de las tareas de Esme; esto es solo el prompt y la lectura ESTRICTA de lo que devuelve, validada con las MISMAS reglas
// que la app (oficio, carácter, órdenes). Si algo no vale, se avisa; nunca se aplica a medias. Puro.
import { leerCaracter } from './caracter-oficio'
import { leerOficio } from './oficio'
import { problemasDeOrden, type ComandoPlantilla, type TareaPlantilla } from './orden'
import type { PlantillaCasa } from './plantillas-casa'

/** El prompt para el modelo: qué debe devolver y con qué forma, con lo que dijo la persona. */
export function promptPropuesta(descripcion: string): string {
  return [
    'Eres Esme. Alguien describe a qué se dedica y tú propones una plantilla de trabajo para su app.',
    'Devuelve SOLO un objeto JSON (puedes envolverlo en ```json … ```), sin nada más, con esta forma:',
    '{',
    '  "name": "nombre corto del oficio (1-32)",',
    '  "description": "una frase de para quién es",',
    '  "caracter": { "letra": "editorial|tecnica|mixta", "densidad": "compacta|comoda|amplia",',
    '    "vocabulario": { "hoy": "…", "tarea": "…", "tareas": "…" },',
    '    "equipo": [ { "id": "kebab-case", "nombre": "1-32", "rol": "1-60", "caracter": "1-120" } ] },',
    '  "oficio": { "secciones": [ { "id": "hoy", "nombre": "…" }, { "id": "kebab", "nombre": "…", "vista": "esme.tareas", "filtro": "etiqueta:kebab" } ],',
    '    "ordenes": [ "id-de-comando" ] },',
    '  "tareas": [ { "id": "kebab", "title": "…", "prompt": "… {{campo}} …", "inputs": [ { "key": "campo", "description": "…", "type": "text|number|choice", "options": [], "default": "" } ] } ],',
    '  "comandos": [ { "id": "kebab", "title": "…", "task": "id-de-tarea" } ],',
    '  "etiquetas": { "id-de-comando": [ "kebab" ] },',
    '  "success": { "task": "una primera tarea concreta y útil, sin huecos por rellenar (más de 40 caracteres)" }',
    '}',
    'Reglas: la sección «hoy» va la primera y sin vista ni filtro. Las demás llevan vista «esme.tareas» (o esme.memoria, esme.terminal, esme.lienzo) y, si listan, un filtro «etiqueta:<kebab>». De 3 a 5 órdenes. Cada campo del prompt aparece como {{campo}}. Nada de datos personales inventados.',
    '',
    'La persona dice: ' + descripcion,
  ].join('\n')
}

const esObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
/** Saca el JSON de la respuesta del modelo: una valla ```json … ``` si la hay, o el objeto a secas. */
function extraerJson(texto: string): unknown {
  const valla = /```(?:json)?\s*([\s\S]*?)```/i.exec(texto)
  const crudo = (valla ? valla[1] : texto).trim()
  try { return JSON.parse(crudo) } catch { /* intentará el primer objeto */ }
  const i = crudo.indexOf('{'), j = crudo.lastIndexOf('}')
  if (i >= 0 && j > i) try { return JSON.parse(crudo.slice(i, j + 1)) } catch { /* nada */ }
  return undefined
}

export type Propuesta = { ok: true; plantilla: PlantillaCasa } | { ok: false; problemas: string[] }
const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/
const corto = (v: unknown, n: number): v is string => typeof v === 'string' && v.trim() === v && v.length >= 1 && v.length <= n

/** Lee la respuesta del modelo como una plantilla de casa válida, o la lista de lo que está mal. Nunca a medias. */
export function leerPropuesta(texto: string, yo: string): Propuesta {
  const x = extraerJson(texto)
  if (!esObj(x)) return { ok: false, problemas: ['La respuesta no trae un objeto JSON con la plantilla.'] }
  const problemas: string[] = []
  if (!corto(x.name, 32)) problemas.push('name: un nombre de 1 a 32 caracteres, sin espacios a los lados')
  if (!corto(x.description, 160)) problemas.push('description: una frase de para quién es (1 a 160)')
  const success = esObj(x.success) ? x.success : {}
  if (typeof success.task !== 'string' || success.task.trim().length <= 40 || /[[{]/.test(success.task))
    problemas.push('success.task: una primera tarea concreta de más de 40 caracteres y sin huecos por rellenar')
  // el oficio y el carácter, con las reglas de la app
  problemas.push(...leerOficio(x.oficio).errores)
  problemas.push(...leerCaracter(x.caracter).errores)
  // las tareas y los comandos
  const tareas = (Array.isArray(x.tareas) ? x.tareas : []).filter(esObj) as unknown as TareaPlantilla[]
  const comandos = (Array.isArray(x.comandos) ? x.comandos : []).filter(esObj) as unknown as ComandoPlantilla[]
  for (const c of comandos) {
    if (!(typeof c.id === 'string' && KEBAB.test(c.id) && corto(c.title, 60) && typeof c.task === 'string')) { problemas.push(`un comando necesita id (kebab), title y task`); continue }
    const t = tareas.find((x) => x.id === c.task)
    if (!t) problemas.push(`el comando «${c.id}» lanza «${c.task}», que no es una tarea de la propuesta`)
    else problemas.push(...problemasDeOrden(t).map((p) => `la orden «${c.id}»: ${p}`))
  }
  // etiquetas por comando (kebab, de un comando que existe): se guardan como `tags` de la tarea que lanza ese comando
  const etiquetas: Record<string, string[]> = {}
  for (const [cmd, et] of Object.entries(esObj(x.etiquetas) ? x.etiquetas : {})) {
    const comando = comandos.find((c) => c.id === cmd)
    if (!comando) { problemas.push(`etiquetas: «${cmd}» no es un comando de la propuesta`); continue }
    const lista = (Array.isArray(et) ? et : []).filter((e): e is string => typeof e === 'string' && KEBAB.test(e))
    if (lista.length) etiquetas[comando.task] = [...new Set([...(etiquetas[comando.task] ?? []), ...lista])]
  }
  if (problemas.length) return { ok: false, problemas }
  const { oficio } = leerOficio(x.oficio), { caracter } = leerCaracter(x.caracter)
  const plantilla: PlantillaCasa = {
    schema_version: 2, id: `esme.${yo}.${(x.name as string).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32)}`,
    version: '1.0.0', kind: 'template', name: x.name as string, description: x.description as string, author: yo, license: 'MIT',
    contributes: { tasks: tareas.map((t) => (etiquetas[t.id] ? { ...t, tags: etiquetas[t.id] } : t)), commands: comandos },
    settings: { rumbo: x.description as string },
    success: { task: (success.task as string).trim() }, oficio, caracter, recuerdos: [],
  }
  return { ok: true, plantilla }
}
