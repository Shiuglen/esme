// Ronda 35 (v3.35.0) — Router modular de Experiencia Universal:
// - `POST /api/v3/voz/estructurar`: Rust #14 (`purificar_intencion_voz`) + VAD RMS/silencio
// - `POST /api/v3/artefactos/emerger`: síntesis de artefactos emergentes per-nonce CSP + memoria implícita
// Garantías: < 300 L, RBAC `miembro`/`admin` (`invitado` 403), Ley Directa 403 en mutaciones,
// `sinGpuLocal: true` fail-closed, anti-prototype-pollution y doble redacción de tokens.

import type http from "node:http";
import type { AlmacenCognitivoAceV3 } from "../organismo/almacen-ace-persistente.js";
import type { AlmacenArtefactosVivosV3 } from "../organismo/almacen-artefactos-vivos.js";
import {
  estructurarTurnoVoz,
  sintetizarArtefactoEmergente,
  type IdiomaVozR35,
  type TipoArtefactoEmergenteR35,
} from "../organismo/voz-y-artefactos-emergentes.js";

const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);
const TIPOS_ARTEFACTO_VALIDOS_R35 = new Set<TipoArtefactoEmergenteR35>([
  "html-interactivo",
  "svg-diagrama",
  "documento-md",
  "codigo",
]);
const RE_GPU_LOCAL_ARTEFACTO_R35 =
  /(?:https?:\/\/(?:localhost|127\.|0\.0\.0\.0|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|169\.254\.|\[[^\]]*:[^\]]*\])|\blocalhost\b|(?<![\d.])(?:127\.(?:\d{1,3}\.){2}\d{1,3}|0\.0\.0\.0|10\.(?:\d{1,3}\.){2}\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}|169\.254\.\d{1,3}\.\d{1,3})(?![\d.])|\[(?:::1?|::ffff:[0-9a-f.:]+|f[cd][0-9a-f]{2}:[0-9a-f:]*|fe80:[0-9a-f:%]*|(?:0*:){2,}1)\]|(?:^|[\s"'(\/@])::1(?=$|[\s"')\/:?#\]])|\b[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:lan|local|home|internal)\b|\.gguf\b|\b(?:ollama|vllm|llama\.cpp|llamacpp|lm-studio|lmstudio|localai|mlx|mlx-lm|gguf)\b)/i;

export interface DependenciasRutasExperienciaR35 {
  readonly req?: http.IncomingMessage;
  readonly versionApi: string;
  readonly tokenBearer: string;
  readonly estaDirectLawActiva: () => boolean;
  readonly exigirPostJson: (maxBytes?: number) => Promise<Record<string, unknown> | null>;
  readonly responderApiJson: (
    res: http.ServerResponse,
    status: number,
    payload: unknown,
    tokenOculto: string,
  ) => void;
  readonly registrarFdrSilencioso: (tipo: "accion-evaluada", datos: Record<string, unknown>) => void;
  readonly almacenAce: AlmacenCognitivoAceV3;
  readonly almacenArtefactosVivos: AlmacenArtefactosVivosV3;
  readonly ahora: () => Date;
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
 * Despacha las 2 rutas de Experiencia Universal R35 (`v3.35.0`):
 * - `POST /api/v3/voz/estructurar`
 * - `POST /api/v3/artefactos/emerger`
 */
export async function manejarRutasExperienciaR35(
  pathname: string,
  res: http.ServerResponse,
  deps: DependenciasRutasExperienciaR35,
): Promise<boolean> {
  if (pathname !== "/api/v3/voz/estructurar" && pathname !== "/api/v3/artefactos/emerger") {
    return false;
  }

  const {
    req,
    versionApi,
    tokenBearer,
    estaDirectLawActiva,
    exigirPostJson,
    responderApiJson,
    registrarFdrSilencioso,
    almacenAce,
    almacenArtefactosVivos,
    ahora,
  } = deps;

  const tokenPeticion = extraerTokenPeticion(req);
  const tokensOcultos = [tokenBearer, tokenPeticion].filter((t): t is string => t.length >= 6);
  const responder = (status: number, payload: unknown): void => {
    const limpio = redactarValorConTokens(payload, tokensOcultos);
    responderApiJson(res, status, limpio, tokenBearer);
  };

  // ── 1. POST /api/v3/voz/estructurar (Rust #14 + VAD, solo lectura) ────────
  if (pathname === "/api/v3/voz/estructurar") {
    const body = await exigirPostJson();
    if (!body) return true;
    if (contieneClavePrototipo(body)) {
      responder(400, { ok: false, version: versionApi, sinGpuLocal: true, error: "Claves de prototipo prohibidas." });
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
    for (const campo of ["energiaRms", "silencioMs", "umbralRms", "umbralSilencioMs"] as const) {
      if (body[campo] !== undefined && typeof body[campo] !== "number") {
        responder(400, { ok: false, version: versionApi, sinGpuLocal: true, error: `Campo '${campo}' debe ser numérico.` });
        return true;
      }
    }
    if (body.idioma !== undefined && typeof body.idioma !== "string") {
      responder(400, { ok: false, version: versionApi, sinGpuLocal: true, error: "Campo 'idioma' debe ser texto." });
      return true;
    }

    const resVoz = await estructurarTurnoVoz(
      {
        transcripcionCruda: typeof body.transcripcionCruda === "string" ? body.transcripcionCruda : "",
        ...(typeof body.idioma === "string" ? { idioma: body.idioma as IdiomaVozR35 } : {}),
        ...(typeof body.energiaRms === "number" ? { energiaRms: body.energiaRms } : {}),
        ...(typeof body.silencioMs === "number" ? { silencioMs: body.silencioMs } : {}),
        ...(typeof body.umbralRms === "number" ? { umbralRms: body.umbralRms } : {}),
        ...(typeof body.umbralSilencioMs === "number" ? { umbralSilencioMs: body.umbralSilencioMs } : {}),
      },
      { tokensOcultos, ahora },
    );

    if (resVoz.ok) {
      registrarFdrSilencioso("accion-evaluada", {
        ruta: "/api/v3/voz/estructurar",
        motor: resVoz.motor,
        intencion: resVoz.intencion,
        autocorreccionesAplicadas: resVoz.autocorreccionesAplicadas,
        accionIrreversibleDetectada: resVoz.accionIrreversibleDetectada,
      });
    }
    responder(resVoz.ok ? 200 : 400, { ...resVoz, version: versionApi, sinGpuLocal: true });
    return true;
  }

  // ── 2. POST /api/v3/artefactos/emerger (Ley Directa 403, per-nonce CSP) ───
  const body = await exigirPostJson();
  if (!body) return true;
  if (estaDirectLawActiva()) {
    responder(403, {
      ok: false,
      version: versionApi,
      sinGpuLocal: true,
      error: "Generación de artefactos y memoria implícita bloqueada en Ley Directa (solo lectura).",
    });
    return true;
  }
  if (contieneClavePrototipo(body)) {
    responder(400, { ok: false, version: versionApi, sinGpuLocal: true, error: "Claves de prototipo prohibidas." });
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
  if (typeof body.prompt !== "string" || body.prompt.trim().length === 0) {
    responder(400, { ok: false, version: versionApi, sinGpuLocal: true, error: "Campo 'prompt' requerido y no vacío." });
    return true;
  }
  if (body.codigoActual !== undefined && typeof body.codigoActual !== "string") {
    responder(400, { ok: false, version: versionApi, sinGpuLocal: true, error: "Campo 'codigoActual' debe ser texto." });
    return true;
  }
  if (body.tituloActual !== undefined && typeof body.tituloActual !== "string") {
    responder(400, { ok: false, version: versionApi, sinGpuLocal: true, error: "Campo 'tituloActual' debe ser texto." });
    return true;
  }
  if (
    body.tipoActual !== undefined &&
    (typeof body.tipoActual !== "string" || !TIPOS_ARTEFACTO_VALIDOS_R35.has(body.tipoActual as TipoArtefactoEmergenteR35))
  ) {
    responder(400, {
      ok: false,
      version: versionApi,
      sinGpuLocal: true,
      error: "Campo 'tipoActual' inválido (permitidos: html-interactivo, svg-diagrama, documento-md, codigo).",
    });
    return true;
  }
  const textosGpuLocal = [
    body.prompt,
    typeof body.codigoActual === "string" ? body.codigoActual : "",
    typeof body.tituloActual === "string" ? body.tituloActual : "",
  ];
  if (textosGpuLocal.some((t) => t.length > 0 && RE_GPU_LOCAL_ARTEFACTO_R35.test(t))) {
    responder(400, {
      ok: false,
      version: versionApi,
      sinGpuLocal: true,
      error: "Política cero GPU local: destino o proveedor local prohibido en solicitud de artefacto.",
    });
    return true;
  }
  if (
    body.versionBase !== undefined &&
    (typeof body.versionBase !== "number" || !Number.isInteger(body.versionBase) || body.versionBase < 1 || body.versionBase > 1_000)
  ) {
    responder(400, {
      ok: false,
      version: versionApi,
      sinGpuLocal: true,
      error: "Campo 'versionBase' debe ser entero en [1, 1000].",
    });
    return true;
  }

  const resArt = sintetizarArtefactoEmergente(
    {
      prompt: body.prompt,
      ...(typeof body.codigoActual === "string" ? { codigoActual: body.codigoActual } : {}),
      ...(typeof body.tituloActual === "string" ? { tituloActual: body.tituloActual } : {}),
      ...(typeof body.tipoActual === "string" ? { tipoActual: body.tipoActual as TipoArtefactoEmergenteR35 } : {}),
      ...(typeof body.versionBase === "number" ? { versionBase: body.versionBase } : {}),
    },
    almacenArtefactosVivos,
    { almacenAce, tokensOcultos, ahora },
  );

  if (!resArt.ok) {
    responder(400, { ...resArt, version: versionApi, sinGpuLocal: true });
    return true;
  }

  registrarFdrSilencioso("accion-evaluada", {
    ruta: "/api/v3/artefactos/emerger",
    artefactoId: resArt.artefacto?.id ?? null,
    tipo: resArt.artefacto?.tipo ?? null,
    memoriaActualizada: Boolean(resArt.memoriaActualizada?.guardada),
  });
  responder(200, { ...resArt, version: versionApi, sinGpuLocal: true });
  return true;
}
