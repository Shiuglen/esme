// Un asunto abierto en Oficio: el documento de la tarea (v1/documento.ts), con lo que espera tu decisión arriba, los
// ficheros que tocó y un cuadro para responder o encargarle algo más. Para revisar un diff línea a línea, el Taller.
import { denegadoPorTi } from '../../main/taller/fallos'
import { ArrowUp, ArrowLeft } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Markdown } from '../chat/Markdown'
import type { TareaTaller } from '../lib/bridge'
import { cn } from '../lib/cn'
import type { ItemLinea } from '../taller/linea'
import { asuntosDe, haceCuanto } from './asuntos'
import { documentoDe } from './leer-documento'
import { PreguntaRegistro } from './RegistroPrueba'
import { FilaAprendido } from '../taller/FilaAprendido'
import { etiqueta, proveedorDe } from '../../main/motores/proveedor-persona'

const NOMBRE = { 'te-necesita': 'Te necesita', 'en-marcha': 'En marcha', terminado: 'Terminado', quieto: 'Quieto' } as const

export function Documento({ t, linea, ahora, onVolver, onResponder, onSeguir, onCorregir, onTaller, cargar, onEtiquetar, onOlvidar }: {
  t: TareaTaller; linea: ItemLinea[] | undefined; ahora: number
  onVolver(): void; onResponder(id: string, opcion: string): void; onSeguir(id: string, texto: string): void; onCorregir(id: string, texto: string): void
  onTaller(id: string): void; cargar(id: string): void; onEtiquetar(id: string, etiquetas: string[]): void
  /** El Deshacer de «Aprendí: …»: olvida lo que aprendió esta tarea. */
  onOlvidar?(id: string, memoria: string): Promise<unknown> | void
}) {
  useEffect(() => { if (!linea) cargar(t.id) }, [t.id, linea, cargar])
  const [texto, setTexto] = useState('')
  const [nueva, setNueva] = useState('')
  const etiquetas = t.etiquetas ?? []
  const anadir = () => { const x = nueva.trim(); if (!x) return; onEtiquetar(t.id, [...etiquetas, x]); setNueva('') }
  const bloques = useMemo(() => documentoDe(linea ?? []), [linea])
  const asunto = asuntosDe([t], ahora)[0]
  const trabaja = t.estado === 'trabajando' || t.estado === 'preparando'
  const enviar = () => { const x = texto.trim(); if (!x) return; (trabaja ? onCorregir : onSeguir)(t.id, x); setTexto('') }

  return (
    <article className="mx-auto grid max-w-[720px] content-start gap-6 px-8 py-8 max-md:px-4">
      <button type="button" onClick={onVolver} className="inline-flex items-center gap-1.5 justify-self-start text-[13px] text-texto-3 hover:text-texto">
        <ArrowLeft className="size-3.5" />Hoy
      </button>
      <p className="m-0 text-[12.5px] text-texto-3">{asunto ? NOMBRE[asunto.estado] : 'Archivado'} · {etiqueta(proveedorDe(t.motor, t.modelo, t.motorNombre))} · {haceCuanto(t.fin ?? t.inicio, ahora)}</p>
      <h1 className="m-0 font-display text-[34px] leading-[1.12] font-normal tracking-[-0.015em] text-texto">{t.titulo}</h1>
      {/* sus etiquetas: las pone la plantilla, la orden o tú; las secciones del oficio filtran por ellas */}
      <div className="flex flex-wrap items-center gap-1.5" aria-label="Etiquetas">
        {etiquetas.map((e) => (
          <span key={e} className="inline-flex items-center gap-1 rounded-full border border-linea py-0.5 pr-1 pl-2.5 font-mono text-[12px] text-texto-2">#{e}
            <button type="button" onClick={() => onEtiquetar(t.id, etiquetas.filter((x) => x !== e))} aria-label={`Quitar la etiqueta ${e}`}
              className="grid size-4 place-items-center rounded-full text-texto-3 hover:bg-s2 hover:text-texto">×</button>
          </span>
        ))}
        <input value={nueva} onChange={(e) => setNueva(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') anadir() }} aria-label="Añadir una etiqueta"
          placeholder={etiquetas.length ? '+ etiqueta' : '+ añade una etiqueta'} className="w-44 bg-transparent font-mono text-[12px] text-texto-2 outline-none placeholder:text-texto-3" />
      </div>

      {/* lo que espera tu decisión, arriba y con sus botones de verdad */}
      {(t.permiso && t.estado === 'esperando' || t.estado === 'error' && !t.relevoA || t.estado === 'lista' && t.cambios?.ficheros && !t.aplicada) && (
        <div className="grid gap-3 rounded-4 border border-linea bg-s1 p-5">
          <span className={cn('text-[12px] font-medium tracking-[0.1em] uppercase', t.estado === 'error' ? 'text-peligro' : 'text-atencion')}>
            {t.estado === 'error' ? 'No pudo terminar' : t.estado === 'lista' ? 'Listo para revisar' : 'Espera tu decisión'}
          </span>
          <p className="m-0 text-[15px] text-texto">{t.estado === 'esperando' ? t.permiso?.titulo : t.estado === 'error' ? t.error : asunto?.motivo}</p>
          <div className="flex flex-wrap gap-2">
            {t.estado === 'esperando' && t.permiso?.opciones.map((o, i) => (
              <button key={o.id} type="button" onClick={() => onResponder(t.id, o.id)}
                className={cn('rounded-full px-4 py-1.5 text-[13px]', i === 0 ? 'bg-acento font-medium text-sobre-acento' : 'border border-linea text-texto hover:border-linea-fuerte')}>{o.nombre}</button>
            ))}
            {t.estado !== 'esperando' && (
              <button type="button" onClick={() => onTaller(t.id)} className="rounded-full bg-acento px-4 py-1.5 text-[13px] font-medium text-sobre-acento">
                {t.estado === 'lista' ? 'Revisar y aplicar' : t.error && denegadoPorTi(t.error) ? 'Revisar lo que hizo' : 'Ver quién puede seguir'}
              </button>
            )}
          </div>
        </div>
      )}

      {!linea && <p className="m-0 text-[14px] text-texto-3">Leyendo lo que hizo…</p>}
      {linea && !bloques.length && <p className="m-0 text-[14px] text-texto-3">Todavía no ha escrito nada.</p>}
      <div className="grid gap-4">
        {bloques.map((b) => b.tipo === 'pedido' ? (
          <blockquote key={b.clave} className="m-0 border-l-2 border-acento pl-4 text-[15px] leading-relaxed text-texto-2">{b.texto}</blockquote>
        ) : b.tipo === 'escrito' ? (
          <div key={b.clave} className="text-[16px] leading-[1.7] text-texto"><Markdown texto={b.texto} /></div>
        ) : b.tipo === 'acciones' ? (
          <p key={b.clave} className="m-0 text-[13px] text-texto-3" title={b.titulos.join('\n')}>
            · {b.titulos.length === 1 ? b.titulos[0] : `${b.titulos.length} pasos: ${b.titulos.slice(0, 2).join(', ')}${b.titulos.length > 2 ? '…' : ''}`}
            {b.fallidas > 0 && <span className="text-peligro"> · {b.fallidas} {b.fallidas === 1 ? 'falló' : 'fallaron'}</span>}
          </p>
        ) : b.tipo === 'fallo' ? (
          <p key={b.clave} className="m-0 rounded-2 bg-peligro-velo px-3 py-2 text-[13.5px] text-peligro">{b.texto}</p>
        ) : b.tipo === 'aprendido' ? (
          <FilaAprendido key={b.clave} texto={b.texto} nuevo={b.nuevo} deshecho={b.deshecho} onDeshacer={onOlvidar ? () => onOlvidar(t.id, b.id) : undefined} />
        ) : <p key={b.clave} className="m-0 text-[13px] text-texto-3 italic">{b.texto}</p>)}
      </div>

      {t.cambios && t.cambios.lista.length > 0 && (
        <div className="grid gap-1 font-mono text-[12.5px] text-texto-2">
          {t.cambios.lista.slice(0, 12).map((f) => (
            <span key={f.ruta}>{f.ruta} <span className="text-exito">+{f.mas}</span> <span className="text-peligro">−{f.menos}</span></span>
          ))}
        </div>
      )}

      <div className="flex items-center gap-3 rounded-4 border border-linea bg-s1 px-4 py-3 focus-within:border-acento">
        <input value={texto} onChange={(e) => setTexto(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') enviar() }}
          aria-label={trabaja ? 'Corrige a Esme mientras trabaja' : 'Responde o encárgale algo más a Esme'}
          placeholder={trabaja ? 'Corrige a Esme sin parar su trabajo…' : 'Responde, o encárgale algo más a Esme…'}
          className="min-w-0 flex-1 bg-transparent text-[14.5px] text-texto outline-none placeholder:text-texto-3" />
        <button type="button" onClick={enviar} disabled={!texto.trim()} aria-label="Enviar" className="grid size-8 place-items-center rounded-full bg-acento text-sobre-acento disabled:opacity-35"><ArrowUp className="size-4" /></button>
      </div>
      <PreguntaRegistro />
    </article>
  )
}
