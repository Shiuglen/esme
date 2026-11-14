// Qué hace cada mensaje que llega de un chat vinculado, y lo que Esme contesta: corto, en español y con el recibo delante.
// Texto libre o /tarea → una tarea nueva (en la última carpeta, o «en <nombre>:» entre las recientes). /estado, /ver,
// /parar, /aplicar (con botón de confirmar) y /deshacer, con el número que da /estado. Puro: el servicio lo ejecuta.
import { basename } from 'node:path'
import type { TareaFuera } from '../puerta/nucleo'
import type { Boton } from './tipos'

export type Orden =
  | { tipo: 'vincular'; codigo: string }
  | { tipo: 'tarea'; texto: string; carpeta: { nombre: string; resto: string } | null }
  | { tipo: 'estado' }
  | { tipo: 'ver' | 'parar' | 'aplicar' | 'deshacer'; n: number | null }
  | { tipo: 'ayuda' }
  | { tipo: 'desconocida'; orden: string }

export const MAX_TAREA = 4000
export const MAX_RECIENTES = 10
const MAX_DIFF_CHAT = 3500
const CON_NUMERO = ['ver', 'parar', 'aplicar', 'deshacer'] as const

/** Lo que pide un mensaje. «/orden@tubot» vale igual que «/orden» (así llegan en los grupos). */
export function interpretar(texto: string): Orden {
  const t = texto.trim()
  const m = /^\/([\wáéíóúñ]+)(?:@\w+)?(?:\s+([\s\S]*))?$/i.exec(t)
  // lo que empieza por «/» es siempre una orden: una que no existe nunca se toma por una tarea
  if (!m) return t.startsWith('/') ? { tipo: 'desconocida', orden: t.slice(1, 30) } : tarea(t)
  const orden = m[1].toLowerCase(), resto = (m[2] ?? '').trim()
  if (orden === 'vincular') return { tipo: 'vincular', codigo: resto.replace(/\s+/g, '') }
  if (orden === 'tarea') return resto ? tarea(resto) : { tipo: 'ayuda' }
  if (orden === 'estado') return { tipo: 'estado' }
  if (orden === 'start' || orden === 'ayuda' || orden === 'help') return { tipo: 'ayuda' }
  if ((CON_NUMERO as readonly string[]).includes(orden)) {
    const n = /^\d{1,3}$/.test(resto) ? Number(resto) : null
    return { tipo: orden as (typeof CON_NUMERO)[number], n: n && n > 0 ? n : null }
  }
  return { tipo: 'desconocida', orden }
}

function tarea(texto: string): Orden {
  const c = /^en\s+([^\s:,]{1,80})\s*[:,]\s*([\s\S]+)$/i.exec(texto)
  return { tipo: 'tarea', texto, carpeta: c ? { nombre: c[1], resto: c[2].trim() } : null }
}

/** Tus carpetas de trabajo, la más reciente primero (sin repetir): de ahí sale «la última» y los nombres que valen. */
export function carpetasRecientes(tareas: readonly { carpeta: string | null; inicio: number }[], max = MAX_RECIENTES): string[] {
  const out: string[] = []
  for (const t of [...tareas].sort((a, b) => b.inicio - a.inicio)) {
    if (t.carpeta && !out.includes(t.carpeta)) out.push(t.carpeta)
    if (out.length >= max) break
  }
  return out
}

/** Dónde trabaja la tarea y con qué texto. «en <nombre>:» elige entre las recientes (o «en nueva:», una carpeta vacía);
 *  si el nombre no es de ninguna, se lee como texto normal (así «En resumen, …» no se pierde) en la última carpeta. */
export function elegirCarpeta(recientes: readonly string[], o: Extract<Orden, { tipo: 'tarea' }>): { carpeta: string | null; texto: string } {
  const c = o.carpeta
  if (c) {
    const nombre = c.nombre.toLowerCase()
    if (nombre === 'nueva') return { carpeta: null, texto: c.resto }
    const hallada = recientes.find((r) => basename(r).toLowerCase() === nombre)
    if (hallada) return { carpeta: hallada, texto: c.resto }
  }
  return { carpeta: recientes[0] ?? null, texto: o.texto }
}

// --- lo que se contesta -------------------------------------------------------------------------------------------------
export const AYUDA = [
  'Lo que me escribas aquí es una tarea nueva: trabaja en una copia aparte y nada toca tu carpeta sin tu sí.',
  '«en <carpeta>: …» elige una de tus carpetas recientes («en nueva: …», una vacía).',
  '/estado: tus tareas pedidas desde aquí, con su número.',
  '/ver 1 · /parar 1 · /aplicar 1 · /deshacer 1',
  'Una nota de voz: te digo lo que entendí antes de empezar.',
].join('\n')

const ESTADO: Record<TareaFuera['estado'], string> = { trabajando: 'trabaja', 'te-necesita': 'te necesita', 'para-revisar': 'lista', fallo: 'no terminó', parada: 'parada' }
const RECIBO: Record<TareaFuera['recibo']['estado'], string> = {
  verificado: 'Comprobado', falla: 'La comprobación falla', 'sin-pruebas': 'Sin pruebas', texto: 'Respuesta', 'sin-cambios': 'Sin cambios', pendiente: 'Pendiente',
}
const carpetaCorta = (c: string | null) => (c ? basename(c) : 'carpeta nueva')
const signo = (mas: number, menos: number) => `+${mas} −${menos}`
const dinero = (c: TareaFuera['coste']) => (c ? `${c.cantidad.toFixed(c.cantidad < 0.1 ? 3 : 2).replace('.', ',')} ${c.moneda === 'USD' ? 'US$' : c.moneda}` : null)
const tiempo = (ms: number) => (ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.round(ms / 60_000)} min`)

export function textoEmpezada(titulo: string, carpeta: string | null, aviso?: string): string {
  return `Empiezo «${titulo}» en ${carpetaCorta(carpeta)} (en una copia aparte). Te aviso al acabar.${aviso ? `\n${aviso}` : ''}`
}

export function textoEstado(tareas: readonly TareaFuera[]): string {
  if (!tareas.length) return 'No hay tareas pedidas desde aquí. Escríbeme lo que quieras hacer.'
  return tareas.slice(0, MAX_RECIENTES).map((t, i) => {
    const recibo = t.final && t.recibo.estado !== 'pendiente' ? ` · ${RECIBO[t.recibo.estado]}` : ''
    const aplicada = t.aplicacion?.estado === 'aplicada' ? ' · aplicada' : ''
    return `${i + 1}. «${t.titulo}» · ${ESTADO[t.estado]}${recibo}${aplicada} (${t.ia})`
  }).join('\n')
}

/** Una tarea con su recibo delante: cómo acabó, qué se comprobó, qué ficheros cambió y lo que costó. */
export function textoTarea(t: TareaFuera): string {
  const cabeza = t.estado === 'para-revisar' ? `«${t.titulo}» terminó.` : t.estado === 'fallo' ? `«${t.titulo}» no terminó.` : `«${t.titulo}»: ${ESTADO[t.estado]}.`
  const lineas = [cabeza, `${RECIBO[t.recibo.estado]}: ${t.recibo.frase}`]
  if (t.cambios?.ficheros) {
    lineas.push(`${t.cambios.ficheros} ${t.cambios.ficheros === 1 ? 'fichero' : 'ficheros'} (${signo(t.cambios.mas, t.cambios.menos)}):`)
    for (const f of t.cambios.lista.slice(0, 8)) lineas.push(`· ${f.ruta} (${signo(f.mas, f.menos)})`)
    if (t.cambios.ficheros > 8) lineas.push(`· y ${t.cambios.ficheros - 8} más`)
  } else if (t.respuesta) lineas.push(t.respuesta.slice(0, 1500))
  if (t.aplicacion) lineas.push(t.aplicacion.frase)
  lineas.push([carpetaCorta(t.carpeta), t.ia, tiempo(t.tiempoMs), dinero(t.coste)].filter(Boolean).join(' · '))
  return lineas.join('\n')
}

/** Los botones de una tarea terminada: aplicar (si se puede) y ver el diff (si hay cambios). */
export function botonesTarea(t: TareaFuera): Boton[][] {
  const fila: Boton[] = []
  if (t.puedes.includes('aplicar')) fila.push({ texto: 'Aplicar', dato: `a:${t.id}` })
  if (t.cambios?.ficheros) fila.push({ texto: 'Ver diff', dato: `d:${t.id}` })
  return fila.length ? [fila] : []
}

export function textoDiff(t: Pick<TareaFuera, 'titulo'>, diff: { texto: string; truncado: boolean } | undefined): string {
  if (!diff?.texto) return `«${t.titulo}» no tiene diff que enseñar.`
  const cabe = diff.texto.length > MAX_DIFF_CHAT
  return `Diff de «${t.titulo}»${diff.truncado || cabe ? ' (recortado: entero, en Esme)' : ''}:\n${diff.texto.slice(0, MAX_DIFF_CHAT)}`
}

export function textoConfirmarAplicar(t: TareaFuera): { texto: string; botones: Boton[][] } {
  return {
    texto: `¿Aplico «${t.titulo}» a ${carpetaCorta(t.carpeta)}? ${t.cambios?.ficheros ?? 0} ficheros. ${RECIBO[t.recibo.estado]}: ${t.recibo.frase}`,
    botones: [[{ texto: 'Sí, aplicar', dato: `ac:${t.id}` }, { texto: 'No', dato: 'x' }]],
  }
}

export const hora = (ms: number) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }

/** El permiso tal como lo pide la tarea, con su texto real. */
export function textoPermiso(p: { tarea: string; ia: string; permiso: string }): string {
  return `«${p.tarea}» te necesita.\n${p.ia} pide permiso: ${p.permiso}`
}
/** Lo que queda escrito en el mensaje del permiso cuando ya se contestó (aquí o en la ventana). */
export function textoPermisoContestado(base: string, c: { como: 'si' | 'no' | 'ventana' | 'siguio'; cuando: number; canal?: string }): string {
  const fin = c.como === 'si' ? `Permitido desde ${c.canal ?? 'aquí'} a las ${hora(c.cuando)}.`
    : c.como === 'no' ? `No permitido desde ${c.canal ?? 'aquí'} a las ${hora(c.cuando)}.`
      : c.como === 'ventana' ? 'Ya se contestó en Esme.' : 'La tarea ya siguió: este botón ya no vale.'
  return `${base}\n${fin}`
}

/** Lo entendido de una nota de voz, con un botón para empezar: nada se hace solo por lo que se oyó. */
export function textoVoz(entendido: string, token: string): { texto: string; botones: Boton[][] } {
  return { texto: `Entendí: «${entendido}»\n¿Empiezo esta tarea?`, botones: [[{ texto: 'Empezar', dato: `v:${token}` }, { texto: 'No', dato: 'x' }]] }
}
