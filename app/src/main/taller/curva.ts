// La curva del Taller: qué rindieron las tareas de verdad. Sin juez y sin gastar un token.
//
// La etiqueta es del propio creador: aplicar los cambios de una tarea es un sí, descartarlos un no.
// Las medidas (tiempo, tokens, coste, herramientas, ficheros tocados) las dejó la app al trabajar.
// Con eso se sabe si el equipo está mejorando o empeorando, motor a motor y día a día: la línea que
// sube o baja cada noche. Antes esto era una creencia; ahora es un número.
import type { Tarea, Veredicto } from './taller'
import { esDelConsejo, veredictosEfectivos } from './veredictos'
import { cuentaComoFallo } from './fallos'

export type CurvaDia = { dia: string; positivos: number; negativos: number; aciertos: number }
/** Un grupo de tareas: las solas, o las que compartieron arena (dos agentes en el mismo encargo). */
export type CurvaGrupo = {
  grupo: string
  tareas: number
  veredictos: number
  aciertos: number
  aciertosPorVeredicto: number
  tokensPorTarea: number
}
export type CurvaMotor = {
  motor: string; tareas: number; terminadas: number; error: number; parada: number; trabajando: number
  herramientas: number; tokens: number; coste: number; ficheros: number
  veredictos: number; aciertos: number
  fallos: number   // errores de CALIDAD (fallos.ts → cuentaComoFallo) en tareas sin veredicto: los que cuentan para el relevo
  aciertosPorTarea: number; herramientasPorTarea: number; tokensPorTarea: number; costePorTarea: number
}
export type Curva = {
  tareas: number
  estados: Record<string, number>
  veredictos: { total: number; positivos: number; negativos: number }
  porDia: CurvaDia[]
  porMotor: CurvaMotor[]
  /** Las tareas con dos agentes (arena) y las que fueron solas: el número que faltaba. */
  porGrupo: CurvaGrupo[]
  fallos: { mensaje: string; veces: number }[]
  costeDelAcierto: { tareas: number; tokens: number; coste: number } | null
}

export const CURVA_VACIA: Curva = {
  tareas: 0, estados: {}, veredictos: { total: 0, positivos: 0, negativos: 0 },
  porDia: [], porMotor: [], porGrupo: [], fallos: [], costeDelAcierto: null,
}

/** El día en el calendario del creador (no en UTC: su medianoche es la suya). */
export function diaDe(ts: number): string {
  if (!Number.isFinite(ts)) return '1970-01-01'
  const d = new Date(ts)
  const mes = String(d.getMonth() + 1).padStart(2, '0')
  const dia = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mes}-${dia}`
}

const redondea = (n: number, d = 3) => Math.round(n * 10 ** d) / 10 ** d

/** La curva, calculada de lo que ya está en disco. */
export function curvaDe(datos: { tareas: Tarea[]; veredictos: Veredicto[]; fallos: string[] }): Curva {
  const { tareas } = datos
  // Cada veredicto dice su tarea. No se adivina por la hora: un veredicto llega al aplicar o descartar, siempre
  // después de que la tarea acabe, así que una ventana de tiempo sólo encontraba tareas ajenas aún abiertas.
  const porId = new Map<string, Tarea>()
  for (const t of tareas) if (!porId.has(t.id)) porId.set(t.id, t)
  const tareaDelVeredicto = (v: Veredicto): Tarea | undefined => (v.tarea ? porId.get(v.tarea) : undefined)
  // Uno por tarea, sin lo retirado ni el consejo (también el consejo de antes, que aún no llevaba su arena).
  const veredictos = veredictosEfectivos(datos.veredictos).filter((v) => !esDelConsejo(tareaDelVeredicto(v)?.arena))

  // 1. La curva: aciertos por día. La etiqueta es del creador (aplicar = sí, descartar = no).
  const porDia = new Map<string, { positivos: number; negativos: number }>()
  for (const v of veredictos) {
    const d = porDia.get(diaDe(v.ts)) ?? { positivos: 0, negativos: 0 }
    if (v.exito) d.positivos++; else d.negativos++
    porDia.set(diaDe(v.ts), d)
  }

  // 2. Por motor: quién termina más, quién falla más, quién cuesta más.
  const motores = new Map<string, CurvaMotor>()
  const motorDe = (t: Tarea) => t.motor || 'desconocido'
  const cajaMotor = (motor: string): CurvaMotor => {
    let m = motores.get(motor)
    if (!m) {
      m = {
        motor, tareas: 0, terminadas: 0, error: 0, parada: 0, trabajando: 0,
        herramientas: 0, tokens: 0, coste: 0, ficheros: 0, veredictos: 0, aciertos: 0, fallos: 0,
        aciertosPorTarea: 0, herramientasPorTarea: 0, tokensPorTarea: 0, costePorTarea: 0,
      }
      motores.set(motor, m)
    }
    return m
  }
  for (const t of tareas) {
    const m = cajaMotor(motorDe(t))
    m.tareas++
    const estado = t.estado || 'lista'
    if (estado === 'lista') m.terminadas++
    else if (estado === 'error') m.error++
    else if (estado === 'parada') m.parada++
    else m.trabajando++
    m.herramientas += t.herramientas || 0
    m.tokens += (t.uso?.entrada || 0) + (t.uso?.salida || 0)
    m.coste += t.uso?.coste?.cantidad || 0
    m.ficheros += t.cambios?.ficheros || 0
  }
  // Si la tarea ya no está (descartar la borra), el veredicto sigue siendo del motor que lo apuntó.
  const conVeredicto = new Set<string>()
  for (const v of veredictos) {
    const t = tareaDelVeredicto(v)
    const m = cajaMotor(t ? motorDe(t) : v.motor || 'desconocido')
    if (t) conVeredicto.add(t.id)
    m.veredictos++
    if (v.exito) m.aciertos++
  }
  // Los fallos de calidad: tareas en error que dicen algo del motor (no la cuota, la sesión, el ritmo ni la red), y que no
  // tienen ya su veredicto —esas cuentan una vez, por el veredicto—. Es lo mismo que cuenta Automático (fallosDe).
  for (const t of tareas) {
    if (t.estado !== 'error' || conVeredicto.has(t.id) || (t.error && !cuentaComoFallo(t.error))) continue
    const m = motores.get(motorDe(t)); if (m) m.fallos++
  }
  for (const m of motores.values()) {
    m.aciertosPorTarea = m.tareas ? redondea(m.aciertos / m.tareas) : 0
    m.herramientasPorTarea = m.tareas ? redondea(m.herramientas / m.tareas, 1) : 0
    m.tokensPorTarea = m.tareas ? Math.round(m.tokens / m.tareas) : 0
    m.costePorTarea = m.tareas ? redondea(m.coste / m.tareas, 6) : 0
  }

  // 2b. Los grupos: las tareas que compartieron arena (dos agentes en el mismo encargo) y las
  // que fueron solas. Es el número que faltaba: «dos agentes juntos rinden más que dos solos».
  // Ojo con lo que este número NO dice: la arena se usa para los encargos difíciles, así que
  // una diferencia entre los grupos puede ser que el trabajo era más duro, no que los dos
  // agentes rinden más. Por eso se cuenta junto a los veredictos del creador y no sólo a los turnos.
  const grupos = new Map<string, CurvaGrupo>()
  const cajaGrupo = (nombre: string): CurvaGrupo => {
    let g = grupos.get(nombre)
    if (!g) {
      g = { grupo: nombre, tareas: 0, veredictos: 0, aciertos: 0, aciertosPorVeredicto: 0, tokensPorTarea: 0 }
      grupos.set(nombre, g)
    }
    return g
  }
  const tokensPorTarea = new Map<string, { tokens: number; tareas: number }>()
  for (const t of tareas) {
    const nombre = t.arena ? 'arena' : 'solas'
    cajaGrupo(nombre).tareas++
    const ac = tokensPorTarea.get(nombre) ?? { tokens: 0, tareas: 0 }
    ac.tokens += (t.uso?.entrada || 0) + (t.uso?.salida || 0)
    ac.tareas++
    tokensPorTarea.set(nombre, ac)
  }
  for (const v of veredictos) {
    const t = tareaDelVeredicto(v)
    // Sin la tarea, lo dice el veredicto; uno de antes, sin la clave `arena`, no se sabe y no se cuenta.
    if (!t && !('arena' in v)) continue
    const g = cajaGrupo((t ? t.arena : v.arena) ? 'arena' : 'solas')
    g.veredictos++
    if (v.exito) g.aciertos++
  }
  for (const g of grupos.values()) {
    g.aciertosPorVeredicto = g.veredictos ? redondea(g.aciertos / g.veredictos) : 0
    const ac = tokensPorTarea.get(g.grupo)
    g.tokensPorTarea = ac && ac.tareas ? Math.round(ac.tokens / ac.tareas) : 0
  }

  // 3. El coste del acierto: lo que costó cada tarea que el creador se quedó.
  const aplicadas = veredictos.filter((v) => v.exito)
  let costeDelAcierto: Curva['costeDelAcierto'] = null
  if (aplicadas.length) {
    let tokens = 0
    let coste = 0
    let tareas = 0
    for (const v of aplicadas) {
      const t = tareaDelVeredicto(v)
      if (!t) continue
      tareas++
      tokens += (t.uso?.entrada || 0) + (t.uso?.salida || 0)
      coste += t.uso?.coste?.cantidad || 0
    }
    costeDelAcierto = { tareas, tokens, coste: redondea(coste, 6) }
  }

  // 4. Los fallos: los mensajes repetidos, que son el trabajo pendiente de verdad.
  const cuenta = new Map<string, number>()
  for (const m of datos.fallos) {
    const limpio = (m || '').trim()
    if (!limpio) continue
    cuenta.set(limpio, (cuenta.get(limpio) || 0) + 1)
  }

  const estados: Record<string, number> = {}
  for (const t of tareas) estados[t.estado || 'lista'] = (estados[t.estado || 'lista'] || 0) + 1

  return {
    tareas: tareas.length,
    estados,
    veredictos: {
      total: veredictos.length,
      positivos: veredictos.filter((v) => v.exito).length,
      negativos: veredictos.filter((v) => !v.exito).length,
    },
    porDia: [...porDia.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([dia, d]) => ({
      dia, positivos: d.positivos, negativos: d.negativos,
      aciertos: d.positivos + d.negativos ? redondea(d.positivos / (d.positivos + d.negativos)) : 0,
    })),
    porMotor: [...motores.values()].sort((a, b) => b.tareas - a.tareas),
    porGrupo: [...grupos.values()].sort((a, b) => (a.grupo === 'arena' ? -1 : b.grupo === 'arena' ? 1 : 0)),
    fallos: [...cuenta.entries()].map(([mensaje, veces]) => ({ mensaje, veces })).sort((a, b) => b.veces - a.veces),
    costeDelAcierto,
  }
}

