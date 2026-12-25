// Qué se aparca tras «Funciones de laboratorio» (9-nov, de la crítica a Esme frente a Claude, ChatGPT, Cursor y DeepSeek).
// Ninguno de ellos enseña a quien llega pieles a la venta, deseos de diseño, un mercado de módulos, un espejo de
// ingeniería inversa, el editor de su propia plantilla ni una segunda interfaz entera. Esme sí, y cada una es una salida
// más antes del primer resultado. No se borra nada: el interruptor, en Ajustes › Sistema, lo devuelve todo.
import { useEffect, useState } from 'react'
import { EVENTO_INTERFAZ, leerLaboratorio } from './interfaz'
import { idiomaActual, vocablo, type Clave, type Idioma } from '../lib/vocabulario'

export type SeccionTienda = 'herramientas' | 'skills' | 'agentes' | 'plantillas' | 'disenos' | 'deseos' | 'modulos'
// el orden es el de la utilidad para quien llega: lo primero es lo que se abre. Los nombres salen del glosario
// (lib/vocabulario.ts) al pedirlos, para que cambien con el idioma sin recargar.
const TIENDA: readonly { id: SeccionTienda; clave: Clave; lab?: true }[] = [
  { id: 'herramientas', clave: 'conectores' },
  { id: 'skills', clave: 'skills' },
  { id: 'plantillas', clave: 'espacios' },
  // las suscripciones se conectan en Ajustes › Tus IAs; este catálogo nombra programas (Claude Code, Gemini CLI…),
  // y Esme es el arnés: se eligen proveedores, nunca CLIs (9-nov). Queda para el laboratorio.
  { id: 'agentes', clave: 'suscripciones', lab: true },
  { id: 'disenos', clave: 'disenos', lab: true },
  { id: 'deseos', clave: 'peticiones', lab: true },
  { id: 'modulos', clave: 'modulos', lab: true },
]
export const seccionesTienda = (lab: boolean, idioma: Idioma = idiomaActual()) =>
  TIENDA.filter((s) => lab || !s.lab).map(({ id, clave }) => ({ id, nombre: vocablo(clave, idioma) }))
/** La sección que se ve: la elegida si sigue a la vista; si se apagó el laboratorio estando en ella, la primera. */
export const seccionTiendaVisible = (elegida: SeccionTienda, lab: boolean): SeccionTienda => {
  const visibles = seccionesTienda(lab)
  return visibles.some((s) => s.id === elegida) ? elegida : visibles[0]!.id
}

export type PestanaAjustes = 'motores' | 'presupuesto' | 'apariencia' | 'plan' | 'cuenta' | 'sistema' | 'espejo'
const AJUSTES: readonly { id: PestanaAjustes; clave: Clave; lab?: true }[] = [
  { id: 'motores', clave: 'tusIAs' },
  { id: 'presupuesto', clave: 'gasto' },
  { id: 'apariencia', clave: 'apariencia' },
  { id: 'plan', clave: 'planYEquipo' },
  { id: 'cuenta', clave: 'cuenta' },
  { id: 'sistema', clave: 'sistema' },
  { id: 'espejo', clave: 'analizarPrograma', lab: true },
]
export const pestanasAjustes = (lab: boolean, idioma: Idioma = idiomaActual()) =>
  AJUSTES.filter((p) => lab || !p.lab).map(({ id, clave }) => ({ id, texto: vocablo(clave, idioma) }))
export const pestanaAjustesVisible = (elegida: PestanaAjustes, lab: boolean): PestanaAjustes =>
  pestanasAjustes(lab).some((p) => p.id === elegida) ? elegida : 'motores'

/** La terminal sale de la barra por defecto (9-nov: ningún chat de IA la enseña a quien llega); con el laboratorio vuelve al
 *  final, salvo que el espacio ya traiga la suya (el de software, por ejemplo). */
export const conTerminal = <S extends { id: string; vista?: string }>(secciones: readonly S[], lab: boolean, terminal: S): S[] =>
  lab && !secciones.some((s) => s.vista === 'esme.terminal') ? [...secciones, terminal] : [...secciones]

/** El selector de interfaz (Oficio / Clásica) solo se enseña con el laboratorio, o a quien ya está en la clásica: si no, se quedaría sin vuelta. */
export const verSelectorInterfaz = (lab: boolean, interfaz: 'oficio' | 'clasica') => lab || interfaz === 'clasica'

/** El interruptor, vivo: cambia en cuanto alguien lo toca en Ajustes. */
export function useLaboratorio(): boolean {
  const [lab, setLab] = useState(leerLaboratorio)
  useEffect(() => { const f = () => setLab(leerLaboratorio()); addEventListener(EVENTO_INTERFAZ, f); return () => removeEventListener(EVENTO_INTERFAZ, f) }, [])
  return lab
}
