// El primer arranque, cinematográfico (spec v1, última prioridad): en ~30 s, de la nada a tu puesto montado. Funde la
// bienvenida de tres pasos (6973741) con la gota (Personaje) y las plantillas transformadoras. La gota pregunta a qué te
// dedicas; al elegir, la app de detrás se transforma en vivo (letra, vocabulario, equipo, secciones) y la gota lo narra;
// termina con una primera tarea real (success.task). Movimiento espectacular SOLO aquí; con «menos movimiento», estático y
// claro. Se salta cuando quieras y se repite desde el rail («Ver la bienvenida»). Nada inventado: tu texto es tuyo, y la tarea sale de la plantilla.
import { ArrowRight, Check, FolderOpen, LoaderCircle, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { cn } from '../lib/cn'
import { nombreDeCarpeta } from '../lib/carpeta-de-trabajo'
import type { ResultadoEncargo } from '../lib/bridge'
import { palabra, type CaracterOficio } from './caracter-oficio'
import { eleccionArranque, faltaCarpeta, ordenArranque, RECOMENDADA, siguiente, TAREA_SIN_FICHEROS, type Fase } from './arranque-logica'
import { leerPropuesta } from './plantilla-propuesta'
import { guardarBienvenida, guardarPlantilla } from './interfaz'
import { Personaje } from './Personaje'
import { UsarClaude } from './UsarClaude'
import type { PlantillaCasa } from './plantillas-casa'
import { DONDE_CLAVES } from '../../main/donde-claves'

/** Dónde trabajarán las tareas: la carpeta de la persona (en una copia aislada) o, con null, una carpeta nueva y vacía. */
export type CarpetaDeTrabajo = { ruta: string | null; elegir(): void; nueva(): void }

export function Arranque({ plantillas, plantilla, caracter, motores, escritorio = true, carpeta, onEncargar, onVer, onTienda, onMotores, onTerminar, onProponer, onPlantillaLocal, faseInicial = 'hola' }: {
  plantillas: PlantillaCasa[]; plantilla: PlantillaCasa; caracter: CaracterOficio; motores: number | null; escritorio?: boolean; carpeta?: CarpetaDeTrabajo
  /** Encarga de verdad: «Encargada» solo se dice si el Taller la aceptó. */
  onEncargar(texto: string): Promise<ResultadoEncargo>
  /** Abre la tarea recién encargada: el primer resultado se ve llegar ahí mismo, sin ir a buscarlo a Hoy. */
  onVer?(id: string): void
  onTienda(): void; onMotores(): void; onTerminar(): void; faseInicial?: Fase
  onProponer?(descripcion: string): Promise<string>
  onPlantillaLocal?(local: PlantillaCasa): void
}) {
  const [fase, setFase] = useState<Fase>(faseInicial)
  const [libre, setLibre] = useState('')
  const [texto, setTexto] = useState(plantilla.success.task)
  const [envio, setEnvio] = useState<'listo' | 'enviando' | 'hecha' | { error: string }>('listo')
  const encargada = envio === 'hecha'
  const encargar = async () => {
    setEnvio('enviando')
    const r = await onEncargar(texto.trim()).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }))
    // Encargada: la bienvenida acaba y se abre la tarea, que es donde llega su respuesta (antes decía «La verás en Hoy»
    // y había que salir, buscarla y abrirla; el 8-nov eran dos clics más, con «Terminó sin cambios» por toda pista).
    if (r.ok && onVer) { guardarBienvenida(); onVer(r.id); return }
    setEnvio(r.ok ? 'hecha' : { error: r.error })
  }
  const [proponiendo, setProponiendo] = useState(false)
  const [avisoProp, setAvisoProp] = useState<string | null>(null)
  const avanzar = (f: Fase) => { if (f === 'fin') { guardarBienvenida(); onTerminar() } else setFase(f) }
  const saltar = () => avanzar('fin')
  // la gota saluda y, si no tocas, da paso a la pregunta
  useEffect(() => { if (fase !== 'hola') return; const k = setTimeout(() => setFase('oficio'), 2600); return () => clearTimeout(k) }, [fase])

  const elegir = (e: { id?: string; libre?: string }) => {
    const r = eleccionArranque(plantillas, e)
    guardarPlantilla(r.plantillaId)   // la app de detrás se transforma al momento (App re-viste la piel y cambia el oficio)
    setTexto(r.primeraTarea)
    setFase('montaje')
  }
  const proponer = async () => {
    if (!onProponer || !onPlantillaLocal || libre.trim().length < 12) return
    setProponiendo(true); setAvisoProp(null)
    try {
      const r = leerPropuesta(await onProponer(libre.trim()), 'yo')
      if (!r.ok) { setAvisoProp('Esme no pudo montarte una plantilla a medida; elige una de arriba o prueba con otras palabras.'); return }
      onPlantillaLocal(r.plantilla)   // la guarda, cambia a ella y la app se transforma
      setTexto(r.plantilla.success.task); setFase('montaje')
    } catch { setAvisoProp('No pude proponer una plantilla ahora mismo; elige una de arriba.') }
    finally { setProponiendo(false) }
  }
  const puedeEncargar = motores !== null && motores > 0 && !encargada
  const sinCarpeta = !!carpeta && faltaCarpeta(texto, carpeta.ruta)
  const gesto = fase === 'montaje' || encargada ? 'celebra' : fase === 'oficio' || fase === 'tarea' ? 'asoma' : 'respira'

  return (
    <div role="dialog" aria-modal="true" aria-label="Te damos la bienvenida a Esme"
      className={cn('az-raiz fixed inset-0 z-40 grid place-items-center overflow-auto p-6 max-md:p-4', fase === 'montaje' ? 'az-abre' : 'bg-fondo')}>
      <style>{CSS}</style>
      {/* La ventana no tiene marco: esta franja es su barra (se arrastra desde ella) y deja sitio a sus botones */}
      <div className="barra-ventana fixed inset-x-0 top-0 z-10 flex h-12 items-center justify-end">
        {fase !== 'fin' && (
          <button type="button" onClick={saltar} aria-label="Saltar la bienvenida"
            className="inline-flex items-center gap-1.5 rounded-full border border-linea bg-s1/80 px-3 py-1.5 text-[12.5px] text-texto-2 backdrop-blur hover:text-texto">
            Saltar<X className="size-3.5" />
          </button>
        )}
      </div>

      <div className="az-caja grid w-full max-w-[760px] content-start gap-7">
        <div className="flex items-center gap-4">
          <span className="az-gota shrink-0"><Personaje gesto={gesto} tam={fase === 'hola' ? 96 : 60} /></span>
          <p aria-live="polite" className="az-dice font-display text-[clamp(22px,3.4vw,34px)] leading-[1.15] text-texto">
            {fase === 'hola' && 'Soy Esme. Déjame montar tu sitio.'}
            {fase === 'oficio' && '¿A qué te dedicas?'}
            {fase === 'montaje' && `Tu sitio está listo: ${plantilla.name}.`}
            {fase === 'tarea' && 'Y para estrenarlo, una primera tarea.'}
          </p>
        </div>

        {fase === 'oficio' && (
          <section aria-label="Elige a qué te dedicas" className="az-sube grid gap-4">
            <div className="grid grid-cols-[repeat(auto-fit,minmax(230px,1fr))] gap-3">
              {ordenArranque(plantillas).map((p, i) => (
                <button key={p.id} type="button" onClick={() => elegir({ id: p.id })} style={{ animationDelay: `${i * 70}ms` }}
                  className={cn('az-carta grid content-start gap-2.5 rounded-4 border p-5 text-left transition-colors hover:border-acento hover:bg-s1',
                    p.id === RECOMENDADA ? 'border-acento/60 bg-s1/60' : 'border-linea')}>
                  <span className="font-display text-[20px] text-texto">{p.name}</span>
                  {p.id === RECOMENDADA && <span className="text-[11.5px] font-medium tracking-wide text-acento uppercase">Recomendada · la cambias cuando quieras</span>}
                  <span className="text-[13.5px] leading-snug text-texto-2">{p.description}</span>
                  <span className="flex flex-wrap gap-1 pt-1">
                    {p.oficio.secciones.map((s) => <span key={s.id} className="rounded-full border border-linea px-2 py-0.5 text-[11.5px] text-texto-3">{s.nombre}</span>)}
                  </span>
                </button>
              ))}
            </div>
            <form onSubmit={(e) => { e.preventDefault(); if (onProponer) void proponer(); else elegir({ libre }) }} className="grid gap-2">
              <div className="flex gap-2 max-sm:flex-col">
                <input value={libre} onChange={(e) => setLibre(e.target.value)} placeholder="O dímelo con tus palabras: «soy arquitecta y llevo obras»"
                  aria-label="Dilo con tus palabras" className="min-w-0 flex-1 rounded-full border border-linea bg-s1 px-4 py-2.5 text-[14px] text-texto outline-none focus:border-acento" />
                {onProponer
                  ? <button type="submit" disabled={proponiendo || libre.trim().length < 12} className="shrink-0 rounded-full bg-acento px-5 py-2.5 text-[14px] font-medium text-sobre-acento disabled:opacity-40">{proponiendo ? 'Esme piensa…' : 'Montarme una plantilla con esto'}</button>
                  : <button type="submit" disabled={libre.trim().length < 12} className="shrink-0 rounded-full bg-acento px-5 py-2.5 text-[14px] font-medium text-sobre-acento disabled:opacity-40">Montar mi sitio</button>}
              </div>
              {avisoProp && <p className="m-0 text-[13px] text-peligro">{avisoProp}</p>}
            </form>
          </section>
        )}

        {fase === 'montaje' && (
          <section aria-label="Tu puesto, montado" className="az-sube grid gap-5">
            <p className="m-0 max-w-[60ch] text-[16px] leading-relaxed text-texto-2">{plantilla.description} He vestido tu sitio con tu letra y tu vocabulario.</p>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3">
              <div className="grid content-start gap-2 rounded-4 border border-linea bg-s1 p-4">
                <span className="text-[12px] font-medium tracking-[0.1em] text-texto-3 uppercase">Tus secciones</span>
                <span className="flex flex-wrap gap-1.5">{plantilla.oficio.secciones.map((s) => <span key={s.id} className="rounded-full border border-linea px-2.5 py-0.5 text-[12.5px] text-texto-2">{s.nombre}</span>)}</span>
              </div>
              <div className="grid content-start gap-2 rounded-4 border border-linea bg-s1 p-4">
                <span className="text-[12px] font-medium tracking-[0.1em] text-texto-3 uppercase">{palabra(caracter, 'equipo')}</span>
                <ul className="m-0 grid list-none gap-1 p-0">{caracter.equipo.map((m) => <li key={m.id} className="text-[13.5px] text-texto-2"><span className="text-texto">{m.nombre}</span> · {m.rol}</li>)}</ul>
              </div>
            </div>
            <button type="button" onClick={() => avanzar(siguiente('montaje'))} className="inline-flex items-center gap-2 justify-self-start rounded-full bg-acento px-5 py-2.5 text-[14px] font-medium text-sobre-acento">
              Y ahora, tu primera tarea<ArrowRight className="size-4" />
            </button>
          </section>
        )}

        {fase === 'tarea' && (
          <section aria-label="Tu primera tarea" className="az-sube grid gap-4">
            <p className="m-0 max-w-[60ch] text-[15.5px] leading-relaxed text-texto-2">Pequeña y útil, para ver trabajar a tu equipo.</p>
            {carpeta && <LineaCarpeta carpeta={carpeta} bloqueada={encargada || envio === 'enviando'} />}
            <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={4} aria-label="La primera tarea"
              className="rounded-4 border border-linea bg-s1 p-4 text-[15px] leading-relaxed text-texto outline-none focus:border-acento" />
            {escritorio && motores !== null && motores > 0 && !encargada && <UsarClaude soloSiFaltaEntrar />}
            {motores === null ? (
              <p role="status" className="m-0 flex items-center gap-2 text-[14px] text-texto-2"><LoaderCircle className="size-4 animate-spin" />Mirando qué motores tienes…</p>
            ) : motores === 0 && !escritorio ? (
              <div className="grid gap-2 rounded-4 border border-dashed border-linea p-4">
                <p className="m-0 text-[14px] text-texto">Desde el navegador todavía no se puede encargar: los motores y tus claves viven en la app de escritorio.</p>
                <div className="flex flex-wrap gap-2"><button type="button" onClick={saltar} className="rounded-full px-4 py-1.5 text-[13px] text-texto-2 hover:text-texto">Más tarde</button></div>
              </div>
            ) : motores === 0 ? (
              <div className="grid gap-2 rounded-4 border border-dashed border-linea p-4">
                <p className="m-0 text-[14px] text-texto">Aún no tienes ningún motor que pueda trabajar. Si pagas Claude, úsalo aquí:</p>
                <UsarClaude />
                <p className="m-0 text-[13.5px] text-texto-2">O pega la clave de un proveedor en {DONDE_CLAVES} y trabaja Esme misma, o instala un agente desde la Tienda (cada agente pide entrar en su cuenta).</p>
                <div className="flex flex-wrap gap-2"><button type="button" onClick={onMotores} className="rounded-full border border-linea px-4 py-1.5 text-[13px] text-texto">Pegar una clave</button>
                  <button type="button" onClick={onTienda} className="rounded-full border border-linea px-4 py-1.5 text-[13px] text-texto">Ir a la Tienda</button>
                  <button type="button" onClick={saltar} className="rounded-full px-4 py-1.5 text-[13px] text-texto-2 hover:text-texto">Más tarde</button></div>
              </div>
            ) : encargada ? (
              <p role="status" className="m-0 flex items-center gap-2 text-[14.5px] text-texto"><Check className="size-4 text-exito" />Encargada. La verás en {palabra(caracter, 'hoy')}.</p>
            ) : typeof envio === 'object' ? (
              <p role="alert" className="m-0 text-[14px] text-peligro">No se pudo encargar: {envio.error}</p>
            ) : null}
            {puedeEncargar && sinCarpeta && carpeta && envio !== 'enviando' && (
              <div role="note" className="grid gap-2.5 rounded-4 border border-acento/40 bg-acento/5 p-4">
                <p className="m-0 max-w-[62ch] text-[14px] leading-relaxed text-texto">Esta tarea lee tus ficheros y, sin carpeta, trabajaría en una vacía. Elige su carpeta: Esme trabaja en una copia y no cambia nada hasta que apliques.</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={carpeta.elegir} className="inline-flex items-center gap-2 rounded-full bg-acento px-4 py-1.5 text-[13.5px] font-medium text-sobre-acento"><FolderOpen className="size-4" />Elegir carpeta…</button>
                  <button type="button" onClick={() => setTexto(TAREA_SIN_FICHEROS)} className="rounded-full border border-linea px-4 py-1.5 text-[13.5px] text-texto hover:bg-s2">Mejor, una tarea sin ficheros</button>
                </div>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {puedeEncargar && (
                <button type="button" disabled={texto.trim().length < 10 || envio === 'enviando'} onClick={() => void encargar()}
                  className={cn('rounded-full px-5 py-2.5 text-[14px] disabled:opacity-40', sinCarpeta ? 'border border-linea text-texto hover:bg-s2' : 'bg-acento font-medium text-sobre-acento')}>
                  {envio === 'enviando' ? 'Encargando…' : typeof envio === 'object' ? 'Volver a intentarlo' : sinCarpeta ? 'Encargar sin carpeta' : 'Encargar'}</button>
              )}
              <button type="button" onClick={saltar} className={cn('inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-[14px]', encargada ? 'bg-acento font-medium text-sobre-acento' : 'text-texto-2 hover:text-texto')}>
                {encargada ? 'Entrar' : 'Entrar sin tarea'}<ArrowRight className="size-4" />
              </button>
            </div>
          </section>
        )}
      </div>
    </div>
  )
}

// El espectáculo, solo aquí: la gota entra, el texto se escribe, las cartas suben escalonadas, y al montar el sitio el
// velo se abre para enseñar la app ya transformada. Con «menos movimiento», nada se mueve: todo aparece ya puesto.
const CSS = `
.az-raiz { transition: background-color .5s ease }
.az-abre { background: color-mix(in oklab, var(--fondo) 30%, transparent); backdrop-filter: blur(2px) }
.az-gota { animation: az-entra .6s cubic-bezier(.3,1.4,.5,1) }
@keyframes az-entra { from { opacity: 0; transform: translateY(14px) scale(.7) } }
.az-dice { animation: az-dice .5s ease both }
@keyframes az-dice { from { opacity: 0; transform: translateY(6px) } }
.az-sube { animation: az-sube .45s ease both .1s }
@keyframes az-sube { from { opacity: 0; transform: translateY(12px) } }
.az-carta { animation: az-carta .5s cubic-bezier(.2,.8,.2,1) both }
@keyframes az-carta { from { opacity: 0; transform: translateY(16px) } }
@media (prefers-reduced-motion: reduce) {
  .az-raiz, .az-gota, .az-dice, .az-sube, .az-carta { animation: none !important; transition: none }
  .az-abre { backdrop-filter: none }
}
`

// Dónde va a trabajar la primera tarea, dicho tal cual: con tus ficheros (en una copia) o en una carpeta vacía.
function LineaCarpeta({ carpeta, bloqueada }: { carpeta: CarpetaDeTrabajo; bloqueada: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-3 border border-linea bg-s1/60 px-3.5 py-2.5 text-[14px] text-texto-2">
      <FolderOpen className="size-4 shrink-0 text-texto-3" strokeWidth={1.5} />
      {carpeta.ruta ? (
        <span className="min-w-0 flex-1" title={carpeta.ruta}>Trabaja en una copia de <b className="font-medium text-texto">«{nombreDeCarpeta(carpeta.ruta)}»</b>: nada cambia en ella hasta que apliques los cambios.</span>
      ) : (
        <span className="min-w-0 flex-1">Trabaja en una carpeta nueva y vacía. Si quieres que use tus ficheros, elige su carpeta.</span>
      )}
      {!bloqueada && (
        <span className="flex gap-1">
          <button type="button" onClick={carpeta.elegir} className="rounded-full px-3 py-1 text-[13px] text-acento hover:bg-s2">{carpeta.ruta ? 'Cambiar' : 'Elegir carpeta…'}</button>
          {carpeta.ruta && <button type="button" onClick={carpeta.nueva} className="rounded-full px-3 py-1 text-[13px] text-texto-2 hover:bg-s2 hover:text-texto">Carpeta nueva</button>}
        </span>
      )}
    </div>
  )
}
