// Los nombres que pone una persona (una passkey, una llave de publicar) salen luego dentro de frases, entre comillas:
// «Creó la llave de publicar «CI»». Escaparlos no basta: un nombre con «» cierra la frase y abre otra, un salto la
// parte en dos, U+202E da la vuelta a lo que sigue y los de anchura cero no se ven. Así un nombre podía hacer que el
// registro contara dos acciones donde hubo una.

/** Un nombre corto, en una línea y que se lee tal cual: sin comillas «», sin caracteres de formato (los que cambian la
 *  dirección del texto, los de anchura cero), sin controles (C0 y C1) ni saltos (cada uno cuenta como un espacio), con
 *  los espacios juntos y recortado a `largo` caracteres sin partir uno en dos. Si no queda nada que se vea, vacío. */
export function nombreLimpio(v: unknown, largo = 60): string {
  const limpio = String(v ?? '')
    .replace(/[\p{Cf}\p{Cs}«»]/gu, '')
    .replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, ' ')
    .trim()
  return [...limpio].slice(0, largo).join('').trim()
}

/** Una línea que viene de fuera y se enseña en su propio bloque (el mensaje de un fallo): como `nombreLimpio`, pero las
 *  comillas «» se quedan, porque son parte de lo que dijo el programa y aquí no cierran ninguna frase. */
export function lineaLimpia(v: unknown, largo: number): string {
  const limpio = String(v ?? '')
    .replace(/[\p{Cf}\p{Cs}]/gu, '')
    .replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, ' ')
    .trim()
  return [...limpio].slice(0, largo).join('').trim()
}

/** Un texto largo de varias líneas que viene de fuera (la pila de un fallo): sin NUL ni controles (salvo el salto y el
 *  tabulador), sin caracteres de formato (los que dan la vuelta al texto o no se ven), con los finales de línea de
 *  Windows como saltos y recortado a `largo` caracteres sin partir uno en dos. Las comillas «» se quedan: aquí no
 *  cierran ninguna frase, el texto va siempre en su propio bloque. */
export function textoLargoLimpio(v: unknown, largo: number): string {
  const limpio = String(v ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\p{Cf}\p{Cs}]/gu, '')
    .replace(/[\p{Zl}\p{Zp}]/gu, '\n')
    .replace(/[^\P{Cc}\n\t]/gu, '')
  return [...limpio].slice(0, largo).join('').trimEnd()
}
