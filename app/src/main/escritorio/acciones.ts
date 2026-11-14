// Un solo juego de acciones para el escritorio, neutral entre proveedores: el bucle habla este, y se traduce desde y
// hacia el uso del ordenador de Anthropic (`computer_20251124` y el conjunto `computer_toolset_20260801`) y el de
// OpenAI (`computer_use`: click, double_click, drag, keypress, move, screenshot, scroll, type, wait). Así vale
// cualquier modelo con visión: el que trae su herramienta de ordenador y el que solo sabe devolver JSON con coordenadas.
//
// Las coordenadas llegan en el espacio de la captura que vio la IA (que puede ir reducida para pesar menos fichas) y
// se pasan aquí a la pantalla de verdad. Puro: sin Node ni Electron.
import { z } from 'zod'
import type { AccionEscritorio, OpEscritorio, Punto, Tamano } from './tipos'

export const OPS: readonly OpEscritorio[] = ['captura', 'mover', 'clic', 'arrastrar', 'escribir', 'tecla', 'desplazar', 'esperar', 'abrir']
const BOTONES = ['izquierdo', 'derecho', 'central'] as const
const HACIA = ['arriba', 'abajo', 'izquierda', 'derecha'] as const
/** Cuántos píxeles de desplazamiento son una muesca de la rueda (OpenAI habla en píxeles; X11, en muescas). */
export const PX_POR_MUESCA = 100

const num = z.number().finite()
export const ESQUEMA_ACCION = z.object({
  op: z.enum(OPS as [OpEscritorio, ...OpEscritorio[]]),
  x: num.optional(),
  y: num.optional(),
  desde: z.object({ x: num, y: num }).optional(),
  ref: z.string().max(40).optional(),
  boton: z.enum(BOTONES).optional(),
  veces: z.number().int().min(1).max(20).optional(),
  con: z.string().max(40).optional(),
  texto: z.string().max(4000).optional(),
  teclas: z.string().max(120).optional(),
  hacia: z.enum(HACIA).optional(),
  cantidad: z.number().int().min(1).max(30).optional(),
  ms: z.number().int().min(0).max(30_000).optional(),
  zona: z.tuple([num, num, num, num]).optional(),
  programa: z.string().min(1).max(200).optional(),
  args: z.array(z.string().max(500)).max(20).optional(),
})

export type Resultado<T> = { ok: true; valor: T } | { ok: false; error: string }
const mal = (error: string): { ok: false; error: string } => ({ ok: false, error })

// ── Teclas ─────────────────────────────────────────────────────────────────────────────────────────────────────────
export type Mod = 'ctrl' | 'shift' | 'alt' | 'super'
export type Combinacion = { mods: Mod[]; tecla: string }   // `tecla`: un nombre de keysym de X («Return», «F4») o un carácter

const MODS: Record<string, Mod> = {
  ctrl: 'ctrl', control: 'ctrl', ctl: 'ctrl', strg: 'ctrl', control_l: 'ctrl', control_r: 'ctrl',
  shift: 'shift', mayus: 'shift', mayús: 'shift', shift_l: 'shift', shift_r: 'shift',
  alt: 'alt', option: 'alt', opt: 'alt', alt_l: 'alt', alt_r: 'alt',
  super: 'super', meta: 'super', win: 'super', windows: 'super', cmd: 'super', command: 'super', super_l: 'super', super_r: 'super',
}
const SOLO_MOD: Record<Mod, string> = { ctrl: 'Control_L', shift: 'Shift_L', alt: 'Alt_L', super: 'Super_L' }
// Los nombres que se aceptan (de xdotool, de OpenAI, del navegador y en español), al nombre de keysym de X.
const NOMBRES: Record<string, string> = {
  return: 'Return', enter: 'Return', intro: 'Return', kp_enter: 'Return',
  tab: 'Tab', tabulador: 'Tab', escape: 'Escape', esc: 'Escape',
  backspace: 'BackSpace', retroceso: 'BackSpace', delete: 'Delete', del: 'Delete', supr: 'Delete', suprimir: 'Delete',
  home: 'Home', inicio: 'Home', end: 'End', fin: 'End',
  prior: 'Prior', pageup: 'Prior', page_up: 'Prior', repag: 'Prior', next: 'Next', pagedown: 'Next', page_down: 'Next', avpag: 'Next',
  left: 'Left', arrowleft: 'Left', izquierda: 'Left', right: 'Right', arrowright: 'Right', derecha: 'Right',
  up: 'Up', arrowup: 'Up', arriba: 'Up', down: 'Down', arrowdown: 'Down', abajo: 'Down',
  insert: 'Insert', ins: 'Insert', space: 'space', espacio: 'space', menu: 'Menu',
  print: 'Print', printscreen: 'Print', imppant: 'Print', capslock: 'Caps_Lock', caps_lock: 'Caps_Lock',
  plus: 'plus', minus: 'minus',
}
/** Los keysym de X de las teclas con nombre. Un carácter suelto se resuelve con `keysymDeCaracter`. */
export const KEYSYMS: Record<string, number> = {
  Return: 0xff0d, Tab: 0xff09, Escape: 0xff1b, BackSpace: 0xff08, Delete: 0xffff, Home: 0xff50, Left: 0xff51, Up: 0xff52,
  Right: 0xff53, Down: 0xff54, Prior: 0xff55, Next: 0xff56, End: 0xff57, Insert: 0xff63, Menu: 0xff67, Print: 0xff61,
  Caps_Lock: 0xffe5, space: 0x20, plus: 0x2b, minus: 0x2d,
  Shift_L: 0xffe1, Control_L: 0xffe3, Alt_L: 0xffe9, Super_L: 0xffeb,
  ...Object.fromEntries(Array.from({ length: 24 }, (_, i) => [`F${i + 1}`, 0xffbe + i])),
}
/** El keysym de un carácter: Latin-1 tal cual; el resto de Unicode, 0x01000000 + su código (así lo define X11). */
export function keysymDeCaracter(c: string): number {
  const cp = c.codePointAt(0) ?? 0
  if (c === '\n' || c === '\r') return KEYSYMS.Return
  if (c === '\t') return KEYSYMS.Tab
  return (cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff) ? cp : 0x01000000 + cp
}
export const keysymDe = (tecla: string): number => KEYSYMS[tecla] ?? keysymDeCaracter(tecla)

function leerUna(s: string): Resultado<Combinacion> {
  const t = s.trim()
  if (!t) return mal('combinación vacía')
  // «ctrl++» es ctrl con la tecla «+»
  const partes = t.endsWith('++') ? [...t.slice(0, -2).split('+'), '+'] : t === '+' ? ['+'] : t.split('+')
  if (partes.some((p) => !p.trim())) return mal(`combinación mal escrita: «${s}»`)
  const mods: Mod[] = []
  for (const p of partes.slice(0, -1)) {
    const m = MODS[p.trim().toLowerCase()]
    if (!m) return mal(`«${p}» no es una tecla que se mantenga (ctrl, shift, alt o super)`)
    if (!mods.includes(m)) mods.push(m)
  }
  const ultima = partes.at(-1)!.trim()
  const bajo = ultima.toLowerCase()
  if (MODS[bajo]) {
    // un modificador solo («super») o el último de la lista («ctrl+shift»): se pulsa como tecla
    if (!mods.length) return { ok: true, valor: { mods: [], tecla: SOLO_MOD[MODS[bajo]] } }
    return { ok: true, valor: { mods, tecla: SOLO_MOD[MODS[bajo]] } }
  }
  const f = /^f([1-9]|1\d|2[0-4])$/.exec(bajo)
  const tecla = f ? `F${f[1]}` : NOMBRES[bajo] ?? (KEYSYMS[ultima] !== undefined ? ultima : [...ultima].length === 1 ? (mods.length ? bajo : ultima) : '')
  if (!tecla) return mal(`no conozco la tecla «${ultima}»`)
  return { ok: true, valor: { mods, tecla } }
}

/** Lee «ctrl+shift+t», «Return», «alt+F4» o varias separadas por espacios («ctrl+a Delete»), como las da xdotool. */
export function leerTeclas(s: string): Resultado<Combinacion[]> {
  const trozos = s.trim().split(/\s+/).filter(Boolean)
  if (!trozos.length) return mal('faltan las teclas')
  if (trozos.length > 10) return mal('demasiadas teclas de una vez (máximo 10)')
  const out: Combinacion[] = []
  for (const t of trozos) {
    const r = leerUna(t)
    if (!r.ok) return r
    out.push(r.valor)
  }
  return { ok: true, valor: out }
}
/** Solo modificadores («shift», «ctrl+shift»): lo que se mantiene durante un clic o un desplazamiento. */
export function leerModificadores(s: string): Resultado<Mod[]> {
  const mods: Mod[] = []
  for (const p of s.split('+').map((x) => x.trim().toLowerCase()).filter(Boolean)) {
    const m = MODS[p]
    if (!m) return mal(`«${p}» no es una tecla que se mantenga`)
    if (!mods.includes(m)) mods.push(m)
  }
  return { ok: true, valor: mods }
}
export const textoCombinacion = (c: Combinacion): string => [...c.mods, c.tecla].join('+')

// ── Validar ────────────────────────────────────────────────────────────────────────────────────────────────────────
const tienePunto = (a: AccionEscritorio) => typeof a.x === 'number' && typeof a.y === 'number'

/** Valida una acción neutral: la forma con zod y, después, lo que cada `op` necesita. */
export function validarAccion(crudo: unknown): Resultado<AccionEscritorio> {
  const r = ESQUEMA_ACCION.safeParse(crudo)
  if (!r.success) return mal(`acción mal formada: ${r.error.issues.map((i) => `${i.path.join('.') || 'op'}: ${i.message}`).join('; ')}`)
  const a = r.data as AccionEscritorio
  if (a.con !== undefined) { const m = leerModificadores(a.con); if (!m.ok) return m }
  switch (a.op) {
    case 'mover': if (!tienePunto(a)) return mal('mover necesita x e y'); break
    case 'clic':
      if (!tienePunto(a) && !a.ref) return mal('clic necesita x e y (o la ref de un elemento)')
      if ((a.veces ?? 1) > 3) return mal('clic: como mucho triple (veces 1, 2 o 3)')
      break
    case 'arrastrar': if (!tienePunto(a)) return mal('arrastrar necesita x e y (adónde)'); break
    case 'escribir': if (!a.texto) return mal('escribir necesita el texto'); break
    case 'tecla': { if (!a.teclas) return mal('tecla necesita las teclas («Return», «ctrl+s»)'); const t = leerTeclas(a.teclas); if (!t.ok) return t; break }
    case 'desplazar': if (!a.hacia) return mal('desplazar necesita hacia (arriba, abajo, izquierda o derecha)'); break
    case 'abrir': if (!a.programa?.trim()) return mal('abrir necesita el programa'); break
    case 'captura':
      if (a.zona && (a.zona[2] <= a.zona[0] || a.zona[3] <= a.zona[1])) return mal('la zona va de (x1, y1) a (x2, y2), con x2 > x1 e y2 > y1')
      break
    case 'esperar': break
  }
  return { ok: true, valor: a }
}

// ── Escalado entre la captura que ve la IA y la pantalla de verdad ────────────────────────────────────────────────
/** El tamaño al que se reduce la captura para la IA: cabe en `max` sin deformarse y nunca se agranda. */
export function tamanoParaModelo(pantalla: Tamano, max: Tamano = { ancho: 1024, alto: 768 }): Tamano {
  const f = Math.min(1, max.ancho / pantalla.ancho, max.alto / pantalla.alto)
  return { ancho: Math.max(1, Math.round(pantalla.ancho * f)), alto: Math.max(1, Math.round(pantalla.alto * f)) }
}
const dentro = (v: number, n: number) => Math.min(n - 1, Math.max(0, v))
/** Un punto de la captura, en la pantalla: por el centro del píxel, para que los bordes caigan en los bordes. */
export function aPantalla(p: Punto, captura: Tamano, pantalla: Tamano): Punto {
  return {
    x: dentro(Math.floor((p.x + 0.5) * pantalla.ancho / captura.ancho), pantalla.ancho),
    y: dentro(Math.floor((p.y + 0.5) * pantalla.alto / captura.alto), pantalla.alto),
  }
}
/** Y al revés: de la pantalla a la captura (para decirle a la IA dónde está algo que sabemos por el árbol). */
export function aCaptura(p: Punto, pantalla: Tamano, captura: Tamano): Punto {
  return {
    x: dentro(Math.floor((p.x + 0.5) * captura.ancho / pantalla.ancho), captura.ancho),
    y: dentro(Math.floor((p.y + 0.5) * captura.alto / pantalla.alto), captura.alto),
  }
}
/** Un margen de un píxel por redondeos; más allá, la IA apuntó fuera de lo que vio y se le dice. */
const fuera = (p: Punto, t: Tamano) => p.x < -1 || p.y < -1 || p.x > t.ancho || p.y > t.alto

/** Pasa las coordenadas de una acción a la pantalla. Si apunta fuera de la captura, error (que mire otra vez). */
export function accionAPantalla(a: AccionEscritorio, captura: Tamano, pantalla: Tamano): Resultado<AccionEscritorio> {
  const puntos: Punto[] = [...(tienePunto(a) ? [{ x: a.x!, y: a.y! }] : []), ...(a.desde ? [a.desde] : []),
    ...(a.zona ? [{ x: a.zona[0], y: a.zona[1] }, { x: a.zona[2], y: a.zona[3] }] : [])]
  const malo = puntos.find((p) => fuera(p, captura))
  if (malo) return mal(`(${malo.x}, ${malo.y}) cae fuera de la captura (${captura.ancho}×${captura.alto})`)
  const b: AccionEscritorio = { ...a }
  if (tienePunto(a)) { const p = aPantalla({ x: a.x!, y: a.y! }, captura, pantalla); b.x = p.x; b.y = p.y }
  if (a.desde) b.desde = aPantalla(a.desde, captura, pantalla)
  if (a.zona) {
    const p1 = aPantalla({ x: a.zona[0], y: a.zona[1] }, captura, pantalla), p2 = aPantalla({ x: a.zona[2], y: a.zona[3] }, captura, pantalla)
    b.zona = [p1.x, p1.y, Math.max(p1.x + 1, p2.x), Math.max(p1.y + 1, p2.y)]
  }
  return { ok: true, valor: b }
}

// ── Anthropic: computer_20251124 y computer_toolset_20260801 ───────────────────────────────────────────────────────
export type EntradaAnthropic = {
  action: string
  coordinate?: [number, number]
  start_coordinate?: [number, number]
  text?: string
  duration?: number
  region?: [number, number, number, number]
  repeat?: number
  scroll_amount?: number
  scroll_direction?: 'up' | 'down' | 'left' | 'right'
}
const DIRECCION: Record<string, AccionEscritorio['hacia']> = { up: 'arriba', down: 'abajo', left: 'izquierda', right: 'derecha' }
const DIRECCION_INV = { arriba: 'up', abajo: 'down', izquierda: 'left', derecha: 'right' } as const
const xy = (c?: [number, number]) => (c ? { x: c[0], y: c[1] } : {})

/** Una llamada a la herramienta de ordenador de Anthropic, en una acción neutral. */
export function desdeAnthropic(e: EntradaAnthropic): Resultado<AccionEscritorio> {
  const con = e.text?.trim() ? { con: e.text.trim() } : {}
  let a: AccionEscritorio
  switch (e.action) {
    case 'screenshot': a = { op: 'captura' }; break
    case 'zoom': if (!e.region) return mal('zoom sin region'); a = { op: 'captura', zona: e.region }; break
    case 'mouse_move': a = { op: 'mover', ...xy(e.coordinate) }; break
    case 'left_click': a = { op: 'clic', ...xy(e.coordinate), boton: 'izquierdo', ...con }; break
    case 'right_click': a = { op: 'clic', ...xy(e.coordinate), boton: 'derecho', ...con }; break
    case 'middle_click': a = { op: 'clic', ...xy(e.coordinate), boton: 'central', ...con }; break
    case 'double_click': a = { op: 'clic', ...xy(e.coordinate), boton: 'izquierdo', veces: 2, ...con }; break
    case 'triple_click': a = { op: 'clic', ...xy(e.coordinate), boton: 'izquierdo', veces: 3, ...con }; break
    case 'left_click_drag': a = { op: 'arrastrar', ...xy(e.coordinate), ...(e.start_coordinate ? { desde: { x: e.start_coordinate[0], y: e.start_coordinate[1] } } : {}) }; break
    case 'type': a = { op: 'escribir', texto: e.text ?? '' }; break
    case 'key': a = { op: 'tecla', teclas: e.text ?? '', ...(e.repeat && e.repeat > 1 ? { veces: e.repeat } : {}) }; break
    case 'scroll':
      a = { op: 'desplazar', ...xy(e.coordinate), hacia: DIRECCION[e.scroll_direction ?? 'down'], cantidad: Math.max(1, Math.round(e.scroll_amount ?? 3)), ...con }
      break
    case 'wait': a = { op: 'esperar', ms: Math.round((e.duration ?? 1) * 1000) }; break
    // pulsar sin soltar (y la posición del puntero) no tienen un equivalente seguro: si se corta a medias, queda una
    // tecla o un botón pulsado. Se le dice a la IA que use la acción entera (clic, arrastrar, tecla).
    default: return mal(`«${e.action}» no está en el juego de acciones: usa clic, arrastrar, tecla, escribir, desplazar o captura`)
  }
  return validarAccion(a)
}

/** Una acción neutral, como la diría la herramienta de Anthropic (null si no tiene equivalente: abrir, o un clic por ref). */
export function haciaAnthropic(a: AccionEscritorio): EntradaAnthropic | null {
  const c = tienePunto(a) ? { coordinate: [a.x!, a.y!] as [number, number] } : {}
  const con = a.con ? { text: a.con } : {}
  switch (a.op) {
    case 'captura': return a.zona ? { action: 'zoom', region: a.zona } : { action: 'screenshot' }
    case 'mover': return tienePunto(a) ? { action: 'mouse_move', ...c } : null
    case 'clic': {
      if (!tienePunto(a)) return null
      const boton = a.boton ?? 'izquierdo'
      const v = a.veces ?? 1
      const action = boton === 'derecho' ? 'right_click' : boton === 'central' ? 'middle_click' : v === 3 ? 'triple_click' : v === 2 ? 'double_click' : 'left_click'
      return { action, ...c, ...con }
    }
    case 'arrastrar': return tienePunto(a) ? { action: 'left_click_drag', ...c, ...(a.desde ? { start_coordinate: [a.desde.x, a.desde.y] as [number, number] } : {}) } : null
    case 'escribir': return { action: 'type', text: a.texto ?? '' }
    case 'tecla': return { action: 'key', text: a.teclas ?? '', ...(a.veces && a.veces > 1 ? { repeat: a.veces } : {}) }
    case 'desplazar': return { action: 'scroll', ...c, scroll_direction: DIRECCION_INV[a.hacia ?? 'abajo'], scroll_amount: a.cantidad ?? 3, ...con }
    case 'esperar': return { action: 'wait', duration: (a.ms ?? 1000) / 1000 }
    case 'abrir': return null
  }
}

// ── OpenAI: computer_use ───────────────────────────────────────────────────────────────────────────────────────────
export type AccionOpenAI =
  | { type: 'click'; button: 'left' | 'right' | 'wheel' | 'back' | 'forward'; x: number; y: number; keys?: string[] }
  | { type: 'double_click'; x: number; y: number; keys?: string[] }
  | { type: 'drag'; path: Punto[]; keys?: string[] }
  | { type: 'keypress'; keys: string[] }
  | { type: 'move'; x: number; y: number; keys?: string[] }
  | { type: 'screenshot' }
  | { type: 'scroll'; x: number; y: number; scrollX: number; scrollY: number; keys?: string[] }
  | { type: 'type'; text: string }
  | { type: 'wait' }

const conDe = (keys?: string[]) => (keys?.length ? { con: keys.map((k) => k.toLowerCase()).join('+') } : {})
/** Una acción de computer_use de OpenAI, en una acción neutral. */
export function desdeOpenAI(o: AccionOpenAI): Resultado<AccionEscritorio> {
  let a: AccionEscritorio
  switch (o.type) {
    case 'click': {
      if (o.button === 'back' || o.button === 'forward') return mal(`el botón «${o.button}» no está: usa la tecla alt+Left o alt+Right`)
      a = { op: 'clic', x: o.x, y: o.y, boton: o.button === 'right' ? 'derecho' : o.button === 'wheel' ? 'central' : 'izquierdo', ...conDe(o.keys) }
      break
    }
    case 'double_click': a = { op: 'clic', x: o.x, y: o.y, boton: 'izquierdo', veces: 2, ...conDe(o.keys) }; break
    case 'drag': {
      if (!o.path || o.path.length < 2) return mal('drag necesita al menos dos puntos en path')
      const fin = o.path.at(-1)!
      a = { op: 'arrastrar', desde: { x: o.path[0].x, y: o.path[0].y }, x: fin.x, y: fin.y }
      break
    }
    case 'keypress': a = { op: 'tecla', teclas: (o.keys ?? []).join('+') }; break
    case 'move': a = { op: 'mover', x: o.x, y: o.y }; break
    case 'screenshot': a = { op: 'captura' }; break
    case 'scroll': {
      const vertical = Math.abs(o.scrollY) >= Math.abs(o.scrollX)
      const px = vertical ? o.scrollY : o.scrollX
      a = { op: 'desplazar', x: o.x, y: o.y, hacia: vertical ? (px > 0 ? 'abajo' : 'arriba') : (px > 0 ? 'derecha' : 'izquierda'),
        cantidad: Math.min(30, Math.max(1, Math.round(Math.abs(px) / PX_POR_MUESCA))), ...conDe(o.keys) }
      break
    }
    case 'type': a = { op: 'escribir', texto: o.text }; break
    case 'wait': a = { op: 'esperar', ms: 1000 }; break
    default: return mal(`acción de OpenAI desconocida: «${(o as { type?: string }).type}»`)
  }
  return validarAccion(a)
}

// Los nombres de tecla que usa OpenAI (en mayúsculas, como en sus ejemplos).
const A_OPENAI: Record<string, string> = { Return: 'ENTER', Escape: 'ESC', BackSpace: 'BACKSPACE', Delete: 'DELETE', Left: 'ARROWLEFT',
  Right: 'ARROWRIGHT', Up: 'ARROWUP', Down: 'ARROWDOWN', Prior: 'PAGEUP', Next: 'PAGEDOWN', space: 'SPACE', Super_L: 'META',
  Control_L: 'CTRL', Shift_L: 'SHIFT', Alt_L: 'ALT', Tab: 'TAB', Home: 'HOME', End: 'END', Insert: 'INSERT' }
const MOD_OPENAI: Record<Mod, string> = { ctrl: 'CTRL', shift: 'SHIFT', alt: 'ALT', super: 'META' }
const keysDe = (con?: string) => {
  const m = con ? leerModificadores(con) : null
  return m?.ok && m.valor.length ? { keys: m.valor.map((x) => MOD_OPENAI[x]) } : {}
}

/** Una acción neutral, como la diría computer_use de OpenAI (null si no tiene equivalente). */
export function haciaOpenAI(a: AccionEscritorio): AccionOpenAI | null {
  switch (a.op) {
    case 'captura': return { type: 'screenshot' }
    case 'mover': return tienePunto(a) ? { type: 'move', x: a.x!, y: a.y! } : null
    case 'clic': {
      if (!tienePunto(a)) return null
      if ((a.veces ?? 1) === 2 && (a.boton ?? 'izquierdo') === 'izquierdo') return { type: 'double_click', x: a.x!, y: a.y!, ...keysDe(a.con) }
      if ((a.veces ?? 1) !== 1) return null
      return { type: 'click', button: a.boton === 'derecho' ? 'right' : a.boton === 'central' ? 'wheel' : 'left', x: a.x!, y: a.y!, ...keysDe(a.con) }
    }
    case 'arrastrar': return tienePunto(a) && a.desde ? { type: 'drag', path: [a.desde, { x: a.x!, y: a.y! }] } : null
    case 'escribir': return { type: 'type', text: a.texto ?? '' }
    case 'tecla': {
      const t = leerTeclas(a.teclas ?? '')
      if (!t.ok || t.valor.length !== 1 || (a.veces ?? 1) !== 1) return null
      const c = t.valor[0]
      return { type: 'keypress', keys: [...c.mods.map((m) => MOD_OPENAI[m]), A_OPENAI[c.tecla] ?? c.tecla.toUpperCase()] }
    }
    case 'desplazar': {
      const px = (a.cantidad ?? 3) * PX_POR_MUESCA
      const h = a.hacia ?? 'abajo'
      return { type: 'scroll', x: a.x ?? 0, y: a.y ?? 0, scrollX: h === 'derecha' ? px : h === 'izquierda' ? -px : 0, scrollY: h === 'abajo' ? px : h === 'arriba' ? -px : 0, ...keysDe(a.con) }
    }
    case 'esperar': return { type: 'wait' }
    case 'abrir': return null
  }
}

/** Lo que diga la IA, venga en el formato que venga: el neutral (`op`), el de Anthropic (`action`) o el de OpenAI
 *  (`type`). Así vale también un modelo que solo devuelve JSON con coordenadas. */
export function leerAccionCualquiera(o: unknown): Resultado<AccionEscritorio> {
  if (!o || typeof o !== 'object') return mal('la acción no es un objeto')
  const r = o as Record<string, unknown>
  if (typeof r.op === 'string') return validarAccion(r)
  if (typeof r.action === 'string') return desdeAnthropic(r as unknown as EntradaAnthropic)
  if (typeof r.type === 'string') return desdeOpenAI(r as unknown as AccionOpenAI)
  return mal('no entiendo la acción: falta op (o action, o type)')
}

// ── Una línea legible para el rastro ───────────────────────────────────────────────────────────────────────────────
const corto = (s: string, n = 40) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
export function lineaDe(a: AccionEscritorio, o: { ocultarTexto?: boolean } = {}): string {
  const en = tienePunto(a) ? ` en (${a.x}, ${a.y})` : a.ref ? ` en ${a.ref}` : ''
  const con = a.con ? ` con ${a.con}` : ''
  switch (a.op) {
    case 'captura': return a.zona ? `captura de (${a.zona[0]}, ${a.zona[1]})–(${a.zona[2]}, ${a.zona[3]})` : 'captura'
    case 'mover': return `mover a (${a.x}, ${a.y})`
    case 'clic': {
      const v = a.veces ?? 1
      const tipo = v === 3 ? 'triple clic' : v === 2 ? 'doble clic' : 'clic'
      return `${tipo}${a.boton && a.boton !== 'izquierdo' ? ` ${a.boton}` : ''}${en}${con}`
    }
    case 'arrastrar': return `arrastrar${a.desde ? ` de (${a.desde.x}, ${a.desde.y})` : ''} a (${a.x}, ${a.y})`
    case 'escribir': return o.ocultarTexto ? `escribir ${[...(a.texto ?? '')].length} caracteres (ocultos)${en}` : `escribir «${corto(a.texto ?? '')}»${en}`
    case 'tecla': return `tecla ${a.teclas}${a.veces && a.veces > 1 ? ` ×${a.veces}` : ''}`
    case 'desplazar': return `desplazar ${a.hacia} ${a.cantidad ?? 3}${en}${con}`
    case 'esperar': return `esperar ${a.ms ?? 1000} ms`
    case 'abrir': return `abrir ${a.programa}${a.args?.length ? ` ${corto(a.args.join(' '), 60)}` : ''}`
  }
}
