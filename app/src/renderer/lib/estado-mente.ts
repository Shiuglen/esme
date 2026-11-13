// Un solo nombre, y la verdad, para el estado de tu mente (9-nov). Antes había cinco maneras de decirlo («sin cerebro»,
// «apagada», «despertando», «no encuentro tu cerebro», «el cerebro está apagado») y dos prometían cosas que no pasan:
// «enciéndela» (no hay botón para encenderla) y «vuelvo a conectar sola» (no siempre: si el cerebro no llega a arrancar,
// o hay otra Esme abierta, la app no lo vuelve a intentar). Aquí vive lo que se dice; quien lo enseña solo elige el tamaño.
import type { EstadoMente } from './bridge'
import { cifra } from './cifras'

export const MENTE = {
  conectando: { corto: 'cargando', titulo: 'La memoria se está cargando…', texto: 'Tarda unos segundos la primera vez.' },
  apagado: {
    corto: 'sin conexión',
    titulo: 'Memoria sin conexión',
    texto: 'Si no vuelve en un minuto, cierra Esme y ábrela de nuevo. Tus recuerdos siguen guardados en tu ordenador.',
  },
} as const

/** Lo que dice una línea cuando la mente no está viva; con la mente viva no hay nada que avisar. */
export const avisoMente = (estado: EstadoMente): string | null =>
  estado === 'viva' ? null : estado === 'conectando' ? MENTE.conectando.titulo : `${MENTE.apagado.titulo}. ${MENTE.apagado.texto}`

/** La etiqueta corta (la barra de arriba, la tira de la portada). */
export const etiquetaMente = (estado: EstadoMente, recuerdos: number | null): string =>
  estado === 'viva' ? `${cifra(recuerdos ?? 0)} recuerdos` : MENTE[estado].corto
