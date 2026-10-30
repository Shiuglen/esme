// «Lámina» en el Taller: cada motor es un aparato dibujado en línea isométrica (los aparatos de kaolti, F112; las vistas
// explosionadas de /teardown, F206). Mientras trabaja, la tapa se levanta y se le ven las placas; el piloto dice su estado.
// Aquí solo hay geometría y la regla del estado: el dibujo (con los colores de la piel) vive en Aparato.tsx; este fichero no se llama aparato.ts para no chocar con él en Windows y macOS.
const C30 = Math.cos(Math.PI / 6), S30 = 0.5
type P2 = [number, number]
const iso = (x: number, y: number, z: number): P2 => [(x - y) * C30, (x + y) * S30 - z]
const pts = (ps: P2[]) => ps.map(([a, b]) => `${+a.toFixed(1)},${+b.toFixed(1)}`).join(' ')

export type Piloto = 'vivo' | 'atencion' | 'peligro' | 'exito' | 'apagado'
export type EstadoAparato = { abierto: boolean; piloto: Piloto; late: boolean }

/** El aparato para un estado de tarea: abierto solo mientras trabaja; late (respira) mientras trabaja o te espera. */
export function aparatoDe(estado: string): EstadoAparato {
  if (estado === 'trabajando' || estado === 'preparando') return { abierto: true, piloto: 'vivo', late: true }
  if (estado === 'esperando') return { abierto: false, piloto: 'atencion', late: true }
  if (estado === 'error') return { abierto: false, piloto: 'peligro', late: false }
  if (estado === 'lista') return { abierto: false, piloto: 'exito', late: false }
  return { abierto: false, piloto: 'apagado', late: false }
}

export type Geometria = {
  viewBox: string; subida: number
  frente: string; lado: string; tapaArriba: string; tapaFrente: string; tapaLado: string
  pantalla: string; placas: string[]; piloto: { x: number; y: number }
}

const W = 120, D = 80, H = 46, TAPA = 10, SUBIDA = 22

/** La geometría del aparato, en px de su viewBox. La tapa se dibuja cerrada; al abrirse sube `subida` px (un translate). */
export function geometriaAparato(): Geometria {
  const caraFrente = (z0: number, h: number): P2[] => [iso(0, D, z0), iso(W, D, z0), iso(W, D, z0 + h), iso(0, D, z0 + h)]
  const caraLado = (z0: number, h: number): P2[] => [iso(W, 0, z0), iso(W, D, z0), iso(W, D, z0 + h), iso(W, 0, z0 + h)]
  const arriba: P2[] = [iso(0, 0, H + TAPA), iso(W, 0, H + TAPA), iso(W, D, H + TAPA), iso(0, D, H + TAPA)]
  const pan = (u: number, v: number) => iso(10 + u * (W - 20), D, 8 + v * (H - 18))
  const pantalla = [pan(0, 0), pan(1, 0), pan(1, 1), pan(0, 1)]
  const placas = [0.3, 0.55, 0.8].map((f) => pts([iso(14, D * f, H), iso(W - 14, D * f, H)]))
  const [px, py] = iso(W - 9, D, H - 7)
  const todos = [...caraFrente(0, H), ...caraLado(0, H), ...arriba]
  const m = 4, minX = Math.min(...todos.map((p) => p[0])) - m, maxX = Math.max(...todos.map((p) => p[0])) + m
  const minY = Math.min(...todos.map((p) => p[1])) - SUBIDA - m, maxY = Math.max(...todos.map((p) => p[1])) + m
  return {
    viewBox: [minX, minY, maxX - minX, maxY - minY].map((v) => +v.toFixed(1)).join(' '), subida: SUBIDA,
    frente: pts(caraFrente(0, H)), lado: pts(caraLado(0, H)),
    tapaArriba: pts(arriba), tapaFrente: pts(caraFrente(H, TAPA)), tapaLado: pts(caraLado(H, TAPA)),
    pantalla: pts(pantalla), placas, piloto: { x: +px.toFixed(1), y: +py.toFixed(1) },
  }
}
