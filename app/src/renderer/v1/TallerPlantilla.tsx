// El Taller de la plantilla (spec v1, lo que operador más insiste): la persona edita la capa de su plantilla SIN tocar código,
// y lo ve en vivo. Secciones (añadir, quitar, reordenar, vista y filtro), órdenes, vocabulario, equipo (nombre, rol y
// carácter), letra/densidad/movimiento y el lienzo de partida. Cada cambio se deshace; hay «volver a la original» por
// parte; «Hacerla mía» la bifurca; «Exportar» la saca validada. La lógica, pura, en taller-plantilla.ts. Y «crear
// hablando»: describes tu oficio y Esme propone una plantilla entera (plantilla-propuesta.ts), que se enseña antes de
// aceptar. La llamada al modelo va por el camino normal de las tareas de Esme (onProponer).
import { ArrowDown, ArrowUp, Plus, RotateCcw, Sparkles, Trash2, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { cn } from '../lib/cn'
import { CARACTER_ESME, PALABRAS, palabra, PERSONAJE_POR_DEFECTO, type CaracterOficio, type LetraOficio, type DensidadOficio, type MovimientoOficio, type Miembro, type Palabra } from './caracter-oficio'
import { FORMAS_PERSONAJE, Personaje, type PersonajeForma } from './Personaje'
import { ESTADOS_FILTRO, esRutaLienzo, VISTAS_DE_LA_APP, type Seccion } from './oficio'
import { leerPropuesta } from './plantilla-propuesta'
import type { PlantillaCasa } from './plantillas-casa'
import { componer, exportarPlantilla, hacerlaMia, PARTES, volverParte, type CapaPlantilla, type Parte } from './taller-plantilla'

const LETRAS: [LetraOficio, string][] = [['editorial', 'Editorial'], ['tecnica', 'Técnica'], ['mixta', 'Mixta']]
const DENSIDADES: [DensidadOficio, string][] = [['compacta', 'Compacta'], ['comoda', 'Cómoda'], ['amplia', 'Amplia']]
const MOVIMIENTOS: [MovimientoOficio, string][] = [['sobrio', 'Sobrio'], ['vivo', 'Vivo']]
const PERSONAJES: [PersonajeForma, string][] = [['trazo', 'Trazo'], ['gota', 'Gota'], ['luz', 'Luz'], ['particulas', 'Partículas']]
const PALABRAS_EDIT: Palabra[] = ['hoy', 'tarea', 'tareas', 'equipo', 'te-necesita', 'en-marcha', 'terminado', 'encargar']

// nombres de persona, no de código: una abogada no tiene por qué saber qué es «esme.tareas»
const NOMBRE_VISTA: Record<string, string> = { 'esme.hoy': 'Hoy', 'esme.tareas': 'Una lista de tareas', 'esme.memoria': 'La memoria', 'esme.terminal': 'La terminal', 'esme.lienzo': 'Un lienzo', 'esme.proyectos': 'Los proyectos' }
const NOMBRE_ESTADO: Record<string, string> = { 'estado:te-necesita': 'Lo que te necesita', 'estado:en-marcha': 'Lo que está en marcha', 'estado:terminado': 'Lo terminado', 'estado:quieto': 'Lo quieto' }

export function TallerPlantilla({ base, capa, onCapa, onHacerlaMia, onProponer, yo = 'yo' }: {
  base: PlantillaCasa; capa: CapaPlantilla
  onCapa(capa: CapaPlantilla): void   // cada cambio sube; el padre lo guarda y re-viste en vivo
  onHacerlaMia?(local: PlantillaCasa): void
  onProponer?(descripcion: string): Promise<string>   // el camino normal de tareas de Esme (en pruebas, simulado)
  yo?: string
}) {
  const [historia, setHistoria] = useState<CapaPlantilla[]>([])
  const car = useMemo(() => componer(base, capa).caracter, [base, capa])
  const oficio = useMemo(() => componer(base, capa).oficio, [base, capa])
  const comandos = base.contributes.commands

  const cambiar = (c: CapaPlantilla) => { setHistoria((h) => [...h, capa]); onCapa(c) }
  const deshacer = () => setHistoria((h) => { if (!h.length) return h; onCapa(h[h.length - 1]); return h.slice(0, -1) })
  const mutCar = (p: Partial<Pick<CaracterOficio, 'letra' | 'densidad' | 'movimiento'>>) => cambiar({ ...capa, caracter: { ...capa.caracter, ...p } })
  const mutVocab = (k: Palabra, v: string) => cambiar({ ...capa, caracter: { ...capa.caracter, vocabulario: { ...capa.caracter?.vocabulario, [k]: v.trim() || null } } })
  const mutEquipo = (id: string, m: Partial<Omit<Miembro, 'id'>> | null) => cambiar({ ...capa, caracter: { ...capa.caracter, equipo: { ...capa.caracter?.equipo, [id]: m } } })
  const mutOficio = (o: Partial<NonNullable<CapaPlantilla['oficio']>>) => cambiar({ ...capa, oficio: { secciones: oficio.secciones, ordenes: oficio.ordenes, ...capa.oficio, ...o } })

  const secciones = oficio.secciones
  const setSecciones = (ss: Seccion[]) => mutOficio({ secciones: ss })
  const moverSeccion = (i: number, d: number) => { const j = i + d; if (j < 1 || j >= secciones.length || i < 1) return; const ss = [...secciones];[ss[i], ss[j]] = [ss[j], ss[i]]; setSecciones(ss) }

  const [desc, setDesc] = useState('')
  const [proponiendo, setProponiendo] = useState(false)
  const [propuesta, setPropuesta] = useState<PlantillaCasa | null>(null)
  const [avisoProp, setAvisoProp] = useState<string | null>(null)
  const proponer = async () => {
    if (!onProponer || desc.trim().length < 8) return
    setProponiendo(true); setAvisoProp(null); setPropuesta(null)
    try {
      const r = leerPropuesta(await onProponer(desc.trim()), yo)
      if (r.ok) setPropuesta(r.plantilla)
      else setAvisoProp(`Esme devolvió algo que no encaja:\n· ${r.problemas.slice(0, 4).join('\n· ')}`)
    } catch (e) { setAvisoProp(e instanceof Error ? e.message : 'No pude proponer una plantilla.') }
    finally { setProponiendo(false) }
  }

  const exportacion = useMemo(() => exportarPlantilla(base, capa, (r) => (esRutaLienzo(r) ? [] : ['la ruta tiene que ser un .canvas del paquete'])), [base, capa])
  const exportar = () => {
    if (!exportacion.ok) return
    const url = URL.createObjectURL(new Blob([JSON.stringify(exportacion.plantilla, null, 2)], { type: 'application/json' }))
    Object.assign(document.createElement('a'), { href: url, download: `${exportacion.plantilla.id}.json` }).click()
    URL.revokeObjectURL(url)
  }
  const parteTocada = (p: Parte) => capa[p] !== undefined

  if (propuesta) return <RevisarPropuesta plantilla={propuesta} onAceptar={() => { onHacerlaMia?.(propuesta); setPropuesta(null) }} onRetocar={() => setPropuesta(null)} />

  return (
    <div className="grid min-h-0 grid-cols-[minmax(0,1fr)_340px] gap-0 max-lg:grid-cols-[minmax(0,1fr)]">
      {/* el editor */}
      <div className="grid min-h-0 content-start gap-7 overflow-auto p-8 max-md:p-4">
        <header className="grid gap-1">
          <h1 className="m-0 font-display text-[34px] leading-tight">El taller de «{base.name}»</h1>
          <p className="m-0 text-[14px] text-texto-2">Cambia lo que quieras. Se ve al momento y nada toca la plantilla original: tus cambios son una capa encima.</p>
        </header>

        {onProponer && (
          <section className="grid gap-3 rounded-4 border border-acento/40 bg-acento-velo/40 p-5">
            <div className="flex items-center gap-2"><Sparkles className="size-4 text-acento" /><h2 className="m-0 font-display text-[19px]">O dile a Esme a qué te dedicas</h2></div>
            <div className="flex gap-2 max-sm:flex-col">
              <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="soy arquitecta y llevo obras, planos y licencias"
                className="min-w-0 flex-1 rounded-full border border-linea bg-fondo px-4 py-2 text-[14px] outline-none focus:border-acento" />
              <button type="button" onClick={proponer} disabled={proponiendo || desc.trim().length < 8}
                className="shrink-0 rounded-full bg-acento px-4 py-2 text-[13.5px] font-medium text-sobre-acento disabled:opacity-40">{proponiendo ? 'Esme piensa…' : 'Proponme una'}</button>
            </div>
            {avisoProp && <p className="m-0 whitespace-pre-wrap text-[13px] text-peligro">{avisoProp}</p>}
          </section>
        )}

        <Bloque titulo="Letra, densidad y movimiento" parte="caracter" tocada={parteTocada('caracter')} volver={() => onCapa(volverParte(capa, 'caracter'))}>
          <Fila etiqueta="Letra"><Segmento opciones={LETRAS} valor={car.letra} onElegir={(v) => mutCar({ letra: v })} /></Fila>
          <Fila etiqueta="Densidad"><Segmento opciones={DENSIDADES} valor={car.densidad} onElegir={(v) => mutCar({ densidad: v })} /></Fila>
          <Fila etiqueta="Movimiento"><Segmento opciones={MOVIMIENTOS} valor={car.movimiento} onElegir={(v) => mutCar({ movimiento: v })} /></Fila>
          <Fila etiqueta="Esme">
            <div className="flex items-center gap-3">
              <Segmento opciones={PERSONAJES} valor={car.personaje ?? PERSONAJE_POR_DEFECTO} onElegir={(v) => cambiar({ ...capa, caracter: { ...capa.caracter, personaje: v } })} />
              <span className="grid size-8 place-items-center rounded-full border border-linea bg-fondo"><Personaje gesto="asoma" forma={car.personaje ?? PERSONAJE_POR_DEFECTO} tam={22} /></span>
            </div>
          </Fila>
        </Bloque>

        <Bloque titulo="Vocabulario" parte="caracter" tocada={false}>
          <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 max-sm:grid-cols-1">
            {PALABRAS_EDIT.map((k) => (
              <label key={k} className="grid gap-1 text-[12.5px] text-texto-3">{PALABRAS[k]}
                <input value={car.vocabulario[k] ?? ''} placeholder={PALABRAS[k]} maxLength={32}
                  onChange={(e) => mutVocab(k, e.target.value)} className="rounded-2 border border-linea bg-s1 px-2.5 py-1.5 text-[14px] text-texto outline-none focus:border-acento" />
              </label>
            ))}
          </div>
        </Bloque>

        <Bloque titulo="Tu equipo" parte="caracter" tocada={false}>
          <div className="grid gap-2">
            {car.equipo.map((m) => (
              <div key={m.id} className="grid grid-cols-[1fr_1.4fr_auto] items-center gap-2 max-sm:grid-cols-1">
                <input value={m.nombre} maxLength={32} aria-label="Nombre" onChange={(e) => mutEquipo(m.id, { nombre: e.target.value })} className="rounded-2 border border-linea bg-s1 px-2.5 py-1.5 text-[14px] outline-none focus:border-acento" />
                <input value={m.rol} maxLength={60} aria-label="Rol" onChange={(e) => mutEquipo(m.id, { rol: e.target.value })} className="rounded-2 border border-linea bg-s1 px-2.5 py-1.5 text-[13.5px] text-texto-2 outline-none focus:border-acento" />
                <button type="button" aria-label={`Quitar a ${m.nombre}`} onClick={() => mutEquipo(m.id, null)} className="justify-self-start rounded-full p-1.5 text-texto-3 hover:text-peligro"><Trash2 className="size-4" /></button>
              </div>
            ))}
            {car.equipo.length < 12 && (
              <button type="button" onClick={() => { const id = `miembro-${car.equipo.length + 1}`; mutEquipo(id, { nombre: 'Nuevo', rol: 'su trabajo', caracter: 'su manera' }) }}
                className="inline-flex items-center gap-1.5 justify-self-start text-[13px] text-acento"><Plus className="size-4" />Añadir a alguien</button>
            )}
          </div>
        </Bloque>

        <Bloque titulo="Secciones" parte="oficio" tocada={parteTocada('oficio')} volver={() => onCapa(volverParte(capa, 'oficio'))}>
          <div className="grid gap-1.5">
            {secciones.map((s, i) => (
              <div key={s.id} className="grid grid-cols-[1fr_auto] items-center gap-2 rounded-2 border border-linea bg-s1 p-2">
                <div className="grid min-w-0 gap-1">
                  <input value={s.nombre} maxLength={32} aria-label="Nombre de la sección" onChange={(e) => setSecciones(secciones.map((x, j) => (j === i ? { ...x, nombre: e.target.value } : x)))}
                    className="rounded-2 bg-transparent px-1 py-0.5 text-[14px] outline-none focus:bg-fondo" />
                  {s.id !== 'hoy' && (
                    <div className="flex gap-1.5 px-1 text-[12px] text-texto-3">
                      <select value={s.vista ?? 'esme.tareas'} aria-label="Vista" onChange={(e) => setSecciones(secciones.map((x, j) => (j === i ? { ...x, vista: e.target.value } : x)))} className="rounded border border-linea bg-fondo px-1 py-0.5">
                        {VISTAS_DE_LA_APP.map((v) => <option key={v} value={v}>{NOMBRE_VISTA[v] ?? v.replace('esme.', '')}</option>)}
                      </select>
                      {/* el filtro de verdad: por estado o por etiqueta, también los que ya traía la plantilla (antes un filtro que
                          no salía de las tareas se enseñaba como «sin filtro», que era falso) */}
                      <select value={s.filtro ?? ''} aria-label="Qué enseña esta sección" onChange={(e) => setSecciones(secciones.map((x, j) => (j === i ? { ...x, ...(e.target.value ? { filtro: e.target.value } : { filtro: undefined }) } : x)))}
                        className="rounded border border-linea bg-fondo px-1 py-0.5" disabled={s.vista !== 'esme.tareas' && s.vista !== 'esme.hoy'}>
                        <option value="">Todo</option>
                        {Object.entries(NOMBRE_ESTADO).map(([v, n]) => <option key={v} value={v}>{n}</option>)}
                        {[...new Set([...base.contributes.tasks.flatMap((t) => t.tags ?? []), ...secciones.flatMap((x) => x.filtro?.startsWith('etiqueta:') ? [x.filtro.slice(9)] : [])])]
                          .map((t) => <option key={t} value={`etiqueta:${t}`}>Lo etiquetado #{t}</option>)}
                      </select>
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-0.5 text-texto-3">
                  <button type="button" aria-label="Subir" disabled={i < 2} onClick={() => moverSeccion(i, -1)} className="rounded p-1 hover:text-texto disabled:opacity-30"><ArrowUp className="size-3.5" /></button>
                  <button type="button" aria-label="Bajar" disabled={i === 0 || i === secciones.length - 1} onClick={() => moverSeccion(i, 1)} className="rounded p-1 hover:text-texto disabled:opacity-30"><ArrowDown className="size-3.5" /></button>
                  {s.id !== 'hoy' && <button type="button" aria-label="Quitar la sección" onClick={() => setSecciones(secciones.filter((_, j) => j !== i))} className="rounded p-1 hover:text-peligro"><Trash2 className="size-3.5" /></button>}
                </div>
              </div>
            ))}
            {secciones.length < 12 && (
              <button type="button" onClick={() => setSecciones([...secciones, { id: `seccion-${secciones.length}`, nombre: 'Nueva', vista: 'esme.tareas' }])}
                className="inline-flex items-center gap-1.5 justify-self-start text-[13px] text-acento"><Plus className="size-4" />Añadir una sección</button>
            )}
          </div>
        </Bloque>

        <Bloque titulo="Órdenes de la barra" parte="oficio" tocada={false}>
          <div className="grid gap-1.5">
            {comandos.map((c) => (
              <label key={c.id} className="flex items-center gap-2 text-[14px]">
                <input type="checkbox" checked={oficio.ordenes.includes(c.id)}
                  onChange={(e) => mutOficio({ ordenes: e.target.checked ? [...oficio.ordenes, c.id] : oficio.ordenes.filter((x) => x !== c.id) })} />
                /{c.title}
              </label>
            ))}
            {!comandos.length && <p className="m-0 text-[13px] text-texto-3">Esta plantilla no trae órdenes propias.</p>}
          </div>
        </Bloque>

        <Bloque titulo="Lienzo de partida" parte="lienzo" tocada={parteTocada('lienzo')} volver={() => onCapa(volverParte(capa, 'lienzo'))}>
          <input value={capa.lienzo ?? componer(base, {}).lienzo ?? ''} placeholder="lienzos/caso.canvas"
            onChange={(e) => cambiar({ ...capa, lienzo: e.target.value || undefined })}
            className={cn('w-full rounded-2 border bg-s1 px-3 py-2 font-mono text-[13px] outline-none focus:border-acento', capa.lienzo && !esRutaLienzo(capa.lienzo) ? 'border-peligro' : 'border-linea')} />
          <p className="m-0 text-[12px] text-texto-3">Un .canvas del paquete; se abre tal cual la primera vez. La sección «Lienzo» lo usa.</p>
        </Bloque>

        <footer className="flex flex-wrap gap-2 border-t border-linea pt-5">
          <button type="button" onClick={deshacer} disabled={!historia.length} className="inline-flex items-center gap-1.5 rounded-full border border-linea px-4 py-2 text-[13.5px] text-texto-2 disabled:opacity-40"><RotateCcw className="size-4" />Deshacer</button>
          <button type="button" onClick={() => onCapa({})} disabled={PARTES.every((p) => capa[p] === undefined)} className="rounded-full border border-linea px-4 py-2 text-[13.5px] text-texto-2 disabled:opacity-40">Volver a la original</button>
          {onHacerlaMia && <button type="button" onClick={() => onHacerlaMia(hacerlaMia(base, capa, yo))} className="rounded-full border border-acento px-4 py-2 text-[13.5px] text-acento">Hacerla mía</button>}
          <button type="button" onClick={exportar} disabled={!exportacion.ok} title={exportacion.ok ? 'Un manifiesto válido que pasa el validador del kit' : exportacion.problemas.join('\n')}
            className="ml-auto rounded-full bg-acento px-5 py-2 text-[13.5px] font-medium text-sobre-acento disabled:opacity-40">Exportar como paquete para publicar</button>
        </footer>
        {exportacion.ok
          ? <p className="m-0 text-[12.5px] text-texto-3">El paquete lleva su oficio, su carácter, sus órdenes y lo que sabe, validado con las reglas del kit. La subida a la Tienda espera al kit v0.2.0.</p>
          : <p className="m-0 whitespace-pre-wrap text-[12.5px] text-peligro">No se puede exportar aún:<br />· {exportacion.problemas.slice(0, 5).join('\n· ')}</p>}
      </div>

      {/* la vista previa, en vivo */}
      <aside aria-label="Vista previa" className="grid min-h-0 content-start gap-5 overflow-auto border-l border-linea bg-fondo p-6 max-lg:hidden">
        <h2 className="m-0 text-[12px] font-medium tracking-[0.12em] text-texto-3 uppercase">En vivo</h2>
        <div className="grid gap-1">
          <span className="font-display text-[26px] leading-tight">{palabra(car, 'hoy')}</span>
          <span className="text-[13px] text-texto-3">Así se verá tu sección de inicio.</span>
        </div>
        <div className="grid gap-1.5">
          <span className="text-[11.5px] font-medium tracking-[0.1em] text-texto-3 uppercase">Tus secciones</span>
          <div className="flex flex-wrap gap-1.5">{secciones.map((s) => <span key={s.id} className="rounded-full border border-linea px-2.5 py-0.5 text-[12.5px] text-texto-2">{s.nombre}</span>)}</div>
        </div>
        <div className="grid gap-1.5">
          <span className="text-[11.5px] font-medium tracking-[0.1em] text-texto-3 uppercase">{palabra(car, 'equipo')}</span>
          <ul className="m-0 grid list-none gap-1 p-0">{car.equipo.map((m) => <li key={m.id} className="text-[13px] text-texto-2"><span className="text-texto">{m.nombre}</span> · {m.rol}</li>)}</ul>
        </div>
        <div className="grid gap-1 rounded-3 border border-linea bg-s1 p-3 text-[12.5px] text-texto-3">
          <span>Letra: {LETRAS.find(([v]) => v === car.letra)?.[1]} · Densidad: {DENSIDADES.find(([v]) => v === car.densidad)?.[1]} · Movimiento: {MOVIMIENTOS.find(([v]) => v === car.movimiento)?.[1]}</span>
        </div>
      </aside>
    </div>
  )
}

function Bloque({ titulo, tocada, volver, children }: { titulo: string; parte: Parte; tocada: boolean; volver?(): void; children: React.ReactNode }) {
  return (
    <section className="grid gap-3">
      <div className="flex items-center justify-between">
        <h2 className="m-0 font-display text-[19px]">{titulo}</h2>
        {tocada && volver && <button type="button" onClick={volver} className="inline-flex items-center gap-1 text-[12.5px] text-texto-3 hover:text-texto"><RotateCcw className="size-3.5" />Volver a la original</button>}
      </div>
      {children}
    </section>
  )
}
const Fila = ({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) => (
  <div className="grid grid-cols-[110px_1fr] items-center gap-3 max-sm:grid-cols-1 max-sm:gap-1"><span className="text-[13.5px] text-texto-2">{etiqueta}</span>{children}</div>
)
function Segmento<T extends string>({ opciones, valor, onElegir }: { opciones: [T, string][]; valor: T; onElegir(v: T): void }) {
  return (
    <div className="inline-flex gap-1 rounded-full border border-linea p-1">
      {opciones.map(([v, n]) => <button key={v} type="button" onClick={() => onElegir(v)} className={cn('rounded-full px-3 py-1 text-[13px]', v === valor ? 'bg-acento text-sobre-acento' : 'text-texto-2 hover:text-texto')}>{n}</button>)}
    </div>
  )
}

function RevisarPropuesta({ plantilla, onAceptar, onRetocar }: { plantilla: PlantillaCasa; onAceptar(): void; onRetocar(): void }) {
  return (
    <div className="mx-auto grid max-w-[720px] content-start gap-6 p-8 max-md:p-4">
      <header className="grid gap-2">
        <p className="m-0 text-[12px] font-medium tracking-[0.1em] text-acento uppercase">Esme te propone</p>
        <h1 className="m-0 font-display text-[32px] leading-tight">{plantilla.name}</h1>
        <p className="m-0 text-[15px] text-texto-2">{plantilla.description}</p>
      </header>
      <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
        <div className="grid content-start gap-2 rounded-4 border border-linea bg-s1 p-4">
          <span className="text-[11.5px] font-medium tracking-[0.1em] text-texto-3 uppercase">Secciones</span>
          <div className="flex flex-wrap gap-1.5">{plantilla.oficio.secciones.map((s) => <span key={s.id} className="rounded-full border border-linea px-2.5 py-0.5 text-[12.5px] text-texto-2">{s.nombre}</span>)}</div>
        </div>
        <div className="grid content-start gap-2 rounded-4 border border-linea bg-s1 p-4">
          <span className="text-[11.5px] font-medium tracking-[0.1em] text-texto-3 uppercase">{palabra(plantilla.caracter, 'equipo')}</span>
          <ul className="m-0 grid list-none gap-1 p-0">{plantilla.caracter.equipo.map((m) => <li key={m.id} className="text-[13px] text-texto-2"><span className="text-texto">{m.nombre}</span> · {m.rol}</li>)}</ul>
        </div>
      </div>
      <div className="grid content-start gap-2 rounded-4 border border-linea bg-s1 p-4">
        <span className="text-[11.5px] font-medium tracking-[0.1em] text-texto-3 uppercase">Órdenes</span>
        <div className="flex flex-wrap gap-1.5">{plantilla.contributes.commands.map((c) => <span key={c.id} className="rounded-full bg-fondo px-2.5 py-0.5 text-[12.5px] text-texto-2">/{c.title}</span>)}</div>
      </div>
      <div className="grid gap-1.5 rounded-4 border border-linea bg-s1 p-4">
        <span className="text-[11.5px] font-medium tracking-[0.1em] text-texto-3 uppercase">Tu primera tarea</span>
        <p className="m-0 text-[14px] text-texto-2">{plantilla.success.task}</p>
      </div>
      <div className="flex gap-2">
        <button type="button" onClick={onAceptar} className="rounded-full bg-acento px-5 py-2.5 text-[14px] font-medium text-sobre-acento">Usar esta plantilla</button>
        <button type="button" onClick={onRetocar} className="inline-flex items-center gap-1.5 rounded-full border border-linea px-5 py-2.5 text-[14px] text-texto-2"><X className="size-4" />Retocar</button>
      </div>
      <p className="m-0 text-[12.5px] text-texto-3">La hace tuya como plantilla local. Podrás cambiar cualquier cosa en el taller.</p>
    </div>
  )
}
