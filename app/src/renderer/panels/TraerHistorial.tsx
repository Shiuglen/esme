// Trae lo que ya saben de ti: la exportación de ChatGPT o de Claude entra en tu memoria y se queda en tu ordenador.
// Es lo primero que hace falta en una memoria vacía (ningún otro asistente se lleva tu historia de otro), así que con la
// memoria vacía se abre solo (lo mira una vez, al montarse); con recuerdos, es una línea que se despliega.
// La ventana nunca ve la ruta del fichero: pide elegir (el proceso principal abre el diálogo y se la queda) y luego
// traer. El avance llega por los eventos de la memoria (`historial`), tanda a tanda: un historial de años tarda minutos.
import { Check, ChevronDown, Loader2, MessagesSquare } from 'lucide-react'
import { useEffect, useState } from 'react'
import { bridge, type Historial } from '../lib/bridge'
import { cn } from '../lib/cn'
import { avanceDe, fraseAvance, fraseFinal, notasFinal } from './historial-cuenta'

type Estado =
  | { fase: 'quieto' }
  | { fase: 'trayendo'; nombre: string; avance: string }
  | { fase: 'hecho'; r: Historial }
  | { fase: 'error'; error: string }

const A_QUIEN: Record<string, string> = { chatgpt: 'ChatGPT', claude: 'Claude', mixto: 'ChatGPT o a Claude' }

export function TraerHistorial(props: { onChanged(): void }) {
  const [abierto, setAbierto] = useState(false)
  const [respuestas, setRespuestas] = useState(true)
  const [e, setE] = useState<Estado>({ fase: 'quieto' })
  useEffect(() => { void bridge.mente.salud().then((s) => { if (s.memories === 0) setAbierto(true) }).catch(() => {}) }, [])
  const trayendo = e.fase === 'trayendo'
  useEffect(() => {
    if (!trayendo) return
    return bridge.mente.onEvento((ev) => {
      const a = avanceDe(ev)
      if (a) setE((x) => (x.fase === 'trayendo' ? { ...x, avance: fraseAvance(a) } : x))
    })
  }, [trayendo])

  async function elegirYTraer() {
    try {
      const elegido = await bridge.mente.historialElegir()
      if (!elegido) return
      setE({ fase: 'trayendo', nombre: elegido.nombre, avance: 'Leyendo tu historial…' })
      const r = await bridge.mente.historialTraer(respuestas)
      setE({ fase: 'hecho', r })
      props.onChanged()
    } catch (err) {
      setE({ fase: 'error', error: err instanceof Error ? err.message : String(err) })
    }
  }

  if (!abierto) {
    return (
      <button type="button" onClick={() => setAbierto(true)}
        className="inline-flex items-center gap-1.5 justify-self-start rounded-full px-1 text-[12px] text-texto-3 hover:text-texto">
        <MessagesSquare className="size-3.5" strokeWidth={1.75} />Trae lo que ChatGPT o Claude ya saben de ti<ChevronDown className="size-3" />
      </button>
    )
  }

  return (
    <section aria-label="Trae tu historial de ChatGPT o de Claude" className="grid gap-2 rounded-3 border border-linea bg-s1/50 p-3">
      <div className="flex items-start gap-2.5">
        <MessagesSquare className="mt-0.5 size-4 shrink-0 text-acento" strokeWidth={1.75} />
        <div className="grid min-w-0 gap-1">
          <p className="m-0 text-[13.5px] font-medium text-texto">Trae lo que ya saben de ti</p>
          <p className="m-0 text-[12.5px] leading-5 text-texto-2">
            Tus conversaciones con ChatGPT o con Claude entran en tu memoria y cualquier IA que uses aquí las tiene en cuenta. Se quedan en tu ordenador.
          </p>
        </div>
      </div>

      {e.fase === 'trayendo' ? (
        <div role="status" className="grid gap-0.5 px-1">
          <p className="m-0 flex items-center gap-2 text-[12.5px] text-texto-2">
            <Loader2 className="size-3.5 shrink-0 animate-spin motion-reduce:animate-none" />{e.avance}
          </p>
          <p className="m-0 truncate pl-5.5 text-[11.5px] text-texto-3">{e.nombre} · puedes seguir con otra cosa mientras tanto</p>
        </div>
      ) : e.fase === 'hecho' ? (
        <div role="status" className="grid gap-1 px-1">
          <p className="m-0 flex items-start gap-1.5 text-[12.5px] text-texto"><Check className="mt-0.5 size-3.5 shrink-0 text-exito" />{fraseFinal(e.r)}</p>
          {notasFinal(e.r).map((n) => <p key={n} className="m-0 pl-5 text-[12px] text-texto-3">{n}</p>)}
          {e.r.añadidos > 0 && <p className="m-0 pl-5 text-[12px] text-texto-3">Pruébalo: pregunta algo que solo le habías contado a {A_QUIEN[e.r.origen] ?? 'ChatGPT o a Claude'}.</p>}
        </div>
      ) : (
        <>
          <details className="px-1 text-[12px] text-texto-3">
            <summary className="cursor-pointer select-none hover:text-texto-2">Cómo conseguir tu exportación</summary>
            <ul className="m-0 mt-1.5 grid gap-1 pl-4">
              <li>ChatGPT: Configuración › Controles de datos › Exportar datos.</li>
              <li>Claude: Configuración › Privacidad › Exportar datos.</li>
              <li>Te llega un correo con un .zip: elígelo aquí tal cual, sin descomprimir.</li>
            </ul>
          </details>
          <label className="flex items-center gap-2 px-1 text-[12px] text-texto-2">
            <input type="checkbox" checked={respuestas} onChange={(x) => setRespuestas(x.target.checked)} className="accent-[var(--acento)]" />
            Guardar también un resumen de lo que te contestaron
          </label>
          {e.fase === 'error' && <p role="alert" className="m-0 px-1 text-[12px] text-peligro">{e.error}</p>}
        </>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => void elegirYTraer()} disabled={trayendo}
          className={cn('inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-medium disabled:opacity-40',
            e.fase === 'hecho' ? 'border border-linea text-texto-2 hover:text-texto' : 'bg-acento text-sobre-acento')}>
          {e.fase === 'hecho' ? 'Traer otra exportación' : e.fase === 'error' ? 'Elegir otro fichero' : 'Elegir la exportación'}
        </button>
        {!trayendo && (
          <button type="button" onClick={() => setAbierto(false)} className="h-8 rounded-full px-2 text-[12px] text-texto-3 hover:text-texto">Ocultar</button>
        )}
      </div>
    </section>
  )
}
