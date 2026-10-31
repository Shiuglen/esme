// Ajustes › Cuenta (spec 2026-10-31-esme-dev-y-faro §4.2): entrar con tu cuenta de Esme por el navegador, ver quién eres
// y qué ves, las versiones de esta Esme (y el canal que escuchas) y «Contar algo». La cuenta no es obligatoria: sin ella
// Esme funciona entera. Los tokens no llegan nunca aquí: viven en el proceso principal.
import { ArrowUpRight, Copy, LogOut, RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { cn } from '../lib/cn'
import { faro, type Canal, type EstadoActualizar, type Faro, type InfoEdicion, type TipoOpinion, type VistaCuenta } from '../lib/faro'
import { ROTULO } from '../memoria/pintar'
import { nombreCanal, vistaActualizar, type AccionActualizar } from './cuenta-textos'

const PAPEL = { usuario: 'usuario', probador: 'probador', equipo: 'del equipo de Esme', creador: 'creador' } as const
const PLAN = { gratis: 'Gratis', colaborador: 'Colaborador', pro: 'Pro', equipo: 'Equipo' } as const
const TIPOS: { id: TipoOpinion; texto: string }[] = [{ id: 'fallo', texto: 'Un fallo' }, { id: 'idea', texto: 'Una idea' }, { id: 'otro', texto: 'Otra cosa' }]
const MAXIMO = 8000

const boton = 'justify-self-start rounded-3 bg-acento px-4 py-2 text-sm font-medium text-sobre-acento transition-opacity disabled:opacity-40'
const enlace = 'justify-self-start text-sm text-texto-3 underline decoration-linea-fuerte underline-offset-4 hover:text-texto'
const campo = 'rounded-3 border border-linea bg-s1 px-3 py-2.5 text-[13.5px] text-texto outline-none placeholder:text-texto-3 focus:border-acento'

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

  const entrar = async () => {
    const r = await faro.cuenta.entrar()
    if (!r.ok) { toast.error(r.motivo); return }
    setAbierto(r.abierto)
    setCuenta(await faro.cuenta.estado())
  }

  return (
    <div className="grid gap-6">
      <section className="hoja grid gap-3 rounded-4 border border-linea p-6" aria-label="Tu cuenta">
        <TarjetaCuenta cuenta={cuenta} abierto={abierto} onEntrar={entrar} />
        <DireccionFaro f={dirFaro} abiertaAlEmpezar={cuenta?.estado === 'sin-faro'} onCambio={(f, v) => { setDirFaro(f); setCuenta(v) }} />
      </section>

      <Versiones edicion={edicion} />

      {cuenta?.estado === 'dentro' && <ContarAlgo />}
    </div>
  )
}

/** Lo de dentro de la tarjeta de la cuenta, según su estado (sin la dirección del Faro). */
export function TarjetaCuenta({ cuenta, abierto, onEntrar }: { cuenta: VistaCuenta | null; abierto: boolean; onEntrar(): void }) {
  return (
    <>
      <p className="m-0 text-xs text-texto-3">Tu cuenta de Esme</p>
      {!cuenta ? <p className="m-0 text-[15px] text-texto-3">…</p>
        : cuenta.estado === 'dentro' ? <Dentro v={cuenta} />
        : cuenta.estado === 'esperando' ? <Esperando v={cuenta} abierto={abierto} />
        : cuenta.estado === 'fuera' ? (
          <>
            <h2 className="m-0 text-[28px] leading-tight italic font-medium text-texto" style={{ fontFamily: ROTULO }}>Entra con tu cuenta</h2>
            <p className="m-0 max-w-[60ch] text-[15px] text-texto-2">Se entra en el navegador, con tu passkey o con Google, y vuelves aquí sin escribir ninguna contraseña en la app. Con la cuenta te llegan las versiones nuevas y puedes contarnos lo que veas.</p>
            {cuenta.aviso && <p role="status" className="m-0 text-sm text-atencion">{cuenta.aviso}</p>}
            <button type="button" onClick={onEntrar} className={cn(boton, 'inline-flex items-center gap-1.5')}>Entrar con el navegador <ArrowUpRight className="size-4" strokeWidth={1.75} /></button>
            <p className="m-0 text-xs text-texto-3">No hace falta para usar Esme: tu mente, tus motores y tu Taller siguen igual sin cuenta.</p>
          </>
        ) : (
          <>
            <h2 className="m-0 text-[28px] leading-tight italic font-medium text-texto" style={{ fontFamily: ROTULO }}>Sin Faro todavía</h2>
            <p className="m-0 max-w-[60ch] text-[15px] text-texto-2">El Faro es el servidor de cuentas y versiones de Esme. Sin él, Esme funciona entera; solo faltan la cuenta y las actualizaciones.</p>
            {cuenta.aviso && <p role="status" className="m-0 text-sm text-atencion">{cuenta.aviso}</p>}
          </>
        )}
    </>
  )
}

function Dentro({ v }: { v: Extract<VistaCuenta, { estado: 'dentro' }> }) {
  const [saliendo, setSaliendo] = useState(false)
  const salir = async () => { setSaliendo(true); await faro.cuenta.salir(); setSaliendo(false); toast('Has salido de tu cuenta en este equipo.') }
  const { yo } = v
  return (
    <>
      <div className="flex items-center gap-3">
        <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full border border-linea bg-s2 text-[18px] text-texto" style={{ fontFamily: ROTULO }}>
          {(yo.nombre || yo.correo).trim().charAt(0).toUpperCase()}
        </span>
        <div className="grid min-w-0">
          <h2 className="m-0 truncate text-[22px] leading-tight font-medium text-texto">{yo.nombre || yo.correo}</h2>
          {yo.nombre && <p className="m-0 truncate text-[13.5px] text-texto-2">{yo.correo}</p>}
        </div>
      </div>
      <p className="m-0 text-[15px] text-texto-2">Plan {PLAN[yo.plan] ?? yo.plan} · {PAPEL[yo.papel] ?? yo.papel}</p>
      {v.aviso && <p role="status" className="m-0 text-sm text-atencion">{v.aviso}</p>}
      <button type="button" onClick={salir} disabled={saliendo} className={cn(enlace, 'inline-flex items-center gap-1.5')}><LogOut className="size-3.5" strokeWidth={1.5} />{saliendo ? 'Saliendo…' : 'Salir en este equipo'}</button>
    </>
  )
}

function Esperando({ v, abierto }: { v: Extract<VistaCuenta, { estado: 'esperando' }>; abierto: boolean }) {
  const minutos = Math.max(1, Math.round((v.caduca - Date.now()) / 60_000))
  const copiar = () => { void navigator.clipboard.writeText(v.url).then(() => toast('Dirección copiada'), () => toast.error('No se pudo copiar')) }
  return (
    <>
      <p className="m-0 text-[15px] text-texto-2">{abierto ? 'Se abrió tu navegador: comprueba que ves este mismo código y pulsa «Conectar».' : 'Abre esta dirección en tu navegador y comprueba que ves este mismo código:'}</p>
      <p className="m-0 font-mono text-[34px] leading-none font-medium tracking-[0.12em] whitespace-nowrap text-texto tabular-nums" aria-label={`Código ${v.codigo.split('').join(' ')}`}>{v.codigo}</p>
      {!abierto && (
        <p className="m-0 flex flex-wrap items-center gap-2 text-[13px] text-texto-2">
          <span className="font-mono break-all">{v.url}</span>
          <button type="button" onClick={copiar} className="inline-flex items-center gap-1 text-texto-3 hover:text-texto"><Copy className="size-3.5" strokeWidth={1.5} />Copiar</button>
        </p>
      )}
      <p className="m-0 flex items-center gap-2 text-xs text-texto-3">
        <span className="size-1.5 rounded-full bg-atencion animate-[baliza_1.3s_ease-in-out_infinite]" aria-hidden />
        Esperando a que lo confirmes · caduca en {minutos} {minutos === 1 ? 'minuto' : 'minutos'}
      </p>
      <button type="button" onClick={() => { void faro.cuenta.cancelar() }} className={enlace}>Cancelar</button>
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
      <p className="m-0 flex flex-wrap items-center gap-x-2 text-xs text-texto-3">
        <span>Faro: <span className="font-mono">{f.url ?? 'ninguno'}</span>{f.origen === 'entorno' ? ' (lo fija ESME_FARO en este arranque)' : ''}</span>
        {f.origen !== 'entorno' && <button type="button" onClick={() => setEditando(true)} className="underline decoration-linea-fuerte underline-offset-4 hover:text-texto">Cambiar</button>}
      </p>
    )
  }
  return (
    <div className="grid gap-2">
      <label htmlFor="direccion-faro" className="text-sm font-medium text-texto">Dirección del Faro</label>
      <div className="flex flex-wrap gap-2">
        <input id="direccion-faro" value={texto} onChange={(e) => { setTexto(e.target.value); setError(null) }} spellCheck={false} inputMode="url"
          onKeyDown={(e) => { if (e.key === 'Enter') void guardar() }} placeholder="https://faro.ejemplo.com"
          className={cn(campo, 'min-w-0 flex-1 font-mono')} />
        <button type="button" onClick={guardar} className={boton}>Guardar</button>
        {editando && <button type="button" onClick={() => { setEditando(false); setError(null); setTexto(f.url ?? '') }} className={enlace}>Cancelar</button>}
      </div>
      {error && <p role="alert" className="m-0 text-sm text-peligro">{error}</p>}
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
    else { const r = await faro.actualizar.instalar(); if (!r.ok) toast.error(r.error) }
  }
  const ponerCanal = async (c: Canal) => {
    const r = await faro.actualizar.ponerCanal(c)
    if (!r.ok) { toast.error(r.motivo); return }
    setE(r.estado)
  }
  return <TarjetaVersiones e={e} edicion={edicion} onAccion={(t) => void actuar(t)} onCanal={(c) => void ponerCanal(c)} />
}

/** Las versiones de esta Esme: su estado con palabras, su botón y el canal que escuchas. */
export function TarjetaVersiones({ e, edicion, onAccion, onCanal }: { e: EstadoActualizar; edicion: InfoEdicion | null; onAccion(t: AccionActualizar['tipo']): void; onCanal(c: Canal): void }) {
  const [verNotas, setVerNotas] = useState(false)
  const v = vistaActualizar(e, Date.now())
  const notas = e.estado === 'disponible' || e.estado === 'lista' ? e.notas.trim() : ''
  return (
    <section className="grid gap-3" aria-label="Versiones">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="m-0 text-[15px] font-semibold text-texto">{edicion?.nombre ?? 'Esme'} {e.actual}</h3>
        {edicion?.edicion === 'esme-dev' && <span className="rounded-full border border-atencion px-2 py-px text-[11px] font-medium tracking-[0.06em] text-atencion uppercase">Dev</span>}
        {edicion && !edicion.empaquetada && <span className="text-xs text-texto-3">desde el código</span>}
      </div>
      <div className={cn('grid gap-1.5 rounded-4 border p-4', v.tono === 'peligro' ? 'border-peligro/50' : v.tono === 'atencion' ? 'border-acento bg-acento-velo' : 'border-linea')}>
        <p className={cn('m-0 text-[15px] font-medium', v.tono === 'peligro' ? 'text-peligro' : 'text-texto')}>{v.titulo}</p>
        {v.detalle && <p className="m-0 text-[13.5px] text-texto-2">{v.detalle}</p>}
        {v.progreso !== null && (
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-s2" role="progressbar" aria-valuenow={v.progreso} aria-valuemin={0} aria-valuemax={100} aria-label="Descarga">
            <div className="h-full rounded-full bg-acento transition-[width] duration-300" style={{ width: `${v.progreso}%` }} />
          </div>
        )}
        {notas && (
          <>
            <button type="button" onClick={() => setVerNotas((x) => !x)} className={cn(enlace, 'text-[13px]')}>{verNotas ? 'Ocultar qué trae' : 'Qué trae'}</button>
            {verNotas && <p className="m-0 max-h-60 overflow-y-auto text-[13.5px] leading-relaxed whitespace-pre-wrap text-texto-2">{notas}</p>}
          </>
        )}
        {v.accion && (
          <button type="button" onClick={() => v.accion && onAccion(v.accion.tipo)} disabled={v.accion.desactivada} className={cn(boton, 'mt-1 inline-flex items-center gap-1.5')}>
            {v.accion.tipo === 'buscar' && <RefreshCw className="size-3.5" strokeWidth={1.75} />}{v.accion.texto}
          </button>
        )}
      </div>
      {e.canales.length > 1 ? (
        <div className="grid gap-1.5" role="radiogroup" aria-label="Canal de versiones">
          <p className="m-0 text-sm font-medium text-texto">Qué versiones recibes</p>
          <div className="flex flex-wrap gap-2">
            {e.canales.map((c) => (
              <button key={c} type="button" role="radio" aria-checked={e.canal === c} onClick={() => { if (e.canal !== c) onCanal(c) }}
                className={cn('grid gap-0.5 rounded-3 border px-3 py-2 text-left', e.canal === c ? 'border-acento bg-acento-velo' : 'border-linea hover:border-linea-fuerte')}>
                <span className="text-[13.5px] font-medium text-texto">{nombreCanal(c).nombre}</span>
                <span className="text-xs text-texto-2">{nombreCanal(c).pista}</span>
              </button>
            ))}
          </div>
        </div>
      ) : <p className="m-0 text-xs text-texto-3">Canal: {nombreCanal(e.canal).nombre}. {nombreCanal(e.canal).pista}</p>}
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
            className={cn('h-8 rounded-full border px-3 text-[13px]', tipo === t.id ? 'border-acento bg-acento-velo text-texto' : 'border-linea text-texto-2 hover:text-texto')}>{t.texto}</button>
        ))}
      </div>
      <textarea value={texto} onChange={(e) => { setTexto(e.target.value); setError(null) }} rows={4} maxLength={MAXIMO} aria-label="Lo que quieres contar"
        placeholder={tipo === 'fallo' ? 'Qué hacías, qué esperabas y qué pasó.' : tipo === 'idea' ? 'Qué te gustaría que hiciera Esme.' : 'Lo que quieras contarnos.'}
        className={cn(campo, 'resize-y')} />
      {error && <p role="alert" className="m-0 text-sm text-peligro">{error}</p>}
      <div className="flex items-center gap-3">
        <button type="button" disabled={!texto.trim() || enviando} onClick={enviar} className={boton}>{enviando ? 'Enviando…' : 'Enviar'}</button>
        <span className="text-xs text-texto-3 tabular-nums">{texto.length > MAXIMO * 0.8 ? `${texto.length.toLocaleString('es-ES')} / ${MAXIMO.toLocaleString('es-ES')}` : ''}</span>
      </div>
      <p className="m-0 text-xs text-texto-3">Va con tu versión, tu edición y tu sistema. Nada de tu mente ni de tus ficheros.</p>
    </section>
  )
}
