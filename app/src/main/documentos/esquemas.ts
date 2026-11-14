// Lo que la IA rellena para crear un documento, validado. Los mismos esquemas viajan como herramientas (herramientas.ts):
// cortos a propósito, porque cada palabra de una descripción se paga en cada llamada.
import { z } from 'zod'

const imagen = z.object({
  ruta: z.string().min(1).describe('ruta de la imagen (png o jpg) dentro de la carpeta'),
  ancho: z.number().positive().max(4000).optional(), alto: z.number().positive().max(4000).optional(),
  texto: z.string().max(500).optional().describe('texto alternativo'),
})
const tabla = z.object({ cabecera: z.array(z.string()).max(50).optional(), filas: z.array(z.array(z.union([z.string(), z.number()])).max(50)).max(2000) })
const valor = z.union([z.number(), z.string(), z.boolean(), z.null()])

export const esquemaDocumento = z.object({
  titulo: z.string().max(300).optional(),
  bloques: z.array(z.discriminatedUnion('tipo', [
    z.object({ tipo: z.literal('titulo'), texto: z.string().min(1).max(500), nivel: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional() }),
    z.object({ tipo: z.literal('parrafo'), texto: z.string().max(20_000).optional(),
      trozos: z.array(z.object({ texto: z.string(), negrita: z.boolean().optional(), cursiva: z.boolean().optional(), subrayado: z.boolean().optional() })).max(200).optional(),
      alineacion: z.enum(['izquierda', 'centro', 'derecha', 'justificado']).optional() }),
    z.object({ tipo: z.literal('lista'), elementos: z.array(z.string().max(5000)).min(1).max(500), numerada: z.boolean().optional() }),
    z.object({ tipo: z.literal('tabla'), tabla }),
    z.object({ tipo: z.literal('imagen'), imagen }),
    z.object({ tipo: z.literal('salto') }),
  ])).min(1).max(2000),
})

const celda = z.object({
  celda: z.string().regex(/^[A-Za-z]{1,3}\d+$/, 'una celda como B3'),
  valor: valor.optional(), formula: z.string().max(8000).optional().describe('en inglés y con comas, sin «=»: SUM(B2:B9)'),
  formato: z.string().max(100).optional(), negrita: z.boolean().optional(),
  esperado: z.union([z.number(), z.string(), z.boolean()]).optional().describe('lo que debe dar: Esme lo recalcula y lo compara'),
})
export const esquemaHoja = z.object({
  hojas: z.array(z.object({
    nombre: z.string().min(1).max(31).regex(/^[^\\/?*[\]:]+$/, 'sin \\ / ? * [ ] :'),
    filas: z.array(z.array(valor).max(200)).max(10_000).optional().describe('desde A1; un texto que empieza por = es una fórmula'),
    celdas: z.array(celda).max(10_000).optional(),
    anchos: z.record(z.string().regex(/^[A-Za-z]{1,3}$/), z.number().positive().max(255)).optional(),
    formatos: z.record(z.string().regex(/^[A-Za-z]{1,3}(\d+(:[A-Za-z]{1,3}\d+)?)?$/), z.string().max(100)).optional(),
    fijarFilas: z.number().int().min(0).max(100).optional(), fijarColumnas: z.number().int().min(0).max(50).optional(),
    negritaPrimeraFila: z.boolean().optional(),
  })).min(1).max(50),
}).superRefine((s, ctx) => {
  const vistos = new Set<string>()
  for (const h of s.hojas) {
    if (vistos.has(h.nombre.toLowerCase())) ctx.addIssue({ code: 'custom', message: `dos hojas se llaman «${h.nombre}»` })
    vistos.add(h.nombre.toLowerCase())
  }
})

export const esquemaPresentacion = z.object({
  titulo: z.string().max(300).optional(),
  formato: z.enum(['16:9', '4:3']).optional(),
  diapositivas: z.array(z.object({
    titulo: z.string().max(300).optional(), subtitulo: z.string().max(500).optional(),
    vinetas: z.array(z.string().max(1000)).max(30).optional(),
    imagen: imagen.optional(), tabla: tabla.optional(), notas: z.string().max(10_000).optional(),
  })).min(1).max(300),
})

export const esquemaEsperado = z.object({
  celdas: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])).optional(),
  contiene: z.array(z.string().min(1).max(500)).max(200).optional(),
  secciones: z.array(z.string().min(1).max(500)).max(300).optional(),
  diapositivas: z.number().int().positive().optional(),
  paginas: z.number().int().positive().optional(),
  imagenes: z.number().int().min(0).optional(),
})
