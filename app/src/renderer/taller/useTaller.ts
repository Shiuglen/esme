// Estado del Taller en la interfaz: motores, tareas, la línea de tiempo de cada una y las acciones.
// Los eventos llegan numerados (n): se aplican en orden y sin duplicar; si falta alguno, se recarga el historial.
// Se aplican en lote, una vez por fotograma, para que una ráfaga de texto no repinte la página cien veces.
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { bridge, EVENTO_MOTORES, type EventoTaller, type MotorTaller, type ResultadoTaller, type TareaTaller, type AccesoTarea } from '../lib/bridge'
import { aplicar, aplicarLote, plegar, type ItemLinea } from './linea'
import { Cola, type Entrada } from './cola'
import { activa } from './vista'

type Llegado = { n: number; e: EventoTaller }

export function useTaller() {
  const [motores, setMotores] = useState<MotorTaller[]>([])
  // hasta que llega la primera lista, «no hay motores» no es verdad todavía: nadie debe decirlo
  const [motoresCargados, setMotoresCargados] = useState(false)
  const [tareas, setTareas] = useState<TareaTaller[]>([])
  const [lineas, setLineas] = useState<Record<string, ItemLinea[]>>({})
  const aplicados = useRef(new Map<string, number>())          // el siguiente n que espera cada tarea
  const pendientes = useRef(new Map<string, Llegado[]>())      // llegados mientras se carga su historial
  const cargando = useRef(new Set<string>())
  const cola = useRef<Cola<EventoTaller> | null>(null)
  const inicioTurno = useRef(new Map<string, number>())

  // La cola vive fuera del estado: el estado guarda lo pintado, la cola lo que todavía no se pintó.
  const vaciar = useCallback((lote: Entrada<EventoTaller>[]) => {
    // Por tarea, y en un solo lote: aplicar evento a evento copiaba la línea entera cada vez
    // (78.000 eventos × 17.000 elementos = mil millones de copias: 2,7 GB de montón y un núcleo).
    const porTarea = new Map<string, EventoTaller[]>()
    for (const { id, e } of lote) {
      const losDeEsta = porTarea.get(id)
      if (losDeEsta) losDeEsta.push(e)
      else porTarea.set(id, [e])
    }
    setLineas((prev) => {
      const sig = { ...prev }
      for (const [id, eventos] of porTarea) sig[id] = aplicarLote(sig[id] ?? [], eventos)
      return sig
    })
  }, [])
  const encolar = useCallback((id: string, e: EventoTaller) => {
    if (e.tipo === 'usuario') inicioTurno.current.set(id, Date.now())
    if (!cola.current) {
      cola.current = new Cola<EventoTaller>({
        fotograma: (t) => requestAnimationFrame(t),
        reloj: (t, ms) => window.setTimeout(t, ms),
        cancelarFotograma: (i) => cancelAnimationFrame(i),
        cancelarReloj: (i) => clearTimeout(i),
      }, vaciar)
    }
    cola.current.meter(id, e)
  }, [vaciar])

  const cargar = useCallback(async (id: string) => {
    if (cargando.current.has(id) || aplicados.current.has(id)) return
    cargando.current.add(id)
    try {
      const hist = await bridge.taller.eventos(id)
      const resto = (pendientes.current.get(id) ?? []).filter((p) => p.n >= hist.length).sort((a, b) => a.n - b.n)
      pendientes.current.delete(id)
      cola.current?.quitar(id)                            // lo encolado ya viene en el historial
      aplicados.current.set(id, resto.length ? resto[resto.length - 1].n + 1 : hist.length)
      for (const p of resto) if (p.e.tipo === 'usuario') inicioTurno.current.set(id, Date.now())
      setLineas((prev) => ({ ...prev, [id]: aplicarLote(plegar(hist), resto.map((p) => p.e)) }))
    } finally { cargando.current.delete(id) }
  }, [])

  const recibir = useCallback(({ id, n, evento }: { id: string; n: number; evento: EventoTaller }) => {
    const esperado = aplicados.current.get(id)
    if (esperado === undefined) {
      if (n === 0 && !cargando.current.has(id)) { aplicados.current.set(id, 1); encolar(id, evento); return }   // tarea nueva: empieza en blanco
      pendientes.current.set(id, [...(pendientes.current.get(id) ?? []), { n, e: evento }])
      void cargar(id)
      return
    }
    if (n < esperado) return                                     // repetido
    if (n > esperado) {                                          // hueco: se recarga el historial entero
      aplicados.current.delete(id); pendientes.current.set(id, [{ n, e: evento }]); void cargar(id)
      return
    }
    aplicados.current.set(id, n + 1)
    encolar(id, evento)
  }, [cargar, encolar])

  useEffect(() => {
    void bridge.taller.lista().then((ts) => {
      setTareas((v) => { const ya = new Map(v.map((t) => [t.id, t])); return [...ts.map((t) => ya.get(t.id) ?? t), ...v.filter((t) => !ts.some((x) => x.id === t.id))] })
      for (const t of ts) if (activa(t)) void cargar(t.id)
    })
    const offs = [
      bridge.taller.onCambio((t) => setTareas((v) => { const i = v.findIndex((x) => x.id === t.id); if (i < 0) return [t, ...v]; const c = v.slice(); c[i] = t; return c })),
      bridge.taller.onQuitada((id) => {
        setTareas((v) => v.filter((x) => x.id !== id))
        setLineas((prev) => { const { [id]: _fuera, ...resto } = prev; return resto })
        aplicados.current.delete(id); pendientes.current.delete(id)
      }),
      bridge.taller.onEvento(recibir),
    ]
    return () => { offs.forEach((o) => o()); cola.current?.soltar(); cola.current = null }
  }, [cargar, recibir])

  // Solo en desarrollo: inyectar tareas de muestra para revisar la vista en todos sus estados.
  useEffect(() => {
    if (!import.meta.env.DEV) return
    const w = window as unknown as { __tallerDemo?: (ts: TareaTaller[], ev?: Record<string, EventoTaller[]>) => void }
    w.__tallerDemo = (ts, ev) => {
      setTareas(ts)
      if (ev) setLineas(Object.fromEntries(Object.entries(ev).map(([k, v]) => [k, plegar(v)])))
      for (const t of ts) aplicados.current.set(t.id, Number.MAX_SAFE_INTEGER)
    }
    return () => { delete w.__tallerDemo }
  }, [])

  const hecho = (r: ResultadoTaller, ok?: string) => { if (!r.ok) toast.error(r.error); else if (ok) toast(ok); return r.ok }
  // Los motores cambian sin que el Taller se entere: pegas una clave (Esme misma ya puede trabajar), instalas un agente
  // desde la Tienda o desde tu terminal. Se vuelven a pedir cuando la app lo avisa y al volver a la ventana (como mucho
  // una vez cada 30 s: la lista mira el PATH, el registro y los paquetes de npm).
  useEffect(() => {
    let ultima = 0
    let vivo = true
    const pedir = () => {
      ultima = Date.now()
      void bridge.taller.motores()
        .then((ms) => { if (vivo) { setMotores(ms); setMotoresCargados(true) } })
        .catch(() => { if (vivo) setMotoresCargados(true) })
    }
    const alVolver = () => { if (Date.now() - ultima > 30_000) pedir() }
    pedir()
    window.addEventListener(EVENTO_MOTORES, pedir)
    window.addEventListener('focus', alVolver)
    return () => { vivo = false; window.removeEventListener(EVENTO_MOTORES, pedir); window.removeEventListener('focus', alVolver) }
  }, [])

  return {
    motores, motoresCargados, tareas, lineas, inicioTurno: inicioTurno.current, cargar,
    crear: async (p: { motor: string; carpeta: string | null; texto: string; config: Record<string, string>; arena?: string; acceso?: AccesoTarea; rol?: string; origen?: string }) => {
      const r = await bridge.taller.crear(p)
      if (!r.ok) { toast.error(r.error); return null }
      setTareas((v) => (v.some((x) => x.id === r.tarea.id) ? v : [r.tarea, ...v]))
      return r.tarea.id
    },
    etiquetar: async (id: string, etiquetas: string[]) => hecho(await bridge.taller.etiquetar(id, etiquetas)),
    // El Deshacer de «Aprendí: …»: la línea de la tarea lo cuenta al llegar el evento «olvidado».
    olvidarAprendido: async (id: string, memoria: string) => hecho(await bridge.taller.olvidarAprendido(id, memoria), 'Olvidado: ya no está en tu memoria.'),
    seguir: async (id: string, texto: string) => hecho(await bridge.taller.seguir(id, texto)),
    corregir: async (id: string, texto: string) => hecho(await bridge.taller.corregir(id, texto)),
    // El relevo a mano: lo hecho pasa al motor que elegiste; devuelve la tarea nueva para abrirla.
    relevarA: async (id: string, motor: string, modelo?: string | null) => {
      const r = await bridge.taller.relevarA(id, motor, modelo)
      if (!r.ok) { toast.error(r.error); return null }
      setTareas((v) => (v.some((x) => x.id === r.tarea.id) ? v : [r.tarea, ...v]))
      return r.tarea.id
    },
    responder: (id: string, opcion: string) => { void bridge.taller.responder(id, opcion) },
    parar: async (id: string) => hecho(await bridge.taller.parar(id)),
    descartar: async (id: string) => hecho(await bridge.taller.descartar(id), 'Copia descartada: su carpeta y su rama ya no existen.'),
    configurar: async (id: string, opcion: string, valor: string) => hecho(await bridge.taller.configurar(id, opcion, valor)),
    abrir: (id: string) => { void bridge.taller.abrir(id) },
    aplicar: async (id: string, deshacer: () => void, forzar = false) => {
      const r = await bridge.taller.aplicar(id, forzar)
      if (!r.ok) { toast.error(r.error, r.ficheros?.length ? { description: r.ficheros.slice(0, 6).join(', ') + (r.ficheros.length > 6 ? '…' : '') } : undefined); return false }
      // «sin commitear» solo dice algo en un repositorio; en una carpeta cualquiera, lo que importa es que se puede deshacer
      const repo = tareas.find((x) => x.id === id)?.copia?.repo
      toast(`${r.ficheros} ${r.ficheros === 1 ? 'fichero aplicado' : 'ficheros aplicados'} a tu carpeta`, { description: repo ? 'Quedan como cambios sin commitear.' : 'Si no era esto, Deshacer la deja como estaba.', action: { label: 'Deshacer', onClick: deshacer } })
      return true
    },
    // El consejo antes de aplicar: tarda lo que tarden los revisores; su decisión queda en la tarea (t.consejo).
    consejo: async (id: string) => {
      const r = await bridge.taller.consejo(id)
      if (!r.ok) { toast.error(r.error); return false }
      const c = r.consejo
      if (c.estado === 'aprobado') toast.success(c.frase)
      else if (c.estado === 'bloqueado') toast.warning(c.frase, { description: 'Lee sus motivos; si aun así quieres, puedes aplicarlo de todos modos.' })
      else toast(c.frase)
      return true
    },
    deshacer: async (id: string) => {
      const r = await bridge.taller.deshacer(id)
      if (!r.ok) { toast.error(r.error, r.ficheros?.length ? { description: r.ficheros.slice(0, 6).join(', ') } : undefined); return false }
      toast('Deshecho: tu carpeta está como antes.')
      return true
    },
    /** Los puntos de la tarea: un commit por turno, con su número. */
    puntos: async (id: string) => bridge.taller.puntos(id),
    /** Volver a un punto: la copia queda como estaba al terminar ese turno. */
    deshacerTurno: async (id: string, sha: string, n: number) => {
      const r = await bridge.taller.deshacerTurno(id, sha)
      if (!r.ok) { toast.error(r.error); return false }
      toast(`La copia vuelve al turno ${n}`, { description: 'Tu carpeta no se toca.' })
      return true
    },
    /** Deshacer el último turno, sin tener que saber qué punto es cuál. */
    deshacerUltimoTurno: async (id: string) => {
      const r = await bridge.taller.deshacerUltimoTurno(id)
      if (!r.ok) { toast.error(r.error); return false }
      toast(`Deshecho el último turno: la copia vuelve al turno ${r.turno}`, { description: 'Tu carpeta no se toca.' })
      return true
    },
    guardarRama: async (id: string) => {
      const r = await bridge.taller.guardarRama(id)
      if (!r.ok) { toast.error(r.error); return false }
      toast('Guardada en su rama', { description: `Commit ${r.commit.slice(0, 7)}: fusiónala cuando quieras.` })
      return true
    },
    exportar: async (id: string) => {
      const r = await bridge.taller.exportar(id)
      if (!r.ok) { if (r.error !== 'cancelado') toast.error(r.error); return false }
      toast('Guardada como proyecto')
      return true
    },
  }
}
