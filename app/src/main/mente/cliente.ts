// LA PUERTA: la única forma de hablar con el cerebro (que es Python). Aquí vive todo lo que se sabe del contrato:
// rutas, token, tiempos y errores. Si otro fichero necesita al cerebro, pasa por aquí; si no, no lo necesita.
//
// El contrato es una spec abierta (`estandar/cerebro-frontera.spec.yaml`, en el kit): el cerebro es Python y la app es
// TypeScript, y entre dos lenguas solo sobrevive lo que está escrito. Cambiar el contrato es cambiar la spec, no el
// código: por eso aquí las rutas están escritas enteras y en ningún otro sitio.
import type { BrainInfo } from '../brain-process'

/** Un recuerdo tal y como lo devuelve el cerebro. */
export type Recuerdo = { text: string; source: string; score?: number; id?: string; [k: string]: unknown }

/** Lo que el Tálamo compone: el contexto con presupuesto y los ids que ha usado. */
export type Recuerdos = { context: string; tokens: number; ids: string[]; abstained: boolean; nucleo?: Nucleo; parecidas?: Parecidas }

// ── Los episodios (daimon/episodios.py): cómo acabó cada tarea, para que la siguiente parecida empiece sabiéndolo ──
/** Una tarea que tu mente recuerda. `desenlace` lo dijiste tú («te la quedaste», «la descartaste», «la aplicaste y luego
 *  la deshiciste», «la corregiste»); `recibo`, la consola; `correcciones`, tus palabras. `enseña`: algo salió mal. */
export type Episodio = {
  tarea: string; id: string; ambito: string; donde: string; titulo: string
  motor: string | null; motor_nombre: string | null; modelo: string | null
  veredicto: 'te-lo-quedaste' | 'descartada' | 'retirado' | null; recibo: string | null; prueba: string | null
  correcciones: string[]; ficheros: number | null; turnos: number | null; fin: string | null; apuntado: string
  desenlace: string; enseña: boolean
  /** Solo en las parecidas: cuánto se parece a lo que pides (1 = lo mismo) y si fue en este proyecto. */
  parecido?: number; aqui?: boolean
}
/** «[tareas parecidas]»: lo que recibe la IA delante del contexto, y las fichas para quien lo pinte. */
export type Parecidas = { texto: string; ids: string[]; tokens: number; tareas: Episodio[] }
/** Cómo le fue a cada IA contigo, contado de tus decisiones. */
export type CuentaDeIA = { motor: string | null; motor_nombre: string | null; modelo: string | null; tareas: number
  quedadas: number; descartadas: number; retiradas: number; corregidas: number; verificadas: number; fallaron: number }
export type Episodios = { episodios: Episodio[]; por_motor: CuentaDeIA[] }
export type EpisodioApuntado = { estado: 'nuevo' | 'cambia' | 'igual' | 'olvidado'; id?: string }

// ── Los hechos (daimon/hechos.py): lo que vale hoy, lo que valió y lo que está por aclarar ──
/** Un hecho de tu mente. `tema` es su casilla (vale uno a la vez); `donde`, «ti» o el nombre del proyecto. `hasta` con
 *  fecha = ya no vale (es historia). `veredicto`: cómo acabó la tarea que lo aprendió. */
export type Hecho = {
  n: number; id: string; texto: string; ambito: string; donde: string; tema: string | null; tema_dicho: string | null
  desde: string; hasta: string | null; apuntado: string; caducado: string | null; sustituido_por: number | null
  fuente: string; tarea: string | null; motor: string | null; confianza: number
  veredicto: 'te-lo-quedaste' | 'descartada' | null; confirmaciones: number; ultima: string | null
  fijado: boolean; choca_con: number | null; vigente: boolean
  /** Hasta cuándo vale lo que se dijo con fecha («tengo examen mañana»): al pasar, deja de valer solo. */
  vence?: string | null
}
/** Lo que toda IA recibe antes de empezar: lo que vale hoy de ti y del proyecto, en pocas líneas. */
export type Nucleo = { texto: string; ids: string[]; tokens: number; hechos: number; por_aclarar?: number }
export type Hechos = { hechos: Hecho[]; por_aclarar: [number, number][]; nucleo: Nucleo }
/** Qué pasó al apuntar un hecho: casilla libre, ya se sabía, sustituye a otro (`antes`: lo que valía) o choca y queda
 *  por aclarar (una IA no tumba lo que dijiste tú; sin tema, nadie adivina). */
/** `choca_texto` y `choca_tema`: con qué choca (para enseñarlo y dejar elegir). Elegir entre dos casillas de nombre
 *  distinto enseña que son la misma; «ambos» dice que no chocan y valen los dos. */
export type HechoApuntado = { estado: 'nuevo' | 'confirmado' | 'sustituye' | 'por-aclarar'; hecho: number; tema: string | null; antes?: string | string[]; choca_con?: number; choca_texto?: string; choca_tema?: string; vence?: string }
export type AccionHecho = 'elegir' | 'ambos' | 'fijar' | 'soltar'
export type Escrito = { id: string; nuevo?: boolean; hecho?: HechoApuntado }
/** Dónde vale lo que se pregunta o se apunta: una carpeta de tu ordenador (su proyecto) o, sin ella, tú. */
export type DondeHechos = { carpeta?: string | null; todos?: boolean }

/** El certificado de olvido: lo que el cerebro certifica que olvidó. */
export type Olvido = { forgotten: string[]; vuelven?: number[]; [k: string]: unknown }

/** El rumbo de la mente: las estrellas fijas y lo que va cambiando. */
export type Pilar = { id: string; texto: string; creado: number }
export type Objetivo = { id: string; texto: string; estado: 'activo' | 'hecho' | 'pausado'; creado: number; cerrado: number | null; pilar: string | null }
export type Rumbo = { version: 1; pilares: Pilar[]; objetivos: Objetivo[] }

/** Una tarea que el creador repite: la candidata a convertirse en skill. */
export type Repeticion = {
  titulo: string
  veces: number
  terminos: string[]
  ejemplo: string
  desde: string
  hasta: string
  motores: string[]
  encargos: string[]
}

/** Las tareas repetidas: la mente propone, el usuario decide. */
export type Repeticiones = { repeticiones: Repeticion[]; total: number; informe: string }

/** Una herramienta que el equipo echa de menos: la Forja puede fabricarla. */
export type Necesidad = {
  titulo: string
  fallo: string
  veces: number
  motores: string[]
  herramienta: string
  encargos: string[]
}

/** Las herramientas que faltan: la mente lo deduce de los fallos. */
export type Necesidades = { necesidades: Necesidad[]; total: number; informe: string }

/** Un encargo que llegó de fuera y espera a que el creador lo apruebe (la puerta del Taller). */
export type EncargoFuera = {
  id: string
  ts: number
  titulo: string
  texto: string
  origen: string
  estado: 'pendiente' | 'aceptado' | 'rechazado' | 'recogido' | 'hecho'
  respondido: number | null
  por?: string        // en un equipo: quién lo recogió
  resumen?: string    // y cómo acabó
  terminado?: number
}
/** Lo que trajo un historial de ChatGPT o de Claude.ai. `origen` es de dónde venía (o «mixto»). */
export type Historial = {
  ok: true
  origen: 'chatgpt' | 'claude' | 'mixto' | 'ninguno'
  conversaciones: number
  mensajes_tuyos: number
  respuestas: number
  perfil: number
  proyectos: number
  recortados: number
  cortos: number
  vacias: number
  añadidos: number
  memories: number
}
export type Tablero = { pendientes: EncargoFuera[]; en_marcha: EncargoFuera[]; hechos: EncargoFuera[] }

/** Un fallo del cerebro, siempre con la misma forma (nunca una excepción suelta de fetch). */
export type FalloCerebro = { ok: false; error: string }

export const RUTAS = {
  salud: '/health',
  recuerdos: '/memories',
  recordar: '/recall',
  escribir: '/remember',
  hechos: '/hechos',
  hechosMomento: '/hechos/momento',
  hecho: '/hechos/{n}',
  hechoHistoria: '/hechos/{n}/historia',
  episodios: '/episodios',
  episodiosParecidos: '/episodios/parecidos',
  feedback: '/feedback',
  olvido: '/forget',
  ingesta: '/ingest',
  rea: '/rea/absorber',
  reaRecuerdos: '/rea/recuerdos',
  reaComparar: '/rea/comparar',
  sueno: '/sueño',
  orquestacion: '/orquesta',
  atlas: '/atlas',
  mcp: '/mcp',
  rumbo: '/rumbo',
  // la superficie del cerebro, TODA declarada aquí (una sola puerta: la spec
  // es estandar/cerebro-frontera.spec.yaml y el kit la comprueba contra esto)
  memoria: '/memory/{id}',
  vozOir: '/voz/oir',
  vozDecir: '/voz/decir',
  eventos: '/events',
  ingestX: '/ingest-x',
  historial: '/ingest-historial',
  equipo: '/equipo',
  repeticiones: '/repeticiones',
  necesidad: '/necesidad',
  tallerPendientes: '/taller/encargo',
  tallerRespuesta: '/taller/encargo/{id}',
  // la mente de un equipo (modo colaborador): darse de alta con una invitación y saber quién eres dentro
  equipoAlta: '/equipo/alta',
  equipoYo: '/equipo/yo',
  tallerTablero: '/taller/tablero',
  tallerHecho: '/taller/encargo/{id}/hecho',
} as const

const MS = 10_000

export class ClienteCerebro {
  /** El `fetch` va atado a su casa: en el navegador exige que el receptor sea la ventana
   *  («Illegal invocation» si no), y esta misma puerta se usa desde la web. */
  private readonly http: typeof fetch
  constructor(private readonly info: BrainInfo, http: typeof fetch = fetch) {
    this.http = http.bind(globalThis)
  }

  /** La llamada: siempre con el token, siempre con reloj, siempre con el mismo error. */
  private async llamar<T>(ruta: string, init: RequestInit = {}, ms = MS): Promise<T> {
    let r: Response
    try {
      r = await this.http(`${this.info.url}${ruta}`, {
        ...init,
        headers: { Authorization: `Bearer ${this.info.token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
        signal: AbortSignal.timeout(ms),
      })
    } catch (e) {
      throw new Error(e instanceof Error && e.name === 'TimeoutError' ? `la memoria no respondió a tiempo (${ruta})` : `la memoria no está disponible (${ruta})`)
    }
    if (!r.ok) {
      const detalle = await r.text().catch(() => '')
      throw new Error(`la memoria respondió ${r.status}${detalle ? `: ${detalle.slice(0, 200)}` : ''} (${ruta})`)
    }
    return (await r.json()) as T
  }

  /** Darse de alta en la mente de un equipo con una invitación. Aún no hay token (es lo que se pide): por eso
   *  no pasa por `llamar`. Si el equipo dice que no, el error lleva sus palabras («ya se usó», «caducó»…). */
  static async altaEquipo(url: string, codigo: string, http: typeof fetch = fetch): Promise<{ token: string; miembro: { id: string; nombre: string; papel: 'colaborador' | 'lector' }; equipo?: string }> {
    let r: Response
    try {
      r = await http.bind(globalThis)(`${url}${RUTAS.equipoAlta}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ codigo }), signal: AbortSignal.timeout(MS),
      })
    } catch {
      throw new Error(`No se pudo llegar al equipo (${url}). ¿Estás en su red?`)
    }
    if (!r.ok) {
      const j = (await r.json().catch(() => ({}))) as { error?: string }
      throw new Error(j.error || `El equipo rechazó la invitación (${r.status}).`)
    }
    return r.json()
  }

  /** En la mente de un equipo: quién eres, cómo se llama el equipo y cuántos recuerdos tiene. */
  async yoEnEquipo(): Promise<{ yo: { id: string; nombre: string; papel: string }; equipo: string; memories: number }> {
    return this.llamar(RUTAS.equipoYo)
  }

  /** ¿Está la mente despierta? */
  async salud(): Promise<{ ok: boolean; memories: number }> {
    return this.llamar<{ ok: boolean; memories: number }>(RUTAS.salud)
  }

  /** Lo que la mente sabe de una palabra: recuerdos con su origen y su puntuación. */
  async recuerdos(q: string, limit = 200): Promise<Recuerdo[]> {
    const params = new URLSearchParams()
    if (q) params.set('q', q)
    params.set('limit', String(limit))
    return this.llamar<Recuerdo[]>(`${RUTAS.recuerdos}?${params.toString()}`)
  }

  /** Lo que guardaste: los recuerdos de una fuente (x:bookmarks…), sin búsqueda: es una coleta. */
  async recuerdosDeFuente(fuente: string, limite = 80): Promise<Recuerdo[]> {
    const params = new URLSearchParams({ fuente, limit: String(limite) })
    return this.llamar<Recuerdo[]>(`${RUTAS.recuerdos}?${params.toString()}`)
  }

  /** La mente absorbe tu X: una cosecha de FYP, guardados o búsquedas entra como recuerdos. */
  async ingestarX(cosecha: string | object): Promise<{ added: number; memories: number }> {
    return this.llamar<{ added: number; memories: number }>(RUTAS.ingestX, { method: 'POST', body: JSON.stringify({ cosecha }) })
  }

  /**
   * Trae lo que ya saben de ti: la exportación de ChatGPT o de Claude.ai (el .zip o su conversations.json) entra
   * en la mente por tandas. Un historial de años tarda: el reloj es largo, y el avance llega por los eventos.
   * Si el fichero no vale, la mente lo dice con sus palabras (`ok: false`): no es un fallo, es elegir otro.
   */
  async traerHistorial(ruta: string, respuestas = true): Promise<Historial | FalloCerebro> {
    return this.llamar(RUTAS.historial, { method: 'POST', body: JSON.stringify({ ruta, respuestas }) }, 3_600_000)
  }

  /** Lo que la mente aprende del equipo: cada veredicto del creador es una lección. */
  async equipo(datos: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.llamar<Record<string, unknown>>(RUTAS.equipo, { method: 'POST', body: JSON.stringify(datos) })
  }

  /** Las tareas que el creador repite: candidatas a convertirse en skill. */
  async repeticiones(): Promise<Repeticiones> {
    return this.llamar<Repeticiones>(RUTAS.repeticiones)
  }

  /** Las herramientas que el equipo echa de menos, deducidas de los fallos. */
  async necesidad(): Promise<Necesidades> {
    return this.llamar<Necesidades>(RUTAS.necesidad)
  }

  /** La puerta del Taller: los encargos que llegaron de fuera y esperan tu aprobación. */
  async encargosDeFuera(): Promise<EncargoFuera[]> {
    return this.llamar<{ encargos: EncargoFuera[] }>(RUTAS.tallerPendientes).then((r) => r.encargos)
  }

  /** La respuesta de la mente a un encargo de fuera; la tarea, si aceptas, la crea el Taller. */
  async responderEncargo(id: string, decision: 'aceptado' | 'rechazado'): Promise<EncargoFuera> {
    return this.llamar<EncargoFuera>(RUTAS.tallerRespuesta.replace('{id}', encodeURIComponent(id)), { method: 'POST', body: JSON.stringify({ decision }) })
  }

  /** Dejar un encargo en la puerta (en un equipo: en el tablero, firmado por la puerta). */
  async encargar(texto: string, titulo?: string): Promise<EncargoFuera> {
    return this.llamar<EncargoFuera>(RUTAS.tallerPendientes, { method: 'POST', body: JSON.stringify({ texto, ...(titulo ? { titulo } : {}) }) })
  }

  /** El tablero del equipo: pendiente, en marcha (y quién) y lo hecho en la semana. */
  async tablero(): Promise<Tablero> {
    return this.llamar<Tablero>(RUTAS.tallerTablero)
  }

  /** Contar al equipo cómo acabó un encargo que recogiste. */
  async terminarEncargo(id: string, resumen: string): Promise<EncargoFuera> {
    return this.llamar<EncargoFuera>(RUTAS.tallerHecho.replace('{id}', encodeURIComponent(id)), { method: 'POST', body: JSON.stringify({ resumen }) })
  }

  /** El Tálamo compone el contexto con presupuesto: lo que entra en el prompt. */
  async recordar(query: string, o: { motor?: string; budget?: number; who?: string; carpeta?: string | null; tarea?: string } = {}): Promise<Recuerdos> {
    return this.llamar<Recuerdos>(RUTAS.recordar, { method: 'POST', body: JSON.stringify({ query, ...o }) })
  }

  /** Escribir un recuerdo. `fuente`: solo la de una tarea del Taller («taller:<tarea>:<motor>», aprendizaje.ts); la mente
   *  ignora cualquier otra. `nuevo` dice si no lo sabía ya (lo que ya sabía no se olvida con el Deshacer de esa tarea). */
  async escribir(texto: string, kind = 'note', fuente?: string, o: { tema?: string; carpeta?: string | null; vence?: string } = {}): Promise<Escrito> {
    // Con `tema` (su casilla) o un tipo de hecho, lo escrito es un hecho: vale en `carpeta` (su proyecto) o, sin ella, sobre ti.
    // `vence` (AAAA-MM-DD): hasta cuándo vale. Si la frase lo dice («hasta el viernes»), la mente lo calcula sola.
    return this.llamar<Escrito>(RUTAS.escribir, { method: 'POST', body: JSON.stringify({ text: texto, kind, ...(fuente ? { fuente } : {}),
      ...(o.tema ? { tema: o.tema } : {}), ...(o.carpeta ? { carpeta: o.carpeta } : {}), ...(o.vence ? { vence: o.vence } : {}) }) })
  }

  /** Lo que vale hoy: de ti y del proyecto de esa carpeta (o de todo), lo que está por aclarar y el núcleo. */
  async hechos(o: DondeHechos = {}): Promise<Hechos> {
    const q = new URLSearchParams({ ...(o.carpeta ? { carpeta: o.carpeta } : {}), ...(o.todos ? { todos: '1' } : {}) })
    return this.llamar<Hechos>(`${RUTAS.hechos}${q.size ? `?${q}` : ''}`)
  }

  /** Todo lo que ha valido en la casilla de un hecho, del más viejo al más nuevo. */
  async historiaDeHecho(n: number): Promise<Hecho[]> {
    return this.llamar<{ historia: Hecho[] }>(RUTAS.hechoHistoria.replace('{n}', String(Math.trunc(n)))).then((r) => r.historia)
  }

  /** Lo que decides sobre un hecho: «elegir» (esto es lo que vale), «fijar» (siempre presente) o «soltar». */
  async moverHecho(n: number, accion: AccionHecho): Promise<{ estado: string; hecho: number; retirados?: number[] }> {
    return this.llamar(RUTAS.hecho.replace('{n}', String(Math.trunc(n))), { method: 'POST', body: JSON.stringify({ accion }) })
  }

  /** Lo que tu mente daba por cierto en una fecha (ISO). */
  async hechosEn(cuando: string, o: DondeHechos = {}): Promise<Hecho[]> {
    const q = new URLSearchParams({ cuando, ...(o.carpeta ? { carpeta: o.carpeta } : {}), ...(o.todos ? { todos: '1' } : {}) })
    return this.llamar<{ hechos: Hecho[] }>(`${RUTAS.hechosMomento}?${q}`).then((r) => r.hechos)
  }

  /** Apunta cómo acabó una tarea (taller/episodio.ts → FichaEpisodio). La mente guarda de cada tarea su último desenlace. */
  async episodio(ficha: Record<string, unknown>): Promise<EpisodioApuntado> {
    return this.llamar<EpisodioApuntado>(RUTAS.episodios, { method: 'POST', body: JSON.stringify(ficha) })
  }

  /** Las tareas que la mente recuerda (las últimas primero) y cómo le fue a cada IA; con carpeta, las de ese proyecto. */
  async episodios(o: { carpeta?: string | null; limite?: number } = {}): Promise<Episodios> {
    const q = new URLSearchParams({ ...(o.carpeta ? { carpeta: o.carpeta } : {}), ...(o.limite ? { limite: String(Math.trunc(o.limite)) } : {}) })
    return this.llamar<Episodios>(`${RUTAS.episodios}${q.size ? `?${q}` : ''}`)
  }

  /** Las tareas de antes que se parecen a lo que vas a pedir, antes de pedirlo. */
  async parecidas(texto: string, o: { carpeta?: string | null; tarea?: string } = {}): Promise<Episodio[]> {
    return this.llamar<{ episodios: Episodio[] }>(RUTAS.episodiosParecidos, { method: 'POST',
      body: JSON.stringify({ texto, ...(o.carpeta ? { carpeta: o.carpeta } : {}), ...(o.tarea ? { tarea: o.tarea } : {}) }) }).then((r) => r.episodios)
  }

  /** Decir si lo que la mente devolvió sirvió: con eso aprende el rango. */
  async feedback(ids: string[], useful: boolean, query: string, motor?: string): Promise<{ result: unknown }> {
    return this.llamar<{ result: unknown }>(RUTAS.feedback, { method: 'POST', body: JSON.stringify({ ids, useful, query, motor }) })
  }

  /** Olvidar, con el certificado que lo dice. */
  async olvidar(id: string): Promise<Olvido> {
    return this.llamar<Olvido>(RUTAS.olvido, { method: 'POST', body: JSON.stringify({ id }) })
  }

  /** Absorber fuentes (md, jsonl, código) como recuerdos con procedencia. */
  async ingerir(paths: string[]): Promise<{ added: number; memories: number }> {
    return this.llamar<{ added: number; memories: number }>(RUTAS.ingesta, { method: 'POST', body: JSON.stringify({ paths }) })
  }

  /**
   * El espejo: REA mira un programa y lo que vio entra en la memoria de la mente.
   * Tarda lo que tarda REA (un minuto, o varios si el programa es grande): por eso el reloj es largo.
   */
  async absorberPrograma(ruta: string, motivo = ''): Promise<{
    ok: boolean
    added?: number
    memories?: number
    informe?: string
    fuente?: string
    canales?: number
    funciones?: number
    desconocidos?: number
    error?: string
  }> {
    return this.llamar(RUTAS.rea, { method: 'POST', body: JSON.stringify({ ruta, motivo }) }, 900_000)
  }

  /** Qué cambió entre dos versiones de un programa (lo que el espejo guardó de cada una). */
  async compararProgramas(ruta: string, contra = ''): Promise<{ ok: boolean; added?: number; informe?: string; fuente?: string; texto?: string; error?: string }> {
    return this.llamar(RUTAS.reaComparar, { method: 'POST', body: JSON.stringify({ ruta, contra }) }, 900_000)
  }

  /** Lo que la mente ya sabe de un programa (si está, ya se miró antes con el espejo). */
  async recuerdosDePrograma(ruta: string): Promise<{ ok: boolean; fuente?: string; recuerdos?: string[]; error?: string }> {
    return this.llamar(RUTAS.reaRecuerdos, { method: 'POST', body: JSON.stringify({ ruta }) })
  }

  /** La mente duerme: destila y guarda. */
  async sueno(): Promise<Record<string, unknown>> {
    return this.llamar<Record<string, unknown>>(RUTAS.sueno, { method: 'POST', body: '{}' })
  }

  /** El rumbo: para qué trabaja esta mente (pilares y objetivos). */
  async rumbo(): Promise<Rumbo> {
    return this.llamar<Rumbo>(RUTAS.rumbo)
  }

  /** Mover el rumbo: añadir un pilar, un objetivo, cerrarlo, quitarlo… */
  async moverRumbo(accion: string, datos: Record<string, unknown> = {}): Promise<Rumbo> {
    return this.llamar<Rumbo>(RUTAS.rumbo, { method: 'POST', body: JSON.stringify({ accion, ...datos }) })
  }

  /** El atlas: el mapa de lo que la mente sabe. */
  async atlas(): Promise<unknown> {
    return this.llamar<unknown>(RUTAS.atlas)
  }

  /** Un recuerdo suelto, por su id. */
  async memoria(id: string): Promise<Recuerdo> {
    return this.llamar<Recuerdo>(`${RUTAS.memoria.replace('{id}', encodeURIComponent(id))}`)
  }

  /** El oído: PCM float32 mono a 16 kHz → texto (en el equipo, sin salir a internet). */
  async oir(pcm: ArrayBuffer, idioma = 'es'): Promise<{ texto: string }> {
    const r = await this.http(`${this.info.url}${RUTAS.vozOir}?idioma=${encodeURIComponent(idioma)}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.info.token}`, 'Content-Type': 'application/octet-stream' },
      body: pcm,
      signal: AbortSignal.timeout(30_000),
    })
    if (!r.ok) throw new Error(`el dictado de la memoria respondió ${r.status}`)
    return (await r.json()) as { texto: string }
  }

  /** La voz: texto → audio (WAV). */
  async decir(texto: string): Promise<ArrayBuffer> {
    const r = await this.http(`${this.info.url}${RUTAS.vozDecir}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.info.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ texto }),
      signal: AbortSignal.timeout(30_000),
    })
    if (!r.ok) throw new Error(`la voz de la memoria respondió ${r.status}`)
    return r.arrayBuffer()
  }

  /** Los eventos de la mente (SSE): lo que va haciendo, en vivo. */
  async eventos(onEvento: (e: unknown) => void, parar: AbortSignal): Promise<void> {
    const r = await this.http(`${this.info.url}${RUTAS.eventos}?token=${encodeURIComponent(this.info.token)}`, { signal: parar })
    if (!r.ok || !r.body) throw new Error(`los avisos de la memoria no llegaron (${r.status})`)
    const lector = r.body.getReader()
    const dec = new TextDecoder()
    let resto = ''
    for (;;) {
      const { done, value } = await lector.read()
      if (done) break
      resto += dec.decode(value, { stream: true })
      const lineas = resto.split('\n')
      resto = lineas.pop() ?? ''
      for (const l of lineas) {
        const t = l.trim()
        if (!t.startsWith('data:')) continue
        try { onEvento(JSON.parse(t.slice(5).trim())) } catch { /* latido o dato inválido */ }
      }
    }
  }

  /** Qué motor gana en qué: lo que la mente ha aprendido de cada IA. */
  async orquestacion(): Promise<unknown> {
    return this.llamar<unknown>(RUTAS.orquestacion)
  }
}

/** La puerta MCP: la misma mente, pero hablando el protocolo de los agentes (Claude Code, OpenCode, Cursor…). */
export const configMcp = (info: BrainInfo) => ({ url: `${info.url}${RUTAS.mcp}`, headers: { Authorization: `Bearer ${info.token}` } })

/** La puerta MCP como la espera el resto de la app (el chat, el Taller): nombre, url y token. */
export const mcpDeEsme = (info: BrainInfo | null) => (info ? { nombre: 'esme', url: `${info.url}${RUTAS.mcp}`, token: info.token } : null)

/** Un fallo del cerebro con la misma forma siempre: lo que la ventana enseña. */
export const fallo = (e: unknown): FalloCerebro => ({ ok: false, error: e instanceof Error ? e.message : 'la memoria falló' })
