// esme — La Ventana (docs/superpowers/specs/2026-10-12-la-ventana.md): la ventana entera es tu mente, una sola red viva de
// fondo. Encima, la portada (el cartucho y la pregunta) y la leyenda, que es la navegación. Cada lugar es una hoja que nace
// desde su sitio en la leyenda y se pliega al cerrarla; se monta una vez y queda viva (conversación y terminales siguen).
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Toaster, toast } from 'sonner'
import { faro } from './lib/faro'
import { AnimatedToastStack, type AnimatedToast } from './ui/motion/animated-toast-stack'
import { BrainClient, type Atlas as AtlasData, type MindEvent } from './lib/brain'
import { bridge, type BrainInfo, type EstadoMente, type ResultadoEncargo } from './lib/bridge'
import { nombreDeCarpeta, useCarpetaDeTrabajo } from './lib/carpeta-de-trabajo'
import { cn } from './lib/cn'
import { FirmaMente } from './marca/SelloVista'
import { firmaDe } from './marca/sello'
import type { Hueco, Recordado, RedHandle } from './memoria/RedNeuronal'
import { AvisoFallos } from './paginas/InformeFallos'
import type { EstiloId, Gustos } from './tinta/estilo-propio'
import { deshacer, historialDe, rehacer, vestir, type Historial } from './tinta/historial'
import { PIEL_BASE, validarPiel, type Piel } from './tinta/piel'
import { vestirApp } from './tinta/vestir'
import type { EventoMente } from './paginas/PortadaVista'
import { panoramaDe } from './paginas/panorama'
import { notaTaller } from './paginas/portada'
import { avisosDe } from './taller/avisos'
import { archivable } from './taller/vista'
import { useTaller } from './taller/useTaller'
import { HojasVivas } from './shell/HojasVivas'
import type { TareaTaller } from './lib/bridge'
import { BarraSuperior } from './shell/BarraSuperior'
import { Paleta } from './shell/Paleta'
import { useHalos } from './shell/usar-halos'
import { OficioApp } from './v1/OficioApp'
import { usePorAclarar } from './casa/use-por-aclarar'
import type { PedidoDeCaja, PlanDeCaja, ResultadoPrograma } from './v1/Conversar'
import { ordenDeAgenda } from './v1/programar-caja'
import { avisoDeEsfuerzo, celdasDeFuturos, celdasDePlan, preciosDeNiveles, type PreciosDeNiveles } from './v1/plan-en-vivo'
import type { EleccionEsfuerzo } from '../main/esfuerzo/niveles'
import { FUTUROS_MAXIMO, type Esfuerzo } from '../main/taller/esfuerzo'
import { PuertaCuenta } from './shell/PuertaCuenta'
import { abrirLienzo, textoDeLienzo, textoDeRechazadas } from './v1/lienzo/almacen'
import { aplicar as aplicarLienzo, type Intencion } from './v1/lienzo/modelo'
import { AvisosProyectos } from './proyectos/AvisosProyectos'
import { proyectos as apiProyectos } from './proyectos/api'
import { useAvisosProyectos } from './proyectos/usar-proyecto'
import { asuntosDe } from './v1/asuntos'
import { EVENTO_INTERFAZ, guardarActiva, guardarCapa, leerCapa, leerInterfaz, leerPlantillaCruda, leerSnap, pedirIr, plantillaEnsayo, ensayarPlantilla } from './v1/interfaz'
import { conCapa, leerCaracter, pielDelOficio } from './v1/caracter-oficio'
import { componer, type CapaPlantilla } from './v1/taller-plantilla'
import { destinoEnOficio, lugaresEnOficio } from './v1/ir-oficio'
import { promptPropuesta } from './v1/plantilla-propuesta'
import { leerPlantillaGuardada, PLANTILLAS_CASA, resolverPlantilla } from './v1/plantillas-casa'
import { leerOficio } from './v1/oficio'
import { Hoja, type Origen } from './shell/Hoja'
import { marcoDe } from './shell/marcos'
import { callar, paraDecir, reproducir } from './lib/voz'
import { Escena } from './shell/Escena'
import { AlPulsar } from './tinta/PiezasVivas'
import { encenderLuz } from './shell/Luz'
import { ponerModoSonido, sonar } from './tinta/sonido'
import { MovimientoPiel } from './tinta/movimiento'
import { MotionConfig } from 'motion/react'
import { Leyenda, type NotaLugar } from './shell/Leyenda'
import { AJUSTES, SECCIONES, nombreDe, type SeccionId } from './shell/secciones'
import { cifra } from './lib/cifras'
import { MENTE } from './lib/estado-mente'
import { useLaboratorio } from './v1/funciones-lab'
import { useAvisosDeNoche } from './paginas/DeNoche'

// Lo que no hace falta para pintar Inicio viaja en su propio trozo y se carga al abrirlo: las páginas de Oficio y todo lo
// que solo monta la interfaz clásica (la red de la memoria, el fondo con shaders, la portada). Antes iba todo en el
// trozo de entrada. `arranque.test.ts` vigila que nadie lo vuelva a importar de golpe, y `scripts/reposo.mjs` lo mide.
const PAGINAS = {
  Ajustes: () => import('./paginas/Ajustes').then((m) => ({ default: m.Ajustes })),
  Tienda: () => import('./paginas/TiendaVista').then((m) => ({ default: m.Tienda })),
  Taller: () => import('./paginas/Taller').then((m) => ({ default: m.Taller })),
  Proyectos: () => import('./proyectos/Proyectos').then((m) => ({ default: m.Proyectos })),
  MemoryPanel: () => import('./panels/MemoryPanel').then((m) => ({ default: m.MemoryPanel })),
  LienzoDeOficio: () => import('./v1/lienzo/LienzoDeOficio').then((m) => ({ default: m.LienzoDeOficio })),
}
const Ajustes = lazy(PAGINAS.Ajustes), Tienda = lazy(PAGINAS.Tienda), Taller = lazy(PAGINAS.Taller), Proyectos = lazy(PAGINAS.Proyectos)
const MemoryPanel = lazy(PAGINAS.MemoryPanel), LienzoDeOficio = lazy(PAGINAS.LienzoDeOficio)
const Uso = lazy(() => import('./paginas/Uso').then((m) => ({ default: m.Uso })))
const ChatPanel = lazy(() => import('./panels/ChatPanel').then((m) => ({ default: m.ChatPanel })))
const RedNeuronal = lazy(() => import('./memoria/RedNeuronal').then((m) => ({ default: m.RedNeuronal })))
const FondoVivo = lazy(() => import('./shell/FondoVivo').then((m) => ({ default: m.FondoVivo })))
const Mando = lazy(() => import('./paginas/MandoVista').then((m) => ({ default: m.Mando })))
const Portada = lazy(() => import('./paginas/PortadaVista').then((m) => ({ default: m.Portada })))
/** Las páginas de Oficio se piden en cuanto el puntero entra en la navegación: al pulsar ya están, sin un fotograma en blanco. */
let pedidas = false
const pedirPaginas = () => { if (pedidas) return; pedidas = true; for (const pedir of Object.values(PAGINAS)) void pedir().catch(() => { pedidas = false }) }

const cargar = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(`esme:${k}`); return v === null ? d : (JSON.parse(v) as T) } catch { return d } }
const guardar = (k: string, v: unknown) => { try { localStorage.setItem(`esme:${k}`, JSON.stringify(v)) } catch { /* sin almacenamiento */ } }

export function App() {
  useAvisosDeNoche()
  const [seccion, setSeccion] = useState<SeccionId>(() => cargar('seccion', 'inicio'))
  const [visitadas, setVisitadas] = useState<Set<SeccionId>>(() => new Set([cargar<SeccionId>('seccion', 'inicio')]))
  const [tema, setTema] = useState<'noche' | 'dia'>(() => cargar('tema', 'noche'))
  // La piel (docs/superpowers/specs/2026-10-17-pieles.md) con su historial; quien ya tenía un estilo elegido lo conserva.
  const [historial, setHistorial] = useState<Historial>(() => {
    const guardado = cargar<Historial | null>('pieles', null), ok = guardado && validarPiel(guardado.actual)
    const sanas = (l: unknown) => (Array.isArray(l) ? l : []).flatMap((x) => { const r = validarPiel(x); return r.ok ? [r.piel] : [] })
    if (guardado && ok && ok.ok) return { actual: ok.piel, pasado: sanas(guardado.pasado), futuro: sanas(guardado.futuro) }
    // sin piel ni estilo guardados (la primera vez), la de casa tal cual: un estilo por defecto le taparía sus colores
    const estilo = cargar<EstiloId | null>('estilo', null), gustos = cargar<Gustos>('gustos', { tono: 165, papel: 30, fuerza: 70 })
    if (estilo === null) return historialDe(PIEL_BASE)
    return historialDe({ ...PIEL_BASE, nombre: estilo === 'propio' ? 'Mi estilo' : PIEL_BASE.nombre,
      color: estilo === 'propio' ? { tipo: 'gustos', gustos } : { tipo: 'estilo', estilo } })
  })
  // qué interfaz (Oficio, la de la v1, o la clásica) y qué plantilla monta el oficio; cambian desde cualquier sitio
  const [interfaz, setInterfaz] = useState(leerInterfaz)
  // el id activo: un ensayo de la Tienda («Probar») manda; si no, el guardado. Se resuelve contra casa + el almacén local.
  const [plantillaId, setPlantillaId] = useState(() => plantillaEnsayo() ?? leerPlantillaCruda())
  const [capaVersion, setCapaVersion] = useState(0)
  const [locales, setLocales] = useState<import('./v1/plantillas-casa').PlantillaCasa[]>([])
  const recargarLocales = useCallback(() => {
    void bridge.plantilla.lista().then((r) => {
      if (!r.ok) return
      setLocales(r.lista.map((x) => leerPlantillaGuardada(x.plantilla, { oficio: leerOficio, caracter: leerCaracter })).filter((p): p is import('./v1/plantillas-casa').PlantillaCasa => !!p))
    })
  }, [])
  useEffect(() => { recargarLocales() }, [recargarLocales])
  // Si Esme acaba de actualizarse sola, se cuenta una vez, sin interrumpir (actualizar/sola.ts).
  useEffect(() => {
    void faro.actualizar.hecha().then((h) => {
      if (!h) return
      const primera = h.notas.split('\n').map((l) => l.replace(/^[\s#*-]+/, '').trim()).find(Boolean)
      toast.success(`Esme se actualizó a la ${h.a}`, { description: primera ?? `Venías de la ${h.de}.`, duration: 8000 })
    })
  }, [])
  useEffect(() => {
    const f = () => { setInterfaz(leerInterfaz()); setPlantillaId(plantillaEnsayo() ?? leerPlantillaCruda()); setCapaVersion((n) => n + 1); recargarLocales() }
    addEventListener(EVENTO_INTERFAZ, f); return () => removeEventListener(EVENTO_INTERFAZ, f)
  }, [recargarLocales])
  // casa + lo que tienes instalado (lo local tapa a una de casa con el mismo id); el oficio activo se resuelve de aquí
  const todasLasPlantillas = useMemo(() => {
    const ids = new Set(locales.map((p) => p.id))
    return [...PLANTILLAS_CASA.filter((p) => !ids.has(p.id)), ...locales]
  }, [locales])
  // el oficio viste la piel (letra, densidad, movimiento); encima, la capa del usuario (spec v1 §3b). El color sigue siendo tuyo.
  const snap = useMemo(() => leerPlantillaGuardada(leerSnap(), { oficio: leerOficio, caracter: leerCaracter }), [plantillaId, capaVersion])
  const plantillaOficio = resolverPlantilla(plantillaId, PLANTILLAS_CASA, locales, snap)
  const capaPlantilla = useMemo(() => leerCapa(plantillaId), [plantillaId, capaVersion])
  const caracterOficio = useMemo(() => conCapa(plantillaOficio.caracter, capaPlantilla.caracter ?? {}), [plantillaOficio, capaPlantilla])
  // un ensayo (mientras arrastras un deslizador) se ve en vivo pero no entra en el historial hasta que sueltas
  const [ensayo, setEnsayo] = useState<Piel | null>(null)
  const piel = ensayo ?? historial.actual
  // el oficio viste la piel (letra, densidad, movimiento); el color sigue siendo el tuyo
  const pielVestida = interfaz === 'oficio' ? pielDelOficio(piel, caracterOficio) : piel
  // el Taller de la plantilla: proponer con un turno real de Esme, y guardar una plantilla local y cambiar a ella
  const yoDeLaPlantilla = 'yo'
  const proponerPlantilla = useCallback(async (descripcion: string): Promise<string> => {
    const r = await bridge.plantilla.proponer(promptPropuesta(descripcion))
    if (!r.ok) throw new Error(r.error)
    return r.texto
  }, [])
  // El consejo de modelos: /consejo lanza la pregunta a varios motores (tareas reales), la síntesis la escribe Esme con el
  // mismo seam que «crear hablando», y «Dejar en el Lienzo» añade el grupo de notas al .canvas de la plantilla activa.
  const consejoDeModelos = useCallback(async (pregunta: string) => {
    const r = await bridge.taller.consejoPregunta(pregunta, null, 3)
    return r.ok ? { ok: true as const, posturas: r.posturas } : { ok: false as const, error: r.error }
  }, [])
  // La síntesis del consejo: primero tu suscripción (Claude Code, decidido el 8-nov); si no se puede, un modelo de tus claves
  const sintesisConsejo = useCallback(async (prompt: string): Promise<string> => {
    const s = await bridge.taller.sintesisConsejo(prompt)
    if (s.ok) return s.texto
    const r = await bridge.plantilla.proponer(prompt)
    if (!r.ok) throw new Error(`${s.error} ${r.error}`)
    return r.texto
  }, [])
  const consejoALienzo = useCallback(async (intenciones: Intencion[]) => {
    const r = await bridge.lienzo.leer(plantillaId)
    const { lienzo } = abrirLienzo(r.ok ? r.canvas : null, r.ok ? r.rechazadas : null)
    let n = 0; const sello = Date.now().toString(36); const nuevoId = () => `cx${sello}${n++}`
    let l = lienzo
    for (const i of intenciones) l = aplicarLienzo(l, i, nuevoId).lienzo
    await bridge.lienzo.guardar(plantillaId, textoDeLienzo(l), textoDeRechazadas(l))
  }, [plantillaId])
  const usarPlantillaLocal = useCallback((local: import('./v1/plantillas-casa').PlantillaCasa) => {
    void bridge.plantilla.guardar(local.id, local).then((r) => {
      if (!r.ok) { toast.error(r.error); return }
      recargarLocales(); guardarActiva(local); setPlantillaId(local.id); setCapaVersion((n) => n + 1)
      toast(`«${local.name}» es tuya. Cámbiala en «Personalizar este espacio».`)
    })
  }, [])
  const pieles = {
    actual: piel, puedeDeshacer: historial.pasado.length > 0, puedeRehacer: historial.futuro.length > 0,
    ensayar: (p: Piel) => setEnsayo(p),
    vestir: (p: Piel) => { setEnsayo(null); setHistorial((h) => (JSON.stringify(h.actual) === JSON.stringify(p) ? h : vestir(h, p))) },
    deshacer: () => { setEnsayo(null); setHistorial(deshacer) }, rehacer: () => { setEnsayo(null); setHistorial(rehacer) },
  }
  const [paleta, setPaleta] = useState(false)
  const [brain, setBrain] = useState<BrainClient | null>(null)
  const [recuerdos, setRecuerdos] = useState<number | null>(null)
  const [atlas, setAtlas] = useState<AtlasData | null>(null)
  const firma = useMemo(() => firmaDe(atlas), [atlas])   // tu sello nace de tu mente
  const [eventos, setEventos] = useState<EventoMente[]>([])
  const [memoriaUsada, setMemoriaUsada] = useState(0)
  const [recordando, setRecordando] = useState(false)
  const [preguntas, setPreguntas] = useState(0)
  const [pensando, setPensando] = useState(false)
  const tl = useTaller()
  // aplicar y deshacer sin salir de la conversación de Oficio: lo mismo que la revisión del Taller, con sus avisos
  const accionesConversacion = { aplicar: (id: string) => tl.aplicar(id, () => void tl.deshacer(id)), deshacer: tl.deshacer, exportar: tl.exportar, abrir: tl.abrir }
  const [focoTaller, setFocoTaller] = useState<{ id: string; n: number } | null>(null)
  // Proyectos: lo que te necesita de ellos va a «Hoy» de Oficio, y desde ahí se abre el proyecto
  const avisosProyectos = useAvisosProyectos(apiProyectos)
  // un hilo que te espera es una tarea con su permiso, y ese permiso ya sale en Hoy: no se repite en «De tus proyectos»
  const yaEnHoy = useMemo(() => new Set(asuntosDe(tl.tareas).filter((a) => a.estado === 'te-necesita').map((a) => a.id)), [tl.tareas])
  const [proyectoPedido, setProyectoPedido] = useState<{ id: string; n: number } | null>(null)
  const vistas = useRef(new Map<string, TareaTaller>())
  const seccionRef = useRef(seccion); seccionRef.current = seccion
  const [memoria, setMemoria] = useState(true)
  const [semilla, setSemilla] = useState<{ q: string; n: number; voz?: boolean }>({ q: '', n: 0 })
  const [enfocado, setEnfocado] = useState<string | null>(null)
  const redRef = useRef<RedHandle>(null)
  const [recordados, setRecordados] = useState<Recordado[]>([])
  const seqEvento = useRef(0)
  const recordandoT = useRef<ReturnType<typeof setTimeout>>(undefined)

  // Ir a un lugar: su hoja nace desde donde se pidió (o desde su sitio en la leyenda)
  const [origenes, setOrigenes] = useState<Partial<Record<SeccionId, Origen>>>({})
  const ir = useCallback((id: SeccionId, origen?: Origen) => {
    const el = origen ? null : document.querySelector(`[data-lugar="${id}"]`)?.getBoundingClientRect()
    const o = origen ?? (el ? { x: el.left + el.width / 2, y: el.top + el.height / 2 } : { x: 40, y: innerHeight - 40 })
    setOrigenes((v) => ({ ...v, [id]: o }))
    setSeccion(id); setVisitadas((v) => (v.has(id) ? v : new Set(v).add(id)))
  }, [])
  // a dónde llevan los atajos (Ctrl+,  Ctrl+1…7): en la clásica, la leyenda; en Oficio, su sección (se fija más abajo)
  const irAtajo = useRef<(id: SeccionId) => void>(ir)
  const [ancho, setAncho] = useState(() => innerWidth)
  useEffect(() => { const r = () => setAncho(innerWidth); addEventListener('resize', r); return () => removeEventListener('resize', r) }, [])
  // Motores locales que no responden (como Ollama): se dicen en la leyenda, no se presentan como listos
  const [callados, setCallados] = useState<string[]>([])
  useEffect(() => {
    void bridge.providers().then((ps) => { for (const p of ps.filter((x) => x.local)) void bridge.models(p.id).then((m) => { if (!m.length) setCallados((v) => [...v, p.label]) }).catch(() => setCallados((v) => [...v, p.label])) }).catch(() => {})
  }, [])
  useEffect(() => { guardar('seccion', seccion) }, [seccion])

  // Avisos del Taller: al Inicio siempre; fuera del Taller, también un aviso con «Ver»; sin foco en la ventana, notificación del sistema.
  const verTarea = useCallback((id: string) => { ir('taller'); setFocoTaller((f) => ({ id, n: (f?.n ?? 0) + 1 })) }, [ir])
  // La pila de avisos viva: lo que pasa en el equipo se apila abajo a la derecha y se va sola. Es el canal de
  // «está pasando algo ahora» (una tarea terminó, un agente pide permiso, algo falló), distinto del toast de sonner,
  // que es para lo que tú acabas de hacer.
  const [pila, setPila] = useState<AnimatedToast[]>([])
  const avisar = useCallback((t: Omit<AnimatedToast, 'id' | 'createdAt'>) => {
    const id = `pila-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    setPila((v) => [...v, { ...t, id, createdAt: Date.now() }].slice(-5))
    window.setTimeout(() => setPila((v) => v.filter((x) => x.id !== id)), t.duration ?? 5200)
  }, [])
  useEffect(() => {
    for (const t of tl.tareas) {
      const avisos = avisosDe(vistas.current.get(t.id), t)
      vistas.current.set(t.id, t)
      for (const a of avisos) {
        void sonar(a.tipo === 'lista' ? 'listo' : a.tipo === 'error' ? 'error' : 'aviso')
        setEventos((v) => [{ id: ++seqEvento.current, ts: Date.now(), tipo: `taller-${a.tipo}` as const, texto: a.texto, detalle: a.detalle, onVer: () => verTarea(a.id) }, ...v].slice(0, 40))
        if (seccionRef.current !== 'taller') {
          avisar({
            title: a.texto,
            description: a.detalle,
            status: a.tipo === 'error' ? 'error' : a.tipo === 'permiso' ? 'warning' : 'success',
            action: a.tipo === 'permiso' ? { label: 'Ver', onClick: () => verTarea(a.id) } : undefined,
          })
        }
        // los avisos del sistema (fuera de la ventana) los da el proceso principal (main/fondo): así llegan con la ventana cerrada
      }
    }
  }, [tl.tareas, verTarea])
  useEffect(() => { document.documentElement.dataset.theme = tema; guardar('tema', tema) }, [tema])
  // La piel viste toda la app en vivo; el historial se guarda para deshacer también mañana.
  useEffect(() => { vestirApp(pielVestida, tema); guardar('pieles', historial) }, [pielVestida, tema, historial])
  // en escritorio, los botones de la ventana toman el color de la barra del tema activo
  useEffect(() => {
    const v = bridge.ventana(); if (!v) return
    document.documentElement.dataset.plataforma = v.plataforma
    // la barra del sistema exige un color real: la variable se resuelve en un sondeo y, si llega vacía
    // (los estilos aún no aterrizaron), se suelta el valor de reposo antes de que el main pise una mezcla cruda
    const resuelto = (variable: string, flotado: string) => {
      const sonda = document.documentElement.appendChild(document.createElement('div'))
      sonda.style.display = 'none'; sonda.style.background = variable
      const valor = getComputedStyle(sonda).backgroundColor
      sonda.remove()
      const manchas = valor && valor !== 'transparent' && !/^rgba\(0, 0, 0, 0\)/.test(valor)
      return manchas ? valor : flotado
    }
    v.colores({
      fondo: resuelto('var(--superficie-1)', '#0e1015'),
      simbolos: resuelto('var(--texto-2)', '#a3a9b4'),
    })
  }, [tema, piel])

  // atajos: Ctrl K paleta, Ctrl 1…7 secciones, Ctrl , ajustes
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return
      const t = e.key.toLowerCase()
      // la salida de emergencia: Ctrl+Mayús+0 vuelve a la piel de casa, por mal que haya quedado la actual (se puede deshacer)
      if (e.shiftKey && e.code === 'Digit0') { e.preventDefault(); setHistorial((h) => vestir(h, PIEL_BASE)); return }
      if (t === 'k') { e.preventDefault(); setPaleta(true) }
      else if (t === ',') { e.preventDefault(); irAtajo.current('ajustes') }
      else if (/^[1-7]$/.test(t)) { e.preventDefault(); irAtajo.current(SECCIONES[Number(t) - 1].id) }
    }
    // Esc pliega la hoja abierta y vuelve a tu mente (salvo si escribes, o en una terminal o un diálogo)
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || seccionRef.current === 'inicio' || document.querySelector('[role=dialog]')) return
      const el = e.target as HTMLElement | null
      if (el?.closest('input, textarea, select, [contenteditable=true], .xterm')) return
      ir('inicio')
    }
    addEventListener('keydown', esc)
    addEventListener('keydown', k); return () => { removeEventListener('keydown', k); removeEventListener('keydown', esc) }
  }, [ir])

  // el cerebro: conexión, reconexión y lo que hace en vivo
  const [estadoMente, setEstadoMente] = useState<EstadoMente>('conectando')
  const lab = useLaboratorio()  // «Funciones de laboratorio» (9-nov): el taller de la plantilla, entre otras, solo con él
  const conectar = useCallback((i: BrainInfo) => {
    setEstadoMente(i.estado)
    setBrain(i.estado === 'viva' ? new BrainClient() : null)
  }, [])
  const reconectar = useCallback(() => { void bridge.brainInfo().then(conectar) }, [conectar])
  useEffect(() => {
    void bridge.brainInfo().then(conectar)
    const off = bridge.onBrainChange(conectar)
    return off
  }, [conectar])
  // en la web, la mente se conecta a mano (Ajustes › Sistema): al conectarla, se pregunta de nuevo
  useEffect(() => {
    const alConectar = () => { void bridge.brainInfo().then(conectar) }
    addEventListener('esme:mente', alConectar)
    return () => removeEventListener('esme:mente', alConectar)
  }, [conectar])
  // ir a un sitio desde cualquier rincón (lib/ir.ts): p. ej., la bienvenida lleva a Ajustes › Cuenta
  useEffect(() => { const f = (e: Event) => { if ((e as CustomEvent<{ seccion?: string }>).detail?.seccion === 'ajustes') ir('ajustes') }; addEventListener('esme:ir', f); return () => removeEventListener('esme:ir', f) }, [ir])
  const [vueltaHechos, setVueltaHechos] = useState(0)
  const porAclarar = usePorAclarar(estadoMente === 'viva', vueltaHechos)
  const refrescar = useCallback(() => {
    if (!brain) return
    void brain.health().then((h) => setRecuerdos(h.memories)).catch(() => setRecuerdos(null))
    void brain.atlas().then(setAtlas).catch(() => {})
  }, [brain])
  useEffect(refrescar, [refrescar])
  useEffect(() => {
    if (!brain) return
    return brain.events((e: MindEvent) => {
      const nuevo = (tipo: EventoMente['tipo'], texto: string, detalle?: string) =>
        setEventos((v) => [{ id: ++seqEvento.current, ts: Date.now(), tipo, texto, detalle }, ...v].slice(0, 40))
      if (e.type === 'recall') { if (e.ids.length) { redRef.current?.encender(e.ids); setRecordando(true); clearTimeout(recordandoT.current); recordandoT.current = setTimeout(() => setRecordando(false), 2600); setRecordados((v) => [{ id: ++seqEvento.current, consulta: e.query.slice(0, 80), cuantos: e.ids.length }, ...v].slice(0, 10)); nuevo('recall', `Recordé ${e.ids.length} ${e.ids.length === 1 ? 'cosa' : 'cosas'} para «${e.query.slice(0, 60)}»`, e.who) } }
      if (e.type === 'remember') nuevo('remember', 'Guardé un recuerdo nuevo')
      if (e.type === 'forget') nuevo('forget', `Olvidé ${e.ids.length} ${e.ids.length === 1 ? 'recuerdo' : 'recuerdos'}`)
      if (e.type === 'ingest') nuevo('ingest', `Añadí ${e.added} recuerdos nuevos a tu memoria`)
      if (e.type === 'forget' || e.type === 'ingest' || e.type === 'remember') refrescar()
      // lo que choca en tu memoria (Inicio lo pone en «te necesita»): un choque nuevo, uno decidido o algo olvidado
      if (e.type === 'hechos' || e.type === 'forget' || (e.type === 'remember' && e.hecho === 'por-aclarar')) setVueltaHechos((v) => v + 1)
    })
  }, [brain, refrescar])

  // por voz, te quedas en el centro de mando: la respuesta sale como subtítulos y Esme la dice (la conversación trabaja detrás)
  const [vivo, setVivo] = useState<{ pregunta: string; texto: string; fin: boolean; sinPermiso?: { motor: string; id: string } } | null>(null)
  const [turnoVoz, setTurnoVoz] = useState(0)
  const preguntar = (q: string, voz = false) => {
    setSemilla((s) => ({ q, n: s.n + 1, voz })); setPreguntas((n) => n + 1)
    if (voz && piel.portada === 'mando') { setVisitadas((v) => (v.has('conversacion') ? v : new Set(v).add('conversacion'))); setVivo({ pregunta: q, texto: '', fin: false }) }
    else ir('conversacion')
  }
  // desde el lanzador (Ctrl+Mayús+Espacio): «Seguir en Esme» repite la pregunta en la conversación; «Abrir tu mente» va a Memoria
  const alLanzador = useRef<(x: { seccion?: string; pregunta?: string; tarea?: string }) => void>(() => {})
  // `tarea`: al pulsar un aviso de Esme (main/fondo), se abre esa tarea
  alLanzador.current = (x) => { if (x.tarea) verTarea(x.tarea); else if (x.pregunta) preguntar(x.pregunta); else if (x.seccion === 'memoria' || x.seccion === 'conversacion' || x.seccion === 'taller') ir(x.seccion) }
  useEffect(() => (window as unknown as { daimon?: { lanzador?: { onIr(f: (x: unknown) => void): () => void } } }).daimon?.lanzador?.onIr((x) => alLanzador.current(x as { seccion?: string; pregunta?: string; tarea?: string })), [])
  // la voz (lib/voz.ts): lo que dices se oye en el cerebro local; la respuesta a una pregunta hablada, Esme la dice
  const oir = async (pcm: Float32Array) => {
    if (!brain) { toast.error('Para oírte necesito tu memoria conectada.'); return }
    try { const t = (await brain.oir(pcm)).trim(); if (t) { toast(`Te oí: «${t}»`); preguntar(t, true) } else toast('No te entendí bien. ¿Me lo repites?') }
    catch { toast.error('No pude oírte: el oído no está disponible ahora mismo.') }
  }
  const panorama = useMemo(() => panoramaDe(atlas, tl.tareas), [atlas, tl.tareas])
  const hablar = (texto: string) => { if (brain) void brain.decir(paraDecir(texto)).then((wav) => reproducir(wav, () => setTurnoVoz((n) => n + 1))).catch(() => {}) }
  // una cita enfoca su recuerdo en tu mente sin salir de donde estás (la mente está siempre de fondo)
  const enfocarRecuerdo = (id: string) => { setEnfocado(id); redRef.current?.enfocar(id) }
  // encargar desde la paleta: el mismo camino que el lanzador (el agente que mejor ha trabajado, en una copia aislada)
  // La carpeta de trabajo (una para toda la app): lo que se encarga desde Oficio, la paleta o el Lienzo trabaja en una
  // copia aislada de ella; sin ella, en una carpeta nueva y vacía.
  const [carpetaTrabajo, setCarpetaTrabajo] = useCarpetaDeTrabajo()
  // memoizada: si se crea de nuevo en cada pintado, Oficio y su muesca se repintan con cada lote del streaming
  const carpetaOficio = useMemo(() => ({ ruta: carpetaTrabajo, elegir: () => { void bridge.taller.carpeta().then((c) => { if (c) setCarpetaTrabajo(c) }) }, nueva: () => setCarpetaTrabajo(null) }), [carpetaTrabajo])
  // `motor`: el proveedor elegido junto a la caja de Inicio. `callado`: la conversación se abre ahí mismo, así que el aviso
  // de «ya trabaja» sobra (los fallos sí se dicen, también en la propia caja).
  // `o`: el esfuerzo del dial y el plan que viste bajo la caja (si el encargo no cambió, se lanza ese mismo plan).
  const encargar = async (t: string, etiquetas?: string[], motor?: string, callado = false, o?: { esfuerzo: Esfuerzo; plan?: string }): Promise<ResultadoEncargo> => {
    const r = await bridge.taller.encargar(t, etiquetas, carpetaTrabajo, motor, o)
    if (callado) return r
    if (r.ok) toast(`${r.agente} ya trabaja en «${r.titulo}»`, { description: carpetaTrabajo ? `En una copia de «${nombreDeCarpeta(carpetaTrabajo)}»: nada cambia en ella hasta que apliques.` : 'En una carpeta nueva.', action: { label: 'Ver', onClick: () => ir('taller') } })
    else toast.error(r.error || 'No se pudo empezar la tarea.')
    return r
  }
  const encargarDesdePaleta = async (t: string, etiquetas?: string[]): Promise<string | null> => { const r = await encargar(t, etiquetas); return r.ok ? r.id : null }
  // «Máximo»: varias de tus IAs con el mismo encargo, cada una en su copia; la primera que pasa su comprobación gana.
  const lanzarFuturos = async (t: string): Promise<ResultadoEncargo> => {
    const r = await bridge.taller.futuros({ texto: t, carpeta: carpetaTrabajo, n: FUTUROS_MAXIMO, pararAlComprobar: true, esfuerzo: 'maximo' })
    if (!r.ok) return r
    const primera = r.tareas[0]
    return primera ? { ok: true, id: primera.id, titulo: primera.titulo, agente: `${r.tareas.length} IAs` } : { ok: false, error: 'No hay IAs con sitio para correr a la vez.' }
  }
  // el plan que se dibuja bajo la caja mientras escribes (el de una IA, o el de los futuros en «Máximo»)
  // Programar desde la caja de Inicio: lo elegido se vuelve la orden de la agenda (v1/programar-caja.ts) en la carpeta de trabajo.
  const programarCaja = useCallback(async (p: PedidoDeCaja): Promise<ResultadoPrograma> => {
    const o = ordenDeAgenda({ ...p, carpeta: carpetaTrabajo }, Date.now())
    if (!o.ok) return { ok: false, error: o.motivo }
    const r = await bridge.taller.programar(o.orden)
    return r.ok ? { ok: true, cuando: o.cuando } : { ok: false, error: r.error }
  }, [carpetaTrabajo])
  // Con Auto, primero lo que costaría cada esfuerzo y cuál elige (bridge.esfuerzo.planes, una vez por texto), y el plan con ese.
  const precios = useRef<{ clave: string; p: Promise<PreciosDeNiveles | null> } | null>(null)
  // lo que enseñaron las tareas parecidas a lo que escribes (v1/ultima-vez.ts); sin mente, la caja no dice nada
  const parecidasCaja = useCallback((texto: string) => bridge.mente.parecidas(texto, { carpeta: carpetaTrabajo }).catch(() => []), [carpetaTrabajo])
  // con cuántas de tus tareas acierta cada proveedor (v1/aciertos-caja.ts): se dice donde eliges la IA
  const aciertosCaja = useCallback(() => bridge.taller.porProveedor().catch(() => []), [])
  const planearCaja = useCallback(async ({ texto, motor, esfuerzo }: { texto: string; motor?: string; esfuerzo: EleccionEsfuerzo }): Promise<PlanDeCaja | null> => {
    const clave = `${carpetaTrabajo ?? ''}\n${motor ?? ''}\n${texto}`
    if (precios.current?.clave !== clave) {
      precios.current = { clave, p: bridge.esfuerzo.planes({ texto, carpeta: carpetaTrabajo, ...(motor ? { motor } : {}) }).then((r) => (r.ok ? preciosDeNiveles(r) : null), () => null) }
    }
    const p = await precios.current.p
    const nivel: Esfuerzo = esfuerzo === 'auto' ? p?.auto ?? 'normal' : esfuerzo
    const conPrecios = p ? { precios: p } : {}
    if (nivel === 'maximo') {
      const r = await bridge.taller.planFuturos({ texto, carpeta: carpetaTrabajo, n: FUTUROS_MAXIMO })
      return r.ok ? { mostrado: celdasDeFuturos(r.plan, r.planes), nivel, ...conPrecios } : null
    }
    const r = await bridge.taller.planDeVuelo({ texto, carpeta: carpetaTrabajo, ...(motor ? { motor } : {}), esfuerzo: nivel })
    return r.ok ? { mostrado: celdasDePlan(r.plan), plan: r.plan.id, aviso: avisoDeEsfuerzo(nivel, r.config), nivel, ...conPrecios } : null
  }, [carpetaTrabajo])

  useHalos()
  useEffect(() => {
    const f = (e: PointerEvent) => { if ((e.target as Element | null)?.closest?.('nav')) { pedirPaginas(); removeEventListener('pointerover', f) } }
    addEventListener('pointerover', f, { passive: true }); return () => removeEventListener('pointerover', f)
  }, [])
  useEffect(() => encenderLuz(), [])
  // el sonido de la piel: el modo, y un clic suave al pulsar cualquier botón (solo con «También al pulsar»)
  useEffect(() => { ponerModoSonido(piel.piezas.sonido) }, [piel.piezas.sonido])
  useEffect(() => { const f = (e: PointerEvent) => { if ((e.target as HTMLElement | null)?.closest('button, [role=radio], [role=tab], a')) void sonar('pulsar') }; addEventListener('pointerdown', f); return () => removeEventListener('pointerdown', f) }, [])   // los filos de cristal brillan donde está el cursor (shell/Luz.ts)
  const tallerOcupado = tl.tareas.some((t) => t.estado === 'trabajando' || t.estado === 'preparando')
  const resumenTaller = useMemo(() => {
    const k = (f: (t: (typeof tl.tareas)[number]) => boolean) => tl.tareas.filter(f).length
    return { trabajando: k((t) => t.estado === 'trabajando' || t.estado === 'preparando'), esperando: k((t) => t.estado === 'esperando'),
      listas: k((t) => t.estado === 'lista' && !t.aplicada && !archivable(t, Date.now())), errores: k((t) => t.estado === 'error' && !archivable(t, Date.now())) }
  }, [tl.tareas])
  // Solo en desarrollo: forzar el estado de la mente para revisar el diseño (window.__estadoEsme('pensando'))
  const [forzado, setForzado] = useState<'reposo' | 'pensando' | 'recordando' | null>(null)
  useEffect(() => { if (import.meta.env.DEV) (window as unknown as { __estadoEsme?: typeof setForzado }).__estadoEsme = setForzado }, [])
  const estadoEsme = forzado ?? (pensando || tallerOcupado ? 'pensando' : recordando ? 'recordando' : 'reposo')

  // En Oficio, un lugar clásico se traduce a su sección (v1/ir-oficio.ts); lo que Oficio no tiene, ni se ofrece ni se hace
  const seccionesOficio = componer(plantillaOficio, capaPlantilla).oficio.secciones
  const irEnOficio = (id: SeccionId) => { const d = destinoEnOficio(id, seccionesOficio); if (d) pedirIr(d) }
  const claveLugares = lugaresEnOficio(seccionesOficio).join(' ')
  const lugaresOficio = useMemo(() => claveLugares.split(' ') as SeccionId[], [claveLugares])
  irAtajo.current = interfaz === 'oficio' ? irEnOficio : ir
  // irA: a dónde lleva un «ve a Ajustes» de dentro de la página. En la interfaz clásica, la leyenda; en Oficio, su sección
  // (la leyenda clásica no se ve allí, y el botón no hacía nada)
  const pagina = (id: SeccionId, irA: (id: SeccionId, origen?: Origen) => void = ir) => id === 'inicio' ? null : <Suspense fallback={null}>{paginaDe(id, irA)}</Suspense>
  const paginaDe = (id: SeccionId, irA: (id: SeccionId, origen?: Origen) => void) => {
    switch (id) {
      case 'inicio': return null
      case 'conversacion': return (
        <div className="flex h-full flex-col px-5 pt-4 pb-4">
          <ChatPanel brain={memoria ? brain : null} onAjustes={() => irA('ajustes')} onCite={enfocarRecuerdo} onRecalled={(t) => setMemoriaUsada((s) => s + t)} seed={semilla} onBusy={setPensando} onHablar={hablar} onVivo={(texto, fin, sinPermiso) => setVivo((v) => (v ? { ...v, texto, fin, sinPermiso } : v))} panorama={panorama} />
        </div>)
      case 'taller': return <Taller tema={tema} tl={tl} foco={focoTaller} onIr={irA} />
      case 'memoria': return (
        <div className="flex h-full min-h-0 flex-col"><MemoryPanel brain={brain} estado={estadoMente} focusId={enfocado} onFocus={(i) => redRef.current?.enfocar(i)} onChanged={refrescar} /></div>)
      case 'ajustes': return <Ajustes tema={tema} onTema={setTema} pieles={pieles} />
      case 'uso': return <Uso onIr={irA} />
      case 'tienda': return <Tienda tema={tema} pieles={pieles} onTaller={() => irA('taller')} />
      case 'proyectos': return proyectosDe(verTarea)
    }
  }
  // Proyectos: sus hilos son tareas del Taller; abrir una la lleva al Taller (en Oficio, a su documento)
  const proyectosDe = (abrir: (tarea: string) => void) => (
    <div className="h-full overflow-y-auto"><Suspense fallback={null}><Proyectos onTaller={abrir} elegirCarpeta={() => bridge.taller.carpeta()} motores={tl.motores} abrir={proyectoPedido} /></Suspense></div>)

  // Dónde va cada hoja, qué tapa de tu mente (para que la cámara la encuadre en el resto) y cuánto se atenúa la mente
  // (el sitio libre depende de cómo navega la piel: leyenda, riel o muelle — shell/marcos.ts)
  const marco = marcoDe(piel.navegacion)
  const movimientoPiel = useMemo(() => ({ caracter: piel.caracter, movimiento: piel.movimiento, piezas: piel.piezas }), [piel.caracter, piel.movimiento, piel.piezas])
  const HOJA: Partial<Record<SeccionId, string>> = { memoria: 'top-3 w-[400px]' }
  const grande = 'top-3 right-3'
  const sitioDe = (_id: SeccionId): React.CSSProperties => ({ left: marco.izquierda, bottom: marco.abajo })
  const hueco: Hueco = seccion === 'memoria' ? { izquierda: marco.izquierda + 400 + 12, derecha: 0 } : seccion === 'inicio' ? { izquierda: marco.inicio, derecha: 0 } : { izquierda: 0, derecha: 0 }
  const tapada = seccion === 'conversacion' || seccion === 'taller' || seccion === 'uso' || seccion === 'tienda' || seccion === 'proyectos' || seccion === 'ajustes'
  const notas: Partial<Record<SeccionId, NotaLugar>> = {
    conversacion: preguntas ? { texto: `${preguntas} ${preguntas === 1 ? 'pregunta' : 'preguntas'} en esta sesión` } : undefined,
    taller: notaTaller(resumenTaller),
    memoria: recuerdos !== null ? { texto: `${cifra(recuerdos)} recuerdos` } : estadoMente === 'conectando' ? { texto: MENTE.conectando.corto } : { texto: MENTE.apagado.corto, tono: 'peligro' },
    tienda: { texto: 'Conectores, skills y diseños' },
    ajustes: callados.length ? { texto: `${callados.join(', ')} no ${callados.length === 1 ? 'responde' : 'responden'}` } : undefined,
  }

  // La v1 (spec 2026-10-31-esme-v1-colaboradores): con la interfaz «Oficio», la plantilla monta el puesto de trabajo. Las
  // páginas de siempre (el Taller, la Memoria, la Tienda, los Ajustes) siguen siendo las mismas y se abren dentro del oficio.
  if (interfaz === 'oficio') {
    const plantilla = resolverPlantilla(plantillaId, PLANTILLAS_CASA, locales, snap)
    const enEnsayo = plantillaEnsayo()   // «Probar» desde la Tienda: nada se ha guardado todavía
    return (
      <FirmaMente.Provider value={firma}>
      <MovimientoPiel value={movimientoPiel}>
      <MotionConfig reducedMotion={piel.movimiento === 'nada' ? 'always' : 'user'}>
      <AlPulsar pieza={piel.piezas.pulsar}>
      <div className="h-full">
        {enEnsayo && (
          <div role="status" className="flex items-center justify-center gap-3 border-b border-acento/40 bg-acento/10 px-4 py-2 text-[13.5px] text-texto">
            <span>Probando <b>«{plantilla.name}»</b> sobre tus datos reales. Nada se ha guardado.</span>
            <button type="button" onClick={() => { guardarActiva(plantilla); ensayarPlantilla(null) }} className="rounded-full bg-acento px-3.5 py-1 text-[13px] font-medium text-sobre-acento">Quedármela</button>
            <button type="button" onClick={() => ensayarPlantilla(null)} className="rounded-full border border-linea px-3.5 py-1 text-[13px] text-texto">Volver</button>
          </div>
        )}
        <OficioApp plantilla={plantilla} plantillas={todasLasPlantillas} caracter={caracterOficio} onCapa={() => setCapaVersion((n) => n + 1)}
          capaPlantilla={capaPlantilla} {...(lab ? { onCapaPlantilla: (c: CapaPlantilla) => { guardarCapa(plantillaId, c); setCapaVersion((n) => n + 1) } } : {})}
          onProponer={proponerPlantilla} onPlantillaLocal={usarPlantillaLocal} onConsejo={consejoDeModelos} onSintesis={sintesisConsejo} onConsejoLienzo={consejoALienzo}
          yo={yoDeLaPlantilla} tareas={tl.tareas} motores={tl.motores} motoresCargados={tl.motoresCargados} escritorio={bridge.mode() !== 'web'} vivo={estadoEsme !== 'reposo'}
          onEncargar={encargar} onEmpezar={(t, motor, o) => (o?.esfuerzo === 'maximo' ? lanzarFuturos(t) : encargar(t, undefined, motor, true, o))} planear={planearCaja} onProgramar={programarCaja} carpeta={carpetaOficio} onEtiquetar={(id, e) => void tl.etiquetar(id, e)} onOlvidarAprendido={tl.olvidarAprendido} onConfigurar={tl.configurar} onResponder={tl.responder} abierta={focoTaller}
          onAbrir={(id) => setFocoTaller((f) => ({ id, n: (f?.n ?? 0) + 1 }))} lineas={tl.lineas} cargar={tl.cargar}
          onSeguir={(id, x) => void tl.seguir(id, x)} onCorregir={(id, x) => void tl.corregir(id, x)} onTaller={(id) => setFocoTaller((f) => ({ id, n: (f?.n ?? 0) + 1 }))}
          acciones={accionesConversacion}
          onSeguirCon={async (id, motor) => { const r = await bridge.taller.relevarA(id, motor); return r.ok ? { ok: true, id: r.tarea.id } : r }}
          onRetomar={(id) => bridge.taller.retomar(id)} onDejarCorte={(id) => bridge.taller.dejarCorte(id)}
          memoria={porAclarar.hechos} onMoverHecho={porAclarar.mover} {...(estadoMente === 'viva' ? { parecidas: parecidasCaja } : {})} aciertos={aciertosCaja}
          onFuturosEstado={(arena) => bridge.taller.futurosEstado(arena)}
          onQuedarseCon={async (arena, id) => { const r = await bridge.taller.quedarseCon(arena, id); if (r.ok) toast.success(r.aplicada ? `Aplicada a tu carpeta (${r.ficheros} ${r.ficheros === 1 ? 'fichero' : 'ficheros'}); ${r.descartadas === 1 ? 'la otra se descartó' : `las otras ${r.descartadas} se descartaron`}.` : `Te quedaste con esta; ${r.descartadas === 1 ? 'la otra se descartó' : `las otras ${r.descartadas} se descartaron`}.`); return r.ok ? { ok: true } : r }}
          avisos={avisosProyectos.length ? (irA) => { const ir = irA('esme.proyectos'); return <AvisosProyectos avisos={avisosProyectos} api={apiProyectos} yaEnHoy={yaEnHoy}
            onTaller={(id) => setFocoTaller((f) => ({ id, n: (f?.n ?? 0) + 1 }))} onAbrir={ir && ((id) => { setProyectoPedido((x) => ({ id, n: (x?.n ?? 0) + 1 })); ir() })} /> } : undefined}
          vista={({ vista }) => vista === 'esme.memoria' ? <Suspense fallback={null}><MemoryPanel brain={brain} estado={estadoMente} focusId={enfocado} onFocus={(i) => redRef.current?.enfocar(i)} onChanged={refrescar} comoPagina /></Suspense> : vista === 'esme.tienda' ? pagina('tienda', irEnOficio) : vista === 'esme.ajustes' ? pagina('ajustes', irEnOficio)
            : vista === 'esme.lienzo' ? <Suspense fallback={null}><LienzoDeOficio plantilla={plantilla.id} tareas={tl.tareas} onLanzar={encargarDesdePaleta} onAbrirTarea={(id) => setFocoTaller((f) => ({ id, n: (f?.n ?? 0) + 1 }))} /></Suspense>
            : vista === 'esme.proyectos' ? proyectosDe((id) => setFocoTaller((f) => ({ id, n: (f?.n ?? 0) + 1 }))) : pagina('taller', irEnOficio)} />
      </div>
      <Paleta abierta={paleta} onCerrar={() => setPaleta(false)} onIr={irEnOficio} lugares={lugaresOficio} onPreguntar={preguntar}
        onTema={() => setTema((t) => (t === 'noche' ? 'dia' : 'noche'))}
        brain={brain} tareas={tl.tareas} onTarea={verTarea} onVestir={pieles.vestir} onEncargar={(t) => void encargarDesdePaleta(t)}
        onRecuerdo={(id) => { irEnOficio('memoria'); setTimeout(() => enfocarRecuerdo(id), 350) }} />
      <Toaster theme={tema === 'noche' ? 'dark' : 'light'} position="bottom-right" toastOptions={{ style: { background: 'var(--superficie-2)', border: '1px solid var(--linea)', color: 'var(--texto)', fontFamily: 'inherit' } }} />
      <AvisoFallos />
      <PuertaCuenta mundo={piel.fondo === 'paisaje'} tema={tema} />
      </AlPulsar>
      </MotionConfig>
      </MovimientoPiel>
      </FirmaMente.Provider>
    )
  }

  return (
    <FirmaMente.Provider value={firma}>
    <MovimientoPiel value={movimientoPiel}>
    {/* con el movimiento en «nada», Motion tampoco anima (lo de JavaScript no lo para el CSS) */}
    <MotionConfig reducedMotion={piel.movimiento === 'nada' ? 'always' : 'user'}>
    <Suspense fallback={null}><FondoVivo tema={tema} estado={estadoEsme} fondo={piel.fondo} clave={JSON.stringify(piel.color)} /></Suspense>
    <Escena id={piel.escena} atenuada={seccion !== 'inicio'} clave={`${tema}${JSON.stringify(piel.color)}`} />
    <AlPulsar pieza={piel.piezas.pulsar}>
    <div className="relative z-10 grid h-full grid-rows-[48px_minmax(0,1fr)]">
      <BarraSuperior seccion={nombreDe(seccion)} estado={{ conectado: estadoMente === 'viva', mente: estadoMente, recuerdos, pensando }} tema={tema}
        onTema={() => setTema((t) => (t === 'noche' ? 'dia' : 'noche'))} onBuscar={() => setPaleta(true)} paletaAbierta={paleta}
        taller={{ trabajando: tl.tareas.filter((t) => t.estado === 'trabajando' || t.estado === 'preparando').length, esperando: tl.tareas.filter((t) => t.estado === 'esperando').length }}
        onTaller={() => ir('taller')} />
      <main className={cn('relative min-h-0 overflow-hidden', piel.fondo === 'paisaje' && 'ventanal')}>
        {/* con el paisaje de fondo, la red solo se ve en Memoria: ahí es la protagonista; en el resto taparía el mundo */}
        <div className={cn('absolute inset-0 transition-opacity duration-500', tapada && 'opacity-40', piel.portada === 'mando' && seccion === 'inicio' && 'opacity-0',
          piel.fondo === 'paisaje' && seccion !== 'memoria' && 'pointer-events-none opacity-0')}>
          <Suspense fallback={null}><RedNeuronal ref={redRef} atlas={atlas} tema={tema} recordados={recordados} onPick={(id) => { setEnfocado(id); if (seccion !== 'memoria') ir('memoria') }}
            adornos={seccion === 'memoria'} hueco={hueco} /></Suspense>
        </div>
        <Suspense fallback={null}>
        {piel.portada === 'mando' ? (
          <Mando presencia={piel.presencia} sitio={marco.portada} visible={seccion === 'inicio'} conectado={estadoMente === 'viva'} estadoMente={estadoMente} recuerdos={recuerdos} atlas={atlas} tareas={tl.tareas}
            memoria={memoria} onMemoria={setMemoria} onPreguntar={preguntar} onOir={oir} vivo={vivo} turnoVoz={turnoVoz}
            onCerrarVivo={() => { callar(); setVivo(null) }} onConversacion={() => ir('conversacion')} onReintentar={reconectar} onSeccion={ir} onIr={(d) => (d.lugar === 'taller' ? verTarea(d.id) : ir('memoria'))} />
        ) : <Portada sitio={marco.portada} visible={seccion === 'inicio'} conectado={estadoMente === 'viva'} estadoMente={estadoMente} recuerdos={recuerdos} atlas={atlas} eventos={eventos}
          memoria={memoria} onMemoria={setMemoria} onPreguntar={preguntar}
          tareas={tl.tareas} onIr={(d) => (d.lugar === 'taller' ? verTarea(d.id) : ir('memoria'))} />}
        </Suspense>
        {[...SECCIONES, AJUSTES].filter(({ id }) => id !== 'inicio' && visitadas.has(id)).map(({ id }) => (
          <Hoja key={id} abierta={seccion === id} origen={origenes[id] ?? { x: 40, y: innerHeight - 40 }} etiqueta={nombreDe(id)} className={HOJA[id] ?? grande} sitio={sitioDe(id)}>
            {pagina(id)}
          </Hoja>
        ))}
        <Leyenda modo={piel.navegacion} actual={seccion} recogida={seccion !== 'inicio'} estado={estadoEsme} notas={notas} onIr={ir} />
      </main>
      <Paleta abierta={paleta} onCerrar={() => setPaleta(false)} onIr={ir} onPreguntar={preguntar}
        onTema={() => setTema((t) => (t === 'noche' ? 'dia' : 'noche'))}
        brain={brain} tareas={tl.tareas} onTarea={verTarea} onVestir={pieles.vestir} onEncargar={(t) => void encargarDesdePaleta(t)}
        onRecuerdo={(id) => { ir('memoria'); setTimeout(() => enfocarRecuerdo(id), 350) }} />
      <Toaster theme={tema === 'noche' ? 'dark' : 'light'} position="bottom-right" toastOptions={{ style: { background: 'var(--superficie-2)', border: '1px solid var(--linea)', color: 'var(--texto)', fontFamily: 'inherit' } }} />
      <AvisoFallos />
      <PuertaCuenta mundo={piel.fondo === 'paisaje'} tema={tema} />
      {/* la pila de lo que está pasando ahora: se apila, se va sola, y no tapa el trabajo */}
      <AnimatedToastStack
        toasts={pila}
        onDismiss={(id) => setPila((v) => v.filter((x) => x.id !== id))}
        position="bottom-right"
        placement="fixed"
        portal
        classNames={{
          root: 'pointer-events-none z-50',
          surface: 'pointer-events-auto border border-linea bg-s2/90 shadow-flotante backdrop-blur-xl',
          title: 'text-texto',
          description: 'text-texto-3',
          action: 'rounded-full border border-linea bg-s3 text-texto-2 hover:text-texto',
          close: 'text-texto-3 hover:text-texto',
        }}
      />
      <HojasVivas tareas={tl.tareas} onVer={verTarea} />
    </div>
    </AlPulsar>
    </MotionConfig>
    </MovimientoPiel>
    </FirmaMente.Provider>
  )
}
