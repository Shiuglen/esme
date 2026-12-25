// Mejorarme de noche: si Esme prueba de noche cambios en sí misma, con qué IA (solo gratis o de tu ordenador), entre qué
// horas y cuánto; lo que pasó las últimas noches y, si se quedó un cambio, deshacerlo. El estado de verdad viene del
// proceso principal (bridge.noche, main/taller-nocturno) y se repinta cuando cambia.
import { Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import type { EstadoNoche } from '../../main/taller-nocturno/servicio'
import type { PreferenciasNoche } from '../../main/taller-nocturno/preferencias'
import { bridge } from '../lib/bridge'
import { Aviso, Seccion } from '../components/Pagina'
import { Segmentos } from '../components/Segmentos'
import { Button } from '../ui/button'
import { Switch } from '../ui/switch'
import { Fila } from './SinTi'

const HORAS = Array.from({ length: 24 }, (_, h) => h)
const hora = (h: number) => `${h}:00`
const CUANTAS = ['4', '20', '60'] as const
const SELECT = 'h-8 rounded-2 border border-linea bg-fondo px-2 text-[13px] text-texto'

/** La frase de arriba: qué hace ahora, o qué le falta para poder hacerlo. */
export function fraseDeNoche(e: EstadoNoche): string {
  const p = e.preferencias
  if (e.trabajando) return 'Me estoy probando ahora mismo. Paro en cuanto vuelvas a usar el ordenador.'
  if (!p.encendido) return 'Apagado. Si lo enciendes, de noche pruebo un cambio en mí misma con tus tareas de examen y me lo quedo solo si no es suerte. Solo con una IA gratis o de tu ordenador: nunca gasto tu dinero.'
  const ia = e.ias.find((i) => i.id === p.ia)?.nombre ?? 'la IA que elegiste'
  return `De ${hora(p.desde)} a ${hora(p.hasta)}, con el ordenador quieto y nada tuyo en marcha, pruebo un cambio en mí misma con ${ia}.`
}

const fecha = (t: number) => new Date(t).toLocaleDateString('es', { day: 'numeric', month: 'short' })

export function DeNoche() {
  const [e, setE] = useState<EstadoNoche | null | undefined>(undefined)
  const [ocupado, setOcupado] = useState(false)
  useEffect(() => {
    let vivo = true
    void bridge.noche.estado().then((x) => { if (vivo) setE(x) }).catch(() => { if (vivo) setE(null) })
    const quitar = bridge.noche.onCambio((x) => setE(x))
    return () => { vivo = false; quitar() }
  }, [])
  const poner = async (c: Partial<PreferenciasNoche>) => {
    setE((x) => (x ? { ...x, preferencias: { ...x.preferencias, ...c } } : x))
    const r = await bridge.noche.ajustar(c)
    if (r.ok) setE(r.estado)
    else { toast.error(r.error); void bridge.noche.estado().then(setE) }
  }
  const hacer = async (que: 'ahora' | 'parar' | 'deshacer') => {
    setOcupado(true)
    try {
      if (que === 'parar') await bridge.noche.parar()
      else if (que === 'ahora') { const r = await bridge.noche.ahora(); if (!r.ok) toast.error(r.error) }
      else { const r = await bridge.noche.deshacer(); if (r.ok) { setE(r.estado); toast('Deshecho: vuelvo a trabajar como antes.') } else toast.error(r.error) }
    } finally { setOcupado(false); void bridge.noche.estado().then(setE).catch(() => {}) }
  }
  if (e === undefined) return null
  if (e === null) return (
    <Seccion titulo="Mejorarme de noche">
      <Aviso tono="info" icono={Sparkles}>Mejorarse de noche se ajusta en la app de escritorio.</Aviso>
    </Seccion>
  )
  return <PanelNoche e={e} ocupado={ocupado} poner={(c) => void poner(c)} hacer={(q) => void hacer(q)} />
}

/** El bloque pintado, sin hablar con la app: lo que ve quien mira y lo que oye quien escucha. */
export function PanelNoche({ e, ocupado, poner, hacer }: { e: EstadoNoche; ocupado: boolean; poner(c: Partial<PreferenciasNoche>): void; hacer(q: 'ahora' | 'parar' | 'deshacer'): void }) {
  const p = e.preferencias
  return (
    <Seccion titulo="Mejorarme de noche">
      <div className="grid divide-y divide-linea rounded-4 border border-linea bg-s1/40">
        <div role="status" className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 px-4 py-3">
          <p className="m-0 flex min-w-[16rem] flex-1 items-start gap-2.5 text-[13px] leading-snug text-texto-2">
            <Sparkles aria-hidden className="mt-0.5 size-4 shrink-0 text-texto-3" strokeWidth={1.75} />
            <span>{fraseDeNoche(e)}</span>
          </p>
          {e.trabajando
            ? <Button size="sm" variant="outline" disabled={ocupado} onClick={() => hacer('parar')}>Parar</Button>
            : <Button size="sm" variant="outline" disabled={ocupado || !!e.falta} onClick={() => hacer('ahora')}>Probar ahora</Button>}
        </div>
        {e.falta && !e.trabajando && <p className="m-0 px-4 py-3 text-[12.5px] leading-snug text-pretty text-texto-3">{e.falta}</p>}
        {e.mejora && (
          <Fila titulo="Lo último que me quedé" frase={`${e.mejora.frase} (${fecha(e.mejora.cuando)}). ${e.mejora.motivo.charAt(0).toUpperCase()}${e.mejora.motivo.slice(1)}.`}>
            <Button size="sm" variant="outline" disabled={ocupado} onClick={() => hacer('deshacer')}>Deshacer</Button>
          </Fila>
        )}
        {e.probando && (
          <p className="m-0 px-4 py-3 text-[12.5px] leading-snug text-pretty text-texto-3">
            A medio probar: {e.probando.frase.charAt(0).toLowerCase()}{e.probando.frase.slice(1)} (llevo {e.probando.tareas} de tus tareas). Sigo la próxima noche.
          </p>
        )}
        <Fila titulo="Mejorarme de noche" frase={p.encendido ? 'Encendido: lo que me quede te lo digo al volver, y se deshace con un gesto.' : 'Apagado: no pruebo nada.'}>
          <Switch aria-label="Mejorarme de noche" checked={p.encendido} onCheckedChange={(v) => poner({ encendido: v })} />
        </Fila>
        <Fila titulo="Con qué IA" frase={e.ias.length ? 'Solo gratis o de tu ordenador. Las de tu ordenador no tienen cuota: una noche da para juzgar un cambio entero; con una gratis, varias noches.' : 'Conecta una IA gratis o una de tu ordenador en «Tus IAs».'}>
          {e.ias.length > 0 && (
            <select aria-label="Con qué IA me pruebo de noche" className={SELECT} value={p.ia ?? ''} onChange={(x) => poner({ ia: x.target.value || null })}>
              {!p.ia && <option value="">Elige una</option>}
              {p.ia && !e.ias.some((i) => i.id === p.ia) && <option value={p.ia}>Ya no está disponible</option>}
              {e.ias.map((i) => <option key={i.id} value={i.id}>{i.nombre}</option>)}
            </select>
          )}
        </Fila>
        <Fila titulo="Entre qué horas" frase="Solo trabajo en esas horas de tu reloj, y solo si no estás usando el ordenador ni hay tareas tuyas en marcha.">
          <span className="flex items-center gap-2 text-[13px] text-texto-2">
            <select aria-label="Desde" className={SELECT} value={p.desde} onChange={(x) => poner({ desde: Number(x.target.value) })}>
              {HORAS.map((h) => <option key={h} value={h}>{hora(h)}</option>)}
            </select>
            a
            <select aria-label="Hasta" className={SELECT} value={p.hasta} onChange={(x) => poner({ hasta: Number(x.target.value) })}>
              {HORAS.map((h) => <option key={h} value={h}>{hora(h)}</option>)}
            </select>
          </span>
        </Fila>
        <Fila titulo="Cuántas tareas por noche" frase="Como mucho. Con una IA gratis la cuota se acaba antes (cada tarea gasta de 15 a 40 peticiones); con una de tu ordenador, no.">
          <Segmentos<string> id="noche-corridas" etiqueta="Cuántas tareas por noche" compacto valor={String(p.corridas)} onCambio={(v) => poner({ corridas: Number(v) })}
            opciones={CUANTAS.map((n) => ({ id: n, texto: n }))} />
        </Fila>
        {e.historia.length > 0 && (
          <div className="grid gap-1.5 px-4 py-3.5">
            <span className="text-[14px] text-texto">Las últimas noches</span>
            <ul className="m-0 grid list-none gap-1 p-0">
              {e.historia.slice(0, 5).map((h) => (
                <li key={`${h.cuando}`} className="text-[12.5px] leading-snug text-pretty text-texto-3">
                  <span className="text-texto-2">{fecha(h.cuando)}</span> · {h.frase}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Seccion>
  )
}

/** Lo que pasó de noche, dicho al volver: una mejora lleva «Deshacer» en el mismo aviso. */
export function useAvisosDeNoche() {
  useEffect(() => bridge.noche.onAviso((a) => {
    const deshacer = async () => { const r = await bridge.noche.deshacer(); if (r.ok) toast('Deshecho: vuelvo a trabajar como antes.'); else toast.error(r.error) }
    const o = { ...(a.cuerpo ? { description: a.cuerpo } : {}), ...(a.deshacer ? { action: { label: 'Deshacer', onClick: () => void deshacer() } } : {}), duration: 20_000 }
    if (a.urgente) toast.error(a.titulo, o)
    else toast(a.titulo, o)
  }), [])
}
