// Ir a un sitio de la app desde cualquier rincón, sin pasar props de mano en mano: App escucha «esme:ir» y abre la
// sección. Si además se pide una pestaña, se apunta aquí para la página que aún no está montada (la toma al montarse).
export type Destino = { seccion: 'ajustes'; pestana?: string }

let pedida: { seccion: string; pestana: string } | null = null

export function irA(d: Destino) {
  pedida = d.pestana ? { seccion: d.seccion, pestana: d.pestana } : null
  dispatchEvent(new CustomEvent<Destino>('esme:ir', { detail: d }))
}

/** La pestaña que pidieron para esta sección, una sola vez (después se olvida). */
export function tomarPestana(seccion: string): string | null {
  if (pedida?.seccion !== seccion) return null
  const p = pedida.pestana
  pedida = null
  return p
}
