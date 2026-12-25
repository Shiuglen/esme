// La puerta de fuera, sin protocolo: lo que otra IA (Claude Code, Codex, un agente A2A, y luego Telegram o el móvil) puede
// pedirle a Esme sobre sus tareas. «Hazlo comprobado» y luego mira cómo va, espera, aplica, deshace o para.
//
// No sabe de HTTP, de MCP ni de A2A: esos son traductores (mcp.ts, a2a.ts) por encima de este núcleo. Tampoco sabe de
// Electron: el Taller, la política y la pregunta a la persona llegan inyectados (puerta/servicio.ts los junta).
//
// Tres reglas:
// - **Cada programa ve solo lo suyo.** Una tarea pedida por la puerta lleva su origen (quién la pidió); lo demás no
//   existe para quien llama (ni las tareas de la persona ni las de otro programa): «no la encuentro», sin pistas.
// - **El recibo es lo que se vio, no lo que se dijo** (taller/recibo.ts). Mientras trabaja, el recibo está pendiente.
// - **Quien manda es la persona.** Llevar cambios a su carpeta va por la política (nunca, preguntándole o siempre), y un
//   permiso que pide la tarea solo lo da ella en Esme: la IA de fuera no puede contestarlo por ella.
import type { Tarea } from '../taller/taller'
import { reciboDe, SIN_COMPROBAR, type EstadoRecibo } from '../taller/recibo'
import type { NivelEsfuerzo } from '../esfuerzo/niveles'
import { carpetaPermitida, esfuerzoPermitido, origenDe, puedeEmpezar, quienPidio, type PoliticaPuerta } from './politica'
import { VetoDeOrganizacion } from '../empresa/gancho'

/** Lo que el núcleo lee de una tarea: lo justo, para que un Taller falso de prueba sea corto. */
export type VistaTarea = Pick<Tarea, 'id' | 'titulo' | 'estado' | 'carpeta' | 'inicio' | 'motorNombre' | 'modelo' | 'cambios' | 'uso' | 'permiso'>
  & Partial<Pick<Tarea, 'fin' | 'error' | 'origen' | 'recibo' | 'comprobacion' | 'trabajoMs' | 'aplicada' | 'respuesta' | 'esfuerzo'>>
type Fallo = { ok: false; error: string }
/** Lo que el núcleo necesita del Taller (ipc-taller.ts lo da con el de verdad; las pruebas, con uno falso). */
export type TallerPuerta = {
  lista(): VistaTarea[]
  encargar(p: { texto: string; carpeta: string | null; esfuerzo?: NivelEsfuerzo; origen: string }): Promise<{ id: string }>
  aplicar(id: string): Promise<{ ok: true; ficheros: number } | Fallo>
  deshacer(id: string): Promise<{ ok: true } | Fallo>
  parar(id: string): Promise<void>
  diff(id: string): Promise<{ texto: string; truncado: boolean }>
  /** Oír los cambios: el Taller emite ('cambio', tarea) cada vez que una cambia. Devuelve cómo dejar de oír. */
  oir(fn: (canal: string, dato: unknown) => void): () => void
}
export type Quien = { id: string; nombre: string }
export type DepsNucleo = {
  taller: TallerPuerta
  politica(): PoliticaPuerta
  /** Resolver enlaces de una ruta (fs.realpathSync); sin él, la ruta tal cual. */
  real?: (ruta: string) => string
  /** Preguntarle a la persona si se llevan los cambios a su carpeta (con aplicar = 'preguntar'). true: sí. */
  preguntar?: (p: { tarea: VistaTarea; quien: Quien }) => Promise<boolean>
  ahora?: () => number
}

/** El estado como lo entiende quien llama. `te-necesita`: espera un permiso que solo da la persona, en Esme. */
export type EstadoFuera = 'trabajando' | 'te-necesita' | 'para-revisar' | 'fallo' | 'parada'
export type AccionFuera = 'esperar' | 'ver' | 'parar' | 'aplicar' | 'deshacer'
/** El recibo hacia fuera: el de la tarea, o `pendiente` mientras trabaja (todavía no hay nada que demostrar). */
export type ReciboFuera = { estado: EstadoRecibo | 'pendiente'; frase: string; prueba?: string }
export type AplicacionFuera = { estado: 'pedida' | 'rechazada' | 'aplicada' | 'fallo'; frase: string; ficheros?: number }
export type TareaFuera = {
  id: string; titulo: string; estado: EstadoFuera
  /** Ya no va a cambiar sola: para revisar, falló o parada. */
  final: boolean
  frase: string
  pidio: string
  recibo: ReciboFuera
  carpeta: string | null
  ia: string; modelo: string | null; esfuerzo?: NivelEsfuerzo
  cambios: { ficheros: number; mas: number; menos: number; lista: { ruta: string; mas: number; menos: number }[]; recortada: boolean } | null
  diff?: { texto: string; truncado: boolean }
  coste: { cantidad: number; moneda: string } | null
  fichas: { entrada: number; salida: number }
  tiempoMs: number
  aplicacion: AplicacionFuera | null
  respuesta?: string
  puedes: AccionFuera[]
}
export type Res<T> = ({ ok: true } & T) | (Fallo & { codigo: CodigoFallo })
/** Para que cada protocolo traduzca el fallo a su error: no está, no se deja, no vale lo pedido, o no se pudo. */
export type CodigoFallo = 'no-encontrada' | 'apagada' | 'rechazada' | 'invalida' | 'fallo'

export const MAX_TEXTO = 20_000
export const MAX_DIFF = 8_000
export const MAX_FICHEROS = 50
export const MAX_ESPERA_MS = 10 * 60_000
export const MAX_RECIENTES = 20
const ACTIVAS: readonly Tarea['estado'][] = ['preparando', 'trabajando', 'esperando']

/** El estado de una tarea, como lo ve quien la pidió. */
export function estadoFuera(t: Pick<VistaTarea, 'estado'>): EstadoFuera {
  switch (t.estado) {
    case 'preparando': case 'trabajando': return 'trabajando'
    case 'esperando': return 'te-necesita'
    case 'lista': return 'para-revisar'
    case 'error': return 'fallo'
    default: return 'parada'
  }
}
export const esFinal = (e: EstadoFuera): boolean => e === 'para-revisar' || e === 'fallo' || e === 'parada'

function reciboFuera(t: VistaTarea): ReciboFuera {
  if (ACTIVAS.includes(t.estado)) return { estado: 'pendiente', frase: 'Aún trabaja: el recibo llega al acabar.' }
  const r = t.recibo ?? (t.estado === 'lista' ? reciboDe(t.comprobacion ?? SIN_COMPROBAR, t.cambios) : undefined)
  if (r) return { estado: r.estado, frase: r.frase, ...(r.prueba ? { prueba: r.prueba } : {}) }
  return { estado: 'sin-pruebas', frase: t.estado === 'error' ? 'No terminó: no hay nada comprobado.' : 'Se paró antes de acabar: no hay nada comprobado.' }
}

function fraseDe(t: VistaTarea, e: EstadoFuera): string {
  switch (e) {
    case 'trabajando': return `Trabaja en ello (${t.motorNombre}).`
    case 'te-necesita': return `Espera un permiso de la persona en Esme${t.permiso?.titulo ? `: «${t.permiso.titulo}»` : ''}. Solo ella puede darlo.`
    case 'para-revisar': return t.aplicada ? 'Terminó y sus cambios ya están en la carpeta.' : 'Terminó: sus cambios esperan en una copia aparte, sin tocar la carpeta.'
    case 'fallo': return `No terminó: ${t.error ?? 'algo falló'}.`
    default: return 'Se paró antes de acabar.'
  }
}

export function crearNucleo(d: DepsNucleo) {
  const ahora = d.ahora ?? Date.now
  // lo que se ha pedido aplicar desde fuera (con 'preguntar', mientras la persona contesta) y cómo acabó
  const aplicaciones = new Map<string, AplicacionFuera>()
  // crear tareas va de una en una: así el tope a la vez cuenta bien aunque lleguen varias peticiones juntas
  let cola: Promise<unknown> = Promise.resolve()

  const suya = (id: unknown, quien: Quien): VistaTarea | null => {
    if (typeof id !== 'string' || !id) return null
    const t = d.taller.lista().find((x) => x.id === id)
    return t && quienPidio(t.origen)?.id === quien.id ? t : null
  }
  const noEsta = (id: unknown) => ({ ok: false as const, codigo: 'no-encontrada' as const, error: `No encuentro la tarea «${String(id)}» entre las que has pedido tú.` })
  const apagada = () => (!d.politica().encendida ? { ok: false as const, codigo: 'apagada' as const, error: 'La puerta de Esme está apagada: la persona la enciende en Esme.' } : null)
  const activasDeFuera = () => d.taller.lista().filter((t) => quienPidio(t.origen) && ACTIVAS.includes(t.estado)).length

  function acciones(t: VistaTarea, e: EstadoFuera, p: PoliticaPuerta): AccionFuera[] {
    const out: AccionFuera[] = ['ver']
    if (!esFinal(e)) out.push('esperar', 'parar')
    const conCambios = (t.cambios?.ficheros ?? 0) > 0 && t.carpeta !== null
    if (e === 'para-revisar' && conCambios && !t.aplicada && p.aplicar !== 'nunca' && aplicaciones.get(t.id)?.estado !== 'pedida') out.push('aplicar')
    if (t.aplicada?.modo === 'carpeta') out.push('deshacer')
    return out
  }

  function vista(t: VistaTarea, diff?: { texto: string; truncado: boolean }): TareaFuera {
    const e = estadoFuera(t)
    const lista = t.cambios?.lista ?? []
    const aplicada = t.aplicada?.modo === 'carpeta' ? { estado: 'aplicada' as const, frase: `Aplicada a la carpeta (${t.aplicada.ficheros} ficheros).`, ficheros: t.aplicada.ficheros } : null
    return {
      id: t.id, titulo: t.titulo, estado: e, final: esFinal(e), frase: fraseDe(t, e), pidio: quienPidio(t.origen)?.nombre ?? '',
      recibo: reciboFuera(t), carpeta: t.carpeta, ia: t.motorNombre, modelo: t.modelo, ...(t.esfuerzo ? { esfuerzo: t.esfuerzo } : {}),
      cambios: t.cambios ? { ficheros: t.cambios.ficheros, mas: t.cambios.mas, menos: t.cambios.menos,
        lista: lista.slice(0, MAX_FICHEROS).map((f) => ({ ruta: f.ruta, mas: f.mas, menos: f.menos })), recortada: lista.length > MAX_FICHEROS } : null,
      ...(diff ? { diff } : {}),
      coste: t.uso.coste ? { ...t.uso.coste } : null,
      fichas: { entrada: t.uso.entrada, salida: t.uso.salida },
      tiempoMs: t.trabajoMs ?? Math.max(0, (t.fin ?? ahora()) - t.inicio),
      aplicacion: aplicada ?? aplicaciones.get(t.id) ?? null,
      ...(t.respuesta ? { respuesta: t.respuesta } : {}),
      puedes: acciones(t, e, d.politica()),
    }
  }

  async function diffDe(id: string): Promise<{ texto: string; truncado: boolean }> {
    try {
      const r = await d.taller.diff(id)
      return r.texto.length > MAX_DIFF ? { texto: r.texto.slice(0, MAX_DIFF), truncado: true } : r
    } catch { return { texto: '', truncado: false } }
  }

  return {
    /** «Hazlo comprobado»: crea la tarea en una copia aislada y devuelve su id sin esperar. */
    async hazlo(p: { texto: unknown; carpeta?: unknown; esfuerzo?: unknown; quien: Quien }): Promise<Res<{ id: string; titulo: string; aviso?: string }>> {
      const off = apagada(); if (off) return off
      const pol = d.politica()
      if (typeof p.texto !== 'string' || !p.texto.trim()) return { ok: false, codigo: 'invalida', error: 'Di qué hay que hacer: la tarea va en texto.' }
      if (p.texto.length > MAX_TEXTO) return { ok: false, codigo: 'invalida', error: `La tarea es demasiado larga (${MAX_TEXTO} caracteres como mucho).` }
      const c = carpetaPermitida(pol, p.carpeta, d.real)
      if (!c.ok) return { ok: false, codigo: 'rechazada', error: c.error }
      const e = esfuerzoPermitido(pol, p.esfuerzo)
      if (!e.ok) return { ok: false, codigo: 'invalida', error: e.error }
      const crear = async (): Promise<Res<{ id: string; titulo: string; aviso?: string }>> => {
        const cupo = puedeEmpezar(d.politica(), activasDeFuera())
        if (!cupo.ok) return { ok: false, codigo: 'rechazada', error: cupo.error }
        try {
          const { id } = await d.taller.encargar({ texto: (p.texto as string).trim(), carpeta: c.carpeta, ...(e.esfuerzo ? { esfuerzo: e.esfuerzo } : {}), origen: origenDe(p.quien) })
          const t = d.taller.lista().find((x) => x.id === id)
          return { ok: true, id, titulo: t?.titulo ?? (p.texto as string).trim().slice(0, 60),
            ...(e.recortado ? { aviso: `El esfuerzo pedido pasa del tope que puso la persona: se hará con «${e.esfuerzo}».` } : {}) }
        } catch (err) {
          // una regla de la organización de la persona es un «no», no un fallo (empresa/gancho.ts)
          return { ok: false, codigo: err instanceof VetoDeOrganizacion ? 'rechazada' : 'fallo', error: err instanceof Error ? err.message : String(err) }
        }
      }
      const r = cola.then(crear, crear)
      cola = r
      return r
    },

    /** Cómo va una tarea: estado, recibo, ficheros, diff recortado, coste, tiempo y qué se puede hacer ahora. */
    async ver(id: unknown, quien: Quien, o: { diff?: boolean } = {}): Promise<Res<{ tarea: TareaFuera }>> {
      const off = apagada(); if (off) return off
      const t = suya(id, quien)
      if (!t) return noEsta(id)
      const conDiff = o.diff !== false && (t.cambios?.ficheros ?? 0) > 0 && !ACTIVAS.includes(t.estado)
      return { ok: true, tarea: vista(t, conDiff ? await diffDe(t.id) : undefined) }
    },

    /** Espera a que la tarea deje de trabajar (acabe, falle, se pare o necesite a la persona), o al plazo. Oye los
     *  cambios del Taller: no pregunta en bucle. */
    async esperar(id: unknown, quien: Quien, ms: unknown): Promise<Res<{ tarea: TareaFuera; agotado: boolean }>> {
      const off = apagada(); if (off) return off
      if (!suya(id, quien)) return noEsta(id)
      const plazo = typeof ms === 'number' && Number.isFinite(ms) ? Math.max(0, Math.min(ms, MAX_ESPERA_MS)) : 0
      const sigue = () => { const t = suya(id, quien); return !!t && estadoFuera(t) === 'trabajando' }
      let agotado = false
      if (sigue() && plazo > 0) {
        await new Promise<void>((listo) => {
          let reloj: ReturnType<typeof setTimeout> | undefined = undefined
          const dejar = d.taller.oir((canal, dato) => {
            if (canal !== 'cambio' && canal !== 'quitada') return
            if (canal === 'cambio' && (dato as { id?: string } | null)?.id !== id) return
            if (!sigue()) { if (reloj) clearTimeout(reloj); dejar(); listo() }
          })
          reloj = setTimeout(() => { agotado = true; dejar(); listo() }, plazo)
          if (!sigue()) { clearTimeout(reloj); dejar(); listo() }   // por si cambió entre mirar y empezar a oír
        })
      } else if (sigue()) agotado = true
      const t = suya(id, quien)
      if (!t) return noEsta(id)
      const conDiff = (t.cambios?.ficheros ?? 0) > 0 && !ACTIVAS.includes(t.estado)
      return { ok: true, tarea: vista(t, conDiff ? await diffDe(t.id) : undefined), agotado }
    },

    /** Llevar los cambios a la carpeta de la persona, según su política: nunca, preguntándole o siempre. */
    async aplicar(id: unknown, quien: Quien): Promise<Res<{ tarea: TareaFuera }>> {
      const off = apagada(); if (off) return off
      const t = suya(id, quien)
      if (!t) return noEsta(id)
      const pol = d.politica()
      if (pol.aplicar === 'nunca') return { ok: false, codigo: 'rechazada', error: 'La persona no deja aplicar cambios desde fuera: los revisa y los aplica ella en Esme. Te paso el recibo y el diff con ver_tarea.' }
      if (t.carpeta === null) return { ok: false, codigo: 'rechazada', error: 'Esta tarea trabajó en una carpeta nueva: no hay carpeta de la persona donde aplicar.' }
      if (estadoFuera(t) !== 'para-revisar') return { ok: false, codigo: 'rechazada', error: 'Aún no ha terminado: espera a que acabe y mira su recibo.' }
      if (t.aplicada) return { ok: false, codigo: 'rechazada', error: 'Ya está aplicada.' }
      const llevar = async (): Promise<AplicacionFuera> => {
        const r = await d.taller.aplicar(t.id).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }))
        const a: AplicacionFuera = r.ok ? { estado: 'aplicada', frase: `Aplicada a la carpeta (${r.ficheros} ficheros).`, ficheros: r.ficheros } : { estado: 'fallo', frase: r.error }
        aplicaciones.set(t.id, a)
        return a
      }
      if (pol.aplicar === 'siempre') {
        const a = await llevar()
        if (a.estado === 'fallo') return { ok: false, codigo: 'fallo', error: a.frase }
        return { ok: true, tarea: vista(suya(t.id, quien) ?? t) }
      }
      // preguntar: se le pregunta a la persona y se contesta ya; cómo acabó se ve luego con ver_tarea
      if (aplicaciones.get(t.id)?.estado === 'pedida') return { ok: true, tarea: vista(t) }
      if (!d.preguntar) return { ok: false, codigo: 'rechazada', error: 'Esme no puede preguntarle a la persona ahora: que lo aplique ella en Esme.' }
      aplicaciones.set(t.id, { estado: 'pedida', frase: 'Se lo he preguntado a la persona: lo verás con ver_tarea cuando conteste.' })
      void d.preguntar({ tarea: t, quien }).then(
        async (si) => { if (si) await llevar(); else aplicaciones.set(t.id, { estado: 'rechazada', frase: 'La persona dijo que no: los cambios siguen en su copia.' }) },
        () => { aplicaciones.set(t.id, { estado: 'rechazada', frase: 'La persona no contestó: los cambios siguen en su copia.' }) })
      return { ok: true, tarea: vista(t) }
    },

    /** Quitar de la carpeta lo que se aplicó. Deshacer siempre se deja: devuelve la carpeta a como estaba. */
    async deshacer(id: unknown, quien: Quien): Promise<Res<{ tarea: TareaFuera }>> {
      const off = apagada(); if (off) return off
      const t = suya(id, quien)
      if (!t) return noEsta(id)
      const r = await d.taller.deshacer(t.id).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }))
      if (!r.ok) return { ok: false, codigo: 'rechazada', error: r.error }
      aplicaciones.delete(t.id)
      return { ok: true, tarea: vista(suya(t.id, quien) ?? t) }
    },

    /** Parar una tarea que trabaja. Si ya acabó, no hace nada (y lo dice su estado). */
    async parar(id: unknown, quien: Quien): Promise<Res<{ tarea: TareaFuera }>> {
      const off = apagada(); if (off) return off
      const t = suya(id, quien)
      if (!t) return noEsta(id)
      if (ACTIVAS.includes(t.estado)) await d.taller.parar(t.id).catch(() => undefined)
      return { ok: true, tarea: vista(suya(t.id, quien) ?? t) }
    },

    /** Las últimas tareas que pidió este programa, la más nueva primero. */
    recientes(quien: Quien): Res<{ tareas: TareaFuera[] }> {
      const off = apagada(); if (off) return off
      const suyas = d.taller.lista().filter((t) => quienPidio(t.origen)?.id === quien.id).sort((a, b) => b.inicio - a.inicio).slice(0, MAX_RECIENTES)
      return { ok: true, tareas: suyas.map((t) => vista(t)) }
    },

    /** Para la persona (la ventana): todas las tareas pedidas desde fuera, con quién las pidió. */
    deFuera(): TareaFuera[] {
      return d.taller.lista().filter((t) => quienPidio(t.origen)).sort((a, b) => b.inicio - a.inicio).slice(0, 50).map((t) => vista(t))
    },
  }
}
export type Nucleo = ReturnType<typeof crearNucleo>
