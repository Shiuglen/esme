// Lo que choca en tu memoria también te necesita (14-nov). Cuando una IA aprende algo que choca con lo que dijiste tú,
// la mente no decide sola (daimon/hechos.py: una IA no tumba lo tuyo): lo deja «por aclarar» y, hasta que eliges, cada
// IA lo recibe como dudoso. Hasta hoy eso solo se veía si ibas a Memoria; ahora es una decisión más de la bandeja de
// Inicio, con los dos lados a la vista y sus teclas: 1 o 2 para quedarte con uno, A si valen los dos. ↵ no decide qué es
// verdad por inercia. Puro: aquí no se pinta nada.
import type { Hecho, Hechos } from '../lib/bridge'
import { proveedorDe } from '../../main/motores/proveedor-persona'
import { choquesDe, cuandoDicho, esTuyo, iaQueSePresento, quienLoDijo, type Choque } from '../panels/vale-hoy'
import type { AccionDeHecho, Decision, Lado } from './decisiones'
import type { GrupoBarra } from './barra'

const PREFIJO = 'memoria:'
/** ¿Es de tu memoria (se abre en Memoria) y no de una tarea (se abre en su hoja)? */
export const esDeMemoria = (tarea: string) => tarea.startsWith(PREFIJO)

const nombreIA = (motor: string) => proveedorDe(motor).nombre
// la memoria, cuando nadie con nombre lo dijo: lleva su propio icono (TusIAs.tsx)
const MEMORIA = 'memoria'

/** Quién dijo lo nuevo, como sujeto de la frase, y con qué verbo: aprender en una tarea, guardar o decir. */
function sujetoDe(h: Hecho): { ia: Decision['ia']; verbo: string } | null {
  const motor = h.motor ?? (h.fuente.startsWith('taller:') ? h.fuente.split(':')[2] : null)
  if (motor) return { ia: { id: proveedorDe(motor).id, nombre: nombreIA(motor) }, verbo: 'Aprendió' }
  if (esTuyo(h)) return null
  const ia = iaQueSePresento(h.fuente)
  if (ia) return { ia: { id: proveedorDe(ia).id, nombre: nombreIA(ia) }, verbo: 'Guardó' }
  if (h.fuente === 'mcp') return { ia: { id: MEMORIA, nombre: 'Una IA' }, verbo: 'Guardó' }
  if (h.fuente.startsWith('equipo:')) return { ia: { id: MEMORIA, nombre: 'Alguien de tu equipo' }, verbo: 'Dijo' }
  return null
}

const TECLA_1 = { key: '1', ver: '1' }, TECLA_2 = { key: '2', ver: '2' }

function decisionDe(c: Choque, ahora: number): Decision {
  const clave = `${PREFIJO}${c.a.n}:${c.b.n}`
  const sujeto = sujetoDe(c.b)
  const conQue = esTuyo(c.a) ? 'con lo que dijiste tú' : 'con lo que ya sabía tu memoria'
  const lado = (h: Hecho, tecla: typeof TECLA_1): Lado => ({
    texto: h.texto, quien: `${quienLoDijo(h, nombreIA)}, ${cuandoDicho(h.desde, ahora)}`,
    elegir: { tipo: 'hecho', n: h.n, accion: 'elegir', etiqueta: 'Vale esta', principal: false, tecla },
  })
  const lados = [lado(c.a, TECLA_1), lado(c.b, TECLA_2)]
  const ambos: AccionDeHecho = { tipo: 'hecho', n: c.a.n, accion: 'ambos', etiqueta: 'Valen las dos', principal: false, tecla: { key: 'a', ver: 'A' } }
  return {
    clave, tarea: clave, titulo: c.tema ? `Tu memoria: ${c.tema}` : 'Tu memoria',
    ia: sujeto?.ia ?? { id: MEMORIA, nombre: 'Tu memoria' },
    // desde que se apuntó la más nueva de las dos: es cuando empezó a chocar
    desde: Math.max(Date.parse(c.a.apuntado) || 0, Date.parse(c.b.apuntado) || 0),
    clase: 'memoria', verbo: sujeto ? `${sujeto.verbo} algo que choca ${conQue}` : 'Tiene dos cosas que chocan',
    objeto: null, codigo: false, riesgo: 'pide',
    explica: 'Mientras no decidas, cada IA lo recibe como dudoso. Lo que no elijas queda en su historia, no se borra.',
    lados, acciones: [...lados.map((l) => l.elegir), ambos, { tipo: 'abrir', etiqueta: 'Ver en Memoria', principal: false, tecla: { key: 'o', ver: 'O' } }],
  }
}

/** Lo que choca en tu memoria, como decisiones de la bandeja: una por par, lo tuyo primero. Sin memoria, ninguna. */
export function decisionesDeMemoria(d: Hechos | null, ahora: number): Decision[] {
  return d ? choquesDe(d).map((c) => decisionDe(c, ahora)) : []
}

/** La barra de la casa con lo que choca en tu memoria dentro de «te necesita», detrás de las tareas (no paran a ninguna IA
 *  que trabaje). Sin choques, la misma barra. */
export function conLaMemoria(grupos: GrupoBarra[], deMemoria: readonly Decision[]): GrupoBarra[] {
  if (!deMemoria.length) return grupos
  const filas = deMemoria.map((d) => ({ id: d.tarea, titulo: d.titulo, estado: 'te-necesita' as const, prueba: null, ts: d.desde, ia: d.ia }))
  const hay = grupos.some((g) => g.id === 'te-necesita')
  return hay ? grupos.map((g) => (g.id === 'te-necesita' ? { ...g, filas: [...g.filas, ...filas] } : g)) : [{ id: 'te-necesita', filas }, ...grupos]
}
