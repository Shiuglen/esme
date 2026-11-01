// Un proyecto nuevo, desde una plantilla (la de «En blanco» también lo es): eliges la que se parece a lo que quieres,
// rellenas sus huecos y le dices dónde trabaja. Antes de crearlo ves los hilos con los que arranca, ya rellenos.
import { ArrowLeft, FolderOpen } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { huecos, type PlantillaProyecto } from '../../main/proyectos/plantillas'
import { rellenar } from '../../main/taller/huecos'
import { cn } from '../lib/cn'
import type { ApiProyectos } from './api'
import { AUTONOMIA } from './vista-proyecto'

export function NuevoProyecto({ api, onCreado, onCancelar, elegirCarpeta }: {
  api: ApiProyectos; onCreado(id: string): void; onCancelar(): void; elegirCarpeta?: () => Promise<string | null>
}) {
  const [plantillas, setPlantillas] = useState<PlantillaProyecto[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [elegida, setElegida] = useState<PlantillaProyecto | null>(null)
  useEffect(() => { void api.plantillas().then((r) => { if (r.ok) setPlantillas(r.plantillas); else setError(r.error) }) }, [api])

  return (
    <div className="@container mx-auto grid max-w-[960px] content-start gap-6 px-8 py-8 max-md:px-4 max-md:py-5">
      <button type="button" onClick={elegida ? () => setElegida(null) : onCancelar} className="inline-flex items-center gap-1.5 justify-self-start text-[13px] text-texto-3 hover:text-texto">
        <ArrowLeft className="size-3.5" />{elegida ? 'Otra plantilla' : 'Proyectos'}
      </button>
      {!elegida ? (
        <>
          <div className="grid gap-2">
            <h1 className="m-0 font-display text-[36px] leading-[1.08] font-normal tracking-[-0.02em] text-texto max-md:text-[30px]">Un proyecto nuevo</h1>
            <p className="m-0 max-w-[62ch] text-[15px] leading-relaxed text-texto-2">
              Un objetivo grande, repartido en hilos que trabajan a la vez, cada uno con su agente y su copia aparte. Hablas con la coordinadora; ella reparte, vigila y te pregunta lo que no tiene vuelta atrás.
            </p>
          </div>
          {error && <p role="alert" className="m-0 text-[13.5px] text-peligro">{error}</p>}
          {!plantillas && !error && <p className="m-0 text-[14px] text-texto-3">Leyendo las plantillas…</p>}
          <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
            {plantillas?.map((p) => (
              <button key={p.id} type="button" onClick={() => setElegida(p)} className="grid content-start gap-2.5 rounded-4 border border-linea bg-s1 p-5 text-left transition-colors hover:border-linea-fuerte">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="font-display text-[20px] text-texto">{p.nombre}</span>
                  {!p.casa && <span className="rounded-full border border-linea px-2 py-px text-[10.5px] text-texto-3">tuya</span>}
                </span>
                <span className="text-[13.5px] leading-snug text-texto-2">{p.descripcion}</span>
                <span className="text-[12px] text-texto-3">{p.hilos.length ? `${p.hilos.length} ${p.hilos.length === 1 ? 'hilo' : 'hilos'} · ` : 'La coordinadora abre los hilos · '}{AUTONOMIA[p.autonomia].nombre.toLowerCase()} · {p.cupo} a la vez</span>
              </button>
            ))}
          </div>
          <p className="m-0 text-[12.5px] text-texto-3">Tus plantillas van en <span className="font-mono">proyectos/plantillas-proyecto.json</span>, en la carpeta de datos de Esme: se suman a estas.</p>
        </>
      ) : <Formulario key={elegida.id} p={elegida} api={api} onCreado={onCreado} elegirCarpeta={elegirCarpeta} />}
    </div>
  )
}

function Formulario({ p, api, onCreado, elegirCarpeta }: { p: PlantillaProyecto; api: ApiProyectos; onCreado(id: string): void; elegirCarpeta?: () => Promise<string | null> }) {
  const etiquetas = useMemo(() => huecos(p), [p])
  const [valores, setValores] = useState<Record<string, string>>({})
  const [nombre, setNombre] = useState('')
  const [objetivo, setObjetivo] = useState('')
  const [carpeta, setCarpeta] = useState('')
  const [creando, setCreando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const relleno = (t: string) => rellenar(t, valores)
  const falta = etiquetas.filter((x) => !valores[x]?.trim())
  const crear = async () => {
    setCreando(true); setError(null)
    const r = await api.crear({ plantilla: p.id, carpeta: carpeta.trim() || null, valores, ...(nombre.trim() ? { nombre: nombre.trim() } : {}), ...(objetivo.trim() ? { objetivo: objetivo.trim() } : {}) })
    setCreando(false)
    if (r.ok) onCreado(r.id); else setError(r.error)
  }
  const campo = 'rounded-3 border border-linea bg-s1 px-3.5 py-2.5 text-[14.5px] text-texto outline-none placeholder:text-texto-3 focus:border-acento'

  return (
    <section aria-label={`Nuevo proyecto: ${p.nombre}`} className="grid gap-6">
      <div className="grid gap-2">
        <p className="m-0 text-[12.5px] text-texto-3">{p.nombre}</p>
        <h1 className="m-0 font-display text-[32px] leading-[1.1] font-normal tracking-[-0.015em] text-texto">{nombre.trim() || relleno(p.nombre)}</h1>
        <p className="m-0 max-w-[62ch] text-[14.5px] leading-relaxed text-texto-2">{p.descripcion}</p>
      </div>

      <div className="grid gap-4 @2xl:grid-cols-2">
        {etiquetas.map((x) => (
          <label key={x} className="grid gap-1.5">
            <span className="text-[12.5px] text-texto-2">{x.charAt(0).toUpperCase() + x.slice(1)}</span>
            <input value={valores[x] ?? ''} onChange={(ev) => setValores((v) => ({ ...v, [x]: ev.target.value }))} className={campo} />
          </label>
        ))}
        <label className="grid gap-1.5">
          <span className="text-[12.5px] text-texto-2">Nombre (opcional)</span>
          <input value={nombre} onChange={(ev) => setNombre(ev.target.value)} placeholder={relleno(p.nombre)} className={campo} />
        </label>
        <label className="grid gap-1.5">
          <span className="text-[12.5px] text-texto-2">Dónde trabaja: tu repo o carpeta</span>
          <span className="flex gap-2">
            <input value={carpeta} onChange={(ev) => setCarpeta(ev.target.value)} placeholder="/home/tú/mi-proyecto" className={cn(campo, 'min-w-0 flex-1 font-mono text-[13px]')} />
            {elegirCarpeta && (
              <button type="button" onClick={() => void elegirCarpeta().then((c) => { if (c) setCarpeta(c) })} className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-linea px-3.5 text-[13px] text-texto-2 hover:text-texto">
                <FolderOpen className="size-4" />Elegir
              </button>
            )}
          </span>
        </label>
        <label className="grid gap-1.5 @2xl:col-span-2">
          <span className="text-[12.5px] text-texto-2">El objetivo</span>
          <textarea value={objetivo} onChange={(ev) => setObjetivo(ev.target.value)} rows={3} placeholder={relleno(p.objetivo)} className={cn(campo, 'leading-relaxed')} />
        </label>
      </div>

      <div className="grid gap-2">
        <h2 className="m-0 text-[11.5px] font-medium tracking-[0.12em] text-texto-3 uppercase">Arranca con</h2>
        {p.hilos.length ? (
          <ol className="m-0 grid list-none gap-2 p-0">
            {p.hilos.map((h) => (
              <li key={h.id} className="grid gap-0.5 rounded-3 border border-linea px-3.5 py-2.5">
                <span className="text-[14px] text-texto">{relleno(h.titulo)}</span>
                <span className="text-[12px] text-texto-3">{h.dependeDe?.length ? `después de ${h.dependeDe.map((d) => `«${relleno(p.hilos.find((x) => x.id === d)?.titulo ?? d)}»`).join(', ')}` : 'empieza ya'}</span>
              </li>
            ))}
          </ol>
        ) : <p className="m-0 text-[13.5px] text-texto-3">Sin hilos: la coordinadora los abre cuando le cuentes qué quieres.</p>}
        {p.reglas.length > 0 && <p className="m-0 text-[12.5px] leading-relaxed text-texto-3">Reglas: {p.reglas.map(relleno).join(' · ')}</p>}
        <p className="m-0 text-[12.5px] text-texto-3">{AUTONOMIA[p.autonomia].nombre}: {AUTONOMIA[p.autonomia].frase} Se cambia luego.</p>
      </div>

      {error && <p role="alert" className="m-0 rounded-3 bg-peligro-velo px-4 py-2.5 text-[13.5px] text-peligro">{error}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => void crear()} disabled={creando || falta.length > 0} className="rounded-full bg-acento px-5 py-2 text-[14px] font-medium text-sobre-acento disabled:opacity-40">
          {creando ? 'Creando…' : 'Crear el proyecto'}
        </button>
        {falta.length > 0 && <span className="text-[12.5px] text-texto-3">Falta: {falta.join(', ')}</span>}
        {!carpeta.trim() && <span className="text-[12.5px] text-texto-3">Sin carpeta, los hilos trabajan en una aparte.</span>}
      </div>
    </section>
  )
}
