// Adónde se fue el peso de tu trabajo con IA: cuánto fue releer la conversación, en qué tareas y con qué proveedor.
//
// Una tarea larga no gasta sobre todo en pensar: gasta en volver a leer. Cada llamada al modelo manda otra vez
// toda la conversación; la caché lo abarata, pero se paga en cada llamada, y a más turnos, más pesa. Aquí se ve:
// la cifra, el reparto en cuatro partes, cada tarea y cada proveedor, y la tarea turno a turno.
//
// Presentación pura: los datos salen del registro de uso (main/uso/registro.ts) y las cuentas de ../uso/vista.
// Las formas siguen una regla por dato: una cifra grande para el titular, una barra partida fina sobre la lista
// que da cada parte con su nombre y su cantidad, y columnas apiladas para el cambio turno a turno, con lo releído
// pegado a la base para que su subida se lea sola.
import NumberFlow from '@number-flow/react'
import { ChevronDown } from 'lucide-react'
import { motion } from 'motion/react'
import { Tabs } from 'radix-ui'
import { useState } from 'react'
import { fmtTokens, fmtUSD } from '../chat/formatos'
import { cn } from '../lib/cn'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../ui/tooltip'
import { anatomia, lecturaDeMochila, lecturaDeTurnos, mochilaDe, mochilaDelRango, parteReleer, pesoDePartes, porPeso, releerDelRango, type ConMochila, type ConPeso, type Partes } from '../uso/vista'

type Fila = ConPeso & Partes & { costeUSD: number }
export type FilaProveedor = Fila & { proveedor: string; nombre?: string; corto?: string; llamadas: number }
export type FilaTarea = Fila & ConMochila & { tarea: string; titulo: string; motor: string; proveedor?: string; corto?: string; turnos: number; porTurno: Partes[] }
export type PesoDeUso = Partes & { peso: number; porProveedor: FilaProveedor[]; porTarea: FilaTarea[] }

const SUAVE = { duration: 0.7, ease: [0.16, 1, 0.3, 1] as const }
const pct = (f: number) => `${Math.round(f * 100)} %`
const cuantos = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

/** La barra partida fina: cada parte, su trozo, con un hueco de 2 px entre trozos. `ancho` la escala contra la
 *  fila que más pesa. Con `viva`, cada trozo cuenta lo suyo al pasar o al enfocar; en una fila, las cifras de al
 *  lado ya lo dicen. */
function Barra({ partes, ancho = 1, alto = 8, viva = false, nombre }: { partes: Partes; ancho?: number; alto?: 4 | 8; viva?: boolean; nombre: string }) {
  const trozos = anatomia(partes).filter((t) => t.valor > 0)
  const lectura = `${nombre}: ${trozos.map((t) => `${t.nombre} ${pct(t.fraccion)}`).join(', ')}`
  return (
    <div className="flex min-w-0" style={{ height: alto }} {...(viva ? { role: 'group', 'aria-label': lectura } : { role: 'img', 'aria-label': lectura })}>
      <motion.div className="flex h-full gap-[2px]" initial={{ width: 0 }} animate={{ width: `${Math.max(1.5, ancho * 100)}%` }} transition={SUAVE}>
        {trozos.map((t) => {
          const trozo = { flexGrow: t.fraccion, flexBasis: 0, background: t.color }
          if (!viva) return <span key={t.id} className="h-full min-w-[2px] rounded-full" style={trozo} />
          return (
            <Tooltip key={t.id}>
              <TooltipTrigger asChild>
                <span tabIndex={0} className="h-full min-w-[3px] rounded-full outline-none focus-visible:ring-2 focus-visible:ring-foco focus-visible:ring-offset-2 focus-visible:ring-offset-s1" style={trozo} />
              </TooltipTrigger>
              <TooltipContent>{t.nombre} · {fmtTokens(t.valor)} · {pct(t.fraccion)}</TooltipContent>
            </Tooltip>
          )
        })}
      </motion.div>
    </div>
  )
}

/** Una tarea turno a turno: cada columna es un turno y lo releído va pegado a la base. */
function TurnoATurno({ fila }: { fila: FilaTarea }) {
  const turnos = fila.porTurno, desde = Math.max(1, fila.turnos - turnos.length + 1)
  const max = Math.max(...turnos.map(pesoDePartes), 1), ALTO = 96
  const lectura = lecturaDeTurnos(turnos, fila.turnos, fmtTokens), mochila = lecturaDeMochila(mochilaDe(fila), fmtTokens)
  if (turnos.length < 2) return (
    <div className="grid gap-1 pt-2 pb-1 pl-[22px]">
      <p className="m-0 text-xs text-texto-3">Un solo turno: lo que releyó fue entre sus propias llamadas. La subida se ve a partir del segundo.</p>
      {mochila && <p className="m-0 max-w-[72ch] text-xs leading-snug text-texto-2">{mochila}</p>}
    </div>
  )
  return (
    <div className="flex flex-wrap items-end gap-x-8 gap-y-3 pt-3 pb-2 pl-[22px]">
      <div className="grid min-w-0 flex-none gap-1.5" style={{ width: `min(100%, ${turnos.length * 26 - 2}px)` }}>
        <div className="flex items-end gap-[2px] border-b border-linea" style={{ height: ALTO }} role="group" aria-label={`El peso de «${fila.titulo || 'la tarea'}» turno a turno${lectura ? `. ${lectura}` : ''}`}>
          {turnos.map((t, i) => {
            const peso = pesoDePartes(t), alto = Math.max(2, (peso / max) * ALTO), trozos = anatomia(t).filter((x) => x.valor > 0)
            const hueco = alto >= 18 ? 2 : alto >= 9 ? 1 : 0
            return (
              <Tooltip key={i}>
                <TooltipTrigger asChild>
                  <span tabIndex={0} className="group/c flex h-full max-w-[24px] min-w-[3px] flex-1 items-end outline-none">
                    <motion.span className="flex w-full flex-col-reverse overflow-hidden rounded-t-[4px] group-hover/c:brightness-110 group-focus-visible/c:ring-2 group-focus-visible/c:ring-foco" style={{ gap: hueco }}
                      initial={{ height: 0 }} animate={{ height: alto }} transition={{ ...SUAVE, delay: Math.min(0.4, i * 0.012) }}>
                      {trozos.map((x) => <span key={x.id} className="min-h-0 w-full" style={{ flexGrow: x.fraccion, flexBasis: 0, background: x.color }} />)}
                    </motion.span>
                  </span>
                </TooltipTrigger>
                <TooltipContent>Turno {desde + i} · peso {fmtTokens(peso)}{fila.conCache ? ` · ${pct(peso > 0 ? t.releer / peso : 0)} releer` : ''}</TooltipContent>
              </Tooltip>
            )
          })}
        </div>
        <div className="flex justify-between text-[11px] text-texto-3 tabular-nums"><span>{desde}</span><span>turno a turno</span><span>{fila.turnos}</span></div>
      </div>
      <div className="grid min-w-[220px] flex-1 gap-1 pb-6">
        {lectura && <p className="m-0 text-[13px] leading-snug text-texto">{lectura}</p>}
        {mochila && <p className="m-0 max-w-[72ch] text-xs leading-snug text-texto-2">{mochila}</p>}
        <p className="m-0 text-xs text-texto-3">El turno que más pesó, {fmtTokens(max)}.{!fila.conCache && ' Este proveedor no cuenta su caché: lo releído va dentro de «leer de nuevas».'}</p>
      </div>
    </div>
  )
}

// Una sola rejilla para toda la lista y cada fila en subgrid: las barras comparten la base y se comparan de un vistazo.
const LISTA = 'grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_auto] gap-x-4 outline-none max-[900px]:grid-cols-[minmax(0,1fr)_auto]'
const FILA = 'col-span-full grid grid-cols-subgrid items-center gap-y-1.5'
const BARRA_FILA = 'max-[900px]:order-3 max-[900px]:col-span-2'
const cifras = (f: Fila) => `peso ${fmtTokens(f.peso)} · ${parteReleer(f).texto}${f.costeUSD > 0 ? ` · ${fmtUSD(f.costeUSD)}` : ''}`

export function AdondeSeFue({ uso }: { uso: PesoDeUso | null }) {
  const [abierta, setAbierta] = useState<string | null>(null)
  if (!uso || !(uso.peso > 0)) return null
  const releido = releerDelRango(uso), trozos = anatomia(uso)
  const tareas = porPeso(uso.porTarea).slice(0, 8), proveedores = porPeso(uso.porProveedor).slice(0, 8)
  const maxTarea = Math.max(...tareas.map((t) => t.peso), 1), maxProveedor = Math.max(...proveedores.map((p) => p.peso), 1)
  const pesada = tareas[0], mochila = mochilaDelRango(uso.porTarea)
  return (
    <TooltipProvider delayDuration={80}>
      <section className="grid gap-5 rounded-3 vidrio halo border p-5" aria-labelledby="adonde-se-fue">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h2 id="adonde-se-fue" className="m-0 text-[15px] font-semibold">Adónde se fue</h2>
          <Tooltip>
            <TooltipTrigger className="cursor-help border-b border-dotted border-texto-3 text-xs text-texto-3 outline-none focus-visible:text-texto">peso {fmtTokens(uso.peso)} · qué es el peso</TooltipTrigger>
            <TooltipContent className="max-w-[320px] text-left">El peso pone todo en tokens de entrada nuevos: releer pesa 0,1 por token y la respuesta 5, o lo que marque el precio de cada modelo. No es dinero: con una suscripción no pagas por token, pero tu límite se gasta en esta proporción.</TooltipContent>
          </Tooltip>
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          {releido.fraccion !== null && (
            <div className="text-[56px] leading-none font-semibold tracking-[-0.03em] text-texto">
              <NumberFlow value={Math.round(releido.fraccion * 100)} suffix=" %" locales="es-ES" />
            </div>
          )}
          <div className="grid max-w-[640px] min-w-[240px] flex-1 gap-1">
            <p className="m-0 text-[15px] leading-snug text-texto">
              {releido.fraccion === null
                ? <>Tus proveedores no cuentan su caché, así que <strong className="font-semibold">lo releído no se puede separar</strong>: va dentro de «leer de nuevas».</>
                : <>de lo que pesó tu trabajo fue <strong className="font-semibold">releer la conversación</strong>. Cada llamada la vuelve a mandar entera: a más turnos, más pesa.</>}
            </p>
            {releido.fraccion !== null && releido.mudos.length > 0 && <p className="m-0 text-[13px] text-texto-3">Es un mínimo: {releido.mudos.join(', ')} no {releido.mudos.length === 1 ? 'cuenta' : 'cuentan'} su caché, y lo que {releido.mudos.length === 1 ? 'releyó' : 'releyeron'} va dentro de «leer de nuevas».</p>}
            {pesada && (
              <p className="m-0 flex min-w-0 gap-1 text-[13px] text-texto-3" title={pesada.titulo}>
                <span className="shrink-0">La tarea que más pesó:</span><span className="truncate">«{pesada.titulo || 'Tarea'}»</span><span className="shrink-0">· {fmtTokens(pesada.peso)} en {cuantos(pesada.turnos, 'turno', 'turnos')}</span>
              </p>
            )}
            {mochila !== null && <p className="m-0 text-[13px] text-texto-3">La mochila: tu última tarea empezó con {fmtTokens(mochila)} fichas ya puestas. Cada llamada las recarga.</p>}
          </div>
        </div>

        <div className="grid gap-3">
          <Barra partes={uso} viva nombre="El reparto del peso" />
          <ul className="m-0 grid list-none grid-cols-4 gap-x-5 gap-y-3 p-0 max-[900px]:grid-cols-2">
            {trozos.map((t) => (
              <li key={t.id} className="grid content-start gap-0.5">
                <span className="flex items-center gap-1.5 text-[13px] text-texto"><span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: t.color }} />{t.nombre}</span>
                <span className="text-[13px] text-texto-2 tabular-nums">{releido.fraccion === null && (t.id === 'releer' || t.id === 'cache') ? 'sin dato' : `${pct(t.fraccion)} · ${fmtTokens(t.valor)}`}</span>
                <span className="text-xs leading-snug text-texto-3">{t.que}</span>
              </li>
            ))}
          </ul>
        </div>

        <Tabs.Root defaultValue={tareas.length ? 'tareas' : 'proveedores'} className="grid gap-2 border-t border-linea pt-4">
          <Tabs.List aria-label="Ver el peso por tarea o por proveedor" className="inline-flex w-fit gap-0.5 rounded-3 border vidrio p-1">
            {([['tareas', `Por tarea · ${uso.porTarea.length}`], ['proveedores', `Por proveedor · ${uso.porProveedor.length}`]] as const).map(([id, texto]) => (
              <Tabs.Trigger key={id} value={id} className="h-8 rounded-2 px-3.5 text-[13px] font-medium text-texto-2 transition-colors outline-none hover:text-texto focus-visible:ring-2 focus-visible:ring-foco data-[state=active]:bg-s3 data-[state=active]:text-texto">{texto}</Tabs.Trigger>
            ))}
          </Tabs.List>

          <Tabs.Content value="tareas" className={LISTA}>
            {!tareas.length && <p className="col-span-full m-0 py-2 text-sm text-texto-3">Aún no hay tareas en este rango. Lo que encargues en el Taller saldrá aquí, con su peso turno a turno.</p>}
            {tareas.map((f) => (
              <Collapsible key={f.tarea} open={abierta === f.tarea} onOpenChange={(o) => setAbierta(o ? f.tarea : null)} className={cn(FILA, 'rounded-2 px-2 py-1.5 data-[state=open]:bg-s2')}>
                <CollapsibleTrigger className={cn(FILA, 'group cursor-pointer rounded-2 py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-foco')}>
                  <span className="flex min-w-0 items-center gap-2 text-[13px] text-texto">
                    <ChevronDown aria-hidden className="size-3.5 shrink-0 text-texto-3 transition-transform group-data-[state=open]:rotate-180" />
                    <span className="truncate">{f.titulo || 'Tarea'}</span>
                    {/* en estrecho manda el título: la etiqueta se queda en el nombre corto y lo entero va al pasar */}
                    <span title={f.proveedor} className="shrink-0 rounded-full border px-1.5 text-[11px] text-texto-3">
                      <span className="max-[900px]:hidden">{f.proveedor || f.motor}</span><span className="min-[901px]:hidden">{f.corto || f.proveedor || f.motor}</span>
                    </span>
                  </span>
                  <span className={BARRA_FILA}><Barra partes={f} ancho={f.peso / maxTarea} alto={4} nombre={f.titulo || 'Tarea'} /></span>
                  <span className="shrink-0 text-right text-xs text-texto-2 tabular-nums">{cuantos(f.turnos, 'turno', 'turnos')} · {cifras(f)}</span>
                </CollapsibleTrigger>
                <CollapsibleContent className="col-span-full"><TurnoATurno fila={f} /></CollapsibleContent>
              </Collapsible>
            ))}
          </Tabs.Content>

          <Tabs.Content value="proveedores" className={LISTA}>
            {proveedores.map((p) => (
              <div key={p.proveedor} className={cn(FILA, 'px-2 py-2.5')}>
                <span className="truncate text-[13px] text-texto">{p.nombre || p.proveedor}</span>
                <span className={BARRA_FILA}><Barra partes={p} ancho={p.peso / maxProveedor} alto={4} nombre={p.nombre || p.proveedor} /></span>
                <span className="shrink-0 text-right text-xs text-texto-2 tabular-nums">{cuantos(p.llamadas, 'llamada', 'llamadas')} · {cifras(p)}</span>
              </div>
            ))}
          </Tabs.Content>
        </Tabs.Root>
      </section>
    </TooltipProvider>
  )
}
