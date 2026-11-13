// La puerta de Esme (P0-1, operador 9-nov; esquema https://example.invalid/doc, «Abres»): Inicio es una
// caja en el centro. Junto a ella, el proveedor y la carpeta; el programa que trabaja por debajo no se ve. Lo que pides
// empieza una conversación (una tarea del Taller: v1/conversaciones.ts) que se abre ahí mismo. Debajo, lo que te
// necesita, como bandeja. Las piezas son de librería (prompt-kit, shadcn): el aspecto lo pone el hilo de diseño.
import { ArrowUp, Check, ChevronDown, FolderOpen, FolderPlus, Route } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { MotorTaller, ResultadoEncargo } from '../lib/bridge'
import { nombreDeCarpeta } from '../lib/carpeta-de-trabajo'
import { cn } from '../lib/cn'
import { vocablo } from '../lib/vocabulario'
import { Button } from '../ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { PromptInput, PromptInputAction, PromptInputActions, PromptInputTextarea } from '../ui/prompt-kit/prompt-input'
import type { Asunto } from './asuntos'
import type { CarpetaDeTrabajo } from './Arranque'
import { IconoIA } from '../casa/TusIAs'
import { AUTOMATICO, motorDeEleccion, opcionesProveedor, proveedorGuardado, saludo, type OpcionProveedor } from './conversaciones'

const CLAVE_PROVEEDOR = 'esme.conversacion.proveedor'
const leerGuardado = (): string | null => { try { return localStorage.getItem(CLAVE_PROVEEDOR) } catch { return null } }
const guardar = (id: string) => { try { localStorage.setItem(CLAVE_PROVEEDOR, id) } catch { /* sin almacenamiento: se elige cada vez */ } }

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

export function Conversar({ motores, carpeta, bandeja, revisar, avisos, onEmpezar, onAbrir, ahora = Date.now() }: {
  motores: MotorTaller[]
  /** Dónde trabaja: sin ella (el laboratorio, el navegador) no hay chip de carpeta y trabaja en una nueva. */
  carpeta?: CarpetaDeTrabajo
  /** Lo que te necesita (un permiso, un fallo, algo para revisar): se abre en su conversación. */
  bandeja: Asunto[]
  /** De la bandeja, lo que es un resultado que espera tu revisión (no un permiso ni un fallo): va aparte, como en la barra. */
  revisar?: ReadonlySet<string>
  /** Lo que te necesita de fuera de las tareas (tus proyectos), debajo de la bandeja. */
  avisos?: React.ReactNode
  /** Empieza la conversación con el proveedor elegido (sin motor, decide el Taller). */
  onEmpezar(texto: string, motor?: string): Promise<ResultadoEncargo>
  /** Abre la conversación recién empezada (o una de la bandeja). */
  onAbrir(id: string): void
  ahora?: number
}) {
  const opciones = useMemo(() => opcionesProveedor(motores), [motores])
  const [elegido, setElegido] = useState(() => proveedorGuardado(leerGuardado(), opciones))
  // los motores llegan después de montar: lo recordado se valida otra vez cuando llegan
  useEffect(() => { setElegido((e) => proveedorGuardado(e === AUTOMATICO ? leerGuardado() : e, opciones)) }, [opciones])
  const [texto, setTexto] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const elegir = (id: string) => { setElegido(id); guardar(id) }

  const empezar = async () => {
    const x = texto.trim()
    if (!x || enviando) return
    setEnviando(true); setError(null)
    try {
      const r = await onEmpezar(x, motorDeEleccion(elegido))
      if (r.ok) { setTexto(''); onAbrir(r.id) } else setError(r.error || 'No se pudo empezar.')
    } finally { setEnviando(false) }
  }

  return (
    <section aria-label="Inicio" className="mx-auto flex min-h-full w-full max-w-[760px] flex-col justify-center gap-8 px-6 py-10 max-md:px-4">
      <h1 className="m-0 font-display text-[36px] leading-[1.1] font-normal tracking-[-0.015em] text-texto">
        {saludo(new Date(ahora))}<span className="block text-texto-3">¿Qué hacemos?</span>
      </h1>
      <div className="grid gap-2">
        <PromptInput value={texto} onValueChange={setTexto} onSubmit={() => void empezar()} isLoading={enviando} className="border-linea bg-s1 p-3 focus-within:border-acento">
          <PromptInputTextarea aria-label="Qué quieres que haga Esme" placeholder="Pide una respuesta, un plan o un cambio en tu carpeta…" className="min-h-[56px] text-[15px]" />
          <PromptInputActions className="justify-between pt-2">
            <div className="flex flex-wrap items-center gap-1">
              <ChipProveedor opciones={opciones} elegido={elegido} onElegir={elegir} />
              {carpeta && <ChipCarpeta carpeta={carpeta} />}
            </div>
            <PromptInputAction tooltip="Empezar">
              <Button type="button" size="icon-sm" className="rounded-full" onClick={() => void empezar()} disabled={!texto.trim() || enviando} aria-label="Empezar">
                <ArrowUp className="size-4" />
              </Button>
            </PromptInputAction>
          </PromptInputActions>
        </PromptInput>
        {error && <p role="alert" className="m-0 px-1 text-[13px] text-peligro">{error}</p>}
      </div>
      {([[vocablo('teNecesita'), bandeja.filter((a) => !revisar?.has(a.id))], [vocablo('paraRevisar'), bandeja.filter((a) => revisar?.has(a.id))]] as const).map(([titulo, lista]) => lista.length > 0 && (
        <section key={titulo} aria-label={titulo} className="grid gap-1">
          <h2 className="m-0 px-1 text-[12px] font-medium tracking-[0.08em] text-texto-3 uppercase">{titulo}</h2>
          {lista.slice(0, 5).map((a) => (
            <button key={a.id} type="button" onClick={() => onAbrir(a.id)} className="grid gap-0.5 rounded-3 px-3 py-2 text-left hover:bg-s1">
              <span className="truncate text-[14px] text-texto">{a.titulo}</span>
              <span className="truncate text-[12.5px] text-texto-3">{a.motivo}</span>
            </button>
          ))}
        </section>
      ))}
      {avisos}
    </section>
  )
}
