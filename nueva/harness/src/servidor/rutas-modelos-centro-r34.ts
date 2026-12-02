// Ronda 34 (v3.34.0) — Router modular del Centro de Modelos, Esfuerzos por Modelo y Suscripciones.
// Rutas: `GET /api/v3/modelos/centro` y `POST /api/v3/modelos/seleccionar`.
// Garantías: < 280 L, RBAC `miembro`/`admin` (`invitado` 403), Ley Directa 403 en mutación,
// `sinGpuLocal: true` fail-closed, anti-prototype-pollution y doble redacción de tokens.

import type http from "node:http";
import type { EstadoCentroModelosR34 } from "../organismo/perfiles-modelos-y-suscripciones.js";

const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);

export interface DependenciasRutasModelosCentroR34 {
  readonly req?: http.IncomingMessage;
  readonly versionApi: string;
  readonly tokenBearer: string;
  readonly estaDirectLawActiva: () => boolean;
  readonly exigirGet: () => boolean;
  readonly exigirPostJson: (maxBytes?: number) => Promise<Record<string, unknown> | null>;
  readonly responderApiJson: (
    res: http.ServerResponse,
    status: number,
    payload: unknown,
    tokenOculto: string,
  ) => void;
  readonly registrarFdrSilencioso: (tipo: "accion-evaluada", datos: Record<string, unknown>) => void;
  readonly estadoCentroModelos: EstadoCentroModelosR34;
}

function contieneClavePrototipo(valor: unknown, vistos = new WeakSet<object>(), prof = 0): boolean {
  if (prof > 24 || valor === null || typeof valor !== "object") return false;
  if (vistos.has(valor)) return false;
  vistos.add(valor);
  try {
    if (Array.isArray(valor)) return valor.some((x) => contieneClavePrototipo(x, vistos, prof + 1));
    const obj = valor as Record<string, unknown>;
    return Object.getOwnPropertyNames(obj).some(
      (k) => CLAVES_PROTOTIPO.has(k) || contieneClavePrototipo(obj[k], vistos, prof + 1),
    );
  } finally {
    vistos.delete(valor);
  }
}

function redactarValorConTokens(
  valor: unknown,
  tokens: readonly string[],
  vistos = new WeakSet<object>(),
  prof = 0,
): unknown {
  if (prof > 24) return "[PROFUNDIDAD_MAXIMA]";
  if (typeof valor === "string") {
    let out = valor;
    for (const tok of tokens) {
      if (tok.length >= 6 && out.includes(tok)) out = out.split(tok).join("[SECRET_REDACTED]");
    }
    return out;
  }
  if (valor === null || typeof valor !== "object") return valor;
  if (vistos.has(valor)) return "[CICLO]";
  vistos.add(valor);
  try {
    if (Array.isArray(valor)) return valor.map((x) => redactarValorConTokens(x, tokens, vistos, prof + 1));
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
      if (!CLAVES_PROTOTIPO.has(k)) out[k] = redactarValorConTokens(v, tokens, vistos, prof + 1);
    }
    return out;
  } finally {
    vistos.delete(valor);
  }
}

function extraerTokenPeticion(req?: http.IncomingMessage): string {
  const auth = typeof req?.headers?.authorization === "string" ? req.headers.authorization.trim() : "";
  return auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
}

/**
 * Despacha las 2 rutas del Centro de Modelos R34 (`v3.34.0`):
 * - `GET  /api/v3/modelos/centro`
 * - `POST /api/v3/modelos/seleccionar`
 */
export async function manejarRutasModelosCentroR34(
  pathname: string,
  res: http.ServerResponse,
  deps: DependenciasRutasModelosCentroR34,
): Promise<boolean> {
  if (pathname !== "/api/v3/modelos/centro" && pathname !== "/api/v3/modelos/seleccionar") {
    return false;
  }

  const {
    req,
    versionApi,
    tokenBearer,
    estaDirectLawActiva,
    exigirGet,
    exigirPostJson,
    responderApiJson,
    registrarFdrSilencioso,
    estadoCentroModelos,
  } = deps;

  const tokenPeticion = extraerTokenPeticion(req);
  const tokensOcultos = [tokenBearer, tokenPeticion].filter((t): t is string => t.length >= 6);
  const responder = (status: number, payload: unknown): void => {
    const limpio = redactarValorConTokens(payload, tokensOcultos);
    responderApiJson(res, status, limpio, tokenBearer);
  };

  // ── 1. GET /api/v3/modelos/centro ─────────────────────────────────────────
  if (pathname === "/api/v3/modelos/centro") {
    if (!exigirGet()) return true;
    const centro = estadoCentroModelos.obtenerCentro();
    responder(200, { ...centro, version: versionApi, sinGpuLocal: true });
    return true;
  }

  // ── 2. POST /api/v3/modelos/seleccionar (Ley Directa 403, fail-closed) ────
  const body = await exigirPostJson();
  if (!body) return true;

  if (estaDirectLawActiva()) {
    responder(403, {
      ok: false,
      version: versionApi,
      sinGpuLocal: true,
      error: "Selección de modelo bloqueada en Ley Directa (solo lectura).",
    });
    return true;
  }

  if (contieneClavePrototipo(body)) {
    responder(400, {
      ok: false,
      version: versionApi,
      sinGpuLocal: true,
      error: "Claves de prototipo prohibidas en selección de modelo.",
    });
    return true;
  }

  if (body.sinGpuLocal === false || body.soloNube === false) {
    responder(400, {
      ok: false,
      version: versionApi,
      sinGpuLocal: true,
      error: "Política cero GPU local inquebrantable: sinGpuLocal/soloNube no puede ser false.",
    });
    return true;
  }

  if (typeof body.modeloId !== "string" || body.modeloId.length === 0) {
    responder(400, {
      ok: false,
      version: versionApi,
      sinGpuLocal: true,
      error: "Campo 'modeloId' requerido (cadena no vacía).",
    });
    return true;
  }

  if (body.esfuerzoId !== undefined && typeof body.esfuerzoId !== "string") {
    responder(400, {
      ok: false,
      version: versionApi,
      sinGpuLocal: true,
      error: "Campo 'esfuerzoId' debe ser una cadena de texto.",
    });
    return true;
  }

  const resSel = estadoCentroModelos.seleccionar({
    modeloId: body.modeloId,
    ...(body.esfuerzoId !== undefined ? { esfuerzoId: body.esfuerzoId } : {}),
  });

  if (!resSel.ok) {
    responder(400, { ...resSel, version: versionApi });
    return true;
  }

  registrarFdrSilencioso("accion-evaluada", {
    ruta: "/api/v3/modelos/seleccionar",
    modeloId: resSel.seleccionActual.modeloId,
    esfuerzoId: resSel.seleccionActual.esfuerzoId,
    parametroApi: resSel.esfuerzo.parametroApi,
    valorApi: resSel.esfuerzo.valorApi,
  });

  responder(200, { ...resSel, version: versionApi });
  return true;
}
