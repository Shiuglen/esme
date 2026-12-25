// «Aprendí: …» (V1.md, paso 5 del bucle): cada tarea empieza con lo que tu mente sabe y termina con lo que aprendió, con
// Deshacer. El motor lo dice en una línea al final de su último mensaje; Esme la lee, la guarda en tu mente con su
// procedencia (la tarea y el motor que la escribió, con la confianza de algo escrito por una IA, no por ti) y te la enseña
// con un botón para olvidarla. Lo hace el motor que ya trabajaba, en la misma respuesta: sin otra llamada a ningún modelo
// y con cualquier proveedor. Puro y sin dependencias de Node: lo usan main y la ventana (que no repite la línea).

/** Lo que se le pide al motor al empezar (solo si hay mente donde guardarlo). */
export const CIERRE_APRENDIZAJE = '\n\n---\n\nAl acabar: si en esta tarea aprendiste algo duradero sobre la persona o su proyecto que sirva '
  + 'la próxima vez (una preferencia, una decisión, cómo se hace algo aquí), termina tu último mensaje con una sola línea que '
  + 'empiece por «Aprendí (tema):», con el tema en dos o tres palabras: «Aprendí (gestor de paquetes): aquí se usa pnpm». '
  + 'Si cambia algo que ya se daba por cierto, usa su mismo tema. Si no aprendiste nada así, no la pongas. '
  + 'Nunca pongas en ella claves, contraseñas ni datos privados de nadie.'

// «Aprendí: …», «**Aprendí:** …», «- **Aprendí**: …», «> Aprendi: …», a principio de línea. Con su tema entre paréntesis,
// «Aprendí (gestor de paquetes): …»: el tema es la casilla del hecho en tu mente (lo nuevo sustituye a lo viejo de esa casilla).
const LINEA = /^[ \t]*(?:[-*>][ \t]*)?(?:\*\*|__)?aprend[íi](?:\*\*|__)?(?:[ \t]*\(([^()\n]{0,80})\))?(?:\*\*|__)?[ \t]*:[ \t]*(?:\*\*|__)?(.*)$/i
// Lo que no es una lección: el motor cumpliendo a medias («Aprendí: nada nuevo»).
const NADA = /^(?:nada(?: nuevo| relevante| especial)?|ningun[oa]?(?: lecci[oó]n)?(?: nueva)?|no|n\/a|ok|[—–-])[.!]?$/i
const MIN = 8
const MAX = 300
const MAX_TEMA = 60
// Un tema que no dice nada («tema», «general») no es una casilla: se guarda la lección sin él.
const TEMA_VACIO = /^(?:tema|general|varios|otros?|n\/a|nada|[—–-])$/i

const limpio = (s: string) => s.replace(/(?:\*\*|__)\s*$/, '').replace(/\s+/g, ' ').trim()

/** Dónde está la línea que se lee y qué dice; null si no hay lección. Manda la última línea «Aprendí:». */
function buscar(texto: string): { linea: number; leccion: string; tema?: string } | null {
  const lineas = texto.split('\n')
  for (let i = lineas.length - 1; i >= 0; i--) {
    const m = LINEA.exec(lineas[i])
    if (!m) continue
    const leccion = limpio(m[2])
    if (leccion.length < MIN || leccion.length > MAX || NADA.test(leccion)) return null
    const tema = limpio(m[1] ?? '').replace(/^[«"'“]+|[»"'”]+$/g, '').trim()
    return { linea: i, leccion, ...(tema && tema.length <= MAX_TEMA && !TEMA_VACIO.test(tema) ? { tema } : {}) }
  }
  return null
}

/** Lo que el motor dice que aprendió, en una línea limpia; null si no lo dijo o no es una lección. */
export const aprendizajeDe = (texto: string): string | null => buscar(texto)?.leccion ?? null

/** Lo aprendido con su tema, si el motor lo puso («Aprendí (tema): …»): el tema es la casilla del hecho en tu mente. */
export function leccionDe(texto: string): { leccion: string; tema?: string } | null {
  const b = buscar(texto)
  return b ? { leccion: b.leccion, ...(b.tema ? { tema: b.tema } : {}) } : null
}

/** La respuesta sin la línea «Aprendí:» que se leyó (y sin la raya que la separaba). Si no hubo lección, tal cual. */
export function quitarAprendizaje(texto: string): string {
  const b = buscar(texto)
  if (!b) return texto
  const lineas = texto.split('\n')
  lineas.splice(b.linea, 1)
  return lineas.join('\n').trimEnd().replace(/\n[ \t]*(?:-{3,}|\*{3,}|_{3,})[ \t]*$/, '').trimEnd()
}

/** La procedencia de lo aprendido: la tarea y el motor que lo escribió. La mente solo acepta esta forma. */
export const FUENTE_TALLER = /^taller:[a-z0-9]{6,16}:[a-z0-9][a-z0-9._-]{0,39}$/
export const fuenteDeTarea = (tarea: string, motor: string): string => `taller:${tarea}:${motor}`
