// Lo que falla en la ventana (un error sin atender, una promesa rechazada sin nadie) llega al informe de fallos del
// proceso principal (main/fallos), que lo limpia, lo agrupa y solo lo envía si tú quieres. Aquí no se decide nada más
// que un tope: el mismo error en cada fotograma no puede convertirse en mil mensajes.
import { bridge } from './bridge'

const TOPE = 20
const VENTANA_MS = 60_000

/** Lo que se lanzó, descrito sin lanzar otra vez. */
export function describir(e: unknown): { nombre: string; mensaje: string; pila: string } {
  if (e instanceof Error) return { nombre: e.name || 'Error', mensaje: e.message ?? '', pila: e.stack ?? '' }
  if (typeof e === 'string') return { nombre: '', mensaje: e, pila: '' }
  try { return { nombre: '', mensaje: JSON.stringify(e) ?? String(e), pila: '' } } catch { return { nombre: '', mensaje: 'un valor que no se puede describir', pila: '' } }
}

/** Empieza a escuchar. Devuelve cómo dejar de hacerlo. */
export function recogerFallosDeLaVentana(o: { ventana?: Pick<Window, 'addEventListener' | 'removeEventListener'>; anotar?: typeof bridge.fallos.anotar; ahora?: () => number } = {}): () => void {
  const w = o.ventana ?? window
  const anotar = o.anotar ?? bridge.fallos.anotar
  const ahora = o.ahora ?? Date.now
  const vistos: number[] = []
  const cabe = () => {
    const t = ahora()
    while (vistos.length && t - vistos[0] >= VENTANA_MS) vistos.shift()
    if (vistos.length >= TOPE) return false
    vistos.push(t)
    return true
  }
  const contar = (tipo: 'excepcion' | 'promesa', e: unknown, respaldo = '') => {
    try {
      if (!cabe()) return
      const d = describir(e ?? respaldo)
      // ResizeObserver avisa así cuando no le da tiempo en un fotograma: no es un fallo de nadie.
      if (/^ResizeObserver loop/.test(d.mensaje)) return
      anotar({ tipo, ...d })
    } catch { /* contar un fallo no puede ser otro fallo */ }
  }
  const alError = (ev: Event) => { const e = ev as ErrorEvent; contar('excepcion', e.error, e.message ?? '') }
  const alRechazo = (ev: Event) => contar('promesa', (ev as PromiseRejectionEvent).reason)
  w.addEventListener('error', alError)
  w.addEventListener('unhandledrejection', alRechazo)
  return () => { w.removeEventListener('error', alError); w.removeEventListener('unhandledrejection', alRechazo) }
}
