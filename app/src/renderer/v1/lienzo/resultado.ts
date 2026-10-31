// El resultado de una tarea que lanzó un flujo: lo que el agente dijo en su último turno (sus textos después de la última
// petición; ni su pensamiento ni sus herramientas). Es lo que cae en la pieza de destino. Puro.
import type { ItemLinea } from '../../taller/linea'

export function resultadoDe(l: ItemLinea[]): string | null {
  let i = l.length - 1
  while (i >= 0 && l[i].tipo !== 'usuario') i--
  const textos = l.slice(i + 1).flatMap((x) => (x.tipo === 'texto' && x.texto.trim() ? [x.texto.trim()] : []))
  return textos.length ? textos.join('\n\n') : null
}
