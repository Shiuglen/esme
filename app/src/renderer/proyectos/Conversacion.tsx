// La conversación del proyecto con la coordinadora: lo que le pides, lo que te cuenta y lo que te pregunta, en orden.
// Escribirle la despierta; mientras piensa se dice (y solo entonces algo se mueve).
import { ArrowUp } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Decision, EstadoProyecto } from '../../main/proyectos/modelo'
import { Markdown } from '../chat/Markdown'
import { cn } from '../lib/cn'
import { haceCuanto } from '../v1/asuntos'
import { TarjetaDecision } from './TarjetaDecision'
import { conversacion } from './vista-proyecto'

export function Conversacion({ e, pensando, ahora, onEnviar, onElegir, className }: {
  e: EstadoProyecto; pensando: boolean; ahora: number
  onEnviar(texto: string): Promise<boolean>; onElegir(d: Decision, i: number): void; className?: string
}) {
  const turnos = useMemo(() => conversacion(e), [e])
  const [texto, setTexto] = useState('')
  const [enviando, setEnviando] = useState(false)
  const fondo = useRef<HTMLDivElement>(null)
  useEffect(() => { const el = fondo.current; if (el) el.scrollTop = el.scrollHeight }, [turnos.length, pensando])
  const enviar = async () => {
    const x = texto.trim(); if (!x || enviando) return
    setEnviando(true)
    if (await onEnviar(x)) setTexto('')
    setEnviando(false)
  }

  return (
    <section aria-label="Conversación con la coordinadora" className={cn('flex min-h-0 flex-col overflow-hidden rounded-4 border border-linea bg-s1', className)}>
      <header className="flex items-center gap-2 border-b border-linea px-4 py-3">
        <span aria-hidden className={cn('size-2 rounded-full bg-acento', pensando && 'motion-safe:animate-pulse')} />
        <span className="text-[13.5px] font-medium text-texto">Coordinadora</span>
        <span className="text-[12px] text-texto-3">{pensando ? 'pensando…' : e.proyecto.coordinadora?.modelo ?? 'con tus modelos, lo gratis primero'}</span>
      </header>
      <div ref={fondo} className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto p-4" aria-live="polite">
        {!turnos.length && (
          <p className="m-0 text-[13.5px] leading-relaxed text-texto-3">
            Cuéntale qué quieres conseguir. Reparte el trabajo en hilos que trabajan a la vez, te pregunta lo que no tiene vuelta atrás y te cuenta cómo va.
          </p>
        )}
        {turnos.map((t) => t.tipo === 'decision' ? (
          <TarjetaDecision key={`d-${t.d.id}`} d={t.d} e={e} ahora={ahora} onElegir={(i) => onElegir(t.d, i)} />
        ) : t.mio ? (
          <div key={t.m.id} title={new Date(t.m.ts).toLocaleString()} className="max-w-[88%] justify-self-end rounded-4 rounded-br-1 bg-s2 px-3.5 py-2 text-[14px] leading-relaxed whitespace-pre-wrap text-texto">{t.m.texto}</div>
        ) : (
          <div key={t.m.id} className="grid gap-1">
            <span className="text-[11.5px] text-texto-3">{t.quien} · {haceCuanto(t.m.ts, ahora)}</span>
            <div className={cn('text-[14px] leading-relaxed', t.m.por.tipo === 'esme' ? 'text-atencion' : 'text-texto')}><Markdown texto={t.m.texto} /></div>
          </div>
        ))}
        {pensando && <p className="m-0 text-[13px] text-texto-3 italic motion-safe:animate-pulse">La coordinadora está pensando…</p>}
      </div>
      <div className="border-t border-linea p-3">
        <div className="flex items-end gap-2 rounded-3 border border-linea bg-fondo px-3 py-2 focus-within:border-acento">
          <textarea value={texto} onChange={(x) => setTexto(x.target.value)} rows={Math.min(6, Math.max(1, texto.split('\n').length))}
            onKeyDown={(x) => { if (x.key === 'Enter' && !x.shiftKey) { x.preventDefault(); void enviar() } }}
            aria-label="Escríbele a la coordinadora" placeholder="Pide, corrige o pregunta…"
            className="min-w-0 flex-1 resize-none bg-transparent text-[14px] leading-relaxed text-texto outline-none placeholder:text-texto-3" />
          <button type="button" onClick={() => void enviar()} disabled={!texto.trim() || enviando} aria-label="Enviar"
            className="grid size-7 shrink-0 place-items-center rounded-full bg-acento text-sobre-acento disabled:opacity-35"><ArrowUp className="size-4" /></button>
        </div>
      </div>
    </section>
  )
}
