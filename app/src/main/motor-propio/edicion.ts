// La edición tolerante del motor propio (de OpenCode, Codex, Aider, Goose y Cline; prácticas): si el trozo no casa exacto,
// se prueba una escalera —equivalencia de caracteres, espacios al final de las líneas, sangría— y un nivel solo vale si da
// UNA coincidencia (o se pidieron todas). Nada de expresiones regulares ni parecidos difusos al aplicar: eso puede cambiar
// el sitio equivocado; lo difuso solo sirve para sugerir. Puro: texto entra, texto sale.
export type Nivel = 'exacto' | 'caracteres' | 'espacios' | 'sangria'
export type Edicion = { texto: string; nivel: Nivel; diff: string }

const NOTA: Record<Exclude<Nivel, 'exacto'>, string> = {
  caracteres: 'casó tras igualar comillas, guiones y espacios duros: revisa que quedó bien',
  espacios: 'casó sin los espacios al final de las líneas: revisa que quedó bien',
  sangria: 'casó ignorando la sangría y le puse la del fichero: revisa que quedó bien',
}
export const notaDe = (n: Nivel) => (n === 'exacto' ? null : NOTA[n])

// Solo cambios de un carácter por otro: las posiciones del texto igualado valen para el original.
const IGUALES: Record<string, string> = { '“': '"', '”': '"', '„': '"', '‟': '"', '‘': "'", '’': "'", '‚': "'", '‛': "'",
  '–': '-', '—': '-', '‐': '-', '‑': '-', '−': '-', ' ': ' ', ' ': ' ', ' ': ' ' }
const igualar = (s: string) => s.replace(/[“”„‟‘’‚‛–—‐‑−   ]/g, (c) => IGUALES[c])

type Tramo = { inicio: number; fin: number; nuevo: string }

const todasLas = (texto: string, trozo: string): number[] => {
  const out: number[] = []
  for (let i = texto.indexOf(trozo); i >= 0; i = texto.indexOf(trozo, i + trozo.length)) out.push(i)
  return out
}
const sangria = (l: string) => l.match(/^[ \t]*/)![0]
const sinFinal = (s: string) => (s.endsWith('\n') ? s.slice(0, -1) : s)

/** Por líneas: ventanas del fichero cuyas líneas casan con las del trozo según `igual`; el tramo va de principio de la
 *  primera línea a final de la última. Con `reindentar`, el texto nuevo toma la sangría del sitio donde casó. */
function porLineas(texto: string, viejo: string, nuevo: string, igual: (a: string, b: string) => boolean, reindentar: boolean): Tramo[] | null {
  const lineas = texto.split('\n')
  const vl = sinFinal(viejo).split('\n')
  const inicios: number[] = []
  for (let i = 0, o = 0; i < lineas.length; o += lineas[i].length + 1, i++) inicios.push(o)
  const out: Tramo[] = []
  for (let i = 0; i + vl.length <= lineas.length; i++) {
    if (!vl.every((v, k) => igual(lineas[i + k], v))) continue
    let reemplazo = sinFinal(nuevo)
    if (reindentar) {
      const fichero = sangria(lineas.slice(i, i + vl.length).find((l) => l.trim()) ?? '')
      const suya = sangria(vl.find((l) => l.trim()) ?? '')
      if (fichero.startsWith(suya)) { const mas = fichero.slice(suya.length); reemplazo = reemplazo.split('\n').map((l) => (l.trim() ? mas + l : l)).join('\n') }
      else if (suya.startsWith(fichero)) { const menos = suya.slice(fichero.length); reemplazo = reemplazo.split('\n').map((l) => (l.startsWith(menos) ? l.slice(menos.length) : l)).join('\n') }
      else return null   // tabuladores contra espacios: no se adivina
    }
    const fin = i + vl.length - 1
    out.push({ inicio: inicios[i], fin: inicios[fin] + lineas[fin].length, nuevo: reemplazo })
    i = fin   // sin solapes
  }
  return out
}

/** Los niveles, del más estricto al más tolerante: el primero que encuentra algo decide. */
function buscar(texto: string, viejo: string, nuevo: string): { nivel: Nivel; tramos: Tramo[] } {
  const exactos = todasLas(texto, viejo)
  if (exactos.length) return { nivel: 'exacto', tramos: exactos.map((i) => ({ inicio: i, fin: i + viejo.length, nuevo })) }
  const iguales = todasLas(igualar(texto), igualar(viejo))
  if (iguales.length) return { nivel: 'caracteres', tramos: iguales.map((i) => ({ inicio: i, fin: i + viejo.length, nuevo })) }
  const espacios = porLineas(texto, viejo, nuevo, (a, b) => a.trimEnd() === b.trimEnd(), false) ?? []
  if (espacios.length) return { nivel: 'espacios', tramos: espacios }
  return { nivel: 'sangria', tramos: porLineas(texto, viejo, nuevo, (a, b) => a.trim() === b.trim(), true) ?? [] }
}

const lineaDe = (texto: string, i: number) => texto.slice(0, i).split('\n').length

function lista(ns: number[]): string {
  const u = [...new Set(ns)]
  if (u.length === 1) return `línea ${u[0]}`
  const tres = u.slice(0, 3)
  const mas = u.length - tres.length
  return mas > 0 ? `líneas ${tres.join(', ')} y ${mas} más` : `líneas ${tres.slice(0, -1).join(', ')} y ${tres[tres.length - 1]}`
}

/** Lo más parecido al trozo (su primera línea con contenido), solo para sugerir: tres líneas reales con su número. */
function parecidas(texto: string, viejo: string): string {
  const objetivo = viejo.split('\n').map((l) => l.trim()).find(Boolean) ?? ''
  const distancia = (a: string, b: string) => {
    let fila = Array.from({ length: b.length + 1 }, (_, j) => j)
    for (let i = 1; i <= a.length; i++) {
      const sig = [i]
      for (let j = 1; j <= b.length; j++) sig[j] = Math.min(fila[j] + 1, sig[j - 1] + 1, fila[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      fila = sig
    }
    return fila[b.length]
  }
  const lineas = texto.split('\n')
  const top = lineas.map((l, i) => ({ n: i + 1, l, r: distancia(l.trim(), objetivo) / Math.max(1, l.trim().length, objetivo.length) }))
    .filter((x) => x.l.trim() && x.r <= 0.5).sort((a, b) => a.r - b.r).slice(0, 3)
  if (top.length) return `Lo más parecido:\n${top.map((x) => `  ${x.n}: ${x.l}`).join('\n')}`
  return `Así empieza el fichero:\n${lineas.slice(0, 20).map((l, i) => `  ${i + 1}: ${l}`).join('\n')}`
}

const MAX_DIFF = 200

/** Aplica la edición, o lanza el error que enseña a corregirla. `texto` y el resultado van con saltos de línea \n. */
export function editarTexto(texto: string, viejo: string, nuevo: string, o: { ruta: string; todas?: boolean }): Edicion {
  if (viejo === nuevo) throw new Error('El trozo viejo y el nuevo son iguales: no hay nada que cambiar.')
  if (!viejo) throw new Error('Falta el trozo a cambiar.')
  const { nivel, tramos } = buscar(texto, viejo, nuevo)
  if (!tramos.length) {
    // solo con un texto nuevo con sustancia: una «x» suelta aparece por casualidad en cualquier fichero
    if (nuevo.trim().length >= 10 && texto.includes(nuevo)) throw new Error(`El cambio ya está hecho: el texto nuevo ya aparece en ${o.ruta}.`)
    throw new Error(`El trozo no aparece en ${o.ruta}: vuelve a leerlo y copia el texto exacto (sin el prefijo «N: »).\n${parecidas(texto, viejo)}`)
  }
  if (tramos.length > 1 && !o.todas) {
    throw new Error(`El trozo aparece ${tramos.length} veces en ${o.ruta} (${lista(tramos.map((t) => lineaDe(texto, t.inicio)))}): da más contexto para que sea único, o pide cambiarlas todas.`)
  }
  // se aplica de atrás adelante (las posiciones de delante no se mueven) y se cuenta el diff por líneas
  let sale = texto
  for (const t of [...tramos].reverse()) sale = sale.slice(0, t.inicio) + t.nuevo + sale.slice(t.fin)
  const bloques: string[] = []
  let desplazamiento = 0
  for (const t of tramos) {
    const ini = texto.lastIndexOf('\n', t.inicio - 1) + 1
    const finLinea = texto.indexOf('\n', t.fin)
    const fin = finLinea < 0 ? texto.length : finLinea
    const antes = texto.slice(ini, fin).split('\n')
    const despues = (texto.slice(ini, t.inicio) + t.nuevo + texto.slice(t.fin, fin)).split('\n')
    const n = lineaDe(texto, ini)
    bloques.push(...antes.map((l, k) => `- ${n + k}: ${l}`), ...despues.map((l, k) => `+ ${n + desplazamiento + k}: ${l}`))
    desplazamiento += despues.length - antes.length
  }
  const diff = bloques.length > MAX_DIFF ? [...bloques.slice(0, MAX_DIFF), `… (${bloques.length - MAX_DIFF} líneas más)`].join('\n') : bloques.join('\n')
  return { texto: sale, nivel, diff }
}
