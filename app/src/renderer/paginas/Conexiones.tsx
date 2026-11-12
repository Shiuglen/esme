// Tus conexiones: una tarjeta por proveedor con lo que ya pagas (tu suscripción, tu cuenta, tu clave), cómo está, lo que
// queda de tu plan y cuándo se renueva. Vive en Ajustes › Proveedores. Lo que se ve lo calcula main (conexiones/componer.ts)
// con hechos: nada dice «lista» sin una prueba y ningún número sale de una estimación.
//
// Piezas de librería, no hechas a mano: el medidor es el Meter de Base UI, el desplegable el Collapsible de Radix, los
// iconos de marca son de @lobehub/icons-static-svg y los de interfaz de lucide. No hay nada que se mueva en reposo.
import { ArrowUpRight, Check, ChevronDown, CircleCheck, CircleDashed, CircleSlash, Clock, KeyRound, Plus, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { Conexion, Tarjeta } from '../../main/conexiones/componer'
import { paraEmpezar, resumen } from '../../main/conexiones/componer'
import type { Puerta } from '../../main/conexiones/fichas'
import { bridge, EVENTO_MOTORES } from '../lib/bridge'
import { cn } from '../lib/cn'
import { IconoProveedor } from '../marca/IconoProveedor'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { Medidor } from '../ui/meter'
import { haceCuanto } from '../v1/asuntos'
import { ESTADO, formaDicha, formasDichas, leidaDicha, nombreVentana, renuevaDicho, ventanaDicha, viaDicha } from './conexiones-texto'

/** A qué se conecta: un programa oficial (el primero instalado, o el primero que se pueda instalar) o una clave. */
export type Destino = { via: 'programa'; motores: readonly string[]; proveedor: string; nombre: string } | { via: 'clave'; clave: string; nombre: string }
/** Lo que pinta el formulario de conectar: lo pone quien usa el panel (Ajustes), con las piezas que ya existen. */
export type Conectar = (d: Destino, alTerminar: () => void) => React.ReactNode

const TONO = { lista: 'text-acento border-acento/40', atencion: 'text-atencion border-atencion/40', peligro: 'text-peligro border-peligro/40', normal: 'text-texto-2 border-linea', apagado: 'text-texto-3 border-linea' } as const
const ICONO = { lista: CircleCheck, 'sin-cuota': Clock, entrar: KeyRound, rechazada: CircleSlash, 'sin-comprobar': CircleDashed, 'sin-conectar': CircleDashed } as const

function Pildora({ estado }: { estado: Conexion['estado'] }) {
  const e = ESTADO[estado], Icono = ICONO[estado]
  return <span className={cn('inline-flex h-6 shrink-0 items-center gap-1 rounded-full border px-2 text-[11.5px] font-medium', TONO[e.tono])}><Icono className="size-3.5" strokeWidth={1.75} aria-hidden />{e.texto}</span>
}

const destinoDe = (t: Tarjeta, c: Conexion): Destino => (c.via === 'clave'
  ? { via: 'clave', clave: c.con, nombre: t.nombre }
  : { via: 'programa', motores: t.puertas.find((p) => p.via === 'programa' && p.estado === 'abierta')?.motores ?? [c.con], proveedor: t.id, nombre: t.nombre })

/** Lo que una conexión dice de sí misma: sus ventanas, o por qué no puede trabajar y qué hacer. */
function FilaConexion({ t, c, ahora, zona, conTitulo, sigue, conectar, alTerminar }: { t: Tarjeta; c: Conexion; ahora: number; zona?: string; conTitulo: boolean; sigue: string | null; conectar?: Conectar; alTerminar(): void }) {
  const [abierta, setAbierta] = useState(false)
  const ventanas = c.lectura?.ventanas ?? []
  const medidas = ventanas.filter((v) => v.usado !== null || v.agotada)
  const soloHora = ventanas.find((v) => v.usado === null && !v.agotada && v.renueva)
  const arreglar = c.estado === 'entrar' ? 'Entrar' : c.estado === 'rechazada' ? 'Cambiar la clave' : null
  return (
    <div className="grid gap-2.5">
      {conTitulo && <div className="flex items-center justify-between gap-2"><span className="text-[12px] font-medium tracking-wide text-texto-3 uppercase">{formaDicha(c.forma)}</span><Pildora estado={c.estado} /></div>}
      {c.estado === 'sin-cuota' && (
        <p className="m-0 rounded-2 bg-atencion-velo px-3 py-2 text-[13px] text-texto">
          {c.hasta && c.hasta > ahora ? <>Vuelve {renuevaDicho(c.hasta, ahora, zona)?.replace(/^se renueva /, '')}.</> : 'Se quedó sin cuota.'}{sigue ? <> Mientras, tu trabajo sigue con {sigue}.</> : ' Conecta otro proveedor para que tu trabajo siga mientras.'}
        </p>
      )}
      {medidas.map((v) => { const d = ventanaDicha(v); const r = renuevaDicho(v.renueva, ahora, zona); return (
        <div key={v.clase} className="grid gap-1">
          <Medidor valor={d.queda ?? 0} etiqueta={nombreVentana(v.clase)} dicho={d.dicho} tono={d.tono} />
          {r && <span className="text-[12px] text-texto-3">{r}</span>}
        </div>) })}
      {soloHora && <p className="m-0 text-[13px] text-texto-2">{nombreVentana(soloHora.clase)}: {renuevaDicho(soloHora.renueva, ahora, zona) ?? 'sin dato'}.</p>}
      {c.via === 'programa' && c.estado === 'lista' && !medidas.length && !soloHora && <p className="m-0 text-[13px] text-texto-3">Puede trabajar. Lo que queda de tu plan lo sabré en tu próxima tarea: lo cuenta su propio programa.</p>}
      {c.via === 'programa' && c.estado === 'sin-comprobar' && <p className="m-0 text-[13px] text-texto-3">Su programa está en tu equipo, pero aún no lo he visto trabajar con tu sesión.</p>}
      {c.via === 'clave' && c.estado === 'lista' && <p className="m-0 text-[13px] text-texto-3">Su proveedor la aceptó. Se paga por uso y está guardada en el llavero de tu sistema.</p>}
      {c.via === 'clave' && c.estado === 'sin-comprobar' && <p className="m-0 text-[13px] text-texto-3">Guardada, sin comprobar todavía: lo sabrás en el primer uso.</p>}
      {c.estado === 'entrar' && <p className="m-0 text-[13px] text-texto-2">Tu sesión se cerró o caducó. Entra otra vez con tu cuenta; Esme no la ve ni la guarda.</p>}
      {c.estado === 'rechazada' && <p className="m-0 text-[13px] text-texto-2">Su proveedor la rechazó o no se puede leer en este equipo.</p>}
      {conectar && (arreglar || c.estado === 'sin-comprobar') && (abierta
        ? <div className="rounded-2 border border-linea p-3">{conectar(destinoDe(t, c), alTerminar)}</div>
        : <button type="button" onClick={() => setAbierta(true)} className={cn('h-8 justify-self-start rounded-full px-3.5 text-[13px] font-medium', arreglar ? 'bg-acento text-sobre-acento' : 'border border-linea text-texto-2 hover:text-texto')}>{arreglar ?? (c.via === 'clave' ? 'Probar la clave' : 'Entrar con mi cuenta')}</button>)}
    </div>
  )
}

/** Lo que el proveedor permite, puerta a puerta, con su fuente: por qué Esme conecta así y no de otra manera. */
function LoQuePermite({ nombre, puertas }: { nombre: string; puertas: readonly Puerta[] }) {
  if (!puertas.length) return null
  return (
    <Collapsible>
      <CollapsibleTrigger className="group inline-flex items-center gap-1 text-[12px] text-texto-3 hover:text-texto">
        Lo que permite {nombre}<ChevronDown className="size-3.5 transition-transform group-data-[state=open]:rotate-180" aria-hidden />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul className="m-0 mt-2 grid list-none gap-2.5 p-0">
          {puertas.map((p) => { const Icono = p.estado === 'abierta' ? Check : p.estado === 'pendiente' ? Clock : X; return (
            <li key={`${p.via}-${p.estado}`} className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5">
              <Icono className={cn('mt-0.5 size-3.5', p.estado === 'abierta' ? 'text-acento' : p.estado === 'pendiente' ? 'text-atencion' : 'text-texto-3')} strokeWidth={2} aria-hidden />
              <span className="text-[12.5px] font-medium text-texto-2">{viaDicha(p)}</span>
              <span className="col-start-2 text-[12.5px] leading-snug text-texto-3">{p.dice} <a href={p.fuente} target="_blank" rel="noreferrer" className="whitespace-nowrap underline underline-offset-2 hover:text-texto">Su fuente, {leidaDicha(p.leido)}</a></span>
            </li>) })}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  )
}

function TarjetaConectada({ t, ahora, zona, sigue, conectar, alTerminar }: { t: Tarjeta; ahora: number; zona?: string; sigue: string | null; conectar?: Conectar; alTerminar(): void }) {
  const [sumando, setSumando] = useState<Conexion | null>(null)
  const mias = t.conexiones.filter((c) => c.estado !== 'sin-conectar')
  const faltan = t.conexiones.filter((c) => c.estado === 'sin-conectar')
  const lectura = mias.find((c) => c.lectura)?.lectura
  return (
    <article aria-label={t.nombre} className="mb-3 grid break-inside-avoid content-start gap-4 rounded-3 vidrio halo border p-4">
      <header className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-2 bg-s2"><IconoProveedor de={t.id} nombre={t.nombre} /></span>
        <div className="grid min-w-0 flex-1 gap-0.5">
          <h4 className="m-0 truncate text-[15px] font-medium text-texto">{t.nombre}</h4>
          <span className="truncate text-[12.5px] text-texto-3">{formasDichas(mias.map((c) => c.forma))}{lectura?.plan ? ` · plan ${lectura.plan}` : ''}</span>
        </div>
        {mias.length === 1 && <Pildora estado={mias[0].estado} />}
      </header>
      {mias.map((c) => <FilaConexion key={`${c.via}-${c.con}`} t={t} c={c} ahora={ahora} zona={zona} conTitulo={mias.length > 1} sigue={sigue} conectar={conectar} alTerminar={alTerminar} />)}
      {sumando && conectar && <div className="rounded-2 border border-linea p-3">{conectar(destinoDe(t, sumando), alTerminar)}</div>}
      {(lectura || t.gestionar || t.puertas.length > 0 || (conectar && faltan.length > 0)) && <footer className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-linea pt-3">
        {lectura && <span className="text-[12px] text-texto-3">Lo dice {lectura.fuente} · {haceCuanto(lectura.leido, ahora)}</span>}
        {t.gestionar && <a href={t.gestionar} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-[12px] text-texto-3 hover:text-texto">Ver mi uso<ArrowUpRight className="size-3.5" aria-hidden /></a>}
        {conectar && !sumando && faltan.map((c) => <button key={c.via} type="button" onClick={() => setSumando(c)} className="inline-flex items-center gap-0.5 text-[12px] text-texto-3 hover:text-texto"><Plus className="size-3.5" aria-hidden />Añadir {formaDicha(c.forma)}</button>)}
        {t.puertas.length > 0 && <div className="basis-full"><LoQuePermite nombre={t.nombre} puertas={t.puertas} /></div>}
      </footer>}
    </article>
  )
}

function TarjetaPorConectar({ t, conectar, alTerminar, sinDetalle = false }: { t: Tarjeta; conectar?: Conectar; alTerminar(): void; sinDetalle?: boolean }) {
  const [elegida, setElegida] = useState<Conexion | null>(null)
  const programa = t.puertas.find((p) => p.via === 'programa')
  const aviso = !t.conexiones.length ? t.puertas.find((p) => p.estado !== 'abierta')?.dice : null
  return (
    <article aria-label={t.nombre} className="grid content-start gap-3 rounded-3 border border-linea bg-s1/40 p-3.5">
      <header className="flex items-center gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-2 bg-s2"><IconoProveedor de={t.id} nombre={t.nombre} px={18} /></span>
        <div className="grid min-w-0 gap-0.5">
          <h4 className="m-0 truncate text-[14px] font-medium text-texto">{t.nombre}</h4>
          {programa?.planes && programa.estado === 'abierta' && <span className="truncate text-[12px] text-texto-3" title={programa.planes}>{programa.planes}</span>}
        </div>
      </header>
      {aviso && <p className="m-0 text-[12.5px] leading-snug text-texto-3">{aviso}</p>}
      {elegida && conectar
        ? <div className="rounded-2 border border-linea p-3">{conectar(destinoDe(t, elegida), alTerminar)}</div>
        : <div className="flex flex-wrap gap-1.5">{t.conexiones.map((c) => (
            <button key={c.via} type="button" disabled={!conectar} onClick={() => setElegida(c)}
              className="inline-flex h-7 items-center rounded-full border border-linea px-2.5 text-[12.5px] text-texto-2 transition-colors hover:border-linea-fuerte hover:text-texto disabled:opacity-60">Con {formaDicha(c.forma)}</button>))}</div>}
      {!sinDetalle && <LoQuePermite nombre={t.nombre} puertas={t.puertas} />}
    </article>
  )
}

/** El panel, puro: lo pinta igual la app y el laboratorio. `compacto` es el de la bienvenida: sin cabecera ni detalle,
 *  lo que falta por conectar con lo más pagado primero, y lo ya conectado solo si lo hay. */
export function PanelConexiones({ tarjetas, ahora, zona, conectar, alTerminar = () => {}, compacto = false }: { tarjetas: readonly Tarjeta[]; ahora: number; zona?: string; conectar?: Conectar; alTerminar?(): void; compacto?: boolean }) {
  const [todas, setTodas] = useState(false)
  const r = resumen(tarjetas)
  const mias = tarjetas.filter((t) => t.conectada), resto = tarjetas.filter((t) => !t.conectada)
  const visibles = compacto && !todas ? paraEmpezar(tarjetas) : resto
  return (
    <section aria-label={compacto ? 'Conecta lo que ya pagas' : 'Tus conexiones'} className={cn('grid', compacto ? 'gap-3' : 'gap-5')}>
      {!compacto && (
        <div className="grid gap-1">
          <h3 className="m-0 text-[17px] font-medium text-texto">Tus conexiones</h3>
          <p className="m-0 max-w-[70ch] text-[13.5px] text-texto-2">
            {r.conectadas === 0
              ? 'Conecta lo que ya pagas. Tu suscripción entra por el programa oficial de su proveedor, con tu inicio de sesión: Esme nunca ve ni guarda tu sesión.'
              : <>{r.listas === r.conectadas ? (r.listas === 1 ? 'Tu conexión puede trabajar ahora.' : `Tus ${r.listas} conexiones pueden trabajar ahora.`) : `${r.listas} de ${r.conectadas} pueden trabajar ahora.`}{r.agotadas.length ? ` ${r.agotadas.join(' y ')} se quedó sin cuota${r.sigue ? `: sigue ${r.sigue}` : ''}.` : r.conectadas > 1 ? ' Si una se agota, tu trabajo sigue con la siguiente.' : ' Con otra más, tu trabajo sigue cuando esta se agote.'}</>}
          </p>
        </div>)}
      {mias.length > 0 && <div className="-mb-3 columns-[320px] gap-3">{mias.map((t) => <TarjetaConectada key={t.id} t={t} ahora={ahora} zona={zona} sigue={r.sigue && r.sigue !== t.nombre ? r.sigue : null} conectar={conectar} alTerminar={alTerminar} />)}</div>}
      {resto.length > 0 && (
        <div className="grid gap-2.5">
          {!compacto && <h4 className="m-0 text-[13px] font-medium text-texto-2">{mias.length ? 'Conecta más' : 'Elige por dónde empezar'}</h4>}
          <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] items-start gap-2.5">{visibles.map((t) => <TarjetaPorConectar key={t.id} t={t} conectar={conectar} alTerminar={alTerminar} sinDetalle={compacto} />)}</div>
          {visibles.length < resto.length && <button type="button" onClick={() => setTodas(true)} className="justify-self-start text-[13px] text-texto-2 underline underline-offset-4 hover:text-texto">Ver los {resto.length - visibles.length} que faltan</button>}
        </div>)}
    </section>
  )
}

/** El panel con los datos de verdad: se recarga cuando un programa dice algo de tu plan, cuando cambia lo instalado y al volver a la ventana. */
export function Conexiones({ conectar, alCambiar, compacto = false }: { conectar?: Conectar; alCambiar?(): void; compacto?: boolean }) {
  const [tarjetas, setTarjetas] = useState<Tarjeta[] | null>(null)
  const [ahora, setAhora] = useState(() => Date.now())
  const cargar = useCallback(() => { void bridge.conexiones.lista().then((t) => { setTarjetas(t); setAhora(Date.now()) }).catch(() => setTarjetas([])) }, [])
  useEffect(() => {
    cargar()
    const quitar = bridge.conexiones.onCambio(cargar)
    const alVolver = () => { if (!document.hidden) cargar() }
    document.addEventListener('visibilitychange', alVolver)
    addEventListener(EVENTO_MOTORES, cargar)
    // una vez por minuto y solo a la vista: lo justo para que «en 2 h 14 min» no mienta
    const reloj = setInterval(() => { if (!document.hidden) setAhora(Date.now()) }, 60_000)
    return () => { quitar(); document.removeEventListener('visibilitychange', alVolver); removeEventListener(EVENTO_MOTORES, cargar); clearInterval(reloj) }
  }, [cargar])
  const alTerminar = useCallback(() => { void bridge.conexiones.refrescar().then(cargar); alCambiar?.() }, [cargar, alCambiar])
  if (tarjetas === null) return <p className={cn('m-0 text-sm text-texto-3', !compacto && 'p-6')}>Mirando tus conexiones…</p>
  if (!tarjetas.length) return <p className={cn('m-0 text-sm text-texto-3', !compacto && 'p-6')}>Tus conexiones se ven en la app de escritorio.</p>
  return <PanelConexiones tarjetas={tarjetas} ahora={ahora} conectar={conectar} alTerminar={alTerminar} compacto={compacto} />
}
