// Memoria: buscar por significado, ver el DNI de cada recuerdo, olvidar con certificado y absorber fuentes nuevas. Sin
// búsqueda, lo último que aprendió tu mente (nunca una caja vacía). Olvidar se confirma en la propia ficha, en dos pasos,
// sin ventanas del sistema que congelen la app. Como página, abre por lo que choca y lo que vale hoy (LoQueValeHoy.tsx).
import { Brain, Check, Eye, Search, Share2, Trash2, Upload } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { BrainClient, Certificate, Memory } from '../lib/brain'
import { bridge, type AccionHecho, type EstadoMente, type Hechos } from '../lib/bridge'
import { MENTE } from '../lib/estado-mente'
import { cn } from '../lib/cn'
import { haceCuanto } from '../paginas/diario'
import { sinMarkdown } from '../lib/texto-plano'
import { Pared } from '../components/Pared'
import { Aviso, Pagina, Seccion, Vacio } from '../components/Pagina'
import { TraerHistorial } from './TraerHistorial'
import { LoQueValeHoy, PorAclarar } from './LoQueValeHoy'
import { explicarFallo } from './motor'
import { etiqueta, proveedorDe } from '../../main/motores/proveedor-persona'
import { vocablo } from '../lib/vocabulario'

// De dónde viene: el fichero, o la tarea y el proveedor de lo que aprendió una tarea («taller:<tarea>:<motor>», «Aprendí: …»).
const origen = (s: string) => {
  const t = /^taller:[a-z0-9]+:(.+)$/.exec(s)
  return t ? `Aprendido en una tarea con ${etiqueta(proveedorDe(t[1]))}` : s.split('/').pop() || s
}

export function MemoryPanel(props: { brain: BrainClient | null; estado?: EstadoMente; focusId: string | null; onFocus(id: string): void; onChanged(): void; comoPagina?: boolean }) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<Memory[]>([])
  const [sel, setSel] = useState<Memory | null>(null)
  const [cert, setCert] = useState<Certificate | null>(null)
  const [seguro, setSeguro] = useState(false)
  const [path, setPath] = useState('')
  const [msg, setMsg] = useState('')
  const [vuelta, setVuelta] = useState(0)   // algo entró en la memoria: la lista se vuelve a pedir
  const buscando = !!q.trim()
  // el equipo, si estás en uno: compartir un recuerdo es un acto tuyo, recuerdo a recuerdo
  const [equipo, setEquipo] = useState<string | null>(null)
  const [compartido, setCompartido] = useState<string | null>(null)
  useEffect(() => { void bridge.equipo.estado().then((e) => setEquipo(e.conectado ? (e.equipo || 'tu equipo') : null)).catch(() => {}) }, [])
  // lo que vale hoy, de ti y de todos tus proyectos: solo en la página (el panel lateral se queda en buscar)
  const [hoy, setHoy] = useState<Hechos | null>(null)
  useEffect(() => {
    if (!props.comoPagina || !props.brain) { setHoy(null); return }
    let vivo = true
    void bridge.mente.hechos({ todos: true }).then((d) => { if (vivo) setHoy(d) }, () => { if (vivo) setHoy(null) })
    return () => { vivo = false }
  }, [props.comoPagina, props.brain, vuelta])
  const mover = async (n: number, a: AccionHecho) => {
    try { await bridge.mente.hechoMover(n, a) } catch (e) { return explicarFallo(String((e as Error)?.message ?? e), 'tu memoria') }
    setVuelta((v) => v + 1); props.onChanged()
    return null
  }
  const historia = (n: number) => bridge.mente.hechoHistoria(n)
  const nombreIA = (m: string) => proveedorDe(m).nombre

  useEffect(() => { if (props.focusId && props.brain) void props.brain.memory(props.focusId).then((m) => { setSel(m); setSeguro(false) }).catch(() => {}) }, [props.focusId, props.brain])
  useEffect(() => {
    if (!props.brain) { setHits([]); return }
    // sin texto, el cerebro devuelve lo más reciente
    const t = setTimeout(() => void props.brain!.search(q.trim(), buscando ? 25 : 30).then(setHits).catch(() => setHits([])), buscando ? 220 : 0)
    return () => clearTimeout(t)
  }, [q, props.brain, vuelta])  // eslint-disable-line react-hooks/exhaustive-deps

  async function olvidar(m: Memory) {
    if (!props.brain) return
    if (!seguro) { setSeguro(true); return }
    setCert(await props.brain.forget(m.id)); setSel(null); setSeguro(false); setHits((h) => h.filter((x) => x.id !== m.id)); props.onChanged()
  }
  async function compartir(m: Memory) {
    const r = await bridge.equipo.compartir(m.text, m.kind)
    setCompartido(r.ok ? m.id : null); setMsg(r.ok ? `Compartido con ${equipo}.` : (r.error ?? 'No se pudo compartir.'))
  }
  async function absorber() {
    if (!props.brain || !path.trim()) return
    setMsg('Añadiendo a la memoria…')
    try { const r = await props.brain.ingest([path.trim()]); setMsg(`${r.added} recuerdos nuevos · ${r.memories.toLocaleString('es-ES')} en total`); setPath(''); props.onChanged() }
    catch (e) { setMsg(explicarFallo(String((e as Error)?.message ?? e), 'tu memoria')) }
  }
  const ahora = Date.now()

  const sinMemoria = !props.brain && props.estado !== 'conectando'
  const buscador = (
    <label className={cn('flex h-10 items-center gap-2 rounded-full border border-linea bg-s1/60 px-3.5 focus-within:border-foco', !props.comoPagina && 'm-3')}>
      <Search className="size-4 shrink-0 text-texto-3" strokeWidth={1.75} />
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Busca por significado: «lo que decidí del diseño»…" aria-label="Buscar en tu memoria"
        className="min-w-0 flex-1 bg-transparent text-[13.5px] text-texto outline-none placeholder:text-texto-3" />
    </label>
  )
  const ficha = sel && (
    <article aria-label="El DNI de este recuerdo" className="mb-3 grid gap-2.5 rounded-3 border border-acento/30 bg-[color-mix(in_oklab,var(--acento)_6%,transparent)] p-3.5">
      <p className="m-0 max-h-48 overflow-y-auto font-display text-[16px] leading-[1.45] whitespace-pre-wrap text-texto italic">{sel.text}</p>
      <p className="m-0 text-[12px] text-texto-3">{origen(sel.source)}, {haceCuanto(Date.parse(sel.ts), ahora)}. Confianza: {Math.round(sel.trust * 100)} %.</p>
      <div className="flex flex-wrap gap-2">
        {!props.comoPagina && <button type="button" onClick={() => props.onFocus(sel.id)} className="inline-flex h-7 items-center gap-1.5 rounded-full border border-linea px-3 text-[12px] text-texto-2 hover:text-texto"><Eye className="size-3.5" strokeWidth={1.75} />Verlo en el mapa</button>}
        {equipo && !sel.source.startsWith('equipo:') && (
          <button type="button" onClick={() => void compartir(sel)} disabled={compartido === sel.id}
            className="inline-flex h-7 items-center gap-1.5 rounded-full border border-linea px-3 text-[12px] text-texto-2 hover:text-texto disabled:opacity-50">
            <Share2 className="size-3.5" strokeWidth={1.75} />{compartido === sel.id ? 'Compartido' : `Compartir con ${equipo}`}
          </button>
        )}
        <button type="button" onClick={() => void olvidar(sel)} onBlur={() => setSeguro(false)}
          className={cn('inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[12px]', seguro ? 'bg-peligro text-sobre-peligro' : 'text-texto-3 hover:text-peligro')}>
          <Trash2 className="size-3.5" strokeWidth={1.75} />{seguro ? 'Olvidar para siempre' : 'Olvidar'}
        </button>
      </div>
    </article>
  )
  const certificado = cert && <p className="m-0 mb-3 flex items-center gap-1.5 rounded-2 bg-s2/60 px-3 py-2 text-[12px] text-texto-2"><Check className="size-3.5 text-exito" />Olvidado, con certificado (sha256 {cert.sha256.slice(0, 16)}…)</p>
  const vacia = !hits.length && !buscando && !!props.brain
  const lista = (
    <ol className="m-0 grid list-none gap-0 p-0">
      {hits.map((m) => (
        <li key={m.id}>
          <button type="button" onClick={() => { setSel(m); setSeguro(false); props.onFocus(m.id) }}
            className={cn('grid w-full gap-1 border-b border-dashed border-linea/70 px-1 py-2.5 text-left transition-colors hover:bg-s1/50', sel?.id === m.id && 'bg-s1/60')}>
            <span className="text-[12px] text-texto-3">{origen(m.source)}, {haceCuanto(Date.parse(m.ts), ahora)}</span>
            <span className={cn('line-clamp-3 leading-5 text-texto-2', props.comoPagina ? 'text-[14px]' : 'text-[13px]')}>{sinMarkdown(m.text)}</span>
          </button>
        </li>
      ))}
      {/* una sola verdad: si la memoria no responde ya lo dice el aviso de arriba; aquí no se contradice con «cargando» */}
      {!hits.length && (buscando || props.brain || props.estado === 'conectando') && !(vacia && props.comoPagina) && <li className="px-1 py-6 text-[13px] text-texto-3">{buscando ? 'Nada con ese significado. Prueba con otras palabras.' : props.brain ? 'Tu memoria aún no guarda nada. Trae aquí abajo tus conversaciones de ChatGPT o de Claude, o añade una carpeta.' : MENTE.conectando.titulo}</li>}
    </ol>
  )
  const traer = (
    <div className={cn('grid gap-1.5', !props.comoPagina && 'border-t border-linea p-3')}>
      {props.brain && <TraerHistorial onChanged={() => { setVuelta((v) => v + 1); props.onChanged() }} />}
      <div className="flex gap-2">
        <input value={path} onChange={(e) => setPath(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void absorber() }} placeholder="Añade una carpeta: ~/notas"
          aria-label="Carpeta o fichero que añadir a la memoria" className="h-9 min-w-0 flex-1 rounded-full border border-linea bg-s1/60 px-3.5 text-[13px] text-texto outline-none placeholder:text-texto-3 focus:border-foco" />
        <button type="button" onClick={() => void absorber()} disabled={!path.trim()} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-acento px-3.5 text-[12.5px] font-medium text-sobre-acento disabled:opacity-40"><Upload className="size-3.5" />{vocablo('anadirAMemoria')}</button>
      </div>
      {msg && <p className="m-0 px-1 text-[12px] text-texto-3">{msg}</p>}
    </div>
  )

  // en la interfaz de siempre, una página entera: la misma anatomía que el resto de Esme
  if (props.comoPagina) return (
    <Pagina titulo="Tu memoria" entrada="Lo que Esme recuerda de ti y de tu trabajo, cada cosa con su fuente. Tus IAs lo leen antes de contestar, y lo que olvides se borra con certificado.">
      {sinMemoria && (bridge.mode() === 'web'
        ? <Aviso tono="info" icono={Brain}>Tu memoria vive en tu ordenador, con la app de escritorio. Desde el navegador no se lee.</Aviso>
        : <Aviso tono="mal" titulo={MENTE.apagado.titulo} icono={Brain}>{MENTE.apagado.texto}</Aviso>)}
      {hoy && <PorAclarar datos={hoy} ahora={ahora} nombreIA={nombreIA} onMover={mover} />}
      {hoy && <LoQueValeHoy datos={hoy} ahora={ahora} nombreIA={nombreIA} onMover={mover} historia={historia} />}
      {!sinMemoria && buscador}
      {(ficha || certificado) && <div>{ficha}{certificado}</div>}
      {vacia ? (
        <Vacio icono={Brain} titulo="Tu memoria aún no guarda nada">
          Trae tus conversaciones de ChatGPT o de Claude, o añade una carpeta de notas. Desde ahí, tus IAs empiezan cada tarea sabiendo lo que ya decidiste.
        </Vacio>
      ) : !sinMemoria && (
        <Seccion titulo={buscando ? 'Con ese significado' : 'Lo último que guardó'} {...(hits.length ? { cuenta: hits.length } : {})}>{lista}</Seccion>
      )}
      {!sinMemoria && <Seccion titulo="Trae lo que ya sabes">{traer}</Seccion>}
    </Pagina>
  )

  return (
    <div className="flex h-full min-h-0 flex-col">
      {sinMemoria && <Pared titulo={MENTE.apagado.titulo} texto={MENTE.apagado.texto} icono={<Brain className="size-4" />} className="m-3" />}
      {buscador}
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {ficha}
        {certificado}
        <p className="m-0 mt-1 mb-2 px-1 text-[12px] text-texto-3">{buscando ? `${hits.length} ${hits.length === 1 ? 'recuerdo' : 'recuerdos'} con ese significado` : 'Lo último que guardó tu memoria'}</p>
        {lista}
      </div>
      {traer}
    </div>
  )
}
