// El detalle de una tarea: qué se pidió, qué hace el motor en vivo (plan, herramientas, texto), los permisos que pide,
// los cambios en su copia y cómo seguir. Descartar es en dos pasos: borra la copia y su rama (salvo que la guardaras en
// ella: entonces la rama se queda), y eso no se deshace.
import { AvisoRelevo } from './AvisoRelevo'
import { TintaVista, tintaDeTarea } from '../marca/PuntoVista'
import AILoadingState from '../ui/ai-loading'
import { pasosDe } from '../paginas/mando'
import {
  ArrowUp, Brain, Hourglass, Check, Shuffle, ChevronRight, Circle, CircleCheck, Eye, FolderOpen, GitBranch, Globe, LoaderCircle, MoveRight, PencilLine, RefreshCcw,
  Search, ShieldCheck, Square, SquareTerminal, Trash2, Undo2, Wrench, X, type LucideIcon,
} from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Markdown } from '../chat/Markdown'
import type { TareaTaller } from '../lib/bridge'
import { cn } from '../lib/cn'
import { FilaAprendido } from './FilaAprendido'
import { FilaRelevo } from './FilaRelevo'
import { FilaRecibo } from './FilaRecibo'
import { FilaMeAcuerdo } from './FilaMeAcuerdo'
import { useMuelle, usePiezas } from '../tinta/movimiento'
import { Aparato } from './Aparato'
import { Revision, type AccionesRevision } from './Revision'
import { Arena } from './Arena'
import { CadenaComite } from './CadenaComite'
import { Forja } from './Forja'
import { Desglose } from './Desglose'
import { VistaPrevia } from './VistaPrevia'
import { contarLineas } from './diff'
import type { Eleccion } from './eleccion'
import { PastillaEstado } from './FilaMotor'
import { describirHerramienta, leerReintento, type ItemLinea } from './linea'
import { SelectorOpcion } from './Opciones'
import { activa, barrasDe, duracion, explicarError, motivoFin, notaDeError } from './vista'
import { BarrasActividad } from './Micrografica'
import { VENTANA, ventanaDe, visiblesDe } from './ventana'
import type { ResultadoParlamento, Rol } from '../lib/bridge'
import type { Relevo } from '../../main/taller/parlamento'
import { etiqueta, proveedorDe } from '../../main/motores/proveedor-persona'

/** La puerta del parlamento: tres oficios se pasan el testigo, tú eliges qué motor lleva cada uno
 *  (pre-llenado con los que sí pueden). Los relevos entran a la fila como tareas reales y el
 *  veredicto vuelve aquí cuando el comité termina. */
function ParlamentoPuerta({ oficios, candidatos, onArmar }: { oficios: Rol[]; candidatos: Eleccion[]; onArmar(relevos: Relevo[]): Promise<ResultadoParlamento> }) {
  const [elegidos, setElegidos] = useState<string[]>([])
  const [armando, setArmando] = useState(false)
  const [cierre, setCierre] = useState<ResultadoParlamento | null>(null)
  // los motores que sí pueden, sin dobles (con lo que han demostrado); si no hay, la puerta no se arma
  const unicos = Array.from(new Map(candidatos.map((e) => [e.motor, e])).values())
  useEffect(() => {
    const motores = unicos.map((e) => e.motor)
    setElegidos((v) => (v.length ? v : oficios.slice(0, 3).map((_, i) => motores[i % Math.max(1, motores.length)] ?? '')))
  }, [oficios, candidatos])   // eslint-disable-line react-hooks/exhaustive-deps
  if (!oficios.length || !unicos.length) return null
  const armar = async () => {
    setArmando(true)
    try { setCierre(await onArmar(oficios.slice(0, 3).map((o, i) => ({ rol: o.id, motor: elegidos[i] ?? '' })))) }
    finally { setArmando(false) }
  }
  if (cierre) {
    if (!('estado' in cierre)) return <p role="status" className="mt-2 text-xs text-texto-2">{cierre.error}</p>
    const a = cierre.actaFirmada
    return (
      <div role="status" className="mt-2 text-xs text-texto-2">
        <p>{cierre.frase}</p>
        {a && (
          <div className="mt-2 rounded-2 border border-linea/50 bg-s1/40 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-medium">
                {a.valida
                  ? <><ShieldCheck className="size-3.5 text-exito" strokeWidth={1.75} />Acta del comité, firmada por el taller</>
                  : <><ShieldCheck className="size-3.5 text-peligro" strokeWidth={1.75} />El acta NO se mantiene: alguien tocó el diario</>}
              </span>
              <span className="font-mono text-[10.5px] text-texto-3">{new Date(a.emitido).toLocaleString()}</span>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[11.5px] text-texto-3">
              {a.relevos.map((r) => (
                <span key={r.orden} className="inline-flex items-center gap-1">
                  <span>{r.orden}.</span>
                  <span className="text-texto-2">{r.rol}</span>
                  <span className="font-mono">{r.motor}</span>
                  {r.estado === 'error' && <span className="text-peligro">caído</span>}
                </span>
              ))}
            </div>
            <p className="mt-1.5 font-mono text-[10px] text-texto-3" title={a.firma.hash}>
              huella sha256 {a.firma.hash.slice(0, 16)}… · acta {a.encargoSha256.slice(0, 12)}…
            </p>
          </div>
        )}
        {!a && cierre.acta && <p className="mt-1 text-texto-3">El acta quedó en el diario del taller (actas-parlamento.jsonl), sin par de firma a la vista.</p>}
        <div className="mt-2">
          <button type="button" disabled={armando} onClick={() => void armar()} title="El mismo comité vuelve a por el encargo con más información (lo anterior queda firmado en el diario)"
            className="inline-flex h-7 items-center gap-1.5 rounded-full border border-linea px-3 text-[12px] text-texto-2 hover:bg-s2 hover:text-texto disabled:opacity-50">
            {armando ? <><LoaderCircle className="size-3.5 animate-spin" />Armando de nuevo…</> : 'Ronda de nuevo'}
          </button>
          <span className="ml-2 text-texto-3">el mismo escuadrón; anteriores quedan en el diario</span>
        </div>
      </div>
    )
  }
  return (
    <div className="mt-2.5 rounded-2 border border-linea/60 bg-s1/40 p-2.5">
      <p className="text-xs text-texto-3">O armar el parlamento: tres oficios se pasan el testigo y el último firma el veredicto.</p>
      <div className="mt-2 flex flex-col gap-1.5">
        {oficios.slice(0, 3).map((o, i) => (
          <label key={o.id} className="grid grid-cols-[88px_minmax(0,1fr)_minmax(0,1.4fr)] items-center gap-2 text-xs">
            <span className="text-texto-2">{o.nombre}</span>
            <span className="truncate text-texto-3">relevo {i + 1}</span>
            <select value={elegidos[i] ?? ''} disabled={armando} onChange={(e) => setElegidos((v) => v.map((x, j) => (j === i ? e.target.value : x)))}
              className="h-7 rounded-2 border border-linea bg-s2 px-2 text-[12.5px] text-texto">
              {unicos.map((c) => <option key={c.motor} value={c.motor}>{c.motorNombre}</option>)}
            </select>
          </label>
        ))}
      </div>
      <button type="button" onClick={() => void armar()} disabled={armando || elegidos.some((m) => !m)}
        className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-full bg-acento px-3.5 text-[13px] font-medium text-sobre-acento disabled:opacity-50">
        {armando ? 'Armando el comité…' : 'Armar el parlamento'}
      </button>
      {armando && <p className="mt-1.5 text-xs text-texto-3">Los relevos entran a la fila como tareas de arena «parlamento»: los ves en vivo.</p>}
    </div>
  )
}

const ICONO_CLASE: Record<string, LucideIcon> = {
  read: Eye, edit: PencilLine, delete: Trash2, move: MoveRight, search: Search, execute: SquareTerminal, think: Brain, fetch: Globe,
}
const PERMISO: Record<string, string> = { allow_once: 'Permitir', allow_always: 'Permitir siempre', reject_once: 'Rechazar', reject_always: 'Rechazar siempre' }


export type Pestana = 'vivo' | 'revision' | 'previa' | 'traza' | 'arena'
/** Lo que pasó y qué puedes hacer, cuando una tarea acaba en error. Tras una negativa, los que sí pueden (desde cero) y el
 *  parlamento; tras la cuota o la cuenta, si el relevo no siguió, a quién pasarle lo hecho (el relevo a mano). */
export function TarjetaError({ t, login, onTerminal, pueden, comoSigue, onElegir, oficios, onParlamentar }: {
  t: Pick<TareaTaller, 'estado' | 'error' | 'motorNombre' | 'relevoA'>; login: string; onTerminal(): void
  pueden?: Eleccion[]; comoSigue?: 'reencarnar' | 'relevar'; onElegir?(e: Eleccion): void
  oficios?: Rol[]; onParlamentar?(relevos: Relevo[]): Promise<ResultadoParlamento>
}) {
  const x = t.estado === 'error' && t.error ? explicarError(t.error, t.motorNombre, login) : null
  if (!x) return null
  const nota = notaDeError(x, t)
  return (
    <div role="status" className="mx-4 mt-3 rounded-3 border border-atencion/40 bg-atencion-velo px-4 py-3">
      <p className="text-[14px] text-texto">{x.titulo}</p>
      <p className="mt-0.5 text-[13px] text-texto-2">{x.consejo.split('`').map((p, k) => (k % 2 ? <code key={k} className="rounded-1 bg-s2 px-1.5 py-0.5 font-mono text-[12px] text-texto">{p}</code> : p))}</p>
      {nota && <p className="mt-2 text-xs text-texto-3">{nota}</p>}
      {x.tipo === 'sesion' && (
        <button type="button" onClick={onTerminal} className="mt-2.5 inline-flex h-8 items-center gap-1.5 rounded-full bg-acento px-3.5 text-[13px] font-medium text-sobre-acento">
          <SquareTerminal className="size-3.5" strokeWidth={1.75} />Abrir una terminal
        </button>
      )}
      {comoSigue && !!pueden?.length && onElegir && (
        <div className="mt-2.5">
          <p className="text-xs text-texto-3">{comoSigue === 'relevar' ? 'Quién puede seguir con lo hecho:' : 'Los que sí pueden (con lo que han demostrado):'}</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {pueden.map((e) => (
              <button key={`${e.motor}/${e.modelo}`} type="button" title={e.motivo} onClick={() => onElegir(e)}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-linea bg-s2 px-3 text-[13px] text-texto transition-colors hover:border-atencion/60 hover:text-atencion">
                {e.modeloNombre}<span className="text-xs text-texto-3">· {e.motorNombre}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {x.tipo === 'negativa' && oficios && onParlamentar && (
        <ParlamentoPuerta oficios={oficios} candidatos={pueden ?? []} onArmar={onParlamentar} />
      )}
    </div>
  )
}

export function Detalle({ t, linea, login = '', onOlvidar, onSeguir, onCorregir, onResponder, onParar, onDescartar, onAbrir, onConfigurar, onTerminal, revision, onPestana, arena, pedida, onReencarnar, onDeshacerTurno, pueden, comoSigue, onElegir, oficios, onParlamentar, onIrA, ahora = Date.now() }: {
  ahora?: number
  t: TareaTaller; linea: ItemLinea[] | undefined; login?: string; onTerminal(): void; revision: AccionesRevision; onPestana?(p: Pestana): void
  arena?: Omit<React.ComponentProps<typeof Arena>, 'actual'>; pedida?: { p: Pestana; n: number } | null
  onSeguir(texto: string): Promise<boolean>; onCorregir?(texto: string): Promise<boolean>; onResponder(opcion: string): void; onParar(): void; onDescartar(): void; onAbrir(): void; onReencarnar(): void
  /** El Deshacer de «Aprendí: …» de esta tarea. */
  onOlvidar?(memoria: string): Promise<unknown> | void
  onDeshacerTurno(): Promise<boolean> | void
  onConfigurar(opcion: string, valor: string): void
  pueden?: Eleccion[]; comoSigue?: 'reencarnar' | 'relevar'; onElegir?(e: Eleccion): void   // salidaDe: tras una negativa, otro modelo; tras la cuota, otro motor con lo hecho
  onIrA?(id: string): void   // el relevo automático: ir a la tarea que siguió (o a la de antes)
  oficios?: Rol[]; onParlamentar?(relevos: Relevo[]): Promise<ResultadoParlamento>   // el parlamento: la puerta sólo se instala en el error de negativa
}) {
  const muelle = useMuelle({ stiffness: 500, damping: 40 })
  const [pestana, setPestana] = useState<Pestana>(t.arena ? 'arena' : 'vivo')
  const [confirmar, setConfirmar] = useState(false)
  const [confirmarTurno, setConfirmarTurno] = useState(false)
  useEffect(() => { setPestana(t.arena && arena && arena.tareas.length > 1 ? 'arena' : 'vivo'); setConfirmar(false); setConfirmarTurno(false) }, [t.id])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (pedida) setPestana(pedida.p) }, [pedida?.n])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { onPestana?.(pestana) }, [pestana, onPestana])
  useEffect(() => { if (!confirmar) return; const k = setTimeout(() => setConfirmar(false), 4500); return () => clearTimeout(k) }, [confirmar])
  useEffect(() => { if (!confirmarTurno) return; const k = setTimeout(() => setConfirmarTurno(false), 4500); return () => clearTimeout(k) }, [confirmarTurno])
  const enMarcha = activa(t)
  const carpeta = t.carpeta ? t.carpeta.split(/[\\/]/).filter(Boolean).pop() : null
  // Deshacer un turno sólo tiene sentido con una copia (todo lo que trabaja vive en un repo, sea el
  // del proyecto o uno nuevo) y con un turno anterior al que volver.
  const sePuedeDeshacerTurno = !!t.copia && t.turnos >= 2 && !enMarcha

  const { piezas } = usePiezas()
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="border-b border-linea px-5 pt-4 pb-3">
        <div className="flex items-start gap-3">
          {/* quién trabaja: la cara del agente, que dice en qué está (agentfaces) */}
          <span className="shrink-0">{piezas.equipo === 'aparatos' ? <Aparato estado={t.estado} ancho={64} etiqueta={`${t.motor}: ${t.estado}`} /> : <TintaVista motor={t.motor} px={52} estado={tintaDeTarea(t.estado)} />}</span>
          <h2 className="line-clamp-2 min-w-0 flex-1 font-display text-[19px] leading-[25px] tracking-[-0.01em] text-texto">{t.titulo}</h2>
          <div className="flex shrink-0 items-center gap-1">
            {enMarcha && <Accion icono={Square} texto="Parar" onClick={onParar} />}
            {t.copia && <Accion icono={FolderOpen} texto="Abrir la copia" onClick={onAbrir} />}
            {t.estado === 'error' && <Accion icono={RefreshCcw} texto="Reencarna con otro motor" onClick={onReencarnar} />}
            <AnimatePresence mode="popLayout" initial={false}>
              {sePuedeDeshacerTurno && (confirmarTurno ? (
                <motion.button key="turno-si" type="button" onClick={() => { setConfirmarTurno(false); void onDeshacerTurno() }} initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.92 }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-atencion-velo px-3 text-xs font-medium text-atencion">
                  <Undo2 className="size-3.5" strokeWidth={1.75} />¿Deshacer el turno?
                </motion.button>
              ) : (
                <motion.span key="turno-no" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  <Accion icono={Undo2} texto="Deshacer el último turno" onClick={() => setConfirmarTurno(true)} />
                </motion.span>
              ))}
            </AnimatePresence>
            <AnimatePresence mode="popLayout" initial={false}>
              {confirmar ? (
                <motion.button key="si" type="button" onClick={onDescartar} initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.92 }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-peligro-velo px-3 text-xs font-medium text-peligro">
                  <Trash2 className="size-3.5" strokeWidth={1.75} />{t.aplicada?.modo === 'rama' ? 'Borrar la copia (su rama se queda)' : 'Borrar la copia y su rama'}
                </motion.button>
              ) : (
                <motion.span key="no" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  <Accion icono={Trash2} texto="Descartar" onClick={() => setConfirmar(true)} />
                </motion.span>
              )}
            </AnimatePresence>
          </div>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-texto-3">
          <PastillaEstado estado={t.estado} />
          <span className="text-[12.5px] text-texto-2">{etiqueta(proveedorDe(t.motor, t.modelo, t.motorNombre))}</span>
          {t.opciones.filter((o) => o.id === 'model' || o.id === 'mode' || o.id === 'mochila' || o.id === 'relevo').map((o) => (
            <SelectorOpcion key={o.id} o={o} onCambiar={(v) => onConfigurar(o.id, v)} className={o.id === 'model' ? 'max-w-[210px]' : 'max-w-[150px]'} />
          ))}
          {t.copia && (
            <span className="inline-flex items-center gap-1 font-mono text-[11.5px]" title={`Copia aislada en ${t.copia.ruta}\nParte de ${t.copia.base.slice(0, 7)}: los cambios sin commitear de tu carpeta no viajan.`}>
              <GitBranch className="size-3.5" strokeWidth={1.5} />{t.copia.rama ?? 'carpeta nueva'}
              {carpeta && <span className="text-texto-3">de {carpeta}@{t.copia.base.slice(0, 7)}</span>}
            </span>
          )}
          <span className="inline-flex items-center gap-1" title="Trabaja en un git worktree: tu carpeta original no se toca hasta que tú decidas.">
            <ShieldCheck className="size-3.5" strokeWidth={1.5} />copia aislada
          </span>
        </div>
        {/* La línea de vida: los cubos de actividad como píldoras de código de barras, con sus dos orillas de tiempo */}
        <div className="mt-3 flex items-center gap-2.5" aria-label="La línea de vida del turno">
          <span className="shrink-0 font-mono text-[10.5px] text-texto-3">0:00</span>
          <BarrasActividad valores={barrasDe(t.actividad, 30)} viva={t.estado === 'trabajando'} ancho={440} alto={18} completo className="min-w-0 flex-1" />
          <span className="shrink-0 font-mono text-[10.5px] text-texto" title="Cuánto lleva (o llevó) el turno">{t.primeraRespuestaMs ? `1.ª res. ${duracion(t.primeraRespuestaMs)} · ` : ''}{duracion((t.fin ?? ahora) - t.inicio)}</span>
        </div>
        {/* mientras trabaja o espera, sus pasos en directo (Kokonut UI) */}
        {(enMarcha || t.estado === 'esperando') && <div className="mt-3 rounded-3 border border-linea/60 bg-s1/40 p-2"><AILoadingState steps={pasosDe(t)} collapseWhenDone={false} /></div>}
        {/* El comité no compite: se pasa el testigo. Si esta tarea es relevo, la cadena entera vive aquí arriba */}
        {t.arena === 'parlamento' && arena && arena.tareas.length > 1 && (
          <div className="mt-3 rounded-3 border border-linea/50 bg-s1/30">
            <CadenaComite tareas={arena.tareas} actual={t.id} lineas={arena.lineas} ahora={ahora} onVer={arena.onVer} />
          </div>
        )}
        <nav className="mt-3 flex items-center gap-1 border-b border-linea/70 pb-1" aria-label="Vista de la tarea">
          {(['vivo', 'revision', 'previa', 'traza', ...(arena && arena.tareas.length > 1 ? ['arena' as const] : [])] as Pestana[]).map((p) => (
            <button key={p} type="button" onClick={() => setPestana(p)} aria-current={pestana === p}
              className={cn('relative h-8 rounded-2 px-3 text-[13px] transition-colors', pestana === p ? 'text-texto' : 'text-texto-3 hover:text-texto-2')}>
              {p === 'vivo' ? 'En vivo' : p === 'revision' ? 'Revisión' : p === 'previa' ? 'Vista previa' : p === 'traza' ? 'Desglose' : 'Arena'}
              {p === 'arena' && arena && <span className="ml-1.5 rounded-full bg-s3 px-1.5 text-[11px] tabular-nums text-texto-2">{arena.tareas.length}</span>}
              {p === 'revision' && !!t.cambios?.ficheros && <span className="ml-1.5 rounded-full bg-s3 px-1.5 text-[11px] tabular-nums text-texto-2">{t.cambios.ficheros}</span>}
              {pestana === p && (
                <motion.span layoutId="pestaña-taller" aria-hidden
                  className="absolute inset-x-2.5 -bottom-1 h-[2px] rounded-full [background:var(--aurora-lineal)]"
                  transition={muelle} />
              )}
            </button>
          ))}
        </nav>
      </header>

      <AvisoRelevo t={t} onIrA={onIrA} />
      <TarjetaError t={t} login={login} onTerminal={onTerminal} pueden={pueden} comoSigue={comoSigue} onElegir={onElegir} oficios={oficios} onParlamentar={onParlamentar} />
      <div className="min-h-0 flex-1">
        {pestana === 'arena' && arena ? <Arena {...arena} actual={t.id} /> : pestana === 'previa' ? <VistaPrevia t={t} linea={linea} onPedir={onSeguir} /> : pestana === 'revision' ? <Revision t={t} linea={linea} acciones={revision} /> : pestana === 'traza' ? <Desglose t={t} /> : <EnVivo t={t} linea={linea} onOlvidar={onOlvidar} />}
      </div>

      <Forja t={t} />
      {t.permiso && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} role="alertdialog" aria-label={`${t.motorNombre} pide permiso`}
          className="mx-4 mb-3 rounded-3 border border-atencion/50 bg-atencion-velo px-4 py-3">
          <p className="text-xs text-atencion">{t.motorNombre} te pide permiso</p>
          <p className="mt-0.5 text-[14px] text-texto">{t.permiso.titulo || 'Una acción sin descripción'}</p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {[...t.permiso.opciones].sort((a, b) => orden(a.tipo) - orden(b.tipo)).map((o, i) => (
              <button key={o.id} type="button" onClick={() => onResponder(o.id)} autoFocus={i === 0}
                className={cn('h-8 rounded-full px-3.5 text-[13px] font-medium transition-colors',
                  o.tipo === 'allow_once' ? 'bg-acento text-sobre-acento hover:opacity-90' : 'border border-linea-fuerte/60 text-texto-2 hover:bg-s2')}>
                {PERMISO[o.tipo] ?? o.nombre}
              </button>
            ))}
          </div>
        </motion.div>
      )}
      <Seguir t={t} onSeguir={onSeguir} onCorregir={onCorregir} />
    </div>
  )
}
const orden = (tipo: string) => ['allow_once', 'allow_always', 'reject_once', 'reject_always'].indexOf(tipo) + 1 || 9

function Accion({ icono: Icono, texto, onClick }: { icono: LucideIcon; texto: string; onClick(): void }) {
  return (
    <button type="button" onClick={onClick} title={texto} aria-label={texto}
      className="grid size-8 place-items-center rounded-full text-texto-3 transition-colors hover:bg-s2 hover:text-texto">
      <Icono className="size-4" strokeWidth={1.5} />
    </button>
  )
}

function EnVivo({ t, linea, onOlvidar }: { t: TareaTaller; linea: ItemLinea[] | undefined; onOlvidar?(memoria: string): Promise<unknown> | void }) {
  const caja = useRef<HTMLDivElement>(null)
  const pegado = useRef(true)
  const [cuantas, setCuantas] = useState(VENTANA)
  const [ancla, setAncla] = useState<number | null>(null)   // dónde se para la ventana si se sube a leer
  const total = linea?.length ?? 0
  useLayoutEffect(() => { const el = caja.current; if (el && pegado.current) el.scrollTop = el.scrollHeight }, [linea])
  if (!linea) return <p className="p-6 text-sm text-texto-3">Cargando lo que ha hecho…</p>
  const ventana = ventanaDe(linea, cuantas, ancla)
  const visibles = visiblesDe(linea, ventana)
  return (
    <div ref={caja} className="h-full space-y-2.5 overflow-y-auto px-5 py-4"
      onScroll={(e) => {
        const el = e.currentTarget
        const abajo = el.scrollHeight - el.scrollTop - el.clientHeight < 80
        pegado.current = abajo
        // al subir a leer, la ventana se para donde estaba: lo que llega después no te empuja
        setAncla(abajo ? null : total)
      }}>
      {ventana.hayAntes && (
        <button type="button" onClick={() => setCuantas((c) => c + VENTANA)}
          className="w-full rounded-3 border border-linea bg-s1/60 py-1.5 text-[12px] text-texto-2 transition-colors hover:bg-s2/60 hover:text-texto">
          Ver los {ventana.desde} anteriores
        </button>
      )}
      {linea.length === 0 && <p className="text-sm text-texto-3">{t.estado === 'preparando' ? 'Montando la copia aislada y despertando al motor…' : 'Todavía no hay nada.'}</p>}
      {visibles.map((i) => <Item key={i.clave} i={i} onOlvidar={onOlvidar} />)}
      {t.estado === 'trabajando' && linea.at(-1)?.tipo !== 'texto' && (
        <p className="flex items-center gap-2 text-xs text-texto-3"><LoaderCircle className="size-3.5 animate-spin" strokeWidth={1.75} />Trabajando</p>
      )}
    </div>
  )
}

export const Item = memo(function Item({ i, onOlvidar }: { i: ItemLinea; onOlvidar?(memoria: string): Promise<unknown> | void }) {
  switch (i.tipo) {
    case 'usuario': return <div className="rounded-3 border border-linea bg-s2/60 px-3.5 py-2.5 text-[13.5px] whitespace-pre-wrap text-texto">{i.texto}</div>
    case 'texto': return <div className="text-[14px] leading-[22px] text-texto"><Markdown texto={i.texto} /></div>
    case 'pensamiento': return <Pensamiento texto={i.texto} />
    case 'herramienta': return <Herramienta i={i} />
    case 'plan': return (
      <div className="rounded-3 border border-linea bg-s1/60 px-3.5 py-2.5">
        <ol className="space-y-1.5">
          {i.pasos.map((p, k) => (
            <li key={k} className="flex items-start gap-2 text-[13px]">
              {p.estado === 'completed' ? <CircleCheck className="mt-0.5 size-4 shrink-0 text-exito" strokeWidth={1.5} />
                : p.estado === 'in_progress' ? <LoaderCircle className="mt-0.5 size-4 shrink-0 animate-spin text-texto-2" strokeWidth={1.5} />
                : <Circle className="mt-0.5 size-4 shrink-0 text-texto-3" strokeWidth={1.5} />}
              <span className={cn(p.estado === 'completed' ? 'text-texto-3 line-through decoration-texto-3/40' : 'text-texto-2')}>{p.texto}</span>
            </li>
          ))}
        </ol>
      </div>)
    case 'fin': return (
      <div className="flex items-center gap-3 py-1.5 text-xs text-texto-3">
        <span className="h-px flex-1 bg-linea" />
        <span className="font-[450] text-texto-2">{motivoFin(i.motivo)} en {duracion(i.ms)}</span>
        <span className="grid size-4 place-items-center rounded-full" style={{ background: 'color-mix(in oklab, var(--luz) 16%, transparent)' }} aria-hidden>
          <CircleCheck className="size-3" strokeWidth={1.75} style={{ color: 'var(--luz)' }} />
        </span>
        <span className="h-px flex-1 bg-linea" />
      </div>)
    case 'fallo': return <div className="rounded-3 border border-peligro/40 bg-peligro-velo px-3.5 py-2.5 text-[13px] text-peligro">{i.mensaje}</div>
    case 'aprobado': return (
      <p className="flex items-center gap-2 text-[12px] text-texto-3" title="La tarea trabaja en una copia aislada: lo que no sale de ella lo apruebo yo, según su modo de acceso">
        <ShieldCheck className="size-3.5 shrink-0" strokeWidth={1.75} />Lo aprobé yo, dentro de la copia: {i.titulo}
      </p>)
    case 'reintento': {
      const r = leerReintento(i.ms, i.motivo)
      const Icono = r.tipo === 'espera' ? Hourglass : Shuffle
      return (
        <p className={cn('flex min-w-0 items-baseline gap-2 text-[12.5px]', r.tipo === 'espera' ? 'text-atencion' : 'text-texto-2')} title={i.motivo}>
          <Icono className="size-3.5 shrink-0 translate-y-0.5" strokeWidth={1.75} />
          <span className="min-w-0"><span className="font-[450]">{r.titulo}</span>
            {r.detalle && <span className="block truncate text-[12px] text-texto-3">{r.detalle}</span>}</span>
        </p>)
    }
    case 'herencia': return <FilaMeAcuerdo recuerdos={i.recuerdos} primero={i.primero} />
    case 'copia': return (
      <p className="flex items-baseline gap-2 text-[12px] text-atencion">
        <FolderOpen className="size-3.5 shrink-0 translate-y-0.5" strokeWidth={1.5} /><span className="min-w-0">{i.texto}</span>
      </p>)
    case 'relevo-contexto': return <FilaRelevo texto={i.texto} apagado={false} />
    case 'relevo-proveedor': return <FilaRelevo clase="proveedor" texto={i.texto} apagado={false} />
    case 'escalera': return <FilaRelevo clase="escalera" texto={i.texto} apagado={false} />
    case 'recibo': return i.estado === 'verificado' || i.estado === 'falla' || i.estado === 'sin-pruebas' ? <FilaRecibo estado={i.estado} texto={i.texto} /> : null
    case 'aprendido': return <FilaAprendido texto={i.texto} nuevo={i.nuevo} deshecho={i.deshecho} onDeshacer={onOlvidar ? () => onOlvidar(i.id) : undefined} />
  }
})

function Pensamiento({ texto }: { texto: string }) {
  const [abierto, setAbierto] = useState(false)
  return (
    <div className="text-[13px]">
      <button type="button" onClick={() => setAbierto((v) => !v)} aria-expanded={abierto} className="flex max-w-full items-center gap-1.5 text-texto-3 hover:text-texto-2">
        <ChevronRight className={cn('size-3.5 shrink-0 transition-transform', abierto && 'rotate-90')} strokeWidth={1.75} />
        <Brain className="size-3.5 shrink-0" strokeWidth={1.5} />
        <span className="truncate">{abierto ? 'Pensamiento' : texto.trim().split('\n')[0]}</span>
      </button>
      {abierto && <p className="mt-1.5 border-l border-linea pl-3 whitespace-pre-wrap text-texto-3">{texto.trim()}</p>}
    </div>
  )
}

function Herramienta({ i }: { i: Extract<ItemLinea, { tipo: 'herramienta' }> }) {
  const Icono = ICONO_CLASE[i.clase ?? ''] ?? Wrench
  return (
    <div className="flex items-start gap-2.5 rounded-2 px-1 py-0.5 text-[13px]">
      <Icono className="mt-0.5 size-4 shrink-0 text-texto-3" strokeWidth={1.5} />
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 items-baseline gap-1.5 text-texto-2">
          {(() => { const d = describirHerramienta(i); return (
            <>
              <span className="shrink-0">{d.texto}</span>
              {d.objeto && <span className="min-w-0 truncate font-mono text-[12px] text-texto" title={i.rutas?.join('\n')}>{d.objeto}</span>}
              {d.codigo && <code className="min-w-0 truncate rounded-1 bg-s2 px-1.5 py-px font-mono text-[12px] text-texto" title={d.codigo}>{d.codigo}</code>}
            </>
          ) })()}
        </p>
        {i.diff && (
          <div className="mt-1 flex flex-wrap gap-1.5">
            {i.diff.map((d) => {
              const c = contarLineas(d.antes, d.despues)
              return (
                <span key={d.ruta} className="inline-flex h-6 items-center gap-1.5 rounded-full border border-linea bg-s1/70 px-2 font-mono text-[11px]">
                  <span className="max-w-[220px] truncate text-texto-2">{d.ruta.split('/').pop()}</span>
                  <span className="text-exito">+{c.mas}</span><span className="text-peligro">−{c.menos}</span>
                </span>
              )
            })}
          </div>
        )}
      </div>
      {i.estado === 'completed' ? <Check className="mt-0.5 size-4 shrink-0 text-exito" strokeWidth={1.75} aria-label="Hecho" />
        : i.estado === 'failed' ? <X className="mt-0.5 size-4 shrink-0 text-peligro" strokeWidth={1.75} aria-label="Falló" />
        : <LoaderCircle className="mt-0.5 size-4 shrink-0 animate-spin text-texto-3" strokeWidth={1.75} aria-label="En curso" />}
    </div>
  )
}

export function Seguir({ t, onSeguir, onCorregir }: { t: TareaTaller; onSeguir(texto: string): Promise<boolean>; onCorregir?(texto: string): Promise<boolean> }) {
  const [texto, setTexto] = useState('')
  const enMarcha = activa(t)
  // Steering en caliente: con el motor trabajando, lo que escribes le corrige sin pararle (taller.ts → corregir).
  const corrige = enMarcha && !!onCorregir
  const bloqueado = enMarcha && !corrige
  const enviar = async () => {
    const q = texto.trim(); if (!q || bloqueado) return
    if (await (corrige ? onCorregir!(q) : onSeguir(q))) setTexto('')
  }
  return (
    <div className="px-4 pb-4">
      <div className="vidrio aurora-foco flex items-end gap-2 rounded-4 border px-3.5 py-2.5">
        <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={1} disabled={bloqueado}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void enviar() } }}
          placeholder={corrige ? `Corrige sin parar: ${t.motorNombre} sigue con tu cambio…` : enMarcha ? `${t.motorNombre} está trabajando…` : `Pídele algo más a ${t.motorNombre}…`}
          className="max-h-40 min-h-[24px] flex-1 resize-none bg-transparent py-0.5 text-[14px] text-texto outline-none placeholder:text-texto-3 [field-sizing:content] disabled:cursor-not-allowed" />
        <button type="button" onClick={() => void enviar()} disabled={!texto.trim() || bloqueado} aria-label={corrige ? 'Corregir sin parar' : 'Enviar'}
          className="grid size-8 shrink-0 place-items-center rounded-full bg-acento text-sobre-acento transition-opacity disabled:opacity-30">
          <ArrowUp className="size-4" strokeWidth={2} />
        </button>
      </div>
      {corrige && <p className="m-0 mt-1.5 px-1 text-[11.5px] text-texto-3">Tu corrección corta su turno y {t.motorNombre} sigue con ella en la misma sesión, sin perder lo hecho.</p>}
    </div>
  )
}
