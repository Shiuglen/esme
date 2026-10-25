// La sesión del motor propio (spec 2026-10-25-esme-motor-propio): la misma interfaz que cualquier motor del Taller
// (SesionMotor), con el bucle de Esme dentro de la app. Anuncia sus modelos —con ellos el Taller cambia de modelo cuando
// uno se agota—, guarda la conversación entre turnos, cancela con AbortSignal y lanza el error del proveedor tal cual
// para que el Taller lo clasifique (cuota, ritmo, sesión) y haga lo suyo: otro modelo, esperar o el relevo.
import { generateText, stepCountIs, streamText, tool, type LanguageModel, type ModelMessage, type StopCondition, type ToolCallRepairFunction, type ToolSet } from 'ai'
import { z } from 'zod'
import { entornoDelAgente } from '../motores/sesion-acp'
import type { AbrirSesion, SesionMotor } from '../taller/taller'
import { consultarModelos, elegirConsultados, type Generar } from './consulta'
import { herramientasDeCodigo } from './herramientas'
import type { Mente } from './mente'
import { repararLlamada } from './reparacion'
import { nuevoUso, Traductor } from './traductor'

/** El «comando» con el que el Taller abre a Esme: no es un programa, es ella. */
export const MOTOR_PROPIO = 'esme:propio'
const MAX_PASOS = 60
const OPCIONES = [{ id: 'permitir', nombre: 'Permitir', tipo: 'allow_once' }, { id: 'rechazar', nombre: 'Rechazar', tipo: 'reject_once' }]

export type Paso = { system?: string; toolChoice?: 'none'; activeTools?: string[] } | undefined
export type Correr = (o: { model: LanguageModel; system: string; messages: ModelMessage[]; tools: ToolSet; stopWhen: StopCondition<ToolSet>; abortSignal: AbortSignal
  prepareStep?: (x: { stepNumber: number }) => Paso; repairToolCall?: ToolCallRepairFunction<ToolSet> }) =>
  { fullStream: AsyncIterable<unknown>; response: PromiseLike<{ messages: ModelMessage[] }> }
export type DepsPropio = {
  modelos(): Promise<{ id: string; nombre: string }[]>   // ids «proveedor/modelo», lo gratis primero
  hacerModelo(id: string): LanguageModel
  correr?: Correr                                         // streamText; las pruebas dan uno falso
  sistema?(cwd: string, o: { mente: boolean; consulta?: boolean }): string
  generar?: Generar                                       // generateText: para consultar a otros modelos
  conectarMente?(mcp: { nombre: string; url: string; token: string }): Promise<Mente | null>   // tu cerebro, si está en marcha
  entorno?: Record<string, string>                        // el de las órdenes; si no, el del agente sin secretos
  pasos?: number
}

export function sistemaDe(cwd: string, o: { mente: boolean; consulta?: boolean } = { mente: false }): string {
  return [
    `Eres Esme, la IA de tu creador. Ahora programas en la copia aislada de su proyecto (${cwd}): nada de lo que hagas toca su carpeta hasta que él lo apruebe.`,
    'Cómo trabajas:',
    '- Antes de cambiar nada, mira: lista, busca y lee lo que vas a tocar. No inventes ficheros, funciones ni APIs.',
    '- Cambia lo justo: editar para un trozo exacto, escribir para un fichero entero. Sigue el estilo del código que ya hay.',
    '- Verifica: si el proyecto tiene tests, build o linter, ejecútalos y arregla lo que rompas.',
    '- Si algo falla, lee el error y corrige la causa; no repitas lo mismo esperando otro resultado.',
    ...(o.mente ? ['- Tu creador tiene memoria propia: si una decisión depende de sus gustos, de lo que ya decidió o de su contexto, pregúntale a su mente con recordar antes de suponer.'] : []),
    ...(o.consulta ? ['- Cuando dudes de algo importante (la causa de un fallo, un diseño, una decisión difícil), pide otros puntos de vista con consultar; luego decide tú.'] : []),
    '- Al terminar, di en pocas líneas qué cambiaste, cómo lo verificaste y qué queda pendiente. Responde en español.',
  ].join('\n')
}

export const CIERRE = 'MÁXIMO DE PASOS: en este último paso no puedes usar herramientas. Responde solo con texto: qué hiciste, qué falta y qué recomiendas para seguir.'

/** Cerrar bien el bucle (OpenCode, Gemini CLI, Cline): desde el 75 % de los pasos sabe cuánto le queda; en el último no hay
 *  herramientas y tiene que dejar un traspaso útil. Antes, al agotar los pasos, el turno acababa sin decir nada. */
export function prepararPaso(n: number, pasos: number, sistema: string): Paso {
  if (n >= pasos - 1) return { system: `${sistema}\n\n${CIERRE}`, toolChoice: 'none', activeTools: [] }
  if (n >= Math.floor(pasos * 0.75)) return { system: `${sistema}\n\n<presupuesto>Te quedan ${pasos - n} pasos: sé directa, agrupa llamadas y termina.</presupuesto>` }
  return undefined
}

const resumenParcial = (tr: Traductor) =>
  `(Me interrumpiste mientras trabajaba. Hasta entonces: ${tr.hechas.length ? tr.hechas.join('; ') : 'aún no había usado ninguna herramienta'}`
  + `${tr.texto.trim() ? `. Iba diciendo: «${tr.texto.trim().slice(-400)}»` : ''}.)`

export async function abrirSesionPropia(o: Parameters<AbrirSesion>[0], d: DepsPropio): Promise<SesionMotor> {
  const valores = await d.modelos()
  if (!valores.length) throw new Error('Esme no tiene ningún modelo con el que trabajar: conecta un proveedor en Ajustes (OpenRouter tiene modelos gratis).')
  let actual = o.config?.model && valores.some((v) => v.id === o.config!.model) ? o.config.model : valores[0].id
  const anunciar = () => o.alEvento({ tipo: 'opciones', opciones: [{ id: 'model', nombre: 'Modelo', actual, valores }] })
  anunciar()
  const pasos = d.pasos ?? MAX_PASOS
  const historia: ModelMessage[] = []
  const uso = nuevoUso()   // de toda la sesión: cada turno suma al mismo
  const mente = o.mcp && d.conectarMente ? await d.conectarMente(o.mcp).catch(() => null) : null
  const tools: ToolSet = { ...herramientasDeCodigo({ cwd: o.cwd, entorno: d.entorno ?? entornoDelAgente(o),
    pedirPermiso: async ({ titulo, clase }) => (await o.alPedirPermiso({ titulo, clase, opciones: OPCIONES })) === 'permitir' }), ...(mente?.tools ?? {}) }
  // «Tenerlos todos»: si hay otros modelos gratis, Esme puede consultarlos; lo que gastan suma al uso de la sesión
  const generar: Generar = d.generar ?? ((x) => generateText(x))
  const consulta = elegirConsultados(valores, actual, 1).length > 0
  if (consulta) tools.consultar = tool({
    description: 'Pide una segunda opinión a otros modelos (de otros proveedores) sobre algo difícil: la causa de un fallo, un diseño, una decisión. Devuelve lo que dice cada uno, firmado; decides tú. Para dudas de verdad, no para lo obvio.',
    inputSchema: z.object({ pregunta: z.string().min(1).max(4000), contexto: z.string().max(20_000).optional() }),
    execute: async ({ pregunta, contexto }) => {
      const r = await consultarModelos({ pregunta, contexto, consultados: elegirConsultados(valores, actual, 3), hacerModelo: d.hacerModelo, generar })
      uso.entrada += r.uso.entrada; uso.salida += r.uso.salida
      return r.texto
    },
  })
  const sistema = (d.sistema ?? sistemaDe)(o.cwd, { mente: !!mente, consulta })
  // una llamada con el nombre o las claves de otro agente se arregla en local, sin gastar otra vuelta (reparacion.ts)
  const reparar: ToolCallRepairFunction<ToolSet> = async ({ toolCall }) => {
    const r = repararLlamada({ toolName: toolCall.toolName, input: toolCall.input }, Object.keys(tools))
    return r ? { ...toolCall, ...r } : null
  }
  const correr: Correr = d.correr ?? ((x) => streamText(x))
  let ac: AbortController | null = null
  return {
    async preguntar(texto) {
      const turno = (ac = new AbortController())
      const tr = new Traductor(o.alEvento, uso)
      const r = correr({ model: d.hacerModelo(actual), system: sistema, messages: [...historia, { role: 'user', content: texto }],
        tools, stopWhen: stepCountIs(pasos), abortSignal: turno.signal, prepareStep: ({ stepNumber }) => prepararPaso(stepNumber, pasos, sistema), repairToolCall: reparar })
      try { for await (const p of r.fullStream) tr.parte(p) } catch (e) { if (!turno.signal.aborted) throw e }
      if (turno.signal.aborted) {
        // lo hecho queda en la conversación: la corrección que viene después tiene que saber de qué iba
        historia.push({ role: 'user', content: texto }, { role: 'assistant', content: resumenParcial(tr) })
        return 'cancelled'
      }
      // el turno solo se confirma si acabó bien: el reintento del Taller vuelve a mandar el mismo mensaje
      if (tr.error) throw new Error(tr.error)
      historia.push({ role: 'user', content: texto }, ...(await r.response).messages)
      // agotó sus pasos: aunque cerrara con su resumen, el trabajo puede seguir (y se dice)
      return tr.pasos >= pasos ? 'max_turn_requests' : 'end_turn'
    },
    async cancelar() { ac?.abort() },
    cerrar() { ac?.abort(); void mente?.cerrar().catch(() => {}) },
    async configurar(id, valor) {
      if (id === 'model' && valor !== actual && valores.some((v) => v.id === valor)) { actual = valor; anunciar() }
    },
  }
}
