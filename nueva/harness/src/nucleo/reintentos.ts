// Reintentos de una llamada al modelo. Garantiza: solo se reintenta lo transitorio (red y límite de ritmo); un corte de CUOTA o de
// dinero no se repite contra el mismo proveedor (pide relevo); la espera se corta al cancelar; cada intento fallido lo paga la
// persona y queda a la vista (evento `modelo.reintento` con su coste, y la suma en el recibo).
export type ClaseError = "cuota" | "limite" | "red" | "otro";
export type OpcionesReintento = { readonly maximo?: number; readonly esperaBaseMs?: number; readonly esperaMaxMs?: number };

// Orden importa: cuota antes que límite (un «429 quota exceeded» es de dinero/cuota, no de ritmo).
const CUOTA = /insufficient[_ ]quota|quota|billing|credit|payment required|\b402\b|usage limit|spending limit|exceeded your current|out of (?:credits|funds)|plan limit/i;
const LIMITE = /\b429\b|rate[ _-]?limit|too many requests|overloaded|\b529\b/i;
const RED = /\b5\d\d\b|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EPIPE|fetch failed|socket hang up|network|timed? ?out|terminated|connection (?:error|reset|closed)|temporar(?:y|ily)|unavailable|bad gateway|stream (?:ended|closed)/i;

export function clasificarError(mensaje: string | undefined): ClaseError {
  if (!mensaje) return "otro";
  if (CUOTA.test(mensaje)) return "cuota";
  if (LIMITE.test(mensaje)) return "limite";
  if (RED.test(mensaje)) return "red";
  return "otro";
}

/** Espera `ms`; devuelve `true` si la señal se abortó antes (el reintento se aborta). */
export function dormirCancelable(ms: number, senal: AbortSignal): Promise<boolean> {
  if (senal.aborted) return Promise.resolve(true);
  return new Promise((res) => {
    const t = setTimeout(() => { senal.removeEventListener("abort", alAbortar); res(false); }, ms);
    const alAbortar = () => { clearTimeout(t); res(true); };
    senal.addEventListener("abort", alAbortar, { once: true });
  });
}

/** El error de un proveedor, dicho para una persona (sin el JSON que devuelve). Lo que no se reconoce se deja tal cual, recortado. */
export function motivoDeError(error: string | undefined): string {
  const clase = clasificarError(error);
  if (clase === "cuota") return "Esta IA se quedó sin cuota o sin saldo. Tu carpeta no se tocó. Elige otra IA para seguir.";
  if (clase === "limite") return "Esta IA está saturada ahora mismo: su proveedor está limitando las peticiones. Tu carpeta no se tocó. Prueba en un momento o elige otra IA.";
  if (clase === "red") return "No hubo conexión con el proveedor de esta IA. Tu carpeta no se tocó. Revisa tu red y vuelve a intentarlo.";
  const t = (error ?? "la IA no terminó").trim();
  return t.length > 300 ? `${t.slice(0, 300)}…` : t;
}
