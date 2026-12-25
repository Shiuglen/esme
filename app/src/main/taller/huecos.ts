// Los huecos de una plantilla: lo que va entre corchetes para rellenarlo antes de lanzar («[describe la idea]»,
// «[origen]»). Solo cuenta como hueco el texto de persona —con al menos una palabra de tres letras—: no los enlaces
// [x](url), las casillas [ ], los números [12], las clases de una expresión regular [^a-z] ni los índices de código
// datos[i] (un corchete pegado a una palabra o a un paréntesis es código). Pura: la usan la ventana y las pruebas.
const HUECO = /(?<![\p{L}\p{N}_)\]])\[([^\[\]\n]{1,100})\](?!\()/gu
const esHueco = (contenido: string) => /\p{L}{3,}/u.test(contenido)

export type Hueco = { etiqueta: string; veces: number }

/** Los huecos del texto, cada uno una vez y en el orden en que aparecen. */
export function huecosDe(texto: string): Hueco[] {
  const vistos = new Map<string, Hueco>()
  for (const m of texto.matchAll(HUECO)) {
    const etiqueta = m[1].trim()
    if (!esHueco(etiqueta)) continue
    const h = vistos.get(etiqueta)
    if (h) h.veces++
    else vistos.set(etiqueta, { etiqueta, veces: 1 })
  }
  return [...vistos.values()]
}

/** Pone cada valor en todos los sitios de su hueco. Un valor vacío deja el hueco como estaba, y el valor entra
 *  tal cual (sin interpretar `$` ni corchetes): lo que no es un hueco no se toca. */
export function rellenar(texto: string, valores: Record<string, string>): string {
  return texto.replace(HUECO, (todo, contenido: string) => {
    const etiqueta = contenido.trim()
    const v = valores[etiqueta]?.trim()
    return v && esHueco(etiqueta) ? v : todo
  })
}
