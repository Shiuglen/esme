// La lista de comprobación que sale de lo pedido: lo que una imagen TIENE que cumplir y que se puede mirar. Lo mecánico
// (texto entre comillas, cantidades y colores) sale de aquí, sin IA, para que el juez no pueda «olvidarse» de lo
// difícil: puede añadir puntos, pero no quitar estos. Puro.

export type Punto = { id: number; clase: 'texto' | 'cantidad' | 'color' | 'otro'; punto: string }

const NUMEROS: Record<string, number> = { dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12,
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 }
// lo que va detrás de una cifra y no es algo que se cuente en la imagen
const MEDIDAS = /^(px|pixeles|píxeles|pixels|x|por|segundos?|s|minutos?|seconds?|k|mb|kb|de|del|a|y|o|%|dpi|puntos)$/i
const COLORES = ['rojo', 'roja', 'rojos', 'rojas', 'azul', 'azules', 'verde', 'verdes', 'amarillo', 'amarilla', 'amarillos', 'amarillas', 'naranja', 'naranjas',
  'morado', 'morada', 'morados', 'moradas', 'violeta', 'rosa', 'rosas', 'negro', 'negra', 'negros', 'negras', 'blanco', 'blanca', 'blancos', 'blancas',
  'gris', 'grises', 'marrón', 'marrones', 'dorado', 'dorada', 'plateado', 'plateada', 'turquesa', 'red', 'blue', 'green', 'yellow', 'orange', 'purple',
  'pink', 'black', 'white', 'gray', 'grey', 'brown', 'gold', 'silver']

/** Los puntos obligatorios de un pedido de imagen. */
export function puntosDe(pedido: string): Punto[] {
  const out: Omit<Punto, 'id'>[] = []
  // el texto exacto: «…», “…”, "…" (las comillas simples no, que se confunden con apóstrofos)
  for (const m of pedido.matchAll(/«([^»]{1,200})»|“([^”]{1,200})”|"([^"]{1,200})"/g)) {
    const t = (m[1] ?? m[2] ?? m[3]).trim()
    if (t) out.push({ clase: 'texto', punto: `Se lee escrito, letra a letra, el texto «${t}».` })
  }
  // sin lo que va entre comillas: «3 en raya» dentro del texto no es una cantidad
  const resto = pedido.replace(/«[^»]*»|“[^”]*”|"[^"]*"/g, ' ')
  for (const m of resto.matchAll(/(?<![\p{L}\p{N}])(\d{1,3}|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+([\p{L}]+(?:\s+[\p{L}]+)?)/giu)) {
    const n = /^\d+$/.test(m[1]) ? Number(m[1]) : NUMEROS[m[1].toLowerCase()]
    const [primera, segunda] = m[2].split(/\s+/)
    if (!n || n < 2 || MEDIDAS.test(primera)) continue
    const cosa = segunda && COLORES.includes(segunda.toLowerCase()) ? `${primera} ${segunda}` : primera
    out.push({ clase: 'cantidad', punto: `Hay exactamente ${n} ${cosa} (ni más ni menos).` })
  }
  const palabras = resto.split(/\s+/).map((p) => p.replace(/[^\p{L}]/gu, ''))
  palabras.forEach((p, i) => {
    if (!COLORES.includes(p.toLowerCase())) return
    const antes = palabras.slice(Math.max(0, i - 2), i).filter(Boolean).join(' ')
    out.push({ clase: 'color', punto: `Lo que el pedido quiere ${p.toLowerCase()} lo es: «${antes ? `${antes} ` : ''}${p}».` })
  })
  return out.map((p, i) => ({ id: i + 1, ...p }))
}
