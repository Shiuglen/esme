// Dónde acaba una frase hablada: por silencio, sobre los trozos PCM que llegan del micro. Puro (sin relojes: el tiempo
// sale de cuántas muestras han pasado), así que da lo mismo en trozos de 37 muestras que de un golpe.
//
// La energía de cada ventana de 20 ms, en dB, contra un umbral que se adapta al ruido de la habitación: el mínimo de los
// últimos 3 s (en el habla siempre hay huecos entre palabras; el ventilador no los tiene) más un margen, y nunca por
// debajo de un mínimo absoluto. Hace falta voz seguida un rato para empezar (un golpe en la mesa no es una frase) y
// silencio seguido otro rato para acabar (una pausa para respirar tampoco). Mientras Esme habla, empezar exige más: su
// propia voz sale por los altavoces y no debe cortarse a sí misma.

export type OpcionesDetector = {
  /** Muestras por segundo de lo que entra. */
  muestreo: number
  ventanaMs: number
  /** Por debajo de esto (dBFS) nunca es voz, por silenciosa que esté la habitación. */
  umbralDb: number
  /** Cuánto por encima del ruido de fondo tiene que estar la voz. */
  margenDb: number
  /** El ruido de fondo no se cree por encima de esto: lo que suena más fuerte desde el primer instante es voz, no ruido. */
  ruidoMaxDb: number
  /** Ya dentro de una frase, la voz que se apaga sigue contando hasta este tanto por debajo del umbral. */
  histeresisDb: number
  /** Cuánto se mira atrás para saber el ruido de fondo. */
  ventanaRuidoMs: number
  /** Voz seguida para que empiece una frase (menos es un golpe o un clic). */
  minVozMs: number
  /** Lo mismo mientras Esme habla: cortarla exige más, porque su propia voz vuelve por el micro. */
  minVozEncimaMs: number
  /** Silencio seguido que cierra la frase. */
  silencioMs: number
  /** Una frase nunca pasa de esto: se corta y se oye lo que haya. */
  maxFraseMs: number
  /** Lo que se guarda de antes del arranque, para no comerse la primera sílaba. */
  prerollMs: number
}

export const DETECTOR_BASE: OpcionesDetector = {
  muestreo: 16_000, ventanaMs: 20, umbralDb: -48, margenDb: 10, ruidoMaxDb: -35, histeresisDb: 3, ventanaRuidoMs: 3_000,
  minVozMs: 140, minVozEncimaMs: 300, silencioMs: 700, maxFraseMs: 30_000, prerollMs: 200,
}

export type EventoDetector =
  | { tipo: 'empieza'; ms: number }
  | { tipo: 'termina'; ms: number; muestras: Float32Array; motivo: 'silencio' | 'largo' | 'cierre' }

/** La energía de unas muestras en dBFS (-1..1 → 0 dB a toda escala). El silencio digital da un número muy bajo, no -∞. */
export function energiaDb(x: Float32Array, desde = 0, hasta = x.length): number {
  let s = 0
  for (let i = desde; i < hasta; i++) s += x[i] * x[i]
  const rms = Math.sqrt(s / Math.max(1, hasta - desde))
  return 20 * Math.log10(rms + 1e-10)
}

export type Detector = {
  /** Mete un trozo; `hablando`: Esme está sonando ahora mismo (para cortarla hace falta más voz). */
  empujar(muestras: Float32Array, o?: { hablando?: boolean }): EventoDetector[]
  /** Se acabó el audio: si había una frase a medias, se cierra. */
  cerrar(): EventoDetector[]
  /** El ruido de fondo que cree ahora (dBFS), para enseñarlo o probarlo. */
  ruidoDb(): number
  enFrase(): boolean
}

export function crearDetector(parcial: Partial<OpcionesDetector> = {}): Detector {
  const o = { ...DETECTOR_BASE, ...parcial }
  const n = Math.max(1, Math.round((o.muestreo * o.ventanaMs) / 1000))
  const msVentana = (n / o.muestreo) * 1000
  const cabenRuido = Math.max(1, Math.round(o.ventanaRuidoMs / msVentana))
  const cabenPreroll = Math.max(0, Math.round(o.prerollMs / msVentana))

  let resto = new Float32Array(0)
  let ventanas = 0                        // ventanas ya vistas: el reloj del detector
  const ruido: number[] = []              // dB de las últimas ventanas (todas: con voz y sin ella)
  let preroll: Float32Array[] = []        // las últimas ventanas antes de empezar
  let candidata: Float32Array[] = []      // voz seguida que aún no llega a frase
  let frase: Float32Array[] | null = null
  let inicioMs = 0
  let silencio = 0                        // ventanas seguidas sin voz dentro de una frase

  const fondo = (db: number) => Math.min(ruido.length ? Math.min(...ruido) : db, o.ruidoMaxDb)
  const juntar = (trozos: Float32Array[]) => {
    const out = new Float32Array(trozos.reduce((a, t) => a + t.length, 0))
    let i = 0
    for (const t of trozos) { out.set(t, i); i += t.length }
    return out
  }
  const ms = () => ventanas * msVentana

  function cerrarFrase(motivo: 'silencio' | 'largo' | 'cierre'): EventoDetector {
    // el silencio del final no es parte de la frase: se queda solo un poco de cola
    const cola = motivo === 'silencio' ? Math.max(0, silencio - Math.round(100 / msVentana)) : 0
    const trozos = frase!.slice(0, frase!.length - cola)
    const ev: EventoDetector = { tipo: 'termina', ms: ms(), muestras: juntar(trozos), motivo }
    frase = null; silencio = 0; candidata = []; preroll = []
    return ev
  }

  function ventana(v: Float32Array, hablando: boolean, out: EventoDetector[]) {
    const db = energiaDb(v)
    const umbral = Math.max(o.umbralDb, fondo(db) + o.margenDb)
    ruido.push(db)
    if (ruido.length > cabenRuido) ruido.shift()
    ventanas++
    if (frase) {
      const voz = db > umbral - o.histeresisDb
      frase.push(v)
      silencio = voz ? 0 : silencio + 1
      if (silencio * msVentana >= o.silencioMs) out.push(cerrarFrase('silencio'))
      else if (frase.length * msVentana >= o.maxFraseMs) out.push(cerrarFrase('largo'))
      return
    }
    if (db > umbral) {
      candidata.push(v)
      const hace = hablando ? o.minVozEncimaMs : o.minVozMs
      if (candidata.length * msVentana >= hace) {
        inicioMs = ms() - candidata.length * msVentana
        frase = [...preroll, ...candidata]
        candidata = []; preroll = []; silencio = 0
        out.push({ tipo: 'empieza', ms: inicioMs })
      }
      return
    }
    // sin voz: lo que parecía voz era un golpe; pasa al preroll y se olvida como candidata
    for (const c of [...candidata, v]) { preroll.push(c); if (preroll.length > cabenPreroll) preroll.shift() }
    candidata = []
  }

  return {
    empujar(muestras, op = {}) {
      const out: EventoDetector[] = []
      const todo = resto.length ? juntar([resto, muestras]) : muestras
      let i = 0
      for (; i + n <= todo.length; i += n) ventana(todo.slice(i, i + n), !!op.hablando, out)
      resto = todo.slice(i)
      return out
    },
    cerrar() {
      const out: EventoDetector[] = []
      if (resto.length && frase) frase.push(resto)
      resto = new Float32Array(0)
      if (frase) out.push(cerrarFrase('cierre'))
      candidata = []
      return out
    },
    ruidoDb: () => (ruido.length ? Math.min(...ruido) : -Infinity),
    enFrase: () => frase !== null,
  }
}
