// Programar desde la caja de Inicio (13-nov). La agenda ya aceptaba «cada N minutos» y un esfuerzo (PR #83); faltaba
// poder pedirlo donde se pide todo. Lo que eliges junto a la caja (cuándo, con qué IA, en qué carpeta y con qué esfuerzo)
// se convierte aquí en la orden que guarda la agenda (main/taller/agenda.ts → NuevoProgramado), o en el motivo por el
// que no se puede. Puro: la caja (v1/ProgramarCaja.tsx) solo lo pinta.
import type { Cuando, NuevoProgramado } from '../../main/taller/agenda'
import type { Esfuerzo } from '../../main/taller/esfuerzo'
import { NOMBRE_NIVEL } from '../../main/esfuerzo/niveles'
import { fraseCuando, momentoDePartida, reglaDe, type Programa } from '../taller/cuando'

/** Las tres formas de programar desde la caja. */
export type ModoPrograma = 'una' | 'diaria' | 'cada'
export const MODOS_PROGRAMA: readonly { id: ModoPrograma; texto: string }[] = [{ id: 'una', texto: 'Una vez' }, { id: 'diaria', texto: 'Cada día' }, { id: 'cada', texto: 'Cada cierto tiempo' }]
export const modoDe = (p: Programa): ModoPrograma => (p.modo === 'diaria' || p.modo === 'cada' ? p.modo : 'una')
/** De dónde parte cada forma al elegirla: mañana a las 9:00, cada día a las 9:00 o cada 30 minutos. */
export const programaDePartida = (modo: ModoPrograma, ahora: number): Programa =>
  modo === 'una' ? { modo: 'una', momento: momentoDePartida(ahora) } : modo === 'diaria' ? { modo: 'diaria', hora: '09:00', laborables: false } : { modo: 'cada', cada: 30, unidad: 'minutos' }

/** Lo programado lo hace una sola IA cada vez: «Máximo» (varias a la vez) cuenta como «A fondo». */
export const esfuerzoProgramado = (e: Esfuerzo): Esfuerzo => (e === 'maximo' ? 'a-fondo' : e)

const minuscula = (x: string) => x.charAt(0).toLowerCase() + x.slice(1)

/** Cuántas veces al día se hará lo que se repite cada cierto tiempo: es lo que se gasta, y «cada 30 minutos» no lo deja
 *  ver (son 48). null si es una al día o menos, o si no va por intervalos: ahí el «cuándo» ya lo dice. */
export function vecesAlDia(c: Cuando): string | null {
  if (c.tipo !== 'cada') return null
  const n = (24 * 60) / c.minutos
  return n < 2 ? null : Number.isInteger(n) ? `${n} veces al día` : `unas ${Math.round(n)} veces al día`
}

/** Lo elegido, dicho antes de programar: «Se hará cada 30 minutos, con esfuerzo normal: 48 veces al día.» O por qué no vale. */
export function vistaDePrograma(programa: Programa, esfuerzo: Esfuerzo, ahora: number): { ok: true; cuando: string; frase: string } | { ok: false; motivo: string } {
  const r = reglaDe(programa, ahora)
  if (!r.ok) return r
  const cuando = minuscula(fraseCuando(r.cuando, ahora)), veces = vecesAlDia(r.cuando)
  return { ok: true, cuando, frase: `Se hará ${cuando}, con esfuerzo ${minuscula(NOMBRE_NIVEL[esfuerzoProgramado(esfuerzo)])}${veces ? `: ${veces}` : ''}.` }
}

/** `motor`: la IA elegida; sin ella (Automático), la que tenga sitio cada vez que toque. */
export type PedidoPrograma = { texto: string; motor?: string; carpeta: string | null; programa: Programa; esfuerzo: Esfuerzo }
/** La orden para `bridge.taller.programar`, con la frase de lo que quedó programado. */
export function ordenDeAgenda(p: PedidoPrograma, ahora: number): { ok: true; orden: NuevoProgramado; cuando: string } | { ok: false; motivo: string } {
  const texto = p.texto.trim()
  if (!texto) return { ok: false, motivo: 'Escribe qué tiene que hacer.' }
  const r = reglaDe(p.programa, ahora)
  if (!r.ok) return r
  return { ok: true, orden: { motor: p.motor ?? null, carpeta: p.carpeta, texto, cuando: r.cuando, esfuerzo: esfuerzoProgramado(p.esfuerzo) }, cuando: minuscula(fraseCuando(r.cuando, ahora)) }
}
