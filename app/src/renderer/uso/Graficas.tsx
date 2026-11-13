// La puerta de las gráficas de Uso. La librería (Recharts, en ./GraficasRecharts) viaja en su propio trozo y no
// se carga al arrancar la app: llega la primera vez que se pinta una gráfica. Mientras llega, un hueco de la
// misma altura, para que nada salte.
import { lazy, Suspense, type ComponentProps } from 'react'

const carga = () => import('./GraficasRecharts')
const Turnos = lazy(() => carga().then((m) => ({ default: m.GraficaTurnos })))
const Dias = lazy(() => carga().then((m) => ({ default: m.GraficaDias })))
const Hueco = ({ alto }: { alto: number }) => <div aria-hidden style={{ height: alto }} />

export const GraficaTurnos = (p: ComponentProps<typeof Turnos>) => <Suspense fallback={<Hueco alto={ALTO_TURNOS} />}><Turnos {...p} /></Suspense>
export const GraficaDias = (p: ComponentProps<typeof Dias>) => <Suspense fallback={<Hueco alto={ALTO_DIAS} />}><Dias {...p} /></Suspense>
/** Lo que mide cada gráfica ya pintada: la de turnos lleva su leyenda encima. */
export const ALTO_TURNOS = 205, ALTO_DIAS = 168
