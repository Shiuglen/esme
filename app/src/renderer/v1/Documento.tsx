// Una conversación abierta en Oficio (P0-1, esquema https://example.invalid/doc: «Pides»,
// «Trabaja», «Te lo da»). Es una tarea del Taller leída como conversación (v1/leer-documento.ts): lo que pides como
// mensaje tuyo, lo que contesta como texto de lectura, sus pasos plegados, lo que aprendió con su Deshacer y, al final,
// lo que espera tu decisión. Abajo, la caja para seguir o corregir sin parar su trabajo. Las piezas son de librería
// (AI Elements, prompt-kit, Kokonut): el aspecto lo pone el hilo de diseño. Para revisar un diff línea a línea, el Taller.
import { ArrowLeft, ArrowRightLeft, ArrowUp, Check, ChevronDown, Clapperboard, FolderOpen, PlaneTakeoff, ReceiptText, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { TarjetaDecision, useTeclasDecision } from '../casa/BandejaDecisiones'
import { enSuHoja, escribe, type Accion, type Decision, type IAPosible } from '../casa/decisiones'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '../ui/dropdown-menu'
import { Kbd } from '../ui/kbd'
import { bridge, type Hechos, type TareaTaller } from '../lib/bridge'
import { cn } from '../lib/cn'
import { pruebaFila } from '../casa/barra'
import { IconoIA } from '../casa/TusIAs'
import { nombreDeCarpeta } from '../lib/carpeta-de-trabajo'
import { pasosDe } from '../paginas/mando'
import type { ItemLinea } from '../taller/linea'
import { FilaAprendido, type EleccionChoque } from '../taller/FilaAprendido'
import { choqueDe, parecidasDichas } from './hoja-memoria'
import { FilaRelevo } from '../taller/FilaRelevo'
import { FilaRecibo } from '../taller/FilaRecibo'
import { ChipModelo } from './ChipModelo'
import { FilaMeAcuerdo } from '../taller/FilaMeAcuerdo'
import { Conversation, ConversationContent, ConversationScrollButton } from '../ui/ai-elements/conversation'
import { Message, MessageContent, MessageResponse } from '../ui/ai-elements/message'
import { Task, TaskContent, TaskItem, TaskTrigger } from '../ui/ai-elements/task'
import AILoadingState from '../ui/ai-loading'
import { Button } from '../ui/button'
import { PromptInput, PromptInputAction, PromptInputActions, PromptInputTextarea } from '../ui/prompt-kit/prompt-input'
import { haceCuanto } from './asuntos'
import { cabeceraDe, filasDeLaHoja, hayPelicula, reciboDe, type Tono } from './hoja'
import { cierreDe } from './cierre'
import { FinDeConversacion, type AccionesCierre } from './FinDeConversacion'
import { documentoDe, type Bloque } from './leer-documento'
import { PreguntaRegistro } from './RegistroPrueba'
import { pedirPelicula, SalaPelicula } from './SalaPelicula'
import { etiqueta, proveedorDe } from '../../main/motores/proveedor-persona'


const TONO: Record<Tono, string> = { atencion: 'text-atencion', peligro: 'text-peligro', acento: 'text-acento', exito: 'text-exito', neutro: 'text-texto-3' }
/** El margen de la memoria en pantallas anchas: a la derecha del texto (760 px), 13rem de ancho y 3rem de aire. Flota con
 *  un margen negativo igual a su ancho más el aire, así que no le quita sitio al texto; `clear-right` apila las notas. */
const MARGEN = 'hidden pt-1 xl:float-right xl:clear-right xl:-mr-[16rem] xl:grid xl:w-52 xl:gap-4'

/** Una frase con sus órdenes entre comillas invertidas, con las órdenes en letra de código. */
const conCodigo = (frase: string) => frase.split(/`([^`]+)`/).map((x, i) => (i % 2 ? <code key={i} className="rounded-1 bg-s2 px-1 py-px font-mono text-[12px] text-texto">{x}</code> : x))

const pasos = (titulos: string[]) => titulos.length === 1 ? titulos[0] : `${titulos.length} pasos: ${titulos.slice(0, 2).join(', ')}${titulos.length > 2 ? '…' : ''}`

/** «Sigue con…»: pasa esta tarea a otra de tus IAs, con su parche real (el paso entre IAs, 13-nov). */
function SigueCon({ t, ias, onElegir }: { t: TareaTaller; ias: readonly IAPosible[]; onElegir(motor: string): void }) {
  const actual = proveedorDe(t.motor, t.modelo, t.motorNombre).id
  const otras = ias.filter((x) => x.proveedor !== actual && x.motor !== t.motor)
  if (!otras.length) return null
  const n = t.cambios?.ficheros ?? 0
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className="h-7 gap-1 rounded-full px-2.5 text-[12.5px] font-normal text-texto-2 hover:text-texto" aria-label="Pasar esta tarea a otra IA">
          <ArrowRightLeft className="size-3.5" />Sigue con…
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuLabel className="grid gap-0.5 font-normal">
          <span className="text-[13px] text-texto">Que siga otra IA</span>
          <span className="text-[12px] text-texto-3">Se lleva {n ? (n === 1 ? 'el fichero que cambió' : `los ${n} ficheros que cambió`) : 'lo que hizo'} y sigue donde lo dejó. Esta queda como está.</span>
        </DropdownMenuLabel>
        {otras.map((x) => (
          <DropdownMenuItem key={x.motor} onSelect={() => onElegir(x.motor)} className="gap-2">
            <IconoIA id={x.proveedor} nombre={x.nombre} px={14} />{x.nombre}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function Documento({ t, linea, ahora, onVolver, onResponder, onSeguir, onCorregir, onTaller, cargar, onEtiquetar, onOlvidar, onConfigurar, acciones, decision, siguiente, onDecidir, onIr, ias = [], onSeguirCon, pelicula = bridge.taller.pelicula, memoria, onMoverHecho, existe }: {
  t: TareaTaller; linea: ItemLinea[] | undefined; ahora: number
  onVolver(): void; onResponder(id: string, opcion: string): void; onSeguir(id: string, texto: string): void; onCorregir(id: string, texto: string): void
  onTaller(id: string): void; cargar(id: string): void; onEtiquetar(id: string, etiquetas: string[]): void
  /** El Deshacer de «Aprendí: …»: olvida lo que aprendió esta tarea. */
  onOlvidar?(id: string, memoria: string): Promise<unknown> | void
  onConfigurar?(id: string, opcion: string, valor: string): Promise<unknown> | void
  /** Aplicar, deshacer, abrir la carpeta o guardarla como proyecto sin salir de la conversación. */
  acciones?: AccionesCierre
  /** Lo que esta tarea necesita de ti, como decisión con teclado (casa/decisiones.ts), y la siguiente de la bandeja (J). */
  decision?: Decision | null; siguiente?: Decision | null
  onDecidir?(d: Decision, a: Exclude<Accion, { tipo: 'abrir' }>): Promise<string | null>
  /** Abre otra hoja (la siguiente que te necesita, o la tarea que sigue a esta en otra IA). */
  onIr?(id: string): void
  /** El paso entre IAs: a quién se le puede pasar y cómo. Devuelve la tarea nueva o el motivo. */
  ias?: readonly IAPosible[]
  onSeguirCon?(id: string, motor: string): Promise<{ ok: true; id: string } | { ok: false; error: string }>
  /** «Cómo lo hizo»: la tarea como una película (main/taller/pelicula.ts). */
  pelicula?: typeof bridge.taller.pelicula
  /** Tu memoria (los hechos con lo que choca) y cómo decidir un choque: lo que aprendió esta tarea y choca se decide aquí. */
  memoria?: Hechos | null; onMoverHecho?(n: number, accion: 'elegir' | 'ambos'): Promise<string | null>
  /** ¿Sigue esa tarea en tu lista? Para abrir las parecidas que recibió la IA. */
  existe?(id: string): boolean
}) {
  const [viendo, setViendo] = useState(false)
  const cargarPelicula = useCallback(() => pelicula(t.id), [pelicula, t.id])
  useEffect(() => { if (!linea) cargar(t.id) }, [t.id, linea, cargar])
  const [texto, setTexto] = useState('')
  const [nueva, setNueva] = useState('')
  const etiquetas = t.etiquetas ?? []
  const anadir = () => { const x = nueva.trim(); if (!x) return; onEtiquetar(t.id, [...etiquetas, x]); setNueva('') }
  const bloques = useMemo(() => documentoDe(linea ?? []), [linea])
  const cab = cabeceraDe(t), prueba = pruebaFila(t), prov = proveedorDe(t.motor, t.modelo, t.motorNombre)
  const filas = useMemo(() => filasDeLaHoja(bloques), [bloques])
  const trabaja = t.estado === 'trabajando' || t.estado === 'preparando'
  const enviar = () => { const x = texto.trim(); if (!x) return; (trabaja ? onCorregir : onSeguir)(t.id, x); setTexto('') }
  const cierre = cierreDe(t)
  const recibo = reciboDe(t)
  const relevo = t.opciones?.find((o) => o.id === 'relevo')   // solo si el relevo puede actuar en esta tarea
  const proveedor = t.opciones?.find((o) => o.id === 'proveedor')   // y si la tarea puede cambiar de proveedor
  const escalera = t.opciones?.find((o) => o.id === 'escalera')   // y si el modelo lo elige la escalera
  // decidir aquí es igual que en la casa: la misma tarjeta, las mismas teclas; lo decidido se esconde al momento y vuelve
  // con el motivo si el Taller no lo acepta. J lleva a la siguiente que te necesita.
  const [decidida, setDecidida] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [pasando, setPasando] = useState(false)
  // aquí ya la estás mirando: sin «abrir» (casa/decisiones.ts, enSuHoja)
  const enLaHoja = useMemo(() => (decision ? enSuHoja(decision) : null), [decision])
  const delante = enLaHoja && onDecidir && decidida !== enLaHoja.clave ? enLaHoja : null
  const seguirCon = async (motor: string) => {
    if (!onSeguirCon) return
    setPasando(true); setAviso(null)
    try { const r = await onSeguirCon(t.id, motor); if (r.ok) onIr?.(r.id); else setAviso(r.error) } finally { setPasando(false) }
  }
  const actuar = (a: Accion) => {
    if (!delante || !onDecidir) return
    if (a.tipo === 'abrir') return
    if (a.tipo === 'seguir-con') { void seguirCon(a.motor); return }
    setDecidida(delante.clave); setAviso(null)
    void onDecidir(delante, a).then((e) => { if (e) { setDecidida(null); setAviso(e) } })
  }
  // al abrir una hoja el foco entra en ella: si se quedaba en la fila del lateral, ↵ volvía a abrir la misma hoja en vez
  // de hacer lo que dice su botón (Retomar ↵, Permitir ↵)
  const titulo = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    const a = document.activeElement
    if (escribe(a) || a?.closest('[role="dialog"]')) return
    titulo.current?.focus({ preventScroll: true })
  }, [t.id])
  useTeclasDecision(delante ?? undefined, { onAccion: actuar, onMover: (paso) => { if (paso === 1 && siguiente) onIr?.(siguiente.tarea) }, onAviso: setAviso })
  useEffect(() => {
    if (delante || !siguiente || !onIr) return
    const f = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'j' || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || escribe(document.activeElement) || document.querySelector('[role="menu"],[role="dialog"]')) return
      e.preventDefault(); onIr(siguiente.tarea)
    }
    addEventListener('keydown', f)
    return () => removeEventListener('keydown', f)
  }, [delante, siguiente, onIr])
  const puedePasar = !!onSeguirCon && !trabaja && t.estado !== 'esperando' && !t.relevoA

  // lo de tu memoria: lo que recordó al empezar y lo que aprendió al acabar (con su Deshacer)
  // un choque de lo aprendido se decide como en la bandeja: quedarte con uno, o que valen los dos
  const elegirEnChoque = (b: { hecho?: number; choca?: { hecho: number } }, cual: EleccionChoque) =>
    cual === 'las-dos' ? onMoverHecho!(b.hecho!, 'ambos') : onMoverHecho!(cual === 'esta' ? b.hecho! : b.choca!.hecho, 'elegir')
  const notaDeMemoria = (b: Bloque, margen: boolean) => b.tipo === 'recuerdo'
    ? <FilaMeAcuerdo recuerdos={b.recuerdos} primero={b.primero} ahora={ahora} margen={margen}
        parecidas={parecidasDichas(b.parecidas, (id) => id !== t.id && !!existe?.(id))} {...(onIr ? { onAbrir: onIr } : {})} />
    : b.tipo === 'aprendido' ? <FilaAprendido texto={b.texto} nuevo={b.nuevo} deshecho={b.deshecho} margen={margen} onDeshacer={onOlvidar ? () => onOlvidar(t.id, b.id) : undefined}
        choque={choqueDe(b, memoria ?? null)} {...(onMoverHecho ? { onElegir: (cual: EleccionChoque) => elegirEnChoque(b, cual) } : {})} />
    : null
  const bloque = (b: Bloque) => b.tipo === 'pedido' ? (
    <Message from="user"><MessageContent className="text-[15px] whitespace-pre-wrap">{b.texto}</MessageContent></Message>
  ) : b.tipo === 'escrito' ? (
    <Message from="assistant"><MessageContent className="text-[16px] leading-[1.7]"><MessageResponse>{b.texto}</MessageResponse></MessageContent></Message>
  ) : b.tipo === 'acciones' ? (
    // el trabajo en frases: lo que hizo, contado como lo contaría una persona; la lista de pasos, al desplegar
    <Task defaultOpen={false}>
      <TaskTrigger title={b.frase}>
        <div className="flex w-full cursor-pointer items-start gap-2 text-[13.5px] leading-[1.6] text-texto-2 transition-colors hover:text-texto">
          <span className="min-w-0">{b.frase ? conCodigo(b.frase) : pasos(b.titulos)}{b.fallidas > 0 && !b.frase.includes('falló') && <span className="text-peligro"> · {b.fallidas} {b.fallidas === 1 ? 'paso falló' : 'pasos fallaron'}</span>}</span>
          <ChevronDown aria-hidden className="mt-1 size-3.5 shrink-0 opacity-60 transition-transform group-data-[state=open]:rotate-180" />
        </div>
      </TaskTrigger>
      <TaskContent>{b.titulos.map((x, i) => <TaskItem key={i}>{x}</TaskItem>)}</TaskContent>
    </Task>
  ) : b.tipo === 'fallo' ? (
    <p className="m-0 rounded-2 bg-peligro-velo px-3 py-2 text-[13.5px] text-peligro">{b.texto}</p>
  ) : b.tipo === 'relevo' && b.de === 'proveedor' ? (
    <FilaRelevo clase="proveedor" texto={b.texto} apagado={proveedor?.actual === 'fijo'} onCambiar={onConfigurar && proveedor ? (v) => onConfigurar(t.id, 'proveedor', v) : undefined} />
  ) : b.tipo === 'relevo' ? (
    <FilaRelevo texto={b.texto} apagado={relevo?.actual === 'nunca'} onCambiar={onConfigurar && relevo ? (v) => onConfigurar(t.id, 'relevo', v) : undefined} />
  ) : b.tipo === 'recibo' ? (
    <FilaRecibo estado={b.estado} texto={b.texto} />
  ) : b.tipo === 'escalera' ? (
    <FilaRelevo clase="escalera" texto={b.texto} apagado={escalera?.actual === 'fija'}
      onCambiar={onConfigurar && escalera && (b.accion === 'empezar' || b.accion === 'subir') ? (v) => onConfigurar(t.id, 'escalera', v) : undefined} />
  ) : b.tipo === 'recuerdo' || b.tipo === 'aprendido' ? notaDeMemoria(b, false)
  : <p className="m-0 text-[13px] text-texto-3 italic">{b.texto}</p>

  return (
    <div className="flex h-full min-h-0 flex-col">
      {viendo && <SalaPelicula titulo={t.titulo} cargar={cargarPelicula} onCerrar={() => setViendo(false)} />}
      {/* la cabecera dice lo mismo que la barra de la casa: cómo está (y por qué te necesita), con qué IA y su prueba */}
      <header className="mx-auto w-full max-w-[760px] px-6 pt-6 pb-3 max-md:px-4 xl:max-w-[1010px]">
        <div className="grid max-w-[760px] gap-2">
        <button type="button" onClick={onVolver} className="inline-flex items-center gap-1.5 justify-self-start text-[13px] text-texto-3 hover:text-texto md:hidden">
          <ArrowLeft className="size-3.5" />Inicio
        </button>
        <p className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]">
          <span className={cn('inline-flex items-center gap-1.5 font-medium', TONO[cab.tono])}>
            <span aria-hidden className={cn('size-1.5 rounded-full bg-current', cab.tono === 'acento' && 'motion-safe:animate-[respirar_1.6s_ease-in-out_infinite]')} />
            {cab.estado}{cab.motivo && <span className="font-normal">· {cab.motivo}</span>}
          </span>
          {prueba === 'comprobado' && <span className="inline-flex items-center gap-1 text-exito"><Check className="size-3.5" aria-hidden />Comprobado</span>}
          {prueba === 'falla' && <span className="inline-flex items-center gap-1 text-peligro"><X className="size-3.5" aria-hidden />Su prueba falla</span>}
          {/* la tarea como una película: arrastras la línea de tiempo y la ves trabajar otra vez */}
          {hayPelicula(t, linea?.length) && (
            <button type="button" onClick={() => setViendo(true)} onPointerEnter={() => void pedirPelicula()} onFocus={() => void pedirPelicula()}
              className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-linea px-2.5 py-1 text-[12.5px] text-texto-2 transition-colors hover:border-linea-fuerte hover:text-texto">
              <Clapperboard className="size-3.5" aria-hidden />Ver cómo lo hizo
            </button>
          )}
        </p>
        <h1 ref={titulo} tabIndex={-1} className="m-0 font-display outline-none text-[28px] leading-[1.15] font-normal tracking-[-0.01em] text-balance text-texto max-md:text-[23px]">{t.titulo}</h1>
        <p className="m-0 flex flex-wrap items-center gap-x-2 text-[12.5px] text-texto-3">
          <span className="inline-flex items-center gap-1.5"><IconoIA id={prov.id} nombre={prov.nombre} px={13} />{etiqueta(prov)}</span>·
          <span className="inline-flex items-center gap-1"><FolderOpen className="size-3" />{t.carpeta ? `${nombreDeCarpeta(t.carpeta)} (en una copia)` : 'Sin carpeta'}</span>·
          <span>{haceCuanto(t.fin ?? t.inicio, ahora)}</span>
        </p>
        {/* sus etiquetas: las pone la plantilla, la orden o tú; las secciones del oficio filtran por ellas */}
        <div className="flex flex-wrap items-center gap-1.5" aria-label="Etiquetas">
          {etiquetas.map((e) => (
            <span key={e} className="inline-flex items-center gap-1 rounded-full border border-linea py-0.5 pr-1 pl-2.5 font-mono text-[12px] text-texto-2">#{e}
              <button type="button" onClick={() => onEtiquetar(t.id, etiquetas.filter((x) => x !== e))} aria-label={`Quitar la etiqueta ${e}`}
                className="grid size-4 place-items-center rounded-full text-texto-3 hover:bg-s2 hover:text-texto">×</button>
            </span>
          ))}
          <input value={nueva} onChange={(e) => setNueva(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') anadir() }} aria-label="Añadir una etiqueta"
            placeholder={etiquetas.length ? '+ etiqueta' : '+ añade una etiqueta'} className="w-44 bg-transparent font-mono text-[12px] text-texto-2 outline-none placeholder:text-texto-3" />
        </div>
        </div>
      </header>

      <Conversation className="min-h-0 flex-1">
        <ConversationContent className="mx-auto w-full max-w-[760px] gap-5 px-6 py-4 max-md:px-4 xl:max-w-[1010px]">
          {!linea && <p className="m-0 text-[14px] text-texto-3">Leyendo la conversación…</p>}
          {/* la hoja: cada bloque con lo de tu memoria que le toca; en pantallas anchas, al margen (flotando, como las notas de
              un libro: una nota larga sigue bajando por el margen sin empujar el texto, y la siguiente se pone debajo); en
              estrechas, en su sitio */}
          <div className="max-w-[760px] space-y-5">
          {filas.map((f) => (
            <div key={f.clave}>
              {f.antes.length + f.despues.length > 0 && (
                <aside aria-label="De tu memoria" className={MARGEN}>{[...f.antes, ...f.despues].map((b) => <div key={b.clave}>{notaDeMemoria(b, true)}</div>)}</aside>
              )}
              <div className="grid min-w-0 content-start gap-5">
                {f.antes.map((b) => <div key={b.clave} className="xl:hidden">{notaDeMemoria(b, false)}</div>)}
                {f.principal && bloque(f.principal)}
                {f.despues.map((b) => <div key={b.clave} className="xl:hidden">{notaDeMemoria(b, false)}</div>)}
              </div>
            </div>
          ))}

          <div className="grid min-w-0 gap-5 empty:hidden">
          {/* mientras trabaja, sus pasos en vivo (los mismos que en el Taller) */}
          {trabaja && <AILoadingState steps={pasosDe(t)} collapseWhenDone={false} />}

          {t.cambios && t.cambios.lista.length > 0 && (
            <div className="grid gap-1 font-mono text-[12.5px] text-texto-2" aria-label="Ficheros que cambió">
              {t.cambios.lista.slice(0, 12).map((f) => (
                <span key={f.ruta}>{f.ruta} <span className="text-exito">+{f.mas}</span> <span className="text-peligro">−{f.menos}</span></span>
              ))}
            </div>
          )}

          {/* el recibo: mientras trabaja, el plan con que salió; al acabar, ese plan frente a lo que pasó */}
          {recibo && (
            <section aria-label={recibo.titulo} className="grid gap-1.5 border-t border-linea pt-3">
              <h2 className="m-0 inline-flex items-center gap-1.5 text-[12.5px] font-medium text-texto-3">
                {recibo.titulo === 'El plan' ? <PlaneTakeoff className="size-3.5" aria-hidden /> : <ReceiptText className={cn('size-3.5', TONO[recibo.tono])} aria-hidden />}{recibo.titulo}
              </h2>
              <p className="m-0 text-[13.5px] leading-[1.6] text-texto-2">{recibo.frase}</p>
            </section>
          )}

          {/* lo que espera tu decisión (o lo ya decidido, con su Deshacer), al final y con sus botones de verdad */}
          {delante
            ? <TarjetaDecision d={delante} ahora={ahora} aviso={aviso} ocupada={pasando} onAccion={actuar} />
            : cierre && !(decision && decidida === decision.clave) && <FinDeConversacion t={t} cierre={cierre} acciones={acciones} onResponder={onResponder} onTaller={onTaller} />}
          {!delante && aviso && <p role="alert" className="m-0 text-[13px] text-peligro">{aviso}</p>}
          {siguiente && onIr && (
            <button type="button" onClick={() => onIr(siguiente.tarea)}
              className="flex min-w-0 items-center gap-2.5 rounded-3 border border-linea px-3.5 py-2.5 text-left text-[13px] text-texto-2 transition-colors hover:border-linea-fuerte hover:text-texto">
              <span aria-hidden className="size-1.5 shrink-0 rotate-45 bg-atencion" />
              <span className="shrink-0 text-atencion">También te necesita</span>
              <IconoIA id={siguiente.ia.id} nombre={siguiente.ia.nombre} px={13} />
              <span className="min-w-0 flex-1 truncate text-texto">{siguiente.titulo}</span>
              <Kbd className="h-[18px] min-w-[18px] rounded-[5px] bg-s3 px-1 text-[11px] text-texto-2">J</Kbd>
            </button>
          )}
          {linea && !bloques.length && !trabaja && <p className="m-0 text-[14px] text-texto-3">Todavía no ha escrito nada.</p>}
          </div>
          </div>
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>

      <footer className="mx-auto w-full max-w-[760px] px-6 pt-2 pb-5 max-md:px-4 xl:max-w-[1010px]"><div className="grid max-w-[760px] gap-2">
        <PromptInput value={texto} onValueChange={setTexto} onSubmit={enviar} className="border-linea bg-s1 p-2.5 focus-within:border-acento">
          <PromptInputTextarea aria-label={trabaja ? 'Corrige a Esme mientras trabaja' : 'Sigue la conversación'}
            placeholder={trabaja ? 'Corrige a Esme sin parar su trabajo…' : 'Sigue la conversación…'} className="text-[14.5px]" />
          <PromptInputActions className="justify-between pt-1">
            {/* el modelo de esta conversación: automático o el que elijas, en cualquier turno */}
            <div className="flex items-center gap-1">
              {onConfigurar && <ChipModelo t={t} onConfigurar={onConfigurar} />}
              {puedePasar && <SigueCon t={t} ias={ias} onElegir={(m) => void seguirCon(m)} />}
            </div>
            <PromptInputAction tooltip={trabaja ? 'Corregir' : 'Enviar'}>
              <Button type="button" size="icon-sm" className="rounded-full" onClick={enviar} disabled={!texto.trim()} aria-label={trabaja ? 'Corregir' : 'Enviar'}><ArrowUp className="size-4" /></Button>
            </PromptInputAction>
          </PromptInputActions>
        </PromptInput>
        <PreguntaRegistro />
      </div></footer>
    </div>
  )
}
