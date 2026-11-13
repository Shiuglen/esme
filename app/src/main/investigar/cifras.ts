// Las cifras de una investigación, empezando de cero. Las usa el núcleo para ir contando y las pruebas para armar casos.
import type { Cifras } from './tipos'

export const cifrasVacias = (o: Partial<Cifras> = {}): Cifras => ({
  subpreguntas: 0, vueltas: 0, busquedas: 0, fuentes: 0, fuentesFallidas: 0, dominios: 0, primarias: 0, afirmaciones: 0,
  comprobadas: 0, descartadas: 0, motivos: {}, literales: 0, sinMayusculas: 0, sinNotas: 0, partidas: 0,
  contraste: { hecho: false, apoya: 0, noBasta: 0, contradice: 0, sinRespuesta: 0 }, contradicciones: 0,
  citasEnInforme: 0, citasRotas: 0, citasQuitadas: 0, frases: 0, frasesSinFuente: 0, redaccion: 'ia', ...o,
})
