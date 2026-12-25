// Con quién aciertas: de las tareas que le diste a cada proveedor (tu suscripción de Claude, tu clave de OpenRouter…),
// cuántas salieron bien y lo que costó cada acierto. Sale del libro de resultados (resultados.ts) y lo pinta Ajustes ›
// Tus IAs, fila a fila. Son cuentas de tus decisiones, no opiniones: lo que nadie ha juzgado aún no cuenta.
//
// Distinto de la curva que baja (curva-coste.ts), que mira la tarea entera a ojos de quien la encargó: aquí cada
// proveedor responde de lo suyo. Por eso no se encadena el relevo (la que se quedó sin cuota no falló: pasó el trabajo)
// ni se juntan los futuros (cada uno lo hizo una IA distinta).
import type { Forma } from '../motores/proveedor-persona'
import { comprobado, costeUsd, peso, type Precio, type Resultado } from './resultados'

export type Veredicto = 'bien' | 'mal'

export type DeUnProveedor = {
  /** El de proveedor-persona.ts: «claude», «chatgpt», «clave:openrouter»… */
  proveedor: string; forma: Forma
  /** Las que juzgaste (o juzgó la consola): las que salieron bien más las que no. */
  tareas: number; bien: number
  /** En cuántas de esas tuviste que corregirla mientras trabajaba o volver a un turno anterior. */
  corregidas: number
  /** USD de todas las juzgadas, o null si de alguna no se sabe. Con tu suscripción es lo que habría costado por API. */
  coste: number | null
  /** El coste repartido entre las que salieron bien: lo que te cuesta un acierto. */
  porBien: number | null
  /** Lo mismo en fichas, que se sabe siempre: la unidad de quien paga un plan y gasta su ventana. */
  peso: number; pesoPorBien: number | null
  /** Cuándo acabó la última que cuenta. */
  ultima: number
}

const FINAL = new Set(['aceptar', 'deshacer', 'descartar'])

/** Cómo salió una tarea a efectos de con quién aciertas, o null si nadie la ha juzgado. Manda tu última palabra
 *  (aceptarla, deshacerla o descartarla); sin ella, la consola (pasó o falló) o que la aplicaras. Descartar sin culpa no
 *  es un «no», y corregirla o volver a un turno no es un veredicto. Una tarea parada sin tu palabra se cortó: no la
 *  juzgó nadie. */
export function veredictoDe(r: Resultado): Veredicto | null {
  const ultima = [...(r.decisiones ?? [])].reverse().find((d) => FINAL.has(d.que) && !d.sinCulpa)
  if (ultima?.que === 'deshacer' || ultima?.que === 'descartar') return 'mal'
  if (r.estado === 'falla' || r.estado === 'error') return 'mal'
  if (ultima?.que === 'aceptar' || comprobado(r)) return 'bien'
  return null
}

/** Una línea por proveedor y forma de pago, la que más tareas tiene primero. La tarea que se quedó sin cuota y siguió en
 *  otra (la nueva lleva `relevoDe`) no cuenta: no salió mal, pasó el trabajo. Sin precio dicho, el del catálogo. */
export function porProveedorDe(resultados: readonly Resultado[], o: { precio?: Precio } = {}): DeUnProveedor[] {
  const relevadas = new Set(resultados.flatMap((r) => (r.relevoDe ? [r.relevoDe] : [])))
  const grupos = new Map<string, { r: Resultado; v: Veredicto }[]>()
  for (const r of resultados) {
    if (relevadas.has(r.tarea)) continue
    const v = veredictoDe(r)
    if (!v) continue
    const k = `${r.proveedor}\n${r.forma}`
    grupos.set(k, [...(grupos.get(k) ?? []), { r, v }])
  }
  return [...grupos.values()].map((g) => {
    const bien = g.filter((x) => x.v === 'bien').length
    const costes = g.map((x) => costeUsd(x.r, o.precio))
    const coste = costes.every((c) => c !== null) ? costes.reduce((s: number, c) => s + (c ?? 0), 0) : null
    const pesoTotal = g.reduce((s, x) => s + peso(x.r), 0)
    return {
      proveedor: g[0].r.proveedor, forma: g[0].r.forma, tareas: g.length, bien,
      corregidas: g.filter((x) => x.r.decisiones?.some((d) => d.que === 'corregir' || d.que === 'volver')).length,
      coste, porBien: coste !== null && bien ? coste / bien : null,
      peso: pesoTotal, pesoPorBien: bien ? pesoTotal / bien : null,
      ultima: Math.max(...g.map((x) => x.r.fin)),
    }
  }).sort((a, b) => b.tareas - a.tareas || b.ultima - a.ultima)
}

