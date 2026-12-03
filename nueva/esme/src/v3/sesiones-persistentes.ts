// Ronda 33 (v3.33.0) — Persistencia real en localStorage para sesiones de Esme.
// 0 tokens/secretos/JWT/credenciales URL ni rutas privadas (incl. enlacePanel y relevo), límite seguro.
import type { CasaIA } from "./IconosCasa";
import type { MensajeEstudioV3 } from "./vistas/VistaEstudioChat";
export const CLAVE_STORAGE_SESIONES_V3 = "esme.v3.sesiones.v1";
export const MAX_SESIONES_PERSISTENTES_V3 = 24;
export const MAX_MENSAJES_POR_SESION_V3 = 60;
export const MAX_CARACTERES_MENSAJE_V3 = 12_000;
export type IconoSesionPersistenteV3 = "mensaje" | "navegador" | "codigo" | "forja";

export interface SesionPersistenteV3 {
  readonly id: string;
  readonly titulo: string;
  readonly proyecto: string;
  readonly icono: IconoSesionPersistenteV3;
  readonly actualizadaEnIso: string;
  readonly hace?: string;
  readonly esEjemplo?: boolean;
  readonly mensajes: readonly MensajeEstudioV3[];
}

const RE_CONTROLES_Y_BIDI = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const RE_BEARER_SECRETO = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const RE_CREDS_URL = /(https?:\/\/)[^/\s:@]+:[^/\s@]+@/gi;
const RE_TOKEN_PROVEEDOR =
  /\b(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{12,}|AIza[0-9A-Za-z_-]{20,}|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,})\b/g;
const RE_BLOQUE_PEM = /-----BEGIN [A-Z0-9 ]+-----[\s\S]*?-----END [A-Z0-9 ]+-----/g;
const RE_RUTA_PRIVADA =
  /(?:\/(?:home|users)\/[A-Za-z0-9._-]+|\/root(?:\/[A-Za-z0-9._-]*)?|[A-Za-z]:\\Users\\[A-Za-z0-9._-]+)/gi;
const CASAS_VALIDAS = new Set<CasaIA>([
  "esme",
  "anthropic",
  "google",
  "openai",
  "deepseek",
  "qwen",
  "xai",
  "mistral",
  "groq",
  "openrouter",
]);

export function sanearTextoParaPersistencia(texto: string, maxLen = MAX_CARACTERES_MENSAJE_V3): string {
  return texto
    .replace(RE_CONTROLES_Y_BIDI, "")
    .replace(RE_BLOQUE_PEM, "[SECRET_REDACTED]")
    .replace(RE_CREDS_URL, "$1[CREDS_REDACTED]@")
    .replace(RE_BEARER_SECRETO, "Bearer [SECRET_REDACTED]")
    .replace(RE_TOKEN_PROVEEDOR, "[SECRET_REDACTED]")
    .replace(RE_RUTA_PRIVADA, "[PATH_REDACTED]")
    .slice(0, maxLen);
}

function sanearMensaje(m: MensajeEstudioV3): MensajeEstudioV3 {
  return {
    id: sanearTextoParaPersistencia(m.id, 96),
    rol: m.rol === "usuario" ? "usuario" : "asistente",
    texto: sanearTextoParaPersistencia(m.texto, MAX_CARACTERES_MENSAJE_V3),
    ...(m.casa ? { casa: m.casa } : {}),
    ...(m.modelo ? { modelo: sanearTextoParaPersistencia(m.modelo, 80) } : {}),
    ...(m.esfuerzoUsado ? { esfuerzoUsado: sanearTextoParaPersistencia(m.esfuerzoUsado, 48) } : {}),
    ...(typeof m.duracionMs === "number" && Number.isFinite(m.duracionMs) && m.duracionMs >= 0
      ? { duracionMs: Math.round(m.duracionMs) }
      : {}),
    ...(m.artefactoId ? { artefactoId: sanearTextoParaPersistencia(m.artefactoId, 64) } : {}),
    ...(m.memoriaActualizada && m.memoriaActualizada.guardada
      ? {
          memoriaActualizada: {
            guardada: true,
            resumen: sanearTextoParaPersistencia(m.memoriaActualizada.resumen, 140),
            hechoId: sanearTextoParaPersistencia(m.memoriaActualizada.hechoId, 64),
          },
        }
      : {}),
    ...(m.veredicto ? { veredicto: sanearTextoParaPersistencia(m.veredicto, 120) } : {}),
    ...(m.reciboSha256 ? { reciboSha256: sanearTextoParaPersistencia(m.reciboSha256, 80) } : {}),
    ...(m.modoEjecucion ? { modoEjecucion: m.modoEjecucion } : {}),
    ...(m.pasos && m.pasos.length > 0
      ? {
          pasos: m.pasos.slice(0, 16).map((p) => ({
            paso: sanearTextoParaPersistencia(p.paso, 200),
            herramienta: sanearTextoParaPersistencia(p.herramienta, 80),
            duracionMs: Number.isFinite(p.duracionMs) ? Math.max(0, Math.round(p.duracionMs)) : 0,
            ...(typeof p.ahorroPct === "number" ? { ahorroPct: p.ahorroPct } : {}),
            ...(p.veredicto ? { veredicto: sanearTextoParaPersistencia(p.veredicto, 80) } : {}),
          })),
        }
      : {}),
    ...(m.enlacePanel
      ? {
          enlacePanel: {
            modo: m.enlacePanel.modo,
            etiqueta: sanearTextoParaPersistencia(m.enlacePanel.etiqueta, 120),
          },
        }
      : {}),
    ...(m.relevo
      ? {
          relevo: {
            casaOriginal: m.relevo.casaOriginal,
            modeloOriginal: sanearTextoParaPersistencia(m.relevo.modeloOriginal, 80),
            motivo: sanearTextoParaPersistencia(m.relevo.motivo, 200),
            ...(m.relevo.resueltoCon ? { resueltoCon: sanearTextoParaPersistencia(m.relevo.resueltoCon, 80) } : {}),
            alternativas: m.relevo.alternativas.slice(0, 6).map((a) => ({
              casa: a.casa,
              modelo: sanearTextoParaPersistencia(a.modelo, 80),
              etiqueta: sanearTextoParaPersistencia(a.etiqueta, 80),
              wilsonPct: Number.isFinite(a.wilsonPct) ? a.wilsonPct : 0,
            })),
          },
        }
      : {}),
  };
}

function obtenerStorageSeguro(storage?: Storage | null): Storage | null {
  if (storage !== undefined) return storage;
  try {
    return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function formatearHaceRelativo(iso: string, ahoraMs = Date.now()): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "ahora";
  const seg = Math.max(0, Math.floor((ahoraMs - ts) / 1000));
  if (seg < 60) return "ahora";
  const min = Math.floor(seg / 60);
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

export function inferirTituloSesion(mensajes: readonly MensajeEstudioV3[], fallback = "Nueva conversación"): string {
  const u = mensajes.find((m) => m.rol === "usuario" && m.texto.trim().length > 0);
  if (!u) return fallback;
  const limpio = sanearTextoParaPersistencia(u.texto, 72).replace(/\s+/g, " ").trim();
  return limpio.length > 56 ? `${limpio.slice(0, 55)}…` : limpio || fallback;
}

export function cargarSesionesPersistentes(storage?: Storage | null): readonly SesionPersistenteV3[] {
  const st = obtenerStorageSeguro(storage);
  if (!st) return [];
  try {
    const raw = st.getItem(CLAVE_STORAGE_SESIONES_V3);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    if (!Array.isArray(parsed)) return [];
    const validas: SesionPersistenteV3[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      if (obj.esEjemplo === true || typeof obj.id !== "string" || !obj.id.trim() || !Array.isArray(obj.mensajes)) continue;
      const msgs: MensajeEstudioV3[] = [];
      for (const rawMsg of obj.mensajes) {
        if (!rawMsg || typeof rawMsg !== "object") continue;
        const m = rawMsg as Record<string, unknown>;
        if (typeof m.id !== "string" || typeof m.texto !== "string") continue;
        if (m.rol !== "usuario" && m.rol !== "asistente") continue;
        const casa = typeof m.casa === "string" && CASAS_VALIDAS.has(m.casa as CasaIA) ? (m.casa as CasaIA) : undefined;
        msgs.push(
          sanearMensaje({
            id: m.id,
            rol: m.rol,
            texto: m.texto,
            ...(casa ? { casa } : {}),
            ...(typeof m.modelo === "string" ? { modelo: m.modelo } : {}),
            ...(typeof m.esfuerzoUsado === "string" ? { esfuerzoUsado: m.esfuerzoUsado } : {}),
            ...(typeof m.duracionMs === "number" && Number.isFinite(m.duracionMs) && m.duracionMs >= 0
              ? { duracionMs: Math.round(m.duracionMs) }
              : {}),
            ...(typeof m.artefactoId === "string" ? { artefactoId: m.artefactoId } : {}),
            ...(m.memoriaActualizada &&
            typeof m.memoriaActualizada === "object" &&
            (m.memoriaActualizada as Record<string, unknown>).guardada === true &&
            typeof (m.memoriaActualizada as Record<string, unknown>).resumen === "string" &&
            typeof (m.memoriaActualizada as Record<string, unknown>).hechoId === "string"
              ? {
                  memoriaActualizada: {
                    guardada: true,
                    resumen: (m.memoriaActualizada as Record<string, unknown>).resumen as string,
                    hechoId: (m.memoriaActualizada as Record<string, unknown>).hechoId as string,
                  },
                }
              : {}),
            ...(typeof m.veredicto === "string" ? { veredicto: m.veredicto } : {}),
            ...(typeof m.reciboSha256 === "string" ? { reciboSha256: m.reciboSha256 } : {}),
            ...(m.modoEjecucion === "real" || m.modoEjecucion === "local" ? { modoEjecucion: m.modoEjecucion } : {}),
          }),
        );
      }
      if (msgs.length === 0) continue;
      const ic = obj.icono;
      const icono: IconoSesionPersistenteV3 = ic === "navegador" || ic === "codigo" || ic === "forja" ? ic : "mensaje";
      validas.push({
        id: sanearTextoParaPersistencia(obj.id.trim(), 80),
        titulo: typeof obj.titulo === "string" && obj.titulo.trim()
          ? sanearTextoParaPersistencia(obj.titulo.trim(), 72)
          : inferirTituloSesion(msgs),
        proyecto: typeof obj.proyecto === "string" && obj.proyecto.trim()
          ? sanearTextoParaPersistencia(obj.proyecto.trim(), 64)
          : "Esme v3",
        icono,
        actualizadaEnIso: typeof obj.actualizadaEnIso === "string" && Number.isFinite(Date.parse(obj.actualizadaEnIso))
          ? obj.actualizadaEnIso
          : new Date().toISOString(),
        esEjemplo: false,
        mensajes: msgs.slice(-MAX_MENSAJES_POR_SESION_V3),
      });
      if (validas.length >= MAX_SESIONES_PERSISTENTES_V3) break;
    }
    return validas;
  } catch {
    return [];
  }
}

export function guardarSesionesPersistentes(sesiones: readonly SesionPersistenteV3[], storage?: Storage | null): boolean {
  const st = obtenerStorageSeguro(storage);
  if (!st) return false;
  try {
    const depuradas = sesiones
      .filter((s) => !s.esEjemplo && s.mensajes.length > 0)
      .slice(0, MAX_SESIONES_PERSISTENTES_V3)
      .map((s) => ({
        id: sanearTextoParaPersistencia(s.id, 80),
        titulo: sanearTextoParaPersistencia(s.titulo, 72),
        proyecto: sanearTextoParaPersistencia(s.proyecto, 64),
        icono: s.icono,
        actualizadaEnIso: s.actualizadaEnIso,
        mensajes: s.mensajes.slice(-MAX_MENSAJES_POR_SESION_V3).map(sanearMensaje),
      }));
    if (depuradas.length === 0) st.removeItem(CLAVE_STORAGE_SESIONES_V3);
    else st.setItem(CLAVE_STORAGE_SESIONES_V3, JSON.stringify(depuradas));
    return true;
  } catch {
    return false;
  }
}

export function crearOActualizarSesionPersistente(
  sesiones: readonly SesionPersistenteV3[],
  opts: {
    readonly sesionId: string | null;
    readonly proyecto: string;
    readonly mensajes: readonly MensajeEstudioV3[];
    readonly icono?: IconoSesionPersistenteV3;
    readonly ahoraIso?: string;
  },
): { readonly sesionActivaId: string; readonly sesiones: readonly SesionPersistenteV3[] } {
  const limpios = opts.mensajes.slice(-MAX_MENSAJES_POR_SESION_V3).map(sanearMensaje);
  const existente = opts.sesionId ? sesiones.find((s) => s.id === opts.sesionId && !s.esEjemplo) : undefined;
  const idReal = existente ? existente.id : `ses-u-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const actualizada: SesionPersistenteV3 = {
    id: idReal,
    titulo: inferirTituloSesion(limpios, existente?.titulo ?? "Nueva conversación"),
    proyecto: sanearTextoParaPersistencia(opts.proyecto, 64) || "Esme v3",
    icono: opts.icono ?? existente?.icono ?? "mensaje",
    actualizadaEnIso: opts.ahoraIso ?? new Date().toISOString(),
    esEjemplo: false,
    mensajes: limpios,
  };
  return {
    sesionActivaId: idReal,
    sesiones: [actualizada, ...sesiones.filter((s) => s.id !== idReal && !s.esEjemplo)].slice(0, MAX_SESIONES_PERSISTENTES_V3),
  };
}

export function eliminarSesionPersistente(sesiones: readonly SesionPersistenteV3[], sesionId: string): readonly SesionPersistenteV3[] {
  return sesiones.filter((s) => s.id !== sesionId && !s.esEjemplo);
}

export function deshacerUltimoTurnoDeMensajes(mensajes: readonly MensajeEstudioV3[]): readonly MensajeEstudioV3[] {
  if (mensajes.length === 0) return [];
  let idx = mensajes.length - 1;
  while (idx >= 0 && mensajes[idx]!.rol === "asistente") idx -= 1;
  return idx >= 0 && mensajes[idx]!.rol === "usuario" ? mensajes.slice(0, idx) : mensajes.slice(0, -1);
}

export function resolverSesionesVisiblesRail(
  sesionesUsuario: readonly SesionPersistenteV3[],
  ejemplos: readonly SesionPersistenteV3[],
): readonly SesionPersistenteV3[] {
  return sesionesUsuario.length > 0 ? sesionesUsuario : ejemplos.map((e) => ({ ...e, esEjemplo: true }));
}
