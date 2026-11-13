// Añadir una IA, debajo de «Tus conexiones»: lo que vive en este ordenador (Ollama, LM Studio, llama.cpp… encontrados
// solos) y un buscador de todas las IAs que Esme sabe usar: tus suscripciones, las claves de siempre, los 224 proveedores
// del catálogo de models.dev y tu propia dirección (la pasarela de tu empresa, un vLLM en otra máquina). Se elige una y
// se conecta ahí mismo, sin cambiar de página. Lo calcula `anadir-ia.ts`; aquí solo se pinta.
//
// Hecho con piezas de librería: la lista con buscador es el `Command` de shadcn/ui (cmdk), las filas su `Item`, los campos
// su `Input` y su `Label`, el interruptor su `Switch` (Radix), el botón que cuenta lo que pasa es `BotonEstado` y el paso
// de la lista al formulario lo hace Motion. Los iconos de marca son de @lobehub/icons-static-svg. En reposo nada se mueve.
import { ArrowLeft, ArrowUpRight, Check, Globe, KeyRound, RefreshCw, Server, TriangleAlert } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { Tarjeta } from '../../main/conexiones/componer'
import type { Deteccion } from '../../main/enchufe/detectar'
import type { VistaConexion } from '../../main/enchufe/servicio'
import { bridge, EVENTO_MOTORES } from '../lib/bridge'
import { cn } from '../lib/cn'
import { IconoProveedor } from '../marca/IconoProveedor'
import { BotonEstado, type EstadoBoton } from '../ui/boton-estado'
import { Button } from '../ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '../ui/command'
import { Input } from '../ui/input'
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '../ui/item'
import { Label } from '../ui/label'
import { Switch } from '../ui/switch'
import { cuantas, datosDichos, delCatalogo, destacadas, detalleDe, dondeDicho, enEsteOrdenador, esDireccion, estadoLocal, filtroIA } from './anadir-ia'
import { ConectarTarjeta, Opcion, type Conectar } from './Conexiones'
import { porConectar } from './conexiones-orden'

const ENTRA = { initial: { opacity: 0, y: 6 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, y: -4 }, transition: { duration: 0.16, ease: 'easeOut' } } as const
const FILA = 'cursor-pointer gap-2.5 rounded-2 px-2 py-1.5 hover:bg-s2! data-[selected=true]:bg-s2 data-[selected=true]:text-texto'
const GRUPO = '[&_[cmdk-group-heading]]:text-texto-3'

/** Lo del enchufe, con su recarga: al conectar algo (en cualquier sitio) y al volver a la ventana. */
export function useEnchufe(): { vistas: VistaConexion[] | null; recargar(): void } {
  const [vistas, setVistas] = useState<VistaConexion[] | null>(null)
  const recargar = useCallback(() => { void bridge.enchufe.lista().then(setVistas).catch(() => setVistas([])) }, [])
  useEffect(() => {
    recargar()
    addEventListener(EVENTO_MOTORES, recargar)
    const alVolver = () => { if (!document.hidden) recargar() }
    document.addEventListener('visibilitychange', alVolver)
    return () => { removeEventListener(EVENTO_MOTORES, recargar); document.removeEventListener('visibilitychange', alVolver) }
  }, [recargar])
  return { vistas, recargar }
}

/** El icono de una conexión del enchufe en su losa redonda, como las de «Tus conexiones». */
function LosaDe({ v, px = 34, icono = 18 }: { v: Pick<VistaConexion, 'id' | 'nombre' | 'servidor' | 'origen'>; px?: number; icono?: number }) {
  const marca = v.servidor && v.servidor !== 'otro' ? v.servidor.replace('.', '') : v.id
  return (
    <span className="grid shrink-0 place-items-center rounded-full bg-s2" style={{ width: px, height: px }}>
      {v.origen === 'propia' ? <Server className="text-texto-2" style={{ width: icono * 0.85, height: icono * 0.85 }} strokeWidth={1.75} aria-hidden /> : <IconoProveedor de={marca} nombre={v.nombre} px={icono} />}
    </span>
  )
}

// ── En este ordenador ──

/** Lo que vive en tu máquina y tus direcciones: si está encendido, cuántos modelos sirve y si Esme puede elegirlo sola. */
export function EnEsteOrdenador({ vistas, recargar }: { vistas: readonly VistaConexion[]; recargar(): void }) {
  const titulo = useId()
  const [buscando, setBuscando] = useState(false)
  const { locales, direcciones } = useMemo(() => enEsteOrdenador(vistas), [vistas])
  const buscar = () => { setBuscando(true); void bridge.enchufe.locales(true).finally(() => { setBuscando(false); recargar() }) }
  const encendidos = locales.filter((v) => v.viva).length
  return (
    <section aria-labelledby={titulo} className="grid gap-1.5">
      <div className="flex items-center justify-between gap-3 px-1">
        <h4 id={titulo} className="m-0 flex items-baseline gap-1.5 text-[12.5px] font-medium text-texto-2">En este ordenador{encendidos > 0 && <span className="font-normal tabular-nums text-texto-3">{encendidos}</span>}</h4>
        <Button type="button" variant="ghost" size="sm" onClick={buscar} disabled={buscando} className="h-7 gap-1.5 px-2 text-[12px] text-texto-3 hover:text-texto">
          <RefreshCw className={cn('size-3.5', buscando && 'animate-spin')} aria-hidden />{buscando ? 'Buscando…' : 'Buscar otra vez'}
        </Button>
      </div>
      <ItemGroup className="gap-0.5 rounded-3 border border-linea bg-s1/50 p-1">
        {locales.length === 0 && (
          <p className="m-0 px-3 py-3 text-[13px] text-pretty text-texto-3">Nada encendido ahora. Si usas Ollama, LM Studio, llama.cpp o vLLM, ábrelo y Esme lo encuentra solo. Nada sale de tu ordenador.</p>)}
        {locales.map((v) => <FilaLocal key={v.id} v={v} recargar={recargar} />)}
        {direcciones.length > 0 && <p className="m-0 px-2.5 pt-2.5 pb-1 text-[12px] font-medium text-texto-3">Tus direcciones</p>}
        {direcciones.map((v) => <FilaLocal key={v.id} v={v} recargar={recargar} />)}
      </ItemGroup>
      {locales.length + direcciones.length > 0 && <p className="m-0 px-1 text-[12px] text-pretty text-texto-3">Con el interruptor encendido, Esme puede elegirla sola cuando le pides algo; apagado, solo trabaja cuando la eliges tú.</p>}
    </section>
  )
}

/** «Ollama (local)» ya está en «En este ordenador»: sobra el paréntesis. */
const sinLocal = (n: string) => n.replace(/\s*\(local[^)]*\)\s*$/i, '')

function FilaLocal({ v, recargar }: { v: VistaConexion; recargar(): void }) {
  const [cambiando, setCambiando] = useState(false)
  const elegir = (si: boolean) => {
    setCambiando(true)
    void bridge.enchufe.automatica(v.id, si).then((r) => { if (!r.ok) toast.error(r.error) }).finally(() => { setCambiando(false); recargar() })
  }
  const quitar = () => void bridge.enchufe.quitar(v.id).then((r) => { if (r.ok) { toast(`${v.nombre} ya no está en Esme`); recargar() } else toast.error(r.error) })
  const apagado = v.local && !v.viva
  return (
    <Item size="sm" role="listitem" className="flex-nowrap gap-3 rounded-2 px-2.5 py-2">
      <ItemMedia className="relative">
        <LosaDe v={v} />
        {/* encendido o no, también con forma: el punto lleno es que contesta */}
        <span aria-hidden className={cn('absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-s1', apagado ? 'border border-linea-fuerte bg-s1' : 'bg-acento')} />
      </ItemMedia>
      <ItemContent className="min-w-0 gap-0.5">
        <ItemTitle className="w-auto max-w-full text-[14px] text-texto"><span className="truncate">{sinLocal(v.nombre)}</span></ItemTitle>
        <ItemDescription className="truncate text-[12.5px] text-texto-3">{estadoLocal(v)}<span className="text-texto-3/70"> en {dondeDicho(v.baseURL)}</span></ItemDescription>
      </ItemContent>
      <ItemActions className="gap-2.5">
        {v.origen === 'propia' && <Button type="button" variant="ghost" size="sm" onClick={quitar} className="h-7 px-2 text-[12px] text-texto-3 hover:text-texto">Quitar</Button>}
        <Switch checked={v.automatica} disabled={!v.conectada || cambiando} onCheckedChange={elegir}
          aria-label={`Que Esme elija ${sinLocal(v.nombre)} sola cuando le pidas algo`} />
      </ItemActions>
    </Item>
  )
}

// ── El buscador ──

type Elegida = { tipo: 'tarjeta'; id: string } | { tipo: 'enchufe'; id: string } | { tipo: 'direccion'; url: string }

/** Todas las IAs que se pueden añadir, en una lista con buscador; al elegir una, su formulario ahí mismo. */
export function AnadirIA({ tarjetas, vistas, conectar, alTerminar }: { tarjetas: readonly Tarjeta[]; vistas: readonly VistaConexion[]; conectar?: Conectar; alTerminar(): void }) {
  const titulo = useId()
  const [q, setQ] = useState('')
  const [elegida, setElegida] = useState<Elegida | null>(null)
  const [todas, setTodas] = useState(false)
  // nada marcado hasta que alguien entra en la lista: cmdk marca solo el primero y lo trae a la vista, y eso movía la página
  const lista = useRef<HTMLDivElement>(null)
  const [marcada, setMarcada] = useState('')
  const p = useMemo(() => porConectar(tarjetas), [tarjetas])
  const cat = useMemo(() => delCatalogo(vistas, tarjetas), [vistas, tarjetas])
  const total = useMemo(() => cuantas(vistas, tarjetas), [vistas, tarjetas])
  const buscando = q.trim().length > 0
  const direccion = esDireccion(q)
  const delCat = buscando || todas ? cat.conectables : destacadas(cat.conectables)
  const quedan = cat.conectables.length - delCat.length

  // lo elegido deja de faltar en cuanto se conecta: entonces vuelve la lista sola
  const t = elegida?.tipo === 'tarjeta' ? tarjetas.find((x) => x.id === elegida.id && !x.conectada) ?? null : null
  const v = elegida?.tipo === 'enchufe' ? vistas.find((x) => x.id === elegida.id && !x.conectada) ?? null : null
  const volver = () => setElegida(null)
  const hecho = () => { setElegida(null); setQ(''); alTerminar() }
  const abierta = t || v || elegida?.tipo === 'direccion'

  return (
    <section aria-labelledby={titulo} className="grid gap-1.5">
      <div className="flex items-baseline justify-between gap-3 px-1">
        <h4 id={titulo} className="m-0 text-[12.5px] font-medium text-texto-2">{tarjetas.some((x) => x.conectada) ? 'Añade otra IA' : 'Elige por dónde empezar'}</h4>
        {total.ias > 0 && <span className="text-[12px] text-texto-3 tabular-nums">{total.ias.toLocaleString('es-ES')} IAs, {total.modelos.toLocaleString('es-ES')} modelos</span>}
      </div>
      <AnimatePresence mode="wait" initial={false}>
        {abierta ? (
          <motion.div key="conectar" {...ENTRA}>
            {t && <ConectarTarjeta t={t} volver={volver} conectar={conectar} alTerminar={hecho} />}
            {v && <ConectarDelCatalogo v={v} volver={volver} alTerminar={hecho} />}
            {elegida?.tipo === 'direccion' && <ConectarDireccion url={elegida.url} volver={volver} alTerminar={hecho} />}
          </motion.div>
        ) : (
          <motion.div key="lista" {...ENTRA}>
            <Command ref={lista} label="Todas las IAs que puedes añadir" filter={filtroIA}
              value={marcada} onValueChange={(x) => { if (lista.current?.matches(':focus-within, :hover')) setMarcada(x) }}
              onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setMarcada('') }}
              onPointerLeave={(e) => { if (!e.currentTarget.matches(':focus-within')) setMarcada('') }}
              className="h-auto rounded-3 border border-linea bg-s1/50 [&_[data-slot=command-input-wrapper]]:border-linea">
              <CommandInput value={q} onValueChange={setQ} placeholder={`Busca entre ${total.ias || 'todas las'} IAs o pega la dirección de la tuya`} aria-label="Busca una IA o pega una dirección" className="text-texto" />
              {/* la lista corta se ve entera (un scroll dentro de otro atrapa la rueda); buscando o con todas, con su tope */}
              <CommandList className={buscando || todas ? 'max-h-[min(560px,65vh)]' : 'max-h-none'}>
                <CommandEmpty className="px-3 py-5 text-center text-[13px] text-pretty text-texto-3">Ninguna con ese nombre. Si tiene una dirección que hable como OpenAI, Anthropic, Gemini u Ollama, pégala aquí.</CommandEmpty>
                {direccion && (
                  <CommandGroup heading="Tu dirección" className={GRUPO}>
                    <CommandItem forceMount value={`direccion ${direccion}`} onSelect={() => setElegida({ tipo: 'direccion', url: direccion })} className={FILA}>
                      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-s2"><Globe className="size-3.5 text-texto-2" aria-hidden /></span>
                      <span className="min-w-0 truncate text-[13.5px] text-texto">Conectar <span className="font-mono text-[12.5px]">{dondeDicho(direccion)}</span></span>
                      <span className="ml-auto truncate pl-3 text-[12px] text-texto-3">Esme averigua cómo habla</span>
                    </CommandItem>
                  </CommandGroup>)}
                {p.conPlan.length > 0 && (
                  <CommandGroup heading="Con lo que ya pagas" className={GRUPO}>
                    {p.conPlan.map((x) => <Opcion key={x.id} t={x} alElegir={(id) => setElegida({ tipo: 'tarjeta', id })} />)}
                  </CommandGroup>)}
                {(p.conClave.length > 0 || delCat.length > 0) && (
                  <CommandGroup heading="Con tu clave" className={GRUPO}>
                    {p.conClave.map((x) => <Opcion key={x.id} t={x} alElegir={(id) => setElegida({ tipo: 'tarjeta', id })} />)}
                    {delCat.map((x) => (
                      <CommandItem key={x.id} value={`${x.nombre} ${x.id}`} onSelect={() => setElegida({ tipo: 'enchufe', id: x.id })} className={FILA}>
                        <LosaDe v={x} px={28} icono={16} />
                        <span className="truncate text-[13.5px] text-texto">{x.nombre}</span>
                        <span className="ml-auto shrink-0 pl-3 text-[12px] text-texto-3 tabular-nums">{detalleDe(x)}</span>
                      </CommandItem>))}
                    {!buscando && !todas && quedan > 0 && (
                      <CommandItem value="ver todas las demás" onSelect={() => setTodas(true)} className="cursor-pointer justify-center rounded-2 py-2 text-[12.5px] text-texto-2 hover:bg-s2! data-[selected=true]:bg-s2 data-[selected=true]:text-texto">
                        Ver las {quedan} que faltan, o escribe su nombre
                      </CommandItem>)}
                  </CommandGroup>)}
                {buscando && (p.todaviaNo.length > 0 || cat.todaviaNo.length > 0) && (
                  <CommandGroup heading="Todavía no se puede" className={GRUPO}>
                    {[...p.todaviaNo.map((x) => ({ id: x.id, nombre: x.nombre, motivo: x.puertas.find((y) => y.estado !== 'abierta')?.dice ?? 'Su proveedor no deja conectarla desde otra app.', icono: <IconoProveedor de={x.id} nombre={x.nombre} px={16} /> })),
                      ...cat.todaviaNo.map((x) => ({ id: x.id, nombre: x.nombre, motivo: detalleDe(x), icono: <IconoProveedor de={x.id} nombre={x.nombre} px={16} /> }))].map((x) => (
                      <CommandItem key={x.id} disabled value={`${x.nombre} ${x.id}`} className="gap-2.5 rounded-2 px-2 py-1.5 data-[disabled=true]:opacity-100">
                        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-s2 opacity-60">{x.icono}</span>
                        <span className="truncate text-[13.5px] text-texto-3">{x.nombre}</span>
                        <span className="ml-auto min-w-0 truncate pl-3 text-[12px] text-texto-3" title={x.motivo}>{x.motivo}</span>
                      </CommandItem>))}
                  </CommandGroup>)}
              </CommandList>
            </Command>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  )
}

/** La cabecera de un formulario de conectar: volver, quién es y lo que hay que saber de ella. */
function Cabecera({ volver, losa, nombre, sub }: { volver(): void; losa: React.ReactNode; nombre: string; sub?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2.5">
      <Button type="button" variant="ghost" size="icon-sm" aria-label="Volver a la lista" onClick={volver} className="-ml-1 text-texto-2"><ArrowLeft /></Button>
      {losa}
      <div className="grid min-w-0 gap-0.5">
        <h4 className="m-0 truncate text-[14.5px] font-medium text-texto">{nombre}</h4>
        {sub && <span className="truncate text-[12.5px] text-texto-3">{sub}</span>}
      </div>
    </div>
  )
}

/** Lo que dijo el proveedor al conectar o al mirar, con su icono además del color: bien, un paso que falta (sin
 *  alarma: pedir una clave no es un fallo) o algo que salió mal. */
function Respuesta({ tono, texto }: { tono: 'bien' | 'paso' | 'mal'; texto: string }) {
  const Icono = tono === 'bien' ? Check : tono === 'paso' ? KeyRound : TriangleAlert
  return (
    <p role={tono === 'mal' ? 'alert' : 'status'} className={cn('m-0 flex items-start gap-1.5 text-[12.5px] leading-snug text-pretty', tono === 'mal' ? 'text-peligro' : 'text-texto-2')}>
      <Icono className={cn('mt-0.5 size-3.5 shrink-0', tono === 'bien' && 'text-acento', tono === 'paso' && 'text-texto-3')} strokeWidth={2.25} aria-hidden />{texto}
    </p>
  )
}

/** Conectar un proveedor del catálogo: su clave (si la pide), los datos de su dirección y dónde se saca la clave. */
function ConectarDelCatalogo({ v, volver, alTerminar }: { v: VistaConexion; volver(): void; alTerminar(): void }) {
  const id = useId()
  const [clave, setClave] = useState('')
  const [campos, setCampos] = useState<Record<string, string>>(() => ({ ...v.tusCampos }))
  const [estado, setEstado] = useState<EstadoBoton>('reposo')
  const [error, setError] = useState<string | null>(null)
  const pideClave = v.clave !== 'no'
  const falta = (v.clave === 'necesaria' && !clave.trim()) || v.campos.some((c) => !campos[c.variable]?.trim())
  const enviar = async (e: React.FormEvent) => {
    e.preventDefault()
    if (falta || estado === 'pendiente') return
    setEstado('pendiente'); setError(null)
    const r = await bridge.enchufe.conectar({ id: v.id, ...(clave.trim() ? { clave: clave.trim() } : {}), ...(v.campos.length ? { campos } : {}) })
    if (!r.ok) { setEstado('reposo'); setError(r.error); return }
    setEstado('hecho'); toast(`${v.nombre} conectada`, { description: r.detalle })
    setTimeout(alTerminar, 600)
  }
  return (
    <form onSubmit={enviar} className="grid gap-3.5 rounded-3 border border-linea bg-s1/50 p-3">
      <Cabecera volver={volver} losa={<LosaDe v={v} />} nombre={v.nombre} sub={detalleDe(v)} />
      <div className="grid gap-3 pl-[42px]">
        {pideClave && (
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-clave`} className="text-[12.5px] font-medium text-texto-2">Tu clave de {v.nombre}{v.clave === 'opcional' && <span className="font-normal text-texto-3"> (si la pide)</span>}</Label>
            <Input id={`${id}-clave`} type="password" autoComplete="off" spellCheck={false} value={clave} onChange={(e) => setClave(e.target.value)} placeholder="Pégala aquí" className="h-9 border-linea bg-fondo/60 font-mono text-[13px] placeholder:font-sans" autoFocus />
          </div>)}
        {v.campos.map((c) => (
          <div key={c.variable} className="grid gap-1.5">
            <Label htmlFor={`${id}-${c.variable}`} className="text-[12.5px] font-medium text-texto-2">{c.etiqueta}</Label>
            <Input id={`${id}-${c.variable}`} autoComplete="off" spellCheck={false} value={campos[c.variable] ?? ''} onChange={(e) => setCampos((x) => ({ ...x, [c.variable]: e.target.value }))} className="h-9 border-linea bg-fondo/60 text-[13px]" />
          </div>))}
        {error && <Respuesta tono="mal" texto={error} />}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <BotonEstado type="submit" estado={estado} disabled={falta} textos={{ reposo: 'Conectar', pendiente: 'Comprobando', hecho: 'Conectada' }} />
          {v.donde && <a href={v.donde} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-[12.5px] text-texto-3 hover:text-texto">{pideClave ? 'Conseguir una clave' : 'Su página'}<ArrowUpRight className="size-3.5" aria-hidden /></a>}
        </div>
        <p className="m-0 text-[12px] text-pretty text-texto-3">{datosDichos(v)} Tu clave va a tu llavero y no sale de este ordenador más que hacia {v.nombre}.</p>
      </div>
    </form>
  )
}

const NOMBRE_DIALECTO: Record<string, string> = { 'openai-compatible': 'OpenAI', openai: 'OpenAI', anthropic: 'Anthropic', google: 'Gemini', ollama: 'Ollama' }
const SERVIDOR: Record<string, string> = { ollama: 'Ollama', lmstudio: 'LM Studio', 'llama.cpp': 'llama.cpp', vllm: 'vLLM', litellm: 'LiteLLM', jan: 'Jan', koboldcpp: 'KoboldCpp', 'text-generation-webui': 'text-generation-webui', sglang: 'SGLang', 'docker-model-runner': 'Docker Model Runner', gpt4all: 'GPT4All' }

/** El nombre que se le propone a una dirección: el de su servidor si se sabe, si no, su máquina. */
const nombrePropuesto = (url: string, d: Deteccion | null): string => (d?.ok && d.servidor && SERVIDOR[d.servidor]) || (() => { try { return new URL(url).hostname } catch { return url } })()

/** Conectar tu dirección: Esme mira cómo habla y qué modelos tiene; si pide una clave, te la pide. Nada se gasta. */
function ConectarDireccion({ url, volver, alTerminar }: { url: string; volver(): void; alTerminar(): void }) {
  const id = useId()
  const [d, setD] = useState<Deteccion | null>(null)
  const [mirando, setMirando] = useState(true)
  const [clave, setClave] = useState('')
  const [nombre, setNombre] = useState('')
  const [estado, setEstado] = useState<EstadoBoton>('reposo')
  const [error, setError] = useState<string | null>(null)
  const mirar = useCallback((conClave?: string) => {
    setMirando(true); setError(null)
    void bridge.enchufe.detectar(url, conClave).then((r) => { setD(r); setNombre((n) => n || nombrePropuesto(url, r)) }).finally(() => setMirando(false))
  }, [url])
  useEffect(() => { mirar() }, [mirar])
  const pide = d && !d.ok && (d.motivo === 'pide-clave' || d.motivo === 'clave-rechazada')
  const anadir = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!d?.ok || !nombre.trim() || estado === 'pendiente') return
    setEstado('pendiente'); setError(null)
    const r = await bridge.enchufe.anadir({ url: d.baseURL, nombre: nombre.trim(), ...(clave.trim() ? { clave: clave.trim() } : {}), dialecto: d.dialecto })
    if (!r.ok) { setEstado('reposo'); setError(r.error); return }
    setEstado('hecho'); toast(`${nombre.trim()} añadida`, { description: `${r.conexion.modelos} modelos listos para usar.` })
    setTimeout(alTerminar, 600)
  }
  return (
    <form onSubmit={anadir} className="grid gap-3.5 rounded-3 border border-linea bg-s1/50 p-3">
      <Cabecera volver={volver} losa={<span className="grid size-[34px] shrink-0 place-items-center rounded-full bg-s2"><Globe className="size-4 text-texto-2" aria-hidden /></span>}
        nombre="Tu dirección" sub={<span className="font-mono text-[12px]">{dondeDicho(url)}</span>} />
      <div className="grid gap-3 pl-[42px]">
        {mirando && <p role="status" className="m-0 flex items-center gap-2 text-[13px] text-texto-2"><RefreshCw className="size-3.5 animate-spin text-texto-3" aria-hidden />Mirando cómo habla y qué modelos tiene…</p>}
        {!mirando && d?.ok && (
          <>
            <Respuesta tono="bien" texto={`Habla como ${NOMBRE_DIALECTO[d.dialecto] ?? d.dialecto}${d.servidor && SERVIDOR[d.servidor] ? ` (${SERVIDOR[d.servidor]})` : ''} y tiene ${d.modelos.length === 1 ? '1 modelo' : `${d.modelos.length} modelos`}${d.clave === 'no-hace-falta' ? ', sin clave' : d.clave === 'aceptada' ? ', con tu clave' : ''}.`} />
            {d.modelos.length > 0 && <p className="m-0 truncate text-[12px] text-texto-3" title={d.modelos.map((m) => m.id).join(', ')}>{d.modelos.slice(0, 4).map((m) => m.id).join(', ')}{d.modelos.length > 4 ? ` y ${d.modelos.length - 4} más` : ''}</p>}
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-nombre`} className="text-[12.5px] font-medium text-texto-2">Cómo la llamas</Label>
              <Input id={`${id}-nombre`} value={nombre} onChange={(e) => setNombre(e.target.value)} className="h-9 max-w-[320px] border-linea bg-fondo/60 text-[13px]" />
            </div>
            {error && <Respuesta tono="mal" texto={error} />}
            <div><BotonEstado type="submit" estado={estado} disabled={!nombre.trim()} textos={{ reposo: 'Añadir', pendiente: 'Añadiendo', hecho: 'Añadida' }} /></div>
          </>)}
        {!mirando && d && !d.ok && (
          <>
            <Respuesta tono={d.motivo === 'pide-clave' ? 'paso' : 'mal'} texto={d.detalle} />
            {pide && (
              <div className="grid gap-1.5">
                <Label htmlFor={`${id}-clave`} className="text-[12.5px] font-medium text-texto-2">Su clave</Label>
                <Input id={`${id}-clave`} type="password" autoComplete="off" spellCheck={false} value={clave} onChange={(e) => setClave(e.target.value)} placeholder="Pégala aquí" className="h-9 max-w-[420px] border-linea bg-fondo/60 font-mono text-[13px] placeholder:font-sans" autoFocus />
              </div>)}
            <div><Button type="button" size="sm" variant="secondary" disabled={!!pide && !clave.trim()} onClick={() => mirar(clave.trim() || undefined)} className="bg-s3 text-texto">{pide ? 'Probar con la clave' : 'Volver a mirar'}</Button></div>
          </>)}
        <p className="m-0 text-[12px] text-pretty text-texto-3">Esme solo le pregunta qué modelos tiene: no gasta nada.</p>
      </div>
    </form>
  )
}
