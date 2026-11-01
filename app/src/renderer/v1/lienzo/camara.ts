// La cámara del Lienzo: un objeto abstracto, no un estado de la pantalla. Hoy es posición (la esquina de arriba a la
// izquierda, en coordenadas del mundo) y zoom; lo espacial le añadirá orientación sin que cambie nada de lo de abajo.
export type Punto = { x: number; y: number }
export type Caja = { x: number; y: number; ancho: number; alto: number }
export type Tamano = { ancho: number; alto: number }
export type Camara = { x: number; y: number; zoom: number }
export const CAMARA_INICIAL: Camara = { x: 0, y: 0, zoom: 1 }
export const ZOOM_MIN = 0.1, ZOOM_MAX = 4

const acotar = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z))
export const aPantalla = (c: Camara, p: Punto): Punto => ({ x: (p.x - c.x) * c.zoom, y: (p.y - c.y) * c.zoom })
export const aMundo = (c: Camara, p: Punto): Punto => ({ x: p.x / c.zoom + c.x, y: p.y / c.zoom + c.y })

/** Acercar o alejar alrededor de un punto de la pantalla (el cursor, el centro de un pellizco): ese punto no se mueve. */
export function zoomEn(c: Camara, p: Punto, factor: number): Camara {
  const zoom = acotar(c.zoom * factor), m = aMundo(c, p)
  return { x: m.x - p.x / zoom, y: m.y - p.y / zoom, zoom }
}
export const desplazar = (c: Camara, dx: number, dy: number): Camara => ({ ...c, x: c.x - dx / c.zoom, y: c.y - dy / c.zoom })

export function cajaDe(ps: readonly Caja[]): Caja | null {
  if (!ps.length) return null
  const x0 = Math.min(...ps.map((p) => p.x)), y0 = Math.min(...ps.map((p) => p.y))
  return { x: x0, y: y0, ancho: Math.max(...ps.map((p) => p.x + p.ancho)) - x0, alto: Math.max(...ps.map((p) => p.y + p.alto)) - y0 }
}

/** La cámara que enseña la caja entera, centrada y con margen; nunca acerca más de 1 (una nota sola no se ve gigante). */
export function encuadrar(caja: Caja | null, vista: Tamano, margen = 80): Camara {
  if (!caja) return CAMARA_INICIAL
  const zoom = acotar(Math.min(1, (vista.ancho - 2 * margen) / caja.ancho, (vista.alto - 2 * margen) / caja.alto))
  return { x: caja.x + caja.ancho / 2 - vista.ancho / 2 / zoom, y: caja.y + caja.alto / 2 - vista.alto / 2 / zoom, zoom }
}

/** Solo se pinta lo que se ve (con un margen de 200 px de pantalla, para que al desplazar no aparezcan de golpe). */
export function visibles<T extends Caja>(ps: readonly T[], c: Camara, vista: Tamano, margen = 200): T[] {
  const m = margen / c.zoom, x0 = c.x - m, y0 = c.y - m, x1 = c.x + vista.ancho / c.zoom + m, y1 = c.y + vista.alto / c.zoom + m
  return ps.filter((p) => p.x + p.ancho >= x0 && p.x <= x1 && p.y + p.alto >= y0 && p.y <= y1)
}
