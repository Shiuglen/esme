// La vista 2D del Lienzo (spec 2026-10-31-lienzo). Pinta el modelo con la cámara (DOM + SVG con un transform de CSS, sin
// dependencias) y traduce lo que hace la persona a INTENCIONES: ningún manejador tiene lógica del lienzo, solo dice qué
// quiso hacer. Calma total en reposo (nada se anima si nada pasa) y espectáculo al conectar: la línea se traza, y la luz
// recorre un flujo solo mientras su tarea trabaja. Con «menos movimiento», nada de eso.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { TareaTaller } from '../../lib/bridge'
import { aMundo, CAMARA_INICIAL, cajaDe, desplazar, encuadrar, visibles, zoomEn, type Camara, type Punto } from './camara'
import { accionDeTecla, type Accion } from './entrada'
import { rutaConexion } from './geometria'
import { aCanvas, leerCanvas, TOPES } from './json-canvas'
import { contenidasEn, deshacer, hacer, historia, rehacer, TOPE_ORDEN, type Conexion, type Historia, type Lienzo, type Pieza, type TipoPieza } from './modelo'
import { enlacesDudosos } from './enlaces'
import { sugerencias } from './sugerencias'
import { nombreIA } from '../../lib/nombre-ia'

export type PropsLienzo = {
  inicial: Lienzo
  /** Lo que hay que decir al abrir (un fichero roto que se apartó, uno que no se pudo leer). */
  avisoInicial?: string
  /** Guarda el lienzo; si devuelve un texto, es lo que salió mal y se dice. */
  onGuardar(l: Lienzo): void | Promise<string | null | void>
  /** Las tareas del Taller: el estado de cada flujo y de cada pieza de tarea se lee de aquí. */
  tareas?: TareaTaller[]
  /** Lanza el encargo de un flujo en el Taller; si devuelve el id de la tarea, la conexión la recuerda. */
  onLanzar?(encargo: string, etiquetas: string[]): Promise<string | null | undefined> | void
  onAbrirTarea?(id: string): void
  /** Lo que dejó una tarea terminada (su último turno): cae en la pieza de destino de su flujo. */
  resultadoDe?(tareaId: string): Promise<string | null>
  onAbrirEnlace?(url: string): void
}

const nuevoId = () => Math.random().toString(36).slice(2, 10)
const MEDIDAS: Record<Exclude<TipoPieza, 'grupo'>, [number, number]> = { nota: [240, 132], documento: [240, 96], enlace: [260, 96], tarea: [260, 104], imagen: [280, 200] }
// los seis colores de JSON Canvas (rojo, naranja, amarillo, verde, cian, morado), hechos con los tonos de la piel
const COLORES: Record<string, string> = { '1': 'var(--peligro)', '2': 'color-mix(in oklab, var(--peligro) 50%, var(--atencion))', '3': 'var(--atencion)',
  '4': 'var(--exito)', '5': 'var(--acento)', '6': 'color-mix(in oklab, var(--acento) 55%, var(--peligro))' }
const tono = (c?: string) => (c ? COLORES[c] ?? c : undefined)
const ESTADO: Record<string, { nombre: string; color: string; vivo?: boolean }> = {
  preparando: { nombre: 'Preparando', color: 'var(--texto-3)', vivo: true }, trabajando: { nombre: 'Trabajando', color: 'var(--acento)', vivo: true },
  esperando: { nombre: 'Te necesita', color: 'var(--atencion)' }, lista: { nombre: 'Lista', color: 'var(--exito)' },
  error: { nombre: 'No pudo', color: 'var(--peligro)' }, parada: { nombre: 'Parada', color: 'var(--texto-3)' },
}

type Arrastre =
  | { tipo: 'piezas'; ids: string[]; origen: Punto; dx: number; dy: number; movido: boolean }
  | { tipo: 'pan'; ultimo: Punto }
  | { tipo: 'conectar'; desde: string; punto: Punto }
  | { tipo: 'marco'; a: Punto; b: Punto }

export function VistaLienzo(p: PropsLienzo) {
  const [h, setH] = useState<Historia>(() => historia(p.inicial))
  const hRef = useRef(h); hRef.current = h
  const [cam, setCam] = useState<Camara>(CAMARA_INICIAL)
  const [vista, setVista] = useState({ ancho: 1200, alto: 800 })
  const [sel, setSel] = useState<{ piezas: string[]; conexion?: string }>({ piezas: [] })
  const [editando, setEditando] = useState<string | null>(null)
  const [arrastre, setArrastre] = useState<Arrastre | null>(null)
  const [recien, setRecien] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(p.avisoInicial ?? null)
  const espacio = useRef(false)
  const dedos = useRef(new Map<number, Punto>())   // los dedos sobre la pantalla: uno desplaza, dos pellizcan
  const caja = useRef<HTMLDivElement>(null)
  const l = h.presente

  // el tamaño de la vista y, la primera vez, el encuadre de lo que haya
  const encuadrado = useRef(false)
  useEffect(() => {
    const el = caja.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => {
      const v = { ancho: e.contentRect.width, alto: e.contentRect.height }
      setVista(v)
      if (!encuadrado.current && v.ancho > 0) { encuadrado.current = true; setCam(encuadrar(cajaDe(hRef.current.presente.piezas), v)) }
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // cuando la tarea de un flujo termina bien, su resultado cae en el destino (una vez por tarea; la intención lo garantiza)
  const pidiendo = useRef(new Set<string>())
  useEffect(() => {
    if (!p.resultadoDe) return
    for (const c of l.conexiones) {
      const t = c.tipo === 'flujo' && c.tareaId && c.entregada !== c.tareaId ? p.tareas?.find((x) => x.id === c.tareaId) : undefined
      if (!t || t.estado !== 'lista' || pidiendo.current.has(t.id)) continue
      pidiendo.current.add(t.id)
      void p.resultadoDe(t.id).then((texto) => {
        if (texto) actuar({ tipo: 'entregar', conexion: c.id, tareaId: t.id, titulo: c.orden ?? t.titulo, texto,
          fecha: new Date(t.fin ?? Date.now()).toLocaleString('es', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) })
      }).finally(() => pidiendo.current.delete(t.id))
    }
  }, [p.tareas, l.conexiones]) // eslint-disable-line react-hooks/exhaustive-deps
  // se guarda al medio segundo de quietud (nunca en cada movimiento)
  useEffect(() => { const k = setTimeout(() => void Promise.resolve(p.onGuardar(l)).then((e) => { if (e) setAviso(e) }), 500); return () => clearTimeout(k) }, [l]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!aviso) return; const k = setTimeout(() => setAviso(null), aviso.length > 60 ? 7000 : 3200); return () => clearTimeout(k) }, [aviso])
  useEffect(() => { if (!recien) return; const k = setTimeout(() => setRecien(null), 900); return () => clearTimeout(k) }, [recien])

  // el único sitio donde una intención toca el lienzo
  const actuar = useCallback((a: Accion) => {
    if (a.tipo === 'deshacer') return setH(deshacer(hRef.current))
    if (a.tipo === 'rehacer') return setH(rehacer(hRef.current))
    if (a.tipo === 'encuadrar') return setCam(encuadrar(cajaDe(hRef.current.presente.piezas), vista))
    const antes = hRef.current.presente
    const r = hacer(hRef.current, a, nuevoId)
    hRef.current = r.historia
    setH(r.historia)
    if (r.error) setAviso(r.error)
    if (a.tipo === 'conectar' && !r.error) setRecien(r.historia.presente.conexiones.at(-1)?.id ?? null)
    if (a.tipo === 'borrar' || a.tipo === 'desconectar') setSel({ piezas: [] })
    if (a.tipo === 'agrupar' && r.historia.presente !== antes) { const g = r.historia.presente.piezas[0]; setSel({ piezas: [g.id] }); setEditando(g.id) }
    const ef = r.efecto
    if (ef?.tipo === 'abrir') {
      if (ef.pieza.tipo === 'tarea' && ef.pieza.tareaId) p.onAbrirTarea?.(ef.pieza.tareaId)
      else if (ef.pieza.tipo === 'enlace' && ef.pieza.url) (p.onAbrirEnlace ?? ((u) => window.open(u, '_blank', 'noopener')))(ef.pieza.url)
      else setEditando(ef.pieza.id)
    }
    if (ef?.tipo === 'lanzar') {
      setAviso('Esme lo lleva a Tareas')
      Promise.resolve(p.onLanzar?.(ef.encargo, ef.etiquetas)).then((tareaId) => { if (tareaId) actuar({ tipo: 'lanzado', conexion: ef.conexion, tareaId }) })
    }
    return undefined
  }, [p, vista])

  // de la pantalla al mundo
  const enMundo = (e: { clientX: number; clientY: number }): Punto => {
    const r = caja.current!.getBoundingClientRect()
    return aMundo(cam, { x: e.clientX - r.left, y: e.clientY - r.top })
  }
  const enPantalla = (e: { clientX: number; clientY: number }): Punto => {
    const r = caja.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const piezaEn = (m: Punto) => [...l.piezas].reverse().find((x) => x.tipo !== 'grupo' && m.x >= x.x && m.x <= x.x + x.ancho && m.y >= x.y && m.y <= x.y + x.alto)
    ?? [...l.piezas].reverse().find((x) => m.x >= x.x && m.x <= x.x + x.ancho && m.y >= x.y && m.y <= x.y + x.alto)

  const crear = (tipo: Exclude<TipoPieza, 'grupo'>, en?: Punto) => {
    const [ancho, alto] = MEDIDAS[tipo], c = en ?? aMundo(cam, { x: vista.ancho / 2, y: vista.alto / 2 })
    const id = nuevoId()
    actuar({ tipo: 'crear', pieza: { id, tipo, x: Math.round(c.x - ancho / 2), y: Math.round(c.y - alto / 2), ancho, alto, ...(tipo === 'nota' ? { texto: '' } : {}) } })
    setSel({ piezas: [id] }); setEditando(id)
  }

  // ── la entrada: cada gesto dice qué intención es, nada más ──
  const alPulsarFondo = (e: React.PointerEvent) => {
    if (e.target !== e.currentTarget && !(e.target as HTMLElement).dataset.fondo) return
    caja.current?.focus()
    caja.current?.setPointerCapture(e.pointerId)
    setEditando(null)
    if (e.pointerType === 'touch') dedos.current.set(e.pointerId, enPantalla(e))
    if (e.button === 1 || espacio.current || e.pointerType === 'touch') setArrastre({ tipo: 'pan', ultimo: enPantalla(e) })
    else { const m = enMundo(e); setArrastre({ tipo: 'marco', a: m, b: m }); if (!e.shiftKey) setSel({ piezas: [] }) }
  }
  const alPulsarPieza = (e: React.PointerEvent, x: Pieza) => {
    if (editando === x.id) return
    e.stopPropagation()
    caja.current?.focus()
    caja.current?.setPointerCapture(e.pointerId)
    if (e.button === 1 || espacio.current) return setArrastre({ tipo: 'pan', ultimo: enPantalla(e) })
    const ids = e.shiftKey ? (sel.piezas.includes(x.id) ? sel.piezas.filter((i) => i !== x.id) : [...sel.piezas, x.id]) : sel.piezas.includes(x.id) ? sel.piezas : [x.id]
    setSel({ piezas: ids })
    setArrastre({ tipo: 'piezas', ids, origen: enMundo(e), dx: 0, dy: 0, movido: false })
  }
  const alPulsarAsa = (e: React.PointerEvent, x: Pieza) => {
    e.stopPropagation()
    caja.current?.setPointerCapture(e.pointerId)
    setArrastre({ tipo: 'conectar', desde: x.id, punto: enMundo(e) })
  }
  const alMover = (e: React.PointerEvent) => {
    if (e.pointerType === 'touch' && dedos.current.has(e.pointerId) && dedos.current.size === 2) {
      // dos dedos: el zoom sigue a la distancia entre ellos y la cámara, a su punto medio
      const [a0, b0] = [...dedos.current.values()]
      dedos.current.set(e.pointerId, enPantalla(e))
      const [a1, b1] = [...dedos.current.values()], m0 = { x: (a0.x + b0.x) / 2, y: (a0.y + b0.y) / 2 }, m1 = { x: (a1.x + b1.x) / 2, y: (a1.y + b1.y) / 2 }
      const f = Math.hypot(a1.x - b1.x, a1.y - b1.y) / Math.max(1, Math.hypot(a0.x - b0.x, a0.y - b0.y))
      setCam((c) => zoomEn(desplazar(c, m1.x - m0.x, m1.y - m0.y), m1, f))
      return
    }
    if (dedos.current.has(e.pointerId)) dedos.current.set(e.pointerId, enPantalla(e))
    if (!arrastre) return
    if (arrastre.tipo === 'pan') { const q = enPantalla(e); setCam((c) => desplazar(c, q.x - arrastre.ultimo.x, q.y - arrastre.ultimo.y)); setArrastre({ ...arrastre, ultimo: q }) }
    else if (arrastre.tipo === 'piezas') { const m = enMundo(e), dx = m.x - arrastre.origen.x, dy = m.y - arrastre.origen.y; setArrastre({ ...arrastre, dx, dy, movido: arrastre.movido || Math.hypot(dx, dy) * cam.zoom > 3 }) }
    else if (arrastre.tipo === 'conectar') setArrastre({ ...arrastre, punto: enMundo(e) })
    else setArrastre({ ...arrastre, b: enMundo(e) })
  }
  const alSoltar = (e: React.PointerEvent) => {
    dedos.current.delete(e.pointerId)
    const a = arrastre
    setArrastre(null)
    if (!a) return
    if (a.tipo === 'piezas' && a.movido) actuar({ tipo: 'mover', ids: a.ids, dx: Math.round(a.dx), dy: Math.round(a.dy) })
    if (a.tipo === 'conectar') { const destino = piezaEn(a.punto); if (destino && destino.id !== a.desde) { actuar({ tipo: 'conectar', desde: a.desde, hasta: destino.id }); setSel({ piezas: [], conexion: hRef.current.presente.conexiones.at(-1)?.id }) } }
    if (a.tipo === 'marco') {
      const x0 = Math.min(a.a.x, a.b.x), x1 = Math.max(a.a.x, a.b.x), y0 = Math.min(a.a.y, a.b.y), y1 = Math.max(a.a.y, a.b.y)
      if (x1 - x0 > 4 || y1 - y0 > 4) setSel((s) => ({ piezas: [...new Set([...s.piezas, ...l.piezas.filter((x) => x.x >= x0 && x.y >= y0 && x.x + x.ancho <= x1 && x.y + x.alto <= y1).map((x) => x.id)])] }))
    }
  }
  const alRueda = (e: React.WheelEvent) => {
    if ((e.target as HTMLElement).closest('textarea, input, [data-desliza]')) return
    // pellizco del panel táctil o Ctrl + rueda: zoom alrededor del cursor; la rueda sola desplaza
    if (e.ctrlKey || e.metaKey) setCam((c) => zoomEn(c, enPantalla(e), Math.exp(-e.deltaY * 0.0022)))
    else setCam((c) => desplazar(c, -e.deltaX, -e.deltaY))
  }
  const alTecla = (e: React.KeyboardEvent) => {
    if (editando || (e.target as HTMLElement).closest('textarea, input')) return
    if (e.key === ' ') { espacio.current = true; return }
    if (e.key === 'Escape') { setSel({ piezas: [] }); return }
    const a = accionDeTecla({ tecla: e.key, ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey }, sel)
    if (a) { e.preventDefault(); actuar(a) }
  }

  // ── lo que se pinta ──
  const desplazadas = arrastre?.tipo === 'piezas' && arrastre.movido
    ? new Set([...arrastre.ids, ...arrastre.ids.flatMap((id) => contenidasEn(l, id).map((x) => x.id))]) : null
  const pos = (x: Pieza): Pieza => (desplazadas?.has(x.id) && arrastre?.tipo === 'piezas' ? { ...x, x: x.x + arrastre.dx, y: x.y + arrastre.dy } : x)
  const vivas = useMemo(() => visibles(l.piezas, cam, vista), [l.piezas, cam, vista])
  const porId = useMemo(() => new Map(l.piezas.map((x) => [x.id, x])), [l.piezas])
  const tareaDe = (id?: string) => (id ? p.tareas?.find((t) => t.id === id) : undefined)
  const lejos = cam.zoom < 0.38
  const sugeridas = useMemo(() => (arrastre ? [] : sugerencias(l)), [l, arrastre])
  const conSel = sel.conexion ? l.conexiones.find((c) => c.id === sel.conexion) : undefined
  const vacio = l.piezas.length === 0
  // la rejilla se abre de cuatro en cuatro al alejarse: nunca más densa que un punto cada 14 px (de lejos, ruido no)
  let paso = 24
  while (paso * cam.zoom < 14) paso *= 4

  const exportar = (nombre = 'lienzo.canvas') => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(aCanvas(l, nombre === 'lienzo.canvas' ? 'completo' : 'plantilla'), null, 2)], { type: 'application/json' }))
    Object.assign(document.createElement('a'), { href: url, download: nombre }).click()
    URL.revokeObjectURL(url)
  }
  // como plantilla: primero, los enlaces que quien la instale no podría abrir (con su motivo y su arreglo)
  const [revisando, setRevisando] = useState(false)
  const dudosos = useMemo(() => enlacesDudosos(l), [l])
  const comoPlantilla = () => { if (dudosos.length) setRevisando(true); else { exportar('lienzo-de-partida.canvas'); setAviso('Exportada como pizarra de partida.') } }
  const importar = (f: File) => f.text().then((t) => {
    try {
      const r = leerCanvas(JSON.parse(t))
      setH(historia(r.lienzo)); setCam(encuadrar(cajaDe(r.lienzo.piezas), vista))
      setAviso(r.errores.length ? `Abierto. Quité ${r.errores.length} ${r.errores.length === 1 ? 'cosa que no valía' : 'cosas que no valían'}.` : 'Abierto.')
    } catch { setAviso('Ese fichero no es un JSON Canvas.') }
  })

  return (
    <div className="relative h-full min-h-0 overflow-hidden bg-fondo text-texto">
      <style>{CSS}</style>
      <div ref={caja} tabIndex={0} aria-label="Pizarra" role="application" data-fondo="1"
        className={`lz-fondo absolute inset-0 outline-none ${arrastre?.tipo === 'pan' ? 'cursor-grabbing' : ''}`}
        style={{ backgroundSize: `${paso * cam.zoom}px ${paso * cam.zoom}px`, backgroundPosition: `${-cam.x * cam.zoom}px ${-cam.y * cam.zoom}px`, touchAction: 'none' }}
        onPointerDown={alPulsarFondo} onPointerMove={alMover} onPointerUp={alSoltar} onPointerCancel={alSoltar} onWheel={alRueda}
        onKeyDown={alTecla} onKeyUp={(e) => { if (e.key === ' ') espacio.current = false }}
        onDoubleClick={(e) => { if (e.target === e.currentTarget) crear('nota', enMundo(e)) }}>
        <div className="pointer-events-none absolute left-0 top-0 origin-top-left" style={{ transform: `translate(${-cam.x * cam.zoom}px, ${-cam.y * cam.zoom}px) scale(${cam.zoom})` }}>
          {/* los grupos, debajo */}
          {vivas.filter((x) => x.tipo === 'grupo').map((g0) => { const g = pos(g0); return (
            <div key={g.id} className={`lz-grupo pointer-events-auto absolute rounded-4 border ${sel.piezas.includes(g.id) ? 'border-acento' : 'border-linea-fuerte'}`}
              style={{ left: g.x, top: g.y, width: g.ancho, height: g.alto, ['--tono' as string]: tono(g.color) ?? 'var(--texto-3)' }}
              onPointerDown={(e) => alPulsarPieza(e, g0)} onDoubleClick={(e) => { e.stopPropagation(); setEditando(g.id) }}>
              {editando === g.id
                ? <input autoFocus defaultValue={g.titulo ?? ''} maxLength={TOPES.etiqueta} aria-label="Nombre del grupo" className="absolute left-3 top-2 w-[min(320px,80%)] rounded-2 border border-acento bg-s1 px-2 py-1 font-display text-[18px] outline-none"
                    onPointerDown={(e) => e.stopPropagation()} onBlur={(e) => { actuar({ tipo: 'editar', id: g.id, cambios: { titulo: e.target.value.trim() || undefined } }); setEditando(null) }}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') (e.target as HTMLInputElement).blur() }} />
                : <span className="absolute left-4 top-3 font-display text-[18px] text-texto-2">{g.titulo ?? 'Grupo'}</span>}
            </div>) })}
          {/* las conexiones */}
          <svg className="absolute left-0 top-0 overflow-visible" width="1" height="1" aria-hidden>
            <defs>
              <marker id="lz-punta" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L9,5 L0,9 z" fill="context-stroke" /></marker>
            </defs>
            {l.conexiones.map((c) => {
              const a = porId.get(c.desde), b = porId.get(c.hasta)
              if (!a || !b) return null
              const r = rutaConexion(pos(a), pos(b), c.ladoDesde, c.ladoHasta), t = tareaDe(c.tareaId), est = t ? ESTADO[t.estado] : undefined
              const color = c.tipo === 'flujo' ? est?.color ?? 'var(--acento)' : tono(c.color) ?? 'var(--linea-fuerte)'
              const elegida = sel.conexion === c.id
              return (
                <g key={c.id} className="pointer-events-auto cursor-pointer" onPointerDown={(e) => { e.stopPropagation(); caja.current?.focus(); setSel({ piezas: [], conexion: c.id }) }}>
                  <path d={r.d} fill="none" stroke="transparent" strokeWidth={16} vectorEffect="non-scaling-stroke" />
                  <path d={r.d} fill="none" stroke={color} strokeWidth={elegida ? 2.6 : c.tipo === 'flujo' ? 2 : 1.4} vectorEffect="non-scaling-stroke"
                    markerEnd="url(#lz-punta)" pathLength={1} className={recien === c.id ? 'lz-traza' : ''} />
                  {/* la luz recorre el flujo solo mientras su tarea trabaja */}
                  {est?.vivo && <path d={r.d} fill="none" stroke={color} strokeWidth={3} vectorEffect="non-scaling-stroke" pathLength={1} className="lz-luz" />}
                </g>)
            })}
            {sugeridas.map((s) => { const a = porId.get(s.desde), b = porId.get(s.hasta); return a && b
              ? <path key={`${s.desde}|${s.hasta}`} d={rutaConexion(a, b).d} fill="none" stroke="var(--acento)" strokeOpacity={0.45} strokeWidth={1.2} strokeDasharray="2 5" vectorEffect="non-scaling-stroke" className="lz-aparece" />
              : null })}
            {arrastre?.tipo === 'conectar' && porId.get(arrastre.desde) && (() => {
              const a = porId.get(arrastre.desde)!, d = piezaEn(arrastre.punto)
              const b = d && d.id !== a.id ? d : { x: arrastre.punto.x - 1, y: arrastre.punto.y - 1, ancho: 2, alto: 2 }
              return <path d={rutaConexion(a, b).d} fill="none" stroke="var(--acento)" strokeWidth={2} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" markerEnd="url(#lz-punta)" />
            })()}
          </svg>
          {/* las etiquetas y las órdenes, en el medio de cada conexión */}
          {l.conexiones.map((c) => {
            const a = porId.get(c.desde), b = porId.get(c.hasta)
            if (!a || !b || (!c.etiqueta && c.tipo !== 'flujo') || lejos) return null
            const m = rutaConexion(pos(a), pos(b), c.ladoDesde, c.ladoHasta).medio, t = tareaDe(c.tareaId), est = t ? ESTADO[t.estado] : undefined
            return (
              <button key={c.id} type="button" className={`pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[12px] ${c.tipo === 'flujo' ? 'border-acento bg-s1 text-texto' : 'border-linea bg-fondo text-texto-2'} ${sel.conexion === c.id ? 'ring-2 ring-acento' : ''}`}
                style={{ left: m.x, top: m.y, maxWidth: 260 }} onPointerDown={(e) => { e.stopPropagation(); setSel({ piezas: [], conexion: c.id }) }}>
                {c.tipo === 'flujo' && <span aria-hidden className="mr-1 text-acento">▸</span>}
                <span className="inline-block max-w-[220px] overflow-hidden text-ellipsis align-bottom">{c.tipo === 'flujo' ? c.orden : c.etiqueta}</span>
                {est && <span className="ml-1.5" style={{ color: est.color }}>· {est.nombre}</span>}
              </button>)
          })}
          {/* las piezas */}
          {vivas.filter((x) => x.tipo !== 'grupo').map((x0) => {
            const x = pos(x0), elegida = sel.piezas.includes(x.id), t = x.tipo === 'tarea' ? tareaDe(x.tareaId) : undefined
            return (
              <div key={x.id} className={`lz-pieza group pointer-events-auto absolute rounded-3 border bg-s1 shadow-[0_1px_0_var(--linea)] ${elegida ? 'border-acento ring-2 ring-acento/30' : 'border-linea'} ${desplazadas?.has(x.id) ? 'lz-levantada' : ''}`}
                style={{ left: x.x, top: x.y, width: x.ancho, height: x.alto, ['--tono' as string]: tono(x.color) ?? 'transparent' }}
                onPointerDown={(e) => alPulsarPieza(e, x0)}
                onDoubleClick={(e) => { e.stopPropagation(); actuar({ tipo: 'abrir', id: x.id }) }}>
                {x.color && <span aria-hidden className="absolute inset-y-2 left-0 w-[3px] rounded-full" style={{ background: tono(x.color) }} />}
                {lejos ? <Lejos x={x} /> : editando === x.id ? <Editor x={x} actuar={actuar} salir={() => setEditando(null)} /> : <Contenido x={x} tarea={t} />}
                {!lejos && editando !== x.id && (['top', 'right', 'bottom', 'left'] as const).map((lado) => (
                  <span key={lado} role="button" aria-label="Arrastra para unir con otra pieza" onPointerDown={(e) => alPulsarAsa(e, x0)}
                    className={`lz-asa absolute size-3 rounded-full border-2 border-acento bg-fondo opacity-0 group-hover:opacity-100 ${elegida ? 'opacity-100' : ''}`}
                    style={ASA[lado]} />))}
              </div>)
          })}
          {arrastre?.tipo === 'marco' && (() => {
            const x0 = Math.min(arrastre.a.x, arrastre.b.x), y0 = Math.min(arrastre.a.y, arrastre.b.y)
            return <div className="absolute rounded-2 border border-acento bg-acento/10" style={{ left: x0, top: y0, width: Math.abs(arrastre.b.x - arrastre.a.x), height: Math.abs(arrastre.b.y - arrastre.a.y) }} />
          })()}
        </div>
      </div>

      {vacio && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center p-6 text-center">
          <div className="max-w-[440px]">
            <p className="font-display text-[28px] leading-tight">Un sitio para pensar sin bordes.</p>
            <p className="mt-3 text-texto-2">Doble clic para escribir una nota. Arrastra desde el borde de una pieza hasta otra para unirlas; si la unión lleva una orden, Esme la convierte en trabajo.</p>
          </div>
        </div>)}

      {/* lo que Esme ve, para que decidas tú */}
      {sugeridas.length > 0 && !conSel && (
        <aside aria-label="Conexiones que sugiere Esme" className="lz-aparece absolute right-4 top-4 w-[300px] max-w-[calc(100%-32px)] rounded-3 border border-linea bg-s1 p-3 shadow-flotante">
          <p className="text-[12px] font-medium uppercase tracking-[0.08em] text-texto-3">Esme ve una relación</p>
          <ul className="mt-2 flex flex-col gap-2">
            {sugeridas.map((s) => (
              <li key={`${s.desde}|${s.hasta}`} className="rounded-2 border border-linea bg-fondo p-2.5">
                <p className="text-[13px]">{s.motivo}.</p>
                <p className="mt-0.5 truncate text-[12px] text-texto-3">{resumen(porId.get(s.desde))} → {resumen(porId.get(s.hasta))}</p>
                <div className="mt-2 flex gap-2">
                  <button type="button" className="rounded-full bg-acento px-3 py-1 text-[12px] font-medium text-sobre-acento" onClick={() => actuar({ tipo: 'conectar', desde: s.desde, hasta: s.hasta, etiqueta: 'relacionado' })}>Unir</button>
                  <button type="button" className="rounded-full border border-linea px-3 py-1 text-[12px] text-texto-2" onClick={() => actuar({ tipo: 'rechazar-sugerencia', desde: s.desde, hasta: s.hasta })}>No</button>
                </div>
              </li>))}
          </ul>
        </aside>)}

      {conSel && <Inspector c={conSel} actuar={actuar} tarea={tareaDe(conSel.tareaId)} cerrar={() => setSel({ piezas: [] })} onAbrirTarea={p.onAbrirTarea} />}

      {/* la barra */}
      <div className="absolute bottom-4 left-1/2 flex max-w-[calc(100%-24px)] -translate-x-1/2 items-center gap-1 overflow-x-auto rounded-full border border-linea bg-s1 p-1 shadow-flotante" data-desliza>
        {([['nota', 'Nota'], ['enlace', 'Enlace'], ['documento', 'Documento'], ['tarea', 'Tarea']] as const).map(([t, n]) => (
          <BotonBarra key={t} onClick={() => crear(t)}>{n}</BotonBarra>))}
        <BotonBarra disabled={!sel.piezas.length} onClick={() => actuar({ tipo: 'agrupar', ids: sel.piezas, titulo: 'Grupo' })} title="Agrupar (Ctrl+G)">Agrupar</BotonBarra>
        <span aria-hidden className="mx-1 h-5 w-px bg-linea" />
        <BotonBarra onClick={() => setCam((c) => zoomEn(c, { x: vista.ancho / 2, y: vista.alto / 2 }, 1 / 1.25))} aria-label="Alejar">−</BotonBarra>
        <button type="button" className="min-w-[52px] rounded-full px-2 py-1.5 font-mono text-[12px] text-texto-2" onClick={() => actuar({ tipo: 'encuadrar' })} title="Ver todo (Mayús+1)">{Math.round(cam.zoom * 100)} %</button>
        <BotonBarra onClick={() => setCam((c) => zoomEn(c, { x: vista.ancho / 2, y: vista.alto / 2 }, 1.25))} aria-label="Acercar">+</BotonBarra>
        <span aria-hidden className="mx-1 h-5 w-px bg-linea" />
        <BotonBarra disabled={!h.pasado.length} onClick={() => actuar({ tipo: 'deshacer' })} aria-label="Deshacer (Ctrl+Z)">↶</BotonBarra>
        <BotonBarra disabled={!h.futuro.length} onClick={() => actuar({ tipo: 'rehacer' })} aria-label="Rehacer (Ctrl+Mayús+Z)">↷</BotonBarra>
        <span aria-hidden className="mx-1 h-5 w-px bg-linea" />
        <BotonBarra onClick={() => exportar()} title="Guardar tal cual como JSON Canvas (se abre en Obsidian)">Exportar</BotonBarra>
        <BotonBarra onClick={comoPlantilla} title="Exportar como pizarra de partida de un espacio (revisa antes los enlaces)">Como espacio</BotonBarra>
        <label className="cursor-pointer whitespace-nowrap rounded-full px-3 py-1.5 text-[13px] text-texto-2 hover:bg-s2">Abrir
          <input type="file" accept=".canvas,application/json" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) importar(f); e.target.value = '' }} />
        </label>
      </div>

      {revisando && (
        <div role="dialog" aria-modal="true" aria-labelledby="lz-revisar" className="absolute inset-0 z-20 grid place-items-center bg-fondo/70 p-4" onKeyDown={(e) => { if (e.key === 'Escape') setRevisando(false) }}>
          <div className="lz-aparece flex w-[520px] max-w-full flex-col gap-3 rounded-4 border border-linea bg-s1 p-5 shadow-flotante">
            <p id="lz-revisar" className="font-display text-[22px] leading-tight">{dudosos.length ? 'Antes de hacerlo plantilla, mira estos enlaces' : 'Los enlaces ya están bien'}</p>
            <p className="text-[13px] text-texto-2">Quien instale el espacio solo podrá abrir enlaces https de internet. Tu pizarra no cambia hasta que elijas.</p>
            <ul className="flex max-h-[50vh] flex-col gap-2 overflow-auto">
              {dudosos.map((d) => (
                <li key={d.pieza} className="rounded-3 border border-linea bg-fondo p-3">
                  <p className="truncate font-mono text-[12px]">{d.url}</p>
                  <p className="mt-1 text-[13px] text-texto-2">{d.motivo[0].toUpperCase() + d.motivo.slice(1)}.</p>
                  <div className="mt-2 flex gap-2">
                    {d.https && <button type="button" className="rounded-full bg-acento px-3 py-1 text-[12px] font-medium text-sobre-acento" onClick={() => actuar({ tipo: 'editar', id: d.pieza, cambios: { url: d.https } })}>Pasar a https</button>}
                    <button type="button" className="rounded-full border border-linea px-3 py-1 text-[12px] text-texto-2" onClick={() => actuar({ tipo: 'borrar', ids: [d.pieza] })}>Quitar el enlace</button>
                  </div>
                </li>))}
            </ul>
            <div className="flex justify-end gap-2">
              <button type="button" className="rounded-full border border-linea px-3.5 py-1.5 text-[13px] text-texto-2" onClick={() => setRevisando(false)}>Ahora no</button>
              <button type="button" disabled={dudosos.length > 0} className="rounded-full bg-acento px-3.5 py-1.5 text-[13px] font-medium text-sobre-acento disabled:opacity-40"
                onClick={() => { exportar('lienzo-de-partida.canvas'); setRevisando(false); setAviso('Exportada como pizarra de partida.') }}>Exportar como espacio</button>
            </div>
          </div>
        </div>)}

      {aviso && <p role="status" className="lz-aparece absolute left-1/2 top-4 -translate-x-1/2 rounded-full border border-linea bg-s1 px-4 py-1.5 text-[13px] shadow-flotante">{aviso}</p>}
    </div>
  )
}

const ASA: Record<'top' | 'right' | 'bottom' | 'left', React.CSSProperties> = {
  top: { left: '50%', top: -6, marginLeft: -6 }, right: { right: -6, top: '50%', marginTop: -6 },
  bottom: { left: '50%', bottom: -6, marginLeft: -6 }, left: { left: -6, top: '50%', marginTop: -6 },
}
const resumen = (x?: Pieza) => (x ? (x.texto ?? x.titulo ?? x.ruta ?? x.url ?? '').split('\n')[0].slice(0, 40) || 'sin título' : '')
const host = (u: string) => { try { return new URL(u).host.replace(/^www\./, '') } catch { return u } }

function BotonBarra({ children, ...b }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...b} className="whitespace-nowrap rounded-full px-3 py-1.5 text-[13px] text-texto hover:bg-s2 disabled:text-texto-3 disabled:hover:bg-transparent">{children}</button>
}

function Lejos({ x }: { x: Pieza }) {
  return <p className="truncate px-4 pt-3 font-display text-[28px] text-texto-2">{resumen(x)}</p>
}

function Contenido({ x, tarea }: { x: Pieza; tarea?: TareaTaller }) {
  if (x.tipo === 'nota') return x.texto
    ? <p className="h-full overflow-hidden whitespace-pre-wrap break-words px-4 py-3 text-[14px] leading-[21px]">{x.texto}</p>
    : <p className="px-4 py-3 text-[14px] text-texto-3">Nota vacía</p>
  if (x.tipo === 'enlace') return (
    <div className="flex h-full flex-col justify-center gap-1 px-4">
      <span className="text-[12px] uppercase tracking-[0.08em] text-texto-3">Enlace</span>
      <span className="truncate font-display text-[19px]">{x.url ? host(x.url) : 'Sin dirección'}</span>
      {x.url && <span className="truncate font-mono text-[11px] text-texto-3">{x.url}</span>}
    </div>)
  if (x.tipo === 'documento' || x.tipo === 'imagen') {
    const ruta = x.ruta ?? '', nombre = ruta.split(/[\\/]/).pop() || 'Sin fichero', web = /^(https?:|data:image\/)/.test(ruta)
    if (x.tipo === 'imagen' && web) return <img src={ruta} alt={nombre} draggable={false} className="h-full w-full rounded-3 object-cover" />
    return (
      <div className="flex h-full items-center gap-3 px-4">
        <span aria-hidden className="grid h-11 w-9 shrink-0 place-items-center rounded-[4px] border border-linea-fuerte bg-fondo font-mono text-[9px] uppercase text-texto-3">{nombre.split('.').pop()?.slice(0, 4)}</span>
        <span className="min-w-0">
          <span className="block truncate text-[14px] font-medium">{nombre}</span>
          <span className="block truncate font-mono text-[11px] text-texto-3">{ruta.slice(0, -nombre.length) || (x.tipo === 'imagen' ? 'Imagen' : 'Documento')}</span>
        </span>
      </div>)
  }
  const est = tarea ? ESTADO[tarea.estado] : undefined
  return (
    <div className="flex h-full flex-col justify-center gap-1.5 px-4">
      <span className="flex items-center gap-1.5 text-[12px]" style={{ color: est?.color ?? 'var(--texto-3)' }}>
        <span aria-hidden className={`size-2 rounded-full ${est?.vivo ? 'lz-respira' : ''}`} style={{ background: est?.color ?? 'var(--texto-3)' }} />
        {est ? `${est.nombre} · ${nombreIA(tarea!)}` : 'Tarea por empezar'}
      </span>
      <span className="line-clamp-2 text-[14px] font-medium">{tarea?.titulo ?? x.texto ?? 'Sin título'}</span>
    </div>)
}

function Editor({ x, actuar, salir }: { x: Pieza; actuar(a: Accion): void; salir(): void }) {
  const campo = x.tipo === 'enlace' ? 'url' : x.tipo === 'documento' || x.tipo === 'imagen' ? 'ruta' : 'texto'
  const ph = campo === 'url' ? 'https://…' : campo === 'ruta' ? 'carpeta/fichero.pdf' : x.tipo === 'tarea' ? 'Qué hay que hacer' : 'Escribe…'
  const guardar = (v: string) => { actuar({ tipo: 'editar', id: x.id, cambios: { [campo]: v } }); salir() }
  const comun = { autoFocus: true, defaultValue: (x[campo] as string | undefined) ?? '', placeholder: ph, 'aria-label': ph, maxLength: campo === 'texto' ? TOPES.texto : 2048,
    onPointerDown: (e: React.PointerEvent) => e.stopPropagation(), onBlur: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => guardar(e.target.value) }
  return campo === 'texto'
    ? <textarea {...comun} className="h-full w-full resize-none rounded-3 bg-transparent px-4 py-3 text-[14px] leading-[21px] outline-none"
        onKeyDown={(e) => { if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) (e.target as HTMLTextAreaElement).blur() }} />
    : <input {...comun} className="m-3 w-[calc(100%-24px)] rounded-2 border border-acento bg-fondo px-2 py-1.5 font-mono text-[12px] outline-none"
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') (e.target as HTMLInputElement).blur() }} />
}

function Inspector({ c, actuar, tarea, cerrar, onAbrirTarea }: { c: Conexion; actuar(a: Accion): void; tarea?: TareaTaller; cerrar(): void; onAbrirTarea?(id: string): void }) {
  const [orden, setOrden] = useState(c.orden ?? '')
  useEffect(() => setOrden(c.orden ?? ''), [c.id, c.orden])
  const est = tarea ? ESTADO[tarea.estado] : undefined
  return (
    <aside aria-label="La conexión elegida" className="lz-aparece absolute right-4 top-4 flex w-[320px] max-w-[calc(100%-32px)] flex-col gap-3 rounded-3 border border-linea bg-s1 p-4 shadow-flotante"
      onKeyDown={(e) => { if (e.key === 'Escape') cerrar() }}>
      <div className="flex items-center justify-between">
        <p className="text-[12px] font-medium uppercase tracking-[0.08em] text-texto-3">{c.tipo === 'flujo' ? 'Flujo' : 'Conexión'}</p>
        <button type="button" className="text-[13px] text-texto-3 hover:text-texto" onClick={cerrar} aria-label="Cerrar">✕</button>
      </div>
      <label className="flex flex-col gap-1 text-[13px] text-texto-2">Etiqueta
        <input key={c.id} defaultValue={c.etiqueta ?? ''} maxLength={TOPES.etiqueta} placeholder="causa, prueba de, contradice…" className="rounded-2 border border-linea bg-fondo px-2.5 py-1.5 text-[14px] text-texto outline-none focus:border-acento"
          onBlur={(e) => { if (e.target.value.trim() !== (c.etiqueta ?? '')) actuar({ tipo: 'etiquetar', conexion: c.id, etiqueta: e.target.value }) }}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
      </label>
      <label className="flex flex-col gap-1 text-[13px] text-texto-2">Orden de Esme <span className="text-[12px] text-texto-3">Si la escribes, la unión es un flujo: Esme hace esto con lo que entra.</span>
        <textarea value={orden} onChange={(e) => setOrden(e.target.value)} rows={3} maxLength={TOPE_ORDEN} placeholder="Resúmelo en tres frases · Busca jurisprudencia que lo rebata"
          className="resize-none rounded-2 border border-linea bg-fondo px-2.5 py-1.5 text-[14px] text-texto outline-none focus:border-acento"
          onBlur={() => { if (orden.trim() !== (c.orden ?? '')) actuar({ tipo: 'ordenar', conexion: c.id, orden }) }} />
      </label>
      {est && (
        <button type="button" className="flex items-center gap-2 text-left text-[13px]" style={{ color: est.color }} onClick={() => tarea && onAbrirTarea?.(tarea.id)}>
          <span aria-hidden className={`size-2 rounded-full ${est.vivo ? 'lz-respira' : ''}`} style={{ background: est.color }} />{est.nombre} · {nombreIA(tarea!)} — abrir
        </button>)}
      <div className="flex gap-2">
        <button type="button" disabled={!orden.trim()} className="rounded-full bg-acento px-3.5 py-1.5 text-[13px] font-medium text-sobre-acento disabled:opacity-40"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => { if (orden.trim() !== (c.orden ?? '')) actuar({ tipo: 'ordenar', conexion: c.id, orden }); actuar({ tipo: 'ejecutar', conexion: c.id }) }}>
          {c.tareaId ? 'Volver a hacerlo' : 'Hacerlo ahora'}
        </button>
        <button type="button" className="rounded-full border border-linea px-3.5 py-1.5 text-[13px] text-texto-2" onClick={() => actuar({ tipo: 'desconectar', id: c.id })}>Quitar</button>
      </div>
    </aside>)
}

// El movimiento del Lienzo, todo en un sitio. Nada corre en reposo: cada animación nace de un acto (conectar, aparecer)
// o de una tarea que trabaja, y se apaga con «menos movimiento».
const CSS = `
.lz-fondo { background-image: radial-gradient(circle at 1px 1px, color-mix(in oklab, var(--texto) 14%, transparent) 1px, transparent 0) }
.lz-grupo { background: color-mix(in oklab, var(--tono) 7%, transparent) }
.lz-pieza { transition: box-shadow .18s, transform .18s }
.lz-levantada { transform: translateY(-2px); box-shadow: var(--sombra-flotante) }
.lz-traza { stroke-dasharray: 1; stroke-dashoffset: 1; animation: lz-traza .55s cubic-bezier(.2,.8,.2,1) forwards }
@keyframes lz-traza { to { stroke-dashoffset: 0 } }
.lz-luz { stroke-dasharray: .08 .92; animation: lz-luz 1.6s linear infinite; filter: drop-shadow(0 0 4px var(--acento)) }
@keyframes lz-luz { from { stroke-dashoffset: 1 } to { stroke-dashoffset: 0 } }
.lz-respira { animation: lz-respira 1.8s ease-in-out infinite }
@keyframes lz-respira { 50% { opacity: .35 } }
.lz-aparece { animation: lz-aparece .24s ease-out }
@keyframes lz-aparece { from { opacity: 0; transform: translateY(4px) } }
.lz-asa { transition: opacity .12s; cursor: crosshair }
@media (prefers-reduced-motion: reduce) { .lz-traza, .lz-luz, .lz-respira, .lz-aparece { animation: none; stroke-dashoffset: 0 } .lz-luz { display: none } .lz-pieza { transition: none } }
`
