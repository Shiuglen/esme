// El plan del proyecto: qué hilos pueden arrancar ahora y por qué esperan los demás. Lo decide una función pura, no la
// coordinadora: un modelo propone los hilos y sus dependencias, pero CUÁNDO arranca cada uno es una regla que se puede
// probar (y la misma en todas las máquinas). Las reglas, en orden:
//   1. el proyecto tiene que estar activo, y por debajo de su presupuesto (al llegar al tope no se lanza nada nuevo
//      sin preguntarte);
//   2. un hilo arranca cuando todos los hilos de los que depende acabaron su trabajo: hechos, o terminados y por revisar
//      (entonces empieza con ese trabajo dentro de su copia: el testigo). Si uno de ellos falló o lo paraste, el hilo
//      queda bloqueado: seguir sin lo que necesitaba lo decides tú (la bandeja te lo pregunta);
//   3. una decisión abierta que lo bloquea lo deja esperando (lo que viene no tiene vuelta atrás);
//   4. dos hilos con zonas que se pisan no trabajan a la vez (choques.ts);
//   5. como mucho trabajan a la vez los que diga el cupo (los que te esperan también ocupan sitio: su agente está vivo);
//   6. si hay más candidatos que sitio, primero los de la RUTA CRÍTICA: los que tienen detrás la cadena más larga de
//      hilos que esperan por ellos (arrancarlos antes acorta el proyecto entero); a igualdad, el que se pidió antes.
// Puro, sin dependencias de Node.
import { LISTOS, VIVOS, type EstadoProyecto, type Hilo } from './modelo'
import { zonasQueSePisan } from './choques'

export type Espera =
  | { hilo: string; por: 'proyecto'; detalle: string }
  | { hilo: string; por: 'presupuesto'; detalle: string }
  | { hilo: string; por: 'dependencias'; faltan: string[] }
  | { hilo: string; por: 'bloqueado'; fallaron: string[] }
  | { hilo: string; por: 'decision'; decisiones: string[] }
  | { hilo: string; por: 'zona'; con: string[]; zonas: Array<[string, string]> }
  | { hilo: string; por: 'cupo'; cupo: number }

export type Plan = {
  /** Los que arrancan ahora, en el orden en que hay que lanzarlos. */
  arrancar: string[]
  /** Los que siguen en cola, cada uno con su porqué. */
  esperan: Espera[]
  /** Cuántos hilos tiene detrás cada hilo pendiente (la ruta crítica), para enseñarlo. */
  detras: Record<string, number>
  /** Si ya no queda nada por hacer ni nada que pueda moverse solo: todos los hilos están hechos, fallidos o parados. */
  terminado: boolean
}

/** Cuántos hilos hay en la cadena más larga que espera por cada hilo (sin contarlo a él). El registro no admite ciclos
 *  (un hilo solo depende de hilos que ya existían), así que basta recorrer al revés del orden de creación. */
export function cadenaDetras(e: EstadoProyecto): Record<string, number> {
  const detras: Record<string, number> = {}
  for (const id of [...e.orden].reverse()) {
    let max = 0
    for (const otro of e.orden) {
      const h = e.hilos[otro]
      if (h.dependeDe.includes(id) && h.estado !== 'hecho') max = Math.max(max, 1 + (detras[otro] ?? 0))
    }
    detras[id] = max
  }
  return detras
}

export function planificar(e: EstadoProyecto): Plan {
  const hilos = e.orden.map((id) => e.hilos[id])
  const detras = cadenaDetras(e)
  const enCola = hilos.filter((h) => h.estado === 'en-cola')
  const terminado = hilos.length > 0 && hilos.every((h) => h.estado === 'hecho' || h.estado === 'fallido' || h.estado === 'parado')
  const esperan: Espera[] = []
  const plan = (arrancar: string[]): Plan => ({ arrancar, esperan, detras, terminado })

  const p = e.proyecto
  if (p.estado !== 'activo') {
    for (const h of enCola) esperan.push({ hilo: h.id, por: 'proyecto', detalle: `el proyecto está ${p.estado}` })
    return plan([])
  }
  if (p.presupuesto && e.uso.coste >= p.presupuesto.tope) {
    for (const h of enCola) esperan.push({ hilo: h.id, por: 'presupuesto', detalle: `se gastó ${redondo(e.uso.coste)} de ${redondo(p.presupuesto.tope)} ${p.presupuesto.moneda}` })
    return plan([])
  }

  const candidatos: Hilo[] = []
  for (const h of enCola) {
    const fallaron = h.dependeDe.filter((d) => e.hilos[d].estado === 'fallido' || e.hilos[d].estado === 'parado')
    if (fallaron.length) { esperan.push({ hilo: h.id, por: 'bloqueado', fallaron }); continue }
    const faltan = h.dependeDe.filter((d) => !LISTOS.includes(e.hilos[d].estado))
    if (faltan.length) { esperan.push({ hilo: h.id, por: 'dependencias', faltan }); continue }
    const decisiones = Object.values(e.decisiones).filter((d) => d.estado === 'abierta' && d.bloquea && d.hilo === h.id).map((d) => d.id)
    if (decisiones.length) { esperan.push({ hilo: h.id, por: 'decision', decisiones }); continue }
    candidatos.push(h)
  }

  // la ruta crítica primero; a igualdad, el orden en que se pidieron
  const pos = new Map(e.orden.map((id, i) => [id, i]))
  candidatos.sort((a, b) => detras[b.id] - detras[a.id] || pos.get(a.id)! - pos.get(b.id)!)

  const ocupados = hilos.filter((h) => VIVOS.includes(h.estado))
  let libres = Math.max(0, p.cupo - ocupados.length)
  const arrancar: string[] = []
  const elegidos: Hilo[] = []
  for (const h of candidatos) {
    // con los que trabajan y con los que ya van a arrancar en esta misma vuelta
    const pisados = [...ocupados, ...elegidos].map((o) => ({ o, zonas: zonasQueSePisan(h.zonas, o.zonas) })).filter((x) => x.zonas.length)
    if (pisados.length) { esperan.push({ hilo: h.id, por: 'zona', con: pisados.map((x) => x.o.id), zonas: pisados.flatMap((x) => x.zonas) }); continue }
    if (libres === 0) { esperan.push({ hilo: h.id, por: 'cupo', cupo: p.cupo }); continue }
    arrancar.push(h.id); elegidos.push(h); libres--
  }
  return plan(arrancar)
}

const redondo = (n: number) => Math.round(n * 100) / 100

/** Todo lo que lleva un hilo, también lo que llevaban los que lleva. */
export function llevaTodo(e: EstadoProyecto, id: string): string[] {
  const vistos = new Set<string>(), pila = [...(e.hilos[id]?.lleva ?? [])]
  while (pila.length) { const x = pila.pop()!; if (!vistos.has(x)) { vistos.add(x); pila.push(...(e.hilos[x]?.lleva ?? [])) } }
  return e.orden.filter((x) => vistos.has(x))
}

/** De qué hilos tiene que llevarse el trabajo el hilo `id` al arrancar: los de los que depende que acabaron sin
 *  traerse a casa. Si uno ya va dentro de otro (B empezó con lo de A, y este depende de A y de B), solo B: el trabajo
 *  de A no puede entrar dos veces. */
export function testigosPara(e: EstadoProyecto, id: string): string[] {
  const deps = (e.hilos[id]?.dependeDe ?? []).filter((d) => e.hilos[d].estado === 'para-revisar')
  const dentro = new Set(deps.flatMap((d) => llevaTodo(e, d)))
  return deps.filter((d) => !dentro.has(d))
}

/** Quién lleva el trabajo de un hilo dentro de su copia, si alguien vivo lo lleva: traer a ese trae también a este. */
export function llevadoPor(e: EstadoProyecto, id: string): string | null {
  for (const x of e.orden) if (!['fallido', 'parado'].includes(e.hilos[x].estado) && llevaTodo(e, x).includes(id)) return x
  return null
}
