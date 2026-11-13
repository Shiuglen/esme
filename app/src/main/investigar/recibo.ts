// El recibo de una investigación: qué demuestran las cifras, no qué dice la IA. «Verificado» solo si todas las [n] del
// informe apuntan a una afirmación cuya cita está, letra a letra, en el texto descargado de su fuente, y si lo que pasó
// la comprobación es bastante de lo que la IA dio. Un informe corto y limpio hecho con las sobras de muchas citas
// inventadas no se da por comprobado, y uno con citas que no resuelven es un fallo. Puro.
import type { EstadoRecibo } from '../taller/recibo'
import type { Cifras } from './tipos'

/** De lo que dio la IA, la parte mínima que tiene que pasar la comprobación para dar el informe por verificado. */
export const UMBRAL_COMPROBADAS = 0.6
/** Como mucho, esta parte de las frases del informe puede ir marcada «sin fuente». */
export const MAX_SIN_FUENTE = 0.2

const veces = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`
const porCiento = (x: number) => `${Math.round(x * 100)} %`

export function reciboDe(c: Cifras): { estado: EstadoRecibo; frase: string } {
  if (c.citasRotas > 0) return { estado: 'falla', frase: `El informe lleva ${veces(c.citasRotas, 'cita que no apunta', 'citas que no apuntan')} a ninguna afirmación comprobada.` }
  if (c.afirmaciones === 0) return { estado: 'texto', frase: c.fuentes === 0
    ? 'No se pudo leer ninguna fuente: no hay nada comprobado, solo texto.'
    : `Se leyeron ${veces(c.fuentes, 'fuente', 'fuentes')} y de ninguna salió una afirmación con su cita: no hay nada comprobado.` }
  if (c.comprobadas === 0) return { estado: 'falla', frase: `Ninguna de las ${veces(c.afirmaciones, 'afirmación', 'afirmaciones')} que dio la IA pasó la comprobación: sus citas no están en las fuentes${c.contraste.hecho ? ' o no las sostienen' : ''}.` }
  const parte = c.comprobadas / c.afirmaciones
  const cuenta = `${c.comprobadas} de ${veces(c.afirmaciones, 'afirmación', 'afirmaciones')} (${porCiento(parte)})`
  if (c.citasEnInforme === 0) return { estado: 'sin-pruebas', frase: `El informe no lleva ninguna cita, aunque ${cuenta} pasaron la comprobación.` }
  if (parte < UMBRAL_COMPROBADAS) return { estado: 'sin-pruebas', frase: `Solo ${cuenta} tenían su cita en la fuente. El informe lleva solo esas, pero con tanto descartado no se da por comprobado.` }
  if (c.frases > 0 && c.frasesSinFuente / c.frases > MAX_SIN_FUENTE) return { estado: 'sin-pruebas', frase: `${veces(c.frasesSinFuente, 'frase', 'frases')} de ${c.frases} van sin fuente: demasiado texto sin cita para darlo por comprobado.` }
  const contraste = c.contraste.hecho ? ` Otra IA (${c.contraste.con ?? 'de otro proveedor'}) vio que cada una se sigue de su cita.` : ''
  const sinFuente = c.frasesSinFuente ? ` ${veces(c.frasesSinFuente, 'frase va marcada', 'frases van marcadas')} «sin fuente».` : ''
  const choques = c.contradicciones ? ` Hay ${veces(c.contradicciones, 'contradicción', 'contradicciones')} entre fuentes, señaladas.` : ''
  return { estado: 'verificado', frase: `Las ${veces(c.citasEnInforme, 'cita', 'citas')} del informe están, letra a letra, en sus fuentes: ${cuenta} pasaron, con ${veces(c.fuentes, 'fuente', 'fuentes')} de ${veces(c.dominios, 'sitio', 'sitios')}.${contraste}${sinFuente}${choques}` }
}

/** El recibo de volver a mirar un informe guardado: sigue verificado solo si todas sus citas siguen en su sitio. */
export function reciboDeRecomprobacion(o: { siguen: number; cambiaron: number; muertas: number; citasRotas: number }): { estado: EstadoRecibo; frase: string } {
  const total = o.siguen + o.cambiaron + o.muertas
  if (o.citasRotas > 0) return { estado: 'falla', frase: `El informe guardado lleva ${veces(o.citasRotas, 'cita que ya no apunta', 'citas que ya no apuntan')} a nada: alguien lo cambió.` }
  if (total === 0) return { estado: 'texto', frase: 'Este informe no tiene citas que volver a mirar.' }
  if (o.cambiaron + o.muertas === 0) return { estado: 'verificado', frase: `Las ${veces(total, 'cita sigue', 'citas siguen')} en ${total === 1 ? 'su fuente' : 'sus fuentes'}, letra a letra.` }
  const partes = [o.cambiaron ? `${veces(o.cambiaron, 'ya no está', 'ya no están')} en su página (cambió)` : '', o.muertas ? `${veces(o.muertas, 'tiene', 'tienen')} el enlace caído` : ''].filter(Boolean)
  return { estado: 'falla', frase: `${o.siguen} de ${veces(total, 'cita sigue', 'citas siguen')} en su fuente; ${partes.join(' y ')}.` }
}
