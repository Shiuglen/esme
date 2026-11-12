// Las gráficas de Uso, con Recharts. La librería se eligió midiendo (docs/resultados/2026-11-12-graficas.md) y pone
// lo que a mano no había: ejes con su unidad, una banda que sigue al cursor, la lectura de cada columna al pasar,
// y las flechas del teclado, que recorren las columnas con esa misma lectura.
//
// En reposo no anima nada: las columnas crecen una vez al abrir, y con «reducir movimiento», ni eso. Los colores
// son los de la piel (variables de CSS), y el texto va siempre en tinta, nunca en el color de la serie.
import { useReducedMotion } from 'motion/react'
import { Bar, BarChart, BarStack, CartesianGrid, Rectangle, Tooltip, XAxis, YAxis, type BarShapeProps } from 'recharts'
import { fmtTokens, fmtUSD } from '../chat/formatos'
import { diaCorto, diaLegible } from '../lib/cifras'
import { detalleDelTurno, filasDeTurnos, fmtEje, PARTES, type Dia, type FilaTurno, type ParteId, type Partes } from './vista'

const pct = (f: number) => `${Math.round(f * 100)} %`
const MARCA = { fontSize: 11, fill: 'var(--texto-3)' }
const REJILLA = { stroke: 'var(--linea-fuerte)', strokeOpacity: 0.55 }
const BANDA = { fill: 'var(--superficie-3)' }
const MARGEN = { top: 8, right: 8, bottom: 0, left: 0 }
const CAJA = 'rounded-2 border border-linea-fuerte bg-s1 px-3 py-2 text-xs leading-snug shadow-lg'
// el foco del teclado cae en el lienzo de la gráfica: se ve, y las flechas mueven la lectura de columna en columna
const LIENZO = 'max-w-full [&_.recharts-surface]:rounded-2 [&_.recharts-surface]:outline-none [&_.recharts-surface:focus-visible]:outline-2 [&_.recharts-surface:focus-visible]:outline-offset-2 [&_.recharts-surface:focus-visible]:outline-foco'
type Lectura<T> = { active?: boolean; payload?: readonly { payload?: T }[] }

function LecturaTurno({ active, payload, conCache }: Lectura<FilaTurno> & { conCache: boolean }) {
  const fila = payload?.[0]?.payload
  if (!active || !fila) return null
  const d = detalleDelTurno(fila, conCache)
  return (
    <div className={CAJA}>
      <p className="m-0 flex items-baseline justify-between gap-6"><span className="font-medium text-texto">Turno {fila.turno}</span><span className="text-texto-2 tabular-nums">peso {fmtTokens(d.peso)}</span></p>
      <ul className="m-0 mt-1.5 grid list-none grid-cols-[auto_1fr_auto_auto] gap-x-2.5 gap-y-1 p-0">
        {d.lineas.map((l) => (
          <li key={l.id} className="col-span-full grid grid-cols-subgrid items-center">
            <span aria-hidden className="size-2 rounded-[2px]" style={{ background: l.color }} />
            <span className="text-texto-2">{l.nombre}</span>
            <span className="text-right text-texto tabular-nums">{fmtTokens(l.valor)}</span>
            <span className="min-w-[4ch] text-right text-texto-3 tabular-nums">{pct(l.fraccion)}</span>
          </li>
        ))}
      </ul>
      {d.nota && <p className="m-0 mt-1.5 max-w-[34ch] text-texto-3">{d.nota}</p>}
    </div>
  )
}

/** Una tarea turno a turno: cada columna es un turno, con lo releído pegado a la base para que su subida se lea
 *  sola. Entre trozos queda un hueco de superficie (2 px, 1 si el trozo es bajo, ninguno si es una raya), menos
 *  encima del último, que lleva la esquina redonda de la columna. */
export function GraficaTurnos({ porTurno, turnos, conCache, titulo }: { porTurno: Partes[]; turnos: number; conCache: boolean; titulo: string }) {
  const quieto = useReducedMotion()
  const filas = filasDeTurnos(porTurno, turnos)
  const partes = PARTES.filter((p) => conCache || (p.id !== 'releer' && p.id !== 'cache'))
  const cima = (fila: FilaTurno, id: ParteId) => partes.slice(partes.findIndex((p) => p.id === id) + 1).every((p) => !(fila[p.id] > 0))
  const trozo = (id: ParteId) => (p: BarShapeProps) => {
    const alto = Number(p.height) || 0, hueco = cima(p.payload as FilaTurno, id) ? 0 : alto >= 8 ? 2 : alto >= 4 ? 1 : 0
    return <Rectangle {...p} y={Number(p.y) + hueco} height={alto - hueco} />
  }
  return (
    <div className="grid min-w-0 gap-2">
      <ul className="m-0 flex list-none flex-wrap gap-x-3.5 gap-y-1 p-0 text-[11px] text-texto-3">
        {partes.map((p) => <li key={p.id} className="flex items-center gap-1.5"><span aria-hidden className="size-2 rounded-[2px]" style={{ background: p.color }} />{p.nombre}</li>)}
      </ul>
      <BarChart responsive accessibilityLayer data={filas} className={LIENZO} style={{ width: '100%', height: 176 }} margin={MARGEN} barCategoryGap={2}
        title={`El peso de «${titulo}» turno a turno`} desc="Con las flechas del teclado, la lectura de cada turno.">
        <CartesianGrid vertical={false} {...REJILLA} />
        <XAxis dataKey="turno" tickLine={false} axisLine={{ stroke: 'var(--linea-fuerte)' }} interval="preserveStartEnd" minTickGap={10} tick={MARCA} tickMargin={6} />
        <YAxis tickFormatter={fmtEje} width="auto" tickLine={false} axisLine={false} tickCount={4} tick={MARCA} />
        <Tooltip cursor={BANDA} isAnimationActive={false} wrapperStyle={{ outline: 'none', zIndex: 20 }} content={<LecturaTurno conCache={conCache} />} />
        <BarStack radius={[4, 4, 0, 0]}>
          {partes.map((p) => <Bar key={p.id} dataKey={p.id} name={p.nombre} fill={p.color} maxBarSize={26} shape={trozo(p.id)} isAnimationActive={!quieto} animationDuration={520} animationEasing="ease-out" />)}
        </BarStack>
      </BarChart>
      <table className="sr-only">
        <caption>El peso de «{titulo}» turno a turno, en fichas</caption>
        <thead><tr><th scope="col">Turno</th>{partes.map((p) => <th key={p.id} scope="col">{p.nombre}</th>)}<th scope="col">Peso</th></tr></thead>
        <tbody>{filas.map((f) => <tr key={f.turno}><th scope="row">{f.turno}</th>{partes.map((p) => <td key={p.id}>{fmtTokens(f[p.id])}</td>)}<td>{fmtTokens(f.peso)}</td></tr>)}</tbody>
      </table>
    </div>
  )
}

type FilaDia = Dia & { valor: number }

function LecturaDia({ active, payload }: Lectura<FilaDia>) {
  const d = payload?.[0]?.payload
  if (!active || !d) return null
  return (
    <div className={CAJA}>
      <p className="m-0 font-medium text-texto">{diaLegible(d.dia)}</p>
      <p className="m-0 mt-1 text-texto-2 tabular-nums">{d.tokens > 0 || d.costeUSD > 0 ? `${fmtTokens(d.tokens)} tokens${d.costeUSD > 0 ? ` · ${fmtUSD(d.costeUSD)}` : ''}` : 'Sin actividad'}</p>
    </div>
  )
}

/** Los últimos días, una columna por día: en dólares si hubo gasto con clave, y si no, en tokens. */
export function GraficaDias({ dias, conGasto }: { dias: Dia[]; conGasto: boolean }) {
  const quieto = useReducedMotion()
  const filas: FilaDia[] = dias.map((d) => ({ ...d, valor: conGasto ? d.costeUSD : d.tokens }))
  return (
    <BarChart responsive accessibilityLayer data={filas} className={LIENZO} style={{ width: '100%', height: 168 }} margin={MARGEN} barCategoryGap={2}
      title={conGasto ? `Gasto de los últimos ${dias.length} días, en dólares` : `Tokens de los últimos ${dias.length} días`} desc="Con las flechas del teclado, la lectura de cada día.">
      <CartesianGrid vertical={false} {...REJILLA} />
      <XAxis dataKey="dia" tickFormatter={diaCorto} tickLine={false} axisLine={{ stroke: 'var(--linea-fuerte)' }} interval="preserveStartEnd" minTickGap={48} tick={MARCA} tickMargin={6} />
      <YAxis tickFormatter={conGasto ? fmtUSD : fmtEje} width="auto" tickLine={false} axisLine={false} tickCount={3} tick={MARCA} />
      <Tooltip cursor={BANDA} isAnimationActive={false} wrapperStyle={{ outline: 'none', zIndex: 20 }} content={<LecturaDia />} />
      <Bar dataKey="valor" fill="var(--acento)" fillOpacity={0.8} activeBar={{ fillOpacity: 1 }} radius={[3, 3, 0, 0]} maxBarSize={22} isAnimationActive={!quieto} animationDuration={520} animationEasing="ease-out" />
    </BarChart>
  )
}
