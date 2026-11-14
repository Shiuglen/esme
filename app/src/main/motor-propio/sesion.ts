// La sesión del motor propio (spec 2026-10-25-esme-motor-propio): la misma interfaz que cualquier motor del Taller
// (SesionMotor), con el bucle de Esme dentro de la app. Anuncia sus modelos —con ellos el Taller cambia de modelo cuando
// uno se agota—, guarda la conversación entre turnos, cancela con AbortSignal y lanza el error del proveedor tal cual
// para que el Taller lo clasifique (cuota, ritmo, sesión) y haga lo suyo: otro modelo, esperar o el relevo.
import { generateText, stepCountIs, streamText, tool, type LanguageModel, type ModelMessage, type StopCondition, type ToolCallRepairFunction, type ToolSet } from 'ai'
import { z } from 'zod'
import { entornoDelAgente } from '../motores/sesion-acp'
import { gratisDeOtroProveedor } from '../taller/gratis'
import type { AbrirSesion, SesionMotor } from '../taller/taller'
import { llamadasDePasos, vigilarBucle } from './bucle'
import { consultarModelos, elegirConsultados, type Generar } from './consulta'
import { herramientasDeCodigo, type Manos } from './herramientas'
import type { Mente } from './mente'
import { repararLlamada } from './reparacion'
import { nuevoUso, Traductor } from './traductor'
import { DONDE_CLAVES } from '../donde-claves'
import { conEsfuerzo } from '../esfuerzo/middleware'
import { razonamientoDeConfig } from '../esfuerzo/niveles'
import { traducirRazonamiento } from '../esfuerzo/proveedores'
import { modeloDeId } from './modelos'
import { GENOMA_BASE } from '../genoma/genoma'

/** El «comando» con el que el Taller abre a Esme: no es un programa, es ella. */
export const MOTOR_PROPIO = 'esme:propio'
// Los pasos, el aviso, el oficio y lo que se ve de cada herramienta salen del genoma (genoma/genoma.ts → propio): el Taller
// pasa los de la variante activa (`o.propio`) y, sin ella, manda la base.
const MAX_PASOS = GENOMA_BASE.propio.pasos
const MAX_ESCALADAS = 2   // a cuántos modelos más pasa un turno atascado antes de rendirse
const OPCIONES = [{ id: 'permitir', nombre: 'Permitir', tipo: 'allow_once' }, { id: 'rechazar', nombre: 'Rechazar', tipo: 'reject_once' }]

export type Paso = { system?: string; toolChoice?: 'none'; activeTools?: string[] } | undefined
export type Correr = (o: { model: LanguageModel; system: string; messages: ModelMessage[]; tools: ToolSet; stopWhen: StopCondition<ToolSet>[]; abortSignal: AbortSignal
  prepareStep?: (x: { stepNumber: number; steps?: readonly { content: readonly unknown[] }[] }) => Paso; repairToolCall?: ToolCallRepairFunction<ToolSet> }) =>
  { fullStream: AsyncIterable<unknown>; responseMessages: PromiseLike<ModelMessage[]> }   // los de TODOS los pasos (`response` es solo el último)
export type DepsPropio = {
  modelos(): Promise<{ id: string; nombre: string }[]>   // ids «proveedor/modelo», lo gratis primero
  hacerModelo(id: string): LanguageModel
  correr?: Correr                                         // streamText; las pruebas dan uno falso
  sistema?(cwd: string, o: { mente: boolean; consulta?: boolean; oficio?: string }): string
  generar?: Generar                                       // generateText: para consultar a otros modelos
  conectarMente?(mcp: { nombre: string; url: string; token: string }): Promise<Mente | null>   // tu cerebro, si está en marcha
  razona?(id: string): boolean | undefined                // lo que dice el catálogo: si el modelo razona (esfuerzo/proveedores.ts)
  entorno?: Record<string, string>                        // el de las órdenes; si no, el del agente sin secretos
  pasos?: number
  /** herramientas que la persona encendió para sus tareas (p. ej. investigar); de serie, ninguna: la mochila justa */
  herramientasExtra?(o: { cwd: string; pedirPermiso(p: { titulo: string; clase: 'read' | 'search' | 'edit' | 'execute' }): Promise<boolean> }): ToolSet
  capacidades?(o: { pedirPermiso(p: { titulo: string; clase: 'read' | 'search' | 'edit' | 'execute' }): Promise<boolean> }): ToolSet   // buscar_capacidad y usar_capacidad (capacidades/ipc.ts)
  /** dónde corren las órdenes de esta tarea (donde/servicio.ts → paraMotor): sin esto, en tu ordenador; al cerrar, se borra lo de allí */
  ejecutar?: Manos['ejecutar']
  alCerrar?(): void
}

/** Lo que Esme sabe de sí al empezar. `oficio` (cómo mira y cómo cambia) es lo único que varía el genoma; verificar, leer
 *  el error y contar cómo lo verificó son vallas: sin ellas una variante saldría más barata y el recibo se quedaría sin qué leer. */
export function sistemaDe(cwd: string, o: { mente: boolean; consulta?: boolean; oficio?: string } = { mente: false }): string {
  return [
    `Eres Esme, la IA de tu creador. Ahora programas en la copia aislada de su proyecto (${cwd}): nada de lo que hagas toca su carpeta hasta que él lo apruebe.`,
    'Cómo trabajas:',
    o.oficio ?? GENOMA_BASE.propio.oficio,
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
export function prepararPaso(n: number, pasos: number, sistema: string, aviso: number = GENOMA_BASE.propio.avisoPasos): Paso {
  if (n >= pasos - 1) return { system: `${sistema}\n\n${CIERRE}`, toolChoice: 'none', activeTools: [] }
  if (n >= Math.floor(pasos * aviso)) return { system: `${sistema}\n\n<presupuesto>Te quedan ${pasos - n} pasos: sé directa, agrupa llamadas y termina.</presupuesto>` }
  return undefined
}

const AVISO = (motivo: string) => `<bucle>Atención: ${motivo}. Si sigues así, pararé el turno. Cambia de enfoque: lee el último error, prueba otro camino o termina.</bucle>`
const PARADA = (motivo: string) => `<bucle>PARADA: ${motivo}. En este paso no puedes usar herramientas. Resume en pocas líneas qué intentabas, qué falló y qué harías distinto: otro modelo seguirá desde aquí.</bucle>`
const RELEVO = (nombre: string, motivo: string) => `(El modelo anterior, ${nombre}, se atascó en un bucle: ${motivo}. Lo que hizo está arriba y sus cambios siguen en la copia. `
  + 'Sigue tú con la tarea desde donde lo dejó, por otro camino: no repitas lo que no funcionó.)'

/** Cada paso: el vigía de bucles (bucle.ts) sobre lo que ya pasó en esta corrida, sumado al cierre por pasos. Un aviso va
 *  al system de ese paso; una parada quita las herramientas para que resuma, y `alParar` lo anota para escalar. */
export function vigilarPaso(n: number, steps: readonly { content: readonly unknown[] }[], pasos: number, sistema: string, alParar: (motivo: string) => void, aviso?: number): Paso {
  const v = vigilarBucle(llamadasDePasos(steps))
  if (v.tipo === 'parar') { alParar(v.motivo); return { system: `${sistema}\n\n${PARADA(v.motivo)}`, toolChoice: 'none', activeTools: [] } }
  const base = prepararPaso(n, pasos, sistema, aviso)
  return v.tipo === 'aviso' ? { ...base, system: `${base?.system ?? sistema}\n\n${AVISO(v.motivo)}` } : base
}

const resumenParcial = (tr: Traductor) =>
  `(Me interrumpiste mientras trabajaba. Hasta entonces: ${tr.hechas.length ? tr.hechas.join('; ') : 'aún no había usado ninguna herramienta'}`
  + `${tr.texto.trim() ? `. Iba diciendo: «${tr.texto.trim().slice(-400)}»` : ''}.)`

export async function abrirSesionPropia(o: Parameters<AbrirSesion>[0], d: DepsPropio): Promise<SesionMotor> {
  const valores = await d.modelos()
  if (!valores.length) throw new Error(`Esme no tiene ningún modelo con el que trabajar: pega una clave en ${DONDE_CLAVES} (con una de OpenRouter hay modelos gratis).`)
  let actual = o.config?.model && valores.some((v) => v.id === o.config!.model) ? o.config.model : valores[0].id
  const anunciar = () => o.alEvento({ tipo: 'opciones', opciones: [{ id: 'model', nombre: 'Modelo', actual, valores }] })
  anunciar()
  // El esfuerzo de la tarea (esfuerzo/niveles.ts): cada llamada lleva el razonamiento de su nivel, traducido al proveedor.
  const config: Record<string, string> = { ...(o.config ?? {}) }
  const hacerModelo = (id: string): LanguageModel => {
    const { proveedor, modelo } = modeloDeId(id)
    return conEsfuerzo(d.hacerModelo(id), traducirRazonamiento({ proveedor, modelo, razonamiento: razonamientoDeConfig(config), razona: d.razona?.(id) }), id)
  }
  const propio = o.propio ?? GENOMA_BASE.propio
  const pasos = d.pasos ?? propio.pasos ?? MAX_PASOS
  const historia: ModelMessage[] = []
  const uso = nuevoUso()   // de toda la sesión: cada turno suma al mismo
  const mente = o.mcp && d.conectarMente ? await d.conectarMente(o.mcp).catch(() => null) : null
  const tools: ToolSet = { ...herramientasDeCodigo({ cwd: o.cwd, entorno: d.entorno ?? entornoDelAgente(o),
    limites: { salida: propio.salida, lineas: propio.lineas, coincidencias: propio.coincidencias }, ...(d.ejecutar ? { ejecutar: d.ejecutar } : {}),
    pedirPermiso: async ({ titulo, clase }) => (await o.alPedirPermiso({ titulo, clase, opciones: OPCIONES })) === 'permitir' }), ...(mente?.tools ?? {}), ...(d.herramientasExtra?.({ cwd: o.cwd, pedirPermiso: async ({ titulo, clase }) => (await o.alPedirPermiso({ titulo, clase, opciones: OPCIONES })) === 'permitir' }) ?? {}),
    ...(d.capacidades?.({ pedirPermiso: async ({ titulo, clase }) => (await o.alPedirPermiso({ titulo, clase, opciones: OPCIONES })) === 'permitir' }) ?? {}) }
  // «Tenerlos todos»: si hay otros modelos gratis, Esme puede consultarlos; lo que gastan suma al uso de la sesión
  const generar: Generar = d.generar ?? ((x) => generateText(x))
  const consulta = elegirConsultados(valores, actual, 1).length > 0
  if (consulta) tools.consultar = tool({
    description: 'Pide una segunda opinión a otros modelos (de otros proveedores) sobre algo difícil: la causa de un fallo, un diseño, una decisión. Devuelve lo que dice cada uno, firmado; decides tú. Para dudas de verdad, no para lo obvio.',
    inputSchema: z.object({ pregunta: z.string().min(1).max(4000), contexto: z.string().max(20_000).optional() }),
    execute: async ({ pregunta, contexto }) => {
      const r = await consultarModelos({ pregunta, contexto, consultados: elegirConsultados(valores, actual, 3), hacerModelo, generar })
      uso.entrada += r.uso.entrada; uso.salida += r.uso.salida
      return r.texto
    },
  })
  const sistema = (d.sistema ?? sistemaDe)(o.cwd, { mente: !!mente, consulta, oficio: propio.oficio })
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
      const nuevos: ModelMessage[] = [{ role: 'user', content: texto }]   // lo de este turno: solo entra en la historia si acaba bien
      const probados = new Set([actual])
      for (let escaladas = 0; ; escaladas++) {
        let atasco: string | null = null
        const inicio = tr.pasos
        const r = correr({ model: hacerModelo(actual), system: sistema, messages: [...historia, ...nuevos], tools,
          // tras la parada solo queda el paso de resumen: luego, fuera
          stopWhen: [stepCountIs(pasos), () => atasco !== null], abortSignal: turno.signal, repairToolCall: reparar,
          prepareStep: ({ stepNumber, steps }) => vigilarPaso(stepNumber, steps ?? [], pasos, sistema, (m) => { atasco = m }, propio.avisoPasos) })
        try { for await (const p of r.fullStream) tr.parte(p) } catch (e) { if (!turno.signal.aborted) throw e }
        if (turno.signal.aborted) {
          // lo hecho queda en la conversación: la corrección que viene después tiene que saber de qué iba
          historia.push(...nuevos, { role: 'assistant', content: resumenParcial(tr) })
          return 'cancelled'
        }
        // el turno solo se confirma si acabó bien: el reintento del Taller vuelve a mandar el mismo mensaje
        if (tr.error) throw new Error(tr.error)
        nuevos.push(...(await r.responseMessages))
        if (atasco === null) {
          historia.push(...nuevos)
          // agotó sus pasos: aunque cerrara con su resumen, el trabajo puede seguir (y se dice)
          return tr.pasos - inicio >= pasos ? 'max_turn_requests' : 'end_turn'
        }
        // Atascada: los agentes de un solo modelo se rinden aquí; Esme le pasa lo hecho a un gratis de otro proveedor
        const motivo: string = atasco
        const nombre = valores.find((v) => v.id === actual)?.nombre ?? actual
        const sig = escaladas < MAX_ESCALADAS ? gratisDeOtroProveedor([{ id: 'model', nombre: 'Modelo', actual, valores }], probados) : null
        if (!sig) {
          throw new Error(`Esme se atascó en un bucle (${motivo}) con ${nombre} y ${escaladas >= MAX_ESCALADAS
            ? `ya lo pasé a otros ${escaladas} modelos en este turno` : 'no queda otro modelo gratis de otro proveedor al que pasarle el trabajo'}.`)
        }
        o.alEvento({ tipo: 'reintento', ms: 0, motivo: `Bucle: ${motivo} · paso a ${sig}` })
        actual = sig
        probados.add(sig)
        anunciar()
        nuevos.push({ role: 'user', content: RELEVO(nombre, motivo) })
      }
    },
    async cancelar() { ac?.abort() },
    cerrar() { ac?.abort(); void mente?.cerrar().catch(() => {}); d.alCerrar?.() },
    async configurar(id, valor) {
      if (id === 'model' && valor !== actual && valores.some((v) => v.id === valor)) { actual = valor; anunciar() }
      if (id === 'esfuerzo' || id === 'razonamiento') config[id] = valor   // vale desde la próxima llamada
    },
  }
}
