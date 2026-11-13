// La comprobación mecánica de una cita: el corazón de «investigar comprobado».
//
// Todos los que investigan citan un enlace; ninguno mira si lo citado está de verdad en la página. Aquí no decide ningún
// modelo: la cita, normalizada, tiene que aparecer letra a letra en el texto que se descargó de su fuente. Lo que no
// aparece se cae, y se cuenta. Tres cosas que una comprobación ingenua se traga y que aquí no pasan:
// - **La cita corta.** «el 42 %» está en cualquier página: una cita tiene que traer contexto (MIN_CITA).
// - **La cita cosida.** Partir por «…» vale, pero los trozos van en orden y cerca unos de otros (MAX_HUECO): si no, con
//   la primera frase de una página y la última se le hace decir lo que no dice.
// - **La tipografía.** Una página escribe «así» o “así” y el modelo devuelve "así": eso no es inventar. Se igualan
//   comillas, guiones, espacios y formas de compatibilidad (NFKC) en los dos lados, y nada más.
//
// Puro y sin Node: lo usa el núcleo, el recomprobar y, si hace falta, la ventana.

/** Lo mínimo que tiene que medir una cita ya limpia (entre todos sus trozos) para probar algo. */
export const MIN_CITA = 20
/** Lo mínimo de cada trozo de una cita partida: «de la» no ancla nada. */
export const MIN_TROZO = 8
export const MAX_TROZOS = 4
/** Lo más que pueden separarse dos trozos seguidos de una cita partida, en caracteres del texto normalizado. */
export const MAX_HUECO = 600

const COMILLAS_DOBLES = /[“”„‟«»❝❞〝〞〟＂]/g
const COMILLAS_SIMPLES = /[‘’‚‛‹›′ʼ`´]/g
const GUIONES = /[‐‑‒–—―−﹘﹣－]/g
// lo que no se ve y parte palabras: guion blando, anchuras cero, la marca de orden de bytes
const INVISIBLES = /[\u00AD\u200B-\u200D\u2060\uFEFF]/g

/** La misma forma para la cita y para la página: NFKC, comillas y guiones tipográficos a los rectos, espacios en uno. */
export function normalizar(s: string): string {
  return s
    .replace(INVISIBLES, '')
    .replace(COMILLAS_DOBLES, '"')
    .replace(COMILLAS_SIMPLES, "'")   // antes de NFKC: el acento suelto (´) se descompone en espacio + tilde
    .normalize('NFKC')
    .replace(GUIONES, '-')
    .replace(/\s+/g, ' ')
    .trim()
}

// Minúsculas sin mover nada de sitio: hay letras que al bajar cambian de largo (İ), y entonces el contexto se cortaría mal.
const minusculas = (s: string): string => {
  const l = s.toLowerCase()
  if (l.length === s.length) return l
  let out = ''
  for (const c of s) { const x = c.toLowerCase(); out += x.length === c.length ? x : c }
  return out
}
// Las llamadas a nota de una página («…en 1998.[12] Después…»): quien cita no las copia, y no son contenido.
const sinNotas = (s: string): string => s.replace(/\s?\[\d{1,3}\]/g, '')

/** Los trozos de una cita partida por «…» (o «[…]», «(...)»), ya limpios. NFKC convierte «…» en tres puntos. */
export function partir(citaNormalizada: string): string[] {
  return citaNormalizada.split(/\s*[[(]?\s*\.{3,}\s*[\])]?\s*/).map(limpiar).filter(Boolean)
}
// Las comillas que envuelven la cita y la puntuación del final son de quien cita, no de la fuente.
const limpiar = (t: string): string => t.replace(/^["'\s]+/, '').replace(/["'\s]+$/, '').replace(/[.,;:]+$/, '').trim()

export type ModoCita = 'literal' | 'sin-mayusculas' | 'sin-notas'
export type MotivoDescarte = 'vacia' | 'corta' | 'demasiados-trozos' | 'no-aparece'
export type ResultadoCita =
  | { ok: true; modo: ModoCita; trozos: number; contexto: string }
  | { ok: false; motivo: MotivoDescarte }

/** El texto de una fuente, normalizado una vez para comprobar contra él todas sus citas. */
export type TextoPreparado = { n: string; min?: string; notas?: string; notasMin?: string }
export const prepararTexto = (texto: string): TextoPreparado => ({ n: normalizar(texto) })

const MAX_PASOS = 5_000
/** ¿Aparecen los trozos, en orden y sin alejarse más de MAX_HUECO? Devuelve dónde empieza el primero y acaba el último. */
function casar(trozos: string[], texto: string): [number, number] | null {
  let pasos = 0
  const desde = (i: number, minimo: number, limite: number): number => {
    for (let p = texto.indexOf(trozos[i], minimo); p >= 0 && p <= limite; p = texto.indexOf(trozos[i], p + 1)) {
      if (++pasos > MAX_PASOS) return -1
      const fin = p + trozos[i].length
      if (i === trozos.length - 1) return fin
      const resto = desde(i + 1, fin, fin + MAX_HUECO)
      if (resto >= 0) return resto
    }
    return -1
  }
  for (let p = texto.indexOf(trozos[0]); p >= 0; p = texto.indexOf(trozos[0], p + 1)) {
    if (++pasos > MAX_PASOS) return null
    const fin = p + trozos[0].length
    const ultimo = trozos.length === 1 ? fin : desde(1, fin, fin + MAX_HUECO)
    if (ultimo >= 0) return [p, ultimo]
  }
  return null
}

const MARGEN = 90
const MAX_CONTEXTO = 700
const contextoDe = (texto: string, [a, b]: [number, number]): string => {
  const ini = Math.max(0, a - MARGEN), fin = Math.min(texto.length, b + MARGEN)
  const trozo = texto.slice(ini, fin)
  const corto = trozo.length > MAX_CONTEXTO ? `${trozo.slice(0, MAX_CONTEXTO)}…` : trozo
  return `${ini > 0 ? '…' : ''}${corto}${fin < texto.length && trozo.length <= MAX_CONTEXTO ? '…' : ''}`
}

/**
 * ¿Está la cita en el texto de su fuente? Primero tal cual; si no, sin mirar mayúsculas; si no, sin las llamadas a nota.
 * La cita entera primero y, si no aparece, sus trozos partidos por «…». `contexto`: el pasaje de la fuente donde está.
 */
export function comprobarCita(cita: string, texto: string | TextoPreparado): ResultadoCita {
  const c = limpiar(normalizar(cita))
  if (!c) return { ok: false, motivo: 'vacia' }
  const t = typeof texto === 'string' ? prepararTexto(texto) : texto
  const partes = partir(c)
  if (!partes.length) return { ok: false, motivo: 'vacia' }
  if (partes.length > MAX_TROZOS) return { ok: false, motivo: 'demasiados-trozos' }
  if (partes.reduce((s, p) => s + p.length, 0) < MIN_CITA || partes.some((p) => p.length < MIN_TROZO)) return { ok: false, motivo: 'corta' }
  // entera (una cita puede traer sus propios puntos suspensivos) y, si no, por trozos
  const formas = partes.length > 1 || partes[0] !== c ? [[c], partes] : [partes]
  const intentos: { modo: ModoCita; texto: () => string; visible: () => string; cita: (s: string) => string }[] = [
    { modo: 'literal', texto: () => t.n, visible: () => t.n, cita: (s) => s },
    { modo: 'sin-mayusculas', texto: () => (t.min ??= minusculas(t.n)), visible: () => t.n, cita: minusculas },
    { modo: 'sin-notas', texto: () => (t.notasMin ??= minusculas((t.notas ??= sinNotas(t.n)))), visible: () => (t.notas ??= sinNotas(t.n)), cita: (s) => minusculas(sinNotas(s)) },
  ]
  for (const i of intentos) {
    for (const f of formas) {
      const trozos = f.map(i.cita).filter(Boolean)
      if (trozos.length !== f.length) continue
      const donde = casar(trozos, i.texto())
      if (donde) return { ok: true, modo: i.modo, trozos: f.length, contexto: contextoDe(i.visible(), donde) }
    }
  }
  return { ok: false, motivo: 'no-aparece' }
}
