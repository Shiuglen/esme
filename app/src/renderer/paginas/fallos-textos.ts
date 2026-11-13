// Las frases del informe de fallos (Ajustes › Sistema y el aviso): qué falló dicho para una persona, cuántos esperan y
// qué hace cada modo. Aparte de la pieza para poder probarlas sin pantalla.
import type { FalloVisto, VistaFallos } from '../../main/fallos/servicio'

/** Qué parte de Esme falló y cómo, en una frase corta. */
export function queFallo(f: Pick<FalloVisto, 'proceso' | 'tipo'>): string {
  if (f.tipo === 'arranque' && f.proceso === 'principal') return 'Esme no terminó de arrancar'
  if (f.proceso === 'nativo') return 'Esme se cerró de golpe'
  if (f.proceso === 'cerebro') return f.tipo === 'caida' ? 'La memoria se cayó' : 'La memoria se cerró con un error'
  if (f.proceso === 'gpu') return 'Los gráficos se cayeron'
  if (f.proceso === 'ventana') return f.tipo === 'cuelgue' ? 'La ventana dejó de responder' : f.tipo === 'caida' || f.tipo === 'salida' ? 'La ventana se cayó' : 'Un error en la ventana'
  if (f.proceso === 'otro') return 'Un proceso de ayuda se cayó'
  return 'Un error dentro de Esme'
}

export const vecesDe = (n: number) => (n === 1 ? '1 vez' : `${n.toLocaleString('es-ES')} veces`)

/** La línea de arriba de la sección: cómo está la cosa ahora. */
export function resumenFallos(v: Pick<VistaFallos, 'fallos' | 'pendientes' | 'modo'>): string {
  if (!v.fallos.length) return 'Nada ha fallado. Si algo falla, queda apuntado en este ordenador.'
  if (!v.pendientes) return v.fallos.length === 1 ? 'Un fallo apuntado, ya enviado.' : `${v.fallos.length} fallos apuntados, todos enviados.`
  const p = v.pendientes === 1 ? 'Un fallo sin enviar' : `${v.pendientes} fallos sin enviar`
  return v.modo === 'siempre' ? `${p}: sale en cuanto se llegue al Faro.` : `${p}. No sale nada hasta que lo envíes.`
}

export const FRASE_MODO: Record<VistaFallos['modo'], string> = {
  preguntar: 'Cuando algo falle, Esme te lo dice y tú decides si lo envías.',
  siempre: 'Los fallos se envían solos, sin preguntarte. Puedes ver aquí lo que sale.',
  nunca: 'No se envía nada ni se te pregunta. Los fallos se quedan en este ordenador.',
}

/** Qué va en un informe y qué no. La prueba de main/fallos/nucleo.test.ts obliga a que sea verdad. */
export const QUE_LLEVA = 'El mensaje del error y por dónde pasó el código, la versión de Esme y tu sistema.'
export const QUE_NO_LLEVA = 'Nunca tus tareas, tus ficheros, tu memoria ni tus claves; tu carpeta personal sale como «~».'
