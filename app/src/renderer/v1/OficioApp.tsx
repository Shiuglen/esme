// La interfaz de la v1, «Oficio» (spec 2026-10-31-esme-v1-colaboradores): la plantilla monta el puesto de trabajo. Arriba,
// la muesca (el oficio, Esme con su barra de órdenes y la cuenta de lo que te necesita); a la izquierda, tus
// conversaciones y debajo las secciones de la plantilla; en el centro, la sección. Esme abre conversando (P0-1, operador
// 9-nov): Inicio es la caja en el centro (v1/Conversar.tsx) y cada conversación se abre ahí mismo (v1/Documento.tsx). A la
// derecha, en las demás secciones, tu equipo con sus aparatos y lo que el oficio ya sabe. Los colores son los de la piel
// puesta: el oficio cambia la estructura, la piel cambia el aspecto.
import { ArrowUp, Blocks, Brain, ChevronDown, FolderKanban, FolderOpen, FolderPlus, LayoutList, Palette, Settings2, Shapes, SquarePen, SquareTerminal, type LucideIcon } from 'lucide-react'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { conEquipo, destinoEnOficio, seccionAlAbrir } from './ir-oficio'
import type { bridge, Esfuerzo, MotorTaller, ResultadoEncargo, TareaTaller } from '../lib/bridge'
import { nombreDeCarpeta } from '../lib/carpeta-de-trabajo'
import { cn } from '../lib/cn'
import { Aparato } from '../taller/Aparato'
import { Aviso, Pagina, Vacio } from '../components/Pagina'
import type { ItemLinea } from '../taller/linea'
import { Documento } from './Documento'
import type { AccionesCierre } from './FinDeConversacion'
import { asuntosDe, haceCuanto, type EstadoAsunto } from './asuntos'
import { cuentaDeLaBarra, gruposDeLaBarra } from '../casa/barra'
import { debeVerBienvenida, EVENTO_INTERFAZ, guardarInterfaz, guardarPlantilla, leerBienvenida, primerUso, tomarIr } from './interfaz'
import { Arranque, type CarpetaDeTrabajo } from './Arranque'
import { Conversar, type PedidoDeCaja, type PlanDeCaja, type ResultadoPrograma } from './Conversar'
import type { EleccionEsfuerzo } from '../../main/esfuerzo/niveles'
import { TallerPlantilla } from './TallerPlantilla'
import { componer, type CapaPlantilla } from './taller-plantilla'
import { conTerminal, useLaboratorio } from './funciones-lab'
import type { Seccion } from './oficio'
import type { PlantillaCasa } from './plantillas-casa'
import { elegibles, etiqueta, proveedorDe } from '../../main/motores/proveedor-persona'
import { Personaje } from './Personaje'
import { ConsejoModelos } from './ConsejoModelos'
import { intencionesLienzo, leerSintesis, type Postura, promptSintesis, resumenConsejo, type Sintesis } from './consejo-modelos'
import type { Intencion } from './lienzo/modelo'
import { CARACTER_ESME, palabra, type CaracterOficio } from './caracter-oficio'
import { vocablo } from '../lib/vocabulario'
import type { Tarjeta } from '../../main/conexiones/componer'
import { BarraDeLaCasa } from '../casa/BarraDeLaCasa'
import { TusIAs } from '../casa/TusIAs'
import { decisionesDe, type Accion, type Decision, type IAPosible } from '../casa/decisiones'
import { VistaFuturos } from '../casa/VistaFuturos'
import type { Episodio, Futuros, Hechos } from '../lib/bridge'
import type { DeUnProveedor } from '../../main/taller/por-proveedor'
import { conLaMemoria, decisionesDeMemoria, esDeMemoria } from '../casa/decision-memoria'
import { conoceAEsme, fraseDe, gestoDe, recienTerminadas, type Gesto } from './gestos-esme'
import { fondoDeLaMuesca, lineaDeLaMuesca, mismoFondo, porDecidir, type FondoMuesca } from './muesca'
import { useEstadoFondo } from '../lib/hooks/use-estado-fondo'
import { MientrasNoEstabas } from '../casa/MientrasNoEstabas'
import { arranqueDe, mismoArranque, type Arranque as ArranqueFondo, type Vuelta } from '../casa/mientras'
import { useVuelta } from '../casa/use-vuelta'

const GESTO_DICHO: Record<Gesto, string> = { quieta: 'Esme, en calma', respira: 'Esme trabaja', asoma: 'Esme se asoma: algo te necesita', celebra: 'Esme celebra: algo terminó' }
import { componerOrden, filtrarTareas, valoresDePartida, type ComandoPlantilla, type TareaPlantilla } from './orden'

/** El icono de cada vista de casa en el lateral; la de una plantilla que no está aquí lleva el de una lista. */
const ICONO_DE_VISTA: Readonly<Record<string, LucideIcon>> = { 'esme.proyectos': FolderKanban, 'esme.tareas': LayoutList, 'esme.memoria': Brain, 'esme.lienzo': Shapes, 'esme.terminal': SquareTerminal }

const URGENCIA = ['esperando', 'error', 'trabajando', 'preparando', 'lista', 'parada'] as const

export type PropsOficio = {
  plantilla: PlantillaCasa; plantillas: PlantillaCasa[]
  /** El carácter activo del oficio (plantilla ⊕ capa del usuario): vocabulario y equipo. */
  caracter?: CaracterOficio
  /** Avisa de que la capa del usuario cambió, para re-vestir. */
  onCapa?(): void
  /** La capa del usuario sobre la plantilla (el Taller de la plantilla la edita). */
  capaPlantilla?: CapaPlantilla
  onCapaPlantilla?(capa: CapaPlantilla): void
  /** «Crear hablando»: un turno real de Esme con tu modelo. En pruebas, simulado. */
  onProponer?(descripcion: string): Promise<string>
  /** «Hacerla mía»/una propuesta aceptada: guarda la plantilla local y cambia a ella. */
  onPlantillaLocal?(local: PlantillaCasa): void
  /** El consejo de modelos (/consejo <pregunta>): lanza la misma pregunta a varios motores y devuelve sus posturas. */
  onConsejo?(pregunta: string): Promise<{ ok: true; posturas: Postura[] } | { ok: false; error: string }>
  /** La síntesis del consejo: un turno de Esme que lee los pareceres (el mismo seam que «crear hablando»). */
  onSintesis?(prompt: string): Promise<string>
  /** Deja el consejo en el Lienzo de la plantilla: añade el grupo de notas conectadas a su .canvas. */
  onConsejoLienzo?(intenciones: Intencion[]): Promise<void>
  yo?: string
  tareas: TareaTaller[]; motores: MotorTaller[]; vivo: boolean
  /** Ya se ha mirado qué motores hay: sin esto, «no tienes ninguno» saldría un instante al abrir aunque los tengas. */
  motoresCargados?: boolean
  /** En la app de escritorio (lo normal). En el navegador no hay motores ni claves: los avisos no mandan a pegar una clave. */
  escritorio?: boolean
  /** Encarga de verdad, en la carpeta de trabajo; devuelve si el Taller la aceptó (y por qué no). */
  onEncargar(texto: string, etiquetas?: string[]): Promise<ResultadoEncargo>; onResponder(id: string, opcion: string): void; onAbrir(id: string): void
  /** Empieza una conversación desde la caja de Inicio, con el proveedor elegido (sin motor, decide el Taller). Sin él, se
   *  usa onEncargar (y el proveedor que elija el Taller). */
  onEmpezar?(texto: string, motor?: string, o?: { esfuerzo: Esfuerzo; plan?: string }): Promise<ResultadoEncargo>
  /** Deja programado lo escrito en la caja de Inicio (una vez, cada día o cada cierto tiempo). Sin él, la caja no lo ofrece. */
  onProgramar?(p: PedidoDeCaja): Promise<ResultadoPrograma>
  /** El plan de lo que escribes en la caja de Inicio (v1/PlanEnVivo.tsx): sin él, la caja no lo enseña. */
  planear?(p: { texto: string; motor?: string; esfuerzo: EleccionEsfuerzo }): Promise<PlanDeCaja | null>
  /** Dónde trabajan las tareas que se encargan aquí (la carpeta de la persona, en una copia; o una carpeta nueva). */
  carpeta?: CarpetaDeTrabajo
  onEtiquetar(id: string, etiquetas: string[]): void
  onOlvidarAprendido?(id: string, memoria: string): Promise<unknown> | void
  onConfigurar?(id: string, opcion: string, valor: string): Promise<unknown> | void
  /** Dibuja una vista de casa que no es «hoy» (tareas, memoria, terminal) o la tarea abierta. */
  vista(v: { vista: string; filtro?: string }): React.ReactNode
  /** Si hay una tarea abierta desde fuera (un aviso, la paleta), el oficio la enseña. */
  abierta: { id: string; n: number } | null
  /** Solo para el laboratorio: enseña la bienvenida en ese paso, haya tareas o no. */
  bienvenida?: number
  /** Solo para el laboratorio: conexiones de ejemplo para tus IAs (en la app, las lee del panel de conexiones). */
  conexiones?: Tarjeta[]
  /** Solo para el laboratorio: lanza el consejo con esta pregunta al montar. */
  consejoInicial?: string
  /** El documento de un asunto: su línea (y cómo cargarla), seguir o corregir al motor, y el Taller para revisar un diff. */
  lineas: Record<string, ItemLinea[]>; cargar(id: string): void
  onSeguir(id: string, texto: string): void; onCorregir(id: string, texto: string): void; onTaller(id: string): void
  /** El paso entre IAs: otra de tus IAs sigue esta tarea con su parche real. Devuelve la tarea nueva o el motivo. */
  onSeguirCon?(id: string, motor: string): Promise<{ ok: true; id: string } | { ok: false; error: string }>
  /** Lo que se cortó a medias: retomarlo donde iba, o dejarlo parado (deja de esperarte). */
  onRetomar?(id: string): Promise<{ ok: true } | { ok: false; error: string }>
  onDejarCorte?(id: string): Promise<{ ok: true } | { ok: false; error: string }>
  /** Los futuros de un encargo: cómo van según el Taller, y quedarse con uno (aplica si hay qué y descarta los demás). */
  onFuturosEstado?(arena: string): Promise<Futuros | null>
  /** Lo que choca en tu memoria (los hechos con su «por aclarar»), para decidirlo en Inicio, y cómo decidirlo: quedarte
   *  con un hecho o decir que valen los dos. Devuelve el motivo si no se pudo. Sin memoria, null. */
  memoria?: Hechos | null
  /** Las tareas de antes parecidas a lo que escribes en la caja, para recordarte lo que enseñaron. Sin mente, nada. */
  parecidas?(texto: string): Promise<Episodio[]>
  /** Con cuántas de tus tareas acierta cada proveedor, para decirlo donde eliges la IA. */
  aciertos?(): Promise<DeUnProveedor[]>
  onMoverHecho?(n: number, accion: 'elegir' | 'ambos'): Promise<string | null>
  onQuedarseCon?(arena: string, id: string): Promise<{ ok: true } | { ok: false; error: string }>
  /** Aplicar y deshacer, abrir la carpeta o guardarla como proyecto, desde la conversación. Sin ellas, se decide en el Taller. */
  acciones?: AccionesCierre
  /** Lo que te necesita de fuera de las tareas (tus proyectos), arriba en Hoy. Recibe cómo ir a la sección de una vista
   *  (null si este oficio no la tiene). Sin él, Hoy es solo de las tareas. */
  avisos?: (irA: (vista: string) => (() => void) | null) => React.ReactNode
  /** Solo para el laboratorio: lo que el fondo contaría (en el navegador no hay fondo). En la app, el de verdad. */
  fondo?: FondoMuesca | null
  /** Solo para el laboratorio: lo que pasó mientras no estabas (en el navegador no se sabe cuándo estuviste) y de dónde
   *  sale la película de una tarea (no hay Taller). En la app, lo de verdad. */
  vuelta?: Vuelta | null
  pelicula?: typeof bridge.taller.pelicula
}

export function OficioApp(p: PropsOficio) {
  const car = p.caracter ?? CARACTER_ESME
  const lab = useLaboratorio()
  const [seccion, setSeccion] = useState('hoy')
  const [ahora, setAhora] = useState(() => Date.now())
  useEffect(() => { const k = setInterval(() => setAhora(Date.now()), 60_000); return () => clearInterval(k) }, [])
  const [doc, setDoc] = useState<string | null>(null)
  // el aviso de la vista del navegador se dice una vez por sesión (si el almacenamiento falla, se sigue diciendo)
  const [avisoWebVisto, setAvisoWebVisto] = useState(() => { try { return sessionStorage.getItem('esme:aviso-web') === 'visto' } catch { return false } })
  const verAvisoWeb = () => { setAvisoWebVisto(true); try { sessionStorage.setItem('esme:aviso-web', 'visto') } catch { /* sin almacenamiento */ } }
  // la bienvenida: sale sola una vez a quien empieza; si sale sola y luego llegan tareas (las del Taller cargan después),
  // se retira, salvo que ya la estés usando (encargaste tu primera tarea desde ella)
  const [bienvenida, setBienvenida] = useState<'sola' | 'pedida' | null>(() => p.bienvenida !== undefined ? 'pedida' : debeVerBienvenida(leerBienvenida(), p.tareas.length) ? 'sola' : null)
  const tocada = useRef(false)
  useEffect(() => { if (bienvenida === 'sola' && p.tareas.length > 0 && !tocada.current) setBienvenida(null) }, [bienvenida, p.tareas.length])
  // «Revisar y aplicar» enfoca la tarea igual que abrirla: lo que distingue ir al Taller de ir a su documento es esto
  const paraElTaller = useRef<string | null>(null)
  useEffect(() => {
    if (!p.abierta) return
    const ir = seccionAlAbrir(p.abierta.id, paraElTaller.current)
    paraElTaller.current = null
    if (ir === '__doc') setDoc(p.abierta.id)
    setSeccion(ir)
  }, [p.abierta])
  useEffect(() => { const f = () => { const ir = tomarIr(); if (ir && (ir !== '__plantilla' || p.onCapaPlantilla)) setSeccion(ir) }; addEventListener(EVENTO_INTERFAZ, f); return () => removeEventListener(EVENTO_INTERFAZ, f) }, [p.onCapaPlantilla])
  const asuntos = useMemo(() => asuntosDe(p.tareas, ahora), [p.tareas, ahora])
  // la barra y la cuenta de arriba salen de lo mismo: lo que te necesita, lo que trabaja y lo que espera tu revisión
  const grupos = useMemo(() => gruposDeLaBarra(p.tareas, ahora), [p.tareas, ahora])
  const cuenta = useMemo(() => cuentaDeLaBarra(grupos), [grupos])
  // lo que pasa sin ti, para la muesca: el estado del fondo, al día con cada cambio (en el navegador, null)
  const fondoReal = useEstadoFondo(fondoDeLaMuesca, mismoFondo)
  const fondo = p.fondo !== undefined ? p.fondo : fondoReal
  // y lo que pasó mientras no estabas (casa/mientras.ts): lo que acabó, lo que se cortó y lo que el fondo retomó solo
  const arranque = useEstadoFondo<ArranqueFondo | null>(arranqueDe, mismoArranque)
  const vueltaReal = useVuelta(p.tareas, arranque)
  const [vueltaLeida, setVueltaLeida] = useState(false)   // la del laboratorio también se da por leída
  const vuelta = p.vuelta !== undefined ? (vueltaLeida ? null : p.vuelta) : vueltaReal.vuelta
  const entendido = p.vuelta !== undefined ? () => setVueltaLeida(true) : vueltaReal.entendido
  const oficioEf = componer(p.plantilla, p.capaPlantilla ?? {}).oficio
  const secciones = useMemo(() => conTerminal(oficioEf.secciones, lab, { id: 'terminal', nombre: vocablo('terminal'), vista: 'esme.terminal' }), [oficioEf.secciones, lab])
  const actual: Seccion | undefined = secciones.find((s) => s.id === seccion)
  const NOMBRE: Record<EstadoAsunto, string> = { 'te-necesita': palabra(car, 'te-necesita'), 'en-marcha': palabra(car, 'en-marcha'), terminado: palabra(car, 'terminado'), quieto: palabra(car, 'quieto') }
  // lo que choca en tu memoria se abre en Memoria; una tarea, en su hoja
  const abrir = useCallback((id: string) => {
    if (esDeMemoria(id)) { const m = destinoEnOficio('memoria', secciones); if (m) setSeccion(m); return }
    setDoc(id); setSeccion('__doc')
  }, [secciones])
  const irAConexiones = useCallback(() => setSeccion('__ajustes'), [])
  const nuevaConversacion = () => { setDoc(null); setSeccion('hoy') }
  const tareaDoc = doc ? p.tareas.find((t) => t.id === doc) : undefined
  // lo que te necesita, como decisiones con teclado (casa/decisiones.ts): en la casa, la bandeja; en la hoja, la suya y
  // la siguiente. A quién se le puede pasar el trabajo: tus IAs, una por proveedor.
  const ias = useMemo<IAPosible[]>(() => elegibles(p.motores).map((e) => ({ motor: e.motor, proveedor: e.id, nombre: e.id === 'claves' ? 'Esme' : e.nombre })), [p.motores])
  // y lo que choca en tu memoria, detrás de las tareas: no para a ninguna IA que trabaje
  const deMemoria = useMemo(() => decisionesDeMemoria(p.memoria ?? null, ahora), [p.memoria, ahora])
  const decisiones = useMemo(() => decisionesDe(p.tareas, ias, ahora, deMemoria), [p.tareas, ias, ahora, deMemoria])
  // la barra también la cuenta con lo que te necesita (la cuenta de arriba sigue siendo de las tareas: la muesca la suma aparte)
  const barra = useMemo(() => conLaMemoria(grupos, deMemoria), [grupos, deMemoria])
  const decidir = useCallback(async (d: Decision, a: Exclude<Accion, { tipo: 'abrir' }>): Promise<string | null> => {
    if (a.tipo === 'permiso') { ultimo.current.onResponder(d.tarea, a.opcion); return null }
    if (a.tipo === 'hecho') {
      const mover = ultimo.current.onMoverHecho
      return mover ? mover(a.n, a.accion) : 'Decidir sobre tu memoria solo funciona en la app de escritorio.'
    }
    if (a.tipo === 'retomar' || a.tipo === 'dejar') {
      const r = await (a.tipo === 'retomar' ? ultimo.current.onRetomar : ultimo.current.onDejarCorte)?.(d.tarea)
      return !r ? 'Retomar lo que se cortó solo funciona en la app de escritorio.' : r.ok ? null : r.error
    }
    const r = await ultimo.current.onSeguirCon?.(d.tarea, a.motor)
    return !r ? 'Pasar el trabajo a otra IA solo funciona en la app de escritorio.' : r.ok ? null : r.error
  }, [])
  // los futuros de un encargo, lado a lado (un carril de la partitura con varias IAs a la vez)
  const [arena, setArena] = useState<string | null>(null)
  const verFuturos = useCallback((a: string) => { setArena(a); setSeccion('__futuros') }, [])
  // el consejo de modelos: /consejo <pregunta> abre una vista propia con lo que dijo cada motor y la síntesis de Esme
  const [consejo, setConsejo] = useState<{ pregunta: string; posturas: Postura[]; sintesis: Sintesis | null; cargando: boolean; error?: string; errorSintesis?: string } | null>(null)
  const lanzarConsejo = async (pregunta: string) => {
    if (!p.onConsejo) return
    setConsejo({ pregunta, posturas: [], sintesis: null, cargando: true }); setSeccion('__consejo')
    const r = await p.onConsejo(pregunta)
    if (!r.ok) { setConsejo({ pregunta, posturas: [], sintesis: null, cargando: false, error: r.error }); return }
    const dos = resumenConsejo(r.posturas).listas.length >= 2
    setConsejo({ pregunta, posturas: r.posturas, sintesis: null, cargando: dos && !!p.onSintesis })
    if (dos && p.onSintesis) {
      // si no hay síntesis, se dice por qué (antes la sección desaparecía sin más)
      try {
        const txt = await p.onSintesis(promptSintesis(pregunta, r.posturas)); const sintesis = leerSintesis(txt)
        setConsejo((c) => (c ? { ...c, sintesis, cargando: false, ...(sintesis ? {} : { errorSintesis: 'el modelo no devolvió una síntesis que se pueda leer.' }) } : c))
      } catch (e) { setConsejo((c) => (c ? { ...c, cargando: false, errorSintesis: e instanceof Error ? e.message : String(e) } : c)) }
    }
  }
  const consejoALienzo = async () => {
    if (!p.onConsejoLienzo || !consejo) return
    let n = 0; const sello = Date.now().toString(36); const nuevoId = () => `cj${sello}${n++}`
    await p.onConsejoLienzo(intencionesLienzo({ pregunta: consejo.pregunta, posturas: consejo.posturas, sintesis: consejo.sintesis, nuevoId }))
    const l = secciones.find((s) => s.vista === 'esme.lienzo')
    if (l) setSeccion(l.id)
  }
  const hayLienzo = secciones.some((s) => s.vista === 'esme.lienzo')
  // lo programado se ve en la sección de tareas de este oficio: lo recién programado desde la caja ofrece ir allí
  const dondeProgramado = useMemo(() => { const s = secciones.find((x) => x.vista === 'esme.tareas'); return s ? { nombre: s.nombre, ir: () => setSeccion(s.id) } : null }, [secciones])
  // la muesca no depende de la línea del streaming: recibe manejadores estables, que leen las props al día por una
  // referencia, para que no se repinte con cada lote mientras un motor escribe
  const ultimo = useRef(p); ultimo.current = p
  const encargar = useCallback((t: string, e?: string[]) => ultimo.current.onEncargar(t, e), [])
  const abrirPlantilla = useCallback(() => setSeccion('__plantilla'), [])
  const lanzarAhora = useRef(lanzarConsejo); lanzarAhora.current = lanzarConsejo
  const lanzarConsejoEstable = useCallback((pregunta: string) => { void lanzarAhora.current(pregunta) }, [])
  const arrancoConsejo = useRef(false)
  useEffect(() => { if (p.consejoInicial && p.onConsejo && !arrancoConsejo.current) { arrancoConsejo.current = true; void lanzarConsejo(p.consejoInicial) } }, [])

  return (
    <div className="grid h-full grid-cols-[minmax(0,1fr)] grid-rows-[56px_minmax(0,1fr)] bg-fondo text-texto">
      <Muesca plantilla={p.plantilla} plantillas={p.plantillas} capaPlantilla={p.capaPlantilla} caracter={p.caracter} tareas={p.tareas} vivo={p.vivo} carpeta={p.carpeta} onEncargar={encargar}
        cuenta={cuenta} porAclarar={deMemoria.length} fondo={fondo} ahora={ahora} conBarra={seccion !== 'hoy'} etiquetaSeccion={actual?.filtro?.startsWith('etiqueta:') ? actual.filtro.slice(9) : undefined} onAbrirPlantilla={p.onCapaPlantilla ? abrirPlantilla : undefined} lanzarConsejo={p.onConsejo ? lanzarConsejoEstable : undefined}
        motores={p.motores} onConexiones={irAConexiones} conexiones={p.conexiones} />
      <div className={cn('grid min-h-0 max-lg:grid-cols-[180px_minmax(0,1fr)] max-md:grid-cols-[minmax(0,1fr)]', conEquipo(seccion) ? 'grid-cols-[220px_minmax(0,1fr)_300px]' : 'grid-cols-[220px_minmax(0,1fr)]')}>
        <nav aria-label={`Secciones de ${p.plantilla.name}`} className="flex min-h-0 flex-col gap-1 border-r border-linea bg-s1 p-3 max-md:hidden">
          {/* Inicio es la caja: empezar una conversación nueva es volver a ella */}
          <button type="button" onClick={nuevaConversacion} aria-current={seccion === 'hoy' ? 'page' : undefined}
            className={cn('flex items-center gap-2 rounded-2 px-3 py-2 text-left text-[13.5px] whitespace-nowrap transition-colors', seccion === 'hoy' ? 'bg-s3 text-texto' : 'text-texto-2 hover:bg-s2 hover:text-texto')}>
            <SquarePen className="size-4 shrink-0" />Nueva conversación
          </button>
          {/* tus conversaciones, por lo que piden de ti: lo que te necesita, lo que trabaja, lo que espera tu revisión y
              luego los días; cada una con el icono de la IA con la que trabaja */}
          <div aria-label="Conversaciones" className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
            <BarraDeLaCasa grupos={barra} car={car} abierta={seccion === '__doc' ? doc : null} onAbrir={abrir} />
          </div>
          <div className="mt-2 grid gap-px border-t border-linea pt-2">
          {secciones.filter((s) => s.id !== 'hoy').map((s) => {
            const Icono = ICONO_DE_VISTA[s.vista ?? ''] ?? LayoutList
            return (
              <button key={s.id} type="button" onClick={() => setSeccion(s.id)} aria-current={seccion === s.id ? 'page' : undefined}
                className={cn('flex items-center gap-2.5 rounded-2 px-3 py-1.5 text-left text-[13px] transition-colors',
                  seccion === s.id ? 'bg-s3 text-texto' : 'text-texto-2 hover:bg-s2 hover:text-texto')}>
                <Icono aria-hidden className="size-3.5 shrink-0 opacity-75" />{s.nombre}
              </button>
            )
          })}
          {/* lo de la casa, debajo de lo del oficio: la Tienda (plantillas, agentes, herramientas) y tus ajustes */}
            {[...(p.onCapaPlantilla ? [['__plantilla', vocablo('personalizarEspacio'), Palette] as const] : []), ['__tienda', vocablo('extensiones'), Blocks] as const, ['__ajustes', vocablo('ajustes'), Settings2] as const].map(([id, nombre, Icono]) => (
              <button key={id} type="button" onClick={() => setSeccion(id)} aria-current={seccion === id ? 'page' : undefined}
                className={cn('flex items-center gap-2.5 rounded-2 px-3 py-1.5 text-left text-[13px] whitespace-nowrap transition-colors', seccion === id ? 'bg-s3 text-texto' : 'text-texto-3 hover:bg-s2 hover:text-texto')}>
                <Icono aria-hidden className="size-3.5 shrink-0 opacity-75" /><span className="truncate">{nombre}</span>
              </button>
            ))}
          </div>
          {/* el oficio puesto, sin su descripción: el sitio del lateral es para las conversaciones */}
          <div className="mt-2 grid gap-1 rounded-3 border border-dashed border-linea px-3 py-2 text-[12px] text-texto-3" title={p.plantilla.description}>
            <span className="text-texto-2">{p.plantilla.name}</span>
            <button type="button" onClick={() => setBienvenida('pedida')} className="mt-1 justify-self-start text-texto-3 underline underline-offset-4 hover:text-texto">Ver la bienvenida</button>
            {lab && <button type="button" onClick={() => guardarInterfaz('clasica')} className="justify-self-start text-texto-3 underline underline-offset-4 hover:text-texto">Interfaz clásica</button>}
          </div>
        </nav>

        <main className="min-h-0 overflow-auto">
          {/* en el móvil no hay rail: las secciones van en una tira arriba */}
          <nav aria-label="Secciones" className="sticky top-0 z-10 hidden gap-1 overflow-x-auto border-b border-linea bg-fondo px-3 py-2 max-md:flex">
            {[...secciones.map((s) => [s.id, s.id === 'hoy' && s.nombre === 'Hoy' ? palabra(car, 'hoy') : s.nombre] as const), ['__tienda', vocablo('extensiones')] as const, ['__ajustes', vocablo('ajustes')] as const].map(([id, nombre]) => (
              <button key={id} type="button" onClick={() => setSeccion(id)} aria-current={seccion === id ? 'page' : undefined}
                className={cn('shrink-0 rounded-full px-3 py-1 text-[13px]', seccion === id ? 'bg-s2 text-texto' : 'text-texto-3')}>{nombre}</button>
            ))}
          </nav>
          {p.motoresCargados && !p.motores.some((m) => m.instalado) && seccion !== '__ajustes' && (p.escritorio === false ? !avisoWebVisto && (
            // en el navegador no hay con qué trabajar por diseño: se dice una vez, sin alarma, y se puede cerrar
            <Aviso tono="info" className="mx-auto mt-6 w-[calc(100%-4rem)] max-w-[832px] max-md:w-[calc(100%-2rem)]"
              accion={<button type="button" onClick={verAvisoWeb} className="rounded-full px-3 py-1 text-[12.5px] text-texto-2 hover:bg-s2 hover:text-texto">Entendido</button>}>
              Estás en la vista del navegador. Las tareas empiezan desde la app de escritorio, que es donde viven tu suscripción y tus claves.
            </Aviso>
          ) : (
            // en todos los anchos (el panel del equipo se esconde en pantallas estrechas): sin IA, nada de lo que pidas arranca
            <Aviso tono="atencion" titulo="Esme aún no tiene con qué trabajar" className="mx-auto mt-6 w-[calc(100%-4rem)] max-w-[832px] max-md:w-[calc(100%-2rem)]"
              accion={<button type="button" onClick={() => setSeccion('__ajustes')} className="rounded-full bg-acento px-3.5 py-1.5 text-[13px] font-medium text-sobre-acento">Conectar una IA</button>}>
              Lo que pidas no arrancará hasta que conectes tu suscripción de Claude o la clave de un proveedor.
            </Aviso>
          ))}
          {seccion === '__plantilla' && p.onCapaPlantilla ? <TallerPlantilla base={p.plantilla} capa={p.capaPlantilla ?? {}} onCapa={p.onCapaPlantilla} yo={p.yo ?? 'yo'}
              {...(p.onProponer ? { onProponer: p.onProponer } : {})} {...(p.onPlantillaLocal ? { onHacerlaMia: p.onPlantillaLocal } : {})} />
            : seccion === '__tienda' || seccion === '__ajustes' ? p.vista({ vista: seccion === '__tienda' ? 'esme.tienda' : 'esme.ajustes' })
            : seccion === '__consejo' && consejo ? <ConsejoModelos pregunta={consejo.pregunta} posturas={consejo.posturas} sintesis={consejo.sintesis} cargando={consejo.cargando} error={consejo.error} errorSintesis={consejo.errorSintesis}
                onCerrar={() => setSeccion('hoy')} {...(p.onConsejoLienzo && hayLienzo ? { onLienzo: consejoALienzo } : {})} />
            : seccion === '__futuros' && arena ? <VistaFuturos arena={arena} tareas={p.tareas} ahora={ahora} onAbrir={abrir} onVolver={() => setSeccion('hoy')}
                {...(p.onFuturosEstado ? { estado: () => p.onFuturosEstado!(arena) } : {})}
                onQuedarse={async (id) => { const r = await p.onQuedarseCon?.(arena, id); if (!r) return 'Quedarte con uno solo funciona en la app de escritorio.'; if (!r.ok) return r.error; abrir(id); return null }} />
            : seccion === 'hoy' || !actual && seccion !== '__tarea' && seccion !== '__doc' && seccion !== '__consejo' && seccion !== '__futuros'
            ? <Conversar motores={p.motores} {...(p.carpeta ? { carpeta: p.carpeta } : {})} ahora={ahora} bandeja={asuntos.filter((a) => a.estado === 'te-necesita')} tareas={p.tareas}
                decisiones={decisiones} onDecidir={decidir} onFuturos={verFuturos}
                mientras={vuelta && <MientrasNoEstabas v={vuelta} ahora={ahora} onAbrir={(id) => { tocada.current = true; abrir(id) }} onEntendido={entendido} {...(p.pelicula ? { pelicula: p.pelicula } : {})} />}
                {...(p.planear ? { planear: p.planear } : {})} {...(p.parecidas ? { parecidas: p.parecidas } : {})} {...(p.aciertos ? { aciertos: p.aciertos } : {})} {...(p.onProgramar ? { onProgramar: p.onProgramar } : {})} {...(dondeProgramado ? { dondeProgramado } : {})}
                onEmpezar={p.onEmpezar ?? ((texto) => p.onEncargar(texto))} onAbrir={(id) => { tocada.current = true; abrir(id) }}
                avisos={p.avisos?.((v) => { const s = secciones.find((x) => x.vista === v); return s ? () => setSeccion(s.id) : null })} />
            : seccion === '__doc' && tareaDoc ? <Documento t={tareaDoc} linea={p.lineas[tareaDoc.id]} ahora={ahora} cargar={p.cargar} onVolver={() => setSeccion('hoy')}
              onResponder={p.onResponder} onSeguir={p.onSeguir} onCorregir={p.onCorregir} onEtiquetar={p.onEtiquetar} onOlvidar={p.onOlvidarAprendido} onConfigurar={p.onConfigurar} acciones={p.acciones} onTaller={(id) => { paraElTaller.current = id; p.onAbrir(id); setSeccion('__tarea') }}
              decision={decisiones.find((d) => d.tarea === tareaDoc.id) ?? null} siguiente={decisiones.find((d) => d.tarea !== tareaDoc.id) ?? null} onDecidir={decidir} onIr={abrir}
              ias={ias} {...(p.onSeguirCon ? { onSeguirCon: p.onSeguirCon } : {})} {...(p.pelicula ? { pelicula: p.pelicula } : {})}
              memoria={p.memoria ?? null} {...(p.onMoverHecho ? { onMoverHecho: p.onMoverHecho } : {})} existe={(id) => p.tareas.some((x) => x.id === id)} />
            // recién empezada desde la caja, la tarea tarda un instante en llegar de la lista del Taller
            : seccion === '__doc' && doc ? <p className="m-0 px-8 py-8 text-[14px] text-texto-3">Abriendo la conversación…</p>
            : seccion === '__tarea' ? p.vista({ vista: 'esme.tarea' })
            : actual?.vista === 'esme.tareas' ? <Lista asuntos={p.tareas} filtro={actual.filtro} titulo={actual.nombre} ahora={ahora} onAbrir={abrir} />
            : p.vista({ vista: actual?.vista ?? 'esme.hoy', filtro: actual?.filtro })}
        </main>

        {conEquipo(seccion) && <Equipo plantilla={p.plantilla} tareas={p.tareas} motores={p.motores} cargados={!!p.motoresCargados} escritorio={p.escritorio !== false} car={car} />}
      </div>
      {bienvenida && (
        <Arranque plantilla={p.plantilla} caracter={car} motores={p.motoresCargados ? p.motores : null} escritorio={p.escritorio !== false} {...(p.carpeta ? { carpeta: p.carpeta } : {})}
          {...(p.conexiones ? { conexiones: p.conexiones } : {})}
          onEncargar={(x) => { tocada.current = true; return p.onEncargar(x) }}
          onVer={(id) => { setBienvenida(null); p.onAbrir(id); setSeccion('__tarea') }}
          onMotores={() => { setBienvenida(null); setSeccion('__ajustes') }}
          onTerminar={() => { setBienvenida(null); setSeccion('hoy') }} />
      )}
    </div>
  )
}

type PropsMuesca = Pick<PropsOficio, 'plantilla' | 'plantillas' | 'capaPlantilla' | 'caracter' | 'tareas' | 'vivo' | 'carpeta' | 'onEncargar' | 'motores' | 'conexiones'> & {
  onConexiones(): void
  cuenta: { teNecesita: number; trabajando: number; paraRevisar: number }; porAclarar: number; fondo: FondoMuesca | null; ahora: number; conBarra: boolean; etiquetaSeccion?: string; onAbrirPlantilla?: () => void; lanzarConsejo?: (pregunta: string) => void
}
const Muesca = memo(function Muesca(p: PropsMuesca) {
  const [texto, setTexto] = useState('')
  const [menu, setMenu] = useState<'oficio' | 'ordenes' | 'carpeta' | null>(null)
  // una orden con campos abre su pequeño formulario debajo de la barra (los campos tienen tipo: texto, número o elección)
  const [orden, setOrden] = useState<{ comando: ComandoPlantilla; tarea: TareaPlantilla } | null>(null)
  const [valores, setValores] = useState<Record<string, string>>({})
  const [errores, setErrores] = useState<Record<string, string>>({})
  const campo = useRef<HTMLInputElement>(null)
  // Esme en la muesca: celebra lo que acaba de terminar bien (cuatro segundos), se asoma si algo te necesita y respira
  // mientras trabaja; si no pasa nada, quieta. La frase cambia con los hechos, no con el reloj.
  const antes = useRef<TareaTaller[]>([])
  const [celebrada, setCelebrada] = useState<string | null>(null)
  useEffect(() => {
    const [hecha] = recienTerminadas(antes.current, p.tareas)
    antes.current = p.tareas
    if (!hecha) return
    setCelebrada(hecha.titulo)
    const k = setTimeout(() => setCelebrada(null), 4000)
    return () => clearTimeout(k)
  }, [p.tareas])
  // lo que espera tu revisión también es una decisión tuya: Esme se asoma por las dos (lo que te necesita, contado por el
  // fondo, que es quien sabe qué está parado esperándote), y por lo que choca en tu memoria
  const decisiones = porDecidir(p.fondo, p.cuenta) + p.porAclarar
  const gesto = gestoDe({ vivo: p.vivo, teNecesita: decisiones, celebrando: celebrada !== null })
  const [confianza] = useState(() => conoceAEsme(primerUso(), Date.now()))   // el humor, a la semana de conocerla
  const frase = fraseDe(gesto, { teNecesita: decisiones, enMarcha: p.cuenta.trabajando, ...(celebrada ? { terminada: celebrada } : {}) }, p.tareas.length, confianza)
  const car = p.caracter ?? CARACTER_ESME
  // y a la derecha, lo que sigue sin ti (v1/muesca.ts): lo que trabaja, si sigue aunque cierres, y lo programado
  const linea = lineaDeLaMuesca(p.fondo, p.cuenta, { ahora: p.ahora, enMarcha: car.vocabulario['en-marcha'] })
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); campo.current?.focus() } }
    addEventListener('keydown', f); return () => removeEventListener('keydown', f)
  }, [])
  // cada orden del oficio es un comando que lanza una tarea con sus campos (la forma del kit); las de un paquete que se usa
  // llegarán cuando la app resuelva paquetes (fase 4): hoy solo se listan las que la propia plantilla trae
  const oficioEf = componer(p.plantilla, p.capaPlantilla ?? {}).oficio
  const ordenes = oficioEf.ordenes.flatMap((id) => {
    const comando = p.plantilla.contributes.commands.find((c) => c.id === id), tarea = comando && p.plantilla.contributes.tasks.find((t) => t.id === comando.task)
    return comando && tarea ? [{ comando, tarea }] : []
  })
  // lo que encargas dentro de una sección filtrada lleva su etiqueta: así aparece donde lo pediste
  const conSeccion = (e: string[] = []) => { const l = p.etiquetaSeccion && !e.includes(p.etiquetaSeccion) ? [...e, p.etiquetaSeccion] : e; return l.length ? l : undefined }
  const enviar = () => {
    const t = texto.trim()
    const c = t.match(/^\/(?:comparar|consejo)\s+(.+)/is)
    if (c && p.lanzarConsejo) { p.lanzarConsejo(c[1].trim()); setTexto(''); setMenu(null); return }
    if (!t || t.startsWith('/')) return
    setTexto(''); setMenu(null)
    // si el Taller no la acepta, lo escrito vuelve a la barra (el porqué lo dice el aviso)
    void p.onEncargar(t, conSeccion()).then((r) => { if (!r.ok) setTexto((x) => x || t) })
  }
  const etiquetasDe = (comando: ComandoPlantilla) => conSeccion(p.plantilla.contributes.tasks.find((t) => t.id === comando.task)?.tags)
  const elegir = (o: { comando: ComandoPlantilla; tarea: TareaPlantilla }) => {
    setMenu(null)
    if (!o.tarea.inputs?.length) { void p.onEncargar(o.tarea.prompt, etiquetasDe(o.comando)); return }
    setTexto(''); setOrden(o); setErrores({}); setValores(valoresDePartida(o.tarea))
  }
  const encargarOrden = () => {
    if (!orden) return
    const r = componerOrden(orden.tarea, valores)
    if (!r.ok) { setErrores(r.errores); return }
    void p.onEncargar(r.texto, etiquetasDe(orden.comando)); setOrden(null); setValores({}); setErrores({})
  }
  return (
    <header className="barra-ventana relative flex min-h-12 items-center gap-3 border-b border-linea px-4">
      <div className="relative">
        <button type="button" onClick={() => setMenu((m) => (m === 'oficio' ? null : 'oficio'))} aria-expanded={menu === 'oficio'}
          className="flex items-center gap-2 rounded-full border border-linea px-3 py-1.5 text-[13px] text-texto hover:border-linea-fuerte">
          <span className="size-2 rounded-full bg-acento" />{p.plantilla.name}<ChevronDown className="size-3.5 text-texto-3" />
        </button>
        {menu === 'oficio' && (
          <div role="menu" className="absolute top-full left-0 z-30 mt-2 grid w-72 gap-0.5 rounded-3 border border-linea bg-s1 p-1.5 shadow-flotante">
            {p.plantillas.map((x) => (
              <button key={x.id} type="button" role="menuitemradio" aria-checked={x.id === p.plantilla.id} onClick={() => { guardarPlantilla(x.id); setMenu(null) }}
                className={cn('grid gap-0.5 rounded-2 px-3 py-2 text-left hover:bg-s2', x.id === p.plantilla.id && 'bg-s2')}>
                <span className="text-[13.5px] text-texto">{x.name}</span><span className="text-[12px] text-texto-3">{x.description}</span>
              </button>
            ))}
            {p.onAbrirPlantilla && (
              <button type="button" onClick={() => { p.onAbrirPlantilla!(); setMenu(null) }} className="mt-1 border-t border-linea px-3 py-2 text-left text-[13px] text-acento hover:bg-s2">{vocablo('personalizarEspacio')}…</button>
            )}
          </div>
        )}
      </div>

      {/* Esme vive aquí: su punto, la barra de órdenes y lo que te necesita. En Inicio no: allí la caja es la del centro, con
          su proveedor y su carpeta, y dos cajas para lo mismo confunden */}
      {p.conBarra && <div className="absolute top-2 left-1/2 w-[min(580px,calc(100vw-740px))] max-lg:w-[min(580px,calc(100vw-300px))] -translate-x-1/2 max-md:static max-md:w-auto max-md:min-w-0 max-md:flex-1 max-md:translate-x-0">
        <div className="flex h-10 items-center gap-3 rounded-full border border-linea bg-s1 px-4 shadow-flotante focus-within:border-acento">
          <span role="img" className="-ml-1.5 grid place-items-center" aria-label={GESTO_DICHO[gesto]}><Personaje gesto={gesto} forma={p.caracter?.personaje} /></span>
          <input ref={campo} value={texto} aria-label="Pide algo a Esme"
            onChange={(e) => { setTexto(e.target.value); setMenu(e.target.value.startsWith('/') ? 'ordenes' : null) }}
            onKeyDown={(e) => { if (e.key === 'Enter') enviar(); if (e.key === 'Escape') { setMenu(null); setTexto('') } }}
            placeholder={frase} className="min-w-0 flex-1 bg-transparent text-[13.5px] text-texto text-ellipsis outline-none placeholder:text-texto-3" />
          {(texto.trim() && !texto.startsWith('/')) || /^\/(?:comparar|consejo)\s+\S/i.test(texto.trim())
            ? <button type="button" onClick={enviar} aria-label={vocablo('empezar')} className="grid size-7 place-items-center rounded-full bg-acento text-sobre-acento"><ArrowUp className="size-4" /></button>
            : linea && <span title={linea} className="max-w-[60%] shrink-0 truncate text-[12px] whitespace-nowrap text-texto-3 max-xl:hidden">{linea}</span>}
        </div>
        {menu === 'ordenes' && (
          <div role="listbox" aria-label="Órdenes de la plantilla" className="absolute top-full right-0 left-0 z-30 mt-2 grid gap-0.5 rounded-3 border border-linea bg-s1 p-1.5 shadow-flotante">
            {p.onAbrirPlantilla && ('/personalizar'.includes(texto.toLowerCase()) || '/plantilla'.includes(texto.toLowerCase())) && (
              <button type="button" role="option" aria-selected={false} onClick={() => { p.onAbrirPlantilla!(); setTexto(''); setMenu(null) }} className="grid gap-0.5 rounded-2 px-3 py-2 text-left hover:bg-s2">
                <span className="text-[13.5px] text-texto">/personalizar <span className="text-texto-2">{vocablo('personalizarEspacio')}</span></span>
                <span className="truncate text-[12px] text-texto-3">Cambia secciones, vocabulario, equipo, letra… o dile a Esme a qué te dedicas.</span>
              </button>
            )}
            {p.lanzarConsejo && (/^\/(?:comparar|consejo)/.test(texto.toLowerCase()) || '/comparar'.startsWith(texto.toLowerCase())) && (
              <button type="button" role="option" aria-selected={false} onClick={() => { setTexto('/comparar '); campo.current?.focus() }} className="grid gap-0.5 rounded-2 px-3 py-2 text-left hover:bg-s2">
                <span className="text-[13.5px] text-texto">/comparar <span className="text-texto-2">Pregunta a varias IAs</span></span>
                <span className="truncate text-[12px] text-texto-3">Escribe tu pregunta: Esme la lleva a varias de tus IAs y te enseña, lado a lado, lo que dice cada uno.</span>
              </button>
            )}
            {ordenes.length ? ordenes.filter((o) => (`/${o.comando.id} ${o.comando.title}`).toLowerCase().includes(texto.slice(1).toLowerCase())).map((o) => (
              <button key={o.comando.id} type="button" role="option" aria-selected={false} onClick={() => elegir(o)}
                className="grid gap-0.5 rounded-2 px-3 py-2 text-left hover:bg-s2">
                <span className="text-[13.5px] text-texto">/{o.comando.id} <span className="text-texto-2">{o.comando.title}</span></span>
                <span className="truncate text-[12px] text-texto-3">{o.tarea.prompt.replace(/\{\{\s*[^{}]*?\s*\}\}/g, '…')}</span>
              </button>
            )) : <span className="px-3 py-2 text-[13px] text-texto-3">Esta plantilla no trae órdenes.</span>}
          </div>
        )}
        {orden && (
          <form aria-label={orden.comando.title} onSubmit={(e) => { e.preventDefault(); encargarOrden() }} onKeyDown={(e) => { if (e.key === 'Escape') setOrden(null) }}
            className="absolute top-full right-0 left-0 z-30 mt-2 grid gap-3 rounded-3 border border-linea bg-s1 p-4 shadow-flotante">
            <span className="text-[13.5px] text-texto">/{orden.comando.id} <span className="text-texto-2">{orden.comando.title}</span></span>
            {orden.tarea.inputs?.map((c) => (
              <label key={c.key} className="grid gap-1 text-[12.5px] text-texto-2">
                {c.description.charAt(0).toUpperCase() + c.description.slice(1)}
                {c.type === 'choice'
                  ? <select id={`orden-${orden.comando.id}-${c.key}`} value={valores[c.key] ?? ''} onChange={(e) => setValores((v) => ({ ...v, [c.key]: e.target.value }))}
                      className="h-9 rounded-2 border border-linea bg-fondo px-2 text-[13.5px] text-texto">{c.options?.map((x) => <option key={x}>{x}</option>)}</select>
                  : <input id={`orden-${orden.comando.id}-${c.key}`} inputMode={c.type === 'number' ? 'decimal' : undefined} value={valores[c.key] ?? ''}
                      onChange={(e) => setValores((v) => ({ ...v, [c.key]: e.target.value }))} aria-invalid={!!errores[c.key]}
                      className={cn('h-9 rounded-2 border bg-fondo px-3 text-[13.5px] text-texto outline-none focus:border-acento', errores[c.key] ? 'border-peligro' : 'border-linea')} />}
                {errores[c.key] && <span className="text-[12px] text-peligro">{errores[c.key]}</span>}
              </label>
            ))}
            <div className="flex gap-2">
              <button type="submit" className="rounded-full bg-acento px-4 py-1.5 text-[13px] font-medium text-sobre-acento">{vocablo('empezar')}</button>
              <button type="button" onClick={() => setOrden(null)} className="rounded-full px-4 py-1.5 text-[13px] text-texto-2 hover:text-texto">Cancelar</button>
            </div>
          </form>
        )}
      </div>}

      {/* tus IAs, siempre a la vista: lo que le queda a cada una y lo que tiene entre manos */}
      <div className="ml-auto flex shrink-0 items-center gap-3">
        <TusIAs tareas={p.tareas} motores={p.motores} onAbrir={p.onConexiones} {...(p.conexiones ? { tarjetas: p.conexiones } : {})} />
        {p.carpeta && p.conBarra && <PastillaCarpeta carpeta={p.carpeta} abierta={menu === 'carpeta'} onAbrir={(a) => setMenu(a ? 'carpeta' : null)} />}
      </div>
    </header>
  )
})

// Dónde trabajan las tareas que encargas desde aquí, siempre a la vista: tu carpeta (en una copia) o una carpeta nueva.
function PastillaCarpeta({ carpeta, abierta, onAbrir }: { carpeta: CarpetaDeTrabajo; abierta: boolean; onAbrir(a: boolean): void }) {
  const nombre = carpeta.ruta ? nombreDeCarpeta(carpeta.ruta) : 'Carpeta nueva'
  const Icono = carpeta.ruta ? FolderOpen : FolderPlus
  return (
    <div className="relative shrink-0">
      <button type="button" onClick={() => onAbrir(!abierta)} aria-expanded={abierta} aria-haspopup="menu"
        aria-label={carpeta.ruta ? `Las tareas trabajan en una copia de «${nombre}»` : 'Las tareas empiezan en una carpeta nueva'} title={carpeta.ruta ?? 'Cada tarea empieza en una carpeta nueva y vacía'}
        className="flex items-center gap-2 rounded-full border border-linea px-3 py-1.5 text-[13px] text-texto hover:border-linea-fuerte">
        <Icono className="size-3.5 text-texto-3" strokeWidth={1.75} /><span className="max-w-[9rem] truncate max-lg:hidden">{nombre}</span><ChevronDown className="size-3.5 text-texto-3 max-lg:hidden" />
      </button>
      {abierta && (
        <div role="menu" onKeyDown={(e) => { if (e.key === 'Escape') onAbrir(false) }}
          className="absolute top-full right-0 z-30 mt-2 grid w-80 max-w-[calc(100vw-2rem)] gap-1 rounded-3 border border-linea bg-s1 p-1.5 shadow-flotante">
          <p className="m-0 px-3 pt-2 pb-1 text-[13px] leading-snug text-texto-2">
            {carpeta.ruta
              ? <>Lo que encargas trabaja en una copia de esta carpeta. Nada cambia en ella hasta que apliques los cambios.</>
              : <>Cada tarea empieza en una carpeta nueva y vacía. Elige una carpeta para que trabaje con tus ficheros.</>}
          </p>
          {carpeta.ruta && <p className="m-0 px-3 pb-1 font-mono text-[11.5px] break-all text-texto-3">{carpeta.ruta}</p>}
          <button type="button" role="menuitem" onClick={() => { onAbrir(false); carpeta.elegir() }} className="rounded-2 px-3 py-2 text-left text-[13.5px] text-texto hover:bg-s2">
            {carpeta.ruta ? 'Elegir otra carpeta…' : 'Elegir carpeta…'}
          </button>
          {carpeta.ruta && (
            <button type="button" role="menuitem" onClick={() => { onAbrir(false); carpeta.nueva() }} className="rounded-2 px-3 py-2 text-left text-[13.5px] text-texto-2 hover:bg-s2 hover:text-texto">
              Empezar cada tarea en una carpeta nueva
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** Una sección de tareas de la plantilla: las del Taller cuyo título o encargo nombra su filtro (o todas, sin filtro). */
function Lista({ asuntos, filtro, titulo, ahora, onAbrir }: { asuntos: TareaTaller[]; filtro?: string; titulo: string; ahora: number; onAbrir(id: string): void }) {
  const lista = filtrarTareas(asuntos, filtro, ahora).sort((a, b) => b.inicio - a.inicio)
  const f = filtro?.split(':')[1]?.replace(/-/g, ' ')
  return (
    <Pagina titulo={titulo} entrada={f ? `Lo que has pedido sobre «${f}», lo último primero.` : 'Todo lo que has pedido, lo último primero: ábrelo para ver qué hizo, qué cambió y lo que costó.'}>
      {!lista.length ? (
        <Vacio icono={LayoutList} titulo={f ? `Aún no hay tareas de «${f}»` : 'Aún no hay tareas'}>
          Pide algo en la barra de arriba. Cada tarea aparece aquí con su estado, la IA que la hizo y cuándo.
        </Vacio>
      ) : (
        <ol className="m-0 grid list-none gap-0 p-0">
          {lista.map((t) => (
            <li key={t.id}>
              <button type="button" onClick={() => onAbrir(t.id)} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-baseline gap-4 border-b border-linea px-1 py-3 text-left transition-colors hover:bg-s1">
                <span className="flex min-w-0 items-baseline gap-2"><span className="min-w-0 truncate text-[15px] text-texto">{t.titulo}</span><Etiquetas lista={t.etiquetas} /></span>
                <span className="text-[12.5px] whitespace-nowrap text-texto-3">{etiqueta(proveedorDe(t.motor, t.modelo, t.motorNombre))}, {haceCuanto(t.fin ?? t.inicio, ahora)}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </Pagina>
  )
}

/** Tu equipo: con qué trabaja Esme (tu suscripción, tu cuenta o tus claves), lo ocupado en su estado más urgente y lo libre,
 *  cada uno con su aparato; y lo que sabe el oficio. Nunca el nombre de un CLI: Esme es el harness (operador, 9-nov). */
const Equipo = memo(function Equipo({ plantilla, tareas, motores, cargados, escritorio, car }: { plantilla: PlantillaCasa; tareas: TareaTaller[]; motores: MotorTaller[]; cargados: boolean; escritorio: boolean; car: CaracterOficio }) {
  const conTrabajo = Object.values(tareas.reduce<Record<string, { id: string; nombre: string; estado: string; titulo: string }>>((acc, t) => {
    const p = proveedorDe(t.motor, t.modelo, t.motorNombre), a = acc[p.id]
    if (!a || URGENCIA.indexOf(t.estado as never) < URGENCIA.indexOf(a.estado as never)) acc[p.id] = { id: p.id, nombre: p.nombre, estado: t.estado, titulo: t.titulo }
    return acc
  }, {})).sort((a, b) => URGENCIA.indexOf(a.estado as never) - URGENCIA.indexOf(b.estado as never)).slice(0, 5)
  // lo libre, por proveedor: si Esme trabaja con una clave de OpenRouter, «Tus claves» ya está ocupado
  const ocupadas = new Set(tareas.filter((t) => conTrabajo.some((c) => c.id === proveedorDe(t.motor, t.modelo, t.motorNombre).id)).map((t) => t.motor))
  const libres = elegibles(motores, { conAgentes: true }).filter((e) => !conTrabajo.some((c) => c.id === e.id) && !ocupadas.has(e.motor)).map((e) => ({ id: e.id, nombre: e.nombre })).slice(0, Math.max(0, 5 - conTrabajo.length))
  const frase = (e: string) => ({ esperando: 'te espera', error: 'no pudo', trabajando: 'está trabajando', preparando: 'se prepara', lista: 'terminó', parada: 'está parada' } as Record<string, string>)[e] ?? e
  return (
    <aside aria-label={palabra(car, 'equipo')} className="grid min-h-0 content-start gap-5 overflow-auto border-l border-linea p-5 max-lg:hidden">
      <h2 className="m-0 text-[12.5px] font-medium text-texto-2">{palabra(car, 'equipo')}</h2>
      {/* los papeles de la plantilla son eso, papeles que toman tus motores: no se dibujan como máquinas paradas */}
      {car.equipo.map((m) => (
        <div key={m.id} className="grid gap-0.5 border-l-2 border-linea pl-3" title={m.caracter}>
          <div className="grid min-w-0 gap-0.5">
            <span className="text-[14px] text-texto">{m.nombre}</span>
            <span className="truncate text-[12.5px] text-texto-3">{m.rol}</span>
          </div>
        </div>
      ))}
      {(conTrabajo.length > 0 || libres.length > 0) && <h2 className="m-0 mt-1 text-[12.5px] font-medium text-texto-2">Con qué trabaja</h2>}
      {cargados && !conTrabajo.length && !libres.length && <p className="m-0 text-[13px] text-texto-3">{escritorio ? 'Aún no hay con qué trabajar: conecta tu suscripción de Claude o pega una clave en Ajustes.' : 'Las IAs trabajan desde la app de escritorio.'}</p>}
      {conTrabajo.map((g) => (
        <div key={g.id} className="grid grid-cols-[60px_minmax(0,1fr)] items-center gap-3">
          <Aparato estado={g.estado} ancho={56} etiqueta={`${g.nombre}: ${frase(g.estado)}`} />
          <div className="grid min-w-0 gap-0.5">
            <span className="text-[14px] text-texto">{g.nombre} <span className={cn('text-[12.5px]', g.estado === 'esperando' ? 'text-atencion' : g.estado === 'error' ? 'text-peligro' : 'text-texto-3')}>{frase(g.estado)}</span></span>
            <span className="truncate text-[12.5px] text-texto-3">{g.titulo}</span>
          </div>
        </div>
      ))}
      {libres.map((m) => (
        <div key={m.id} className="grid grid-cols-[60px_minmax(0,1fr)] items-center gap-3 opacity-75">
          <Aparato estado="parada" ancho={48} etiqueta={`${m.nombre}: libre`} />
          <span className="text-[13.5px] text-texto-2">{m.nombre} <span className="text-[12.5px] text-texto-3">está libre</span></span>
        </div>
      ))}
      {plantilla.recuerdos.length > 0 && <>
        <h2 className="m-0 mt-2 text-[12.5px] font-medium text-texto-2">Lo que ya sabe</h2>
        <ul className="m-0 grid list-none gap-2 p-0">{plantilla.recuerdos.map((r) => <li key={r.id} className="rounded-2 bg-s1 px-3 py-2 text-[13px] text-texto-2">{r.texto}</li>)}</ul>
      </>}
    </aside>
  )
})

/** Las etiquetas de una tarea, como marcas pequeñas; sin etiquetas, nada. */
export function Etiquetas({ lista }: { lista?: string[] }) {
  if (!lista?.length) return null
  return <span className="flex shrink-0 flex-wrap gap-1">{lista.map((e) => <span key={e} className="rounded-full border border-linea px-2 py-px font-mono text-[11px] text-texto-3">#{e}</span>)}</span>
}
