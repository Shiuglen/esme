// La herramienta `investigar` para la conversación. Solo viaja si la persona la encendió o si el mensaje pide investigar
// (preferencias.ts): su esquema pesa unas FICHAS_ESQUEMA fichas en cada llamada, y no se pagan por si acaso.
import { tool } from 'ai'
import { z } from 'zod'
import type { NivelEsfuerzo } from '../esfuerzo/niveles'
import type { EstadoInvestigacion } from './tipos'

export const DESCRIPCION = 'Investiga a fondo en la web: parte la pregunta, lee varias fuentes y devuelve un informe donde cada '
  + 'afirmación lleva una cita literal que Esme comprobó, letra a letra, en el texto descargado de su fuente. Tarda minutos y gasta '
  + 'fichas: úsala solo cuando la persona pida investigar algo con fuentes, no para un dato suelto (para eso, buscar_en_internet).'
export const ESQUEMA = z.object({
  pregunta: z.string().min(3).max(2_000).describe('Lo que hay que investigar, completo y en una frase.'),
  esfuerzo: z.enum(['rapido', 'normal', 'a-fondo', 'maximo']).optional().describe('rapido: 3 fuentes; normal: 6; a-fondo: 12 y otra IA revisa; maximo: 25.'),
})
/** Lo que pesa el esquema en cada llamada (≈ 4 caracteres por ficha): se dice en la especificación. */
export const FICHAS_ESQUEMA = Math.ceil((DESCRIPCION.length + JSON.stringify(z.toJSONSchema(ESQUEMA)).length + 'investigar'.length) / 4)

const MAX_INFORME = 12_000

/** Lo que recibe la IA de la conversación: el recibo primero (no se puede presentar como comprobado lo que no lo es). */
export function resumenParaConversacion(e: EstadoInvestigacion | null): string {
  if (!e) return 'No se pudo empezar la investigación.'
  if (e.estado === 'parada') return 'La investigación se paró antes de acabar.'
  if (e.estado === 'fallo') return `La investigación falló: ${e.error ?? 'sin motivo'}.`
  if (e.estado !== 'lista' || !e.recibo) return 'La investigación sigue en marcha.'
  const informe = (e.informe ?? '').length > MAX_INFORME ? `${e.informe!.slice(0, MAX_INFORME)}\n…(sigue en el fichero)` : e.informe ?? ''
  return [
    `Recibo: ${e.recibo.estado}. ${e.recibo.frase}`,
    `Guardado en: ${e.carpeta ?? '(sin carpeta)'} (informe.md y fuentes.json).`,
    'Cuéntaselo a la persona sin añadir afirmaciones que no estén en el informe; si el recibo no es «verificado», díselo.',
    '',
    informe,
  ].join('\n')
}

export type Investigador = (pregunta: string, esfuerzo?: NivelEsfuerzo) => Promise<EstadoInvestigacion | null>
export const herramientaInvestigar = (hacer: (a: z.infer<typeof ESQUEMA>, o: { toolCallId: string }) => Promise<string>) =>
  tool({ description: DESCRIPCION, inputSchema: ESQUEMA, execute: hacer })
