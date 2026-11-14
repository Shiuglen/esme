// Las herramientas del navegador de verdad para la IA (motor propio y conversación), de cualquier proveedor. Nombres
// claros y esquemas cortos: una acción es un objeto plano (pesa menos que una unión) y `navegador_actuar` acepta
// varias. No van en la mochila de serie: entran si la tarea o el mensaje navegan, o si la persona las encendió
// (ipc.ts). Lo que pesan sus esquemas lo mide herramientas.test.ts.
import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import { OPS } from './acciones'
import { recorrer, type Decisor, type Escritor } from './decisor'
import type { PedirPermiso, SesionNavegador } from './sesion'
import type { ResultadoAccion } from './tipos'

export type ManosNavegador = {
  /** La sesión de esta tarea o conversación (se crea al usarla, en su propia partición). */
  sesion(): Promise<SesionNavegador>
  /** Lo que tiene consecuencias pasa por aquí: «te necesita». */
  pedirPermiso: PedirPermiso
  /** El decisor barato y el modelo grande para `navegador_hacer`; sin ellos, esa herramienta no viaja. */
  decisores?(): Promise<{ decisor: Decisor; grande: Decisor & Escritor } | null>
}

/** ¿Pide navegar este texto? Estrecho: solo lo que de verdad necesita una página con JavaScript o formularios. */
export function pideNavegador(texto: string): boolean {
  return /\b(navega|navegar|navegador|navegaci[óo]n web|rellena|rellenar|formulario|inicia(r)? sesi[óo]n en|haz clic|pulsa en|entra en (la )?(web|p[áa]gina)|abre (la )?(web|p[áa]gina)|reserva en|browse|fill (in|out)|log ?in to|web ?form)\b/i.test(texto)
}

const ACCION = z.object({
  op: z.enum(OPS as [string, ...string[]]),
  ref: z.string().optional().describe('e7'),
  texto: z.string().max(4000).optional(),
  opcion: z.string().optional(),
  marcado: z.boolean().optional(),
  enviar: z.boolean().optional().describe('Intro tras escribir'),
  tecla: z.string().optional(),
  hacia: z.enum(['abajo', 'arriba']).optional(),
  url: z.string().optional(),
  pestana: z.string().optional(),
  cerrar: z.string().optional(),
  ms: z.number().int().optional(),
})

const lineaResultado = (h: ResultadoAccion) => `${h.ok ? (h.comprobada ? '✓' : '·') : '✗'} ${h.linea}${h.nota ? ` — ${h.nota}` : ''}`

export function herramientasNavegador(m: ManosNavegador): ToolSet {
  const todas: ToolSet = {
    navegador_abrir: tool({
      description: 'Abre una dirección en un navegador de verdad, aislado de tus sesiones, y da la foto de la página: lo que se puede tocar con su referencia (e1, e2…) y el texto a la vista.',
      inputSchema: z.object({ url: z.string(), nueva: z.boolean().optional().describe('en otra pestaña') }),
      execute: async ({ url, nueva }) => (await (await m.sesion()).abrir(url, { nueva })).texto,
    }),
    navegador_foto: tool({
      description: 'La foto de la página de ahora (referencias nuevas). entera: también el texto fuera de la vista; captura: además, la imagen.',
      inputSchema: z.object({ entera: z.boolean().optional(), captura: z.boolean().optional() }),
      execute: async ({ entera, captura }) => {
        const r = await (await m.sesion()).foto({ todo: entera, captura })
        return { texto: r.foto.texto, ...(r.captura ? { captura: Buffer.from(r.captura.png).toString('base64'), sha256: r.captura.sha256 } : {}) }
      },
      toModelOutput: ({ output }) => {
        const o = output as { texto: string; captura?: string; sha256?: string }
        return o.captura
          ? { type: 'content', value: [{ type: 'text', text: `${o.texto}\n(captura sha256 ${o.sha256})` }, { type: 'file', mediaType: 'image/png', data: { type: 'data', data: o.captura } }] }
          : { type: 'text', value: o.texto }
      },
    }),
    navegador_actuar: tool({
      description: 'Hace una o varias acciones por referencia, en orden: clic, escribir, elegir, marcar, encima, tecla, desplazar, esperar (texto, url, ref o carga; ms), atras, adelante, pestana (url, pestana o cerrar) y descargar. '
        + 'Cada una se comprueba; la tanda se para si la página cambia. Comprar, pagar, enviar datos sensibles o descargar piden permiso. Devuelve qué salió y la foto nueva.',
      inputSchema: z.object({ acciones: z.array(ACCION).min(1).max(10) }),
      execute: async ({ acciones }) => {
        const r = await (await m.sesion()).actuar(acciones as never, m.pedirPermiso)
        return [...r.hechas.map(lineaResultado), ...(r.parada ? [`Parada: ${r.parada}`] : []), '', r.foto.texto].join('\n')
      },
    }),
    navegador_comprobar: tool({
      description: 'Comprueba a máquina un objetivo en la página de ahora (contiene un texto, la dirección incluye algo, o hay un elemento con ese rol, nombre y estado). Úsala antes de decir que terminaste: va al recibo.',
      inputSchema: z.object({ contiene: z.string().optional(), url: z.string().optional(), rol: z.string().optional(), nombre: z.string().optional(), estado: z.string().optional() }),
      execute: async ({ contiene, url, rol, nombre, estado }) => {
        const s = await m.sesion()
        const r = await s.comprobar({ ...(contiene ? { contiene } : {}), ...(url ? { url } : {}), ...(nombre ? { elemento: { nombre, ...(rol ? { rol } : {}), ...(estado ? { estado } : {}) } } : {}) })
        return `${r.pasa ? 'Pasa' : 'No pasa'}: ${r.detalle}\nRecibo: ${s.recibo().frase}`
      },
    }),
    navegador_hacer: tool({
      description: 'Lleva la página hasta una meta sola, con pocas llamadas: un decisor barato elige los pasos y el modelo grande solo escribe los textos. Da el objetivo para que el recibo lo compruebe.',
      inputSchema: z.object({ meta: z.string().min(3).max(1000), contiene: z.string().optional(), url: z.string().optional() }),
      execute: async ({ meta, contiene, url }) => {
        const d = await m.decisores?.()
        if (!d) return 'No hay un modelo con sitio para decidir: usa navegador_actuar.'
        const objetivo = contiene || url ? { ...(contiene ? { contiene } : {}), ...(url ? { url } : {}) } : undefined
        const r = await recorrer(meta, { sesion: await m.sesion(), ...d, permiso: m.pedirPermiso, ...(objetivo ? { objetivo } : {}) })
        return [`${r.estado}${r.motivo ? `: ${r.motivo}` : ''} (${r.ciclos} vueltas)`, ...r.historial.slice(-12), `Recibo: ${r.recibo.frase}`].join('\n')
      },
    }),
  }
  if (!m.decisores) delete todas.navegador_hacer
  return todas
}
