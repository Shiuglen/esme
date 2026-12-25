// Ajustes › Cuenta (spec 2026-10-31-esme-dev-y-faro §4.2): entrar con tu cuenta de Esme por el navegador, ver quién eres
// y qué ves, las versiones de esta Esme (y el canal que escuchas) y «Contar algo». La cuenta no es obligatoria: sin ella
// Esme funciona entera. Los tokens no llegan nunca aquí: viven en el proceso principal; esta ventana ve estados, frases
// y el código que tienes que comprobar. Las piezas que pintan (TarjetaCuenta, TarjetaVersiones) no piden nada: así se
// ven en el laboratorio (?pieza=cuenta) con datos de ejemplo.
import { Aviso } from '../components/Pagina'
import { ArrowUpRight, Check, Copy, ExternalLink, KeyRound, LogOut, MonitorSmartphone, RefreshCw, RotateCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { toast } from 'sonner'
import { cn } from '../lib/cn'
import { faro, type Canal, type EstadoActualizar, type Faro, type InfoEdicion, type ModoActualizar, type ModoEntrada, type PaginaAbrir, type TipoOpinion, type VistaCuenta } from '../lib/faro'
import { MarcaEdicion } from '../shell/MarcaEdicion'
import { codigoParaLeer, comoConectar, comoTerminar, eligeModo, nombreCanal, nombreModo, quedan, SIN_LLAVERO, vistaActualizar, vistaFuera, type AccionActualizar } from './cuenta-textos'

const PAPEL = { usuario: 'Usuario', probador: 'Probador', equipo: 'Equipo de Esme', creador: 'Creador' } as const
const PLAN = { gratis: 'Gratis', colaborador: 'Colaborador', pro: 'Pro', equipo: 'Equipo' } as const
const TIPOS: { id: TipoOpinion; texto: string }[] = [{ id: 'fallo', texto: 'Un fallo' }, { id: 'idea', texto: 'Una idea' }, { id: 'otro', texto: 'Otra cosa' }]
const MAXIMO = 8000

const boton = 'justify-self-start rounded-3 bg-acento px-4 py-2 text-sm font-medium text-sobre-acento transition-opacity disabled:opacity-40'
const enlace = 'justify-self-start text-sm text-texto-3 underline decoration-linea-fuerte underline-offset-4 transition-colors hover:text-texto'
const campo = 'rounded-3 border border-linea bg-s1 px-3 py-2.5 text-[13.5px] text-texto outline-none placeholder:text-texto-3 focus:border-acento'
const titular = 'm-0 font-display text-[28px] leading-tight italic font-medium text-texto'
const TONO = { normal: 'text-texto-2', atencion: 'text-atencion', peligro: 'text-peligro' } as const

const abrir = (p: PaginaAbrir) => { void faro.cuenta.abrir(p).then((r) => { if (!r.ok) toast.error(r.motivo) }) }
const hostDe = (url: string) => { try { const u = new URL(url); return `${u.host}${u.pathname === '/' ? '' : u.pathname}` } catch { return url } }

/** La hora de ahora, renovada cada `ms` solo mientras el componente está a la vista (para una cuenta atrás). */
function useAhora(ms: number) {
  const [ahora, setAhora] = useState(Date.now)
  useEffect(() => { const t = setInterval(() => setAhora(Date.now()), ms); return () => clearInterval(t) }, [ms])
  return ahora
}

export function TuCuenta() {
  const [cuenta, setCuenta] = useState<VistaCuenta | null>(null)
  const [dirFaro, setDirFaro] = useState<Faro | null>(null)
  const [edicion, setEdicion] = useState<InfoEdicion | null>(null)
  const [abierto, setAbierto] = useState(true)
  useEffect(() => {
    void faro.cuenta.estado().then(setCuenta)
    void faro.cuenta.faro().then(setDirFaro)
    void faro.edicion().then(setEdicion)
    return faro.cuenta.onCambio((v) => { setCuenta(v); void faro.cuenta.faro().then(setDirFaro) })
  }, [])

  const entrar = async (modo?: ModoEntrada) => {
    const r = await faro.cuenta.entrar(undefined, modo)
    if (!r.ok) { toast.error(r.motivo); return }
    setAbierto(r.abierto)
    setCuenta(await faro.cuenta.estado())
  }

  return (
    <div className="grid gap-6">
      <section className="hoja grid gap-3 rounded-4 border border-linea p-6 max-sm:p-5" aria-label="Tu cuenta">
        <TarjetaCuenta cuenta={cuenta} abierto={abierto} onEntrar={() => void entrar()} onCodigo={() => void entrar('codigo')} />
        <DireccionFaro f={dirFaro} abiertaAlEmpezar={cuenta?.estado === 'sin-faro'} onCambio={(f, v) => { setDirFaro(f); setCuenta(v) }} />
      </section>

      <Versiones edicion={edicion} />

      {cuenta?.estado === 'dentro' && <ContarAlgo />}
    </div>
  )
}

/** Sin llavero de verdad en el sistema, la sesión solo vive mientras Esme está abierta: se dice, con qué hacer. */
function SinLlavero({ v }: { v: { sinLlavero?: true } }) {
  if (!v.sinLlavero) return null
  return <p className="m-0 flex max-w-[60ch] items-start gap-2 text-xs text-texto-3"><KeyRound className="mt-px size-3.5 shrink-0" strokeWidth={1.5} aria-hidden />{SIN_LLAVERO}</p>
}

/** Lo de dentro de la tarjeta de la cuenta, según su estado (sin la dirección del Faro). */
export function TarjetaCuenta({ cuenta, abierto, onEntrar, onCodigo }: { cuenta: VistaCuenta | null; abierto: boolean; onEntrar(): void; onCodigo?(): void }) {
  if (!cuenta) return <p className="m-0 text-[15px] text-texto-3">…</p>
  if (cuenta.estado === 'dentro') return <Dentro v={cuenta} />
  if (cuenta.estado === 'esperando') return <Esperando v={cuenta} abierto={abierto} onCodigo={onCodigo} />
  if (cuenta.estado === 'sin-faro') {
    return (
      <>
        <p className="m-0 text-xs text-texto-3">Tu cuenta de Esme</p>
        <h2 className={titular}>Sin Faro todavía</h2>
        <p className="m-0 max-w-[60ch] text-[15px] text-texto-2">El Faro es el servidor de cuentas y versiones de Esme. Sin él, Esme funciona entera; solo faltan la cuenta y las actualizaciones.</p>
        {cuenta.aviso && <p role="status" className="m-0 text-sm text-atencion">{cuenta.aviso}</p>}
      </>
    )
  }
  const f = vistaFuera(cuenta.causa)
  // La frase exacta del motivo solo se enseña cuando dice algo que la vista no dice ya (lo que contestó el Faro).
  const detalle = cuenta.aviso && (!cuenta.causa || cuenta.causa === 'rechazado' || cuenta.causa === 'otro-faro') ? cuenta.aviso : null
  return (
    <>
      <p className="m-0 text-xs text-texto-3">Tu cuenta de Esme</p>
      <h2 className={cn(titular, f.tono === 'peligro' && 'text-peligro')}>{f.titulo}</h2>
      <p className="m-0 max-w-[60ch] text-[15px] text-texto-2">{f.texto}</p>
      {detalle && <p role="status" className={cn('m-0 text-sm', TONO[f.tono === 'normal' ? 'atencion' : f.tono])}>{detalle}</p>}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <button type="button" onClick={onEntrar} className={cn(boton, 'inline-flex items-center gap-1.5')}>{f.boton} <ArrowUpRight className="size-4" strokeWidth={1.75} /></button>
        {f.sesiones && <button type="button" onClick={() => abrir('sesiones')} className={cn(enlace, 'inline-flex items-center gap-1.5')}><MonitorSmartphone className="size-3.5" strokeWidth={1.5} />Revisar tus dispositivos en la web</button>}
      </div>
      {!cuenta.causa && <p className="m-0 text-xs text-texto-3">No hace falta para usar Esme: tu memoria, tus IAs y tus tareas siguen igual sin cuenta.</p>}
      <SinLlavero v={cuenta} />
    </>
  )
}

function Dentro({ v }: { v: Extract<VistaCuenta, { estado: 'dentro' }> }) {
  const [saliendo, setSaliendo] = useState(false)
  const salir = async () => { setSaliendo(true); await faro.cuenta.salir(); setSaliendo(false); toast('Has salido de tu cuenta en este equipo.') }
  const { yo } = v
  const ficha = 'inline-flex h-6 items-center rounded-full border border-linea px-2.5 text-xs text-texto-2'
  return (
    <>
      <p className="m-0 text-xs text-texto-3">Tu cuenta de Esme</p>
      <div className="flex items-center gap-3.5">
        <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-full border border-linea bg-s2 font-display text-[21px] italic text-texto">
          {(yo.nombre || yo.correo).trim().charAt(0).toUpperCase()}
        </span>
        <div className="grid min-w-0 gap-0.5">
          <h2 className="m-0 truncate font-display text-[24px] leading-tight italic font-medium text-texto">{yo.nombre || yo.correo}</h2>
          {yo.nombre && <p className="m-0 truncate text-[13.5px] text-texto-2">{yo.correo}</p>}
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <span className={ficha}>Plan {PLAN[yo.plan] ?? yo.plan}</span>
        <span className={ficha}>{PAPEL[yo.papel] ?? yo.papel}</span>
      </div>
      {v.aviso && (
        <p role="status" className="m-0 flex items-start gap-2 text-sm text-atencion">
          <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-atencion" aria-hidden />{v.aviso}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1">
        <button type="button" onClick={() => abrir('sesiones')} className={cn(enlace, 'inline-flex items-center gap-1.5')}><MonitorSmartphone className="size-3.5" strokeWidth={1.5} />Tus dispositivos</button>
        <button type="button" onClick={() => abrir('cuenta')} className={cn(enlace, 'inline-flex items-center gap-1.5')}><ExternalLink className="size-3.5" strokeWidth={1.5} />Tu cuenta en la web</button>
        <button type="button" onClick={salir} disabled={saliendo} className={cn(enlace, 'inline-flex items-center gap-1.5')}><LogOut className="size-3.5" strokeWidth={1.5} />{saliendo ? 'Saliendo…' : 'Salir en este equipo'}</button>
      </div>
      <SinLlavero v={v} />
    </>
  )
}

/** La espera, con final (caduca en diez minutos): un punto que late mientras te espera a ti, en el navegador. */
function Baliza({ texto }: { texto: string }) {
  return (
    <p className="m-0 flex items-center gap-2 text-xs text-texto-3">
      <span className="size-1.5 shrink-0 rounded-full bg-atencion animate-[baliza_1.3s_ease-in-out_infinite]" aria-hidden />
      {texto}
    </p>
  )
}

export function Esperando({ v, abierto, rotulo = true, onCodigo }: {
  v: Extract<VistaCuenta, { estado: 'esperando' }>; abierto: boolean
  /** Sin rótulo cuando quien lo enseña ya lo titula. */ rotulo?: boolean
  /** Pasar a entrar con un código: el navegador está en otro equipo, o este no deja volver. */ onCodigo?(): void
}) {
  const ahora = useAhora(30_000)
  const [copiado, setCopiado] = useState(false)
  const copiar = (texto: string, que: string) => {
    void navigator.clipboard.writeText(texto).then(() => { if (que === 'código') { setCopiado(true); setTimeout(() => setCopiado(false), 1600) } else toast(`${que[0].toUpperCase()}${que.slice(1)} copiada`) }, () => toast.error('No se pudo copiar'))
  }
  if (v.via === 'navegador') {
    // Con un clic no hay nada que copiar ni que escribir: qué pulsar allí y en qué Faro (su nombre a la vista, para
    // comprobar que el navegador está en el tuyo), cuánto queda, y el resto en una fila callada. Copiar la dirección
    // solo hace falta si el navegador no se abrió: con él abierto, «Abrir otra vez» y «Usar un código» ya lo cubren.
    const host = (() => { try { return new URL(v.url).host } catch { return hostDe(v.url) } })()
    const quieto = 'inline-flex items-center gap-1.5 text-[13px] text-texto-3 underline decoration-linea underline-offset-4 transition-colors hover:text-texto'
    return (
      <>
        {rotulo && <p className="m-0 text-xs text-texto-3">Conectar este equipo</p>}
        <p className="m-0 max-w-[60ch] text-[15px] text-texto-2">{comoTerminar(abierto, host)}</p>
        {!abierto && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <button type="button" onClick={() => abrir('conectar')} className={cn(boton, 'inline-flex items-center gap-1.5')}><ArrowUpRight className="size-4" strokeWidth={1.75} />Abrir la página del Faro</button>
            <button type="button" onClick={() => copiar(v.url, 'dirección')} className={quieto}><Copy className="size-3.5" strokeWidth={1.5} />Copiar la dirección</button>
          </div>
        )}
        <Baliza texto={`Esperando a que pulses «Entrar en Esme» · ${quedan(v.caduca, ahora)}`} />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {abierto && <button type="button" onClick={() => abrir('conectar')} className={quieto}>Abrir otra vez</button>}
          {onCodigo && <button type="button" onClick={onCodigo} title="Si el navegador está en otro equipo, o este no deja volver a Esme" className={quieto}>Usar un código</button>}
          <button type="button" onClick={() => { void faro.cuenta.cancelar() }} className={quieto}>Cancelar</button>
        </div>
        <SinLlavero v={v} />
      </>
    )
  }
  return (
    <>
      {rotulo && <p className="m-0 text-xs text-texto-3">Conectar este equipo</p>}
      <p className="m-0 max-w-[60ch] text-[15px] text-texto-2">
        {comoConectar(abierto)}
      </p>
      <div className="flex flex-wrap items-center gap-3 justify-self-start rounded-4 border border-linea bg-s1/60 py-3 pr-3 pl-5">
        <p className="m-0 font-mono text-[34px] leading-none font-medium tracking-[0.12em] whitespace-nowrap text-texto tabular-nums" aria-label={`Código: ${codigoParaLeer(v.codigo)}`}>{v.codigo}</p>
        <button type="button" onClick={() => copiar(v.codigo, 'código')} aria-label="Copiar el código"
          className="inline-flex h-8 items-center gap-1.5 rounded-3 border border-linea px-2.5 text-[13px] text-texto-2 transition-colors hover:text-texto">
          {copiado ? <Check className="size-3.5" strokeWidth={2} /> : <Copy className="size-3.5" strokeWidth={1.5} />}{copiado ? 'Copiado' : 'Copiar'}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <button type="button" onClick={() => abrir('conectar')} className={cn(enlace, 'inline-flex items-center gap-1.5 text-texto-2')}><ArrowUpRight className="size-3.5" strokeWidth={1.75} />{abierto ? 'Abrir la página otra vez' : 'Abrir la página del Faro'}</button>
        <span className="font-mono text-xs text-texto-3 break-all">{hostDe(v.url)}</span>
        <button type="button" onClick={() => copiar(v.url, 'dirección')} className="inline-flex items-center gap-1 text-xs text-texto-3 hover:text-texto"><Copy className="size-3" strokeWidth={1.5} />Copiar la dirección</button>
      </div>
      <Baliza texto={`Esperando a que lo confirmes · ${quedan(v.caduca, ahora)}`} />
      <button type="button" onClick={() => { void faro.cuenta.cancelar() }} className={enlace}>Cancelar</button>
      <SinLlavero v={v} />
    </>
  )
}

function DireccionFaro({ f, abiertaAlEmpezar, onCambio }: { f: Faro | null; abiertaAlEmpezar: boolean; onCambio(f: Faro, v: VistaCuenta): void }) {
  const [editando, setEditando] = useState(false)
  const [texto, setTexto] = useState('')
  const [error, setError] = useState<string | null>(null)
  const abierta = editando || (abiertaAlEmpezar && f?.origen !== 'entorno')
  useEffect(() => { setTexto(f?.url ?? '') }, [f?.url])
  if (!f) return null
  const guardar = async () => {
    const r = await faro.cuenta.ponerFaro(texto)
    if (!r.ok) { setError(r.motivo); return }
    setError(null); setEditando(false); onCambio(r.faro, r.cuenta)
  }
  if (!abierta) {
    return (
      <p className="m-0 flex flex-wrap items-center gap-x-2 border-t border-linea pt-3 text-xs text-texto-3">
        <span>Faro: <span className="font-mono">{f.url ? hostDe(f.url) : 'ninguno'}</span>{f.origen === 'entorno' ? ' (lo fija ESME_FARO en este arranque)' : ''}</span>
        {f.origen !== 'entorno' && <button type="button" onClick={() => setEditando(true)} className="underline decoration-linea-fuerte underline-offset-4 hover:text-texto">Cambiar</button>}
      </p>
    )
  }
  return (
    <div className="grid gap-2 border-t border-linea pt-3">
      <label htmlFor="direccion-faro" className="text-sm font-medium text-texto">Dirección del Faro</label>
      <div className="flex flex-wrap gap-2">
        <input id="direccion-faro" value={texto} onChange={(e) => { setTexto(e.target.value); setError(null) }} spellCheck={false} inputMode="url"
          onKeyDown={(e) => { if (e.key === 'Enter') void guardar() }} placeholder="https://faro.ejemplo.com"
          className={cn(campo, 'min-w-0 flex-1 font-mono')} />
        <button type="button" onClick={guardar} className={boton}>Guardar</button>
        {editando && <button type="button" onClick={() => { setEditando(false); setError(null); setTexto(f.url ?? '') }} className={enlace}>Cancelar</button>}
      </div>
      {error && <Aviso tono="mal">{error}</Aviso>}
      <p className="m-0 text-xs text-texto-3">Con https. Cambiar de Faro cierra tu sesión en el anterior. Déjalo vacío para quitarlo.</p>
    </div>
  )
}

function Versiones({ edicion }: { edicion: InfoEdicion | null }) {
  const [e, setE] = useState<EstadoActualizar | null>(null)
  useEffect(() => {
    void faro.actualizar.estado().then(setE)
    return faro.actualizar.onCambio(setE)
  }, [])
  // Lista pero con el Taller trabajando: se vuelve a mirar cada poco, para que el botón se encienda cuando terminen.
  // Solo en ese caso y solo con esta pestaña abierta; el resto del tiempo no se pregunta nada.
  const esperandoAlTaller = e?.estado === 'lista' && e.taller > 0
  useEffect(() => {
    if (!esperandoAlTaller) return
    const t = setInterval(() => { void faro.actualizar.estado().then((x) => { if (x) setE(x) }) }, 15_000)
    return () => clearInterval(t)
  }, [esperandoAlTaller])
  if (!e) return null
  const actuar = async (tipo: AccionActualizar['tipo']) => {
    if (tipo === 'buscar') { const r = await faro.actualizar.buscar(); if (r) setE(r) }
    else if (tipo === 'descargar') { const r = await faro.actualizar.descargar(); if (r) setE(r) }
    else if (tipo === 'web') abrir('descargas')
    else { const r = await faro.actualizar.instalar(); if (!r.ok) toast.error(r.error) }
  }
  const ponerCanal = async (c: Canal) => {
    const r = await faro.actualizar.ponerCanal(c)
    if (!r.ok) { toast.error(r.motivo); return }
    setE(r.estado)
  }
  const ponerModo = async (m: ModoActualizar) => {
    const r = await faro.actualizar.ponerModo(m)
    if (!r.ok) { toast.error(r.motivo); return }
    setE(r.estado)
  }
  return <TarjetaVersiones e={e} edicion={edicion} onAccion={(t) => void actuar(t)} onCanal={(c) => void ponerCanal(c)} onModo={(m) => void ponerModo(m)} />
}

// Las notas de una versión vienen firmadas (su huella va en el manifiesto) y son Markdown. Sin HTML crudo y sin enlaces
// que naveguen: se leen aquí.
const NOTAS: Components = {
  h1: ({ children }) => <p className="m-0 font-medium text-texto">{children}</p>,
  h2: ({ children }) => <p className="m-0 font-medium text-texto">{children}</p>,
  h3: ({ children }) => <p className="m-0 font-medium text-texto">{children}</p>,
  p: ({ children }) => <p className="m-0">{children}</p>,
  ul: ({ children }) => <ul className="m-0 grid list-disc gap-1 pl-4">{children}</ul>,
  ol: ({ children }) => <ol className="m-0 grid list-decimal gap-1 pl-4">{children}</ol>,
  li: ({ children }) => <li className="marker:text-texto-3">{children}</li>,
  a: ({ children }) => <span className="underline decoration-linea-fuerte underline-offset-2">{children}</span>,
  img: () => null,
  code: ({ children }) => <code className="rounded-[4px] bg-s2 px-1 font-mono text-[12.5px]">{children}</code>,
}

/** Las versiones de esta Esme: su estado con palabras, su botón y el canal que escuchas. */
export function TarjetaVersiones({ e, edicion, onAccion, onCanal, onModo }: { e: EstadoActualizar; edicion: InfoEdicion | null; onAccion(t: AccionActualizar['tipo']): void; onCanal(c: Canal): void; onModo?(m: ModoActualizar): void }) {
  const [verNotas, setVerNotas] = useState(e.estado === 'lista')
  const v = vistaActualizar(e, Date.now())
  const notas = e.estado === 'disponible' || e.estado === 'lista' ? e.notas.trim() : ''
  const version = e.estado === 'disponible' || e.estado === 'lista' || e.estado === 'descargando' ? e.version : null
  const Icono = v.accion?.tipo === 'instalar' ? RotateCw : v.accion?.tipo === 'buscar' ? RefreshCw : v.accion?.tipo === 'web' ? ArrowUpRight : null
  return (
    <section className="grid gap-3" aria-label="Versiones">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="m-0 text-[15px] font-semibold text-texto">{edicion?.nombre ?? 'Esme'} <span className="font-normal text-texto-2 tabular-nums">{e.actual}</span></h3>
        <MarcaEdicion dev={edicion?.edicion === 'esme-dev'} />
        {edicion && !edicion.empaquetada && <span className="text-xs text-texto-3">desde el código</span>}
      </div>
      <div className={cn('grid gap-2 rounded-4 border p-4', v.tono === 'peligro' ? 'border-peligro/50' : v.tono === 'atencion' ? 'border-acento bg-acento-velo' : 'border-linea')}>
        <p className={cn('m-0 text-[15px] font-medium', v.tono === 'peligro' ? 'text-peligro' : 'text-texto')}>{v.titulo}</p>
        {v.detalle && <p className="m-0 text-[13.5px] text-texto-2">{v.detalle}</p>}
        {v.progreso !== null && (
          <div className="flex items-center gap-3">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-s2" role="progressbar" aria-valuenow={v.progreso} aria-valuemin={0} aria-valuemax={100} aria-label={`Descarga de la ${version ?? 'versión nueva'}`}>
              <div className="h-full rounded-full bg-acento transition-[width] duration-300" style={{ width: `${v.progreso}%` }} />
            </div>
            <span className="w-10 text-right text-xs text-texto-2 tabular-nums">{v.progreso} %</span>
          </div>
        )}
        {notas && (
          <div className="grid gap-1.5">
            <button type="button" onClick={() => setVerNotas((x) => !x)} aria-expanded={verNotas} className={cn(enlace, 'text-[13px]')}>{verNotas ? 'Ocultar las novedades' : `Qué trae la ${version}`}</button>
            {verNotas && (
              <div className="grid max-h-64 gap-1.5 overflow-y-auto rounded-3 border border-linea bg-s1/50 px-3.5 py-3 text-[13.5px] leading-relaxed text-texto-2">
                <ReactMarkdown remarkPlugins={[remarkGfm]} components={NOTAS} skipHtml>{notas}</ReactMarkdown>
              </div>
            )}
          </div>
        )}
        {v.accion && (
          <button type="button" onClick={() => v.accion && onAccion(v.accion.tipo)} disabled={v.accion.desactivada} className={cn(boton, 'mt-1 inline-flex items-center gap-1.5')}>
            {Icono && <Icono className="size-3.5" strokeWidth={1.75} />}{v.accion.texto}
          </button>
        )}
      </div>
      {e.canales.length > 1 ? (
        <div className="grid gap-1.5" role="radiogroup" aria-label="Canal de versiones">
          <p className="m-0 text-sm font-medium text-texto">Qué versiones recibes</p>
          <div className="flex flex-wrap gap-2">
            {e.canales.map((c) => (
              <button key={c} type="button" role="radio" aria-checked={e.canal === c} onClick={() => { if (e.canal !== c) onCanal(c) }}
                className={cn('grid gap-0.5 rounded-3 border px-3 py-2 text-left transition-colors', e.canal === c ? 'border-acento bg-acento-velo' : 'border-linea hover:border-linea-fuerte')}>
                <span className="text-[13.5px] font-medium text-texto">{nombreCanal(c).nombre}</span>
                <span className="text-xs text-texto-2">{nombreCanal(c).pista}</span>
              </button>
            ))}
          </div>
        </div>
      ) : <p className="m-0 text-xs text-texto-3">Canal {nombreCanal(e.canal).nombre.toLowerCase()}: {nombreCanal(e.canal).pista.charAt(0).toLowerCase() + nombreCanal(e.canal).pista.slice(1)}</p>}
      {onModo && eligeModo(e) && (
        <div className="grid gap-1.5" role="radiogroup" aria-label="Cómo se instalan las versiones">
          <p className="m-0 text-sm font-medium text-texto">Las versiones nuevas</p>
          <div className="flex flex-wrap gap-2">
            {(['sola', 'preguntar'] as const).map((m) => (
              <button key={m} type="button" role="radio" aria-checked={e.modo === m} onClick={() => { if (e.modo !== m) onModo(m) }}
                className={cn('grid gap-0.5 rounded-3 border px-3 py-2 text-left transition-colors', e.modo === m ? 'border-acento bg-acento-velo' : 'border-linea hover:border-linea-fuerte')}>
                <span className="text-[13.5px] font-medium text-texto">{nombreModo(m).nombre}</span>
                <span className="text-xs text-texto-2">{nombreModo(m).pista}</span>
              </button>
            ))}
          </div>
          {e.modo === 'sola' && e.forma === 'con-permiso' && <p className="m-0 text-xs text-texto-3">En tu sistema, instalar pide tu contraseña: se bajan solas y te avisa para reiniciar.</p>}
        </div>
      )}
    </section>
  )
}

function ContarAlgo() {
  const [tipo, setTipo] = useState<TipoOpinion>('fallo')
  const [texto, setTexto] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const enviar = async () => {
    setEnviando(true); setError(null)
    const r = await faro.opiniones.enviar({ tipo, texto })
    setEnviando(false)
    if (!r.ok) { setError(r.motivo); return }
    setTexto(''); toast.success('Gracias: ya está en el buzón del equipo.')
  }
  return (
    <section className="grid gap-2" aria-label="Contar algo">
      <h3 className="m-0 text-[15px] font-semibold text-texto">Contar algo</h3>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Qué es">
        {TIPOS.map((t) => (
          <button key={t.id} type="button" role="radio" aria-checked={tipo === t.id} onClick={() => setTipo(t.id)}
            className={cn('h-8 rounded-full border px-3 text-[13px] transition-colors', tipo === t.id ? 'border-acento bg-acento-velo text-texto' : 'border-linea text-texto-2 hover:text-texto')}>{t.texto}</button>
        ))}
      </div>
      <textarea value={texto} onChange={(e) => { setTexto(e.target.value); setError(null) }} rows={4} maxLength={MAXIMO} aria-label="Lo que quieres contar"
        placeholder={tipo === 'fallo' ? 'Qué hacías, qué esperabas y qué pasó.' : tipo === 'idea' ? 'Qué te gustaría que hiciera Esme.' : 'Lo que quieras contarnos.'}
        className={cn(campo, 'resize-y')} />
      {error && <Aviso tono="mal">{error}</Aviso>}
      <div className="flex items-center gap-3">
        <button type="button" disabled={!texto.trim() || enviando} onClick={enviar} className={boton}>{enviando ? 'Enviando…' : 'Enviar'}</button>
        <span className="text-xs text-texto-3 tabular-nums">{texto.length > MAXIMO * 0.8 ? `${texto.length.toLocaleString('es-ES')} / ${MAXIMO.toLocaleString('es-ES')}` : ''}</span>
      </div>
      <p className="m-0 text-xs text-texto-3">Va con tu versión, tu edición y tu sistema. Nada de tu memoria ni de tus ficheros.</p>
    </section>
  )
}
