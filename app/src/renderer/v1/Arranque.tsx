// El primer arranque (spec v1): de la nada a tu primera tarea encargada, en una sola escena. Arriba, tus IAs, las que Esme
// encontró en este ordenador, reunidas a su alrededor (Reunion.tsx): la promesa, «todas tus IAs, una sola mente», dicha
// con tus datos y no con un eslogan. Debajo, la primera tarea: pequeña, útil y editable, con tu carpeta si quieres (sin
// ella también sirve), y quién la hará. Nada avanza solo ni se mueve sin motivo: solo mientras busca, al llegar tus IAs y
// mientras encarga. Sin plantillas de serie (operador, 9-nov). Se salta cuando quieras («Saltar», arriba) y se repite desde el
// rail («Ver la bienvenida»).
import { ArrowRight, Check, FolderOpen, LoaderCircle, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { Tarjeta } from '../../main/conexiones/componer'
import { tusIAs } from '../casa/tus-ias'
import { useTarjetas } from '../casa/use-tarjetas'
import { cn } from '../lib/cn'
import { nombreDeCarpeta } from '../lib/carpeta-de-trabajo'
import type { MotorTaller, ResultadoEncargo } from '../lib/bridge'
import { palabra, type CaracterOficio } from './caracter-oficio'
import { faltaCarpeta, fraseDeTusIAs, quienLaHara, tareaSegunCarpeta } from './arranque-logica'
import { guardarBienvenida } from './interfaz'
import { Reunion } from './Reunion'
import { UsarClaude } from './UsarClaude'
import { TusConexiones } from '../paginas/TusConexiones'
import type { PlantillaCasa } from './plantillas-casa'

/** Dónde trabajarán las tareas: la carpeta de la persona (en una copia aislada) o, con null, una carpeta nueva y vacía. */
export type CarpetaDeTrabajo = { ruta: string | null; elegir(): void; nueva(): void }

export function Arranque({ plantilla, caracter, motores, conexiones, escritorio = true, carpeta, onEncargar, onVer, onMotores, onTerminar }: {
  plantilla: PlantillaCasa; caracter: CaracterOficio
  /** Lo que Esme puede lanzar en este ordenador; null mientras lo mira. */
  motores: MotorTaller[] | null
  /** Solo para el laboratorio: conexiones de ejemplo (en la app, las lee del panel de conexiones). */
  conexiones?: Tarjeta[]
  escritorio?: boolean; carpeta?: CarpetaDeTrabajo
  /** Encarga de verdad: «Encargada» solo se dice si el Taller la aceptó. */
  onEncargar(texto: string): Promise<ResultadoEncargo>
  /** Abre la tarea recién encargada: el primer resultado se ve llegar ahí mismo, sin ir a buscarlo a Hoy. */
  onVer?(id: string): void
  onMotores(): void; onTerminar(): void
}) {
  const ruta = carpeta?.ruta ?? null
  // La muestra sigue a la carpeta mientras no la toques: sin carpeta, una que crea algo; con carpeta, una que lee lo tuyo.
  const [texto, setTexto] = useState(() => tareaSegunCarpeta(plantilla.success.task, ruta))
  useEffect(() => { setTexto((t) => tareaSegunCarpeta(t, ruta)) }, [ruta])
  const [envio, setEnvio] = useState<'listo' | 'enviando' | 'hecha' | { error: string }>('listo')
  const encargada = envio === 'hecha'
  const vivas = useTarjetas()
  const tarjetas = conexiones ?? vivas.tarjetas
  // tus IAs: las conectadas, con cómo las pagas; sin panel de conexiones, las que se pueden lanzar aquí
  const instaladas = motores === null ? null : motores.filter((m) => m.instalado).length
  // sin nada que se pueda lanzar aquí, no hay IA que enseñar aunque haya una conexión a medias
  const ias = useMemo(() => (motores === null ? null : instaladas === 0 ? [] : tusIAs(tarjetas, motores, [], vivas.ahora)), [motores, instaladas, tarjetas, vivas.ahora])
  const encargar = async () => {
    setEnvio('enviando')
    const r = await onEncargar(texto.trim()).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }))
    // Encargada: la bienvenida acaba y se abre la tarea, que es donde llega su respuesta (antes decía «La verás en Hoy»
    // y había que salir, buscarla y abrirla; el 8-nov eran dos clics más, con «Terminó sin cambios» por toda pista).
    if (r.ok && onVer) { guardarBienvenida(); onVer(r.id); return }
    setEnvio(r.ok ? 'hecha' : { error: r.error })
  }
  const saltar = () => { guardarBienvenida(); onTerminar() }

  const puedeEncargar = instaladas !== null && instaladas > 0 && !encargada
  const listaParaEncargar = puedeEncargar && texto.trim().length >= 10 && envio !== 'enviando'
  const sinCarpeta = !!carpeta && faltaCarpeta(texto, ruta)
  const quien = quienLaHara(ias)

  return (
    <div role="dialog" aria-modal="true" aria-label="Te damos la bienvenida a Esme"
      className="fixed inset-0 z-40 overflow-y-auto bg-fondo">
      <style>{CSS}</style>
      {/* La ventana no tiene marco: esta franja es su barra (se arrastra desde ella) y deja sitio a sus botones */}
      <div className="barra-ventana fixed inset-x-0 top-0 z-10 flex h-12 items-center justify-end">
        <button type="button" onClick={saltar} aria-label="Saltar la bienvenida"
          className="inline-flex items-center gap-1.5 rounded-full border border-linea bg-s1/80 px-3 py-1.5 text-[12.5px] text-texto-2 backdrop-blur hover:text-texto">
          Saltar<X className="size-3.5" />
        </button>
      </div>

      <div className="mx-auto grid min-h-full w-full max-w-[640px] content-center justify-items-center gap-7 px-6 pt-14 pb-10 max-md:px-4">
        <Reunion ias={ias} ocupada={envio === 'enviando'} />

        <header className="az-sube grid justify-items-center gap-3 text-center">
          <h1 className="m-0 font-display text-[clamp(26px,3.6vw,36px)] leading-[1.12] tracking-tight text-balance text-texto">Soy Esme. Todas tus IAs, una sola mente.</h1>
          <p aria-live="polite" className="m-0 max-w-[54ch] text-[15px] leading-relaxed text-pretty text-texto-2">{fraseDeTusIAs(ias)}</p>
        </header>

        {instaladas === 0 ? (
          !escritorio ? (
            <div className="az-sube grid w-full gap-2 rounded-4 border border-dashed border-linea p-4">
              <p className="m-0 text-[14px] text-texto">Desde el navegador todavía no se puede encargar: tu suscripción y tus claves viven en la app de escritorio.</p>
              <div className="flex flex-wrap gap-2"><button type="button" onClick={saltar} className="rounded-full px-4 py-1.5 text-[13px] text-texto-2 hover:text-texto">Más tarde</button></div>
            </div>
          ) : (
            <div className="az-sube grid w-full gap-3 rounded-4 border border-linea bg-s1 p-4">
              <p className="m-0 text-[14px] text-texto">Tu suscripción entra con tu inicio de sesión, y Esme no la ve ni la guarda.</p>
              <TusConexiones compacto />
              <p className="m-0 text-[13px] text-texto-2">¿No pagas ninguna? Con una clave de OpenRouter, que es gratis, ya hay modelos gratis.</p>
              <div className="flex flex-wrap gap-2"><button type="button" onClick={onMotores} className="rounded-full border border-linea px-4 py-1.5 text-[13px] text-texto">Verlo todo en Ajustes</button>
                <button type="button" onClick={saltar} className="rounded-full px-4 py-1.5 text-[13px] text-texto-2 hover:text-texto">Más tarde</button></div>
            </div>
          )
        ) : (
          <section aria-label="Tu primera tarea" className="az-sube grid w-full gap-3 rounded-4 border border-linea bg-s1 p-4 shadow-sm">
            <div className="grid gap-0.5 px-1">
              <h2 className="m-0 text-[14.5px] font-medium text-texto">Tu primera tarea</h2>
              <p className="m-0 text-[13.5px] text-texto-2">Pequeña y útil, para que la veas trabajar. Cámbiala si quieres.</p>
            </div>
            <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={3} aria-label="La primera tarea"
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && listaParaEncargar) { e.preventDefault(); void encargar() } }}
              className="resize-none rounded-3 border border-linea bg-fondo/60 px-3.5 py-3 text-[15px] leading-relaxed text-texto outline-none focus:border-acento" />
            {carpeta && <LineaCarpeta carpeta={carpeta} bloqueada={encargada || envio === 'enviando'} falta={puedeEncargar && sinCarpeta} />}
            {escritorio && puedeEncargar && <UsarClaude soloSiFaltaEntrar />}
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-1">
              <p role={typeof envio === 'object' ? 'alert' : 'status'} className={cn('m-0 flex min-w-0 flex-1 items-center gap-2 text-[13px]', typeof envio === 'object' ? 'text-peligro' : 'text-texto-2')}>
                {instaladas === null ? <><LoaderCircle className="size-3.5 animate-spin" />Mirando con qué puede trabajar Esme…</>
                  : encargada ? <><Check className="size-4 text-exito" />Encargada. La verás en {palabra(caracter, 'hoy')}.</>
                  : typeof envio === 'object' ? `No se pudo encargar: ${envio.error}`
                  : quien && `${quien} Ves lo que cambia y lo aplicas o lo deshaces.`}
              </p>
              {puedeEncargar && (
                <button type="button" disabled={!listaParaEncargar} onClick={() => void encargar()} title="Encargar (Ctrl o ⌘ + ↵)"
                  className={cn('inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-[14px] disabled:opacity-40', sinCarpeta ? 'border border-linea text-texto hover:bg-s2' : 'bg-acento font-medium text-sobre-acento')}>
                  {envio === 'enviando' ? 'Encargando…' : typeof envio === 'object' ? 'Volver a intentarlo' : sinCarpeta ? 'Encargar sin carpeta' : 'Encargar'}
                  {envio === 'listo' && !sinCarpeta && <ArrowRight className="size-4" />}
                </button>
              )}
              {encargada && (
                <button type="button" onClick={saltar} className="inline-flex items-center gap-2 rounded-full bg-acento px-5 py-2.5 text-[14px] font-medium text-sobre-acento">
                  Entrar<ArrowRight className="size-4" />
                </button>
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  )
}

// La entrada, una vez: el texto y la tarea suben detrás de tus IAs. Con «menos movimiento», todo aparece ya puesto.
const CSS = `
.az-sube { animation: az-sube .5s ease both .25s }
.az-sube + .az-sube { animation-delay: .4s }
@keyframes az-sube { from { opacity: 0; transform: translateY(10px) } }
@media (prefers-reduced-motion: reduce) { .az-sube { animation: none !important } }
`

// Dónde va a trabajar la primera tarea, dicho tal cual: con tus ficheros (en una copia) o en una carpeta nueva. Si la
// tarea pide tus ficheros y no hay carpeta (`falta`), esta misma línea lo dice y lleva el único «Elegir carpeta…».
function LineaCarpeta({ carpeta, bloqueada, falta }: { carpeta: CarpetaDeTrabajo; bloqueada: boolean; falta: boolean }) {
  return (
    <div role={falta ? 'note' : undefined}
      className={cn('flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-3 border px-3.5 py-2.5 text-[14px]', falta ? 'border-acento/40 bg-acento/5 text-texto' : 'border-linea bg-s1/60 text-texto-2')}>
      <FolderOpen className={cn('size-4 shrink-0', falta ? 'text-acento' : 'text-texto-3')} strokeWidth={1.5} />
      {carpeta.ruta ? (
        <span className="min-w-0 flex-1" title={carpeta.ruta}>Trabaja en una copia de <b className="font-medium text-texto">«{nombreDeCarpeta(carpeta.ruta)}»</b>: nada cambia en ella hasta que apliques los cambios.</span>
      ) : falta ? (
        <span className="min-w-0 flex-1">Esta tarea lee tus ficheros: elige su carpeta. Esme trabaja en una copia y no cambia nada hasta que apliques.</span>
      ) : (
        <span className="min-w-0 flex-1">Trabaja en una carpeta nueva. Si quieres que lea tus ficheros, elige su carpeta.</span>
      )}
      {!bloqueada && (
        <span className="flex gap-1">
          <button type="button" onClick={carpeta.elegir}
            className={cn('rounded-full px-3 py-1 text-[13px]', falta ? 'bg-acento font-medium text-sobre-acento' : 'text-acento hover:bg-s2')}>{carpeta.ruta ? 'Cambiar' : 'Elegir carpeta…'}</button>
          {carpeta.ruta && <button type="button" onClick={carpeta.nueva} className="rounded-full px-3 py-1 text-[13px] text-texto-2 hover:bg-s2 hover:text-texto">Carpeta nueva</button>}
        </span>
      )}
    </div>
  )
}
