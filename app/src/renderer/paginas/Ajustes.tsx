// Ajustes: con qué trabaja Esme (tus IAs: lo conectado, lo de tu ordenador y un buscador de todas las demás), tu
// presupuesto y la apariencia. Se habla de proveedores y suscripciones, nunca de CLIs: Esme es el harness (operador, 9-nov).
// Las claves van al llavero del sistema y nunca vuelven a la interfaz; las suscripciones las abres tú en su CLI oficial.
import { Check, ChevronDown, KeyRound, Search, ShieldAlert, Wallet } from 'lucide-react'
import { Bicho } from '../marca/SerVista'
import { motion } from 'motion/react'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { RegistroPrueba } from '../v1/RegistroPrueba'
import { fmtUSD } from '../chat/formatos'
import { bridge, EVENTO_MOTORES, type AgenteMente, type AlCerrar, type EstadoUso, type MotorDetectado, type MotorTaller } from '../lib/bridge'
import { cn } from '../lib/cn'
import { Espejo } from './Espejo'
import { Apariencia, type Pieles } from './Apariencia'
import { TuPlan } from './TuPlan'
import { TuCuenta } from './TuCuenta'
import { tomarPestana } from '../lib/ir'
import { useMuelle } from '../tinta/movimiento'
import { EntrarAgente } from './EntrarAgente'
import { CuentasIA } from './CuentasIA'
import { TusConexiones } from './TusConexiones'
import { puertaDeMotor } from '../../main/conexiones/fichas'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { TintaVista } from '../marca/PuntoVista'
import { useVersiones, VersionDeAgente } from './VersionAgente'
import { dicho, etiqueta, proveedorDe } from '../../main/motores/proveedor-persona'
import { ClienteCerebro } from '../../main/mente/cliente'
import { conexionGuardada, guardarConexion, olvidarConexion } from '../lib/mente-web'
import { pestanaAjustesVisible, pestanasAjustes, useLaboratorio, type PestanaAjustes } from '../v1/funciones-lab'
import { guardarLaboratorio } from '../v1/interfaz'

type Pestana = PestanaAjustes
/** La pestaña que pidió otra parte de la app (p. ej. «Cuenta» desde el aviso de actualizaciones). */
const pedida = (): Pestana | null => { const p = tomarPestana('ajustes'); return pestanasAjustes(true).some((x) => x.id === p) ? p as Pestana : null }
function Segmentos<T extends string>({ valor, opciones, onCambio, id }: { valor: T; opciones: { id: T; texto: string }[]; onCambio(v: T): void; id: string }) {
  const muelle = useMuelle({ stiffness: 520, damping: 40 })
  return (
    <div role="tablist" className="inline-flex max-w-full flex-wrap gap-0.5 justify-self-start vidrio rounded-3 border p-1">
      {opciones.map((o) => (
        <button key={o.id} type="button" role="tab" aria-selected={valor === o.id} onClick={() => onCambio(o.id)}
          className={cn('relative h-8 rounded-2 px-3.5 text-[13px] font-medium transition-colors', valor === o.id ? 'text-texto' : 'text-texto-2 hover:text-texto')}>
          {valor === o.id && <motion.span layoutId={`seg-${id}`} className="absolute inset-0 rounded-2 bg-s3" transition={muelle} />}
          <span className="relative">{o.texto}</span>
        </button>
      ))}
    </div>
  )
}

function Fila({ icono, titulo, sub, derecha, children }: { icono: React.ReactNode; titulo: React.ReactNode; sub?: React.ReactNode; derecha?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="grid gap-3 border-b border-linea px-4 py-3.5 last:border-b-0">
      <div className="flex items-center gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-2 bg-s2 text-texto-2">{icono}</span>
        <div className="grid min-w-0 gap-0.5"><span className="truncate text-sm font-medium text-texto">{titulo}</span>{sub && <span className="truncate text-xs text-texto-3">{sub}</span>}</div>
        {derecha && <div className="ml-auto flex shrink-0 items-center gap-2">{derecha}</div>}
      </div>
      {children}
    </div>
  )
}

const Caja = ({ children, className }: { children: React.ReactNode; className?: string }) => <div className={cn('overflow-hidden rounded-3 vidrio halo border', className)}>{children}</div>
const Pastilla = ({ children, className, title }: { children: React.ReactNode; className?: string; title?: string }) => <span title={title} className={cn('inline-flex h-6 items-center gap-1 rounded-full border border-linea px-2.5 text-xs font-medium text-texto-2', className)}>{children}</span>

function CatalogoRegistro() {
  // El registro ACP en la mano: buscar, instalar de verdad, ver el detalle correr y qué quedó en el equipo.
  const [motores, setMotores] = useState<MotorTaller[]>([])
  const [busca, setBusca] = useState('')
  const [instalando, setInstalando] = useState<string | null>(null)
  const [hilo, setHilo] = useState<{ id: string; texto: string } | null>(null)
  const refrescar = () => void bridge.taller.motores().then(setMotores)
  useEffect(() => {
    refrescar()
    return bridge.taller.onInstalacion((p) => setHilo((a) => (a && a.id === p.id ? { id: p.id, texto: (a.texto + (p.trozo ?? '')).slice(-400) } : { id: p.id, texto: p.trozo ?? '' })))
  }, [])
  const registro = useMemo(() => {
    const del = motores.filter((m) => m.via === 'registro')
    const q = busca.trim().toLowerCase()
    return q ? del.filter((m) => `${m.nombre} ${m.id}`.toLowerCase().includes(q)) : del
  }, [motores, busca])
  const instalar = (id: string) => {
    setInstalando(id); setHilo(null)
    void bridge.taller.instalarMotor(id).then((r) => {
      setInstalando((v) => (v === id ? null : v)); refrescar()
      if (r.ok) toast(`${r.nombre} instalado de verdad`)
      else toast.error(r.error)
    })
  }
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="m-0 max-w-[60ch] text-[13px] text-pretty text-texto-3">Agentes que otros ya escribieron y que Esme sabe lanzar. «Instalar» lo instala aquí mismo y ves cómo va.</p>
        <label className="relative grid">
          <Search className="pointer-events-none absolute top-2.5 left-2.5 size-3.5 text-texto-3" aria-hidden />
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Busca un agente" aria-label="Busca un agente de la comunidad"
            className="h-9 w-[240px] rounded-2 border border-linea bg-s1 pr-3 pl-8 text-[13px] text-texto outline-none placeholder:text-texto-3 focus:border-linea-fuerte" />
        </label>
      </div>
      <div className="max-h-[440px] overflow-y-auto rounded-3 border border-linea">
        {registro.slice(0, 60).map((m) => (
          <Fila key={m.id} icono={<Bicho de={m.id} tamaño={17} />} titulo={m.nombre} sub={m.login}
            derecha={instalando === m.id ? <Pastilla className="animate-pulse text-texto-2">instalando…</Pastilla>
              : m.instalado ? (m.credencia
                ? <Pastilla className="text-luz"><KeyRound className="size-3.5" />con tu llave</Pastilla>
                : <Pastilla className="text-texto"><Check className="size-3.5" />instalado</Pastilla>)
              : m.instalacion ? <button type="button" onClick={() => instalar(m.id)} className="h-8 shrink-0 rounded-2 border px-3 text-[12.5px] text-texto transition-colors hover:bg-s2">Instalar</button>
              : <Pastilla className="text-texto-3">manual</Pastilla>}>
            {instalando === m.id && hilo?.id === m.id && hilo.texto && (
              <pre className="m-0 mb-1 max-h-20 overflow-y-auto rounded-2 bg-s2 px-3 py-1.5 text-[11px] leading-4 break-all whitespace-pre-wrap text-texto-3">
                {hilo.texto.split('\n').filter(Boolean).slice(-6).join('\n')}
              </pre>
            )}
          </Fila>
        ))}
        {registro.length === 0 && <p className="m-0 p-5 text-sm text-texto-3">{busca.trim() ? 'Ningún agente con ese nombre.' : bridge.mode() === 'web' ? 'Los agentes de la comunidad se ven en la app de escritorio.' : 'Todavía no ha llegado la lista. Vuelve a abrir esta sección en un momento.'}</p>}
      </div>
    </div>
  )
}

/** Tus IAs: una sola superficie. Arriba lo conectado, con lo que queda de cada ventana; luego lo que vive en este
 *  ordenador; y un buscador de todas las IAs que Esme sabe usar (tus suscripciones, cualquier proveedor con tu clave y tu
 *  propia dirección), que se conectan ahí mismo. Antes eran cinco pestañas (conexiones, claves, suscripción, catálogo y
 *  ordenador) que contaban lo mismo de cinco maneras. */
function Motores() {
  const [motores, setMotores] = useState<MotorDetectado[]>([])
  // los del registro que instaló Esme: también son tuyos (el Taller y «Tus cuentas» los cuentan; aquí también)
  const [delRegistro, setDelRegistro] = useState<MotorTaller[]>([])
  const [llavero, setLlavero] = useState<{ secure: boolean; backend: string } | null>(null)
  const { versiones, recargar: recargarVersiones } = useVersiones()
  const refrescar = () => { void bridge.motores.detectar().then(setMotores) }
  useEffect(() => {
    refrescar(); void bridge.keys.status().then(setLlavero)
    const registro = () => void bridge.taller.motores().then((ms) => setDelRegistro(ms.filter((m) => m.via === 'registro' && m.instalado))).catch(() => {})
    registro(); addEventListener(EVENTO_MOTORES, registro)
    return () => removeEventListener(EVENTO_MOTORES, registro)
  }, [])

  // un proveedor sale una vez: el binario oficial de Claude y su adaptador son tu misma suscripción
  const sinDuplicar = motores.filter((m, _, todos) => m.id !== 'claude' || !todos.some((x) => x.id === 'claude-code' && (x.instalado || !m.instalado)))
  // un instalado por Esme que ya es el programa de un proveedor (Codex, Grok Build) sale en su tarjeta, no dos veces
  const programas = [...sinDuplicar.filter((m) => m.instalado), ...delRegistro.filter((m) => !puertaDeMotor(m.id) && !sinDuplicar.some((x) => x.id === m.id)).map((m) => ({ ...m, deEsme: true as const }))]

  return (
    <div className="grid gap-6">
      {/* sin llavero no se guarda ninguna clave: se dice antes de que alguien pegue una (en el navegador no aplica) */}
      {llavero && !llavero.secure && bridge.mode() === 'electron' && (
        <p role="alert" className="m-0 flex items-start gap-2 rounded-3 border border-atencion/40 bg-atencion/10 px-3.5 py-2.5 text-[13px] text-pretty text-texto">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-atencion" strokeWidth={1.75} aria-hidden />
          <span>Tu sistema no tiene un llavero activo, así que Esme no puede guardar claves cifradas. Activa el de tu escritorio (gnome-keyring o KWallet) y vuelve a abrir Esme.</span>
        </p>)}

      <TusConexiones alCambiar={refrescar} />

      {/* lo que el panel no cuenta: los agentes con su propia configuración y la versión de cada programa */}
      {programas.length > 0 && (
        <Collapsible>
          <CollapsibleTrigger className="group inline-flex items-center gap-1 text-[13px] text-texto-2 hover:text-texto">
            Los programas en tu ordenador<span className="tabular-nums text-texto-3">{programas.length}</span><ChevronDown className="size-4 transition-transform group-data-[state=open]:rotate-180" aria-hidden />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <Caja className="mt-3">
              {programas.map((c) => 'deEsme' in c
                ? <Fila key={c.id} icono={<TintaVista motor={c.id} px={22} estado="lista" />} titulo={etiqueta(proveedorDe(c.id, null, c.nombre))} sub="Agente con su propia configuración, instalado por Esme" derecha={<Pastilla>instalado</Pastilla>} />
                : <Fila key={c.id} icono={<TintaVista motor={c.id} px={22} estado="lista" />} titulo={etiqueta(proveedorDe(c.id, null, c.nombre))} sub={<span title={c.ruta ?? undefined}>{proveedorDe(c.id, null, c.nombre).forma === 'agente' ? 'Agente con su propia configuración, en este ordenador' : `Esme usa el programa oficial (${c.nombre}) con ${dicho(proveedorDe(c.id))}`}</span>} derecha={<Pastilla>en tu ordenador</Pastilla>}>
                    <div className="pl-11"><EntrarAgente motor={c.id} nombre={c.nombre} /><VersionDeAgente id={c.id} nombre={c.nombre} v={versiones[c.id]} onCambio={recargarVersiones} /></div>
                  </Fila>)}
            </Caja>
          </CollapsibleContent>
        </Collapsible>
      )}
      {/* instalado no es lo mismo que listo: aquí se comprueba si cada uno puede trabajar ahora (cuenta y cuota) */}
      <CuentasIA />
      {/* los agentes que la comunidad ya escribió, para quien quiera más: plegado, que no es lo primero */}
      <Collapsible>
        <CollapsibleTrigger className="group inline-flex items-center gap-1 text-[13px] text-texto-2 hover:text-texto">
          Más agentes de la comunidad<ChevronDown className="size-4 transition-transform group-data-[state=open]:rotate-180" aria-hidden />
        </CollapsibleTrigger>
        <CollapsibleContent className="pt-3"><CatalogoRegistro /></CollapsibleContent>
      </Collapsible>
    </div>
  )
}

function Presupuesto() {
  const [estado, setEstado] = useState<EstadoUso | null>(null)
  const [diario, setDiario] = useState(''), [mensual, setMensual] = useState('')
  useEffect(() => { void bridge.uso.estado().then((e) => { setEstado(e); if (e) { setDiario(e.presupuesto.diarioUSD ? String(e.presupuesto.diarioUSD) : ''); setMensual(e.presupuesto.mensualUSD ? String(e.presupuesto.mensualUSD) : '') } }) }, [])
  const guardar = async () => {
    const e = await bridge.uso.presupuesto({ diarioUSD: Number(diario) || undefined, mensualUSD: Number(mensual) || undefined, avisos: estado?.presupuesto.avisos ?? [0.5, 0.8, 1] })
    if (e) { setEstado(e); toast.success('Presupuesto guardado') }
  }
  if (!estado) return <Caja><p className="m-0 p-6 text-sm text-texto-3">{bridge.mode() === 'web' ? 'El presupuesto se gestiona en la app de escritorio.' : 'Cargando…'}</p></Caja>
  const campo = (etq: string, v: string, set: (s: string) => void, gasto: number) => (
    <label className="grid gap-1.5">
      <span className="text-xs text-texto-3">{etq} · llevas {fmtUSD(gasto)}</span>
      <span className="flex h-10 items-center gap-1 rounded-2 border border-linea bg-fondo px-3 focus-within:border-linea-fuerte"><span className="text-texto-3">$</span>
        <input inputMode="decimal" value={v} onChange={(e) => set(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="sin tope" className="min-w-0 flex-1 bg-transparent text-sm outline-none tabular-nums placeholder:text-texto-3" /></span>
    </label>)
  return (
    <div className="grid max-w-[560px] gap-4">
      <p className="m-0 text-sm text-texto-2">Esme te avisa al llegar al {estado.presupuesto.avisos.map((a) => `${Math.round(a * 100)} %`).join(', ')} de tus topes. Al 100 % te pregunta antes de seguir gastando.</p>
      <Caja className="grid gap-4 p-4">
        <div className="grid grid-cols-2 gap-3">{campo('Tope diario', diario, setDiario, estado.hoyUSD)}{campo('Tope mensual', mensual, setMensual, estado.mesUSD)}</div>
        <div className="flex justify-end"><button type="button" onClick={guardar} className="h-9 rounded-2 bg-acento px-4 text-sm font-medium text-sobre-acento">Guardar presupuesto</button></div>
      </Caja>
    </div>
  )
}

// Qué hace Esme al cerrar su ventana: quedarse junto al reloj para que tu equipo siga trabajando, o cerrarse del todo.
/** «Funciones de laboratorio»: lo que aún no sirve a quien llega, aparcado; nada se borra. Qué entra: v1/funciones-lab.ts. */
function FuncionesDeLaboratorio() {
  const lab = useLaboratorio()
  return (
    <section className="vidrio grid gap-3 rounded-4 border p-5" aria-label="Funciones de laboratorio">
      <h3 className="m-0 text-sm font-semibold">Funciones de laboratorio</h3>
      <p className="m-0 max-w-[620px] text-[13px] leading-5 text-texto-2">Lo que aún está a medias: los diseños, las peticiones y los módulos de Extensiones, analizar un programa, personalizar el espacio y la interfaz clásica. Apagado, no estorba; encendido, vuelve todo tal cual estaba.</p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" aria-pressed={lab} onClick={() => guardarLaboratorio(!lab)}
          className={lab ? 'rounded-full bg-acento px-4 py-1.5 text-[13px] font-medium text-sobre-acento' : 'rounded-full border border-linea px-4 py-1.5 text-[13px] text-texto'}>
          {lab ? 'Apagar el laboratorio' : 'Encender el laboratorio'}
        </button>
      </div>
    </section>
  )
}

function Sistema() {
  const [v, setV] = useState<AlCerrar | null>(null)
  useEffect(() => { void bridge.ajustes.alCerrar().then(setV) }, [])
  const poner = async (n: AlCerrar) => { setV(n); const r = await bridge.ajustes.ponerAlCerrar(n); if (!r.ok) toast.error(r.error) }
  const AYUDA: Record<AlCerrar, string> = {
    auto: 'Si tienes tareas programadas o agentes trabajando, Esme se queda junto al reloj para hacerlos. Si no, se cierra.',
    siempre: 'Esme se queda siempre junto al reloj al cerrar la ventana. Para cerrarla del todo: su icono → Salir del todo.',
    nunca: 'Esme se cierra del todo al cerrar la ventana, aunque haya tareas programadas: no se harán hasta que la abras.',
  }
  return (
    <div className="grid gap-5">
    <RegistroPrueba />
    <Lanzador />
    <FuncionesDeLaboratorio />
    <MenteCompartida />
    <section className="vidrio grid gap-3 rounded-4 border p-5">
      <h3 className="m-0 text-sm font-semibold">Al cerrar la ventana</h3>
      {v === null ? <span className="h-10 w-72 animate-pulse rounded-3 bg-s2/70" /> : (
        <>
          <Segmentos<AlCerrar> id="al-cerrar" valor={v} onCambio={(n) => void poner(n)} opciones={[{ id: 'auto', texto: 'Si hay trabajo pendiente' }, { id: 'siempre', texto: 'Quedarse siempre' }, { id: 'nunca', texto: 'Cerrarse del todo' }]} />
          <p className="m-0 max-w-[620px] text-[13px] leading-5 text-texto-2">{AYUDA[v]}</p>
        </>
      )}
    </section>
    </div>
  )
}

// El lanzador: Esme desde cualquier app con un atajo
function Lanzador() {
  const lz = (window as unknown as { daimon?: { lanzador?: { alternar(): void; estado(): Promise<{ atajo: string; registrado: boolean }> } } }).daimon?.lanzador
  const [e, setE] = useState<{ atajo: string; registrado: boolean } | null>(null)
  useEffect(() => { void lz?.estado().then(setE) }, [])  // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className="vidrio grid gap-3 rounded-4 border p-5">
      <h3 className="m-0 text-sm font-semibold">Esme desde cualquier sitio</h3>
      <p className="m-0 max-w-[640px] text-[13px] leading-5 text-texto-2">
        {e ? (e.registrado ? <>Pulsa <kbd className="rounded-1 border border-linea px-1.5 py-0.5 font-sans text-[12px] text-texto">{e.atajo}</kbd> en cualquier app: preguntas, empiezas una tarea o buscas en tu memoria sin cambiar de ventana.</> : `Otra app usa ${e.atajo}: el lanzador sigue disponible con el botón.`) : 'Cargando…'}
      </p>
      <button type="button" onClick={() => lz?.alternar()} className="h-8 w-fit rounded-full border border-linea px-4 text-[12.5px] text-texto-2 hover:text-texto">Probarlo</button>
    </section>
  )
}

// Tu mente para todas tus IAs: Esme registra su memoria en los agentes que usas fuera de ella. Adiós a los .md.
function MenteCompartida() {
  const [agentes, setAgentes] = useState<AgenteMente[] | null>(null)
  const recargar = () => void bridge.mente.agentes().then(setAgentes)
  useEffect(recargar, [])
  // La entrada se compone en el proceso principal (el token no vuelve a la ventana) y va al portapapeles.
  const copiar = async () => {
    const r = await bridge.mente.copiarEntrada()
    if (r.ok) toast.success('Entrada copiada', { description: 'Pégala en la configuración MCP de la otra IA.' })
    else toast.error(r.error ?? 'No pude copiarla.')
  }
  const cambiar = async (a: AgenteMente) => {
    const r = await bridge.mente.conectar(a.id, !a.conectado)
    if (!r.ok) { toast.error(r.error); return }
    toast.success(a.conectado ? `${a.nombre} ya no usa tu memoria` : `${a.nombre} ya usa tu memoria`, { description: a.conectado ? undefined : 'Reinícialo para que la vea. Guardé una copia de su configuración anterior.' })
    recargar()
  }
  return (
    <section className="vidrio grid gap-3 rounded-4 border p-5">
      <h3 className="m-0 text-sm font-semibold">Tu memoria en tus otras IAs</h3>
      <p className="m-0 max-w-[640px] text-[13px] leading-5 text-texto-2">Los agentes que usas fuera de Esme pueden recordar con tu memoria en vez de con ficheros .md: lo que aprende uno lo saben todos. Solo funciona en este ordenador (127.0.0.1) y con tu token.</p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => void copiar()}
          className="rounded-full border border-linea px-3 py-1.5 text-[12.5px] text-texto-2 transition-colors hover:border-linea-fuerte hover:text-texto">
          Copiar la entrada para otra IA
        </button>
        <span className="text-[12px] text-texto-3">La pegas en la configuración MCP de la otra IA y ya recuerda contigo.</span>
      </div>
      <ul className="m-0 grid list-none gap-2 p-0">
        {(agentes ?? []).map((a) => (
          <li key={a.id} className="flex items-center gap-3">
            <span className="min-w-0 flex-1 text-[13.5px] text-texto">{a.nombre}<span className="ml-2 text-[12px] text-texto-3">{a.instalado ? a.fichero.replace(/^.*?(\.[^/]+.*)$/, '~/$1') : 'no lo tienes en este equipo'}</span></span>
            <button type="button" role="switch" aria-checked={a.conectado} aria-label={`Tu memoria en ${a.nombre}`} disabled={!a.instalado && !a.conectado}
              onClick={() => void cambiar(a)} className={cn('relative h-6 w-10 rounded-full transition-colors disabled:opacity-30', a.conectado ? 'bg-acento' : 'bg-s3')}>
              <span className={cn('absolute top-1 size-4 rounded-full bg-texto transition-all', a.conectado ? 'left-5' : 'left-1')} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * La mente desde el navegador: dónde está y con qué palabra se abre.
 *
 * Sólo aparece en la versión web (en la de escritorio la mente ya está en casa y la lleva el
 * proceso principal). El token es la palabra de la memoria: se queda en este navegador y
 * no se enseña en ninguna URL.
 */
function MenteDesdeElNavegador() {
  const guardada = conexionGuardada()
  const [url, setUrl] = useState(guardada?.url ?? 'http://127.0.0.1:47321')
  const [token, setToken] = useState(guardada?.token ?? '')
  const [estado, setEstado] = useState<'idle' | 'mira' | 'viva' | 'error'>('idle')
  const [motivo, setMotivo] = useState('')
  const [recuerdos, setRecuerdos] = useState<number | null>(null)

  const mirar = async (): Promise<boolean> => {
    setEstado('mira'); setMotivo('')
    const c = new ClienteCerebro({ url: url.replace(/\/+$/, ''), token: token.trim() })
    try {
      const h = await c.salud()
      setRecuerdos(h.memories); setEstado('viva')
      return true
    } catch (e) {
      setEstado('error'); setMotivo(e instanceof Error ? e.message : String(e)); setRecuerdos(null)
      return false
    }
  }
  const conectar = async () => {
    if (!await mirar()) return
    guardarConexion({ url, token: token.trim() })
    toast.success('Conectado con tu memoria', { description: 'Esme ya recuerda desde aquí.' })
  }
  const olvidar = () => {
    olvidarConexion(); setToken(''); setEstado('idle'); setRecuerdos(null)
    toast('Este navegador ya no se conecta a tu memoria', { description: 'Ya no guarda nada de ella aquí.' })
  }

  return (
    <section className="vidrio grid gap-3 rounded-4 border p-5">
      <h3 className="m-0 text-sm font-semibold">Tu memoria, desde el navegador</h3>
      <p className="m-0 max-w-[640px] text-[13px] leading-5 text-texto-2">
        Esta copia de Esme habla con tu memoria por su propia puerta: donde esté (este ordenador o tu servidor) y con la palabra que abre.
        La palabra se queda en este navegador y no viaja en ninguna URL.
      </p>
      <div className="grid gap-2">
        <label className="grid gap-1">
          <span className="text-[12px] text-texto-2">Dónde está</span>
          <input value={url} onChange={(e) => setUrl(e.target.value)} spellCheck={false}
            className="rounded-2 border border-linea bg-s2 px-2.5 py-1.5 text-[13px] text-texto outline-none focus:border-linea-fuerte" />
        </label>
        <label className="grid gap-1">
          <span className="text-[12px] text-texto-2">Su palabra (el token)</span>
          <input type="password" value={token} onChange={(e) => setToken(e.target.value)} spellCheck={false}
            className="rounded-2 border border-linea bg-s2 px-2.5 py-1.5 text-[13px] text-texto outline-none focus:border-linea-fuerte" />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => void conectar()} disabled={!url.trim() || !token.trim() || estado === 'mira'}
          className="rounded-full border border-linea px-3 py-1.5 text-[12.5px] text-texto-2 transition-colors hover:border-linea-fuerte hover:text-texto disabled:opacity-40">
          {estado === 'mira' ? 'Mirando…' : 'Conectar'}
        </button>
        {guardada && (
          <button type="button" onClick={olvidar}
            className="rounded-full border border-linea px-3 py-1.5 text-[12.5px] text-texto-2 transition-colors hover:border-linea-fuerte hover:text-texto">
            Desconectar la memoria aquí
          </button>
        )}
        {estado === 'viva' && <span className="text-[12.5px] text-texto-2">Memoria conectada: {recuerdos?.toLocaleString('es')} recuerdos.</span>}
        {estado === 'error' && <span className="text-[12.5px] text-peligro">No pude entrar: {motivo}</span>}
      </div>
    </section>
  )
}

export function Ajustes({ tema, onTema, pieles }: { tema: 'noche' | 'dia'; onTema(t: 'noche' | 'dia'): void; pieles: Pieles }) {
  const lab = useLaboratorio()
  const [elegida, setPestana] = useState<Pestana>(() => pedida() ?? 'motores')
  useEffect(() => { const f = () => { const p = pedida(); if (p) setPestana(p) }; addEventListener('esme:ir', f); return () => removeEventListener('esme:ir', f) }, [])
  const pestana = pestanaAjustesVisible(elegida, lab)
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto grid max-w-[980px] gap-6 px-10 pt-10 pb-12">
        <div className="grid gap-2">
          <h1 className="m-0 font-display text-[32px] leading-[1.1] font-semibold tracking-[-0.03em]">Ajustes</h1>
          <p className="m-0 text-[15px] text-texto-2">Esme funciona con cualquier IA. Conecta las que quieras: con tu suscripción, con una clave o en tu ordenador.</p>
        </div>
        <Segmentos<Pestana> id="pestana" valor={pestana} onCambio={setPestana} opciones={pestanasAjustes(lab)} />
        {pestana === 'motores' && <Motores />}
        {pestana === 'presupuesto' && <Presupuesto />}
        {pestana === 'apariencia' && <Apariencia tema={tema} onTema={onTema} pieles={pieles} />}
        {pestana === 'plan' && <TuPlan />}
        {pestana === 'cuenta' && <TuCuenta />}
        {pestana === 'sistema' && <Sistema />}
        {pestana === 'espejo' && <Espejo />}
        {pestana === 'sistema' && bridge.mode() === 'web' && <MenteDesdeElNavegador />}
        {(pestana === 'motores' || pestana === 'presupuesto') && <p className="m-0 flex items-center gap-2 text-xs text-texto-3"><Wallet className="size-3.5" strokeWidth={1.5} />Los precios vienen de models.dev y se actualizan solos cada día.</p>}
      </div>
    </div>
  )
}
