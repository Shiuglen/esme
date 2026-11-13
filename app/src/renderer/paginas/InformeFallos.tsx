// Ajustes › Sistema › Informe de fallos: lo que falló en esta Esme, agrupado; el JSON exacto que saldría hacia el servidor
// de Esme; y quién decide (tú: preguntar, siempre o nunca). Nada sale a escondidas: lo que se envía es lo que se enseña.
// La pieza de arriba (InformeFallosVista) solo pinta, para verla en el laboratorio; la de abajo habla con la app.
// Y el aviso (AvisoFallos): la primera vez que algo falla, pregunta una vez, abajo, sin tapar nada.
import { Bug, FolderOpen, Send, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { VistaFallos } from '../../main/fallos/servicio'
import { Aviso, Seccion } from '../components/Pagina'
import { Segmentos } from '../components/Segmentos'
import { bridge } from '../lib/bridge'
import { irA } from '../lib/ir'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { haceCuanto } from '../v1/asuntos'
import { FRASE_MODO, QUE_LLEVA, QUE_NO_LLEVA, queFallo, resumenFallos, vecesDe } from './fallos-textos'

const BOTON = 'inline-flex h-8 items-center gap-1.5 rounded-full border border-linea px-3.5 text-[12.5px] text-texto-2 hover:text-texto disabled:opacity-50'
const BOTON_PRINCIPAL = 'inline-flex h-8 items-center gap-1.5 rounded-full bg-acento px-4 text-[12.5px] font-medium text-sobre-acento disabled:opacity-50'

export function InformeFallosVista({ v, enviando = false, ahora = Date.now(), onEnviar, onModo, onBorrar, onCarpeta }: {
  v: VistaFallos
  enviando?: boolean
  ahora?: number
  onEnviar(): void
  onModo(m: VistaFallos['modo']): void
  onBorrar(): void
  onCarpeta(): void
}) {
  return (
    <Seccion titulo="Informe de fallos" cuenta={v.fallos.length || undefined}>
      <div className="grid divide-y divide-linea rounded-4 border border-linea bg-s1/40">
        <p role="status" className="m-0 flex items-start gap-2.5 px-4 py-3 text-[13px] leading-snug text-texto-2">
          <Bug aria-hidden className="mt-0.5 size-4 shrink-0 text-texto-3" strokeWidth={1.75} />
          <span>{resumenFallos(v)}</span>
        </p>

        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3.5">
          <div className="grid min-w-[16rem] flex-1 gap-0.5">
            <span className="text-[14px] text-texto">Enviar los fallos a Esme</span>
            <span className="text-[12.5px] leading-snug text-pretty text-texto-3">{FRASE_MODO[v.modo]}</span>
          </div>
          <Segmentos<VistaFallos['modo']> id="fallos-modo" etiqueta="Enviar los fallos a Esme" valor={v.modo} onCambio={onModo}
            opciones={[{ id: 'preguntar', texto: 'Preguntarme' }, { id: 'siempre', texto: 'Siempre' }, { id: 'nunca', texto: 'Nunca' }]} />
        </div>

        {v.fallos.length > 0 && (
          <ul className="m-0 grid list-none divide-y divide-linea p-0" aria-label="Lo que ha fallado">
            {v.fallos.slice(0, 8).map((f) => (
              <li key={`${f.huella}-${f.version}`} className="grid gap-0.5 px-4 py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
                  <span className="text-[13.5px] text-texto">{queFallo(f)}</span>
                  <span className="text-[12px] text-texto-3 tabular-nums">
                    {vecesDe(f.veces)} · {haceCuanto(Date.parse(f.ultima), ahora)} · versión {f.version} · {f.enviado ? 'enviado' : 'sin enviar'}
                  </span>
                </div>
                <span className="font-mono text-[12px] leading-snug break-words text-texto-2">{f.mensaje}</span>
              </li>
            ))}
            {v.fallos.length > 8 && <li className="px-4 py-2.5 text-[12.5px] text-texto-3">Y {v.fallos.length - 8} más, en la carpeta del registro.</li>}
          </ul>
        )}

        {v.cuerpo && (
          <Collapsible className="px-4 py-3">
            <CollapsibleTrigger className="text-left text-[13px] text-texto-2 underline-offset-4 hover:text-texto hover:underline">Ver exactamente lo que saldría</CollapsibleTrigger>
            <CollapsibleContent>
              <p className="mt-2 mb-2 max-w-[66ch] text-[12.5px] leading-snug text-pretty text-texto-3">{QUE_LLEVA} {QUE_NO_LLEVA}</p>
              <pre tabIndex={0} aria-label="Lo que saldría, tal cual" className="m-0 max-h-72 overflow-auto rounded-3 border border-linea bg-s2/60 p-3 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap break-words text-texto-2">{v.cuerpo}</pre>
            </CollapsibleContent>
          </Collapsible>
        )}

        {v.ultimoEnvio && !v.ultimoEnvio.ok && v.pendientes > 0 && (
          <div className="px-4 py-3"><Aviso tono="atencion" titulo="El último envío no llegó">{v.ultimoEnvio.motivo}</Aviso></div>
        )}

        <div className="flex flex-wrap items-center gap-2 px-4 py-3">
          {v.pendientes > 0 && (
            <button type="button" disabled={enviando || !v.faro} onClick={onEnviar} className={BOTON_PRINCIPAL}>
              <Send aria-hidden className="size-3.5" />{enviando ? 'Enviando…' : v.pendientes === 1 ? 'Enviar el fallo' : `Enviar los ${v.pendientes} fallos`}
            </button>
          )}
          <button type="button" onClick={onCarpeta} className={BOTON}><FolderOpen aria-hidden className="size-3.5" />Abrir la carpeta del registro</button>
          {v.fallos.length > 0 && <button type="button" onClick={onBorrar} className={BOTON}><Trash2 aria-hidden className="size-3.5" />Borrar</button>}
          {v.pendientes > 0 && !v.faro && <span className="text-[12.5px] text-texto-3">Para enviar, pon la dirección del Faro en Ajustes › Cuenta.</span>}
        </div>
      </div>
    </Seccion>
  )
}

function useFallos() {
  const [v, setV] = useState<VistaFallos | null | undefined>(undefined)
  useEffect(() => {
    let vivo = true
    void bridge.fallos.vista().then((x) => { if (vivo) setV(x) }).catch(() => { if (vivo) setV(null) })
    const quitar = bridge.fallos.onCambio((x) => setV(x))
    return () => { vivo = false; quitar() }
  }, [])
  return [v, setV] as const
}

/** La sección de Ajustes › Sistema, conectada a la app. */
export function InformeFallos() {
  const [v, setV] = useFallos()
  const [enviando, setEnviando] = useState(false)
  if (v === undefined) return null
  if (v === null) return (
    <Seccion titulo="Informe de fallos">
      <Aviso tono="info" icono={Bug}>Lo que falla se apunta y se envía, si tú quieres, desde la app de escritorio.</Aviso>
    </Seccion>
  )
  const enviar = async () => {
    setEnviando(true)
    const r = await bridge.fallos.enviar().finally(() => setEnviando(false))
    if (r.ok) toast.success(r.enviados === 1 ? 'Fallo enviado. Gracias.' : `${r.enviados} fallos enviados. Gracias.`)
    else toast.error(r.motivo)
  }
  const modo = async (m: VistaFallos['modo']) => {
    setV({ ...v, modo: m })
    const r = await bridge.fallos.modo(m)
    if (r.ok) setV(r.vista); else { toast.error(r.error); void bridge.fallos.vista().then(setV) }
  }
  const carpeta = async () => { const r = await bridge.fallos.carpeta(); if (!r.ok) toast.error(r.error) }
  return <InformeFallosVista v={v} enviando={enviando} onEnviar={() => void enviar()} onModo={(m) => void modo(m)} onBorrar={() => void bridge.fallos.borrar().then(setV)} onCarpeta={() => void carpeta()} />
}

const ID_AVISO = 'esme-fallos'

/** Lo que pregunta el aviso. Aparte para verlo en el laboratorio. */
export function PreguntaFallos({ onVer, onSiempre, onNo }: { onVer(): void; onSiempre(): void; onNo(): void }) {
  return (
    <div role="alertdialog" aria-label="Algo falló en Esme" className="grid w-[356px] max-w-[calc(100vw-2rem)] gap-2.5 rounded-3 border border-linea bg-s2 p-4 text-texto shadow-lg">
      <div className="flex items-start gap-2.5">
        <Bug aria-hidden className="mt-0.5 size-4 shrink-0 text-texto-3" strokeWidth={1.75} />
        <div className="grid gap-0.5">
          <span className="text-[13.5px] font-medium">Algo falló en Esme</span>
          <span className="text-[12.5px] leading-snug text-pretty text-texto-2">Está apuntado en este ordenador. ¿Lo envías para que se arregle? Antes ves exactamente lo que sale.</span>
        </div>
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onNo} className={BOTON}>No</button>
        <button type="button" onClick={onSiempre} className={BOTON}>Enviar siempre</button>
        <button type="button" onClick={onVer} className={BOTON_PRINCIPAL}>Ver y enviar</button>
      </div>
    </div>
  )
}

/** El aviso: una vez por sesión, cuando algo falla y aún no has decidido. No pinta nada: usa los avisos de la ventana. */
export function AvisoFallos() {
  const [v] = useFallos()
  const puesto = useRef(false)
  const avisar = !!v?.avisar
  useEffect(() => {
    if (!avisar) { if (puesto.current) { toast.dismiss(ID_AVISO); puesto.current = false } return }
    if (puesto.current) return
    puesto.current = true
    const cerrar = () => { toast.dismiss(ID_AVISO); puesto.current = false }
    toast.custom(() => (
      <PreguntaFallos
        onVer={() => { cerrar(); void bridge.fallos.avisoVisto(); irA({ seccion: 'ajustes', pestana: 'sistema' }) }}
        onSiempre={() => { cerrar(); void bridge.fallos.modo('siempre').then((r) => { if (r.ok) toast.success('Hecho: los fallos se envían solos. Se cambia en Ajustes › Sistema.') }) }}
        onNo={() => { cerrar(); void bridge.fallos.avisoVisto() }}
      />
    ), { id: ID_AVISO, duration: Infinity })
  }, [avisar])
  return null
}
