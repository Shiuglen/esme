// La puerta de Esme (P0-1, operador 9-nov; salto de estructura 13-nov): Inicio es la orden y la partitura. La orden: la caja,
// con la IA, la carpeta y el esfuerzo junto a ella, y debajo el plan que se dibuja mientras escribes (quién, cuánto tarda
// y cuesta, cómo se comprueba). Lo que pides empieza una conversación (una tarea del Taller) que se abre ahí mismo; con
// «Máximo», varias IAs a la vez, y la partitura enseña cómo compiten. La partitura (casa/Partitura.tsx): tus encargos en
// el tiempo, lo que te necesita arriba. Las piezas son de librería (prompt-kit, shadcn, Motion, torph).
import { ArrowUp, CalendarClock, Check, ChevronDown, FolderOpen, FolderPlus, History, Route, Target } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Episodio, Esfuerzo, MotorTaller, ResultadoEncargo, TareaTaller } from '../lib/bridge'
import { detalleDe, ultimaVezDe, type UltimaVez } from './ultima-vez'
import type { DeUnProveedor } from '../../main/taller/por-proveedor'
import { aciertosDeOpciones, mejorConOtra, type AciertoBreve } from './aciertos-caja'
import { DiezPuntos } from './DiezPuntos'
import { nombreDeCarpeta } from '../lib/carpeta-de-trabajo'
import { cn } from '../lib/cn'
import { Button } from '../ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { PromptInput, PromptInputAction, PromptInputActions, PromptInputTextarea } from '../ui/prompt-kit/prompt-input'
import type { Asunto } from './asuntos'
import type { CarpetaDeTrabajo } from './Arranque'
import { IconoIA } from '../casa/TusIAs'
import { Partitura } from '../casa/Partitura'
import { BandejaDecisiones } from '../casa/BandejaDecisiones'
import type { Accion, Decision } from '../casa/decisiones'
import { DialEsfuerzo, PlanEnVivo } from './PlanEnVivo'
import type { PlanMostrado, PreciosDeNiveles } from './plan-en-vivo'
import type { EleccionEsfuerzo } from '../../main/esfuerzo/niveles'
import type { Programa } from '../taller/cuando'
import { ProgramarCaja } from './ProgramarCaja'
import { esfuerzoProgramado, programaDePartida, vistaDePrograma } from './programar-caja'
import { AUTOMATICO, motorDeEleccion, opcionesProveedor, proveedorGuardado, saludo, type OpcionProveedor } from './conversaciones'

const CLAVE_PROVEEDOR = 'esme.conversacion.proveedor'
const leerGuardado = (): string | null => { try { return localStorage.getItem(CLAVE_PROVEEDOR) } catch { return null } }
const guardar = (id: string) => { try { localStorage.setItem(CLAVE_PROVEEDOR, id) } catch { /* sin almacenamiento: se elige cada vez */ } }
const CLAVE_ESFUERZO = 'esme.conversacion.esfuerzo'
const ESFUERZOS_VALIDOS: EleccionEsfuerzo[] = ['auto', 'rapido', 'normal', 'a-fondo', 'maximo']
// sin nada elegido, Auto: Esme elige por lo que aprendió de tus recibos (main/esfuerzo/auto.ts)
const leerEsfuerzo = (): EleccionEsfuerzo => { try { const x = localStorage.getItem(CLAVE_ESFUERZO); return ESFUERZOS_VALIDOS.includes(x as EleccionEsfuerzo) ? x as EleccionEsfuerzo : 'auto' } catch { return 'auto' } }
const guardarEsfuerzo = (e: EleccionEsfuerzo) => { try { localStorage.setItem(CLAVE_ESFUERZO, e) } catch { /* se elige cada vez */ } }

/** El plan de lo que vas a pedir, ya dicho en casillas; `plan`: su id, para que la tarea salga con este mismo plan. */
/** `nivel`: el esfuerzo con que se hizo el plan (con Auto, el que eligió); `precios`: lo que costaría con cada uno. */
export type PlanDeCaja = { mostrado: PlanMostrado; plan?: string; aviso?: string | null; nivel?: Esfuerzo; precios?: PreciosDeNiveles }
/** Desde cuántas letras merece la pena hacer el plan, y cuánto se espera a que dejes de escribir. */
const MIN_PLAN = 12, ESPERA_PLAN = 450

/** Lo que la caja pide programar: el texto, la IA elegida (sin ella, la que tenga sitio cada vez), cuándo y con qué esfuerzo. */
export type PedidoDeCaja = { texto: string; motor?: string; programa: Programa; esfuerzo: Esfuerzo }
/** `cuando`: lo que quedó programado, en una frase («cada 30 minutos»). */
export type ResultadoPrograma = { ok: true; cuando: string } | { ok: false; error: string }

const chip = 'h-7 gap-1 rounded-full px-2.5 text-[12.5px] font-normal text-texto-2 hover:text-texto'

/** El proveedor junto a la caja: «Automático» (tu suscripción primero) o uno de los tuyos. Nunca el nombre de un programa. */
/** El icono de lo que se elige: el del proveedor, o un camino para «Automático» (el Taller elige y, si se acaba, sigue otro). */
function IconoOpcion({ o, className }: { o: OpcionProveedor; className?: string }) {
  return o.proveedor ? <IconoIA id={o.proveedor} nombre={o.nombre ?? o.etiqueta} px={14} className={cn('shrink-0', className)} /> : <Route aria-hidden className={cn('size-3.5 shrink-0 opacity-70', className)} />
}

/** `aciertos`: con cuántas de tus tareas acierta cada una, por su id (v1/aciertos-caja.ts); `onAbrir`, para pedirlo al día
 *  justo cuando vas a elegir. */
export function ChipProveedor({ opciones, elegido, onElegir, aciertos = {}, onAbrir }: { opciones: OpcionProveedor[]; elegido: string; onElegir(id: string): void
  aciertos?: Record<string, AciertoBreve | null>; onAbrir?(): void }) {
  const actual = opciones.find((o) => o.id === elegido) ?? opciones[0]
  return (
    <DropdownMenu onOpenChange={(abierto) => { if (abierto) onAbrir?.() }}>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className={chip} aria-label={`Proveedor: ${actual.etiqueta}. Cambiar`}>
          <IconoOpcion o={actual} />{actual.etiqueta}<ChevronDown className="size-3.5 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuLabel className="text-[12px] font-normal text-texto-3">Con qué trabaja Esme</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={actual.id} onValueChange={onElegir}>
          {opciones.map((o) => (
            <DropdownMenuRadioItem key={o.id} value={o.id} className="items-start gap-2.5 py-2">
              <IconoOpcion o={o} className="mt-0.5" />
              <span className="grid gap-0.5"><span>{o.etiqueta}</span>{o.detalle && <span className="text-[12px] text-texto-3">{o.detalle}</span>}
                {aciertos[o.id] && <AciertoDeOpcion a={aciertos[o.id]!} />}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Bajo cada proveedor del menú: diez puntos (con tareas de sobra), cuántas salieron bien y lo que cuesta un acierto. */
function AciertoDeOpcion({ a }: { a: AciertoBreve }) {
  return (
    <span className="grid gap-0.5 pt-0.5 text-[12px] leading-snug text-texto-3">
      <span className="flex items-center gap-2 tabular-nums">{a.deCada10 !== null && <DiezPuntos llenos={a.deCada10} etiqueta={a.etiqueta} />}<span>{a.dicho}</span></span>
      {a.coste && <span className="tabular-nums">{a.coste}</span>}
    </span>
  )
}

/** La carpeta junto a la caja: sin carpeta (trabaja en una nueva) o la tuya, en una copia que aplicas o deshaces. */
export function ChipCarpeta({ carpeta }: { carpeta: CarpetaDeTrabajo }) {
  const nombre = carpeta.ruta ? nombreDeCarpeta(carpeta.ruta) : null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className={chip} aria-label={nombre ? `Carpeta: ${nombre}. Cambiar` : 'Sin carpeta. Elegir una'}>
          {nombre ? <FolderOpen className="size-3.5" /> : <FolderPlus className="size-3.5" />}{nombre ?? 'Sin carpeta'}<ChevronDown className="size-3.5 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuItem onSelect={carpeta.nueva} className="items-start py-2">
          <Check className={cn('mt-0.5 size-4', nombre && 'invisible')} />
          <span className="grid gap-0.5"><span>Sin carpeta</span><span className="text-[12px] text-texto-3">Lo que escriba queda en una carpeta nueva.</span></span>
        </DropdownMenuItem>
        {carpeta.ruta && (
          <DropdownMenuItem disabled className="items-start py-2 opacity-100">
            <Check className="mt-0.5 size-4" />
            <span className="grid gap-0.5"><span>{nombre}</span><span className="text-[12px] text-texto-3">En una copia: tu carpeta no cambia hasta que apliques.</span></span>
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={carpeta.elegir}><FolderOpen className="size-4" />{carpeta.ruta ? 'Elegir otra carpeta…' : 'Elegir una carpeta…'}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function Conversar({ motores, carpeta, bandeja, decisiones = [], onDecidir, tareas = [], avisos, planear, parecidas, aciertos, onEmpezar, onProgramar, dondeProgramado, onAbrir, onFuturos, mientras, ahora = Date.now() }: {
  motores: MotorTaller[]
  /** Dónde trabaja: sin ella (el laboratorio, el navegador) no hay chip de carpeta y trabaja en una nueva. */
  carpeta?: CarpetaDeTrabajo
  /** Lo que te necesita (un permiso, un fallo, algo para revisar): de aquí sale por qué, en su carril. */
  bandeja: Asunto[]
  /** Lo que te necesita, como decisiones que se toman aquí mismo y con teclado (casa/decisiones.ts). Con alguna, la casa
   *  abre por ellas en vez de por el saludo. */
  decisiones?: Decision[]
  onDecidir?(d: Decision, a: Exclude<Accion, { tipo: 'abrir' }>): Promise<string | null>
  /** «Mientras no estabas» (casa/MientrasNoEstabas.tsx): al volver, la casa abre por ello, antes que por lo que te necesita. */
  mientras?: React.ReactNode
  /** Las tareas, para la partitura. */
  tareas?: TareaTaller[]
  /** Abre la comparación de los futuros de un encargo (un carril de varias IAs a la vez). */
  onFuturos?(arena: string): void
  /** Lo que te necesita de fuera de las tareas (tus proyectos), debajo de la partitura. */
  avisos?: React.ReactNode
  /** El plan de lo que escribes, con la IA elegida y el esfuerzo. Sin él, la caja no enseña plan. */
  planear?(p: { texto: string; motor?: string; esfuerzo: EleccionEsfuerzo }): Promise<PlanDeCaja | null>
  /** Las tareas de antes que se parecen a lo que escribes (tu mente), para recordarte lo que enseñaron. Sin él, nada. */
  parecidas?(texto: string): Promise<Episodio[]>
  /** Con cuántas de tus tareas acierta cada proveedor (main/taller/por-proveedor.ts): se dice al elegir. Sin él, nada. */
  aciertos?(): Promise<DeUnProveedor[]>
  /** Empieza la conversación con el proveedor elegido (sin motor, decide el Taller), el esfuerzo y el plan que viste. */
  onEmpezar(texto: string, motor?: string, o?: { esfuerzo: Esfuerzo; plan?: string }): Promise<ResultadoEncargo>
  /** Deja lo escrito programado (una vez, cada día o cada cierto tiempo) en vez de empezarlo ahora. Sin él, la caja no
   *  ofrece programar. */
  onProgramar?(p: PedidoDeCaja): Promise<ResultadoPrograma>
  /** Dónde se ve lo programado (la sección de tareas de este oficio): lo recién programado ofrece ir allí. */
  dondeProgramado?: { nombre: string; ir(): void }
  /** Abre la conversación recién empezada (o un carril de la partitura). */
  onAbrir(id: string): void
  ahora?: number
}) {
  const opciones = useMemo(() => opcionesProveedor(motores), [motores])
  const [elegido, setElegido] = useState(() => proveedorGuardado(leerGuardado(), opciones))
  // los motores llegan después de montar: lo recordado se valida otra vez cuando llegan
  useEffect(() => { setElegido((e) => proveedorGuardado(e === AUTOMATICO ? leerGuardado() : e, opciones)) }, [opciones])
  const [texto, setTexto] = useState('')
  const [esfuerzo, setEsfuerzo] = useState<EleccionEsfuerzo>(leerEsfuerzo)
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // cuándo se hace: ahora (null) o programado; `hecho`, lo último que quedó programado, dicho bajo la caja
  const [programa, setPrograma] = useState<Programa | null>(null)
  const [hecho, setHecho] = useState<string | null>(null)
  const programando = !!programa && !!onProgramar
  const elegir = (id: string) => { setElegido(id); guardar(id) }
  const cambiarEsfuerzo = (e: EleccionEsfuerzo) => { setEsfuerzo(e); guardarEsfuerzo(e) }

  // lo programado lo hace una sola IA cada vez: su plan no es el de «Máximo» (varias a la vez)
  const esfuerzoDelPlan: EleccionEsfuerzo = programando && esfuerzo !== 'auto' ? esfuerzoProgramado(esfuerzo) : esfuerzo
  // el plan en vivo: cuando dejas de escribir (o cambias de IA o de esfuerzo), y solo el de lo último que pediste
  const [plan, setPlan] = useState<PlanDeCaja | null>(null)
  const [calculando, setCalculando] = useState(false)
  const turno = useRef(0)
  useEffect(() => {
    const x = texto.trim(), n = ++turno.current
    if (!planear || x.length < MIN_PLAN) { setPlan(null); setCalculando(false); return }
    setCalculando(true)
    const k = setTimeout(() => {
      void planear({ texto: x, ...(motorDeEleccion(elegido) ? { motor: motorDeEleccion(elegido)! } : {}), esfuerzo: esfuerzoDelPlan })
        .then((r) => { if (n === turno.current) { setPlan(r); setCalculando(false) } }, () => { if (n === turno.current) setCalculando(false) })
    }, ESPERA_PLAN)
    return () => clearTimeout(k)
  }, [texto, elegido, esfuerzoDelPlan, planear])

  // con quién aciertas, donde eliges: se pide al abrir la caja, al abrir el menú del proveedor y tras empezar algo
  const [deProveedores, setDeProveedores] = useState<DeUnProveedor[]>([])
  const pedirAciertos = () => { void aciertos?.().then(setDeProveedores, () => {}) }
  useEffect(() => { void aciertos?.().then(setDeProveedores, () => {}) }, [aciertos])
  const aciertosMenu = useMemo(() => aciertosDeOpciones(opciones, deProveedores), [opciones, deProveedores])
  const actual = opciones.find((o) => o.id === elegido)
  const otraMejor = useMemo(() => (actual ? mejorConOtra(actual, opciones, deProveedores) : null), [actual, opciones, deProveedores])

  // «La última vez le dijiste…»: lo que enseñó la tarea parecida, cuando dejas de escribir (v1/ultima-vez.ts)
  const [ultima, setUltima] = useState<UltimaVez | null>(null)
  const turnoUltima = useRef(0)
  useEffect(() => {
    const x = texto.trim(), n = ++turnoUltima.current
    if (!parecidas || x.length < MIN_PLAN) { setUltima(null); return }
    const k = setTimeout(() => {
      void parecidas(x).then((eps) => { if (n === turnoUltima.current) setUltima(ultimaVezDe(eps, Date.now())) }, () => { if (n === turnoUltima.current) setUltima(null) })
    }, ESPERA_PLAN)
    return () => clearTimeout(k)
  }, [texto, parecidas])

  // el nivel de verdad: con Auto, el que eligió para este encargo (sin plan todavía, Normal)
  const nivel: Esfuerzo = esfuerzo !== 'auto' ? esfuerzo : !calculando && plan?.nivel ? plan.nivel : plan?.precios?.auto ?? 'normal'
  // lo que de verdad se hará: programado, «Máximo» cuenta como «A fondo»
  const nivelHecho = programando ? esfuerzoProgramado(nivel) : nivel
  const programable = !programa || vistaDePrograma(programa, nivel, ahora).ok
  const empezar = async () => {
    const x = texto.trim()
    if (!x || enviando) return
    setEnviando(true); setError(null); setHecho(null)
    try {
      if (programa && onProgramar) {
        const r = await onProgramar({ texto: x, ...(motorDeEleccion(elegido) ? { motor: motorDeEleccion(elegido)! } : {}), programa, esfuerzo: nivel })
        if (r.ok) { setTexto(''); setPlan(null); setPrograma(null); setHecho(`Programado: ${r.cuando}.`) } else setError(r.error || 'No se pudo programar.')
        return
      }
      const r = await onEmpezar(x, motorDeEleccion(elegido), { esfuerzo: nivel, ...(plan?.plan && !calculando ? { plan: plan.plan } : {}) })
      if (r.ok) { setTexto(''); setPlan(null); pedirAciertos(); if (nivel !== 'maximo') onAbrir(r.id) } else setError(r.error || 'No se pudo empezar.')
    } finally { setEnviando(false) }
  }
  const motivos = useMemo(() => Object.fromEntries(bandeja.map((a) => [a.id, a.motivo])), [bandeja])
  const conPartitura = tareas.length > 0
  // la casa abre por lo que te necesita: con decisiones, ellas van arriba y el saludo se calla
  const decide = decisiones.length > 0 && !!onDecidir
  // y al volver, antes que nada, lo que pasó sin ti
  const arriba = decide || !!mientras

  return (
    <section aria-label="Inicio" className={cn('mx-auto flex min-h-full w-full max-w-[1120px] flex-col gap-12 px-8 py-10 max-md:px-4', !conPartitura && !arriba && 'justify-center')}>
      {arriba && (
        <div className="mx-auto -mb-4 grid w-full max-w-[760px] gap-4">
          {mientras}
          {decide && <BandejaDecisiones decisiones={decisiones} ahora={ahora} onDecidir={onDecidir!} onAbrir={onAbrir} />}
        </div>
      )}
      <div className="mx-auto grid w-full max-w-[760px] gap-6">
        {arriba ? <h1 className="sr-only">Inicio</h1> : (
          <h1 className="m-0 font-display text-[36px] leading-[1.1] font-normal tracking-[-0.015em] text-texto">
            {saludo(new Date(ahora))}<span className="block text-texto-3">¿Qué hacemos?</span>
          </h1>
        )}
        <div className="grid gap-2.5">
          <PromptInput value={texto} onValueChange={(v) => { setTexto(v); if (hecho) setHecho(null) }} onSubmit={() => void empezar()} isLoading={enviando} className="border-linea bg-s1 p-3 focus-within:border-acento">
            <PromptInputTextarea aria-label="Qué quieres que haga Esme" placeholder="Pide una respuesta, un plan o un cambio en tu carpeta…" className="min-h-[56px] text-[15px] text-texto caret-acento" />
            <PromptInputActions className="justify-between gap-2 pt-2">
              <div className="flex flex-wrap items-center gap-1">
                <ChipProveedor opciones={opciones} elegido={elegido} onElegir={elegir} aciertos={aciertosMenu} onAbrir={pedirAciertos} />
                {carpeta && <ChipCarpeta carpeta={carpeta} />}
                <DialEsfuerzo valor={esfuerzo} auto={esfuerzo === 'auto' ? plan?.precios?.auto ?? null : null} onCambiar={cambiarEsfuerzo} />
                {onProgramar && (
                  <Button type="button" variant="ghost" size="sm" aria-pressed={!!programa} title={programa ? 'Volver a hacerlo ahora' : 'Hacerlo más tarde, cada día o cada cierto tiempo'}
                    onClick={() => { setHecho(null); setError(null); setPrograma((p) => (p ? null : programaDePartida('una', ahora))) }} className={cn(chip, programa && 'bg-s2 text-texto')}>
                    <CalendarClock className="size-3.5" />Programar
                  </Button>
                )}
              </div>
              <PromptInputAction tooltip={programando ? 'Programar' : nivel === 'maximo' ? 'Lanzar varias a la vez' : 'Empezar'}>
                <Button type="button" size="icon-sm" className="rounded-full" onClick={() => void empezar()} disabled={!texto.trim() || enviando || !programable} aria-label={programando ? 'Programar' : 'Empezar'}>
                  {programando ? <CalendarClock className="size-4" /> : <ArrowUp className="size-4" />}
                </Button>
              </PromptInputAction>
            </PromptInputActions>
            {programando && <ProgramarCaja programa={programa!} onCambio={setPrograma} esfuerzo={nivel} ahora={ahora} />}
          </PromptInput>
          {otraMejor && plan && <MejorConOtra frase={otraMejor.frase} nombre={otraMejor.nombre} onUsar={() => elegir(otraMejor.id)} />}
          {ultima && <LaUltimaVez u={ultima} {...(tareas.some((t) => t.id === ultima.tarea) ? { onAbrir: () => onAbrir(ultima.tarea) } : {})} />}
          <PlanEnVivo plan={plan?.mostrado ?? null} calculando={calculando} aviso={plan?.aviso ?? null}
            {...(plan?.precios ? { precios: plan.precios } : {})} eleccion={esfuerzo} nivel={nivelHecho} onElegir={cambiarEsfuerzo} />
          {hecho && (
            <p role="status" className="m-0 flex flex-wrap items-baseline gap-x-2 px-1 text-[13px] text-texto-2">
              {hecho}
              {dondeProgramado && <button type="button" onClick={dondeProgramado.ir} className="text-acento underline-offset-2 hover:underline">Verlo en {dondeProgramado.nombre}</button>}
            </p>
          )}
          {error && <p role="alert" className="m-0 px-1 text-[13px] text-peligro">{error}</p>}
        </div>
      </div>
      {conPartitura && <Partitura tareas={tareas} ahora={ahora} motivos={motivos} onAbrir={onAbrir} {...(onFuturos ? { onFuturos } : {})} />}
      {avisos && <div className="mx-auto w-full max-w-[760px]">{avisos}</div>}
    </section>
  )
}

/** Elegiste una con la que aciertas claramente menos que con otra que tienes: las cuentas, y cambiar con un clic. */
function MejorConOtra({ frase, nombre, onUsar }: { frase: string; nombre: string; onUsar(): void }) {
  return (
    <p role="note" aria-label="Con quién aciertas" className="m-0 flex items-start gap-2 px-1 text-[13px] leading-[1.55] text-pretty text-texto-2">
      <Target aria-hidden className="mt-[3px] size-3.5 shrink-0 text-texto-3" strokeWidth={1.75} />
      <span>{frase} <button type="button" onClick={onUsar} className="text-acento underline-offset-4 hover:underline">Usar {nombre}</button></span>
    </p>
  )
}

/** «La última vez, en «Arreglar el login» (Claude, hace 3 días), le dijiste: «usa pnpm». La IA que lo haga lo sabrá.»
 *  El título abre aquella tarea si sigue en tu lista. */
function LaUltimaVez({ u, onAbrir }: { u: UltimaVez; onAbrir?: () => void }) {
  const titulo = `«${u.titulo}»`
  return (
    <p role="note" aria-label="La última vez" className="m-0 flex items-start gap-2 px-1 text-[13px] leading-[1.55] text-pretty text-texto-2">
      <History aria-hidden className="mt-[3px] size-3.5 shrink-0 text-texto-3" strokeWidth={1.75} />
      <span>
        La última vez, en {onAbrir ? <button type="button" onClick={onAbrir} className="text-texto underline-offset-4 hover:underline">{titulo}</button> : <span className="text-texto">{titulo}</span>}
        <span className="text-texto-3"> ({detalleDe(u)})</span>
        {u.dijiste ? <>, le dijiste: <span className="text-texto">«{u.dijiste}»</span>{u.mas ? <span className="text-texto-3"> (y {u.mas} {u.mas === 1 ? 'corrección' : 'correcciones'} más)</span> : null}.</>
          : <>: {(u.paso ?? '').charAt(0).toLowerCase()}{(u.paso ?? '').slice(1)}</>}
        {' '}La IA que lo haga lo sabrá.
      </span>
    </p>
  )
}
