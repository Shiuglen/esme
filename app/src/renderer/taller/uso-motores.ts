// El uso y la fiabilidad de cada motor, a la vista donde eliges motor (el «usagerank» de tus marcadores). Sale de la curva
// del Taller: los MISMOS datos y la MISMA cuenta que usa el relevo (main/taller/eleccion.ts), así lo que ves y lo que hace
// el relevo no pueden contradecirse. No inventa la cuota restante —ningún proveedor la da igual—: dice lo que sabe.
import type { CurvaMotor } from '../../main/taller/curva'
import { ordenarMotoresPorHistorial, puntajeMotor } from '../../main/taller/eleccion'

export type UsoMotor = {
  id: string; nombre: string
  tareas: number; aciertos: number; veredictos: number; tokens: number; coste: number
  errores: number   // los de CALIDAD (fallos.ts): la cuota agotada no cuenta, se ve en el botón, tachado 6 h
  fiabilidad: number   // la media del relevo: Beta(aciertos+2, fallos+2), la misma creencia que Automático
  puedeRelevar: boolean   // como el relevo de verdad: ni los que piden aprobación ni los que no están listos
  noListo?: string
}
type Fila = Pick<CurvaMotor, 'motor' | 'tareas' | 'error' | 'fallos' | 'tokens' | 'coste' | 'veredictos' | 'aciertos'>

/** Cada motor con lo que sabe Esme de él, en el orden en que el relevo los probaría: del que más acierta al que menos. */
export function usoPorMotor(motores: { id: string; nombre: string; cumplimiento?: string }[], porMotor: Fila[], noListos: Map<string, string> = new Map()): UsoMotor[] {
  const por = new Map(porMotor.map((f) => [f.motor, f]))
  const deId = new Map(motores.map((m) => [m.id, m]))
  return ordenarMotoresPorHistorial(motores.map((m) => m.id), porMotor).map((id) => {
    const m = deId.get(id)!
    const f = por.get(id)
    const noListo = noListos.get(id)
    return {
      id, nombre: m.nombre,
      tareas: f?.tareas ?? 0, aciertos: f?.aciertos ?? 0, veredictos: f?.veredictos ?? 0, errores: f?.fallos ?? 0, tokens: f?.tokens ?? 0, coste: f?.coste ?? 0,
      fiabilidad: puntajeMotor(f),
      puedeRelevar: m.cumplimiento !== 'requiere-aprobacion' && !noListo,
      ...(noListo ? { noListo } : {}),
    }
  })
}

/** Quién seguiría si se agota `sin`: los que pueden relevar, en el orden del relevo. */
export const ordenRelevo = (usos: UsoMotor[], sin?: string | null) => usos.filter((u) => u.puedeRelevar && u.id !== sin)

const num = (n: number, decimales: number) => new Intl.NumberFormat('es-ES', { maximumFractionDigits: decimales }).format(n)
const tokens = (n: number) => (n >= 1_000_000 ? `${num(n / 1_000_000, 1)} M` : n >= 1000 ? `${num(n / 1000, 1)} k` : String(n))

/** Una línea humana: «te quedaste 18 de 20 · 12,4 k tokens · 0,031 $ · 2 errores». Lo que es cero no se dice. */
export function fraseUso(u: UsoMotor): string {
  const partes = [u.veredictos ? `te quedaste ${u.aciertos} de ${u.veredictos}` : 'aún sin veredictos']
  if (u.tokens) partes.push(`${tokens(u.tokens)} tokens`)
  if (u.coste > 0) partes.push(`${new Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: u.coste < 0.1 ? 3 : 2 }).format(u.coste)} $`)
  if (u.errores) partes.push(`${u.errores} ${u.errores === 1 ? 'error' : 'errores'}`)
  return partes.join(' · ')
}
