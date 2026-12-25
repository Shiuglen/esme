// (no se llama documento.ts para no chocar con Documento.tsx en Windows y macOS)
// Un asunto abierto en Oficio se lee como un documento (lo que se queda de «Bandeja», spec 2026-10-31-esme-v1-colaboradores):
// tu pedido como cita, lo que escribe el agente en párrafos, sus herramientas seguidas plegadas en una línea y lo que pasa
// por el camino (lo que aprobaste, los fallos y el final) en una nota, de qué se acuerda («Me acuerdo: …») y lo que aprendió, con su Deshacer. El pensamiento interno no se enseña. Puro.
import type { ChocaCon, ItemLinea, ParecidaRecibida } from '../taller/linea'
import type { Primero } from '../taller/me-acuerdo'
import { fraseDeTrabajo, type Paso } from './trabajo-en-frases'

export type Bloque =
  | { tipo: 'pedido'; clave: string; texto: string }
  | { tipo: 'escrito'; clave: string; texto: string }
  // sus pasos seguidos, contados en una frase («Leyó a.ts, editó b.ts y corrió `npm test`»), con la lista debajo
  | { tipo: 'acciones'; clave: string; titulos: string[]; fallidas: number; frase: string }
  | { tipo: 'nota'; clave: string; texto: string }
  // siguió en una conversación nueva con una nota, o con otro proveedor (`de`): lleva su interruptor
  | { tipo: 'relevo'; clave: string; texto: string; de?: 'proveedor' }
  | { tipo: 'fallo'; clave: string; texto: string }
  | { tipo: 'recibo'; clave: string; estado: 'verificado' | 'falla' | 'sin-pruebas'; texto: string }   // lo que la consola demostró al acabar
  // la escalera de modelos: por qué modelo empezó o a cuál subió; lleva su interruptor (quedarse con el modelo)
  | { tipo: 'escalera'; clave: string; texto: string; accion: 'empezar' | 'subir' | 'tope' | 'sin-subir' }
  | { tipo: 'aprendido'; clave: string; id: string; texto: string; nuevo: boolean; deshecho: boolean; hecho?: number; choca?: ChocaCon }   // «Aprendí: …», con Deshacer
  // «Me acuerdo: …», antes de contestar; `parecidas`, las tareas de antes que recibió la IA, con cómo acabaron
  | { tipo: 'recuerdo'; clave: string; recuerdos: number; primero?: Primero; parecidas?: ParecidaRecibida[] }

const reloj = (ms: number) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }
const FALLIDA = /fail|error/i

export function documentoDe(linea: ItemLinea[]): Bloque[] {
  const out: Bloque[] = []
  const ultimo = () => out[out.length - 1]
  const pasos = new Map<Bloque, Paso[]>()
  for (const x of linea) {
    if (x.tipo === 'texto') {
      const u = ultimo()
      if (u?.tipo === 'escrito') u.texto += x.texto
      else out.push({ tipo: 'escrito', clave: x.clave, texto: x.texto })
    } else if (x.tipo === 'herramienta') {
      const u = ultimo(), mala = FALLIDA.test(x.estado) ? 1 : 0
      const paso: Paso = { titulo: x.titulo, fallo: mala === 1, ...(x.clase ? { clase: x.clase } : {}), ...(x.nombre ? { nombre: x.nombre } : {}), ...(x.rutas ? { rutas: x.rutas } : {}), ...(x.detalle ? { detalle: x.detalle } : {}) }
      if (u?.tipo === 'acciones') { u.titulos.push(x.titulo); u.fallidas += mala; (pasos.get(u) ?? []).push(paso) }
      else { const b = { tipo: 'acciones' as const, clave: x.clave, titulos: [x.titulo], fallidas: mala, frase: '' }; pasos.set(b, [paso]); out.push(b) }
    } else if (x.tipo === 'usuario') out.push({ tipo: 'pedido', clave: x.clave, texto: x.texto })
    else if (x.tipo === 'herencia') out.push({ tipo: 'recuerdo', clave: x.clave, recuerdos: x.recuerdos, ...(x.primero ? { primero: x.primero } : {}), ...(x.parecidas ? { parecidas: x.parecidas } : {}) })
    else if (x.tipo === 'copia') out.push({ tipo: 'nota', clave: x.clave, texto: x.texto })
    else if (x.tipo === 'relevo-contexto') out.push({ tipo: 'relevo', clave: x.clave, texto: x.texto })
    else if (x.tipo === 'relevo-proveedor') out.push({ tipo: 'relevo', clave: x.clave, texto: x.texto, de: 'proveedor' })
    else if (x.tipo === 'recibo' && (x.estado === 'verificado' || x.estado === 'falla' || x.estado === 'sin-pruebas')) out.push({ tipo: 'recibo', clave: x.clave, estado: x.estado, texto: x.texto })
    else if (x.tipo === 'escalera') out.push({ tipo: 'escalera', clave: x.clave, texto: x.texto, accion: x.accion })
    else if (x.tipo === 'aprobado') out.push({ tipo: 'nota', clave: x.clave, texto: `Aprobaste: ${x.titulo}` })
    else if (x.tipo === 'fallo') out.push({ tipo: 'fallo', clave: x.clave, texto: x.mensaje })
    else if (x.tipo === 'fin') out.push({ tipo: 'nota', clave: x.clave, texto: `Terminó en ${reloj(x.ms)}.` })
    else if (x.tipo === 'aprendido') out.push({ tipo: 'aprendido', clave: x.clave, id: x.id, texto: x.texto, nuevo: x.nuevo, deshecho: x.deshecho,
      ...(x.hecho !== undefined ? { hecho: x.hecho } : {}), ...(x.choca ? { choca: x.choca } : {}) })
    // el pensamiento, el plan y los reintentos son del Taller: aquí no ensucian la lectura
  }
  return out.flatMap((b): Bloque[] => (b.tipo === 'escrito' ? (b.texto.trim() ? [{ ...b, texto: b.texto.trim() }] : [])
    : b.tipo === 'acciones' ? [{ ...b, frase: fraseDeTrabajo(pasos.get(b) ?? []) }] : [b]))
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
