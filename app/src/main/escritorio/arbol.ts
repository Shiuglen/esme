// El árbol de accesibilidad del escritorio, cuando lo hay: la misma idea que la foto del navegador (cada elemento con
// una referencia corta, e1, e2…) para que la IA vea lo mismo en la web y en el escritorio, y pague texto en vez de
// una imagen por paso. Lo lee agent-desktop (Vercel Labs, Apache-2.0: AT-SPI en Linux, en X11 y en Wayland) con
// `snapshot -i --compact --include-bounds`; aquí se pasa su JSON a nuestra foto y una ref a un punto de la pantalla.
//
// Como el escritorio está aislado, actuar por ref es un clic de verdad en el centro del elemento: mover el ratón de
// esa pantalla no le quita nada a nadie. Puro.
import { aCaptura } from './acciones'
import type { ElementoArbol, FotoArbol, Punto, Tamano } from './tipos'

type NodoAD = {
  ref_id?: string
  role?: string
  name?: string
  value?: string
  description?: string
  states?: string[]
  bounds?: { x?: number; y?: number; width?: number; height?: number }
  children?: NodoAD[]
}
type SobreAD = { ok?: boolean; command?: string; data?: { app?: string; window?: { title?: string }; complete?: boolean; tree?: NodoAD }; error?: { message?: string } }

const ROL: Record<string, string> = { button: 'botón', 'push button': 'botón', textfield: 'campo', text: 'campo', entry: 'campo', 'password text': 'campo',
  checkbox: 'casilla', 'check box': 'casilla', radiobutton: 'opción', 'radio button': 'opción', link: 'enlace', menuitem: 'menú', 'menu item': 'menú',
  combobox: 'desplegable', 'combo box': 'desplegable', tab: 'pestaña', 'page tab': 'pestaña', slider: 'deslizador', treeitem: 'elemento', listitem: 'elemento', 'list item': 'elemento' }
const ESTADO: Record<string, string> = { focused: 'con foco', secure: 'contraseña', disabled: 'desactivado', checked: 'marcado', selected: 'elegido', expanded: 'abierto', readonly: 'solo lectura', required: 'obligatorio' }
export const rolEnEspanol = (r: string): string => ROL[r.toLowerCase()] ?? r

/** El sobre JSON de `agent-desktop snapshot` a nuestra foto. Si no es un snapshot bueno, error con su porqué. */
export function fotoDesdeAgentDesktop(sobre: unknown): { ok: true; foto: FotoArbol; refs: Map<string, string> } | { ok: false; error: string } {
  const s = (sobre && typeof sobre === 'object' ? sobre : {}) as SobreAD
  if (s.ok !== true || !s.data?.tree) return { ok: false, error: s.error?.message ? `agent-desktop: ${s.error.message}` : 'agent-desktop no devolvió un árbol' }
  const elementos: ElementoArbol[] = []
  const refs = new Map<string, string>()   // e1 → @s8f3k2p9:e1 (por si se quiere actuar con agent-desktop)
  const lineas: FotoArbol['lineas'] = []
  const recorrer = (n: NodoAD, nivel: number) => {
    const nombre = (n.name ?? n.description ?? '').trim()
    if (n.ref_id) {
      const ref = `e${elementos.length + 1}`
      const b = n.bounds
      const caja = b && (b.width ?? 0) > 0 && (b.height ?? 0) > 0 ? { x: b.x ?? 0, y: b.y ?? 0, ancho: b.width!, alto: b.height! } : undefined
      const e: ElementoArbol = { ref, rol: n.role ?? '', nombre, ...(n.value ? { valor: n.value } : {}), estados: n.states ?? [], ...(caja ? { caja } : {}) }
      elementos.push(e)
      refs.set(ref, n.ref_id)
      lineas.push({ nivel, ref })
    } else if (nombre || n.value) {
      lineas.push({ nivel, texto: `${n.role ? `${rolEnEspanol(n.role)} ` : ''}«${nombre || n.value}»` })
    }
    for (const h of n.children ?? []) recorrer(h, nivel + (n.ref_id || nombre ? 1 : 0))
  }
  recorrer(s.data.tree, 0)
  const foto: FotoArbol = { app: s.data.app ?? '', ...(s.data.window?.title ? { ventana: s.data.window.title } : {}), elementos, lineas, texto: '', completo: s.data.complete !== false }
  return { ok: true, foto: { ...foto, texto: textoArbol(foto) }, refs }
}

/** El árbol en texto compacto, con el centro de cada elemento en las coordenadas de la captura que ve la IA. */
export function textoArbol(foto: FotoArbol, escala?: { pantalla: Tamano; captura: Tamano }): string {
  const porRef = new Map(foto.elementos.map((e) => [e.ref, e]))
  const cab = `${foto.app}${foto.ventana ? ` — ${foto.ventana}` : ''}${foto.completo ? '' : ' (árbol cortado)'}`
  return [cab, ...foto.lineas.map((l) => {
    const sangria = '  '.repeat(l.nivel)
    const e = l.ref ? porRef.get(l.ref) : undefined
    if (!e) return `${sangria}${l.texto ?? ''}`
    const c = centro(e)
    const p = c && escala ? aCaptura(c, escala.pantalla, escala.captura) : c
    const estados = e.estados.map((s) => ESTADO[s] ?? s)
    return `${sangria}${e.ref} ${rolEnEspanol(e.rol)} «${e.nombre}»${e.valor && !e.estados.includes('secure') ? ` = «${e.valor}»` : ''}${estados.length ? ` [${estados.join(', ')}]` : ''}${p ? ` @(${p.x}, ${p.y})` : ''}`
  })].join('\n')
}

/** El centro de un elemento, en la pantalla. */
export const centro = (e: ElementoArbol): Punto | null => (e.caja ? { x: Math.round(e.caja.x + e.caja.ancho / 2), y: Math.round(e.caja.y + e.caja.alto / 2) } : null)

/** Una ref a su elemento y su punto: si no existe o no tiene caja, se dice (que vuelva a mirar). */
export function resolverRef(ref: string, foto: FotoArbol | null): { ok: true; elemento: ElementoArbol; punto: Punto } | { ok: false; error: string } {
  if (!foto) return { ok: false, error: 'no hay árbol de accesibilidad: usa x e y de la captura' }
  const e = foto.elementos.find((x) => x.ref === ref)
  if (!e) return { ok: false, error: `no hay ningún ${ref} en el árbol de ahora: vuelve a mirar` }
  if (e.estados.includes('disabled')) return { ok: false, error: `${ref} («${e.nombre}») está desactivado` }
  const p = centro(e)
  return p ? { ok: true, elemento: e, punto: p } : { ok: false, error: `${ref} no dice dónde está: usa x e y de la captura` }
}

/** El elemento con el foco (para saber si se escribe en una contraseña). */
export const conFoco = (foto: FotoArbol | null): ElementoArbol | null => foto?.elementos.find((e) => e.estados.includes('focused')) ?? null
