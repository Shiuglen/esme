// «Ultramar»: todo impreso en una sola tinta. La escena (luna, montes, mar, un arco de columnas) es un campo de oscuridad
// y el buril la convierte en líneas horizontales que engordan donde hay sombra: un grabado de verdad, no un filtro. Se
// dibuja una vez. Puro salvo el pincel.
import { fractal } from '../../tinta/azar'

export type Campo = (x: number, y: number) => number   // 0 = papel, 1 = tinta plena; x e y en 0–1

/** La escena de casa: un arco de columnas abierto a un mar con luna y montes (el grabado de Droppy, F204, rehecho). */
export function escenaUltramar(semilla: number): Campo {
  const montes = fractal(semilla, 4)
  return (x, y) => {
    // el arco: dos columnas con capitel y la bóveda (lo más oscuro, en primer plano)
    const col = (cx: number) => Math.abs(x - cx) < 0.045 && y > 0.3
    const capitel = (cx: number) => Math.abs(x - cx) < 0.07 && y > 0.27 && y < 0.31
    const r = Math.hypot((x - 0.5) / 1.05, y - 0.3)
    const boveda = y < 0.3 && r > 0.36 && r < 0.43
    if (col(0.11) || col(0.89) || capitel(0.11) || capitel(0.89) || boveda) return 0.92 - 0.25 * Math.abs(Math.sin(x * 60)) * 0.3
    if (y < 0.3 && r >= 0.43) return 0.95                              // el muro por encima del arco
    if (x < 0.06 || x > 0.94) return 0.95
    const horizonte = 0.68
    // la luna con su halo
    const dl = Math.hypot(x - 0.66, (y - 0.34) * 1.1)
    if (dl < 0.085) return 0.03
    const halo = Math.max(0, 0.3 - dl) * 1.6
    // los montes al fondo
    const cumbre = horizonte - 0.07 - 0.1 * montes(x * 3.2)
    if (y < horizonte && y > cumbre) return 0.62 - 0.25 * ((y - cumbre) / (horizonte - cumbre))
    if (y < horizonte) return Math.max(0, 0.32 + 0.3 * (1 - y / horizonte) - halo)            // el cielo, más oscuro arriba
    // el mar, con el reflejo de la luna en franjas
    const reflejo = Math.abs(x - 0.66) < 0.05 + (y - horizonte) * 0.35 && Math.sin(y * 210) > -0.2
    return reflejo ? 0.12 : 0.55 + 0.25 * ((y - horizonte) / (1 - horizonte))
  }
}

export type Linea = { y: number; puntos: [number, number, number][] }   // [x, y, grosor] en px

/** El buril: una línea cada `paso` px; su grosor sigue a la oscuridad (de 0 a casi `paso`) y ondula un poco con el relieve. */
export function trazos(campo: Campo, ancho: number, alto: number, paso = 5, muestra = 2): Linea[] {
  const lineas: Linea[] = []
  for (let y = paso / 2; y < alto; y += paso) {
    const puntos: [number, number, number][] = []
    for (let x = 0; x <= ancho; x += muestra) {
      const d = Math.min(1, Math.max(0, campo(x / ancho, y / alto)))
      const onda = Math.sin(x * 0.045 + y * 0.02) * paso * 0.12 * d
      puntos.push([x, y + onda, d * paso * 0.92])
    }
    lineas.push({ y, puntos })
  }
  return lineas
}

/** Pinta el grabado con la tinta dada sobre el papel dado. */
export function dibujarGrabado(ctx: CanvasRenderingContext2D, ancho: number, alto: number, o: { tinta: string; papel: string; semilla: number; paso?: number }): void {
  ctx.fillStyle = o.papel; ctx.fillRect(0, 0, ancho, alto)
  ctx.fillStyle = o.tinta
  for (const l of trazos(escenaUltramar(o.semilla), ancho, alto, o.paso ?? 5)) {
    for (let i = 1; i < l.puntos.length; i++) {
      const [x0, y0, g0] = l.puntos[i - 1], [x1, y1, g1] = l.puntos[i], g = (g0 + g1) / 2
      if (g < 0.25) continue
      ctx.beginPath()
      ctx.moveTo(x0, y0 - g0 / 2); ctx.lineTo(x1, y1 - g1 / 2); ctx.lineTo(x1, y1 + g1 / 2); ctx.lineTo(x0, y0 + g0 / 2)
      ctx.closePath(); ctx.fill()
    }
  }
}

/** Semitono: el grosor de un punto en una trama según el tono (para fotos e imágenes dentro de Ultramar). */
export const puntoSemitono = (tono: number, celda: number) => Math.sqrt(Math.min(1, Math.max(0, tono))) * celda * 0.55
