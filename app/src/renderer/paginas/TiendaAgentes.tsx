// La Tienda, paso 3: los agentes. Lo que la gente publica para que tu equipo trabaje con ellos.
//
// Vienen del catálogo firmado (o de la colección de casa si no hay red), con su versión y con lo que trae. La ficha dice
// lo que hace, qué programas necesita (y cuáles te faltan de verdad, mirando tu equipo) y si ya está en tu equipo.
// Nada se ejecuta sin que lo pidas: el Taller lanza los agentes por ACP, no con un comando suelto.
import { useEffect, useMemo, useState } from 'react'
import { Bot, Check, CircleAlert, Download, LoaderCircle, Search, Sparkles, X } from 'lucide-react'
import { toast } from 'sonner'
import { bridge, EVENTO_MOTORES } from '../lib/bridge'
import { cn } from '../lib/cn'
import { AGENTES_TIENDA, EQUIVALENTE_LOCAL, motorDeTuEquipo, RETIRADOS } from '../tinta/agentes-tienda'
import { etiqueta, proveedorDe } from '../../main/motores/proveedor-persona'
import { pide, TIPO_AGENTE, type PeticionDeAgente } from '../lib/peticiones'
import { vocablo } from '../lib/vocabulario'

type Agente = { id: string; nombre: string; autor: string; descripcion: string; etiquetas: string[]; version: number; herramientas: string[]; ejemplo?: string }

const DE_CASA: Agente[] = AGENTES_TIENDA.map(({ comando: _comando, ...a }) => ({ ...a, herramientas: a.herramientas ?? [] }))

/** onTaller: lleva al Taller (en la interfaz clásica, su hoja; en Oficio, su sección). Sin él, el agente queda pedido
 *  y lo recoge el Taller en cuanto lo abras. */
export function TiendaAgentes({ onTaller }: { onTaller?: () => void } = {}) {
  const [texto, setTexto] = useState('')
  const [agentes, setAgentes] = useState<Agente[]>(DE_CASA)
  const [cargando, setCargando] = useState(true)
  const [origen, setOrigen] = useState('')

  useEffect(() => {
    void bridge.tienda.catalogo().then((r) => {
      setCargando(false)
      setOrigen(r.origen === 'red' ? 'catálogo al día' : r.origen === 'copia' ? 'catálogo guardado' : 'colección de casa')
      const remotos = r.productos.flatMap((p): Agente[] => {
        // lo retirado no vuelve aunque lo traiga un catálogo firmado de antes (hasta que se publique uno nuevo)
        if (p.tipo !== 'agente' || RETIRADOS.has(p.id)) return []
        const c = p.contenido as { comando?: unknown; herramientas?: unknown; ejemplo?: unknown }
        if (typeof c.comando !== 'string' || !c.comando.trim()) return []
        return [{
          id: p.id,
          nombre: p.nombre,
          autor: p.autor,
          descripcion: p.descripcion,
          etiquetas: p.etiquetas,
          version: p.version,
          herramientas: Array.isArray(c.herramientas) ? c.herramientas.filter((h): h is string => typeof h === 'string') : [],
          ejemplo: typeof c.ejemplo === 'string' ? c.ejemplo : undefined,
        }]
      })
      // lo que llega de la red sustituye a lo de casa con el mismo id (viene firmado)
      const deLaRed = new Set(remotos.map((a) => a.id))
      setAgentes([...DE_CASA.filter((a) => !deLaRed.has(a.id)), ...remotos])
    }).catch(() => { setCargando(false); setOrigen('colección de casa') })
  }, [])

  const filtrados = useMemo(() => {
    const q = texto.trim().toLowerCase()
    if (!q) return agentes
    return agentes.filter((a) => `${a.nombre} ${a.descripcion} ${a.etiquetas.join(' ')} ${a.autor}`.toLowerCase().includes(q))
  }, [agentes, texto])

  return (
    <div className="grid gap-6">
      <header className="grid gap-2">
        <p className="m-0 text-[11.5px] tracking-[0.18em] text-texto-3 uppercase">{vocablo('extensiones')}</p>
        <h2 className="m-0 font-display text-[30px] leading-none font-light tracking-[-0.03em] text-texto">Suscripciones</h2>
        <p className="m-0 max-w-[66ch] text-[15px] leading-6 text-texto-2">
          Conecta lo que ya pagas o tu cuenta gratis. Esme instala el programa oficial de cada servicio y trabaja con tu sesión.
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-3">
        <label className="flex h-10 w-[320px] max-w-full items-center gap-2 rounded-full border border-linea px-3.5 focus-within:border-foco">
          <Search className="size-4 shrink-0 text-texto-3" strokeWidth={1.75} />
          <input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Busca: código, terminal, memoria…" aria-label="Buscar agentes"
            className="min-w-0 flex-1 bg-transparent text-[14px] text-texto outline-none placeholder:text-texto-3" />
          {texto && <button type="button" onClick={() => setTexto('')} aria-label="Quitar la búsqueda" className="grid size-5 shrink-0 place-items-center rounded-full text-texto-3 transition-colors hover:text-texto"><X className="size-3.5" strokeWidth={1.75} /></button>}
        </label>
        {origen && <p className="m-0 text-xs text-texto-3">{filtrados.length} {filtrados.length === 1 ? 'agente' : 'agentes'} · {origen}</p>}
      </div>

      {cargando ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4" aria-hidden>
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="vidrio grid gap-3 rounded-4 border p-4">
              <span className="h-5 w-1/3 animate-pulse rounded bg-s2/60" />
              <span className="h-3 w-full animate-pulse rounded bg-s2/60" />
              <span className="h-9 w-full animate-pulse rounded-full bg-s2/60" />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4">
          {filtrados.map((a) => <FichaAgente key={a.id} a={a} {...(onTaller ? { onTaller } : {})} />)}
          {!filtrados.length && (
            <div className="col-span-full grid justify-items-center gap-3 py-14 text-center">
              <p className="m-0 max-w-[42ch] text-[14px] leading-6 text-texto-2">Nadie con ese nombre. Prueba otra palabra.</p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/** La ficha de un agente: qué hace, qué necesita y si está en tu equipo (mirado de verdad, no supuesto). */
function FichaAgente({ a, onTaller }: { a: Agente; onTaller?: () => void }) {
  // los programas que pide y no están en tu equipo; null = no se sabe (en el navegador no se puede mirar)
  const [falta, setFalta] = useState<string[] | null>(null)
  // el motor de tu equipo que es este agente: undefined = mirando; null = tu equipo no lo conoce
  const [motor, setMotor] = useState<{ id: string; instalado: boolean } | null | undefined>(undefined)
  const [instalando, setInstalando] = useState<string | null>(null)
  const clave = a.herramientas.join(' ')

  useEffect(() => {
    if (!a.herramientas.length) { setFalta([]); return }
    let vivo = true
    void bridge.taller.faltan(a.herramientas).then((f) => { if (vivo) setFalta(f) }).catch(() => { if (vivo) setFalta(null) })
    return () => { vivo = false }
  }, [clave])   // eslint-disable-line react-hooks/exhaustive-deps

  const mirar = () => bridge.taller.motores().then((ms) => motorDeTuEquipo(a.id, ms))
  // Se mira al abrir la ficha y otra vez cuando el equipo puede haber cambiado: al volver a la ventana (instalaste algo
  // por tu cuenta, como pide «instálalo y vuelve») o cuando la app instala o conecta un motor.
  useEffect(() => {
    let vivo = true
    let ultima = 0
    const otraVez = () => {
      const n = ++ultima
      void mirar().then((m) => { if (vivo && n === ultima) setMotor(m) }).catch(() => { if (vivo && n === ultima) setMotor(null) })
      if (a.herramientas.length) void bridge.taller.faltan(a.herramientas).then((f) => { if (vivo) setFalta(f) }).catch(() => {})
    }
    void mirar().then((m) => { if (vivo) setMotor(m) }).catch(() => { if (vivo) setMotor(null) })
    addEventListener(EVENTO_MOTORES, otraVez); addEventListener('focus', otraVez)
    return () => { vivo = false; removeEventListener(EVENTO_MOTORES, otraVez); removeEventListener('focus', otraVez) }
  }, [a.id, clave])   // eslint-disable-line react-hooks/exhaustive-deps

  // la instalación corre de verdad (npm install -g), con el detalle en vivo; al acabar se vuelve a mirar el equipo.
  // Solo cuenta el aviso de ESTE agente: el «listo» de otra ficha no apaga esta.
  useEffect(() => {
    if (!instalando) return
    return bridge.taller.onInstalacion((p) => { if (p.listo && p.id === instalando) { setInstalando(null); void mirar().then(setMotor) } })
  }, [instalando])   // eslint-disable-line react-hooks/exhaustive-deps

  const instalar = () => {
    setInstalando(a.id)
    void bridge.taller.instalarMotor(a.id).then((r) => {
      setInstalando(null)
      if (r.ok) { void mirar().then(setMotor); toast.success(`${r.nombre} instalado de verdad`) }
      else toast.error(r.error)
    }).catch((e) => { setInstalando(null); toast.error(String(e?.message ?? e)) })
  }

  return (
    <article className="vidrio grid content-start gap-3 rounded-4 border p-4">
      <header className="flex items-start gap-2.5">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-acento-velo text-acento">
          <Bot className="size-4" strokeWidth={1.75} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="m-0 truncate font-display text-[19px] leading-tight text-texto italic">{etiqueta(proveedorDe(EQUIVALENTE_LOCAL[a.id] ?? a.id, null, a.nombre))}</h3>
          <p className="m-0 truncate text-[12px] text-texto-3">con su programa oficial: {a.nombre} · {a.autor} · v{a.version}</p>
        </div>
      </header>

      <p className="m-0 text-[13px] leading-5 text-texto-2">{a.descripcion}</p>

      {a.ejemplo && (
        <p className="m-0 flex items-start gap-1.5 text-[12.5px] leading-5 text-texto-3">
          <Sparkles className="mt-0.5 size-3 shrink-0 text-acento" strokeWidth={1.75} />
          <span className="italic">{a.ejemplo}</span>
        </p>
      )}

      {a.herramientas.length > 0 && (
        <p className="m-0 flex flex-wrap items-center gap-1.5 text-[11.5px] text-texto-3">
          <span>necesita:</span>
          {a.herramientas.map((h) => (
            <span key={h} className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5', 'border-linea bg-s2/60')}>
              {falta === null ? null : falta.includes(h) ? <CircleAlert className="size-2.5 text-atencion" /> : <Check className="size-2.5 text-exito" />}
              {h}
            </span>
          ))}
        </p>
      )}

      <div className="mt-1 grid gap-1.5">
        {instalando ? (
          <button type="button" disabled
            className="inline-flex h-9 items-center justify-center gap-2 rounded-full border border-linea px-4 text-[13px] text-texto-3">
            <LoaderCircle className="size-3.5 animate-spin" /> instalando de verdad…
          </button>
        ) : motor === undefined ? (
          <button type="button" disabled
            className="inline-flex h-9 items-center justify-center gap-2 rounded-full border border-linea px-4 text-[13px] text-texto-3">
            <LoaderCircle className="size-3.5 animate-spin" /> mirando tu equipo…
          </button>
        ) : motor === null ? (
          <p className="m-0 text-center text-[12px] leading-5 text-texto-3">{bridge.mode() === 'web' ? 'Los agentes se instalan y se usan desde la app de escritorio.' : 'Esme todavía no sabe instalar este agente: instálalo por tu cuenta y aparecerá aquí.'}</p>
        ) : !motor.instalado ? (
          <button type="button" onClick={instalar}
            className="inline-flex h-9 items-center justify-center gap-2 rounded-full border border-linea-fuerte bg-s2 px-4 text-[13px] text-texto transition-colors hover:bg-s3">
            <Download className="size-3.5" strokeWidth={1.75} /> Instalar en este equipo
          </button>
        ) : (
          <button type="button" onClick={() => {
            // el Taller está en otra pantalla: se lo pide por el bus. Si no está abierto, la petición se guarda y la
            // recoge al abrirse (peticiones.ts); por eso se lleva al Taller justo después.
            const peticion: PeticionDeAgente = { motor: motor.id, nombre: a.nombre, que: a.ejemplo ?? '' }
            const servida = pide(TIPO_AGENTE, peticion)
            if (onTaller) onTaller()
            else if (servida) toast(`«${a.nombre}» te espera en Tareas.`)
            else toast(`Abre Tareas: «${a.nombre}» te espera elegido.`)
          }}
            className="inline-flex h-9 items-center justify-center gap-2 rounded-full bg-acento px-4 text-[13px] font-medium text-sobre-acento transition-[filter] hover:brightness-110">
            Usar en Tareas
          </button>
        )}
        {falta && falta.length > 0 && (
          <p className="m-0 text-center text-[11.5px] text-atencion">Te falta {falta.join(' y ')}: instálalo y vuelve.</p>
        )}
      </div>
    </article>
  )
}
