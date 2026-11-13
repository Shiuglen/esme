// Qué se aparca tras «Funciones de laboratorio» (9-nov, de la crítica a Esme frente a Claude, ChatGPT, Cursor y DeepSeek).
// Ninguno de ellos enseña a quien llega pieles a la venta, deseos de diseño, un mercado de módulos, un espejo de
// ingeniería inversa, el editor de su propia plantilla ni una segunda interfaz entera. Esme sí, y cada una es una salida
// más antes del primer resultado. No se borra nada: el interruptor, en Ajustes › Sistema, lo devuelve todo.
import { useEffect, useState } from 'react'
import { EVENTO_INTERFAZ, leerLaboratorio } from './interfaz'

export type SeccionTienda = 'herramientas' | 'skills' | 'agentes' | 'plantillas' | 'disenos' | 'deseos' | 'modulos'
// el orden es el de la utilidad para quien llega: lo primero es lo que se abre
const TIENDA: readonly { id: SeccionTienda; nombre: string; lab?: true }[] = [
  { id: 'herramientas', nombre: 'Herramientas' },
  { id: 'skills', nombre: 'Skills' },
  { id: 'agentes', nombre: 'Suscripciones' },  // «proveedores y suscripciones, nunca CLIs» (PR #33)
  { id: 'plantillas', nombre: 'Plantillas' },
  { id: 'disenos', nombre: 'Diseños', lab: true },
  { id: 'deseos', nombre: 'Deseos', lab: true },
  { id: 'modulos', nombre: 'Módulos', lab: true },
]
export const seccionesTienda = (lab: boolean) => TIENDA.filter((s) => lab || !s.lab)
/** La sección que se ve: la elegida si sigue a la vista; si se apagó el laboratorio estando en ella, la primera. */
export const seccionTiendaVisible = (elegida: SeccionTienda, lab: boolean): SeccionTienda => {
  const visibles = seccionesTienda(lab)
  return visibles.some((s) => s.id === elegida) ? elegida : visibles[0]!.id
}

export type PestanaAjustes = 'motores' | 'presupuesto' | 'apariencia' | 'plan' | 'cuenta' | 'sistema' | 'espejo'
const AJUSTES: readonly { id: PestanaAjustes; texto: string; lab?: true }[] = [
  { id: 'motores', texto: 'Proveedores' },
  { id: 'presupuesto', texto: 'Presupuesto' },
  { id: 'apariencia', texto: 'Apariencia' },
  { id: 'plan', texto: 'Tu plan' },
  { id: 'cuenta', texto: 'Cuenta' },
  { id: 'sistema', texto: 'Sistema' },
  { id: 'espejo', texto: 'Espejo', lab: true },
]
export const pestanasAjustes = (lab: boolean) => AJUSTES.filter((p) => lab || !p.lab)
export const pestanaAjustesVisible = (elegida: PestanaAjustes, lab: boolean): PestanaAjustes =>
  pestanasAjustes(lab).some((p) => p.id === elegida) ? elegida : 'motores'

/** El selector de interfaz (Oficio / Clásica) solo se enseña con el laboratorio, o a quien ya está en la clásica: si no, se quedaría sin vuelta. */
export const verSelectorInterfaz = (lab: boolean, interfaz: 'oficio' | 'clasica') => lab || interfaz === 'clasica'

/** El interruptor, vivo: cambia en cuanto alguien lo toca en Ajustes. */
export function useLaboratorio(): boolean {
  const [lab, setLab] = useState(leerLaboratorio)
  useEffect(() => { const f = () => setLab(leerLaboratorio()); addEventListener(EVENTO_INTERFAZ, f); return () => removeEventListener(EVENTO_INTERFAZ, f) }, [])
  return lab
}
