// Las manos de documentos para el motor propio: crear .docx, .xlsx y .pptx y leerlos, SIEMPRE dentro de la copia de la
// tarea (la jaula `dentro()`), con permiso para escribir como cualquier otro fichero, y devolviendo el recibo a la IA para
// que arregle lo que falló antes de decir que terminó. No van en la mochila de serie: entran si la tarea pide documentos
// o si la persona las encendió (ipc.ts). Lo que pesan sus esquemas lo mide herramientas.test.ts.
import { tool, type ToolSet } from 'ai'
import { readFile } from 'node:fs/promises'
import { relative } from 'node:path'
import { z } from 'zod'
import { dentro } from '../motor-propio/herramientas'
import { esquemaDocumento, esquemaEsperado, esquemaHoja, esquemaPresentacion } from './esquemas'
import type { ServicioDocumentos } from './servicio'
import type { ReciboDocumento, TipoDocumento } from './tipos'

export type ManosDocumentos = {
  cwd: string
  servicio: ServicioDocumentos
  pedirPermiso(p: { titulo: string; clase: 'read' | 'search' | 'edit' | 'execute' }): Promise<boolean>
}
const MAX_LECTURA = 30_000

export type Mano = 'docx' | 'xlsx' | 'pptx'
/** Qué documentos pide la tarea: solo viajan esas herramientas (y leer_documento), sin que nadie las encienda. */
export function pideDocumentos(texto: string): Mano[] {
  const out: Mano[] = []
  if (/\.docx\b|\b(word|documento de texto)\b/i.test(texto)) out.push('docx')
  if (/\.(xlsx|csv)\b|\b(excel|hojas? de c[áa]lculo|spreadsheets?)\b/i.test(texto)) out.push('xlsx')
  if (/\.pptx\b|\b(powerpoint|presentaci[óo]n(es)?|diapositivas?|slides?|deck)\b/i.test(texto)) out.push('pptx')
  return out
}

/** Lo que la IA lee del recibo: corto, con lo que falló primero para que lo arregle. */
export function reciboParaLaIA(ruta: string, r: ReciboDocumento): string {
  const lineas = [`Creado ${ruta}. Recibo: ${r.estado}. ${r.frase}`]
  if (r.fallos.length) lineas.push('Arregla esto y vuelve a crearlo:', ...r.fallos.slice(0, 15).map((f) => `- ${f}`))
  if (r.sinComprobar.length) lineas.push('Sin comprobar (dilo al acabar):', ...r.sinComprobar.slice(0, 10).map((f) => `- ${f}`))
  return lineas.join('\n')
}

/** `solo`: las que viajan (de serie, todas). leer_documento va siempre: pesa poco. */
export function herramientasDocumentos(m: ManosDocumentos, solo: readonly Mano[] = ['docx', 'xlsx', 'pptx']): ToolSet {
  const crear = async (tipo: TipoDocumento, i: { ruta: string; spec: unknown; esperado?: unknown }) => {
    const abs = await dentro(m.cwd, i.ruta)
    if (!(await m.pedirPermiso({ titulo: `Crear ${i.ruta}`, clase: 'edit' }))) throw new Error(`No te dio permiso: Crear ${i.ruta}.`)
    // las imágenes también, solo de dentro de la copia (y relativas a ella)
    const r = await m.servicio.crear({ tipo, spec: i.spec, ruta: abs, esperado: i.esperado }, { leerImagen: leerImagenDentro(m.cwd) })
    if (!r.ok) throw new Error(r.error)
    return reciboParaLaIA(relative(m.cwd, abs) || i.ruta, r.recibo)
  }
  const ruta = z.string().min(1).describe('dentro de la copia')
  const todas: ToolSet = {
    crear_documento: tool({
      description: 'Crea un .docx (títulos, párrafos, listas, tablas, imágenes, saltos) y devuelve su recibo: Esme lo vuelve a abrir y comprueba que está lo pedido.',
      inputSchema: z.object({ ruta, spec: esquemaDocumento, esperado: esquemaEsperado.optional() }),
      execute: (i) => crear('docx', i),
    }),
    crear_hoja: tool({
      description: 'Crea un .xlsx (hojas, valores, fórmulas, formatos, anchos, filas fijas). Esme recalcula cada fórmula; pon `esperado` en los totales para que los compare.',
      inputSchema: z.object({ ruta, spec: esquemaHoja, esperado: esquemaEsperado.optional() }),
      execute: (i) => crear('xlsx', i),
    }),
    crear_presentacion: tool({
      description: 'Crea un .pptx (diapositivas con título, viñetas, imagen o tabla y notas) y devuelve su recibo: diapositivas pedidas, textos que no caben, imágenes.',
      inputSchema: z.object({ ruta, spec: esquemaPresentacion, esperado: esquemaEsperado.optional() }),
      execute: (i) => crear('pptx', i),
    }),
    leer_documento: tool({
      description: 'Lee el texto y las tablas de un .docx, .xlsx, .pptx o .csv de la copia.',
      inputSchema: z.object({ ruta }),
      execute: async ({ ruta: r }) => {
        const abs = await dentro(m.cwd, r)
        const l = await m.servicio.leer(abs)
        if (!l.ok) throw new Error(l.error)
        const t = l.lectura.texto
        return t.length > MAX_LECTURA ? t.slice(0, MAX_LECTURA) + '\n[… recortado]' : t
      },
    }),
  }
  const nombre = { docx: 'crear_documento', xlsx: 'crear_hoja', pptx: 'crear_presentacion' } as const
  return Object.fromEntries(Object.entries(todas).filter(([k]) => k === 'leer_documento' || solo.some((s) => nombre[s] === k)))
}

/** Para leer imágenes desde la copia (y solo de ahí). */
export const leerImagenDentro = (cwd: string) => async (r: string) => readFile(await dentro(cwd, r))
