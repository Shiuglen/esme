// Un proyecto abierto: arriba lo que te necesita; a un lado, la conversación con la coordinadora; al otro, los hilos en
// las fases del plan (lo que va a la vez, en la misma columna); y debajo, lo que sabe el proyecto y lo que ha entregado.
// En el móvil, las tres cosas en pestañas. Todo lo que se ve sale del registro del proyecto: nada se guarda aquí.
import { ArrowLeft, FileText, GitBranch, GitCommitHorizontal, GitPullRequest, Link2, Minus, Pause, Play, Plus, X } from 'lucide-react'
import { useState } from 'react'
import { URGENCIA, type Asunto } from '../../main/proyectos/bandeja'
import type { Pedido } from '../../main/proyectos/canales'
import { AUTONOMIAS, type Autonomia, type EstadoProyecto, type Resultado } from '../../main/proyectos/modelo'
import { CUPO_MAX } from '../../main/proyectos/reductor'
import { Markdown } from '../chat/Markdown'
import { cn } from '../lib/cn'
import { haceCuanto } from '../v1/asuntos'
import type { ApiProyectos } from './api'
import { Conversacion } from './Conversacion'
import { TarjetaDecision } from './TarjetaDecision'
import { TarjetaHilo } from './TarjetaHilo'
import { useProyecto } from './usar-proyecto'
import { AUTONOMIA, botonesDe, fases, gasto, nombreDe, resumenHilos } from './vista-proyecto'

type Pestana = 'conversacion' | 'hilos' | 'memoria'
const ICONO: Record<Resultado['tipo'], typeof FileText> = { fichero: FileText, enlace: Link2, commit: GitCommitHorizontal, rama: GitBranch, pr: GitPullRequest }
const ESTADO_PROYECTO = { activo: 'En marcha', pausado: 'En pausa', hecho: 'Hecho', archivado: 'Archivado' } as const

export function ProyectoAbierto({ api, id, ahora, motor, onVolver, onTaller }: {
  api: ApiProyectos; id: string; ahora: number; motor?: (id: string) => string; onVolver(): void; onTaller(tarea: string): void
}) {
  const { vista, error, pensando, hacer, quitarError } = useProyecto(api, id)
  const [pestana, setPestana] = useState<Pestana>('conversacion')
  const [hiloNuevo, setHiloNuevo] = useState(false)
  if (!vista) return (
    <div className="mx-auto grid max-w-[1280px] gap-4 px-8 py-8 max-md:px-4">
      <Volver onVolver={onVolver} />
      <p className="m-0 text-[14px] text-texto-3">{error ?? 'Abriendo el proyecto…'}</p>
    </div>
  )
  const { estado: e, plan } = vista
  const p = e.proyecto
  const pedir = (x: Pedido) => hacer(api.pedir(id, x))
  const ajustar = (cambios: Extract<Pedido, { que: 'ajustar' }>['cambios']) => pedir({ que: 'ajustar', cambios })
  const elegir = (decision: string, i: number) => void pedir({ que: 'decidir', decision, elegida: i })
  const urgentes = vista.bandeja.filter((a) => a.urgencia <= URGENCIA.revisar || a.tipo === 'terminado')
  const columnas = fases(e)
  const notas = Object.values(e.memoria).sort((a, b) => b.ts - a.ts)

  return (
    <div className="@container mx-auto grid max-w-[1320px] content-start gap-6 px-8 py-8 max-md:gap-4 max-md:px-4 max-md:py-5">
      <header className="grid gap-3">
        <Volver onVolver={onVolver} />
        <p className="m-0 text-[12.5px] text-texto-3">{ESTADO_PROYECTO[p.estado]} · {resumenHilos(e)} · {gasto(e.uso.coste)}{p.presupuesto ? ` de ${p.presupuesto.tope} ${p.presupuesto.moneda}` : ''}</p>
        <h1 className="m-0 font-display text-[34px] leading-[1.1] font-normal tracking-[-0.015em] text-texto max-md:text-[28px]">{p.nombre}</h1>
        <p className="m-0 max-w-[72ch] text-[15px] leading-relaxed text-texto-2 max-md:line-clamp-3" title={p.objetivo}>{p.objetivo}</p>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 pt-1">
          <div role="radiogroup" aria-label="Cuánto decide sola" className="inline-flex rounded-full border border-linea p-0.5">
            {AUTONOMIAS.map((a: Autonomia) => (
              <button key={a} type="button" role="radio" aria-checked={p.autonomia === a} title={AUTONOMIA[a].frase} onClick={() => void ajustar({ autonomia: a })}
                className={cn('rounded-full px-3 py-1 text-[12.5px]', p.autonomia === a ? 'bg-acento font-medium text-sobre-acento' : 'text-texto-2 hover:text-texto')}>{AUTONOMIA[a].nombre}</button>
            ))}
          </div>
          <div className="inline-flex items-center gap-1.5 text-[12.5px] text-texto-2" aria-label="Cuántos hilos trabajan a la vez">
            <button type="button" aria-label="Uno menos a la vez" disabled={p.cupo <= 1} onClick={() => void ajustar({ cupo: p.cupo - 1 })} className="grid size-6 place-items-center rounded-full border border-linea disabled:opacity-35"><Minus className="size-3" /></button>
            <span className="min-w-[7ch] text-center">{p.cupo} a la vez</span>
            <button type="button" aria-label="Uno más a la vez" disabled={p.cupo >= CUPO_MAX} onClick={() => void ajustar({ cupo: p.cupo + 1 })} className="grid size-6 place-items-center rounded-full border border-linea disabled:opacity-35"><Plus className="size-3" /></button>
          </div>
          <Tope tope={p.presupuesto?.tope} onPoner={(tope) => ajustar({ presupuesto: { tope, moneda: p.presupuesto?.moneda ?? '$' } })} />
          {p.estado === 'activo' ? (
            <button type="button" onClick={() => void ajustar({ estado: 'pausado' })} className="inline-flex items-center gap-1.5 rounded-full border border-linea px-3 py-1 text-[12.5px] text-texto-2 hover:text-texto"><Pause className="size-3" />Pausar</button>
          ) : (
            <button type="button" onClick={() => void ajustar({ estado: 'activo' })} className="inline-flex items-center gap-1.5 rounded-full bg-acento px-3 py-1 text-[12.5px] font-medium text-sobre-acento"><Play className="size-3" />{p.estado === 'pausado' ? 'Reanudar' : 'Reabrir'}</button>
          )}
        </div>
        <p className="m-0 text-[12.5px] text-texto-3">{AUTONOMIA[p.autonomia].frase}{p.estado === 'pausado' ? ' En pausa no arranca nada nuevo; lo que ya trabaja sigue.' : ''}</p>
      </header>

      {error && (
        <p role="alert" className="m-0 flex items-start justify-between gap-3 rounded-3 bg-peligro-velo px-4 py-2.5 text-[13.5px] text-peligro">
          {error}<button type="button" onClick={quitarError} aria-label="Cerrar el aviso"><X className="size-4" /></button>
        </p>
      )}

      {urgentes.length > 0 && (
        <section aria-label="Te necesita" className="grid gap-2">
          <h2 className="m-0 text-[11.5px] font-medium tracking-[0.12em] text-atencion uppercase">Te necesita</h2>
          <div className="grid gap-2">
            {urgentes.map((a) => <AsuntoFila key={clave(a)} a={a} e={e} ahora={ahora} onElegir={elegir} onTaller={onTaller}
              onTraer={(h) => void hacer(api.traer(id, h))} onReintentar={(h) => void hacer(api.reintentar(id, h))} onCerrar={() => void ajustar({ estado: 'hecho' })} />)}
          </div>
        </section>
      )}

      <nav aria-label="Partes del proyecto" className="flex gap-1 rounded-full border border-linea p-0.5 @5xl:hidden">
        {(['conversacion', 'hilos', 'memoria'] as const).map((x) => (
          <button key={x} type="button" aria-pressed={pestana === x} onClick={() => setPestana(x)}
            className={cn('flex-1 rounded-full py-1.5 text-[13px]', pestana === x ? 'bg-s2 font-medium text-texto' : 'text-texto-2')}>
            {x === 'conversacion' ? 'Coordinadora' : x === 'hilos' ? `Hilos (${e.orden.length})` : 'Memoria'}
          </button>
        ))}
      </nav>

      <div className="grid items-start gap-6 @5xl:grid-cols-[minmax(340px,420px)_minmax(0,1fr)]">
        <Conversacion e={e} pensando={pensando} ahora={ahora} onEnviar={(texto) => pedir({ que: 'mensaje', texto })} onElegir={(d, i) => elegir(d.id, i)}
          className={cn('h-[min(720px,calc(100dvh-180px))] @5xl:sticky @5xl:top-4 @max-5xl:h-[min(640px,72dvh)]', pestana !== 'conversacion' && '@max-5xl:hidden')} />

        <div className="grid min-w-0 content-start gap-8">
          <section aria-label="Hilos" className={cn('grid gap-3', pestana !== 'hilos' && '@max-5xl:hidden')}>
            <div className="flex items-center justify-between gap-3">
              <h2 className="m-0 font-display text-[21px] font-normal text-texto">Hilos</h2>
              <button type="button" onClick={() => setHiloNuevo((x) => !x)} className="inline-flex items-center gap-1.5 rounded-full border border-linea px-3 py-1 text-[12.5px] text-texto-2 hover:text-texto"><Plus className="size-3" />Un hilo a mano</button>
            </div>
            {hiloNuevo && <HiloNuevo e={e} onCrear={async (x) => { const ok = await pedir({ que: 'hilo', ...x }); if (ok) setHiloNuevo(false); return ok }} onCancelar={() => setHiloNuevo(false)} />}
            {!columnas.length && !hiloNuevo && <p className="m-0 text-[13.5px] text-texto-3">Aún no hay hilos. Pídele a la coordinadora lo que quieres y los abrirá ella, o abre uno a mano.</p>}
            <div className="grid auto-cols-[minmax(250px,1fr)] grid-flow-col gap-4 overflow-x-auto pb-2 @max-2xl:grid-flow-row @max-2xl:auto-cols-auto">
              {columnas.map((ids, i) => (
                <div key={i} className="grid content-start gap-3">
                  <p className="m-0 text-[11.5px] font-medium tracking-[0.1em] text-texto-3 uppercase">{i === 0 ? 'Empiezan ya' : `Después · fase ${i + 1}`}</p>
                  {ids.map((h) => <TarjetaHilo key={h} h={e.hilos[h]} e={e} plan={plan} ahora={ahora} motor={motor} onTaller={onTaller}
                    onAccion={(a, x) => void hacer(a === 'traer' ? api.traer(id, x) : a === 'reintentar' ? api.reintentar(id, x) : api.parar(id, x))}
                    onDecir={(x, texto) => hacer(api.decir(id, x, texto))} />)}
                </div>
              ))}
            </div>
          </section>

          <div className={cn('grid gap-8 @3xl:grid-cols-2', pestana !== 'memoria' && '@max-5xl:hidden')}>
            <section aria-label="Lo que sabe el proyecto" className="grid content-start gap-3">
              <h2 className="m-0 font-display text-[21px] font-normal text-texto">Lo que sabe</h2>
              <p className="m-0 text-[12.5px] text-texto-3">La memoria del proyecto: la leen la coordinadora y cada hilo al empezar. Una nota por tema.</p>
              {notas.map((n) => (
                <div key={n.tema} className="group grid gap-1 rounded-3 border border-linea px-3.5 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13.5px] font-medium text-texto">{n.tema}</span>
                    <button type="button" onClick={() => void pedir({ que: 'nota', tema: n.tema, texto: '' })} aria-label={`Olvidar «${n.tema}»`}
                      className="text-[12px] text-texto-3 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:text-peligro max-md:opacity-100">Olvidar</button>
                  </div>
                  <div className="text-[13px] leading-relaxed text-texto-2"><Markdown texto={n.texto} /></div>
                  <span className="text-[11.5px] text-texto-3">{n.version > 1 ? `versión ${n.version} · ` : ''}{nombreDe(n.autor, e)} · {haceCuanto(n.ts, ahora)}</span>
                </div>
              ))}
              <NotaNueva onGuardar={(tema, texto) => pedir({ que: 'nota', tema, texto })} />
            </section>

            <section aria-label="Biblioteca" className="grid content-start gap-3">
              <h2 className="m-0 font-display text-[21px] font-normal text-texto">Biblioteca</h2>
              <p className="m-0 text-[12.5px] text-texto-3">Lo que ha entregado cada hilo: ficheros, enlaces, ramas y PR.</p>
              {!e.resultados.length && <p className="m-0 text-[13px] text-texto-3">Todavía nada. Lo que entreguen los hilos aparecerá aquí.</p>}
              {[...e.resultados].reverse().map((r, i) => {
                const Icono = ICONO[r.tipo]
                const url = /^https?:\/\//.test(r.ref)
                return (
                  <div key={`${r.ref}-${i}`} className="flex items-start gap-2.5 rounded-3 border border-linea px-3.5 py-2.5">
                    <Icono className="mt-0.5 size-4 shrink-0 text-texto-3" />
                    <div className="grid min-w-0 gap-0.5">
                      {url ? <a href={r.ref} target="_blank" rel="noreferrer" className="truncate text-[13.5px] text-texto underline decoration-linea-fuerte underline-offset-2 hover:decoration-acento">{r.titulo ?? r.ref}</a>
                        : <span className="truncate text-[13.5px] text-texto">{r.titulo ?? r.ref}</span>}
                      {r.titulo && !url && <span className="truncate font-mono text-[11.5px] text-texto-3">{r.ref}</span>}
                      <span className="text-[11.5px] text-texto-3">{r.hilo ? `${e.hilos[r.hilo]?.titulo ?? r.hilo} · ` : ''}{haceCuanto(r.ts, ahora)}</span>
                    </div>
                  </div>
                )
              })}
            </section>
          </div>
        </div>
      </div>
    </div>
  )
}

const clave = (a: Asunto) => a.tipo === 'decision' ? `d-${a.id}` : 'hilo' in a ? `${a.tipo}-${a.hilo}` : a.tipo === 'choque' ? `c-${a.frase}` : a.tipo

function Volver({ onVolver }: { onVolver(): void }) {
  return <button type="button" onClick={onVolver} className="inline-flex items-center gap-1.5 justify-self-start text-[13px] text-texto-3 hover:text-texto"><ArrowLeft className="size-3.5" />Proyectos</button>
}

function AsuntoFila({ a, e, ahora, onElegir, onTaller, onTraer, onReintentar, onCerrar }: {
  a: Asunto; e: EstadoProyecto; ahora: number
  onElegir(decision: string, i: number): void; onTaller(tarea: string): void; onTraer(hilo: string): void; onReintentar(hilo: string): void; onCerrar(): void
}) {
  const d = a.tipo === 'decision' ? e.decisiones[a.id] : undefined
  const botones = botonesDe(a, e)
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-3 border bg-s1 px-4 py-2.5', a.tipo === 'fallido' || a.tipo === 'bloqueado' ? 'border-peligro/40' : a.tipo === 'terminado' ? 'border-exito/40' : 'border-atencion/40')}>
      <div className="grid min-w-0 gap-0.5">
        <p className="m-0 text-[14px] leading-snug text-texto">{a.frase}</p>
        <span className="text-[11.5px] text-texto-3">{haceCuanto(a.desde, ahora)}</span>
      </div>
      {d ? <TarjetaDecision d={d} e={e} ahora={ahora} compacta onElegir={(i) => onElegir(d.id, i)} /> : botones.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {botones.map((b, i) => (
            <button key={b.que} type="button" onClick={() => b.que === 'taller' ? onTaller(b.tarea) : b.que === 'traer' ? onTraer(b.hilo) : b.que === 'reintentar' ? onReintentar(b.hilo) : onCerrar()}
              className={cn('rounded-full px-3.5 py-1 text-[13px]', i === 0 ? 'bg-acento font-medium text-sobre-acento' : 'border border-linea text-texto hover:border-linea-fuerte')}>
              {b.que === 'taller' ? 'Abrir en el Taller' : b.que === 'traer' ? 'Traer a casa' : b.que === 'reintentar' ? 'Reintentar' : 'Darlo por hecho'}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function Tope({ tope, onPoner }: { tope?: number; onPoner(tope: number): Promise<boolean> }) {
  const [editando, setEditando] = useState(false)
  const [valor, setValor] = useState('')
  const poner = async () => { const n = Number(valor.replace(',', '.')); if (!(n > 0)) return; if (await onPoner(n)) setEditando(false) }
  if (!editando) return (
    <button type="button" onClick={() => { setValor(tope ? String(tope) : ''); setEditando(true) }} className="text-[12.5px] text-texto-2 underline decoration-linea-fuerte underline-offset-2 hover:text-texto">
      {tope ? `Tope: ${tope} $` : 'Sin tope de gasto'}
    </button>
  )
  return (
    <span className="inline-flex items-center gap-1.5 text-[12.5px] text-texto-2">
      Tope
      <input autoFocus inputMode="decimal" value={valor} onChange={(x) => setValor(x.target.value)} onKeyDown={(x) => { if (x.key === 'Enter') void poner(); if (x.key === 'Escape') setEditando(false) }}
        aria-label="Tope de gasto en dólares" className="w-16 rounded-2 border border-linea bg-fondo px-2 py-0.5 text-texto outline-none focus:border-acento" />$
      <button type="button" onClick={() => void poner()} className="rounded-full bg-acento px-2.5 py-0.5 font-medium text-sobre-acento">Poner</button>
    </span>
  )
}

function HiloNuevo({ e, onCrear, onCancelar }: {
  e: EstadoProyecto
  onCrear(x: { titulo: string; encargo: string; dependeDe?: string[] }): Promise<boolean>; onCancelar(): void
}) {
  const [titulo, setTitulo] = useState('')
  const [encargo, setEncargo] = useState('')
  const [despues, setDespues] = useState<string[]>([])
  const vale = titulo.trim().length > 2 && encargo.trim().length > 10
  return (
    <div className="grid gap-3 rounded-4 border border-linea bg-s1 p-4">
      <input value={titulo} onChange={(x) => setTitulo(x.target.value)} aria-label="Título del hilo" placeholder="Qué consigue, empezando por el verbo: «Arreglar el login en Safari»"
        className="rounded-3 border border-linea bg-fondo px-3 py-2 text-[14px] text-texto outline-none placeholder:text-texto-3 focus:border-acento" />
      <textarea value={encargo} onChange={(x) => setEncargo(x.target.value)} rows={4} aria-label="El encargo" placeholder="El encargo entero: qué tiene que hacer, cómo sabrá que acabó y qué no debe tocar."
        className="rounded-3 border border-linea bg-fondo px-3 py-2 text-[14px] leading-relaxed text-texto outline-none placeholder:text-texto-3 focus:border-acento" />
      {e.orden.length > 0 && (
        <div className="grid gap-1.5">
          <span className="text-[12px] text-texto-3">Empieza después de (opcional)</span>
          <div className="flex flex-wrap gap-1.5">
            {e.orden.map((h) => (
              <button key={h} type="button" aria-pressed={despues.includes(h)} onClick={() => setDespues((d) => d.includes(h) ? d.filter((x) => x !== h) : [...d, h])}
                className={cn('rounded-full border px-2.5 py-0.5 text-[12px]', despues.includes(h) ? 'border-acento bg-acento-velo text-texto' : 'border-linea text-texto-2')}>{e.hilos[h].titulo}</button>
            ))}
          </div>
        </div>
      )}
      <div className="flex gap-2">
        <button type="button" disabled={!vale} onClick={() => void onCrear({ titulo: titulo.trim(), encargo: encargo.trim(), ...(despues.length ? { dependeDe: despues } : {}) })}
          className="rounded-full bg-acento px-4 py-1.5 text-[13px] font-medium text-sobre-acento disabled:opacity-40">Abrir el hilo</button>
        <button type="button" onClick={onCancelar} className="rounded-full border border-linea px-4 py-1.5 text-[13px] text-texto-2">Cancelar</button>
      </div>
    </div>
  )
}

function NotaNueva({ onGuardar }: { onGuardar(tema: string, texto: string): Promise<boolean> }) {
  const [abierta, setAbierta] = useState(false)
  const [tema, setTema] = useState('')
  const [texto, setTexto] = useState('')
  const guardar = async () => { if (!tema.trim() || !texto.trim()) return; if (await onGuardar(tema.trim(), texto.trim())) { setTema(''); setTexto(''); setAbierta(false) } }
  if (!abierta) return <button type="button" onClick={() => setAbierta(true)} className="inline-flex items-center gap-1.5 justify-self-start text-[12.5px] text-texto-2 hover:text-texto"><Plus className="size-3" />Apuntar algo</button>
  return (
    <div className="grid gap-2 rounded-3 border border-linea p-3">
      <input value={tema} onChange={(x) => setTema(x.target.value)} aria-label="Tema de la nota" placeholder="Tema: «Cómo se prueba», «Lo que no se toca»…"
        className="rounded-2 border border-linea bg-fondo px-2.5 py-1.5 text-[13px] text-texto outline-none placeholder:text-texto-3 focus:border-acento" />
      <textarea value={texto} onChange={(x) => setTexto(x.target.value)} rows={3} aria-label="Lo que hay que saber" placeholder="Lo que la coordinadora y los hilos tienen que saber."
        className="rounded-2 border border-linea bg-fondo px-2.5 py-1.5 text-[13px] leading-relaxed text-texto outline-none placeholder:text-texto-3 focus:border-acento" />
      <div className="flex gap-2">
        <button type="button" onClick={() => void guardar()} disabled={!tema.trim() || !texto.trim()} className="rounded-full bg-acento px-3.5 py-1 text-[12.5px] font-medium text-sobre-acento disabled:opacity-40">Guardar</button>
        <button type="button" onClick={() => setAbierta(false)} className="rounded-full border border-linea px-3.5 py-1 text-[12.5px] text-texto-2">Cancelar</button>
      </div>
    </div>
  )
}
