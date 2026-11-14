// Lo que dice cada revisor, pedido como JSON y comprobado a máquina antes de enseñarlo. Las revisiones de las demás casas
// comentan líneas que no existen o que no tocó la PR; aquí un hallazgo cuyo fichero:línea no está en el diff se descarta
// y se cuenta, y uno que contradice la prueba («esto rompe las pruebas» cuando en la cabeza pasan) se marca. Lo que dicen
// dos revisores de laboratorios distintos sube de confianza.
import { generateText } from 'ai'
import { z } from 'zod'
import { leerJson, type Generar, type IA } from '../investigar/nucleo'
import type { Clasificacion } from './fallos'

export const SEVERIDADES = ['alta', 'media', 'baja'] as const
export type Severidad = (typeof SEVERIDADES)[number]
export const ESQ_HALLAZGOS = z.object({
  hallazgos: z.array(z.object({
    fichero: z.string().min(1),
    linea: z.coerce.number().int().positive(),
    severidad: z.enum(SEVERIDADES).catch('media'),
    problema: z.string().min(1),
    porque: z.string().default(''),
    sugerencia: z.string().default(''),
  })).max(60),
})
export type Hallazgo = z.infer<typeof ESQ_HALLAZGOS>['hallazgos'][number]
export type HallazgoValido = Hallazgo & {
  revisores: string[]
  confianza: 'alta' | 'media'
  /** lo que la prueba dice en contra: el hallazgo habla de pruebas rotas y en la cabeza pasan */
  contradiceLaPrueba?: string
  /** las pruebas que la PR rompe y que el hallazgo nombra */
  confirmadoPorLaPrueba?: string[]
}
export type MotivoDescarte = 'fichero-fuera' | 'linea-fuera'
export type Descartado = Hallazgo & { revisor: string; motivo: MotivoDescarte }

/** La línea dicha por un revisor y otra del otro cuentan como el mismo hallazgo si caen tan cerca. */
const CERCA = 2
const HABLA_DE_PRUEBAS_ROTAS = /(romp|rompe|falla|fallar|no pasa|break|fail)[^.\n]{0,50}(prueba|test)|(prueba|test)[^.\n]{0,50}(falla|fallar|fail|romp|no pas|break)/i
const normaliza = (r: string) => r.trim().replace(/^\.?\//, '').replace(/^[ab]\//, '')

/** Separa lo que apunta a una línea real del diff de lo inventado, junta lo que dicen dos revisores y lo cruza con la
 *  prueba. `indice`: ruta → líneas válidas de la cabeza (diff.ts). */
export function comprobarHallazgos(porRevisor: { revisor: string; hallazgos: Hallazgo[] }[], indice: Map<string, Set<number>>, prueba: Clasificacion):
    { validos: HallazgoValido[]; descartados: Descartado[] } {
  const descartados: Descartado[] = []
  const validos: HallazgoValido[] = []
  for (const { revisor, hallazgos } of porRevisor) {
    for (const h0 of hallazgos) {
      const h = { ...h0, fichero: normaliza(h0.fichero) }
      const lineas = indice.get(h.fichero)
      if (!lineas) { descartados.push({ ...h, revisor, motivo: 'fichero-fuera' }); continue }
      if (!lineas.has(h.linea)) { descartados.push({ ...h, revisor, motivo: 'linea-fuera' }); continue }
      // ¿lo dijo ya otro revisor? (el mismo revisor dos veces no sube la confianza)
      const igual = validos.find((v) => v.fichero === h.fichero && Math.abs(v.linea - h.linea) <= CERCA && !v.revisores.includes(revisor))
      if (igual) { igual.revisores.push(revisor); igual.confianza = 'alta'; continue }
      validos.push({ ...h, revisores: [revisor], confianza: 'media' })
    }
  }
  for (const v of validos) {
    const texto = `${v.problema} ${v.porque}`
    const nombradas = prueba.rompe.filter((p) => {
      const ultimo = p.split(/\s*(?:>|›|::)\s*/).at(-1)!.replace(/^--- FAIL: /, '')
      return ultimo.length > 2 && texto.includes(ultimo)
    })
    if (nombradas.length) v.confirmadoPorLaPrueba = nombradas
    else if (HABLA_DE_PRUEBAS_ROTAS.test(texto) && (prueba.veredicto === 'limpia' || prueba.veredicto === 'arregla'))
      v.contradiceLaPrueba = 'Dice que rompe pruebas, y en la cabeza pasan todas.'
  }
  const orden = { alta: 0, media: 1, baja: 2 }
  validos.sort((a, b) => (a.confianza === b.confianza ? 0 : a.confianza === 'alta' ? -1 : 1) || orden[a.severidad] - orden[b.severidad])
  return { validos, descartados }
}

const SISTEMA = 'Eres un revisor de código exigente y honesto. Revisas un cambio (una PR) que escribió otra IA o una persona. '
  + 'Busca fallos reales: errores de lógica, casos que rompe, seguridad, datos que se pierden, pruebas que faltan para lo que cambia. '
  + 'No comentes estilo ni gustos. Cada hallazgo apunta a una línea con número del diff (las que empiezan por número: '
  + 'añadidas «+» o de contexto); las borradas no tienen número y no se pueden señalar. Si no hay nada serio, no inventes: '
  + 'devuelve la lista vacía. Responde SOLO con JSON: {"hallazgos":[{"fichero":"ruta","linea":12,"severidad":"alta|media|baja",'
  + '"problema":"qué está mal","porque":"por qué importa","sugerencia":"cómo arreglarlo"}]}. En español.'

export function pedidoDeRevision(o: { titulo: string; cuerpo: string; diff: string; truncado: boolean; prueba: string }): string {
  return [
    `PR: ${o.titulo}`,
    o.cuerpo ? `Descripción:\n${o.cuerpo.slice(0, 4_000)}` : '',
    `Lo que dicen las pruebas del proyecto (corridas en la base y en la cabeza):\n${o.prueba}`,
    `Diff (número de línea en la cabeza, tipo y texto)${o.truncado ? '; está cortado, revisa lo que hay' : ''}:\n${o.diff}`,
  ].filter(Boolean).join('\n\n')
}

export type Respuesta = { hallazgos: Hallazgo[] | null; entrada: number; salida: number; coste: number | null; error?: string }

/** Pide la revisión a una IA. Nunca lanza: lo que falla vuelve como `error` y `hallazgos: null`. */
export async function pedirRevision(ia: IA, pedido: string, o: { generar?: Generar; signal?: AbortSignal; maxSalida?: number } = {}): Promise<Respuesta> {
  const generar: Generar = o.generar ?? ((x) => generateText({ ...x, maxRetries: 1 }))
  try {
    const r = await generar({ model: ia.modelo, system: SISTEMA, prompt: pedido, maxOutputTokens: o.maxSalida ?? 6_000, abortSignal: o.signal })
    const entrada = r.usage?.inputTokens ?? 0, salida = r.usage?.outputTokens ?? 0
    const coste = ia.precio ? (entrada * ia.precio.entrada + salida * ia.precio.salida) / 1e6 : null
    const j = leerJson(r.text, ESQ_HALLAZGOS)
    return j ? { hallazgos: j.hallazgos, entrada, salida, coste } : { hallazgos: null, entrada, salida, coste, error: 'La respuesta no traía hallazgos en JSON válido.' }
  } catch (e) {
    return { hallazgos: null, entrada: 0, salida: 0, coste: null, error: e instanceof Error ? e.message : String(e) }
  }
}
