// Las plantillas de proyecto: la forma de empezar. Esme trae las de casa (de lo que más se repite: una función nueva,
// arreglar un fallo, investigar a lo ancho, lanzar una versión, migrar, auditar) y cada uno añade las suyas sin fin
// (un plantillas-proyecto.json en la carpeta de Esme; si repites un id, mandan tus palabras), igual que las plantillas
// del Taller. Mañana viajan como paquetes de la Tienda (`kind: template` del module.yaml v2 del kit).
// Una plantilla es un plan de partida, no una jaula: la coordinadora la adapta al objetivo, añade hilos y quita los que
// sobran. Los huecos entre corchetes («[qué función]») se rellenan al crear el proyecto.
// Puro, sin dependencias de Node.
import { AUTONOMIAS, type Autonomia, type Autor, type EventoProyecto } from './modelo'
import { CUPO_MAX } from './reductor'
import { huecosDe, rellenar } from '../taller/huecos'

export type HiloPlantilla = { id: string; titulo: string; encargo: string; dependeDe?: string[]; zonas?: string[]; motor?: string }
export type PlantillaProyecto = {
  id: string; version: number; nombre: string; descripcion: string
  objetivo: string; reglas: string[]; autonomia: Autonomia; cupo: number
  hilos: HiloPlantilla[]; notas?: Array<{ tema: string; texto: string }>
  casa?: boolean
}

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/

/** Lo que no cuadra en una plantilla (vacío si está bien). Las dependencias solo pueden apuntar a hilos de antes: así
 *  una plantilla no puede traer un ciclo, igual que el registro. */
export function validarPlantilla(p: PlantillaProyecto): string[] {
  const mal: string[] = []
  if (!p || typeof p !== 'object') return ['no es una plantilla']
  if (typeof p.id !== 'string' || !ID.test(p.id)) mal.push('el id tiene que ser corto, en minúsculas y con guiones')
  if (!Number.isInteger(p.version) || p.version < 1) mal.push('la versión es un número entero desde 1')
  if (typeof p.nombre !== 'string' || !p.nombre.trim()) mal.push('le falta el nombre')
  if (typeof p.descripcion !== 'string' || p.descripcion.trim().length < 20) mal.push('la descripción tiene que decir para qué sirve (más de 20 letras)')
  if (typeof p.objetivo !== 'string' || !p.objetivo.trim()) mal.push('le falta el objetivo')
  if (!Array.isArray(p.reglas) || p.reglas.some((r) => typeof r !== 'string' || !r.trim())) mal.push('las reglas son frases')
  if (!AUTONOMIAS.includes(p.autonomia)) mal.push(`la autonomía es una de: ${AUTONOMIAS.join(', ')}`)
  if (!Number.isInteger(p.cupo) || p.cupo < 1 || p.cupo > CUPO_MAX) mal.push(`el cupo va de 1 a ${CUPO_MAX}`)
  if (!Array.isArray(p.hilos)) return [...mal, 'le faltan los hilos']
  const vistos = new Set<string>()
  for (const h of p.hilos) {
    if (!h || typeof h.id !== 'string' || !ID.test(h.id)) { mal.push(`un hilo tiene un id que no vale («${h?.id}»)`); continue }
    if (vistos.has(h.id)) mal.push(`el hilo «${h.id}» está dos veces`)
    if (typeof h.titulo !== 'string' || !h.titulo.trim() || typeof h.encargo !== 'string' || h.encargo.trim().length < 20) mal.push(`el hilo «${h.id}» necesita título y un encargo de más de 20 letras`)
    for (const d of h.dependeDe ?? []) if (!vistos.has(d)) mal.push(`el hilo «${h.id}» depende de «${d}», que no va antes que él`)
    vistos.add(h.id)
  }
  return mal
}

/** Los huecos de una plantilla, con las mismas reglas que las plantillas del Taller (taller/huecos.ts), en orden de
 *  aparición y sin repetir. */
export function huecos(p: PlantillaProyecto): string[] {
  const textos = [p.nombre, p.objetivo, ...p.reglas, ...p.hilos.flatMap((h) => [h.titulo, h.encargo]), ...(p.notas ?? []).map((n) => n.texto)]
  return [...new Set(textos.flatMap((t) => huecosDe(t).map((h) => h.etiqueta)))]
}

/** Los eventos que crean un proyecto desde una plantilla: el proyecto, sus hilos y sus notas de partida. */
export function desdePlantilla(p: PlantillaProyecto, o: { id: string; carpetas: string[]; por: Autor; valores?: Record<string, string>; nombre?: string; objetivo?: string }): EventoProyecto[] {
  const mal = validarPlantilla(p)
  if (mal.length) throw new Error(`La plantilla «${p?.id}» no vale: ${mal.join('; ')}`)
  const v = o.valores ?? {}
  const coord: Autor = { tipo: 'coordinadora' }
  return [
    { tipo: 'proyecto', id: o.id, nombre: o.nombre?.trim() || rellenar(p.nombre, v), objetivo: o.objetivo?.trim() || rellenar(p.objetivo, v),
      reglas: p.reglas.map((r) => rellenar(r, v)), carpetas: o.carpetas, autonomia: p.autonomia, cupo: p.cupo, plantilla: `${p.id}@${p.version}`, por: o.por },
    ...p.hilos.map((h): EventoProyecto => ({ tipo: 'hilo', id: h.id, titulo: rellenar(h.titulo, v), encargo: rellenar(h.encargo, v),
      ...(h.dependeDe?.length ? { dependeDe: h.dependeDe } : {}), ...(h.zonas?.length ? { zonas: h.zonas } : {}), ...(h.motor ? { motor: h.motor } : {}), por: coord })),
    ...(p.notas ?? []).map((n): EventoProyecto => ({ tipo: 'nota', tema: n.tema, texto: rellenar(n.texto, v), autor: coord })),
  ]
}

/** Las de casa con las tuyas encima: si repites un id, manda la tuya; las que no valen se dejan fuera y se dice por qué. */
export function juntarPlantillas(casa: PlantillaProyecto[], tuyas: unknown): { plantillas: PlantillaProyecto[]; rechazadas: Array<{ id: string; motivos: string[] }> } {
  const rechazadas: Array<{ id: string; motivos: string[] }> = []
  const porId = new Map(casa.map((p) => [p.id, p]))
  for (const t of Array.isArray(tuyas) ? tuyas : []) {
    const mal = validarPlantilla(t as PlantillaProyecto)
    if (mal.length) { rechazadas.push({ id: String((t as { id?: unknown })?.id ?? '?'), motivos: mal }); continue }
    const { casa: _c, ...limpia } = t as PlantillaProyecto
    porId.set(limpia.id, limpia)
  }
  return { plantillas: [...porId.values()], rechazadas }
}

const PRUEBAS = 'Cada cambio con su prueba: primero la prueba que falla, después el código que la pasa.'
const SIN_SECRETOS = 'Ningún secreto en el código, en los registros ni en los mensajes.'

/** Las de casa. */
export const PLANTILLAS_CASA: PlantillaProyecto[] = [
  {
    id: 'en-blanco', version: 1, casa: true, nombre: 'En blanco', descripcion: 'Solo el objetivo: la coordinadora propone los hilos y tú los ajustas.',
    objetivo: '[qué quieres conseguir]', reglas: [SIN_SECRETOS], autonomia: 'equilibrio', cupo: 3, hilos: [],
  },
  {
    id: 'funcion-nueva', version: 1, casa: true, nombre: 'Una función nueva', descripcion: 'De la idea a la función probada: se entiende el código, se diseña, se construye en paralelo y se revisa.',
    objetivo: 'Que [la función] funcione de punta a punta, con sus pruebas', reglas: [PRUEBAS, SIN_SECRETOS], autonomia: 'equilibrio', cupo: 3,
    hilos: [
      { id: 'entender', titulo: 'Entender el código que toca', encargo: 'Lee el código relacionado con [la función] y escribe qué ficheros, tipos y pruebas habría que tocar, sin cambiar nada.' },
      { id: 'disenar', titulo: 'Diseñar la función', encargo: 'Con lo que entendió el hilo anterior, propone el diseño de [la función]: las piezas, sus contratos y cómo se prueba cada una.', dependeDe: ['entender'] },
      { id: 'nucleo', titulo: 'Construir el núcleo', encargo: 'Construye la lógica de [la función] según el diseño, con pruebas primero. No toques la interfaz.', dependeDe: ['disenar'] },
      { id: 'interfaz', titulo: 'Construir la interfaz', encargo: 'Construye la parte visible de [la función] según el diseño, con lo mínimo que necesite del núcleo y sus pruebas.', dependeDe: ['disenar'] },
      { id: 'revisar', titulo: 'Revisar y probar todo junto', encargo: 'Revisa lo que hicieron el núcleo y la interfaz con ojo crítico, corre todas las pruebas y arregla lo que falle.', dependeDe: ['nucleo', 'interfaz'] },
    ],
  },
  {
    id: 'arreglar-fallo', version: 1, casa: true, nombre: 'Arreglar un fallo', descripcion: 'Primero se reproduce, después se entiende la causa y solo entonces se arregla, con una prueba que lo impida volver.',
    objetivo: 'Que [el fallo] no vuelva a pasar', reglas: [PRUEBAS, 'No se arregla nada que no se haya reproducido antes.'], autonomia: 'equilibrio', cupo: 2,
    hilos: [
      { id: 'reproducir', titulo: 'Reproducir el fallo', encargo: 'Consigue que [el fallo] pase a propósito: una prueba o unos pasos exactos que lo enseñen. No arregles nada todavía.' },
      { id: 'causa', titulo: 'Encontrar la causa', encargo: 'Con la reproducción del hilo anterior, encuentra la causa de [el fallo] y explica por qué pasa, con la evidencia.', dependeDe: ['reproducir'] },
      { id: 'arreglo', titulo: 'Arreglarlo con su prueba', encargo: 'Arregla la causa encontrada con el cambio más pequeño que la resuelva, y deja la prueba de la reproducción pasando.', dependeDe: ['causa'] },
    ],
  },
  {
    id: 'investigar-a-lo-ancho', version: 1, casa: true, nombre: 'Investigar a lo ancho', descripcion: 'Varios agentes leen fuentes distintas a la vez y uno junta lo que encontraron en un informe con su evidencia.',
    objetivo: 'Saber [qué quieres saber], con fuentes', reglas: ['Cada afirmación con su fuente; lo que no se pudo comprobar se dice.', SIN_SECRETOS], autonomia: 'manos-libres', cupo: 4,
    hilos: [
      { id: 'codigo', titulo: 'Mirar lo que hay en el código', encargo: 'Busca en el código y la documentación del proyecto todo lo que tenga que ver con [qué quieres saber]. Apunta rutas y líneas.' },
      { id: 'web', titulo: 'Buscar en la web', encargo: 'Busca en la web lo más reciente sobre [qué quieres saber]: documentación oficial, versiones y discusiones. Cada dato con su enlace.' },
      { id: 'competencia', titulo: 'Ver cómo lo hacen otros', encargo: 'Busca proyectos abiertos que resuelvan [qué quieres saber] y resume sus prácticas (nunca su código cerrado). Con enlaces.' },
      { id: 'informe', titulo: 'Juntar el informe', encargo: 'Junta lo que encontraron los otros hilos en un informe corto: qué se sabe, qué no y qué recomiendas, con cada fuente.', dependeDe: ['codigo', 'web', 'competencia'] },
    ],
  },
  {
    id: 'lanzar-version', version: 1, casa: true, nombre: 'Lanzar una versión', descripcion: 'Lo que hay que hacer para publicar: notas de versión, documentación al día, compilar en cada plataforma y comprobarlo.',
    objetivo: 'Publicar la versión [número] sin sorpresas', reglas: ['Nada se publica sin tu sí.', SIN_SECRETOS], autonomia: 'pregunta', cupo: 3,
    hilos: [
      { id: 'notas', titulo: 'Escribir las notas de versión', encargo: 'Lee los cambios desde la última versión y escribe las notas de la versión [número] en lenguaje sencillo, lo importante primero.' },
      { id: 'documentacion', titulo: 'Poner al día la documentación', encargo: 'Revisa que la documentación cuente lo que hace la versión [número]: lo nuevo, lo que cambió y lo que se quitó.' },
      { id: 'compilar', titulo: 'Compilar en cada plataforma', encargo: 'Compila la versión [número] para cada plataforma que se publica y comprueba que cada paquete arranca. No publiques nada.' },
      { id: 'comprobar', titulo: 'Comprobar antes de publicar', encargo: 'Con todo lo anterior, haz la lista de lo que falta para publicar la versión [número] y lo que se probó de verdad.', dependeDe: ['notas', 'documentacion', 'compilar'] },
    ],
  },
  {
    id: 'migrar', version: 1, casa: true, nombre: 'Migrar', descripcion: 'Un cambio grande repartido por zonas: primero el inventario, después cada zona en paralelo y al final todo junto.',
    objetivo: 'Pasar [qué] a [a qué] sin romper nada', reglas: [PRUEBAS, 'Cada zona se migra entera o no se toca.'], autonomia: 'equilibrio', cupo: 4,
    hilos: [
      { id: 'inventario', titulo: 'Hacer el inventario', encargo: 'Lista todo lo que hay que cambiar para pasar [qué] a [a qué], agrupado por zonas que se puedan migrar por separado.' },
      { id: 'zona-1', titulo: 'Migrar la primera zona', encargo: 'Migra la primera zona del inventario de [qué] a [a qué], con sus pruebas pasando.', dependeDe: ['inventario'] },
      { id: 'zona-2', titulo: 'Migrar la segunda zona', encargo: 'Migra la segunda zona del inventario de [qué] a [a qué], con sus pruebas pasando.', dependeDe: ['inventario'] },
      { id: 'juntar', titulo: 'Juntarlo y comprobarlo', encargo: 'Comprueba que las zonas migradas funcionan juntas: todas las pruebas, y lo que quede de [qué] sin migrar.', dependeDe: ['zona-1', 'zona-2'] },
    ],
  },
  {
    id: 'auditar', version: 1, casa: true, nombre: 'Auditar', descripcion: 'Tres miradas a la vez sobre lo mismo (seguridad, rendimiento y accesibilidad) y un informe con lo que hay que arreglar primero.',
    objetivo: 'Saber qué falla en [qué] y qué arreglar primero', reglas: ['Solo mirar: ningún cambio sin tu sí.', 'Cada hallazgo con dónde está y cómo se comprueba.'], autonomia: 'pregunta', cupo: 3,
    hilos: [
      { id: 'seguridad', titulo: 'Mirar la seguridad', encargo: 'Revisa [qué] buscando fallos de seguridad: entradas sin validar, secretos, permisos de más. Con ruta y línea.' },
      { id: 'rendimiento', titulo: 'Mirar el rendimiento', encargo: 'Mide [qué] y busca lo que gasta de más: memoria, CPU en reposo, trabajo repetido. Con números, no impresiones.' },
      { id: 'accesibilidad', titulo: 'Mirar la accesibilidad', encargo: 'Revisa la interfaz de [qué]: teclado, lector de pantalla, contraste y movimiento. Con lo que falla y dónde.' },
      { id: 'prioridades', titulo: 'Decidir qué va primero', encargo: 'Junta los hallazgos de los otros tres hilos y ordénalos por lo que cuesta no arreglarlos. Lo grave, arriba.', dependeDe: ['seguridad', 'rendimiento', 'accesibilidad'] },
    ],
  },
]
