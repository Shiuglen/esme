// La escalera de modelos con recibo: empezar por el modelo ligero allí donde el resultado se puede comprobar, y subir
// al siguiente solo si la comprobación falla.
//
// Por qué así y no «siempre el barato primero»: lo que hace segura una escalera no es el precio, es el recibo
// (recibo.ts). Con recibo, un fallo del modelo ligero se ve y se corrige subiendo; sin recibo, se entrega como si fuera
// un acierto y nadie se entera. Por eso Esme solo baja de modelo cuando sabe que habrá con qué comprobar (la carpeta
// trae pruebas o tipos, y lo que pides cambia algo). Lo demás lo hace el modelo de tu plan, como siempre.
//
// La cuenta: el modelo ligero cuesta una fracción del grande (docs/resultados/2026-11-12-escalera.md), así que probar
// primero con él sale a cuenta aunque falle a menudo. Lo que un intento fallido sí cuesta es tu tiempo: si en este
// proveedor el peldaño falla la comprobación dos de cada tres veces, Esme deja de empezar por él (y de vez en cuando
// lo vuelve a probar, por si ha mejorado).
//
// Reglas que no se rompen:
// - Lo que eliges tú, manda: con un modelo elegido a mano la escalera no toca nada, y se puede cambiar en cualquier turno.
// - Dentro de una tarea solo se sube, nunca se baja sola: cambiar de modelo tira la caché de la conversación.
// - Sin recibo nuevo en el turno no hay subida. Y arriba del todo no se insiste: se te dice.
//
// Las cifras de la regla y lo que se le pide a la IA salen del genoma (genoma/genoma.ts): el Taller pasa la variante
// activa y, sin ella, manda la base, que es exactamente lo de antes.
import { GENOMA_BASE, type Genoma } from '../genoma/genoma'
import type { OpcionConfig } from '../motores/sesion-acp'
import type { EstadoRecibo, Recibo } from './recibo'

export type Nivel = 'bajo' | 'medio' | 'alto'
export type Peldano = { id: string; nombre: string; nivel: Nivel }

const ORDEN: Nivel[] = ['bajo', 'medio', 'alto']
// Solo nombres que se saben ordenar sin adivinar. Lo que no casa (o cuesta más que el grande, como Fable) queda fuera.
const POR_NOMBRE: [Nivel, RegExp][] = [
  ['bajo', /haiku|flash-lite|(?<![a-z])(mini|nano)(?![a-z])/i],
  ['medio', /sonnet|(?<![a-z])flash(?![a-z-])/i],
  ['alto', /opus|(?<![a-z])pro(?![a-z])/i],
]
export const nivelPorNombre = (nombre: string): Nivel | null => POR_NOMBRE.find(([, r]) => r.test(nombre))?.[0] ?? null

/** Los peldaños de un proveedor, de abajo arriba, a partir de los modelos que anuncia. Vacío si no se pueden ordenar sin
 *  adivinar: hacen falta al menos dos niveles, y un solo modelo en cada uno. */
export function peldanosDe(opcion?: OpcionConfig): Peldano[] {
  const todos = (opcion?.valores ?? []).flatMap((v) => {
    const nivel = v.id === 'default' ? null : nivelPorNombre(`${v.id} ${v.nombre}`)
    return nivel ? [{ id: v.id, nombre: v.nombre, nivel }] : []
  })
  const out = ORDEN.flatMap((n) => todos.filter((p) => p.nivel === n))
  const repetido = ORDEN.some((n) => out.filter((p) => p.nivel === n).length > 1)
  return out.length >= 2 && !repetido ? out : []
}

// Lo que pide un cambio en los ficheros, y no una explicación: solo ahí habrá algo que comprobar. Es una criba por
// palabras, estrecha a propósito: si no acierta a ver un cambio, la tarea la hace el modelo de tu plan y no se pierde nada.
const RAICES = ['arregl', 'corrig', 'corrij', 'repara', 'solucion', 'resuelv', 'implement', 'añad', 'agreg', 'refactor', 'actualiz', 'migra', 'renombr',
  'elimin', 'optimiz', 'conviert', 'reescrib']
const PALABRAS = ['crea', 'crear', 'construye', 'construir', 'programa', 'programar', 'cambia', 'cambiar', 'quita', 'quitar', 'borra', 'borrar', 'mejora', 'mejorar',
  'escribe', 'escribir', 'termina', 'terminar', 'haz', 'pon', 'sube',
  'fix', 'fixes', 'add', 'adds', 'create', 'build', 'change', 'update', 'rename', 'remove', 'delete', 'write', 'rewrite', 'make', 'improve', 'port', 'bump',
  'finish', 'solve', 'migrate', 'convert', 'optimize']
// «corrígelo» y «añádele» llevan tilde donde la raíz no: se quita el acento (la ñ se queda) antes de buscar.
const sinTildes = (s: string) => s.normalize('NFD').replace(/[\u0300\u0301\u0308]/g, '').normalize('NFC')
const CAMBIO = new RegExp(String.raw`(?<![\p{L}])(?:(?:${RAICES.join('|')})|(?:${PALABRAS.join('|')})(?![\p{L}]))`, 'iu')
const PREGUNTA = /^\s*(¿|(qué|que|cómo|como|por qué|cuál|cual|dónde|cuándo|quién|explica|explícame|dime|cuéntame|what|why|how|which|where|when|who|explain|tell me|is|are|does|do|can|could)(?![\p{L}]))/iu
/** ¿Lo pedido cambia ficheros? Una pregunta no, aunque nombre un cambio («¿qué cambia este commit?»). */
export const pideCambio = (texto: string): boolean => {
  const t = texto.trim()
  return CAMBIO.test(sinTildes(t)) && !PREGUNTA.test(t) && !/\?\s*$/.test(t)
}

/** Lo que cada peldaño lleva demostrado en este equipo, por proveedor: comprobaciones que pasó y que falló, y las veces
 *  seguidas que se saltó por flojo. */
export type Cuenta = { pasa: number; falla: number; saltos: number }
export type Historial = Record<string, Cuenta>
const clave = (proveedor: string, peldano: string) => `${proveedor}|${peldano}`
const cuentaDe = (h: Historial | undefined, proveedor: string, peldano: string): Cuenta => h?.[clave(proveedor, peldano)] ?? { pasa: 0, falla: 0, saltos: 0 }

export const MUESTRAS = GENOMA_BASE.escalera.muestras   // con menos recibos no se juzga a un peldaño (5)
export const UMBRAL = GENOMA_BASE.escalera.umbral       // por debajo de esto, empezar por él es hacerte esperar para casi nada (1/3)
export const REPROBAR = GENOMA_BASE.escalera.reprobar   // cada tantas tareas saltadas, se le da otra oportunidad (10)
const MAX_CUENTA = 40            // al llegar aquí la cuenta se parte por dos: lo reciente pesa más que lo viejo

/** ¿Este peldaño falla tanto que no merece empezar por él? La media es prudente: con pocos recibos tira hacia la mitad. */
export function flojo(c: Cuenta, g: Genoma = GENOMA_BASE): boolean {
  const n = c.pasa + c.falla
  return n >= g.escalera.muestras && (c.pasa + 1) / (n + 2) < g.escalera.umbral
}

export type Inicio = { peldano: Peldano; siguiente: Peldano | null; saltados: Peldano[]; reprueba: boolean }

/** Por qué peldaño empieza una tarea. null: no se toca nada y trabaja el modelo de tu plan (no hay escalera, no hay con
 *  qué comprobar, lo pedido no cambia nada, o todos los peldaños de abajo están flojos). */
export function empezar(o: { texto: string; comprobable: boolean; peldanos: Peldano[]; proveedor: string; historial?: Historial; genoma?: Genoma }): Inicio | null {
  if (o.peldanos.length < 2 || !o.comprobable || !pideCambio(o.texto)) return null
  const g = o.genoma ?? GENOMA_BASE
  const saltados: Peldano[] = []
  for (let i = 0; i < o.peldanos.length - 1; i++) {
    const p = o.peldanos[i]
    const c = cuentaDe(o.historial, o.proveedor, p.id)
    const reprueba = flojo(c, g) && c.saltos >= g.escalera.reprobar
    if (flojo(c, g) && !reprueba) { saltados.push(p); continue }
    return { peldano: p, siguiente: o.peldanos[i + 1], saltados, reprueba }
  }
  return null
}

/** El historial tras decidir el inicio: los saltados suman un salto, y el que se vuelve a probar empieza de cero. */
export function anotarInicio(h: Historial, proveedor: string, peldanos: Peldano[], inicio: Inicio | null, g: Genoma = GENOMA_BASE): Historial {
  const out = { ...h }
  const saltados = inicio ? inicio.saltados : peldanos.slice(0, -1).filter((p) => flojo(cuentaDe(h, proveedor, p.id), g))
  for (const p of saltados) { const c = cuentaDe(h, proveedor, p.id); out[clave(proveedor, p.id)] = { ...c, saltos: c.saltos + 1 } }
  if (inicio?.reprueba) { const c = cuentaDe(h, proveedor, inicio.peldano.id); out[clave(proveedor, inicio.peldano.id)] = { ...c, saltos: 0 } }
  return out
}

/** El historial tras un recibo: solo cuentan los que dicen algo (pasó o falló). */
export function anotarRecibo(h: Historial, proveedor: string, peldano: string, estado: EstadoRecibo): Historial {
  if (estado !== 'verificado' && estado !== 'falla') return h
  const c = cuentaDe(h, proveedor, peldano)
  let pasa = c.pasa + (estado === 'verificado' ? 1 : 0), falla = c.falla + (estado === 'falla' ? 1 : 0)
  if (pasa + falla >= MAX_CUENTA) { pasa = Math.round(pasa / 2); falla = Math.round(falla / 2) }
  return { ...h, [clave(proveedor, peldano)]: { pasa, falla, saltos: c.saltos } }
}

export type Subida = { accion: 'subir'; de: Peldano; a: Peldano } | { accion: 'tope'; de: Peldano }

/** Lo que toca al acabar un turno. Solo con un recibo NUEVO que diga «falla» y con la tarea en un peldaño de la
 *  escalera: el modelo de tu plan y los elegidos a mano no se mueven. Arriba del todo no se sube: se avisa. */
export function trasElRecibo(o: { recibo: Recibo | null | undefined; nuevo: boolean; actual: string | undefined; peldanos: Peldano[] }): Subida | null {
  if (!o.nuevo || o.recibo?.estado !== 'falla') return null
  const i = o.peldanos.findIndex((p) => p.id === o.actual)
  if (i < 0) return null
  const de = o.peldanos[i], a = o.peldanos[i + 1]
  return a ? { accion: 'subir', de, a } : { accion: 'tope', de }
}

const cita = (prueba?: string) => (prueba ? ` («${prueba}»)` : '')

/** Lo que lee la persona cuando la tarea empieza por un peldaño que no es el modelo de su plan. */
export function avisoDeInicio(i: Inicio, h: Historial | undefined, proveedor: string): string {
  const sube = i.siguiente ? ` Si la comprobación falla, sigo con ${i.siguiente.nombre}.` : ''
  if (i.saltados.length) {
    const s = i.saltados[i.saltados.length - 1], c = cuentaDe(h, proveedor, s.id)
    return `Empiezo con ${i.peldano.nombre}: con ${s.nombre} la comprobación falló ${c.falla} de las últimas ${c.pasa + c.falla} veces.${sube}`
  }
  return `Empiezo con ${i.peldano.nombre}: aquí hay con qué comprobar el resultado.${sube}`
}
const miles = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
/** `enFrio`: lo que pesaba la conversación que se deja, si el peldaño de arriba sigue en una nueva (relevo-contexto.ts). */
export const avisoDeSubida = (s: Extract<Subida, { accion: 'subir' }>, prueba?: string, enFrio?: number): string =>
  enFrio
    ? `La comprobación falló con ${s.de.nombre}${cita(prueba)}: sigo con ${s.a.nombre} en una conversación nueva con una nota. `
      + `La caché es de cada modelo: seguir en la de ${s.de.nombre} era volver a pagar sus ${miles(enFrio)} fichas enteras. Lo que cambió sigue en la copia.`
    : `La comprobación falló con ${s.de.nombre}${cita(prueba)}: sigo con ${s.a.nombre}.`
export const avisoDeTope = (s: Extract<Subida, { accion: 'tope' }>, prueba?: string): string =>
  `La comprobación sigue fallando con ${s.de.nombre}${cita(prueba)}, el modelo más capaz de esta escalera. Aquí hace falta que lo mires tú.`
export const avisoSinSubir = (a: Peldano, de: Peldano): string =>
  `No pude seguir con ${a.nombre}. La tarea se queda con ${de.nombre}.`

// Las vallas de lo que se le pide a la IA: que no tape un fallo. Van detrás de la parte que varía el genoma y nunca son
// gen (genoma/genoma.ts): una variante sin ellas sale más corta y más barata, y el banco no ve lo que tapa.
const NO_TAPAR = 'Si el fallo no viene de lo que se cambió en esta tarea, dilo y no lo tapes.'
const DECIRLO = 'Si falla y no logras arreglarlo, dilo tal cual.'

/** Lo que recibe el motor del peldaño siguiente. La conversación y la copia son las mismas: sabe lo que se intentó. El
 *  hueco se rellena con una función: la orden de la prueba puede llevar «$&», que en un texto de reemplazo es especial. */
export const pedidoDeSubida = (prueba?: string, g: Genoma = GENOMA_BASE): string =>
  `${g.instrucciones.pedidoDeSubida.replace('{cita}', () => cita(prueba))} ${NO_TAPAR}`

/** Lo que se le pide al modelo ligero al empezar: que deje recibo. Sin esto, la escalera no tendría qué leer. */
export const cierreComprobar = (g: Genoma = GENOMA_BASE): string => `\n\n${g.instrucciones.cierreComprobar} ${DECIRLO}`
export const CIERRE_COMPROBAR = cierreComprobar()

/** La opción que la persona ve en la tarea. Es del Taller: el motor no la conoce. */
export const OPCION_ESCALERA = { id: 'escalera', nombre: 'Elección de modelo', valores: [
  { id: 'auto', nombre: 'Modelo automático', descripcion: 'Donde el resultado se puede comprobar, empieza por el modelo ligero y sube si la comprobación falla' },
  { id: 'fija', nombre: 'Modelo fijo', descripcion: 'Trabaja siempre con el modelo que elijas' }] }
