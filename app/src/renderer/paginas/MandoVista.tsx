// «El Mando vivo»: la portada siempre cuenta algo verdadero. A la izquierda, el saludo y el estado real de tu mundo (lo
// urgente primero) con la pregunta debajo. A la derecha, como imagen principal, TU MENTE: la constelación de tus recuerdos
// reales, con Esme en su centro (tócala para hablar, manos libres). Abajo, «Ahora»: tu equipo, lo próximo de la agenda,
// tus herramientas y lo último que pasó. La luz solo está en lo vivo.
// Componentes: Kokonut UI (MIT) y React Bits, revisados y copiados en src/renderer/ui.
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { TareaTaller } from '../lib/bridge'
import type { Atlas } from '../lib/brain'
import { cn } from '../lib/cn'
import { MENTE } from '../lib/estado-mente'
import { Compositor } from '../shell/Compositor'
import { useMuelle } from '../tinta/movimiento'
import AILoadingState from '../ui/ai-loading'
import AI_Voice from '../ui/ai-voice'
import { Presencia } from '../shell/Presencia'
import { estadoDeEsme } from '../tinta/estado'
import type { Presencia as TipoPresencia } from '../tinta/piel'
import { sonar } from '../tinta/sonido'
import { StatusIsland } from '../ui/status-island'
import { AlDia } from './AlDia'
import { diarioDe, type Entrada } from './diario'
import { islaDe, pasosDe } from './mando'
import { archivable } from '../taller/vista'
import { fechaLarga } from './portada'
import { useEscucha, useNivelVoz } from '../lib/voz'
import { Saludo } from '../tinta/PiezasVivas'
import { TintaVista, tintaDeTarea } from '../marca/PuntoVista'
import { useAgenda } from '../taller/Agenda'
import { bridge } from '../lib/bridge'
import { Constelacion } from './Constelacion'
import { RumboEditor, RumboResumen, useRumbo } from './Rumbo'
import type { SeccionId } from '../shell/secciones'
import type { EstadoMente } from '../lib/bridge'
import { estadoDelDia } from './mando-vivo'
import { CalendarClock, CircleStop, Hammer, Plug } from 'lucide-react'
import { filasPresion, fraseCasa, textoConfirmarParado, usePresion } from './presion'
import { usePiezas } from '../tinta/movimiento'
import { nombreIA } from '../lib/nombre-ia'

const saludo = (h = new Date().getHours()) => (h < 6 ? 'Buenas noches' : h < 13 ? 'Buenos días' : h < 20 ? 'Buenas tardes' : 'Buenas noches')
const acento = () => getComputedStyle(document.documentElement).getPropertyValue('--acento').trim() || '#5fffd0'

export function Mando({ onSeccion, presencia = 'orbe', sitio = { izquierda: 240, abajo: 24, cabecera: 28 }, visible, conectado, estadoMente = 'viva', recuerdos, atlas, tareas, memoria, onMemoria, onPreguntar, onOir, onIr, vivo = null, turnoVoz = 0, onCerrarVivo, onConversacion, onReintentar }: {
  presencia?: TipoPresencia; sitio?: { izquierda: number; abajo: number; cabecera: number }
  visible: boolean; conectado: boolean; estadoMente?: EstadoMente; recuerdos: number | null; atlas: Atlas | null; tareas: TareaTaller[]
  memoria: boolean; onMemoria(v: boolean): void; onPreguntar(q: string, voz?: boolean): void; onOir?(pcm: Float32Array): void
  vivo?: { pregunta: string; texto: string; fin: boolean; sinPermiso?: { motor: string; id: string } } | null; turnoVoz?: number; onCerrarVivo?(): void; onConversacion?(): void; onReintentar?(): void; onIr(ir: NonNullable<Entrada['ir']>): void; onSeccion?(s: SeccionId): void
}) {
  // manos libres: hablas, y al callarte un momento Esme te oye y responde (lib/voz.ts)
  const { escuchando, nivel, empezar, parar } = useEscucha((pcm) => onOir?.(pcm))
  const nivelVoz = useNivelVoz()
  const { piezas } = usePiezas()
  // conversación continua: cuando Esme termina de hablar, vuelve a escucharte (tócala para salir)
  const [continua, setContinua] = useState(() => { try { return localStorage.getItem('esme:voz-continua') !== 'no' } catch { return true } })
  useEffect(() => { try { localStorage.setItem('esme:voz-continua', continua ? 'si' : 'no') } catch { /* sin almacenamiento */ } }, [continua])
  const enConversacion = useRef(false)
  useEffect(() => { if (turnoVoz && continua && visible && enConversacion.current) empezar().catch(() => {}) }, [turnoVoz])  // eslint-disable-line react-hooks/exhaustive-deps
  const pensandoVoz = !!vivo && !vivo.fin
  const setEscuchando = (v: boolean | ((x: boolean) => boolean)) => { const quiere = typeof v === 'function' ? v(escuchando) : v; if (quiere) { void sonar('escuchar'); empezar().catch(() => toast.error('No puedo usar el micrófono: revisa que esté conectado y permitido.')) } else { void sonar('callar'); parar(false) } }
  const [alDia, setAlDia] = useState(false)
  const [color, setColor] = useState(acento)
  useEffect(() => { const o = new MutationObserver(() => setColor(acento())); o.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'data-estilo'] }); return () => o.disconnect() }, [])
  const [ahora, setAhora] = useState(Date.now())
  useEffect(() => { const i = setInterval(() => setAhora(Date.now()), 5000); return () => clearInterval(i) }, [])

  const isla = useMemo(() => islaDe(tareas, ahora), [tareas, ahora])
  const activos = useMemo(() => tareas.filter((t) => t.estado === 'trabajando' || t.estado === 'preparando').slice(0, 2), [tareas])
  const esperan = useMemo(() => tareas.filter((t) => t.estado === 'esperando'), [tareas])
  const estado = estadoDeEsme({ escuchando, hablando: nivelVoz > 0, pensando: pensandoVoz, trabajando: activos.length, esperando: esperan.length })
  const listas = tareas.filter((t) => t.estado === 'lista' && !t.aplicada && !archivable(t, ahora)).length   // las mismas que enseña el Taller
  const diarioHoy = useMemo(() => diarioDe({ tareas, atlas, desde: ahora - 864e5, ahora }), [tareas, atlas, Math.floor(ahora / 60_000)])  // eslint-disable-line react-hooks/exhaustive-deps
  const diario = alDia ? diarioHoy : []
  const agenda = useAgenda()
  const [manos, setManos] = useState<{ conectadas: number; forjadas: number }>({ conectadas: 0, forjadas: 0 })
  useEffect(() => { if (visible) void bridge.herramientas.conectadas().then((l) => setManos({ conectadas: l.filter((c) => c.activa).length, forjadas: l.filter((c) => c.ficha.conexion.tipo === 'forjada').length })) }, [visible])
  // tu equipo: cada agente con lo último que hizo
  const equipo = useMemo(() => {
    const m = new Map<string, TareaTaller>()   // uno por agente (por su nombre: dos motores pueden ser el mismo agente)
    for (const t of [...tareas].sort((a, b) => a.inicio - b.inicio)) m.set(t.motorNombre, t)
    return [...m.values()].sort((a, b) => Number(b.estado === 'trabajando') - Number(a.estado === 'trabajando') || b.inicio - a.inicio).slice(0, 5)
  }, [tareas])
  const muelle = useMuelle({ stiffness: 300, damping: 30 })
  const temas = atlas?.clusters.length ?? 0
  const { rumbo, mover } = useRumbo()
  const objetivosActivos = (rumbo?.objetivos ?? []).filter((o) => o.estado === 'activo').map((o) => o.texto)
  const frases = estadoDelDia({ listas, trabajando: activos.length, esperan: esperan.length, programados: agenda.filter((p) => p.activo).map((p) => ({ texto: p.texto, proxima: p.proxima })), temas, recuerdos: recuerdos ?? 0, ahora, mente: estadoMente, objetivos: objetivosActivos })
  const [editandoRumbo, setEditandoRumbo] = useState(false)
  const pausado = useRef(false); pausado.current = !visible

  const hablar = () => { if (escuchando) { parar(false); enConversacion.current = false } else if (nivelVoz > 0 || vivo) { onCerrarVivo?.(); enConversacion.current = false } else { enConversacion.current = true; setEscuchando(true) } }

  return (
    // En pantallas estrechas (menos de 1280 px de ancho o de 820 de alto: móvil, tableta, portátil pequeño) la portada deja de ser un lienzo con piezas colocadas y pasa a ser una columna que se
    // desplaza: el saludo y la pregunta primero, tu mente después y «Ahora» en dos columnas. En escritorio, lo de siempre.
    <div aria-hidden={!visible} inert={!visible} style={{ '--izq': `${Math.max(sitio.izquierda, 96) + 24}px`, '--abajo': `${Math.max(24, sitio.abajo)}px` } as React.CSSProperties}
      className={cn('absolute inset-0 z-10 transition-opacity duration-700 estrecha:flex estrecha:flex-col estrecha:gap-8 estrecha:overflow-y-auto estrecha:px-4 estrecha:pt-8 estrecha:pb-28', visible ? 'opacity-100' : 'pointer-events-none opacity-0')}>
      <div className="absolute top-4 left-1/2 z-20 -translate-x-1/2">{isla.length > 0 && <StatusIsland tasks={isla} />}</div>

      {/* tu mente: la imagen principal, con Esme en su centro */}
      <div className="absolute top-0 right-0 bottom-[172px] w-[54%] text-texto-2 estrecha:relative estrecha:order-2 estrecha:h-[240px] estrecha:w-full estrecha:shrink-0">
        {/* la máscara funde la mente con lo que haya detrás (antes una viñeta pintada del color de fondo dejaba una costura) */}
        <div className="absolute inset-0 [mask-image:radial-gradient(closest-side,black_62%,transparent)]">
          <Constelacion atlas={atlas} color={color} activa={visible} className="absolute inset-0 size-full" />
        </div>
        {/* sin mapa no hay lienzo en negro: se dice qué pasa y se ofrece el camino */}
        {!atlas?.points.length && (
          <div className="absolute inset-0 grid place-content-center justify-items-center gap-4 px-12 text-center estrecha:px-2">
            <p className="m-0 max-w-[36ch] font-display text-[23px] leading-snug text-texto-2 estrecha:text-[18px]">
              {conectado
                ? 'Tu memoria todavía no tiene mapa. Cuéntale algo a Esme y aquí se verá dónde encaja.'
                : estadoMente === 'conectando'
                  ? 'La memoria se está cargando… vive en tu ordenador y tarda un poco en arrancar.'
                  : 'Memoria sin conexión. Vive en tu ordenador; si es la primera vez, hay que prepararla.'}
            </p>
            {!conectado && estadoMente === 'apagado' && onReintentar && (
              <button type="button" onClick={onReintentar}
                className="inline-flex h-9 items-center gap-2 rounded-full border border-linea px-4 text-[13px] text-texto-2 transition-colors hover:border-linea-fuerte hover:text-texto">
                Buscarla otra vez
              </button>
            )}
          </div>
        )}
        <button type="button" onClick={() => onIr({ lugar: 'memoria' })} className="absolute right-8 bottom-2 text-[12.5px] text-texto-3 hover:text-texto estrecha:right-0 estrecha:-bottom-2">
          {(recuerdos ?? 0).toLocaleString('es-ES', { useGrouping: 'always' } as Intl.NumberFormatOptions)} recuerdos · {temas} temas · abrir tu memoria
        </button>
      </div>

      {/* el saludo, el estado de tu mundo y la pregunta */}
      <div className="grid content-start gap-5 ancha:absolute ancha:top-[20%] ancha:left-(--izq) ancha:w-[min(600px,44%)] estrecha:order-1 estrecha:w-full estrecha:max-w-[680px]">
        <div className="grid gap-3">
          <p className="m-0 text-[13px] tracking-[0.02em] text-texto-3">{fechaLarga(new Date())}</p>
          {/* El saludo y la presencia son una sola línea: antes la presencia se caía a la línea siguiente
              y quedaba un hexágono suelto en medio de la pantalla, como un resto. */}
          <h1 className="m-0 flex flex-nowrap items-baseline whitespace-nowrap font-display text-[clamp(46px,5.2vw,78px)] leading-[0.95] font-normal tracking-[-0.025em] text-texto italic estrecha:text-[clamp(40px,12vw,56px)]">
            <Saludo texto={saludo()} pieza={piezas.saludo} />
            {presencia === 'ninguna' ? '.' : (
              <button type="button" onClick={hablar} aria-pressed={escuchando} aria-label={escuchando ? 'Dejar de escuchar' : 'Hablar con Esme (manos libres)'}
                className="ml-[0.04em] shrink-0 rounded-full not-italic outline-none focus-visible:ring-2 focus-visible:ring-acento">
                {visible && <Presencia tipo={presencia} estado={estado} nivelTu={nivel} nivelElla={nivelVoz} px={30} tam="0.34em" className="punto-final text-acento" />}
              </button>
            )}
          </h1>
          {!vivo && !escuchando && (
            <div className="mt-2 grid gap-1.5" aria-live="polite">
              {frases.map((f, i) => (
                <p key={f} className={cn('m-0 leading-snug', i === 0 ? 'text-[19px] text-texto' : 'text-[15.5px] text-texto-2')}>{f}</p>
              ))}
            </div>
          )}
          {!vivo && !escuchando && <RumboResumen rumbo={rumbo} onEditar={() => setEditandoRumbo(true)} />}
        </div>

        <AnimatePresence>
          {vivo && !escuchando && (
            <motion.div key="vivo" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} transition={muelle} className="grid gap-2" aria-live="polite">
              <p className="m-0 text-[13px] text-texto-3">Tú: <span className="text-texto-2">{vivo.pregunta}</span></p>
              <p className="m-0 max-h-[26vh] overflow-hidden text-[19px] leading-[1.55] text-texto [mask-image:linear-gradient(to_top,black_70%,transparent)]">
                {vivo.texto ? vivo.texto.slice(-420) : 'Pensando con tu memoria…'}{!vivo.fin && <span className="ml-0.5 inline-block h-[1em] w-[2px] translate-y-[3px] animate-pulse bg-acento" />}
              </p>
              {vivo.fin && vivo.sinPermiso && (
                <p className="m-0 flex flex-wrap items-center gap-x-2 text-[13px] text-atencion">
                  Respondí sin tu memoria: {vivo.sinPermiso.motor} puede retener datos.
                  <button type="button" className="underline underline-offset-4 hover:text-texto"
                    onClick={() => { try { localStorage.setItem(`esme:memoria-a:${vivo.sinPermiso!.id}`, 'si') } catch { /* sin almacenamiento */ } toast(`Listo: ${vivo.sinPermiso!.motor} recibirá tu memoria cuando preguntes.`); onPreguntar(vivo.pregunta, true) }}>
                    Usar mi memoria con {vivo.sinPermiso.motor} y repetir
                  </button>
                </p>
              )}
              <div className="flex flex-wrap items-center gap-3 text-[13px]">
                <button type="button" onClick={onConversacion} className="text-texto-2 underline decoration-linea-fuerte underline-offset-4 hover:text-texto">Ver en la conversación</button>
                <button type="button" onClick={() => setContinua((c) => !c)} aria-pressed={continua} className="text-texto-3 hover:text-texto">Conversación continua: {continua ? 'sí' : 'no'}</button>
                <button type="button" onClick={() => { enConversacion.current = false; onCerrarVivo?.() }} className="ml-auto text-texto-3 hover:text-texto">Terminar</button>
              </div>
            </motion.div>
          )}
          {escuchando && (
            <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} transition={muelle}>
              <AI_Voice level={nivel} onSend={() => parar(true)} onDiscard={() => parar(false)} />
              <p className="m-0 mt-2 text-xs text-texto-3">Cuando te calles un momento, te respondo. Todo se queda en tu ordenador.</p>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="relative">
          <AnimatePresence>
            {alDia && <AlDia key="al-dia" entradas={diario} onCerrar={() => setAlDia(false)} onIr={(ir) => { setAlDia(false); onIr(ir) }}
              onPreguntar={() => { setAlDia(false); onPreguntar('¿Qué me perdí hoy?') }} />}
          </AnimatePresence>
          <Compositor onEnviar={onPreguntar} memoria={memoria} onMemoria={onMemoria} contexto={conectado ? [] : [MENTE.apagado.corto]} autoFocus />
          <div className="mt-2.5 flex flex-wrap gap-x-2 gap-y-1">
            {[
              { t: '¿Qué me perdí hoy?', f: () => setAlDia((v) => !v) },
              { t: 'Continúa la última tarea', f: () => onPreguntar('Continúa la última tarea') },
              { t: 'Habla conmigo', f: () => setEscuchando(true) },
            ].map(({ t, f }) => (
              <button key={t} type="button" onClick={f} className="rounded-full border border-linea/70 px-3 py-1 text-[13px] text-texto-2 transition-colors hover:border-linea-fuerte hover:text-texto">{t}</button>
            ))}
          </div>
        </div>
      </div>

      {/* «Ahora»: tu equipo, lo próximo, tus manos, la casa y lo último que pasó */}
      <section aria-label="Ahora" className="grid gap-x-8 border-t border-linea/70 pt-4 ancha:absolute ancha:right-8 ancha:bottom-(--abajo) ancha:left-(--izq) ancha:grid-cols-[1.4fr_1fr_0.8fr_0.9fr_1.4fr] estrecha:order-3 estrecha:grid-cols-2 estrecha:gap-x-5 estrecha:gap-y-5">
        <div className="grid min-w-0 content-start gap-2">
          <p className="m-0 text-[12px] text-texto-3">Tu equipo</p>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {equipo.length === 0 && <span className="text-[13px] text-texto-3">Aún no hay tareas: pide algo y empieza la primera.</span>}
            {equipo.map((t) => (
              <button key={t.motor} type="button" onClick={() => onIr({ lugar: 'taller', id: t.id })} title={t.titulo} className="flex items-center gap-2 text-left">
                <TintaVista motor={t.motor} px={30} estado={tintaDeTarea(t.estado)} />
                <span className="grid leading-tight"><span className="text-[13px] text-texto">{nombreIA(t)}</span>
                  <span className={cn('text-[11.5px]', t.estado === 'trabajando' ? 'text-acento' : t.estado === 'esperando' ? 'text-atencion' : 'text-texto-3')}>
                    {t.estado === 'trabajando' || t.estado === 'preparando' ? 'trabajando' : t.estado === 'esperando' ? 'te espera' : t.estado === 'error' ? 'no pudo' : t.estado === 'lista' ? 'terminó' : 'parado'}</span></span>
              </button>
            ))}
          </div>
        </div>
        <button type="button" onClick={() => onSeccion?.('taller')} className="grid min-w-0 content-start gap-2 text-left">
          <p className="m-0 flex items-center gap-1.5 text-[12px] text-texto-3"><CalendarClock className="size-3.5" strokeWidth={1.75} />Lo próximo</p>
          <p className="m-0 truncate text-[13px] text-texto-2">{(() => { const p = agenda.filter((x) => x.activo && x.proxima).sort((a, b) => a.proxima! - b.proxima!)[0]; return p ? `«${p.texto}»` : 'Nada programado. Pide «esta noche, revisa…»' })()}</p>
        </button>
        <button type="button" onClick={() => onSeccion?.('tienda')} className="grid min-w-0 content-start gap-2 text-left">
          <p className="m-0 flex items-center gap-1.5 text-[12px] text-texto-3"><Plug className="size-3.5" strokeWidth={1.75} />Tus manos</p>
          <p className="m-0 text-[13px] text-texto-2">{manos.conectadas ? `${manos.conectadas} herramientas` : 'Buscar, leer, empezar tareas'}{manos.forjadas ? <span className="ml-1 inline-flex items-center gap-1 text-acento"><Hammer className="size-3" />{manos.forjadas} creadas por ti</span> : null}</p>
        </button>
        <LaCasa />
        <div className="grid min-w-0 content-start gap-2">
          <p className="m-0 text-[12px] text-texto-3">Lo último</p>
          {diarioHoy.slice(0, 2).map((e) => (
            <button key={e.frase} type="button" onClick={() => e.ir && onIr(e.ir)} className="truncate text-left text-[13px] text-texto-2 hover:text-texto" title={e.frase}>
              <span className="text-texto-3">{e.cuando} · </span>{e.frase}
            </button>
          ))}
          {!diarioHoy.length && <span className="text-[13px] text-texto-3">Tranquilo: nada nuevo en 24 h.</span>}
        </div>
      </section>
    </div>
  )
}

// La casa: los procesos que Esme enciende, con su peso. El que se desboca se mira y se suelta;
// el resto (la app, el cerebro) no se toca: pararlo es apagar a Esme.
function LaCasa() {
  const { p, error } = usePresion(true)
  const [abierto, setAbierto] = useState(false)
  const [pidAvisado, setPidAvisado] = useState<number | null>(null)
  const parar = async (pid: number, rol: string) => {
    if (pidAvisado !== pid) { setPidAvisado(pid); setTimeout(() => setPidAvisado((x) => (x === pid ? null : x)), 4000); return }
    setPidAvisado(null)
    const r = await bridge.presion.parar(pid)
    if (r.ok) toast.success(`Parado el ${r.rol} (pid ${pid})`, { description: 'La memoria que se suelte es la del agente, no la del historial.' })
    else toast.error(r.error)
  }
  const desbocada = (p?.totalMB ?? 0) > 12_000 || (p !== null && p.swapLibreMB < 512)
  return (
    <div className="relative grid min-w-0 content-start gap-2">
      <button type="button" onClick={() => setAbierto((v) => !v)} className="grid min-w-0 content-start gap-2 text-left">
        <p className="m-0 flex items-center gap-1.5 text-[12px] text-texto-3"><CalendarClock className="size-3.5" strokeWidth={1.75} />La casa</p>
        <p className={cn('m-0 truncate text-[13px]', desbocada ? 'text-atencion' : 'text-texto-2')}>
          {error ? 'No se pudo medir' : p ? fraseCasa(p) : 'Midiendo…'}
        </p>
      </button>
      <AnimatePresence>
        {abierto && p && (
          <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }}
            className="absolute bottom-full left-0 mb-2 w-72 rounded-3 border border-linea/70 bg-fondo p-3.5 shadow-xl">
            <div className="grid gap-2">
              <p className="m-0 text-[12px] text-texto-3">{p.texto}</p>
              <div className="grid gap-1">
                {filasPresion(p).map((x) => (
                  <div key={x.pid} className="grid grid-cols-[1fr_auto_auto_w-5] items-center gap-x-2 text-[12.5px]">
                    <p className="m-0 truncate text-texto-2" title={x.rol}>{x.rol} <span className="text-texto-3">· pid {x.pid}</span></p>
                    <p className="m-0 w-16 text-right text-[11.5px] text-texto-3">{x.rssMB} MB</p>
                    <p className="m-0 w-10 text-right text-[11.5px] text-texto-3">{x.cpu} %</p>
                    <span className="grid w-5 justify-end">
                      {!x.parable ? (
                        <span title={textoConfirmarParado(x.rol, false)}>·</span>
                      ) : (
                        <button type="button" title={textoConfirmarParado(x.rol, pidAvisado === x.pid)} onClick={() => void parar(x.pid, x.rol)}
                          className={cn('transition-colors hover:text-atencion', pidAvisado === x.pid ? 'text-atencion' : 'text-texto-3')}>
                          <CircleStop className="size-3.5" strokeWidth={1.75} />
                        </button>
                      )}
                    </span>
                  </div>
                ))}
                {pidAvisado !== null && <p className="m-0 text-[11.5px] text-atencion">Otra vez para completar: se para de verdad.</p>}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
