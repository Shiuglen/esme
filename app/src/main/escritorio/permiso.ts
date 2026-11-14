// Qué necesita tu sí antes de hacerse en el escritorio aislado. Regla pura, con mutantes en su prueba.
//
// Aunque el escritorio esté aislado de tu sesión (otra pantalla, otra carpeta de usuario, sin tus credenciales), los
// programas corren con tu usuario y ven tu disco: lo que tiene consecuencias se pregunta igual.
//   · Nada, si la tarea no declaró que usa el escritorio: la primera acción pide permiso para usarlo.
//   · Escribir en un campo de contraseña (si el árbol de accesibilidad lo sabe: estado «secure») o enviarlo con Intro.
//   · Pulsar por su ref un control que compra, envía, borra… (los mismos verbos que el navegador).
//   · Las teclas peligrosas: las de la sesión (las que agent-desktop bloquea: alt+F4, ctrl+alt+Supr, cambiar de
//     consola, bloquear…) y las que no se deshacen (shift+Supr borra sin papelera, ctrl+Intro envía en el correo).
//   · Abrir un programa fuera de la lista de los que se abren sin preguntar.
// Y lo que no se hace NUNCA, ni con permiso: teclear una clave del llavero (o algo con forma de clave) y abrir un
// programa que pide privilegios (sudo, su, pkexec…).
import { llevaSecreto, nombreConsecuente } from '../navegador/permisos'
import { leerTeclas, type Combinacion } from './acciones'
import type { AccionEscritorio, DecisionPermiso, ElementoArbol } from './tipos'

export type ContextoPermiso = {
  declarada: boolean                     // la tarea dijo que usa el escritorio (o ya diste tu sí en esta sesión)
  programas: readonly string[]           // los que se abren sin preguntar (nombre, o ruta exacta)
  secretos: readonly string[]            // las claves del llavero: solo para no teclearlas nunca
  foco?: ElementoArbol | null            // el elemento con el foco, si hay árbol
  elemento?: ElementoArbol | null        // el de la ref de la acción, si la lleva
}

const LIBRE: DecisionPermiso = { tipo: 'libre' }
const PRIVILEGIOS = new Set(['sudo', 'su', 'pkexec', 'doas', 'run0', 'gksu', 'gksudo', 'kdesu'])
const nombreBase = (p: string) => p.trim().split('/').pop() ?? ''

/** ¿Es un campo de contraseña? AT-SPI lo marca con el estado «secure» (agent-desktop) o el rol «password text». */
export const esSecreto = (e?: ElementoArbol | null): boolean =>
  !!e && (e.estados.some((s) => /^(secure|protected)$/i.test(s)) || /password/i.test(e.rol))

/** Por qué una combinación es peligrosa (o null si no lo es). */
export function teclaPeligrosa(c: Combinacion): string | null {
  const m = new Set(c.mods)
  const t = c.tecla.length === 1 ? c.tecla.toLowerCase() : c.tecla
  const solo = (...mods: string[]) => m.size === mods.length && mods.every((x) => m.has(x as never))
  if (m.has('ctrl') && m.has('alt')) {
    if (/^F([1-9]|1[0-2])$/.test(t)) return 'cambia de consola'
    if (t === 'BackSpace') return 'cierra el servidor gráfico'
    if (t === 'Delete') return 'reinicia o cierra la sesión'
    if (t === 'l') return 'bloquea la sesión'
    if (t === 't') return 'abre un terminal'
    return 'es un atajo del sistema (ctrl+alt)'
  }
  if (solo('alt') && t === 'F4') return 'cierra la ventana'
  if (solo('alt') && t === 'F2') return 'abre el diálogo de ejecutar órdenes'
  if (solo('alt') && t === 'Tab') return 'cambia de ventana'
  if (m.has('super') && ['l', 'd', 'Tab'].includes(t)) return 'es un atajo del sistema (super)'
  if (!m.size && t === 'Super_L') return 'abre el menú del sistema'
  if (solo('shift') && t === 'Delete') return 'borra sin pasar por la papelera'
  if (solo('ctrl') && t === 'Return') return 'envía (correo, chat)'
  if (solo('ctrl') && t === 'q') return 'cierra el programa sin preguntar'
  return null
}

/** ¿Necesita a la persona esta acción? */
export function permisoDe(a: AccionEscritorio, c: ContextoPermiso): DecisionPermiso {
  // lo que no se hace nunca va primero: ni con la tarea declarada ni con tu sí
  if (a.op === 'escribir') {
    const s = llevaSecreto(a.texto ?? '', c.secretos)
    if (s) return { tipo: 'nunca', motivo: `El texto lleva ${s}: no se teclea nunca. Si hace falta, pídeselo a la persona.` }
  }
  if (a.op === 'abrir') {
    if (PRIVILEGIOS.has(nombreBase(a.programa ?? ''))) return { tipo: 'nunca', motivo: `«${nombreBase(a.programa ?? '')}» pide privilegios: no se abre desde el escritorio aislado.` }
    const s = llevaSecreto((a.args ?? []).join(' '), c.secretos)
    if (s) return { tipo: 'nunca', motivo: `Los argumentos llevan ${s}.` }
  }
  if (!c.declarada) return { tipo: 'pregunta', clase: 'escritorio', motivo: 'Usar un escritorio aislado (otra pantalla y otra carpeta de usuario, sin tus credenciales)' }

  switch (a.op) {
    case 'abrir': {
      const p = (a.programa ?? '').trim()
      const dentroDeLista = p.includes('/') ? c.programas.includes(p) : c.programas.some((x) => !x.includes('/') && x === p)
      return dentroDeLista ? LIBRE : { tipo: 'pregunta', clase: 'programa', motivo: `Abrir «${p}»${a.args?.length ? ` ${a.args.join(' ').slice(0, 80)}` : ''}` }
    }
    case 'escribir': {
      const destino = a.ref ? c.elemento : c.foco
      if (esSecreto(destino)) return { tipo: 'pregunta', clase: 'campo-sensible', motivo: `Escribir en el campo de contraseña «${destino!.nombre || destino!.ref}»` }
      return LIBRE
    }
    case 'clic': {
      const e = a.ref ? c.elemento : null
      if (e && nombreConsecuente(e.nombre)) return { tipo: 'pregunta', clase: 'boton', motivo: `Pulsar «${e.nombre}»` }
      return LIBRE
    }
    case 'tecla': {
      const t = leerTeclas(a.teclas ?? '')
      if (!t.ok) return LIBRE   // no se hará: la validación ya la rechaza
      for (const comb of t.valor) {
        const p = teclaPeligrosa(comb)
        if (p) return { tipo: 'pregunta', clase: 'tecla-peligrosa', motivo: `Pulsar ${a.teclas} (${p})` }
        if (comb.tecla === 'Return' && !comb.mods.length && esSecreto(c.foco)) return { tipo: 'pregunta', clase: 'tecla-envia', motivo: 'Enviar con Intro un campo de contraseña' }
      }
      return LIBRE
    }
    default: return LIBRE
  }
}
