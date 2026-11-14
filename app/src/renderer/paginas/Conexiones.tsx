// Tus conexiones: una fila por cada cosa que ya pagas (tu suscripción de Claude, tu clave de OpenRouter…), agrupadas por
// lo que pasa con ellas: las que pueden trabajar ahora, las que están en pausa y las que piden un paso tuyo. Cada fila
// lleva un anillo con lo que queda de la ventana que aprieta, y se abre para ver el detalle y arreglarla ahí mismo. Lo
// que falta por conectar es una lista con buscador. Vive en Ajustes › Proveedores y, en pequeño, en la bienvenida.
// Lo que se ve lo calcula main (conexiones/componer.ts) con hechos: nada dice «lista» sin una prueba y ningún número sale
// de una estimación.
//
// Hecho con piezas de librería, no a mano: las filas son el `Item` de shadcn/ui, las etiquetas su `Badge`, la lista con
// buscador su `Command` (cmdk), los botones su `Button`; el anillo y la barra son el `Meter` de Base UI, las cifras
// ruedan con NumberFlow, el detalle es el `Collapsible` de Radix y las filas se deslizan a su grupo con Motion. Los iconos
// de marca son de @lobehub/icons-static-svg y los de interfaz de lucide. En reposo no se mueve nada.
import { ArrowLeft, ArrowUpRight, Check, CheckCheck, ChevronDown, CircleDashed, Clock, Coins, Hourglass, KeyRound, Plus, X } from 'lucide-react'
import { AnimatePresence, LayoutGroup, MotionConfig, motion } from 'motion/react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { Conexion, Tarjeta } from '../../main/conexiones/componer'
import { paraEmpezar, resumen } from '../../main/conexiones/componer'
import type { Puerta } from '../../main/conexiones/fichas'
import type { DeUnProveedor } from '../../main/taller/por-proveedor'
import { ritmoDe } from '../../main/conexiones/ritmo'
import { bridge, EVENTO_MOTORES } from '../lib/bridge'
import { cn } from '../lib/cn'
import { SPRING_LAYOUT } from '../lib/ease'
import { Aviso } from '../components/Pagina'
import { IconoProveedor } from '../marca/IconoProveedor'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '../ui/command'
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '../ui/item'
import { Medidor, MedidorAnillo } from '../ui/meter'
import { Skeleton } from '../ui/skeleton'
import { haceCuanto } from '../v1/asuntos'
import { aciertoDicho, aciertosComparados, aciertosDe } from './conexiones-aciertos'
import { anilloDe, avisoDeExtra, avisoDeRitmo, enGrupos, extraDelDetalle, filas, fraseDe, pasoDe, porConectar, sigueA, type Fila } from './conexiones-orden'
import { ESTADO, formaDicha, formasDichas, leidaDicha, nombreDe, nombreVentana, renuevaDicho, restante, ritmoDicho, ventanaCorta, ventanaDicha, viaDicha } from './conexiones-texto'

/** A qué se conecta: un programa oficial (el primero instalado, o el primero que se pueda instalar) o una clave. */
export type Destino = { via: 'programa'; motores: readonly string[]; proveedor: string; nombre: string } | { via: 'clave'; clave: string; nombre: string }
/** Lo que pinta el formulario de conectar: lo pone quien usa el panel (Ajustes), con las piezas que ya existen. */
export type Conectar = (d: Destino, alTerminar: () => void) => React.ReactNode
/** Lo que va debajo de lo conectado en Ajustes (lo de este ordenador y el buscador de todas las IAs): sin él, la lista
 *  corta de siempre. */
export type Anadir = (tarjetas: readonly Tarjeta[], alTerminar: () => void) => React.ReactNode

// la señal que acompaña al color: quien no distingue el ámbar del rojo lee el icono
const SENAL = { lista: Check, 'sin-cuota': Clock, entrar: KeyRound, rechazada: X, 'sin-comprobar': CircleDashed, 'sin-conectar': CircleDashed } as const
const TINTA = { normal: 'text-texto-3', atencion: 'text-atencion', peligro: 'text-peligro' } as const
const PLIEGUE = 'overflow-hidden data-[state=closed]:animate-[plegar_160ms_cubic-bezier(0.16,1,0.3,1)] data-[state=open]:animate-[desplegar_240ms_cubic-bezier(0.16,1,0.3,1)]'
const CAJA = 'rounded-2 border border-linea bg-fondo/50 p-3'

const destinoDe = (t: Tarjeta, c: Conexion): Destino => (c.via === 'clave'
  ? { via: 'clave', clave: c.con, nombre: t.nombre }
  : { via: 'programa', motores: t.puertas.find((p) => p.via === 'programa' && p.estado === 'abierta')?.motores ?? [c.con], proveedor: t.id, nombre: t.nombre })

const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export function Losa({ t, px = 34, icono = 18 }: { t: Tarjeta; px?: number; icono?: number }) {
  return <span className="grid shrink-0 place-items-center rounded-full bg-s2" style={{ width: px, height: px }}><IconoProveedor de={t.id} nombre={t.nombre} px={icono} /></span>
}

/** El icono del proveedor dentro de su anillo. Lo que no trabaja lleva además su señal: un reloj, una llave, una equis. */
function Avatar({ f, ahora }: { f: Fila; ahora: number }) {
  const a = anilloDe(f.c, ahora), Senal = SENAL[f.c.estado]
  return (
    <MedidorAnillo valor={a.queda} tono={a.tono} etiqueta={`${f.t.nombre}, ${formaDicha(f.c.forma)}`} dicho={a.dicho}>
      <Losa t={f.t} />
      {f.grupo !== 'trabajan' && <span title={ESTADO[f.c.estado].texto} className={cn('absolute -right-1 -bottom-1 grid size-[18px] place-items-center rounded-full bg-s1 shadow-[0_0_0_1.5px_var(--superficie-1)]', TINTA[a.tono])}><Senal className="size-3" strokeWidth={2.25} aria-hidden /></span>}
    </MedidorAnillo>
  )
}

/** Lo que el proveedor permite, puerta a puerta, con su fuente: por qué Esme conecta así y no de otra manera. */
function LoQuePermite({ nombre, puertas }: { nombre: string; puertas: readonly Puerta[] }) {
  if (!puertas.length) return null
  return (
    <Collapsible>
      <CollapsibleTrigger className="group inline-flex items-center gap-1 text-[12px] text-texto-3 hover:text-texto">
        Lo que permite {nombre}<ChevronDown className="size-3.5 transition-transform duration-200 group-data-[state=open]:rotate-180" aria-hidden />
      </CollapsibleTrigger>
      <CollapsibleContent className={PLIEGUE}>
        <ul className="m-0 grid list-none gap-2.5 p-0 pt-2">
          {puertas.map((p) => { const Icono = p.estado === 'abierta' ? Check : p.estado === 'pendiente' ? Clock : X; return (
            <li key={`${p.via}-${p.estado}`} className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5">
              <Icono className={cn('mt-0.5 size-3.5', p.estado === 'abierta' ? 'text-acento' : p.estado === 'pendiente' ? 'text-atencion' : 'text-texto-3')} strokeWidth={2} aria-hidden />
              <span className="text-[12.5px] font-medium text-texto-2">{viaDicha(p)}</span>
              <span className="col-start-2 text-[12.5px] leading-snug text-pretty text-texto-3">{p.dice} <a href={p.fuente} target="_blank" rel="noreferrer" className="whitespace-nowrap underline underline-offset-2 hover:text-texto">Su fuente, {leidaDicha(p.leido)}</a></span>
            </li>) })}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** Una conexión: su anillo, quién es, lo que dice de sí misma y, a lo ancho, sus ventanas. Se abre para ver el detalle. */
function FilaConexion({ f, ahora, zona, sigue, aciertos, conectar, alTerminar }: { f: Fila; ahora: number; zona?: string; sigue: string | null; aciertos: DeUnProveedor | null; conectar?: Conectar; alTerminar(): void }) {
  const { t, c } = f
  const acierto = aciertos ? aciertoDicho(aciertos) : null
  const [abierta, setAbierta] = useState(false)
  // lo que se está conectando en esta fila: ella misma (le falta un paso) o la otra forma de su proveedor (añadir tu clave)
  const [formulario, setFormulario] = useState<Conexion | null>(null)
  const ventanas = c.lectura?.ventanas ?? []
  const medidas = ventanas.filter((v) => v.usado !== null || v.agotada)
  const soloHora = ventanas.find((v) => v.usado === null && !v.agotada && v.renueva)
  const frase = fraseDe(c, ahora, zona, sigue)
  const extra = extraDelDetalle(c, frase)
  const paso = conectar ? pasoDe(c) : null
  const sumar = conectar && !formulario ? t.conexiones.filter((x) => x.estado === 'sin-conectar') : []
  const verUso = c.via === 'programa' ? t.gestionar : undefined
  const quien = `${t.nombre}, ${formaDicha(c.forma)}`
  const anillo = anilloDe(c, ahora)
  return (
    <motion.div layout="position" layoutId={f.id} transition={SPRING_LAYOUT} role="listitem" className="@container/fila">
      <Collapsible open={abierta} onOpenChange={(o) => { setAbierta(o); if (!o) setFormulario(null) }}>
        <Item size="sm" className={cn('relative flex-nowrap gap-3 rounded-2 px-2.5 py-2 hover:bg-s2/60', abierta && 'bg-s2/60')}>
          {/* toda la fila abre el detalle; lo que se pulsa de verdad (el paso que falta) queda por encima */}
          <CollapsibleTrigger aria-label={`${abierta ? 'Cerrar' : 'Ver'} el detalle de ${quien}`} className="absolute inset-0 rounded-[inherit]" />
          <ItemMedia className="group-has-[[data-slot=item-description]]/item:translate-y-0 group-has-[[data-slot=item-description]]/item:self-center"><Avatar f={f} ahora={ahora} /></ItemMedia>
          <ItemContent className="min-w-0 gap-0.5">
            <ItemTitle className="w-auto max-w-full flex-wrap gap-x-1.5 gap-y-1 text-[14px] text-texto">
              <span className="truncate">{t.nombre}</span>
              <Badge variant="outline" className="border-linea font-normal text-texto-2">{formaDicha(c.forma)}</Badge>
              {c.lectura?.plan && <Badge variant="secondary" className="font-normal text-texto-2 capitalize">{c.lectura.plan}</Badge>}
              {/* con quién aciertas: de lo que le diste, cuánto salió bien (el detalle lo cuenta entero) */}
              {acierto && <Badge variant="outline" title={acierto.etiqueta} aria-label={acierto.etiqueta} className="gap-1 border-linea font-normal text-texto-2 tabular-nums"><CheckCheck aria-hidden className={cn('size-3', acierto.tono === 'atencion' ? 'text-atencion' : 'text-acento')} strokeWidth={2.25} />{acierto.corto} bien</Badge>}
            </ItemTitle>
            <ItemDescription className="line-clamp-2 text-[12.5px] text-pretty text-texto-3">{frase}</ItemDescription>
          </ItemContent>
          {/* a lo estrecho no caben las barras: queda el anillo y, en palabras, lo que dice */}
          {!abierta && medidas.length > 0 && <span className={cn('shrink-0 text-[12.5px] tabular-nums @[700px]/fila:hidden', anillo.tono === 'normal' ? 'text-texto-2' : TINTA[anillo.tono])}>{anillo.dicho}</span>}
          {!abierta && medidas.length > 0 && (
            <div className="hidden shrink-0 gap-5 @[700px]/fila:flex">
              {medidas.slice(0, 2).map((v) => { const d = ventanaDicha(v); return <Medidor key={v.clase} className="w-[148px]" valor={d.queda ?? 0} etiqueta={ventanaCorta(v.clase)} dicho={d.dicho} tono={d.tono} /> })}
            </div>)}
          <ItemActions className="relative gap-1.5">
            {paso && !formulario && <Button type="button" size="sm" variant="outline" className="border-linea text-[13px]" onClick={() => { setFormulario(c); setAbierta(true) }}>{paso}</Button>}
            <ChevronDown aria-hidden className={cn('pointer-events-none size-4 text-texto-3 transition-transform duration-200', abierta && 'rotate-180')} />
          </ItemActions>
        </Item>
        <CollapsibleContent className={PLIEGUE}>
          <div className="grid gap-3 pt-1.5 pr-3 pb-3 pl-[66px]">
            {medidas.length > 0 && (
              <div className="grid gap-x-6 gap-y-3 @[560px]/fila:grid-cols-2">
                {medidas.map((v) => { const d = ventanaDicha(v); const r = renuevaDicho(v.renueva, ahora, zona)?.replace(' · ', ', '); const paso = ritmoDe(v, ahora); const ritmo = paso ? ritmoDicho(paso, ahora, zona) : null; return (
                  <div key={v.clase} className="grid gap-1">
                    <Medidor valor={d.queda ?? 0} etiqueta={nombreDe(v)} dicho={d.dicho} cifra={restante(v) !== null ? d.dicho : undefined} tono={d.tono} />
                    {r && <span className="text-[12px] text-texto-3">{mayuscula(r)}.</span>}
                    {/* el aviso lleva su icono además del color: el color nunca es la única señal */}
                    {ritmo && <span className={cn('flex items-center gap-1.5 text-[12px]', ritmo.tono === 'atencion' ? 'text-texto-2' : 'text-texto-3')}>{ritmo.tono === 'atencion' && <Hourglass className="size-3 shrink-0 text-atencion" strokeWidth={2.25} aria-hidden />}{ritmo.texto}</span>}
                  </div>) })}
              </div>)}
            {extra && <p className={cn('m-0 flex items-center gap-1.5 text-[12.5px]', extra.tono === 'atencion' ? 'text-texto-2' : 'text-texto-3')}>{extra.tono === 'atencion' && <Coins className="size-3.5 shrink-0 text-atencion" strokeWidth={2.25} aria-hidden />}{extra.texto}</p>}
            {soloHora && <p className="m-0 text-[12.5px] text-texto-2">{nombreVentana(soloHora.clase)}: {renuevaDicho(soloHora.renueva, ahora, zona)?.replace(' · ', ', ') ?? 'sin dato'}.</p>}
            {acierto && (
              <div className="grid items-start gap-x-6 gap-y-1.5 @[560px]/fila:grid-cols-2">
                <Medidor valor={acierto.tasa} etiqueta="Con tus tareas" dicho={`${acierto.corto} bien`} cifra={`${acierto.corto} bien`} tono={acierto.tono} />
                <p className="m-0 text-[12.5px] leading-snug text-pretty text-texto-2">{[acierto.frase, acierto.coste, acierto.corregidas].filter(Boolean).join(' ')}</p>
              </div>)}
            {formulario && conectar && <div className={CAJA}>{conectar(destinoDe(t, formulario), alTerminar)}</div>}
            {(c.lectura || verUso || sumar.length > 0) && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] text-texto-3">
                {c.lectura && <span>Lo dice {c.lectura.fuente}, {haceCuanto(c.lectura.leido, ahora)}</span>}
                {verUso && <a href={verUso} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 hover:text-texto">Ver mi uso<ArrowUpRight className="size-3.5" aria-hidden /></a>}
                {sumar.map((x) => <button key={x.via} type="button" onClick={() => setFormulario(x)} className="inline-flex items-center gap-0.5 hover:text-texto"><Plus className="size-3.5" aria-hidden />Añadir {formaDicha(x.forma)}</button>)}
              </div>)}
            <LoQuePermite nombre={t.nombre} puertas={t.puertas} />
          </div>
        </CollapsibleContent>
      </Collapsible>
    </motion.div>
  )
}

/** Un proveedor que falta, en la lista: su icono, su nombre y con qué entra. */
export function Opcion({ t, alElegir }: { t: Tarjeta; alElegir(id: string): void }) {
  const programa = t.puertas.find((p) => p.via === 'programa' && p.estado === 'abierta')
  const con = programa?.planes ?? (t.conexiones.length ? formasDichas(t.conexiones.map((c) => c.forma)) : 'todavía no')
  return (
    <CommandItem value={t.nombre} keywords={[t.id, con]} onSelect={() => alElegir(t.id)} className="cursor-pointer gap-2.5 rounded-2 px-2 py-1.5 hover:bg-s2! data-[selected=true]:bg-s2 data-[selected=true]:text-texto">
      <Losa t={t} px={28} icono={16} />
      <span className="truncate text-[13.5px] text-texto">{t.nombre}</span>
      <span className="ml-auto truncate pl-3 text-[12px] text-texto-3">{con}</span>
    </CommandItem>
  )
}

/** Conectar el proveedor elegido: con qué (si admite las dos formas), el formulario que toca y lo que su proveedor permite. */
export function ConectarTarjeta({ t, volver, conectar, alTerminar }: { t: Tarjeta; volver(): void; conectar?: Conectar; alTerminar(): void }) {
  const [via, setVia] = useState<Conexion['via'] | null>(t.conexiones.length === 1 ? t.conexiones[0].via : null)
  const c = t.conexiones.find((x) => x.via === via) ?? null
  const programa = t.puertas.find((p) => p.via === 'programa' && p.estado === 'abierta')
  const aviso = !t.conexiones.length ? t.puertas.find((p) => p.estado !== 'abierta')?.dice : null
  return (
    <div className="grid gap-3 rounded-3 border border-linea bg-s1/50 p-3">
      <div className="flex items-center gap-2.5">
        <Button type="button" variant="ghost" size="icon-sm" aria-label="Elegir otro proveedor" onClick={volver} className="-ml-1 text-texto-2"><ArrowLeft /></Button>
        <Losa t={t} />
        <div className="grid min-w-0 gap-0.5">
          <h4 className="m-0 truncate text-[14.5px] font-medium text-texto">{t.nombre}</h4>
          {programa?.planes && <span className="truncate text-[12.5px] text-texto-3">{programa.planes}</span>}
        </div>
      </div>
      {aviso && <p className="m-0 text-[13px] leading-snug text-pretty text-texto-2">{aviso}</p>}
      {t.conexiones.length > 1 && (
        <div className="grid gap-2">
          <div role="group" aria-label={`Con qué conectar ${t.nombre}`} className="flex flex-wrap gap-2">
            {t.conexiones.map((x) => <Button key={x.via} type="button" size="sm" variant={x.via === via ? 'secondary' : 'outline'} aria-pressed={x.via === via} className="border border-linea" onClick={() => setVia(x.via)}>Con {formaDicha(x.forma)}</Button>)}
          </div>
          {!c && <p className="m-0 text-[12.5px] text-pretty text-texto-3">Lo que ya pagas entra por su programa oficial, con tu inicio de sesión: Esme no lo ve ni lo guarda. La clave se paga por uso, aparte de tu plan.</p>}
        </div>)}
      {c && conectar && <div className={CAJA}>{conectar(destinoDe(t, c), alTerminar)}</div>}
      <LoQuePermite nombre={t.nombre} puertas={t.puertas} />
    </div>
  )
}

/** Lo que falta por conectar: una lista con buscador y, al elegir, el formulario ahí mismo. En la bienvenida (`compacto`)
 *  salen primero los que más gente paga, sin buscador; el resto está a un paso. */
function Sumar({ tarjetas, compacto, conectar, alTerminar }: { tarjetas: readonly Tarjeta[]; compacto: boolean; conectar?: Conectar; alTerminar(): void }) {
  const [elegida, setElegida] = useState<string | null>(null)
  const [todas, setTodas] = useState(!compacto)
  // Nada marcado hasta que alguien entra en la lista (con el foco o con el puntero). cmdk marca solo su primer elemento
  // y lo trae a la vista: al pintarse el panel, eso movía la página sin que nadie lo pidiera.
  const lista = useRef<HTMLDivElement>(null)
  const [marcada, setMarcada] = useState('')
  const titulo = useId()
  const resto = tarjetas.filter((t) => !t.conectada)
  // la elegida deja de faltar en cuanto se conecta: entonces vuelve la lista sola
  const t = resto.find((x) => x.id === elegida) ?? null
  if (!resto.length) return null
  const p = porConectar(tarjetas)
  const primeras = paraEmpezar(tarjetas)
  const grupos = todas
    ? [{ nombre: 'Con lo que ya pagas', de: p.conPlan }, { nombre: 'Con tu clave', de: p.conClave }, { nombre: 'Todavía no se puede', de: p.todaviaNo }].filter((g) => g.de.length > 0)
    : [{ nombre: '', de: primeras }]
  return (
    <section aria-labelledby={compacto ? undefined : titulo} aria-label={compacto ? 'Proveedores por conectar' : undefined} className="grid gap-1.5">
      {!compacto && <h4 id={titulo} className="m-0 px-1 text-[12.5px] font-medium text-texto-2">{tarjetas.some((x) => x.conectada) ? 'Conecta otra' : 'Elige por dónde empezar'}</h4>}
      <AnimatePresence mode="wait" initial={false}>
        {t ? (
          <motion.div key="conectar" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.16, ease: 'easeOut' }}>
            <ConectarTarjeta t={t} volver={() => setElegida(null)} conectar={conectar} alTerminar={alTerminar} />
          </motion.div>
        ) : (
          <motion.div key="lista" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.16, ease: 'easeOut' }}>
            <Command ref={lista} label="Proveedores por conectar" tabIndex={todas ? -1 : 0}
              value={marcada} onValueChange={(v) => { if (lista.current?.matches(':focus-within, :hover')) setMarcada(v) }}
              onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setMarcada('') }}
              onPointerLeave={(e) => { if (!e.currentTarget.matches(':focus-within')) setMarcada('') }}
              className="h-auto rounded-3 border border-linea bg-s1/50 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 [&_[data-slot=command-input-wrapper]]:border-linea">
              {todas && <CommandInput placeholder="Busca un proveedor" aria-label="Busca un proveedor" />}
              <CommandList className={cn(!todas && 'max-h-none', todas && 'max-h-[296px]')}>
                <CommandEmpty className="px-3 py-5 text-center text-[13px] text-texto-3">Ninguno con ese nombre. Si te da una clave de API, pégala en «Tus claves».</CommandEmpty>
                {grupos.map((g) => (
                  <CommandGroup key={g.nombre} heading={g.nombre || undefined} className="[&_[cmdk-group-heading]]:text-texto-3">
                    {g.de.map((x) => <Opcion key={x.id} t={x} alElegir={setElegida} />)}
                    {!todas && resto.length > primeras.length && (
                      <CommandItem value="ver todos los proveedores" onSelect={() => setTodas(true)} className="cursor-pointer justify-center rounded-2 py-2 text-[12.5px] text-texto-2 hover:bg-s2! data-[selected=true]:bg-s2 data-[selected=true]:text-texto">
                        Ver los {resto.length - primeras.length} que faltan
                      </CommandItem>)}
                  </CommandGroup>))}
              </CommandList>
            </Command>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  )
}

/** El panel, puro: lo pinta igual la app y el laboratorio. `compacto` es el de la bienvenida: sin cabecera, lo que falta
 *  por conectar con lo más pagado primero, y lo ya conectado solo si lo hay. */
export function PanelConexiones({ tarjetas, ahora, zona, aciertos = [], conectar, anadir, alTerminar = () => {}, compacto = false }: { tarjetas: readonly Tarjeta[]; ahora: number; zona?: string; aciertos?: readonly DeUnProveedor[]; conectar?: Conectar; anadir?: Anadir; alTerminar?(): void; compacto?: boolean }) {
  const id = useId()
  const r = resumen(tarjetas)
  const todas = filas(tarjetas), grupos = enGrupos(todas)
  // la frase cuenta lo mismo que los grupos: conexiones, no proveedores
  const listas = todas.filter((f) => f.grupo === 'trabajan').length
  const ritmo = avisoDeRitmo(todas, ahora, zona), extra = avisoDeExtra(todas)
  // quién sigue a la que se agotó: lo mismo que dice su fila
  const pausada = todas.find((f) => f.grupo === 'pausa'), relevo = pausada ? sigueA(pausada, todas) : null
  const comparados = aciertosComparados(todas, aciertos)
  return (
    <MotionConfig reducedMotion="user">
      <section aria-label={compacto ? 'Conecta lo que ya pagas' : 'Tus conexiones'} className={cn('grid', compacto ? 'gap-3' : 'gap-5')}>
        {!compacto && (
          <div className="grid gap-1">
            <h3 className="m-0 text-[17px] font-medium text-balance text-texto">Tus conexiones</h3>
            <p className="m-0 max-w-[70ch] text-[13.5px] text-pretty text-texto-2">
              {todas.length === 0
                ? 'Conecta lo que ya pagas. Tu suscripción entra por el programa oficial de su proveedor, con tu inicio de sesión: Esme nunca ve ni guarda tu sesión.'
                : <>{listas === todas.length ? (listas === 1 ? 'Tu conexión puede trabajar ahora.' : `Tus ${listas} conexiones pueden trabajar ahora.`) : `${listas} de ${todas.length} pueden trabajar ahora.`}{r.agotadas.length ? ` ${r.agotadas.join(' y ')} se quedó sin cuota${relevo ? `: sigue ${relevo}` : ''}.${extra ? ` ${extra}` : ''}` : extra ? ` ${extra}` : ritmo ? ` ${ritmo}` : todas.length > 1 ? ' Si una se agota, tu trabajo sigue con la siguiente.' : ' Con otra más, tu trabajo sigue cuando esta se agote.'}</>}
            </p>
            {comparados && <p className="m-0 flex max-w-[70ch] items-start gap-1.5 text-[13px] text-pretty text-texto-3"><CheckCheck aria-hidden className="mt-0.5 size-3.5 shrink-0 text-acento" strokeWidth={2.25} />{comparados}</p>}
          </div>)}
        {grupos.length > 0 && (
          <LayoutGroup id={id}>
            <div className="grid gap-4">
              {grupos.map((g) => (
                <motion.section key={g.id} layout="position" transition={SPRING_LAYOUT} aria-labelledby={`${id}-${g.id}`} className="grid gap-1.5">
                  <h4 id={`${id}-${g.id}`} className="m-0 flex items-baseline gap-1.5 px-1 text-[12.5px] font-medium text-texto-2">{g.nombre}<span className="font-normal tabular-nums text-texto-3">{g.filas.length}</span></h4>
                  <ItemGroup className="gap-0.5 rounded-3 border border-linea bg-s1/50 p-1">
                    {g.filas.map((f) => <FilaConexion key={f.id} f={f} ahora={ahora} zona={zona} sigue={sigueA(f, todas)} aciertos={aciertosDe(f.t, f.c, aciertos)} conectar={conectar} alTerminar={alTerminar} />)}
                  </ItemGroup>
                </motion.section>))}
            </div>
          </LayoutGroup>)}
        {anadir && !compacto ? anadir(tarjetas, alTerminar) : <Sumar tarjetas={tarjetas} compacto={compacto} conectar={conectar} alTerminar={alTerminar} />}
      </section>
    </MotionConfig>
  )
}

/** Mientras llegan las conexiones: la silueta de tres filas, para que la página no salte cuando lleguen. */
function Esperando({ compacto }: { compacto: boolean }) {
  return (
    <div role="status" aria-label="Mirando tus conexiones" className={cn('grid gap-2', !compacto && 'max-w-[720px]')}>
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-center gap-3 px-2.5 py-2">
          <Skeleton className="size-11 rounded-full bg-s2" />
          <div className="grid flex-1 gap-1.5"><Skeleton className="h-3.5 w-40 bg-s2" /><Skeleton className="h-3 w-64 max-w-full bg-s2" /></div>
        </div>))}
    </div>
  )
}

/** El panel con los datos de verdad: se recarga cuando un programa dice algo de tu plan, cuando cambia lo instalado y al volver a la ventana. */
export function Conexiones({ conectar, anadir, alCambiar, compacto = false }: { conectar?: Conectar; anadir?: Anadir; alCambiar?(): void; compacto?: boolean }) {
  const [tarjetas, setTarjetas] = useState<Tarjeta[] | null>(null)
  const [aciertos, setAciertos] = useState<DeUnProveedor[]>([])
  const [ahora, setAhora] = useState(() => Date.now())
  // las cuentas de con quién aciertas llegan con las conexiones, para que la fila no cambie de forma al pintarse; si no
  // llegan, las filas salen igual, sin ellas
  const cargar = useCallback(() => {
    void Promise.all([bridge.conexiones.lista(), bridge.taller.porProveedor().catch(() => [])])
      .then(([t, a]) => { setTarjetas(t); setAciertos(a); setAhora(Date.now()) }).catch(() => setTarjetas([]))
  }, [])
  useEffect(() => {
    cargar()
    const quitar = bridge.conexiones.onCambio(cargar)
    const alVolver = () => { if (!document.hidden) cargar() }
    document.addEventListener('visibilitychange', alVolver)
    addEventListener(EVENTO_MOTORES, cargar)
    // una vez por minuto y solo a la vista: lo justo para que «en 2 h 14 min» no mienta
    const reloj = setInterval(() => { if (!document.hidden) setAhora(Date.now()) }, 60_000)
    return () => { quitar(); document.removeEventListener('visibilitychange', alVolver); removeEventListener(EVENTO_MOTORES, cargar); clearInterval(reloj) }
  }, [cargar])
  const alTerminar = useCallback(() => { void bridge.conexiones.refrescar().then(cargar); alCambiar?.() }, [cargar, alCambiar])
  if (tarjetas === null) return <Esperando compacto={compacto} />
  if (!tarjetas.length) return compacto
    ? <p className="m-0 text-sm text-texto-3">Tus conexiones se ven en la app de escritorio.</p>
    : <Aviso tono="info" icono={KeyRound}>Tus conexiones se ven en la app de escritorio: allí viven tu suscripción y tus claves.</Aviso>
  return <PanelConexiones tarjetas={tarjetas} ahora={ahora} aciertos={aciertos} conectar={conectar} anadir={anadir} alTerminar={alTerminar} compacto={compacto} />
}
