// Retomar sin perder el hilo (revisión del 7-nov, B-06 y B-61). Cuando la sesión del motor se pierde —se reinició la app, la
// sesión se cayó, o se cerró tras un error o una negativa—, la sesión nueva no tiene la conversación: antes recibía solo el
// texto del turno («ahora en verde») y no sabía ni cuál era el encargo. Los adaptadores ACP no garantizan reabrir una sesión
// vieja, así que el Taller rehace lo esencial con lo que sí tiene siempre: sus propios eventos guardados.
// Puro: aquí solo se lee la historia y se compone el texto; taller.ts decide cuándo hace falta.
import type { EventoGuardado } from './taller'

export type Turno = { pedido: string; respuesta: string; herramientas: number; fin?: string }

/** Lo que pasó en cada turno: lo pedido, lo último que dijo el motor (lo de después de su última herramienta, o lo de antes
 *  si después calló), cuántas herramientas distintas usó y cómo acabó. Lo anterior al primer pedido no es un turno. */
export function turnosDe(eventos: readonly EventoGuardado[]): Turno[] {
  const out: Turno[] = []
  let actual: Turno | null = null
  let tramo = ''
  let ids = new Set<string>()
  const cerrarTramo = () => { if (actual && tramo.trim()) actual.respuesta = tramo.trim(); tramo = '' }
  for (const e of eventos) {
    if (e.tipo === 'usuario') {
      cerrarTramo()
      actual = { pedido: e.texto, respuesta: '', herramientas: 0 }
      ids = new Set()
      out.push(actual)
    } else if (!actual) continue
    else if (e.tipo === 'texto') tramo += e.texto
    else if (e.tipo === 'herramienta') {
      cerrarTramo()
      if (!ids.has(e.id)) { ids.add(e.id); actual.herramientas++ }
    } else if (e.tipo === 'fin') { cerrarTramo(); actual.fin = e.motivo }
    else if (e.tipo === 'fallo') { cerrarTramo(); actual.fin = `fallo: ${e.mensaje}` }
  }
  cerrarTramo()
  return out
}

const TOPE_FICHEROS = 20

/** Los ficheros que el motor leyó o tocó, los últimos primero y una vez cada uno, dichos desde la carpeta de la tarea.
 *  Es el mapa que la conversación nueva no tiene: sin él, vuelve a explorar para saber por dónde iba. */
export function ficherosDe(eventos: readonly EventoGuardado[], raiz?: string): string[] {
  const base = raiz ? raiz.replace(/[\\/]+$/, '') : ''
  const vistos = new Set<string>()
  for (let i = eventos.length - 1; i >= 0; i--) {
    const e = eventos[i]
    if (e.tipo !== 'herramienta') continue
    for (const r of e.rutas ?? []) {
      const corta = base && (r.startsWith(`${base}/`) || r.startsWith(`${base}\\`)) ? r.slice(base.length + 1) : r
      if (corta) vistos.add(corta)
    }
  }
  return [...vistos].slice(0, TOPE_FICHEROS)
}

const TOPE_PEDIDO = 800
const TOPE_RESPUESTA = 1500
const TOPE_TOTAL = 9000

// recorta por el medio: el principio dice de qué va y el final, cómo acabó
const recorta = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, Math.ceil(n * 0.6))} […] ${s.slice(s.length - Math.floor(n * 0.4))}`)

/** El contexto que lleva el primer mensaje de una sesión nueva en una tarea que ya trabajó: el encargo, lo pedido y lo
 *  respondido en los últimos turnos (los más viejos se omiten y se dice cuántos) y que sus cambios siguen en la carpeta.
 *  `aMedias`: la sesión se cayó en mitad del turno que se vuelve a mandar. `relevo`: nada se cayó, Esme abrió la conversación
 *  nueva para no releer la anterior (relevo-contexto.ts). `raiz`: la carpeta de la tarea, para decir sus ficheros desde ella.
 *  `de`: hasta aquí la tarea la llevó otro proveedor («Claude · tu suscripción») y a su plan no le quedaba sitio para este
 *  turno (relevo-ventana.ts): quien lee no es quien respondió, y la nota se lo dice en tercera persona.
 *  Termina en línea en blanco: el pedido va detrás. */
export function contextoDeReanudacion(o: { encargo: string; eventos: readonly EventoGuardado[]; aMedias?: boolean; relevo?: boolean; raiz?: string; de?: string; subida?: boolean }): string {
  const turnos = turnosDe(o.eventos)
  const lineas = turnos.map((t, i) => {
    const pedido = i === 0 && t.pedido.trim() === o.encargo.trim() ? '(el encargo de arriba)' : recorta(t.pedido.trim(), TOPE_PEDIDO)
    const hizo = t.herramientas ? ` Usó ${t.herramientas} ${t.herramientas === 1 ? 'herramienta' : 'herramientas'}.` : ''
    const acabo = t.fin && t.fin !== 'end_turn' ? ` Acabó: ${recorta(t.fin, 200)}.` : ''
    const dijo = t.respuesta ? `\n  ${o.de ? 'Respondió' : 'Respondiste'}: ${recorta(t.respuesta, TOPE_RESPUESTA)}` : ''
    return `— Turno ${i + 1}. ${o.de ? 'Le' : 'Te'} pidieron: ${pedido}${dijo}${hizo || acabo ? `\n ${hizo}${acabo}` : ''}`
  })
  const ficheros = ficherosDe(o.eventos, o.raiz)
  const cabeza = [
    o.de ? '[Sigues una tarea que empezó otro modelo]' : o.relevo ? '[Sigues una tarea en una conversación nueva]' : '[Retomas una tarea que ya estaba en marcha]',
    (o.de
      ? (o.subida
        ? `Hasta aquí la llevó ${o.de}, un modelo más ligero, y su comprobación falló: Esme te la pasa en una conversación nueva. `
        : `Hasta aquí la llevó ${o.de}: a su plan no le quedaba sitio para este turno y Esme te la pasa. `)
        + 'No tienes su conversación: aquí va lo esencial. '
        + 'Lo que ya cambió sigue en esta carpeta: míralo (git status, git diff) antes de seguir y no lo repitas.'
      : (o.relevo
        ? 'La conversación anterior ya pesaba mucho y Esme abrió esta para no releerla entera en cada paso. No la tienes: aquí va lo esencial. '
        : `La conversación anterior se cerró${o.aMedias ? ' a mitad de este turno' : ''} y no la tienes: aquí va lo esencial. `)
        + 'Lo que ya cambiaste sigue en esta carpeta: míralo (git status, git diff) antes de seguir y no lo repitas.'),
    '',
    `El encargo original:\n${recorta(o.encargo.trim(), TOPE_PEDIDO * 2)}`,
    ...(ficheros.length ? ['', `Los ficheros que ${o.de ? 'leyó o tocó' : 'leíste o tocaste'}, los últimos primero: ${ficheros.join(', ')}`] : []),
  ].join('\n')
  // los turnos más nuevos primero en entrar: si no caben todos, se omiten los más viejos
  const dentro: string[] = []
  let largo = cabeza.length
  for (let i = lineas.length - 1; i >= 0; i--) {
    if (largo + lineas[i].length + 1 > TOPE_TOTAL && dentro.length) break
    dentro.unshift(lineas[i]); largo += lineas[i].length + 1
  }
  const omitidos = lineas.length - dentro.length
  const historia = dentro.length
    ? `\n\nLo que pasó hasta ahora${omitidos ? ` (se omiten los ${omitidos} turnos más antiguos)` : ''}:\n${dentro.join('\n')}`
    : ''
  return `${cabeza}${historia}\n\n[Lo que te piden ahora:]\n\n`
}
