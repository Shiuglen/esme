// La puerta de Esme (P0-1, operador 9-nov; salto de estructura 13-nov): Inicio es la orden y la partitura. La orden: la caja,
// con la IA, la carpeta y el esfuerzo junto a ella, y debajo el plan que se dibuja mientras escribes (quién, cuánto tarda
// y cuesta, cómo se comprueba). Lo que pides empieza una conversación (una tarea del Taller) que se abre ahí mismo; con
// «Máximo», varias IAs a la vez, y la partitura enseña cómo compiten. La partitura (casa/Partitura.tsx): tus encargos en
// el tiempo, lo que te necesita arriba. Las piezas son de librería (prompt-kit, shadcn, Motion, torph).
import { ArrowUp, Check, ChevronDown, FolderOpen, FolderPlus, Route } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Esfuerzo, MotorTaller, ResultadoEncargo, TareaTaller } from '../lib/bridge'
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
import { DialEsfuerzo, PlanEnVivo } from './PlanEnVivo'
import type { PlanMostrado } from './plan-en-vivo'
import { AUTOMATICO, motorDeEleccion, opcionesProveedor, proveedorGuardado, saludo, type OpcionProveedor } from './conversaciones'

const CLAVE_PROVEEDOR = 'esme.conversacion.proveedor'
const leerGuardado = (): string | null => { try { return localStorage.getItem(CLAVE_PROVEEDOR) } catch { return null } }
const guardar = (id: string) => { try { localStorage.setItem(CLAVE_PROVEEDOR, id) } catch { /* sin almacenamiento: se elige cada vez */ } }
const CLAVE_ESFUERZO = 'esme.conversacion.esfuerzo'
const ESFUERZOS_VALIDOS: Esfuerzo[] = ['rapido', 'normal', 'a-fondo', 'maximo']
const leerEsfuerzo = (): Esfuerzo => { try { const x = localStorage.getItem(CLAVE_ESFUERZO); return ESFUERZOS_VALIDOS.includes(x as Esfuerzo) ? x as Esfuerzo : 'normal' } catch { return 'normal' } }
const guardarEsfuerzo = (e: Esfuerzo) => { try { localStorage.setItem(CLAVE_ESFUERZO, e) } catch { /* se elige cada vez */ } }

/** El plan de lo que vas a pedir, ya dicho en casillas; `plan`: su id, para que la tarea salga con este mismo plan. */
export type PlanDeCaja = { mostrado: PlanMostrado; plan?: string; aviso?: string | null }
/** Desde cuántas letras merece la pena hacer el plan, y cuánto se espera a que dejes de escribir. */
const MIN_PLAN = 12, ESPERA_PLAN = 450

const chip = 'h-7 gap-1 rounded-full px-2.5 text-[12.5px] font-normal text-texto-2 hover:text-texto'

/** El proveedor junto a la caja: «Automático» (tu suscripción primero) o uno de los tuyos. Nunca el nombre de un programa. */
/** El icono de lo que se elige: el del proveedor, o un camino para «Automático» (el Taller elige y, si se acaba, sigue otro). */
function IconoOpcion({ o, className }: { o: OpcionProveedor; className?: string }) {
  return o.proveedor ? <IconoIA id={o.proveedor} nombre={o.nombre ?? o.etiqueta} px={14} className={cn('shrink-0', className)} /> : <Route aria-hidden className={cn('size-3.5 shrink-0 opacity-70', className)} />
}

export function ChipProveedor({ opciones, elegido, onElegir }: { opciones: OpcionProveedor[]; elegido: string; onElegir(id: string): void }) {
  const actual = opciones.find((o) => o.id === elegido) ?? opciones[0]
  return (
    <DropdownMenu>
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
              <span className="grid gap-0.5"><span>{o.etiqueta}</span>{o.detalle && <span className="text-[12px] text-texto-3">{o.detalle}</span>}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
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

export function Conversar({ motores, carpeta, bandeja, tareas = [], avisos, planear, onEmpezar, onAbrir, ahora = Date.now() }: {
  motores: MotorTaller[]
  /** Dónde trabaja: sin ella (el laboratorio, el navegador) no hay chip de carpeta y trabaja en una nueva. */
  carpeta?: CarpetaDeTrabajo
  /** Lo que te necesita (un permiso, un fallo, algo para revisar): de aquí sale por qué, en su carril. */
  bandeja: Asunto[]
  /** Las tareas, para la partitura. */
  tareas?: TareaTaller[]
  /** Lo que te necesita de fuera de las tareas (tus proyectos), debajo de la partitura. */
  avisos?: React.ReactNode
  /** El plan de lo que escribes, con la IA elegida y el esfuerzo. Sin él, la caja no enseña plan. */
  planear?(p: { texto: string; motor?: string; esfuerzo: Esfuerzo }): Promise<PlanDeCaja | null>
  /** Empieza la conversación con el proveedor elegido (sin motor, decide el Taller), el esfuerzo y el plan que viste. */
  onEmpezar(texto: string, motor?: string, o?: { esfuerzo: Esfuerzo; plan?: string }): Promise<ResultadoEncargo>
  /** Abre la conversación recién empezada (o un carril de la partitura). */
  onAbrir(id: string): void
  ahora?: number
}) {
  const opciones = useMemo(() => opcionesProveedor(motores), [motores])
  const [elegido, setElegido] = useState(() => proveedorGuardado(leerGuardado(), opciones))
  // los motores llegan después de montar: lo recordado se valida otra vez cuando llegan
  useEffect(() => { setElegido((e) => proveedorGuardado(e === AUTOMATICO ? leerGuardado() : e, opciones)) }, [opciones])
  const [texto, setTexto] = useState('')
  const [esfuerzo, setEsfuerzo] = useState<Esfuerzo>(leerEsfuerzo)
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const elegir = (id: string) => { setElegido(id); guardar(id) }
  const cambiarEsfuerzo = (e: Esfuerzo) => { setEsfuerzo(e); guardarEsfuerzo(e) }

  // el plan en vivo: cuando dejas de escribir (o cambias de IA o de esfuerzo), y solo el de lo último que pediste
  const [plan, setPlan] = useState<PlanDeCaja | null>(null)
  const [calculando, setCalculando] = useState(false)
  const turno = useRef(0)
  useEffect(() => {
    const x = texto.trim(), n = ++turno.current
    if (!planear || x.length < MIN_PLAN) { setPlan(null); setCalculando(false); return }
    setCalculando(true)
    const k = setTimeout(() => {
      void planear({ texto: x, ...(motorDeEleccion(elegido) ? { motor: motorDeEleccion(elegido)! } : {}), esfuerzo })
        .then((r) => { if (n === turno.current) { setPlan(r); setCalculando(false) } }, () => { if (n === turno.current) setCalculando(false) })
    }, ESPERA_PLAN)
    return () => clearTimeout(k)
  }, [texto, elegido, esfuerzo, planear])

  const empezar = async () => {
    const x = texto.trim()
    if (!x || enviando) return
    setEnviando(true); setError(null)
    try {
      const r = await onEmpezar(x, motorDeEleccion(elegido), { esfuerzo, ...(plan?.plan && !calculando ? { plan: plan.plan } : {}) })
      if (r.ok) { setTexto(''); setPlan(null); if (esfuerzo !== 'maximo') onAbrir(r.id) } else setError(r.error || 'No se pudo empezar.')
    } finally { setEnviando(false) }
  }
  const motivos = useMemo(() => Object.fromEntries(bandeja.map((a) => [a.id, a.motivo])), [bandeja])
  const conPartitura = tareas.length > 0

  return (
    <section aria-label="Inicio" className={cn('mx-auto flex min-h-full w-full max-w-[1120px] flex-col gap-12 px-8 py-10 max-md:px-4', !conPartitura && 'justify-center')}>
      <div className="mx-auto grid w-full max-w-[760px] gap-6">
        <h1 className="m-0 font-display text-[36px] leading-[1.1] font-normal tracking-[-0.015em] text-texto">
          {saludo(new Date(ahora))}<span className="block text-texto-3">¿Qué hacemos?</span>
        </h1>
        <div className="grid gap-2.5">
          <PromptInput value={texto} onValueChange={setTexto} onSubmit={() => void empezar()} isLoading={enviando} className="border-linea bg-s1 p-3 focus-within:border-acento">
            <PromptInputTextarea aria-label="Qué quieres que haga Esme" placeholder="Pide una respuesta, un plan o un cambio en tu carpeta…" className="min-h-[56px] text-[15px] text-texto caret-acento" />
            <PromptInputActions className="justify-between gap-2 pt-2">
              <div className="flex flex-wrap items-center gap-1">
                <ChipProveedor opciones={opciones} elegido={elegido} onElegir={elegir} />
                {carpeta && <ChipCarpeta carpeta={carpeta} />}
                <DialEsfuerzo valor={esfuerzo} onCambiar={cambiarEsfuerzo} />
              </div>
              <PromptInputAction tooltip={esfuerzo === 'maximo' ? 'Lanzar varias a la vez' : 'Empezar'}>
                <Button type="button" size="icon-sm" className="rounded-full" onClick={() => void empezar()} disabled={!texto.trim() || enviando} aria-label="Empezar">
                  <ArrowUp className="size-4" />
                </Button>
              </PromptInputAction>
            </PromptInputActions>
          </PromptInput>
          <PlanEnVivo plan={plan?.mostrado ?? null} calculando={calculando} aviso={plan?.aviso ?? null} />
          {error && <p role="alert" className="m-0 px-1 text-[13px] text-peligro">{error}</p>}
        </div>
      </div>
      {conPartitura && <Partitura tareas={tareas} ahora={ahora} motivos={motivos} onAbrir={onAbrir} />}
      {avisos && <div className="mx-auto w-full max-w-[760px]">{avisos}</div>}
    </section>
  )
}
