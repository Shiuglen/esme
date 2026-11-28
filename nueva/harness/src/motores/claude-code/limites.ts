// El uso y los límites del plan de la persona, como los cuenta Claude Code, y la clase de cada fallo que acaba un turno.
// Fuentes: sdk.d.ts 0.3.319 (`SDKRateLimitInfo`, `SDKControlGetUsageResponse`, `SDKAssistantMessageError`), errors.md (textos de
// límite y de sesión) y la prueba oficial tests/test_rate_limit_event_repro.py (claude-agent-sdk-python).
// OJO con las unidades (comprobado en las fuentes, no con el binario): en `rate_limit_event` la prueba oficial pone
// `utilization: 0.85` (fracción) y `resetsAt: 1700000000` (segundos); en la respuesta de `get_usage` el tipo dice «Percentage of the
// window used, 0-100» y `resets_at` es ISO 8601. Aquí todo sale como fracción 0..1 y milisegundos desde 1970.
import type { InfoLimite, MensajeAsistente, MensajeResultado } from "./protocolo.js";

export type VentanaPlan = "five_hour" | "seven_day" | "seven_day_opus" | "seven_day_sonnet" | "seven_day_overage_included" | "overage" | string;

export type LecturaLimite = {
  readonly ventana: VentanaPlan | undefined;
  readonly estado: "permitido" | "aviso" | "cortado";
  /** Fracción gastada, 0..1, si el binario la dio. */
  readonly usado?: number;
  /** Cuándo se renueva, en milisegundos desde 1970. */
  readonly renueva?: number;
  /** El corte es porque se acabó lo incluido y hacen falta créditos (errorCode "credits_required"). */
  readonly faltanCreditos?: boolean;
  /** El crédito extra no está disponible (motivo del binario: out_of_credits, org_level_disabled…). */
  readonly sinExtra?: string;
};

const ms = (t: number): number => (t < 1e12 ? t * 1000 : t);
const fraccion = (u: number): number => (u > 1 ? u / 100 : u);

/** Lee un `rate_limit_event`. */
export function leerLimite(info: InfoLimite): LecturaLimite {
  const estado = info.status === "rejected" ? "cortado" : info.status === "allowed_warning" ? "aviso" : "permitido";
  return {
    ventana: info.rateLimitType, estado,
    ...(typeof info.utilization === "number" && Number.isFinite(info.utilization) ? { usado: fraccion(info.utilization) } : {}),
    ...(typeof info.resetsAt === "number" && Number.isFinite(info.resetsAt) ? { renueva: ms(info.resetsAt) } : {}),
    ...(info.errorCode === "credits_required" ? { faltanCreditos: true } : {}),
    ...(info.overageDisabledReason ? { sinExtra: info.overageDisabledReason } : {}),
  };
}

export type VentanaUso = { readonly usado: number | null; readonly renueva: number | null };
export type UsoDelPlan = {
  /** pro, max, team, enterprise; null con clave de API o proveedor de nube. */
  readonly suscripcion: string | null;
  readonly ventanas: Readonly<Record<string, VentanaUso>>;
  /** Coste estimado y líneas de la sesión del proceso, tal como las da el binario. */
  readonly sesion?: { readonly costeUsd: number; readonly lineasAnadidas: number; readonly lineasQuitadas: number };
};

/** Lee la respuesta de `get_usage` (experimental según el tipo: «the shape may change»). */
export function leerUso(r: Record<string, unknown>): UsoDelPlan {
  const ventanas: Record<string, VentanaUso> = {};
  const rl = r.rate_limits as Record<string, unknown> | null | undefined;
  if (rl && typeof rl === "object") {
    for (const [k, v] of Object.entries(rl)) {
      if (!v || typeof v !== "object" || Array.isArray(v)) continue;
      const w = v as { utilization?: unknown; resets_at?: unknown };
      if (!("utilization" in w) && !("resets_at" in w)) continue;
      const u = typeof w.utilization === "number" ? w.utilization / 100 : null;
      const t = typeof w.resets_at === "string" ? Date.parse(w.resets_at) : NaN;
      ventanas[k] = { usado: u, renueva: Number.isFinite(t) ? t : null };
    }
  }
  const s = r.session as Record<string, unknown> | undefined;
  return {
    suscripcion: typeof r.subscription_type === "string" ? r.subscription_type : null,
    ventanas,
    ...(s && typeof s === "object" ? { sesion: { costeUsd: Number(s.total_cost_usd) || 0, lineasAnadidas: Number(s.total_lines_added) || 0, lineasQuitadas: Number(s.total_lines_removed) || 0 } } : {}),
  };
}

/** Clase de un fallo que acaba un turno. «cuota»: el plan cortó (no se reintenta contra el mismo: relevo). «sesion»: la persona
 *  tiene que entrar con `claude` (Esme no toca la credencial). «red»: reintentable. «otro»: el resto. */
export type ClaseFallo = "cuota" | "sesion" | "red" | "otro";

const CUOTA = /hit your (session|weekly|opus|sonnet|[a-z]+) limit|usage limit|credits? required|out of credits|spend limit/i;
const SESION = /not logged in|please run \/login|authentication required|sign in again|invalid api key|oauth token (has )?expired|could not resolve authentication/i;
const RED = /overloaded|server is temporarily limiting|request rejected \(429\)|ECONNRESET|ETIMEDOUT|socket hang up|network/i;

export function claseDeTexto(t: string): ClaseFallo {
  if (CUOTA.test(t)) return "cuota";
  if (SESION.test(t)) return "sesion";
  if (RED.test(t)) return "red";
  return "otro";
}

/** Clase del `error` de un mensaje del asistente (`SDKAssistantMessageError`). */
export function claseDeErrorAsistente(e: NonNullable<MensajeAsistente["error"]>): ClaseFallo {
  if (e === "rate_limit" || e === "billing_error") return "cuota";
  if (e === "authentication_failed" || e === "oauth_org_not_allowed" || e === "account_on_hold" || e === "verification_required") return "sesion";
  if (e === "overloaded" || e === "server_error") return "red";
  return "otro";
}

/** ¿Fue un fallo el `result`? Devuelve su texto y su clase, o undefined si el turno acabó bien. */
export function falloDeResultado(r: MensajeResultado): { readonly texto: string; readonly clase: ClaseFallo } | undefined {
  if (r.subtype === "success" && !r.is_error) return undefined;
  const texto = (r.is_error && r.result ? r.result : r.errors?.join("; ") || r.result || r.subtype || "Claude Code acabó con un error").trim();
  return { texto, clase: claseDeTexto(texto) };
}
