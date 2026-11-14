// La herramienta del escritorio aislado para la IA del motor propio, de cualquier proveedor: `usar_escritorio` lleva un
// objetivo y el bucle entero (una IA con visión lo maneja, se pide permiso, otra empresa lo juzga) devuelve el recibo.
// Una sola herramienta y un esquema corto: no va en la mochila de serie, solo si la tarea lo pide o la persona la
// encendió (ipc.ts). Lo que pesa su esquema lo mide herramienta.test.ts.
import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import type { ResultadoUso } from './tipos'

/** ¿Pide esta tarea manejar un programa con ventanas? Estrecho: lo que solo se hace con ratón y teclado. */
export function pideEscritorio(texto: string): boolean {
  return /\b(escritorio (aislado|virtual)|programa (gr[áa]fico|de escritorio)|aplicaci[óo]n de escritorio|interfaz gr[áa]fica|usa(r)? (el|un) ordenador|controla(r)? (el|un) ordenador|maneja(r)? (el|un) (programa|ordenador)|con (el )?rat[óo]n y (el )?teclado|desktop app|computer use|gui app)\b/i.test(texto)
}

export const ENTRADA_ESCRITORIO = z.object({
  objetivo: z.string().min(3).max(1000).describe('lo que tiene que verse en la pantalla al acabar'),
  texto: z.string().max(200).optional().describe('texto que tiene que leerse en pantalla'),
  programa: z.string().max(200).optional().describe('abrirlo antes'),
  args: z.array(z.string().max(500)).max(20).optional(),
  maxPasos: z.number().int().min(1).max(30).optional(),
})

const DESCRIPCION = 'Maneja programas con ventanas en un escritorio Linux aislado (otra pantalla, sin tus sesiones): una IA con visión mira, '
  + 'pulsa y teclea hasta el objetivo, lo que no se deshace pide permiso, y una IA de otra empresa juzga la captura final. Devuelve el recibo.'

export type UsoHerramienta = ({ ok: true } & ResultadoUso) | { ok: false; error: string }

export function resumenUso(r: UsoHerramienta): string {
  if (!r.ok) return `No se pudo: ${r.error}`
  const coste = r.coste !== undefined ? `, ${r.coste < 0.01 ? '<0,01' : r.coste.toFixed(2).replace('.', ',')} $` : ''
  const ultimos = r.recibo.objetivos.lista.map((o) => `${o.veredicto}: ${o.porque}`)
  return [
    `${r.fin}: ${r.motivo}`,
    `Recibo (${r.recibo.estado}): ${r.recibo.frase}`,
    `${r.pasos} acciones con ${r.modelo}, ${(r.ms / 1000).toFixed(1).replace('.', ',')} s, ${r.fichas.entrada + r.fichas.salida} fichas${coste}.`,
    ...ultimos,
  ].join('\n')
}

export function herramientaEscritorio(m: { usar(o: z.infer<typeof ENTRADA_ESCRITORIO>, señal?: AbortSignal): Promise<UsoHerramienta> }): ToolSet {
  return {
    usar_escritorio: tool({
      description: DESCRIPCION,
      inputSchema: ENTRADA_ESCRITORIO,
      execute: async (o, { abortSignal }) => resumenUso(await m.usar(o, abortSignal)),
    }),
  }
}
