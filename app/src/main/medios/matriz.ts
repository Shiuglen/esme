// Qué puede crear y oír cada proveedor que tengas conectado, cuánto cuesta y a quién elige Esme. Puro.
//
// Neutral: no hay proveedor de la casa. Si eliges uno, va ese; si no, el más barato de los que tienes que lo haga. Y quien
// comprueba nunca es quien generó: la voz la vuelve a oír OTRO proveedor (o, si no hay, otro modelo, o el oído local de
// la memoria), y la imagen la juzga una IA con visión de otra empresa.
//
// Los modelos salen de lo que trae AI SDK 7 instalado (@ai-sdk/openai y @ai-sdk/google tienen imagen, voz y transcripción;
// solo Google, vídeo; Anthropic, nada de esto). models.dev no da precios por imagen, minuto o segundo, así que van en
// una tabla con fecha y fuente: son estimaciones para avisar antes de gastar, no una factura.
import type { TipoMedio } from './tipos'

export type UnidadPrecio = 'imagen' | 'minuto' | 'segundo'
/** Dólares por unidad. null: no se sabe (se dice así, nunca se inventa). */
export type Precio = { usd: number; por: UnidadPrecio } | null

export type ModeloMedio = { proveedor: string; modelo: string; tipo: TipoMedio; nombre: string; precio: Precio }

export const PRECIOS = { fecha: '2026-11-13', fuente: 'páginas de precios públicas de OpenAI y Google, según lo que Esme sabía el 13-nov-2026 (sin consultar en red): son estimaciones' }

/** El proveedor «local»: la voz y el oído de la memoria, en tu ordenador. Gratis y sin salir a internet. */
export const LOCAL = 'local'

// Ordenados de más barato a más caro dentro de cada proveedor y tipo
export const MODELOS_MEDIOS: readonly ModeloMedio[] = [
  { proveedor: 'openai', modelo: 'gpt-image-1-mini', tipo: 'imagen', nombre: 'GPT Image 1 mini', precio: { usd: 0.011, por: 'imagen' } },
  { proveedor: 'openai', modelo: 'gpt-image-1', tipo: 'imagen', nombre: 'GPT Image 1', precio: { usd: 0.042, por: 'imagen' } },
  { proveedor: 'google', modelo: 'gemini-2.5-flash-image', tipo: 'imagen', nombre: 'Gemini 2.5 Flash Image', precio: { usd: 0.039, por: 'imagen' } },
  { proveedor: 'openai', modelo: 'gpt-4o-mini-tts', tipo: 'voz', nombre: 'GPT-4o mini TTS', precio: { usd: 0.015, por: 'minuto' } },
  { proveedor: 'openai', modelo: 'tts-1', tipo: 'voz', nombre: 'TTS-1', precio: { usd: 0.0135, por: 'minuto' } },   // 15 $/1M letras ≈ 900 letras/min
  { proveedor: 'google', modelo: 'gemini-2.5-flash-preview-tts', tipo: 'voz', nombre: 'Gemini 2.5 Flash TTS', precio: { usd: 0.015, por: 'minuto' } },
  { proveedor: LOCAL, modelo: 'piper', tipo: 'voz', nombre: 'La voz de tu memoria (en tu ordenador)', precio: { usd: 0, por: 'minuto' } },
  { proveedor: 'openai', modelo: 'gpt-4o-mini-transcribe', tipo: 'transcripcion', nombre: 'GPT-4o mini Transcribe', precio: { usd: 0.003, por: 'minuto' } },
  { proveedor: 'openai', modelo: 'whisper-1', tipo: 'transcripcion', nombre: 'Whisper', precio: { usd: 0.006, por: 'minuto' } },
  { proveedor: 'google', modelo: 'gemini-3.5-transcribe', tipo: 'transcripcion', nombre: 'Gemini 3.5 Transcribe', precio: null },
  { proveedor: LOCAL, modelo: 'whisper-local', tipo: 'transcripcion', nombre: 'El oído de tu memoria (en tu ordenador)', precio: { usd: 0, por: 'minuto' } },
  { proveedor: 'google', modelo: 'veo-3.1-fast-generate-preview', tipo: 'video', nombre: 'Veo 3.1 Fast', precio: { usd: 0.15, por: 'segundo' } },
  { proveedor: 'google', modelo: 'veo-3.1-generate-preview', tipo: 'video', nombre: 'Veo 3.1', precio: { usd: 0.4, por: 'segundo' } },
]

/** Lo que puedes usar ya: los modelos de los proveedores conectados (y los locales, si la memoria está en marcha). */
export function disponibles(conectados: Iterable<string>, tabla: readonly ModeloMedio[] = MODELOS_MEDIOS): ModeloMedio[] {
  const si = new Set(conectados)
  return tabla.filter((m) => si.has(m.proveedor))
}

export type Capacidades = Record<TipoMedio, ModeloMedio[]>
/** La matriz: por tipo, qué modelos tienes. */
export function matriz(conectados: Iterable<string>, tabla: readonly ModeloMedio[] = MODELOS_MEDIOS): Capacidades {
  const d = disponibles(conectados, tabla)
  return { imagen: d.filter((m) => m.tipo === 'imagen'), voz: d.filter((m) => m.tipo === 'voz'), transcripcion: d.filter((m) => m.tipo === 'transcripcion'), video: d.filter((m) => m.tipo === 'video') }
}

/** Lo que entra en la estimación: cuántas imágenes, cuántas letras de texto o cuántos segundos de vídeo. */
export type Cantidad = { imagenes?: number; letras?: number; segundos?: number }
/** Letras por minuto de voz hablada (≈ 150 palabras por minuto): para pasar un texto a minutos antes de generarlo. */
export const LETRAS_POR_MINUTO = 900

/** Precio estimado en dólares, o null si el modelo no tiene precio conocido. */
export function estimar(m: Pick<ModeloMedio, 'precio'>, c: Cantidad): number | null {
  const p = m.precio
  if (!p) return null
  const unidades = p.por === 'imagen' ? (c.imagenes ?? 1)
    : p.por === 'minuto' ? (c.segundos !== undefined ? c.segundos / 60 : (c.letras ?? 0) / LETRAS_POR_MINUTO)
    : (c.segundos ?? 0)
  return Math.round(p.usd * unidades * 10_000) / 10_000
}

const coste = (m: ModeloMedio) => m.precio?.usd ?? Number.POSITIVE_INFINITY   // sin precio conocido, al final

/** Elige el modelo: el que pidas si lo tienes; si no, el más barato de los disponibles para ese tipo (a igualdad, el
 *  primero de la tabla). `evitar`: proveedores que no valen (p. ej. «local» si la tarea no lo permite). */
export function elegir(tipo: TipoMedio, opciones: readonly ModeloMedio[], pref: { proveedor?: string; modelo?: string; evitar?: string[] } = {}):
  { ok: true; modelo: ModeloMedio } | { ok: false; error: string } {
  const delTipo = opciones.filter((m) => m.tipo === tipo && !pref.evitar?.includes(m.proveedor))
  if (pref.proveedor || pref.modelo) {
    const m = delTipo.find((x) => (!pref.proveedor || x.proveedor === pref.proveedor) && (!pref.modelo || x.modelo === pref.modelo))
    return m ? { ok: true, modelo: m } : { ok: false, error: `No tienes conectado ${[pref.proveedor, pref.modelo].filter(Boolean).join(' · ')} para ${NOMBRE_TIPO[tipo]}.` }
  }
  if (!delTipo.length) return { ok: false, error: `Ninguna de tus conexiones sabe hacer ${NOMBRE_TIPO[tipo]}. ${QUIEN_PUEDE[tipo]}` }
  return { ok: true, modelo: [...delTipo].sort((a, b) => coste(a) - coste(b))[0] }
}

export const NOMBRE_TIPO: Record<TipoMedio, string> = { imagen: 'imágenes', voz: 'voz', transcripcion: 'transcripción', video: 'vídeo' }
const QUIEN_PUEDE: Record<TipoMedio, string> = {
  imagen: 'Conecta una clave de OpenAI o de Google en Ajustes.',
  voz: 'Conecta una clave de OpenAI o de Google en Ajustes, o enciende la memoria (su voz es local y gratis).',
  transcripcion: 'Conecta una clave de OpenAI o de Google en Ajustes, o enciende la memoria (su oído es local y gratis).',
  video: 'Hoy solo Google (Veo) lo hace: conecta su clave en Ajustes.',
}

/** Quién vuelve a oír una voz: otro proveedor si lo hay (el más barato), si no otro modelo del mismo; nunca nadie si no
 *  hay transcripción. Así quien comprueba no comparte los fallos de quien generó. */
export function elegirOido(generador: Pick<ModeloMedio, 'proveedor'>, opciones: readonly ModeloMedio[]): { modelo: ModeloMedio; otroProveedor: boolean } | null {
  const oidos = opciones.filter((m) => m.tipo === 'transcripcion').sort((a, b) => coste(a) - coste(b))
  const otro = oidos.find((m) => m.proveedor !== generador.proveedor)
  if (otro) return { modelo: otro, otroProveedor: true }
  return oidos[0] ? { modelo: oidos[0], otroProveedor: false } : null
}

/** La empresa detrás de un modelo de texto: `openrouter/openai/gpt-4o` es de OpenAI aunque llegue por OpenRouter. */
export function empresaDe(id: string): string {
  const partes = id.split('/')
  return (partes.length >= 3 ? partes[1] : partes[0]).toLowerCase()
}

/** El juez de una imagen: una IA con visión de otra empresa que la que la generó. Primero las que sabemos que ven
 *  imágenes; las que no se sabe, después; las que sabemos que no, nunca. null si no hay ninguna. */
export function elegirJuez<T extends { id: string }>(modelos: readonly T[], empresaGeneradora: string, veImagenes: (id: string) => boolean | undefined): T | null {
  const otras = modelos.filter((m) => empresaDe(m.id) !== empresaGeneradora.toLowerCase() && veImagenes(m.id) !== false)
  return otras.find((m) => veImagenes(m.id) === true) ?? otras[0] ?? null
}
