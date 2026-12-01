// Ronda 28 (`v3.28.0`) — Motor clean-room de micro-acústica procedimental (WebAudio API pura).
// Cero archivos externos, cero red, desactivado por defecto (opt-in explícito) y seguro en entornos sin audio.

const CLAVE_ACUSTICA_STORAGE = "esme:acustica-tactil:v1";

let contextoAudio: AudioContext | null = null;

export function estaAcusticaTactilActiva(): boolean {
  try {
    if (typeof window === "undefined" || typeof window.localStorage === "undefined") {
      return false;
    }
    return window.localStorage.getItem(CLAVE_ACUSTICA_STORAGE) === "1";
  } catch {
    return false;
  }
}

export function establecerAcusticaTactil(activa: boolean): void {
  try {
    if (typeof window !== "undefined" && typeof window.localStorage !== "undefined") {
      window.localStorage.setItem(CLAVE_ACUSTICA_STORAGE, activa ? "1" : "0");
    }
  } catch {
    // Entornos sin almacenamiento persistente: ignorar sin fallo.
  }
}

function obtenerContextoSeguro(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (typeof Ctor !== "function") return null;
  try {
    if (!contextoAudio) {
      contextoAudio = new Ctor();
    }
    if (contextoAudio.state === "suspended") {
      void contextoAudio.resume().catch(() => {});
    }
    return contextoAudio;
  } catch {
    return null;
  }
}

function reproducirTono(
  frecuenciaInicial: number,
  frecuenciaFinal: number,
  duracionSeg: number,
  gananciaPico: number,
  onda: OscillatorType,
  retrasoSeg = 0,
): void {
  if (!estaAcusticaTactilActiva()) return;
  const ctx = obtenerContextoSeguro();
  if (!ctx) return;
  try {
    const t0 = ctx.currentTime + retrasoSeg;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = onda;
    osc.frequency.setValueAtTime(frecuenciaInicial, t0);
    if (frecuenciaFinal !== frecuenciaInicial) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, frecuenciaFinal), t0 + duracionSeg);
    }
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(gananciaPico, t0 + Math.min(0.006, duracionSeg * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duracionSeg);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duracionSeg + 0.01);
  } catch {
    // Nunca romper el flujo UI por políticas de autoplay del navegador.
  }
}

/** Clic mecánico breve al cambiar de modo, mundo o pulsar botones táctiles. */
export function sonarDetent(): void {
  reproducirTono(1480, 420, 0.018, 0.028, "triangle", 0);
}

/** Quinta armónica cristalina cuando un verificador sella SHA-256 con éxito. */
export function sonarSelloVerificado(): void {
  reproducirTono(523.25, 523.25, 0.14, 0.032, "sine", 0);
  reproducirTono(783.99, 783.99, 0.2, 0.03, "sine", 0.055);
}

/** Pulso ascendente sutil cuando una generación evolutiva MCTS supera a la anterior. */
export function sonarPulsoEvolucion(): void {
  reproducirTono(392, 587.33, 0.09, 0.026, "sine", 0);
  reproducirTono(587.33, 880, 0.12, 0.024, "triangle", 0.06);
}

/** Golpe amortiguado grave cuando la guardia Red-Team bloquea una acción insegura. */
export function sonarBloqueoSeguridad(): void {
  reproducirTono(155, 74, 0.095, 0.04, "sine", 0);
}
