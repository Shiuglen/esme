// (no se llama documento.ts para no chocar con Documento.tsx en Windows y macOS)
// Un asunto abierto en Oficio se lee como un documento (lo que se queda de «Bandeja», spec 2026-10-31-esme-v1-colaboradores):
// tu pedido como cita, lo que escribe el agente en párrafos, sus herramientas seguidas plegadas en una línea y lo que pasa
// por el camino (tu memoria, lo que aprobaste, los fallos y el final) en una nota. El pensamiento interno no se enseña. Puro.
import type { ItemLinea } from '../taller/linea'

export type Bloque =
  | { tipo: 'pedido'; clave: string; texto: string }
  | { tipo: 'escrito'; clave: string; texto: string }
  | { tipo: 'acciones'; clave: string; titulos: string[]; fallidas: number }
  | { tipo: 'nota'; clave: string; texto: string }
  | { tipo: 'fallo'; clave: string; texto: string }

const reloj = (ms: number) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }
const FALLIDA = /fail|error/i

export function documentoDe(linea: ItemLinea[]): Bloque[] {
  const out: Bloque[] = []
  const ultimo = () => out[out.length - 1]
  for (const x of linea) {
    if (x.tipo === 'texto') {
      const u = ultimo()
      if (u?.tipo === 'escrito') u.texto += x.texto
      else out.push({ tipo: 'escrito', clave: x.clave, texto: x.texto })
    } else if (x.tipo === 'herramienta') {
      const u = ultimo(), mala = FALLIDA.test(x.estado) ? 1 : 0
      if (u?.tipo === 'acciones') { u.titulos.push(x.titulo); u.fallidas += mala }
      else out.push({ tipo: 'acciones', clave: x.clave, titulos: [x.titulo], fallidas: mala })
    } else if (x.tipo === 'usuario') out.push({ tipo: 'pedido', clave: x.clave, texto: x.texto })
    else if (x.tipo === 'herencia') out.push({ tipo: 'nota', clave: x.clave, texto: `Empezó con ${x.recuerdos} ${x.recuerdos === 1 ? 'recuerdo' : 'recuerdos'} de tu mente.` })
    else if (x.tipo === 'copia') out.push({ tipo: 'nota', clave: x.clave, texto: x.texto })
    else if (x.tipo === 'aprobado') out.push({ tipo: 'nota', clave: x.clave, texto: `Aprobaste: ${x.titulo}` })
    else if (x.tipo === 'fallo') out.push({ tipo: 'fallo', clave: x.clave, texto: x.mensaje })
    else if (x.tipo === 'fin') out.push({ tipo: 'nota', clave: x.clave, texto: `Terminó en ${reloj(x.ms)}.` })
    // el pensamiento, el plan y los reintentos son del Taller: aquí no ensucian la lectura
  }
  return out.flatMap((b): Bloque[] => (b.tipo === 'escrito' ? (b.texto.trim() ? [{ ...b, texto: b.texto.trim() }] : []) : [b]))
}

// El cuadro de respuesta del documento. Mientras el motor espera tu permiso no lee mensajes: lo que escribías ahí se
// perdía con un error («sigue trabajando»). Ahora el cuadro se queda quieto, con tu texto, y dice que primero decidas.
export type Cuadro = { bloqueado: boolean; corrige: boolean; etiqueta: string; pista: string }
export function cuadroDeRespuesta(estado: string, motor: string): Cuadro {
  if (estado === 'esperando') return { bloqueado: true, corrige: false, etiqueta: 'Primero decide el permiso de arriba', pista: 'Primero decide arriba: permitir o rechazar' }
  const corrige = estado === 'trabajando' || estado === 'preparando'
  return corrige
    ? { bloqueado: false, corrige, etiqueta: `Corrige a ${motor} mientras trabaja`, pista: `Corrige a ${motor} sin parar su trabajo…` }
    : { bloqueado: false, corrige, etiqueta: `Responde o encárgale algo más a ${motor}`, pista: `Responde, o encárgale algo más a ${motor}…` }
}
