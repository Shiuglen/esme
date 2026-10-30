// «Lámina»: Esme como mesa de ingeniería. Cada agente es un aparato dibujado en línea isométrica (los aparatos beige de
// kaolti, F112; las vistas explosionadas de /teardown, F206; los planos de enesozturkdev, F30): con su pantalla, su
// piloto, su número de pieza y su cota. Al pasar por encima se abre en vista explosionada. Todo es SVG en trazo fino:
// nítido a cualquier tamaño y sin un solo fotograma en reposo. Puro.
export type P3 = [number, number, number]
export type P2 = [number, number]
const C30 = Math.cos(Math.PI / 6), S30 = 0.5

/** Proyección isométrica: x a la derecha y abajo, y a la izquierda y abajo, z hacia arriba. */
export const iso = ([x, y, z]: P3, e = 1): P2 => [(x - y) * C30 * e, ((x + y) * S30 - z) * e]

/** Las tres caras visibles de una caja (arriba, izquierda, derecha) proyectadas, con su origen. */
export function caja(o: P3, w: number, d: number, h: number, e = 1): { arriba: P2[]; izquierda: P2[]; derecha: P2[] } {
  const [x, y, z] = o, p = (a: P3) => iso(a, e)
  return {
    arriba: [p([x, y, z + h]), p([x + w, y, z + h]), p([x + w, y + d, z + h]), p([x, y + d, z + h])],
    izquierda: [p([x, y + d, z]), p([x + w, y + d, z]), p([x + w, y + d, z + h]), p([x, y + d, z + h])],
    derecha: [p([x + w, y, z]), p([x + w, y + d, z]), p([x + w, y + d, z + h]), p([x + w, y, z + h])],
  }
}
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const pts = (ps: P2[]) => ps.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(' ')

export type Estado = 'trabajando' | 'espera' | 'lista' | 'reposo'

/** Un aparato: cuerpo, tapa (que se separa si está `abierto`), pantalla en la cara frontal, piloto y su cota. */
export function aparatoSVG(o: { estado: Estado; abierto?: boolean; pieza: string; nombre: string; linea: string; ancho?: number }): string {
  const e = 1, W = 120, D = 80, H = 46, tapa = 10, sube = o.abierto ? 26 : 0
  const cuerpo = caja([0, 0, 0], W, D, H, e), arriba = caja([0, 0, H + sube], W, D, tapa, e)
  // la pantalla vive en la cara izquierda (la que mira al frente)
  const pan = (u: number, v: number) => iso([10 + u * (W - 20), D, 8 + v * (H - 16)], e)
  const pantalla = [pan(0, 0), pan(1, 0), pan(1, 1), pan(0, 1)]
  const piloto = iso([W - 12, D, H - 6], e)
  const todos = [...cuerpo.izquierda, ...cuerpo.derecha, ...arriba.arriba]
  const minX = Math.min(...todos.map((p) => p[0])) - 40, maxX = Math.max(...todos.map((p) => p[0])) + 70
  const minY = Math.min(...todos.map((p) => p[1])) - 30, maxY = Math.max(...todos.map((p) => p[1])) + 34
  // la cota, paralela a la arista inferior frontal
  const c0 = iso([0, D + 14, 0], e), c1 = iso([W, D + 14, 0], e), cm: P2 = [(c0[0] + c1[0]) / 2, (c0[1] + c1[1]) / 2]
  // la llamada: de la tapa a un círculo con el número de pieza
  const tl = iso([W * 0.7, D * 0.3, H + sube + tapa], e), circulo: P2 = [maxX - 22, minY + 22]
  const linea = esc(o.linea.length > 26 ? `${o.linea.slice(0, 25)}…` : o.linea), nombre = esc(o.nombre), NOMBRE = esc(o.nombre.toUpperCase()), pieza = esc(o.pieza)
  return `<svg class="aparato" data-estado="${o.estado}" viewBox="${minX.toFixed(0)} ${minY.toFixed(0)} ${(maxX - minX).toFixed(0)} ${(maxY - minY).toFixed(0)}" role="img" aria-label="${nombre}: ${o.estado}">
  <g class="cuerpo"><polygon points="${pts(cuerpo.izquierda)}" class="cara-frente"/><polygon points="${pts(cuerpo.derecha)}" class="cara-lado"/></g>
  ${o.abierto ? `<g class="interior">${[0.25, 0.5, 0.75].map((f) => `<polyline points="${pts([iso([12, D * f, H], e), iso([W - 12, D * f, H], e)])}" class="placa"/>`).join('')}</g>` : ''}
  <g class="tapa"><polygon points="${pts(arriba.arriba)}" class="cara-arriba"/><polygon points="${pts(arriba.izquierda)}" class="cara-frente"/><polygon points="${pts(arriba.derecha)}" class="cara-lado"/></g>
  <polygon points="${pts(pantalla)}" class="pantalla"/>
  <text class="en-pantalla" transform="matrix(${C30} ${S30} 0 1 ${pan(0.06, 0.62).map((v) => v.toFixed(1)).join(' ')})">${linea}</text>
  <circle cx="${piloto[0].toFixed(1)}" cy="${piloto[1].toFixed(1)}" r="3" class="piloto"/>
  <g class="cota"><line x1="${c0[0].toFixed(1)}" y1="${c0[1].toFixed(1)}" x2="${c1[0].toFixed(1)}" y2="${c1[1].toFixed(1)}"/><text x="${cm[0].toFixed(1)}" y="${(cm[1] + 16).toFixed(1)}" text-anchor="middle">${NOMBRE}</text></g>
  <g class="llamada"><polyline points="${pts([tl, [circulo[0] - 12, circulo[1] + 6], circulo])}"/><circle cx="${circulo[0]}" cy="${circulo[1]}" r="11"/><text x="${circulo[0]}" y="${circulo[1] + 4}" text-anchor="middle">${pieza}</text></g>
</svg>`
}

/** La rejilla del papel milimetrado: líneas finas cada `paso` y gruesas cada 5. */
export function rejilla(ancho: number, alto: number, paso = 12): { finas: number[]; gruesas: number[] } {
  const finas: number[] = [], gruesas: number[] = []
  for (let v = 0; v <= Math.max(ancho, alto); v += paso) ((v / paso) % 5 === 0 ? gruesas : finas).push(v)
  return { finas, gruesas }
}
