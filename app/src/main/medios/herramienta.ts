// Las herramientas `crear_imagen`, `crear_voz` y `crear_video`. No van en la mochila de serie: sus esquemas pesan unas
// FICHAS_ESQUEMA fichas en cada llamada, y crear cuesta dinero de la persona. Viajan en la conversación si las encendiste
// o si tu mensaje pide una imagen, una voz o un vídeo; en las tareas, solo si las encendiste para ellas.
import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import type { PreferenciasInvestigar } from '../investigar/tipos'
import type { EstadoMedio, TipoCreable } from './tipos'

const PROVEEDOR = z.string().max(40).optional().describe('El proveedor que pidió la persona (openai, google, local). Sin él, Esme elige el más barato que lo haga.')
const CONFIRMADO = z.boolean().optional().describe('Pon true solo cuando la persona ya vio el precio y dijo que sí. Sin él, solo se calcula el precio y no se gasta nada.')

export const ESQUEMAS = {
  crear_imagen: z.object({
    pedido: z.string().min(3).max(4_000).describe('Lo que tiene que salir, completo. El texto que deba leerse en la imagen, entre «comillas».'),
    tamano: z.string().regex(/^\d+x\d+$/).optional().describe('Tamaño exacto, p. ej. 1024x1024.'),
    proporcion: z.string().regex(/^\d+:\d+$/).optional().describe('Proporción, p. ej. 16:9.'),
    cantidad: z.number().int().min(1).max(4).optional(),
    proveedor: PROVEEDOR, confirmado: CONFIRMADO,
  }),
  crear_voz: z.object({
    texto: z.string().min(1).max(4_000).describe('El texto que tiene que decir, tal cual.'),
    voz: z.string().max(40).optional(), formato: z.enum(['mp3', 'wav']).optional(), idioma: z.string().max(10).optional().describe('es, en…'),
    proveedor: PROVEEDOR, confirmado: CONFIRMADO,
  }),
  crear_video: z.object({
    pedido: z.string().min(3).max(4_000).describe('Lo que tiene que pasar en el vídeo.'),
    segundos: z.number().int().min(1).max(60).optional(), resolucion: z.string().regex(/^\d+x\d+$/).optional(), proporcion: z.string().regex(/^\d+:\d+$/).optional(),
    proveedor: PROVEEDOR, confirmado: CONFIRMADO,
  }),
}
export type NombreHerramienta = keyof typeof ESQUEMAS
export const TIPO_DE: Record<NombreHerramienta, TipoCreable> = { crear_imagen: 'imagen', crear_voz: 'voz', crear_video: 'video' }

const COMUN = ' Cuesta dinero de la persona: llama primero sin «confirmado» para saber el precio, díselo y espera su sí. Lo creado vuelve con su recibo '
  + '(otra IA lo comprueba): si no es «verificado», díselo.'
export const DESCRIPCIONES: Record<NombreHerramienta, string> = {
  crear_imagen: 'Crea imágenes con el proveedor de la persona; una IA de otra empresa mira si cumplen lo pedido (texto, cantidades, colores).' + COMUN,
  crear_voz: 'Convierte un texto en voz (audio); otro proveedor lo vuelve a transcribir y se compara palabra a palabra.' + COMUN,
  crear_video: 'Crea un vídeo corto (hoy, con Veo de Google); se mide su duración y una IA de otra empresa mira sus fotogramas.' + COMUN,
}

/** Lo que pesan las tres en cada llamada (≈ 4 letras por ficha): se dice en `proveedores()` y en la especificación. */
export const FICHAS_ESQUEMA = Math.ceil((Object.keys(ESQUEMAS) as NombreHerramienta[])
  .reduce((n, k) => n + k.length + DESCRIPCIONES[k].length + JSON.stringify(z.toJSONSchema(ESQUEMAS[k])).length, 0) / 4)

/** Del argumento de la herramienta al pedido del servicio. */
export function pedidoDeHerramienta(nombre: NombreHerramienta, a: Record<string, unknown>): { tipo: TipoCreable; pedido: string; opciones: Record<string, unknown> } {
  const { pedido, texto, ...opciones } = a
  return { tipo: TIPO_DE[nombre], pedido: String(pedido ?? texto ?? ''), opciones }
}

export type HacerMedio = (nombre: NombreHerramienta, a: Record<string, unknown>, o: { toolCallId: string }) => Promise<string>
export function herramientasMedios(hacer: HacerMedio): ToolSet {
  const t = (n: NombreHerramienta) => tool({ description: DESCRIPCIONES[n], inputSchema: ESQUEMAS[n] as z.ZodType<Record<string, unknown>>, execute: (a, o) => hacer(n, a, o) })
  return { crear_imagen: t('crear_imagen'), crear_voz: t('crear_voz'), crear_video: t('crear_video') }
}

/** Lo que recibe la IA: el recibo primero (no se puede presentar como comprobado lo que no lo es). */
export function resumenMedio(e: EstadoMedio | null, presupuesto: (e: EstadoMedio) => string): string {
  if (!e) return 'No se pudo crear.'
  if (e.estado === 'presupuesto') return `${presupuesto(e)} No se ha creado nada. Díselo a la persona y, si dice que sí, vuelve a llamar con confirmado: true.`
  if (e.estado === 'fallo') return `No se pudo crear: ${e.error ?? 'sin motivo'}.`
  if (e.estado !== 'lista' || !e.recibo) return 'Sigue creándose.'
  const r = e.recibo
  const coste = r.coste.generar === null ? 'precio desconocido' : `${(r.coste.generar + (r.coste.comprobar ?? 0)).toFixed(4)} $ estimados`
  return [`Recibo: ${r.estado}. ${r.frase}`, `Guardado en: ${e.ficheros.join(', ') || '(nada)'}`, `Lo hizo ${r.generador}${r.comprobador ? `; lo comprobó ${r.comprobador}` : ''}. Coste: ${coste}.`,
    'Cuéntaselo a la persona; si el recibo no es «verificado», díselo tal cual.'].join('\n')
}

// «hazme una imagen», «un logo», «léelo en voz alta», «un vídeo de…»: el mensaje pide crear un medio
const PIDE = /\b(imagen(es)?|ilustraci[oó]n|dibuj[oa]|logo(tipo)?|cartel|p[oó]ster|portada|foto(graf[ií]a)?|en voz alta|loc[uú]ci[oó]n|narra(ci[oó]n|r|lo)?|audio|voz|podcast|v[ií]deo|clip|image|picture|speech|voice[- ]?over|video)\b/i
/** ¿Viajan en esta conversación? Si la persona las encendió, o si el mensaje lo pide. */
export const viajanEnConversacion = (p: PreferenciasInvestigar, ultimoMensaje: string): boolean => p.enConversacion || PIDE.test(ultimoMensaje)
