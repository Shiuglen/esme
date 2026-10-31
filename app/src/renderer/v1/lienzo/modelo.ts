// El Lienzo (spec 2026-10-31-lienzo): un espacio infinito con piezas y conexiones. Este modelo es puro y no sabe de
// pantallas: toda la interacción llega como una INTENCIÓN (crear, mover, conectar, abrir, agrupar, ejecutar un flujo…) y
// el ratón, el teclado, la voz o, mañana, los gestos solo traducen a ellas. Lo que no es un cambio del lienzo (abrir una
// pieza, lanzar un flujo al Taller) sale como EFECTO, para que lo haga quien pinta. Camino a lo espacial: cada pieza
// guarda una z y una profundidad opcionales (enteros), que el render 2D de hoy ignora.
export type TipoPieza = 'nota' | 'documento' | 'enlace' | 'tarea' | 'imagen' | 'grupo'
/** Un color de JSON Canvas: de '1' a '6' (los de la paleta de quien lo abre) o un hex. */
export type ColorLienzo = string
export type Lado = 'top' | 'right' | 'bottom' | 'left'
export type Pieza = {
  id: string; tipo: TipoPieza; x: number; y: number; ancho: number; alto: number
  // lo espacial (el render 2D no los usa): la altura sobre el plano, entero de ±1.000.000 en las unidades de x e y, y el
  // grosor, entero de 0 a 100.000; son las reglas del kit para `esme:z` y `esme:profundidad`
  z?: number; profundidad?: number
  texto?: string                         // nota y tarea
  ruta?: string                          // documento e imagen (con su #subruta, si la trae)
  url?: string                           // enlace
  tareaId?: string                       // tarea del Taller
  titulo?: string                        // grupo
  color?: ColorLienzo
}
export type Conexion = {
  id: string; desde: string; hasta: string; tipo: 'enlace' | 'flujo'
  etiqueta?: string; orden?: string; tareaId?: string; ladoDesde?: Lado; ladoHasta?: Lado; color?: ColorLienzo
  entregada?: string   // la tarea cuyo resultado ya cayó en el destino (para no ponerlo dos veces)
}
/** `rechazadas`: los pares («a|b», ordenados) cuya sugerencia ya dijiste que no. */
export type Lienzo = { piezas: Pieza[]; conexiones: Conexion[]; rechazadas: string[] }
export const LIENZO_VACIO: Lienzo = { piezas: [], conexiones: [], rechazadas: [] }

type SinId<T> = Omit<T, 'id'> & { id?: string }
export type Intencion =
  | { tipo: 'crear'; pieza: SinId<Pieza> }
  | { tipo: 'mover'; ids: string[]; dx: number; dy: number; dz?: number }
  | { tipo: 'redimensionar'; id: string; ancho: number; alto: number }
  | { tipo: 'editar'; id: string; cambios: Partial<Omit<Pieza, 'id' | 'tipo'>> }
  | { tipo: 'borrar'; ids: string[] }
  | { tipo: 'agrupar'; ids: string[]; titulo: string }
  | { tipo: 'conectar'; desde: string; hasta: string; etiqueta?: string; orden?: string }
  | { tipo: 'etiquetar'; conexion: string; etiqueta: string }
  | { tipo: 'ordenar'; conexion: string; orden: string }
  | { tipo: 'desconectar'; id: string }
  | { tipo: 'abrir'; id: string }
  | { tipo: 'ejecutar'; conexion: string }
  | { tipo: 'lanzado'; conexion: string; tareaId: string }
  | { tipo: 'entregar'; conexion: string; tareaId: string; titulo: string; fecha: string; texto: string }
  | { tipo: 'rechazar-sugerencia'; desde: string; hasta: string }
export type Efecto = { tipo: 'abrir'; pieza: Pieza } | { tipo: 'lanzar'; conexion: string; encargo: string; etiquetas: string[] }
export type Resultado = { lienzo: Lienzo; efecto?: Efecto; error?: string }

const MARGEN_GRUPO = 40, CABEZA_GRUPO = 56
/** El texto de una nota no pasa de lo que admite el kit (4.000): se recorta lo nuevo, nunca lo que había (`desde`). */
const TOPE_TEXTO = 4000
const recorta = (t: string, desde: number) => (t.length <= TOPE_TEXTO ? t : t.slice(0, Math.max(desde, TOPE_TEXTO - 1)) + '…')
/** Cuánto alto pide un texto en una nota de ese ancho (líneas de 21 px; unos 7,2 px por carácter), hasta 900. */
const altoPara = (t: string, ancho: number) => Math.min(900, 24 + 21 * t.split('\n').reduce((n, p) => n + Math.max(1, Math.ceil(p.length / ((ancho - 32) / 7.2))), 0))
/** La orden de un flujo viaja en el fichero como `esme:orden`, y un valor propio del kit tiene como mucho 120. */
export const TOPE_ORDEN = 120
export const parDe = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`)
const medidasValidas = (p: { x: number; y: number; ancho: number; alto: number }) =>
  [p.x, p.y, p.ancho, p.alto].every(Number.isFinite) && p.ancho > 0 && p.alto > 0
const dentro = (p: Pieza, g: Pieza) => p.x >= g.x && p.y >= g.y && p.x + p.ancho <= g.x + g.ancho && p.y + p.alto <= g.y + g.alto

/** Lo que está dentro de un grupo: en JSON Canvas la pertenencia es geométrica, no una lista. */
export const contenidasEn = (l: Lienzo, id: string): Pieza[] => {
  const g = l.piezas.find((p) => p.id === id)
  return g?.tipo === 'grupo' ? l.piezas.filter((p) => p.id !== id && dentro(p, g)) : []
}

const NOMBRE: Record<TipoPieza, string> = { nota: 'una nota', documento: 'un documento', enlace: 'un enlace', tarea: 'una tarea', imagen: 'una imagen', grupo: 'un grupo' }
/** Lo que una pieza le cuenta a un agente: su texto, su fichero o su dirección. */
export function contenidoDe(l: Lienzo, p: Pieza): string {
  if (p.tipo === 'nota' || p.tipo === 'tarea') return p.texto ?? ''
  if (p.tipo === 'documento' || p.tipo === 'imagen') return p.ruta ? `el fichero ${p.ruta}` : ''
  if (p.tipo === 'enlace') return p.url ?? ''
  return [p.titulo ? `«${p.titulo}»` : '', ...contenidasEn(l, p.id).map((x) => `- ${contenidoDe(l, x)}`)].filter(Boolean).join('\n')
}
const rotulo = (p: Pieza) => (p.tipo === 'grupo' ? p.titulo : p.texto ?? p.ruta ?? p.url)?.split('\n')[0].trim().slice(0, 80) ?? ''

export function aplicar(l: Lienzo, i: Intencion, nuevoId: () => string): Resultado {
  const no = (error: string): Resultado => ({ lienzo: l, error })
  const pieza = (id: string) => l.piezas.find((p) => p.id === id)
  const conexion = (id: string) => l.conexiones.find((c) => c.id === id)
  switch (i.tipo) {
    case 'crear': {
      if (!medidasValidas(i.pieza)) return no('la pieza necesita medidas (números, con el ancho y el alto mayores que 0)')
      const id = i.pieza.id && !pieza(i.pieza.id) ? i.pieza.id : nuevoId()
      return { lienzo: { ...l, piezas: [...l.piezas, { ...i.pieza, id } as Pieza] } }
    }
    case 'mover': {
      const ids = new Set(i.ids)
      for (const id of i.ids) for (const p of contenidasEn(l, id)) ids.add(p.id)
      if (![...ids].some(pieza)) return no('no hay nada que mover')
      return { lienzo: { ...l, piezas: l.piezas.map((p) => (ids.has(p.id)
        ? { ...p, x: p.x + i.dx, y: p.y + i.dy, ...(i.dz ? { z: (p.z ?? 0) + i.dz } : {}) } : p)) } }
    }
    case 'redimensionar': case 'editar': {
      const p = pieza(i.id)
      if (!p) return no(`la pieza «${i.id}» no existe`)
      const { id: _i, tipo: _t, ...cambios } = (i.tipo === 'editar' ? i.cambios : { ancho: i.ancho, alto: i.alto }) as Partial<Pieza>
      const nueva = { ...p, ...cambios }
      if (!medidasValidas(nueva)) return no('la pieza necesita medidas (números, con el ancho y el alto mayores que 0)')
      return { lienzo: { ...l, piezas: l.piezas.map((x) => (x.id === i.id ? nueva : x)) } }
    }
    case 'borrar': {
      const ids = new Set(i.ids.filter(pieza))
      if (!ids.size) return no('no hay nada que borrar')
      return { lienzo: { ...l, piezas: l.piezas.filter((p) => !ids.has(p.id)), conexiones: l.conexiones.filter((c) => !ids.has(c.desde) && !ids.has(c.hasta)) } }
    }
    case 'agrupar': {
      const ps = i.ids.map(pieza).filter((p): p is Pieza => !!p)
      if (!ps.length) return no('no hay nada que agrupar')
      const x0 = Math.min(...ps.map((p) => p.x)), y0 = Math.min(...ps.map((p) => p.y))
      const x1 = Math.max(...ps.map((p) => p.x + p.ancho)), y1 = Math.max(...ps.map((p) => p.y + p.alto))
      const g: Pieza = { id: nuevoId(), tipo: 'grupo', x: x0 - MARGEN_GRUPO, y: y0 - CABEZA_GRUPO, ancho: x1 - x0 + 2 * MARGEN_GRUPO, alto: y1 - y0 + CABEZA_GRUPO + MARGEN_GRUPO,
        ...(i.titulo.trim() ? { titulo: i.titulo.trim() } : {}) }
      return { lienzo: { ...l, piezas: [g, ...l.piezas] } }   // el grupo va debajo: se pinta primero
    }
    case 'conectar': {
      if (i.desde === i.hasta) return no('una pieza no se conecta consigo misma')
      for (const id of [i.desde, i.hasta]) if (!pieza(id)) return no(`la pieza «${id}» no existe`)
      if (l.conexiones.some((c) => parDe(c.desde, c.hasta) === parDe(i.desde, i.hasta))) return no('esas dos piezas ya están conectadas')
      const orden = i.orden?.trim(), etiqueta = i.etiqueta?.trim()
      if (i.orden !== undefined && !orden) return no('un flujo necesita su orden (lo que Esme hará con lo que entra)')
      if (orden && orden.length > TOPE_ORDEN) return no(`una orden de hasta ${TOPE_ORDEN} caracteres (lo demás, en la nota de origen)`)
      const c: Conexion = { id: nuevoId(), desde: i.desde, hasta: i.hasta, ...(etiqueta ? { etiqueta } : {}), tipo: orden ? 'flujo' : 'enlace', ...(orden ? { orden } : {}) }
      return { lienzo: { ...l, conexiones: [...l.conexiones, c] } }
    }
    case 'etiquetar': {
      const c = conexion(i.conexion)
      if (!c) return no(`la conexión «${i.conexion}» no existe`)
      const { etiqueta: _e, ...resto } = c, e = i.etiqueta.trim()
      return { lienzo: { ...l, conexiones: l.conexiones.map((x) => (x.id === c.id ? { ...resto, ...(e ? { etiqueta: e } : {}) } : x)) } }
    }
    case 'ordenar': {
      const c = conexion(i.conexion)
      if (!c) return no(`la conexión «${i.conexion}» no existe`)
      // una conexión que deja de ser flujo olvida su orden y su tarea; una que pasa a serlo empieza sin tarea
      const { orden: _o, tareaId: _t, ...resto } = c, orden = i.orden.trim()
      if (orden.length > TOPE_ORDEN) return no(`una orden de hasta ${TOPE_ORDEN} caracteres (lo demás, en la nota de origen)`)
      return { lienzo: { ...l, conexiones: l.conexiones.map((x) => (x.id === c.id ? { ...resto, tipo: orden ? 'flujo' : 'enlace', ...(orden ? { orden } : {}) } : x)) } }
    }
    case 'desconectar':
      return conexion(i.id) ? { lienzo: { ...l, conexiones: l.conexiones.filter((c) => c.id !== i.id) } } : no(`la conexión «${i.id}» no existe`)
    case 'abrir': {
      const p = pieza(i.id)
      return p ? { lienzo: l, efecto: { tipo: 'abrir', pieza: p } } : no(`la pieza «${i.id}» no existe`)
    }
    case 'ejecutar': {
      const c = conexion(i.conexion)
      if (!c) return no(`la conexión «${i.conexion}» no existe`)
      if (c.tipo !== 'flujo' || !c.orden) return no('esa conexión no es un flujo: no lleva una orden de Esme')
      const de = pieza(c.desde), a = pieza(c.hasta)
      if (!de || !a) return no('al flujo le falta una de sus dos piezas')
      const destino = rotulo(a)
      const encargo = [c.orden, `Lo que entra (${NOMBRE[de.tipo]}):\n${contenidoDe(l, de)}`, destino ? `Deja el resultado para «${destino}».` : ''].filter(Boolean).join('\n\n')
      return { lienzo: l, efecto: { tipo: 'lanzar', conexion: c.id, encargo, etiquetas: ['lienzo'] } }
    }
    case 'lanzado':
      return conexion(i.conexion)
        ? { lienzo: { ...l, conexiones: l.conexiones.map((c) => (c.id === i.conexion ? { ...c, tareaId: i.tareaId } : c)) } }
        : no(`la conexión «${i.conexion}» no existe`)
    case 'entregar': {
      const c = conexion(i.conexion)
      if (!c) return no(`la conexión «${i.conexion}» no existe`)
      if (c.entregada === i.tareaId) return { lienzo: l }
      const destino = pieza(c.hasta), texto = i.texto.trim()
      if (!destino) return no('al flujo le falta su pieza de destino')
      if (!texto) return no('la tarea no dejó texto que entregar')
      const bloque = `— Resultado de «${i.titulo}» · ${i.fecha}\n${texto}`
      const marcada = l.conexiones.map((x) => (x.id === c.id ? { ...x, entregada: i.tareaId } : x))
      if (destino.tipo === 'nota') {
        const antes = destino.texto?.trim() ? `${destino.texto}\n\n` : ''
        const junto = recorta(antes + bloque, antes.length)
        const nueva = { ...destino, texto: junto, alto: Math.max(destino.alto, altoPara(junto, destino.ancho)) }
        return { lienzo: { ...l, piezas: l.piezas.map((p) => (p.id === destino.id ? nueva : p)), conexiones: marcada } }
      }
      const texto2 = recorta(bloque, 0), id = nuevoId()
      const n: Pieza = { id, tipo: 'nota', x: destino.x, y: destino.y + destino.alto + 60, ancho: 300, alto: altoPara(texto2, 300), texto: texto2 }
      return { lienzo: { ...l, piezas: [...l.piezas, n], conexiones: [...marcada, { id: nuevoId(), desde: destino.id, hasta: id, tipo: 'enlace', etiqueta: 'resultado' }] } }
    }
    case 'rechazar-sugerencia': {
      const k = parDe(i.desde, i.hasta)
      return l.rechazadas.includes(k) ? { lienzo: l } : { lienzo: { ...l, rechazadas: [...l.rechazadas, k] } }
    }
  }
}

// Deshacer y rehacer: cada intención que cambia el lienzo es un paso; las que solo producen un efecto, no.
export type Historia = { pasado: Lienzo[]; presente: Lienzo; futuro: Lienzo[] }
const TOPE_HISTORIA = 200
export const historia = (l: Lienzo): Historia => ({ pasado: [], presente: l, futuro: [] })
export function hacer(h: Historia, i: Intencion, nuevoId: () => string): { historia: Historia } & Omit<Resultado, 'lienzo'> {
  const { lienzo, efecto, error } = aplicar(h.presente, i, nuevoId)
  const extra = { ...(efecto ? { efecto } : {}), ...(error ? { error } : {}) }
  if (lienzo === h.presente) return { historia: h, ...extra }
  return { historia: { pasado: [...h.pasado, h.presente].slice(-TOPE_HISTORIA), presente: lienzo, futuro: [] }, ...extra }
}
export const deshacer = (h: Historia): Historia => (h.pasado.length
  ? { pasado: h.pasado.slice(0, -1), presente: h.pasado[h.pasado.length - 1], futuro: [h.presente, ...h.futuro] } : h)
export const rehacer = (h: Historia): Historia => (h.futuro.length
  ? { pasado: [...h.pasado, h.presente], presente: h.futuro[0], futuro: h.futuro.slice(1) } : h)
