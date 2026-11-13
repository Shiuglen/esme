// La Tienda de Esme (docs/superpowers/specs/2026-10-18-la-tienda.md), paso 1: pieles. Lo de casa (la colección de
// lanzamiento) más el catálogo firmado de la red. Descubrir por palabras, por color o «Sorpréndeme»; probar en vivo sobre
// tu propia Esme antes de quedártela; vestir; guardar en tu colección. Paso 2: herramientas MCP (TiendaHerramientas.tsx).
import { Heart, Maximize2, Search, Shuffle, Sparkles, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { bridge } from '../lib/bridge'
import { cn } from '../lib/cn'
import { ESCENAS } from '../tinta/escenas'
import { LETRAS, validarPiel, type Piel } from '../tinta/piel'
import { PIELES_TIENDA } from '../tinta/pieles-tienda'
import { PIEZAS } from '../tinta/piezas'
import { cargarLetra } from '../tinta/vestir'
import { muestra, type Pieles, type Tema } from './Apariencia'
import { buscarEnTienda, FAMILIAS, familiaDe, sorprendeme, type Familia, type ItemTienda } from './tienda'
import { TiendaHerramientas } from './TiendaHerramientas'
import { TiendaSkills } from './TiendaSkills'
import { TiendaModulos } from './TiendaModulos'
import { TiendaDeseos } from './TiendaDeseos'
import { TiendaAgentes } from './TiendaAgentes'
import { TiendaPlantillas } from './TiendaPlantillas'
import { MorphingModal } from '../ui/motion/morphing-modal'
import { PuntoVista } from '../marca/PuntoVista'
import { seccionesTienda, seccionTiendaVisible, useLaboratorio, type SeccionTienda } from '../v1/funciones-lab'
import { vocablo } from '../lib/vocabulario'

const PUNTO: Record<Familia, string> = { rojo: '#ef4444', naranja: '#f97316', amarillo: '#eab308', verde: '#22c55e', cian: '#06b6d4', azul: '#3b82f6', violeta: '#8b5cf6', rosa: '#ec4899', gris: '#9ca3af' }
const leerColeccion = (): string[] => { try { return JSON.parse(localStorage.getItem('esme:coleccion') ?? '[]') } catch { return [] } }

export function Tienda({ tema, pieles, onTaller }: { tema: Tema; pieles: Pieles; onTaller?: () => void }) {
  const [remotos, setRemotos] = useState<ItemTienda[]>([])
  const [origen, setOrigen] = useState<string>('')
  const [cargando, setCargando] = useState(true)
  // el detalle de una piel, en grande: el modal que se abre desde la miniatura
  const [detalle, setDetalle] = useState<ItemTienda | null>(null)
  useEffect(() => {
    void bridge.tienda.catalogo().then((r) => {
      setCargando(false)
      setOrigen(r.origen === 'red' ? 'catálogo al día' : r.origen === 'copia' ? 'catálogo guardado (sin conexión)' : 'colección de casa')
      setRemotos(r.productos.flatMap((p) => {
        if (p.tipo !== 'piel') return []
        const v = validarPiel(p.contenido)   // un producto ajeno se valida como cualquier piel
        return v.ok ? [{ id: p.id, tipo: 'piel' as const, piel: v.piel, descripcion: p.descripcion, etiquetas: p.etiquetas, autor: p.autor, origen: 'tienda' as const }] : []
      }))
    }).catch(() => { setCargando(false); setOrigen('colección de casa') })
  }, [])
  // lo que llega del catálogo firmado manda sobre lo que viaja en la app: si una piel de la red tiene el mismo id que la
  // de casa, la de la red la sustituye (viene firmada; la de casa es la copia de reserva, la que queda sin conexión)
  const deCasa = useMemo(() => new Set(PIELES_TIENDA.map((p) => p.id)), [])
  const todos = useMemo<ItemTienda[]>(() => {
    const deLaRed = new Set(remotos.map((r) => r.id))
    return [...PIELES_TIENDA.filter((p) => !deLaRed.has(p.id)).map((p) => ({ ...p, tipo: 'piel' as const, origen: 'casa' as const })), ...remotos]
  }, [remotos])
  // cada ficha se enseña con su letra: se cargan las de los diseños de la Tienda (una vez cada una)
  useEffect(() => { for (const i of todos) { void cargarLetra(i.piel.letra.titulos); void cargarLetra(i.piel.letra.texto) } }, [todos])
  const lab = useLaboratorio()
  const [elegida, setSeccion] = useState<SeccionTienda>('herramientas')
  const seccion = seccionTiendaVisible(elegida, lab)  // si se apaga el laboratorio estando en Diseños, no se queda en blanco
  const [texto, setTexto] = useState('')
  const [color, setColor] = useState<Familia | null>(null)
  const [vista, setVista] = useState<'todo' | 'coleccion'>('todo')
  const [coleccion, setColeccion] = useState<string[]>(leerColeccion)
  useEffect(() => { try { localStorage.setItem('esme:coleccion', JSON.stringify(coleccion)) } catch { /* sin almacenamiento */ } }, [coleccion])
  const filtrados = buscarEnTienda(vista === 'coleccion' ? todos.filter((i) => coleccion.includes(i.id)) : todos, { texto, color })

  // probar en vivo: toda Esme se viste con la piel; quedártela o volver a la tuya
  const [probando, setProbando] = useState<{ item: ItemTienda; antes: Piel } | null>(null)
  const probar = (i: ItemTienda) => { setProbando((pr) => ({ item: i, antes: pr?.antes ?? pieles.actual })); pieles.ensayar(i.piel) }
  const quedarse = () => { if (!probando) return; pieles.vestir(probando.item.piel); toast.success(`Llevas «${probando.item.piel.nombre}»`); setProbando(null) }
  const volver = () => { if (!probando) return; pieles.vestir(probando.antes); setProbando(null) }
  useEffect(() => () => { if (probando) pieles.vestir(probando.antes) }, [])  // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto grid max-w-[1180px] gap-6 px-10 pt-10 pb-28">
        <header className="grid gap-2">
          <p className="m-0 text-[11.5px] tracking-[0.18em] text-texto-3 uppercase">{vocablo('extensiones')}</p>
          <h1 className="m-0 font-display text-[40px] leading-none font-light tracking-[-0.04em] text-texto">{lab ? 'Cambia el aspecto y suma capacidades' : 'Suma capacidades'}</h1>
          <p className="m-0 max-w-[66ch] text-[15px] leading-6 text-texto-2">{lab ? 'Diseños para cambiar el aspecto, conectores' : 'Conectores'} para hacer más cosas y skills para que Esme y tus agentes trabajen como expertos. Pruébalo todo antes de quedártelo; nada actúa sin tu permiso.</p>
        </header>
        <div role="tablist" aria-label="Qué buscas" className="flex w-fit gap-1 rounded-full border border-linea p-1 text-[14px]">
          {seccionesTienda(lab).map(({ id, nombre }) => (
            <button key={id} id={`tab-${id}`} type="button" role="tab" aria-selected={seccion === id} aria-controls={`panel-${id}`} onClick={() => setSeccion(id)}
              className={cn('rounded-full px-4 py-1.5 transition-colors', seccion === id ? 'bg-acento text-sobre-acento' : 'text-texto-2 hover:text-texto')}>{nombre}</button>
          ))}
        </div>

        {seccion === 'plantillas'
          ? <TiendaPlantillas />
          : seccion === 'agentes'
          ? <div id="panel-agentes" role="tabpanel" aria-labelledby="tab-agentes"><TiendaAgentes {...(onTaller ? { onTaller } : {})} /></div>
          : seccion === 'skills'
          ? <div id="panel-skills" role="tabpanel" aria-labelledby="tab-skills"><TiendaSkills /></div>
          : seccion === 'modulos'
            ? <div id="panel-modulos" role="tabpanel" aria-labelledby="tab-modulos"><TiendaModulos /></div>
          : seccion === 'deseos'
            ? <div id="panel-deseos" role="tabpanel" aria-labelledby="tab-deseos"><TiendaDeseos pieles={pieles} /></div>
          : seccion === 'herramientas'
            ? <div id="panel-herramientas" role="tabpanel" aria-labelledby="tab-herramientas"><TiendaHerramientas /></div>
            : <div id="panel-disenos" role="tabpanel" aria-labelledby="tab-disenos" className="grid gap-6">
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex h-10 w-[320px] max-w-full items-center gap-2 rounded-full border border-linea px-3.5 focus-within:border-foco">
            <Search className="size-4 shrink-0 text-texto-3" strokeWidth={1.75} />
            <input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Busca: neón, calma, editorial, verde…" aria-label="Buscar en Extensiones"
              className="min-w-0 flex-1 bg-transparent text-[14px] text-texto outline-none placeholder:text-texto-3" />
            {texto && <button type="button" onClick={() => setTexto('')} aria-label="Quitar la búsqueda" className="grid size-5 shrink-0 place-items-center rounded-full text-texto-3 transition-colors hover:text-texto"><X className="size-3.5" strokeWidth={1.75} /></button>}
          </label>
          <div role="radiogroup" aria-label="Color" className="flex items-center gap-1.5">
            {FAMILIAS.map((f) => (
              <button key={f} type="button" role="radio" aria-checked={color === f} aria-label={`Color ${f}`} title={f} onClick={() => setColor((c) => (c === f ? null : f))}
                className={cn('size-6 rounded-full border-2 transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco', color === f ? 'scale-110 border-texto' : 'border-transparent')} style={{ background: PUNTO[f] }} />
            ))}
          </div>
          <button type="button" onClick={() => { const s = sorprendeme(filtrados.length ? filtrados : todos, probando?.item.id ?? null); if (s) probar(s) }}
            className="flex h-10 items-center gap-2 rounded-full bg-acento px-4 text-[14px] font-medium text-sobre-acento shadow-[0_8px_24px_-10px_var(--acento)]"><Shuffle className="size-4" />Sorpréndeme</button>
          <div className="ml-auto flex gap-1 rounded-full border border-linea p-1 text-[13px]">
            {(['todo', 'coleccion'] as const).map((v) => (
              <button key={v} type="button" onClick={() => setVista(v)} className={cn('rounded-full px-3 py-1 transition-colors', vista === v ? 'bg-acento text-sobre-acento' : 'text-texto-2 hover:text-texto')}>{v === 'todo' ? 'Todo' : `Mi colección (${coleccion.length})`}</button>
            ))}
          </div>
        </div>
        {origen && <p className="m-0 -mt-3 text-xs text-texto-3">{filtrados.length} {filtrados.length === 1 ? 'diseño' : 'diseños'} · {origen}</p>}

        {cargando ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-5" aria-hidden>
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="vidrio grid gap-3 rounded-4 border p-3">
                <span className="h-[168px] animate-pulse rounded-[14px] bg-s2/60" />
                <span className="h-4 w-1/2 animate-pulse rounded bg-s2/60" />
                <span className="h-3 w-full animate-pulse rounded bg-s2/60" />
                <span className="h-9 w-full animate-pulse rounded-full bg-s2/60" />
              </div>
            ))}
          </div>
        ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-5">
          {filtrados.map((i) => (
            <Ficha key={i.id} i={i} tema={tema} probando={probando?.item.id === i.id} puesta={JSON.stringify(pieles.actual) === JSON.stringify(i.piel) && !probando} nueva={i.origen === 'tienda' && !deCasa.has(i.id)}
              guardada={coleccion.includes(i.id)} onProbar={() => probar(i)} onDetalle={() => setDetalle(i)} onVestir={() => { pieles.vestir(i.piel); setProbando(null); toast.success(`Llevas «${i.piel.nombre}»`) }}
              onGuardar={() => setColeccion((c) => (c.includes(i.id) ? c.filter((x) => x !== i.id) : [...c, i.id]))} />
          ))}
          {!filtrados.length && (
            <div className="col-span-full grid justify-items-center gap-3 py-14 text-center">
              <p className="m-0 max-w-[42ch] text-[14px] leading-6 text-texto-2">
                {vista === 'coleccion' ? 'Tu colección está vacía: guarda diseños con el corazón y volverán aquí.' : 'Nada con esos filtros. Prueba otra palabra u otro color.'}
              </p>
              {(texto || color) && (
                <button type="button" onClick={() => { setTexto(''); setColor(null) }}
                  className="inline-flex h-9 items-center rounded-full border border-linea px-4 text-[13px] text-texto-2 transition-colors hover:border-linea-fuerte hover:text-texto">Quitar los filtros</button>
              )}
            </div>
          )}
        </div>
        )}
        </div>}
      </div>

      {probando && (
        <div role="status" className="hoja fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-full border border-linea px-5 py-2.5 shadow-flotante">
          <Sparkles className="size-4 text-acento" />
          <span className="text-[14px] whitespace-nowrap text-texto">Probando «{probando.item.piel.nombre}»</span>
          <button type="button" onClick={quedarse} className="inline-flex h-9 items-center rounded-full bg-acento px-4 text-[13px] font-medium text-sobre-acento">Quedármela</button>
          <button type="button" onClick={volver} className="inline-flex h-9 items-center rounded-full px-3 text-[13px] text-texto-2 transition-colors hover:text-texto">Volver a la mía</button>
        </div>
      )}

      {/* El detalle de una piel, en grande: qué trae, con sus colores de verdad. El modal de beUI (morphing) lo abre
          desde la miniatura y devuelve el foco al cerrarse. */}
      <MorphingModal viewId={detalle?.id ?? null} onClose={() => setDetalle(null)} placement="center" ariaLabel="Detalle del diseño">
        {detalle && <DetallePiel i={detalle} tema={tema} onProbar={() => { setDetalle(null); probar(detalle) }} onVestir={() => { setDetalle(null); pieles.vestir(detalle.piel); toast.success(`Llevas «${detalle.piel.nombre}»`) }} />}
      </MorphingModal>
    </div>
  )
}

/** El detalle de una piel: la misma miniatura pero en grande, con la lista de lo que trae y sus colores. */
function DetallePiel({ i, tema, onProbar, onVestir }: { i: ItemTienda; tema: Tema; onProbar(): void; onVestir(): void }) {
  const p = i.piel, m = muestra(p, tema), t = LETRAS[p.letra.titulos]
  const r = (b: number) => `${Math.round(b * p.forma.radio)}px`
  const sup = PIEZAS.superficie.variantes.find((v) => v.id === p.piezas.superficie)?.nombre
  return (
    <div data-view={i.id} className="grid gap-5 p-6">
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_260px]">
        {/* la piel en grande, con sus colores de verdad */}
        <div className="relative min-h-[300px] overflow-hidden rounded-4" style={{ background: m.fondo }}>
          <span aria-hidden className="absolute inset-0 opacity-70" style={{ background: `radial-gradient(70% 60% at 50% 35%, ${m.acento}55, transparent 70%)` }} />
          {p.presencia !== 'ninguna' && <span aria-hidden className="absolute top-8 left-1/2 -translate-x-1/2" style={{ color: m.acento }}><PuntoVista px={64} /></span>}
          <span className="absolute top-[168px] right-0 left-0 text-center text-[26px] leading-none" style={{ color: m.texto, fontFamily: t.titulos }}>Buenas noches.</span>
          <span aria-hidden className="absolute right-6 bottom-5 left-6 flex h-10 items-center justify-between rounded-full px-4" style={{ background: m.superficie, border: `1px solid ${m.acento}44` }}>
            <span className="h-2 w-1/2 rounded-full opacity-50" style={{ background: m.texto }} />
            <span className="size-5 rounded-full" style={{ background: m.acento }} />
          </span>
        </div>
        <div className="grid content-start gap-3">
          <h2 className="m-0 font-display text-[26px] leading-tight text-texto italic">{p.nombre}</h2>
          <p className="m-0 text-[13.5px] leading-5 text-texto-2">{i.descripcion}</p>
          <dl className="m-0 grid gap-1.5 text-[12.5px]">
            <div className="flex justify-between gap-3"><dt className="text-texto-3">Superficie</dt><dd className="text-texto">{sup}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-texto-3">Escena</dt><dd className="text-texto">{p.escena === 'ninguna' ? 'sin escena' : ESCENAS[p.escena].nombre}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-texto-3">Letra</dt><dd className="text-texto">{LETRAS[p.letra.titulos].nombre}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-texto-3">Navegación</dt><dd className="text-texto">{p.navegacion}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-texto-3">Autor</dt><dd className="truncate text-texto">{i.autor}</dd></div>
          </dl>
          {/* los colores de la piel, tal cual: para ver si el contraste te convence */}
          <div className="flex gap-1.5">
            {(['fondo', 'superficie', 'acento', 'texto'] as const).map((k) => (
              <span key={k} title={`${k}: ${m[k]}`} className="size-7 rounded-2 border border-linea" style={{ background: m[k] }} />
            ))}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={onProbar} className="inline-flex h-10 flex-1 items-center justify-center rounded-full border border-linea px-4 text-[13px] text-texto-2 transition-colors hover:border-linea-fuerte hover:text-texto">Probar en vivo</button>
            <button type="button" onClick={onVestir} className="inline-flex h-10 flex-1 items-center justify-center rounded-full bg-acento px-4 text-[13px] font-medium text-sobre-acento">Vestir</button>
          </div>
        </div>
      </div>
    </div>
  )
}

// La ficha de un diseño: una Esme en miniatura vestida con él (fondo, cápsulas, presencia, texto y botón con sus colores,
// su letra, su forma y su superficie), y lo que trae.
function Ficha({ i, tema, probando, puesta, guardada, nueva, onProbar, onDetalle, onVestir, onGuardar }: {
  i: ItemTienda; tema: Tema; probando: boolean; puesta: boolean; guardada: boolean; nueva: boolean; onProbar(): void; onDetalle(): void; onVestir(): void; onGuardar(): void
}) {
  const p = i.piel, m = muestra(p, tema), t = LETRAS[p.letra.titulos], x = LETRAS[p.letra.texto]
  const r = (b: number) => `${Math.round(b * p.forma.radio)}px`
  const sup = PIEZAS.superficie.variantes.find((v) => v.id === p.piezas.superficie)?.nombre
  const borde = p.piezas.superficie === 'neon' ? `1px solid ${m.acento}` : p.piezas.superficie === 'brutal' ? `2px solid ${m.texto}` : '1px solid rgba(255,255,255,.08)'
  const sombra = p.piezas.superficie === 'brutal' ? `4px 4px 0 ${m.texto}` : p.piezas.superficie === 'neon' ? `0 0 16px -4px ${m.acento}` : '0 10px 24px -14px rgba(0,0,0,.6)'
  return (
    <article className={cn('vidrio group grid gap-3 rounded-4 border p-3 transition-colors', probando ? 'border-acento ring-2 ring-acento/40' : 'hover:border-linea-fuerte')}>
      <button type="button" onClick={onDetalle} aria-label={`Ver el detalle de «${p.nombre}»`}
        className="relative block h-[168px] overflow-hidden text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco" style={{ background: m.fondo, borderRadius: r(14) }}>
        <span aria-hidden className="absolute inset-0 opacity-60" style={{ background: `radial-gradient(70% 60% at 50% 35%, ${m.acento}55, transparent 70%)` }} />
        <span aria-hidden className="absolute top-2.5 left-2.5 h-4 w-16" style={{ background: m.superficie, border: borde, borderRadius: r(10), boxShadow: sombra }} />
        <span aria-hidden className="absolute top-2.5 right-2.5 h-4 w-10" style={{ background: m.superficie, border: borde, borderRadius: r(10), boxShadow: sombra }} />
        {/* la piel viste a Esme por fuera; por dentro sigue siendo ella: el mismo Punto, con el color de esta piel */}
        {p.presencia !== 'ninguna' && <span aria-hidden className="absolute top-6 left-1/2 -translate-x-1/2" style={{ color: m.acento }}><PuntoVista px={48} /></span>}
        <span className="absolute top-[86px] right-0 left-0 text-center text-[19px] leading-none" style={{ color: m.texto, fontFamily: t.titulos }}>Buenas noches.</span>
        <span aria-hidden className="absolute right-5 bottom-3 left-5 flex h-8 items-center justify-between px-3" style={{ background: m.superficie, border: borde, borderRadius: r(12), boxShadow: sombra }}>
          <span className="h-1.5 w-1/2 rounded-full opacity-50" style={{ background: m.texto }} />
          <span className="size-4 rounded-full" style={{ background: m.acento }} />
        </span>
        {/* el detalle: qué trae esta piel, con sus colores y sus formas, en grande */}
        <span aria-hidden className="absolute right-2.5 bottom-2.5 grid size-7 place-items-center rounded-full border border-linea/60 bg-s1/70 text-texto-2 opacity-0 backdrop-blur transition-opacity group-hover:opacity-100">
          <Maximize2 className="size-3.5" strokeWidth={1.75} />
        </span>
      </button>
      <div className="grid gap-1 px-0.5">
        <div className="flex items-center gap-2">
          <h3 className="m-0 truncate text-[15px] font-semibold text-texto">{p.nombre}</h3>
          {puesta && <span className="shrink-0 rounded-full bg-acento-velo px-2 py-0.5 text-[11px] whitespace-nowrap text-acento">la llevas</span>}
          {nueva && <span title="Llega del catálogo firmado: no venía en tu app" className="shrink-0 rounded-full border border-linea px-2 py-0.5 text-[10.5px] whitespace-nowrap text-texto-3">de la red</span>}
          <button type="button" onClick={onGuardar} aria-pressed={guardada} aria-label={guardada ? 'Quitar de mi colección' : 'Guardar en mi colección'}
            className="ml-auto grid size-7 shrink-0 place-items-center rounded-full text-texto-3 transition-colors hover:bg-s2 hover:text-texto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco">
            <Heart className={cn('size-4', guardada && 'fill-current text-acento')} strokeWidth={1.75} />
          </button>
        </div>
        <p className="m-0 line-clamp-2 text-[13px] leading-snug text-texto-2" style={{ fontFamily: x.texto }}>{i.descripcion}</p>
        <p className="m-0 text-[11.5px] text-texto-3">{sup} · {p.escena === 'ninguna' ? 'sin escena' : ESCENAS[p.escena].nombre} · {t.nombre} · {i.autor}</p>
      </div>
      <div className="flex gap-2">
        <button type="button" onClick={onProbar} className="inline-flex h-9 flex-1 items-center justify-center rounded-full border border-linea px-3 text-[13px] text-texto-2 transition-colors hover:border-linea-fuerte hover:text-texto">Probar en vivo</button>
        <button type="button" onClick={onVestir} className="inline-flex h-9 flex-1 items-center justify-center rounded-full bg-acento px-3 text-[13px] font-medium text-sobre-acento transition-opacity hover:opacity-90">Vestir</button>
      </div>
    </article>
  )
}
