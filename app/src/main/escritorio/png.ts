// Píxeles a PNG, a mano y sin paquetes: X11 da los píxeles en crudo (BGRX) y aquí se pasan a RGB, se recortan, se
// reducen para la IA (menos píxeles, menos fichas) y se guardan en PNG con zlib de Node. Determinista: los mismos
// píxeles dan los mismos bytes, así la huella del rastro se puede recalcular desde el fichero.
import { deflateSync, inflateSync } from 'node:zlib'

const TABLA = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()
export function crc32(b: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < b.length; i++) c = TABLA[(c ^ b[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function trozo(tipo: string, datos: Uint8Array): Buffer {
  const cab = Buffer.alloc(8)
  cab.writeUInt32BE(datos.length, 0)
  cab.write(tipo, 4, 'latin1')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([cab.subarray(4), datos])), 0)
  return Buffer.concat([cab, datos, crc])
}
const FIRMA = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** RGB de 8 bits (3 bytes por píxel, filas seguidas) a PNG. */
export function codificarPNG(rgb: Uint8Array, ancho: number, alto: number): Uint8Array {
  if (rgb.length !== ancho * alto * 3) throw new Error(`píxeles: ${rgb.length} bytes para ${ancho}×${alto}`)
  const fila = ancho * 3
  const crudo = Buffer.alloc((fila + 1) * alto)
  for (let y = 0; y < alto; y++) {
    crudo[y * (fila + 1)] = 0   // sin filtro
    crudo.set(rgb.subarray(y * fila, (y + 1) * fila), y * (fila + 1) + 1)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(ancho, 0)
  ihdr.writeUInt32BE(alto, 4)
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0   // 8 bits, RGB, sin entrelazar
  return new Uint8Array(Buffer.concat([FIRMA, trozo('IHDR', ihdr), trozo('IDAT', deflateSync(crudo, { level: 3 })), trozo('IEND', new Uint8Array(0))]))
}

/** Lee un PNG RGB de 8 bits sin filtros (el que hace `codificarPNG`). Para las pruebas y la pantalla falsa. */
export function decodificarPNG(png: Uint8Array): { rgb: Uint8Array; ancho: number; alto: number } {
  const b = Buffer.from(png)
  if (!b.subarray(0, 8).equals(FIRMA)) throw new Error('no es un PNG')
  let i = 8, ancho = 0, alto = 0
  const idat: Buffer[] = []
  while (i < b.length) {
    const largo = b.readUInt32BE(i), tipo = b.toString('latin1', i + 4, i + 8), datos = b.subarray(i + 8, i + 8 + largo)
    if (tipo === 'IHDR') { ancho = datos.readUInt32BE(0); alto = datos.readUInt32BE(4); if (datos[8] !== 8 || datos[9] !== 2) throw new Error('solo RGB de 8 bits') }
    if (tipo === 'IDAT') idat.push(datos)
    i += 12 + largo
  }
  const crudo = inflateSync(Buffer.concat(idat))
  const fila = ancho * 3
  const rgb = new Uint8Array(fila * alto)
  for (let y = 0; y < alto; y++) {
    if (crudo[y * (fila + 1)] !== 0) throw new Error('filtro no soportado')
    rgb.set(crudo.subarray(y * (fila + 1) + 1, (y + 1) * (fila + 1)), y * fila)
  }
  return { rgb, ancho, alto }
}

/** Píxeles de X11 (ZPixmap de 32 bits, orden LSB: B, G, R, X) a RGB. `bytesPorFila` por si la fila lleva relleno. */
export function bgrxARgb(src: Uint8Array, ancho: number, alto: number, bytesPorFila = ancho * 4): Uint8Array {
  const out = new Uint8Array(ancho * alto * 3)
  for (let y = 0; y < alto; y++) {
    let s = y * bytesPorFila, d = y * ancho * 3
    for (let x = 0; x < ancho; x++, s += 4, d += 3) { out[d] = src[s + 2]; out[d + 1] = src[s + 1]; out[d + 2] = src[s] }
  }
  return out
}

/** Reduce RGB a otro tamaño promediando cada caja (no se pierden las líneas finas como al saltar píxeles). */
export function reducirRgb(rgb: Uint8Array, ancho: number, alto: number, nAncho: number, nAlto: number): Uint8Array {
  if (nAncho === ancho && nAlto === alto) return rgb
  const out = new Uint8Array(nAncho * nAlto * 3)
  for (let ny = 0; ny < nAlto; ny++) {
    const y0 = Math.floor(ny * alto / nAlto), y1 = Math.max(y0 + 1, Math.floor((ny + 1) * alto / nAlto))
    for (let nx = 0; nx < nAncho; nx++) {
      const x0 = Math.floor(nx * ancho / nAncho), x1 = Math.max(x0 + 1, Math.floor((nx + 1) * ancho / nAncho))
      let r = 0, g = 0, b = 0
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * ancho + x) * 3; r += rgb[i]; g += rgb[i + 1]; b += rgb[i + 2] }
      const n = (y1 - y0) * (x1 - x0), d = (ny * nAncho + nx) * 3
      out[d] = Math.round(r / n); out[d + 1] = Math.round(g / n); out[d + 2] = Math.round(b / n)
    }
  }
  return out
}
