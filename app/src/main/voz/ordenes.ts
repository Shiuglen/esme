// Lo que se dice que actúa: «aplícalo», «deshazlo», «para», «hazlo como tarea». Y el «sí» y el «no» que lo confirman.
// Hablando, un malentendido del oído («para» por «pera», un «sí» que era de otra cosa) no puede tocar tus ficheros ni
// gastar: por eso una orden nunca se hace a la primera, sino tras un «sí» en OTRO turno (o el botón). Puro.

export type Orden = 'empezar' | 'aplicar' | 'deshacer' | 'parar'
export type OrdenHablada = { orden: Orden; texto?: string }

/** Minúsculas, sin acentos ni signos, espacios simples: «¡Aplícalo, Esme!» → «aplicalo esme». */
export const normalizar = (t: string): string =>
  t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim()

// Una orden es la frase entera (con un «vale», un «esme» o un «por favor» alrededor): «para» sí; «para mañana…», no.
const ANTES = '(?:(?:vale|venga|bueno|oye|esme) )*'
const DESPUES = '(?: (?:por favor|esme|ya|ahora))*'
const entera = (nucleo: string) => new RegExp(`^${ANTES}(?:${nucleo})${DESPUES}$`)
const ORDENES: [Orden, RegExp][] = [
  ['aplicar', entera('aplica(?:lo|los|la)?(?: (?:los )?cambios)?(?: (?:a|en) (?:mi|la) carpeta)?|aplicar(?:lo)?(?: los cambios)?|lleva(?:lo|los)? a (?:mi|la) carpeta')],
  ['deshacer', entera('deshaz(?:lo|los|la)?(?: (?:los )?cambios)?|deshacer(?:lo)?(?: los cambios)?|quita (?:los )?cambios|vuelve a como estaba')],
  ['parar', entera('(?:para )*para(?:la)?(?: la tarea| todo| de trabajar)?|parala|deten(?:la|te)?(?: la tarea)?|cancela(?:la)?(?: la tarea)?')],
  ['empezar', entera('encarga(?:lo|la|melo|mela)|hazlo como tarea|ponlo como tarea|haz(?:me)? una tarea(?: con esto)?|empieza(?:lo|la)? como tarea|crea una tarea(?: con esto)?')],
]
// «encárgame que arregle el login», «haz una tarea para traducir el README»: la orden con su texto
const CON_TEXTO = /^\s*(?:esme[,\s]+)?(?:enc[aá]rga(?:me|le)?|haz(?:me)? una tarea|crea una tarea|empieza una tarea)\s*(?:para|que|de|con|:|,)?\s+(.{6,})$/i

/** La orden que actúa, si la frase es una. */
export function ordenHablada(texto: string): OrdenHablada | null {
  const n = normalizar(texto)
  for (const [orden, re] of ORDENES) if (re.test(n)) return { orden }
  const m = CON_TEXTO.exec(texto.trim())
  return m ? { orden: 'empezar', texto: m[1].trim() } : null
}

const SI = '(?:si|claro|vale|venga|adelante|hazlo|confirmo|confirmado|de acuerdo|ok|okay|dale|perfecto|correcto|eso es|por supuesto|exacto)'
const NO = '(?:no|nada|dejalo|mejor no|cancela|cancelalo|olvidalo|para|espera|todavia no|aun no|ni hablar)'
const COLA = '(?: (?:si|claro|vale|venga|adelante|hazlo|confirmo|por favor|gracias|esme|no|dejalo|mejor))*'
/** «Sí», «vale, hazlo», «sí, por favor»: la frase entera es un sí. «Sí, pero cambia…» no lo es. */
export const esSi = (texto: string): boolean => new RegExp(`^${SI}${COLA}$`).test(normalizar(texto)) && !/\bno\b/.test(normalizar(texto))
export const esNo = (texto: string): boolean => new RegExp(`^${NO}${COLA}$`).test(normalizar(texto))

// Verbos de trabajo al principio: «arregla…», «escríbeme…», «¿puedes crear…?»
const TRABAJO = /^(?:(?:oye|esme|vale|bueno) )*(?:(?:puedes|podrias|quiero que|necesito que|me) )?(?:arregl|corrig|crea|escrib|program|implement|anad|cambi|refactoriz|migr|genera|prepar|mont|construy|document|traduc|actualiz|revis|investig|analiz|redact|optimiz|configur|instal|elimin|borr|renombr|despleg|compil|haz(?:me)? (?:un|una|el|la|que))/
// una pregunta se contesta aquí, salvo que sea un favor con forma de pregunta («¿puedes crear…?»)
const FAVOR = /^(?:(?:oye|esme|vale|bueno) )*(?:me )?(?:puedes|podrias)\b/

/** ¿Parece trabajo para una tarea (y no una pregunta de las que se contestan en dos frases)? */
export function pareceTarea(texto: string): boolean {
  const n = normalizar(texto)
  if ((/[¿?]/.test(texto) && !FAVOR.test(n)) || n.split(' ').length < 5) return false
  return TRABAJO.test(n)
}

/** Lo que hace falta de una tarea para saber a cuál se refiere una orden. */
export type TareaVista = { id: string; titulo: string; estado: string; inicio: number; cambios: { ficheros: number } | null; aplicada?: { modo: string; cuando: number } }

/** «Aplícalo» es la última tarea acabada con cambios sin aplicar; «deshazlo», la última aplicada en tu carpeta; «para»,
 *  la última que sigue en marcha. null si no hay ninguna (y entonces no se pregunta nada). */
export function objetivoDe(tareas: readonly TareaVista[], orden: Exclude<Orden, 'empezar'>): { id: string; titulo: string } | null {
  const vale = (t: TareaVista) => orden === 'parar' ? ['preparando', 'trabajando', 'esperando'].includes(t.estado)
    : orden === 'aplicar' ? t.estado === 'lista' && !t.aplicada && (t.cambios?.ficheros ?? 0) > 0
    : t.aplicada?.modo === 'carpeta'
  const cuando = (t: TareaVista) => (orden === 'deshacer' ? t.aplicada?.cuando ?? 0 : t.inicio)
  const t = tareas.filter(vale).sort((a, b) => cuando(b) - cuando(a))[0]
  return t ? { id: t.id, titulo: t.titulo } : null
}
