// Lo que la línea de órdenes enseña en la terminal de quien tiene el servidor. Mucho viene de la base (correos, nombres
// de passkeys y de llaves, proveedores, IPs) o de lo que se escribió en la orden, y puede traer caracteres de control o
// invisibles: una secuencia que oculta lo que sigue (CSI 8 m), una que cambia el título de la ventana (OSC), un cambio
// de dirección que da la vuelta a lo que se lee (RLO) o un espacio de anchura cero. En esa terminal no mandan: salen
// escritos, como \u{9b}. Y las órdenes que se proponen para copiar y pegar no ejecutan nada al pegarlas.

/** Los caracteres de control (C0, DEL y C1) y los de formato, que no se ven (cambios de dirección, anchura cero…). */
const INVISIBLES = /[\p{Cc}\p{Cf}]/gu
const INVISIBLE = /^[\p{Cc}\p{Cf}]$/u

/** Cada carácter de control o invisible, escrito: «\u{9b}». Lo demás, tal cual (también las letras de otros idiomas).
 *  Es la única forma en que la terminal enseña lo que no escribió ella. */
export const escapar = (texto: string) => texto.replace(INVISIBLES, (c) => `\\u{${c.codePointAt(0)!.toString(16)}}`)

/** Lo contrario de escapar, para lo que se escribe en la orden: «\u{9b}» vuelve a ser ese carácter, solo si es de los que
 *  escapar escribe así. Sirve para buscar una cuenta de antes con el correo tal como lo enseña la terminal (un correo no
 *  ha podido llevar nunca «\», así que no se confunde con nada). */
export const desescapar = (texto: string) => texto.replace(/\\u\{([0-9a-f]{1,6})\}/gi, (todo, hex: string) => {
  const n = parseInt(hex, 16)
  return n <= 0x10ffff && INVISIBLE.test(String.fromCodePoint(n)) ? String.fromCodePoint(n) : todo
})

/** Un valor para una orden que se propone copiar y pegar en la terminal (bash, zsh): tal cual si es de caracteres
 *  seguros; si no, entre comillas simples, que no dejan que la terminal haga nada con lo de dentro (una comilla simple
 *  se escribe '\''). Lo invisible va escrito, como en el resto de la salida: la línea de órdenes lo entiende al volver. */
export function paraPegar(valor: string): string {
  const v = escapar(valor)
  return /^[\w@%+=:,./-]+$/.test(v) ? v : `'${v.replaceAll("'", `'\\''`)}'`
}

/** «--correo valor», para una orden propuesta. Si el valor empieza por «-», «--correo=valor»: si no, la línea de órdenes
 *  lo tomaría por otra opción. */
export const opcion = (nombre: string, valor: string) =>
  `--${nombre}${escapar(valor).startsWith('-') ? '=' : ' '}${paraPegar(valor)}`

/** Texto listo para la terminal. Solo lo fabrica `t`, y la línea de órdenes solo imprime esto: lo comprueba el
 *  compilador, así que un valor nuevo no puede colarse en crudo. */
export type Linea = string & { readonly paraLaTerminal: true }

/** La plantilla de la terminal: el texto fijo va tal cual (con sus saltos de línea) y cada valor que entra con ${…},
 *  escapado. Un valor nunca trae líneas: si hacen falta varias, son varias plantillas. */
export function t(partes: TemplateStringsArray, ...valores: unknown[]): Linea {
  let s = partes[0]
  for (let i = 0; i < valores.length; i++) s += escapar(String(valores[i])) + partes[i + 1]
  return s as Linea
}
