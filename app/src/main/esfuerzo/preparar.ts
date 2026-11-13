// Un nivel, convertido en lo que el Taller entiende (13-nov-2026): la configuración de la tarea (con qué modelo empieza,
// si sube, cuánto razona y cuánta memoria entra), cuántos intentos van en paralelo, y su precio antes de empezar.
import type { OpcionConfig } from '../motores/sesion-acp'
import { quienDicho } from '../motores/proveedor-persona'
import { peldanosDe } from '../taller/escalera'
import { rangoCoste, rangoTiempo, type Confianza, type PlanVuelo } from '../taller/plan-vuelo'
import type { Estimacion } from '../taller/resultados'
import { FRASE_NIVEL, NOMBRE_NIVEL, PERFILES, type Comprobacion, type Perfil, type NivelEsfuerzo, type Razonamiento } from './niveles'

export type Preparado = {
  nivel: NivelEsfuerzo
  /** La configuración de la tarea: va tal cual a `taller.crear`, o a cada intento de `taller.futuros`. */
  config: Record<string, string>
  /** 1: una tarea. 2 o 3: varios intentos a la vez, de IAs distintas. */
  futuros: number
  /** Lo que este nivel pide y Esme aún no hace, dicho claro. */
  pendientes: string[]
}

const PENDIENTE: Partial<Record<Comprobacion, string>> = {
  revision: 'Que otra IA revise el resultado aún no está conectado: se comprueba con el recibo y volviendo a correr la prueba.',
  adversaria: 'La revisión que intenta romperlo aún no está conectada: se comprueba con el recibo y volviendo a correr la prueba.',
}
const PENDIENTE_FUENTES = 'Cuántas fuentes se leen al investigar aún no cambia con el nivel.'

/** La configuración de un nivel para un proveedor. `modeloId`: el modelo ya elegido para este intento (los futuros
 *  reparten modelos distintos a propósito), que manda sobre la partida del nivel. */
export function prepararNivel(perfil: Perfil, opcionModelo?: OpcionConfig, modeloId?: string | null): Preparado {
  const base = PERFILES[perfil.nivel]
  const config: Record<string, string> = { esfuerzo: perfil.nivel }
  if (perfil.razonamiento !== base.razonamiento) config.razonamiento = perfil.razonamiento
  if (perfil.memoria !== base.memoria) config.memoria = String(perfil.memoria)
  const pendientes: string[] = []
  const ps = peldanosDe(opcionModelo)
  if (modeloId) { config.model = modeloId; config.escalera = 'fija' }
  else if (perfil.partida === 'escalera' || (perfil.partida === 'barato' && perfil.siFalla !== 'parar')) config.escalera = 'auto'
  else {
    config.escalera = 'fija'
    const p = perfil.partida === 'barato' ? ps[0] : ps[ps.length - 1]
    if (p) config.model = p.id
    else if (perfil.partida === 'fuerte') pendientes.push('Este proveedor no dice cuál de sus modelos es el más fuerte: trabaja el que tenga por defecto.')
  }
  const comp = PENDIENTE[perfil.comprobacion]
  if (comp) pendientes.push(comp)
  if (perfil.fuentes !== PERFILES.normal.fuentes) pendientes.push(PENDIENTE_FUENTES)
  return { nivel: perfil.nivel, config, futuros: perfil.futuros, pendientes }
}

// Cuánto mueve cada pieza el coste y el tiempo frente a lo de siempre. Son supuestos hasta medir (por eso el plan que
// sale de ellos dice «supuesto»): en cuanto hay tareas del mismo tipo hechas con ese nivel, manda lo medido.
export const FACTOR_RAZONAMIENTO: Readonly<Record<Razonamiento, { coste: number; tiempo: number }>> = {
  'provider-default': { coste: 1, tiempo: 1 }, low: { coste: 0.6, tiempo: 0.7 }, medium: { coste: 0.85, tiempo: 0.9 },
  high: { coste: 1.2, tiempo: 1.25 }, xhigh: { coste: 1.6, tiempo: 1.6 }, max: { coste: 2.2, tiempo: 2.1 },
}
export const FACTOR_COMPROBACION: Readonly<Record<Comprobacion, { coste: number; tiempo: number }>> = {
  recibo: { coste: 1, tiempo: 1 }, recomprobar: { coste: 1, tiempo: 1.05 }, revision: { coste: 1.3, tiempo: 1.35 }, adversaria: { coste: 1.6, tiempo: 1.7 },
}
/** Los intentos van a la vez: se paga cada uno, y se espera al más lento. */
export const ESPERA_POR_INTENTO = 0.15

export type PlanNivel = {
  nivel: NivelEsfuerzo; nombre: string; frase: string
  /** Quién empieza: el modelo, o el proveedor si trabaja el suyo por defecto. */
  quien: string
  futuros: number
  tiempo: Estimacion; coste: Estimacion | null; dentroDelPlan: boolean
  confianza: Confianza; base: string
  resumen: string
}

const por = (e: Estimacion, f: number): Estimacion => ({ p50: e.p50 * f, lo: e.lo * f, hi: e.hi * f })

/** El precio de un nivel. `plan`: el plan de vuelo con la configuración del nivel. `medido`: el plan sale de tareas del
 *  mismo tipo hechas ya con este nivel, y entonces no se le aplica ningún supuesto. */
export function precioDeNivel(perfil: Perfil, plan: PlanVuelo, medido: boolean): PlanNivel {
  const r = FACTOR_RAZONAMIENTO[perfil.razonamiento], c = FACTOR_COMPROBACION[perfil.comprobacion]
  const fc = medido ? 1 : r.coste * c.coste * perfil.futuros
  const ft = medido ? 1 : r.tiempo * c.tiempo * (1 + ESPERA_POR_INTENTO * (perfil.futuros - 1))
  const tiempo = por(plan.tiempo, ft)
  const coste = plan.coste ? por(plan.coste, fc) : null
  const dentroDelPlan = !!plan.coste?.dentroDelPlan
  const conSupuestos = !medido && (fc !== 1 || ft !== 1)
  const confianza: Confianza = medido ? plan.tiempo.confianza : conSupuestos ? 'supuesto' : plan.tiempo.confianza
  const base = medido ? `Medido en tus tareas hechas en ${NOMBRE_NIVEL[perfil.nivel]}.`
    : conSupuestos ? `${plan.tiempo.base} Lo que cambia el nivel es un supuesto hasta que hagas tareas así.` : plan.tiempo.base
  const quien = quienDicho(plan.quien.motor, plan.quien.modelo, plan.quien.motorNombre).corto   // «Opus» o «Claude», nunca el programa
  const intentos = perfil.futuros > 1 ? `${perfil.futuros} intentos a la vez` : quien
  const costeTexto = coste ? `${rangoCoste(coste)}${dentroDelPlan ? ', dentro de tu plan' : ''}` : 'coste sin saber'
  return { nivel: perfil.nivel, nombre: NOMBRE_NIVEL[perfil.nivel], frase: FRASE_NIVEL[perfil.nivel], quien, futuros: perfil.futuros,
    tiempo, coste, dentroDelPlan, confianza, base, resumen: `${intentos} · ${rangoTiempo(tiempo)} · ${costeTexto}` }
}
