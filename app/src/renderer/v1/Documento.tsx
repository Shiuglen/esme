// Una conversación abierta en Oficio (P0-1, esquema https://example.invalid/doc: «Pides»,
// «Trabaja», «Te lo da»). Es una tarea del Taller leída como conversación (v1/leer-documento.ts): lo que pides como
// mensaje tuyo, lo que contesta como texto de lectura, sus pasos plegados, lo que aprendió con su Deshacer y, al final,
// lo que espera tu decisión. Abajo, la caja para seguir o corregir sin parar su trabajo. Las piezas son de librería
// (AI Elements, prompt-kit, Kokonut): el aspecto lo pone el hilo de diseño. Para revisar un diff línea a línea, el Taller.
import { ArrowLeft, ArrowUp, FolderOpen } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { TareaTaller } from '../lib/bridge'
import { nombreDeCarpeta } from '../lib/carpeta-de-trabajo'
import { pasosDe } from '../paginas/mando'
import type { ItemLinea } from '../taller/linea'
import { FilaAprendido } from '../taller/FilaAprendido'
import { FilaRelevo } from '../taller/FilaRelevo'
import { FilaRecibo } from '../taller/FilaRecibo'
import { ChipModelo } from './ChipModelo'
import { FilaMeAcuerdo } from '../taller/FilaMeAcuerdo'
import { Conversation, ConversationContent, ConversationScrollButton } from '../ui/ai-elements/conversation'
import { Message, MessageContent, MessageResponse } from '../ui/ai-elements/message'
import { Task, TaskContent, TaskItem, TaskTrigger } from '../ui/ai-elements/task'
import AILoadingState from '../ui/ai-loading'
import { Button } from '../ui/button'
import { PromptInput, PromptInputAction, PromptInputActions, PromptInputTextarea } from '../ui/prompt-kit/prompt-input'
import { asuntosDe, haceCuanto } from './asuntos'
import { cierreDe } from './cierre'
import { FinDeConversacion, type AccionesCierre } from './FinDeConversacion'
import { documentoDe } from './leer-documento'
import { PreguntaRegistro } from './RegistroPrueba'
import { etiqueta, proveedorDe } from '../../main/motores/proveedor-persona'

const NOMBRE = { 'te-necesita': 'Te necesita', 'en-marcha': 'Trabajando', terminado: 'Terminada', quieto: 'Parada' } as const

const pasos = (titulos: string[]) => titulos.length === 1 ? titulos[0] : `${titulos.length} pasos: ${titulos.slice(0, 2).join(', ')}${titulos.length > 2 ? '…' : ''}`

export function Documento({ t, linea, ahora, onVolver, onResponder, onSeguir, onCorregir, onTaller, cargar, onEtiquetar, onOlvidar, onConfigurar, acciones }: {
  t: TareaTaller; linea: ItemLinea[] | undefined; ahora: number
  onVolver(): void; onResponder(id: string, opcion: string): void; onSeguir(id: string, texto: string): void; onCorregir(id: string, texto: string): void
  onTaller(id: string): void; cargar(id: string): void; onEtiquetar(id: string, etiquetas: string[]): void
  /** El Deshacer de «Aprendí: …»: olvida lo que aprendió esta tarea. */
  onOlvidar?(id: string, memoria: string): Promise<unknown> | void
  onConfigurar?(id: string, opcion: string, valor: string): Promise<unknown> | void
  /** Aplicar, deshacer, abrir la carpeta o guardarla como proyecto sin salir de la conversación. */
  acciones?: AccionesCierre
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
  const cierre = cierreDe(t)
  const relevo = t.opciones?.find((o) => o.id === 'relevo')   // solo si el relevo puede actuar en esta tarea
  const proveedor = t.opciones?.find((o) => o.id === 'proveedor')   // y si la tarea puede cambiar de proveedor
  const escalera = t.opciones?.find((o) => o.id === 'escalera')   // y si el modelo lo elige la escalera

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="mx-auto grid w-full max-w-[760px] gap-1.5 px-6 pt-5 pb-3 max-md:px-4">
        <button type="button" onClick={onVolver} className="inline-flex items-center gap-1.5 justify-self-start text-[13px] text-texto-3 hover:text-texto md:hidden">
          <ArrowLeft className="size-3.5" />Inicio
        </button>
        <h1 className="m-0 truncate text-[17px] font-medium text-texto">{t.titulo}</h1>
        <p className="m-0 flex flex-wrap items-center gap-x-2 text-[12.5px] text-texto-3">
          <span>{asunto ? NOMBRE[asunto.estado] : 'Archivada'}</span>·<span>{etiqueta(proveedorDe(t.motor, t.modelo, t.motorNombre))}</span>·
          <span className="inline-flex items-center gap-1"><FolderOpen className="size-3" />{t.carpeta ? `${nombreDeCarpeta(t.carpeta)} (en una copia)` : 'Sin carpeta'}</span>·
          <span>{haceCuanto(t.fin ?? t.inicio, ahora)}</span>
        </p>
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
      </header>

      <Conversation className="min-h-0 flex-1">
        <ConversationContent className="mx-auto w-full max-w-[760px] gap-5 px-6 py-4 max-md:px-4">
          {!linea && <p className="m-0 text-[14px] text-texto-3">Leyendo la conversación…</p>}
          {bloques.map((b) => b.tipo === 'pedido' ? (
            <Message key={b.clave} from="user"><MessageContent className="text-[15px] whitespace-pre-wrap">{b.texto}</MessageContent></Message>
          ) : b.tipo === 'escrito' ? (
            <Message key={b.clave} from="assistant"><MessageContent className="text-[16px] leading-[1.7]"><MessageResponse>{b.texto}</MessageResponse></MessageContent></Message>
          ) : b.tipo === 'acciones' ? (
            <Task key={b.clave} defaultOpen={false}>
              <TaskTrigger title={`${pasos(b.titulos)}${b.fallidas > 0 ? ` · ${b.fallidas} ${b.fallidas === 1 ? 'falló' : 'fallaron'}` : ''}`} />
              <TaskContent>{b.titulos.map((x, i) => <TaskItem key={i}>{x}</TaskItem>)}</TaskContent>
            </Task>
          ) : b.tipo === 'fallo' ? (
            <p key={b.clave} className="m-0 rounded-2 bg-peligro-velo px-3 py-2 text-[13.5px] text-peligro">{b.texto}</p>
          ) : b.tipo === 'aprendido' ? (
            <FilaAprendido key={b.clave} texto={b.texto} nuevo={b.nuevo} deshecho={b.deshecho} onDeshacer={onOlvidar ? () => onOlvidar(t.id, b.id) : undefined} />
          ) : b.tipo === 'relevo' && b.de === 'proveedor' ? (
            <FilaRelevo key={b.clave} clase="proveedor" texto={b.texto} apagado={proveedor?.actual === 'fijo'} onCambiar={onConfigurar && proveedor ? (v) => onConfigurar(t.id, 'proveedor', v) : undefined} />
          ) : b.tipo === 'relevo' ? (
            <FilaRelevo key={b.clave} texto={b.texto} apagado={relevo?.actual === 'nunca'} onCambiar={onConfigurar && relevo ? (v) => onConfigurar(t.id, 'relevo', v) : undefined} />
          ) : b.tipo === 'recibo' ? (
            <FilaRecibo key={b.clave} estado={b.estado} texto={b.texto} />
          ) : b.tipo === 'escalera' ? (
            <FilaRelevo key={b.clave} clase="escalera" texto={b.texto} apagado={escalera?.actual === 'fija'}
              onCambiar={onConfigurar && escalera && (b.accion === 'empezar' || b.accion === 'subir') ? (v) => onConfigurar(t.id, 'escalera', v) : undefined} />
          ) : b.tipo === 'recuerdo' ? (
            <FilaMeAcuerdo key={b.clave} recuerdos={b.recuerdos} primero={b.primero} ahora={ahora} />
          ) : <p key={b.clave} className="m-0 text-[13px] text-texto-3 italic">{b.texto}</p>)}

          {/* mientras trabaja, sus pasos en vivo (los mismos que en el Taller) */}
          {trabaja && <AILoadingState steps={pasosDe(t)} collapseWhenDone={false} />}

          {t.cambios && t.cambios.lista.length > 0 && (
            <div className="grid gap-1 font-mono text-[12.5px] text-texto-2" aria-label="Ficheros que cambió">
              {t.cambios.lista.slice(0, 12).map((f) => (
                <span key={f.ruta}>{f.ruta} <span className="text-exito">+{f.mas}</span> <span className="text-peligro">−{f.menos}</span></span>
              ))}
            </div>
          )}

          {/* lo que espera tu decisión (o lo ya decidido, con su Deshacer), al final y con sus botones de verdad */}
          {cierre && <FinDeConversacion t={t} cierre={cierre} acciones={acciones} onResponder={onResponder} onTaller={onTaller} />}
          {linea && !bloques.length && !trabaja && <p className="m-0 text-[14px] text-texto-3">Todavía no ha escrito nada.</p>}
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>

      <footer className="mx-auto grid w-full max-w-[760px] gap-2 px-6 pt-2 pb-5 max-md:px-4">
        <PromptInput value={texto} onValueChange={setTexto} onSubmit={enviar} className="border-linea bg-s1 p-2.5 focus-within:border-acento">
          <PromptInputTextarea aria-label={trabaja ? 'Corrige a Esme mientras trabaja' : 'Sigue la conversación'}
            placeholder={trabaja ? 'Corrige a Esme sin parar su trabajo…' : 'Sigue la conversación…'} className="text-[14.5px]" />
          <PromptInputActions className="justify-between pt-1">
            {/* el modelo de esta conversación: automático o el que elijas, en cualquier turno */}
            <div className="flex items-center gap-1">{onConfigurar && <ChipModelo t={t} onConfigurar={onConfigurar} />}</div>
            <PromptInputAction tooltip={trabaja ? 'Corregir' : 'Enviar'}>
              <Button type="button" size="icon-sm" className="rounded-full" onClick={enviar} disabled={!texto.trim()} aria-label={trabaja ? 'Corregir' : 'Enviar'}><ArrowUp className="size-4" /></Button>
            </PromptInputAction>
          </PromptInputActions>
        </PromptInput>
        <PreguntaRegistro />
      </footer>
    </div>
  )
}
