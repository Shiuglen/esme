// Las piezas puras de las acciones: validar lo que pide la IA, la línea que queda en el rastro (sin lo que se teclea en
// un campo sensible), las teclas en el idioma de Electron, cuándo se para una tanda y el nombre seguro de una descarga.
import { basename } from 'node:path'
import { esCampoPago, esContrasena } from './permisos'
import type { AccionNavegador, ElementoFoto, OpAccion } from './tipos'

export const OPS: readonly OpAccion[] = ['clic', 'escribir', 'elegir', 'marcar', 'encima', 'tecla', 'desplazar', 'esperar', 'atras', 'adelante', 'pestana', 'descargar']
const CON_REF = new Set<OpAccion>(['clic', 'escribir', 'elegir', 'marcar', 'encima', 'descargar'])
export const PLAZO_ESPERA = { de: 5000, min: 100, max: 30_000 }

/** Lo que falta o sobra en una acción; null si se puede intentar. */
export function validarAccion(a: AccionNavegador): string | null {
  if (!OPS.includes(a.op)) return `no sé hacer «${String(a.op)}»`
  if (CON_REF.has(a.op) && !/^e\d+$/.test(a.ref ?? '')) return `«${a.op}» necesita la referencia de un elemento (como e7)`
  if (a.op === 'escribir' && typeof a.texto !== 'string') return '«escribir» necesita el texto'
  if (a.op === 'elegir' && !a.opcion?.trim()) return '«elegir» necesita la opción'
  if (a.op === 'tecla' && !teclaElectron(a.tecla ?? '')) return `no conozco la tecla «${a.tecla ?? ''}»`
  if (a.op === 'pestana' && !a.url && !a.pestana && !a.cerrar) return '«pestana» necesita una dirección para abrir, una pestaña a la que cambiar o una que cerrar'
  if (a.op === 'desplazar' && a.ref && !/^e\d+$/.test(a.ref)) return 'la referencia no tiene forma de referencia (como e7)'
  return null
}

const recorta = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
const quien = (a: AccionNavegador, el?: ElementoFoto) => (a.ref ? `${a.ref}${el?.nombre ? ` «${recorta(el.nombre, 50)}»` : ''}` : '')

/** La línea del rastro. Lo tecleado en una contraseña o una tarjeta no se apunta nunca. */
export function lineaAccion(a: AccionNavegador, el?: ElementoFoto): string {
  switch (a.op) {
    case 'clic': return `clic en ${quien(a, el)}`
    case 'encima': return `pasar por encima de ${quien(a, el)}`
    case 'escribir': {
      const oculto = el && (esContrasena(el) || esCampoPago(el))
      const t = oculto ? '••••' : `«${recorta(a.texto ?? '', 40)}»`
      return `escribir ${t} en ${quien(a, el)}${a.enviar ? ' e Intro' : ''}`
    }
    case 'elegir': return `elegir «${recorta(a.opcion ?? '', 40)}» en ${quien(a, el)}`
    case 'marcar': return `${a.marcado === false ? 'desmarcar' : 'marcar'} ${quien(a, el)}`
    case 'tecla': return `tecla ${a.tecla}`
    case 'desplazar': return `desplazar hacia ${a.hacia === 'arriba' ? 'arriba' : 'abajo'}${a.ref ? ` en ${quien(a, el)}` : ''}`
    case 'esperar': return `esperar ${a.texto ? `a «${recorta(a.texto, 40)}»` : a.url ? `a la dirección «${a.url}»` : a.ref ? `a ${a.ref}` : 'a que cargue'}`
    case 'atras': return 'atrás'
    case 'adelante': return 'adelante'
    case 'pestana': return a.url ? `pestaña nueva: ${a.url}` : a.pestana ? `cambiar a la pestaña ${a.pestana}` : `cerrar la pestaña ${a.cerrar}`
    case 'descargar': return `descargar desde ${quien(a, el)}`
  }
}

export type TeclaElectron = { keyCode: string; modifiers: ('control' | 'shift' | 'alt' | 'meta')[] }
const NOMBRES: Record<string, string> = {
  enter: 'Enter', intro: 'Enter', return: 'Enter', tab: 'Tab', tabulador: 'Tab', escape: 'Escape', esc: 'Escape',
  backspace: 'Backspace', retroceso: 'Backspace', delete: 'Delete', supr: 'Delete', suprimir: 'Delete',
  arrowup: 'Up', up: 'Up', arriba: 'Up', arrowdown: 'Down', down: 'Down', abajo: 'Down', arrowleft: 'Left', left: 'Left',
  izquierda: 'Left', arrowright: 'Right', right: 'Right', derecha: 'Right', home: 'Home', inicio: 'Home', end: 'End', fin: 'End',
  pageup: 'PageUp', repag: 'PageUp', pagedown: 'PageDown', avpag: 'PageDown', space: 'Space', espacio: 'Space', ' ': 'Space',
}
const MODS: Record<string, TeclaElectron['modifiers'][number]> = {
  control: 'control', ctrl: 'control', shift: 'shift', mayus: 'shift', 'mayús': 'shift', alt: 'alt', meta: 'meta', cmd: 'meta', command: 'meta', super: 'meta',
}
/** «Control+a», «Enter», «Intro», «ArrowDown»… a lo que entiende `sendInputEvent`. */
export function teclaElectron(s: string): TeclaElectron | null {
  const t = s.trim()
  if (!t) return null
  // «Control++» es Control con la tecla +; «+» a secas, la tecla +
  const [tecla, partes] = t === '+' ? ['+', []] : t.endsWith('++') ? ['+', t.slice(0, -2).split('+')] : [t.split('+').pop()!.trim(), t.split('+').slice(0, -1)]
  const modifiers: TeclaElectron['modifiers'] = []
  for (const m of partes.map((x) => x.trim()).filter(Boolean)) { const k = MODS[m.toLowerCase()]; if (!k) return null; modifiers.push(k) }
  const nombre = NOMBRES[tecla.toLowerCase()] ?? (/^f([1-9]|1[0-2])$/i.test(tecla) ? tecla.toUpperCase() : [...tecla].length === 1 ? tecla : null)
  return nombre ? { keyCode: nombre, modifiers } : null
}

const sinAncla = (u: string) => u.split('#')[0]
/** ¿Se para la tanda antes de la acción que sigue? Solo importa si usa una referencia: si la página cambió de
 *  dirección o de pestaña desde la foto, sus referencias ya no son de fiar. Lo que cambie dentro de la misma página lo
 *  ve la comprobación de identidad de cada acción. */
export function debeParar(siguiente: AccionNavegador | undefined, base: { url: string; pestana: string }, ahora: { url: string; pestana: string }): string | null {
  if (!siguiente?.ref) return null
  if (ahora.pestana !== base.pestana) return `se abrió o cambió la pestaña (${ahora.pestana}): pide otra foto antes de usar ${siguiente.ref}`
  if (sinAncla(ahora.url) !== sinAncla(base.url)) return `la página cambió de dirección (${ahora.url}): pide otra foto antes de usar ${siguiente.ref}`
  return null
}

/** El nombre con que se guarda una descarga: sin rutas ni caracteres raros, y sin pisar lo que ya hay. */
export function nombreDescarga(sugerido: string, existe: (nombre: string) => boolean): string {
  const limpio = basename((sugerido || '').replace(/\\/g, '/')).replace(/[\u0000-\u001f<>:"|?*]/g, '_').replace(/^\.+/, '').trim().slice(0, 120) || 'descarga'
  if (!existe(limpio)) return limpio
  const punto = limpio.lastIndexOf('.')
  const [base, ext] = punto > 0 ? [limpio.slice(0, punto), limpio.slice(punto)] : [limpio, '']
  for (let i = 2; i < 1000; i++) { const n = `${base} (${i})${ext}`; if (!existe(n)) return n }
  return `${base}-${Date.now()}${ext}`
}
