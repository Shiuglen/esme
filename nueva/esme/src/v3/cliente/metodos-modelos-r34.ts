// Ronda 34 (v3.34.0) — Métodos Cliente R34: Centro de Modelos, Esfuerzo por Modelo y Suscripciones.
// Fail-closed ante HTTP 4xx/5xx y sinGpuLocal: true inquebrantable (0 bytes binarios).
import {
  esValorPreferenciaSeguro,
  MODELOS_CENTRO_BASE_R34,
  resolverEsfuerzoValidoDeModelo,
  SUSCRIPCIONES_DEMO_R34,
} from "../catalogo-modelos-ui";
import type { ContextoClienteInternoV3 } from "./tipos-base";
import type {
  RespuestaCentroModelosV3,
  RespuestaSeleccionarModeloV3,
  SeleccionModeloActivaV3,
  SolicitudSeleccionarModeloV3,
} from "./tipos-modelos-r34";

const RE_CONTROL_BIDI_R34 = /[\x00-\x1f\x7f\s\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;
const RE_LOCAL_PROHIBIDO_R34 =
  /(?:^https?:\/\/|\blocalhost\b|(?:^|[/:@_-])127\.|(?:^|[/:@_-])0\.0\.0\.0(?:$|[/:@_-])|(?:^|[/:@_-])10\.|(?:^|[/:@_-])172\.(?:1[6-9]|2\d|3[01])\.|(?:^|[/:@_-])192\.168\.|(?:^|[/:@_-])169\.254\.|(?:^|[/:@_-])100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1|\[|\b(?:fd[0-9a-f]{2}|fe80):|:\d{2,5}\b|\.(?:lan|local|home|localhost)(?:$|[/:])|\.\.|\\|\/(?:home|users|root)(?:\/|$)|\bollama\b|\bvllm\b|llama\.cpp|\bllamacpp\b|lm-studio|\blmstudio\b|\blocalai\b|\bgguf\b|\bmlx\b|\blocal-)/i;

export function crearMetodosModelosR34(ctx: ContextoClienteInternoV3) {
  const { solicitarJson } = ctx;
  let seleccionDemo: SeleccionModeloActivaV3 = {
    modeloId: "esme/auto",
    esfuerzoId: "equilibrado",
  };

  return {
    async obtenerCentroModelos(): Promise<RespuestaCentroModelosV3> {
      const r = await solicitarJson<RespuestaCentroModelosV3>("GET", "/api/v3/modelos/centro");
      if (r.tipo === "ok") {
        return { ...r.datos, sinGpuLocal: true };
      }
      if (r.tipo === "error-http") {
        return {
          ok: false,
          version: "3.34.0",
          sinGpuLocal: true,
          seleccionActual: seleccionDemo,
          modelos: [],
          suscripciones: [],
          totalConectados: 0,
          generadoEnIso: new Date().toISOString(),
          error: r.error,
        };
      }
      const totalConectados = MODELOS_CENTRO_BASE_R34.filter((m) => m.estadoConexion !== "sin-conectar").length;
      return {
        ok: true,
        version: "3.34.0",
        sinGpuLocal: true,
        seleccionActual: { ...seleccionDemo },
        modelos: MODELOS_CENTRO_BASE_R34,
        suscripciones: SUSCRIPCIONES_DEMO_R34,
        totalConectados,
        generadoEnIso: new Date().toISOString(),
      };
    },

    async seleccionarModeloYEsfuerzo(
      req: SolicitudSeleccionarModeloV3,
    ): Promise<RespuestaSeleccionarModeloV3> {
      const modeloCrudo = typeof req.modeloId === "string" ? req.modeloId : "";
      const esfuerzoCrudo = req.esfuerzoId;
      const modeloInvalido =
        !modeloCrudo ||
        RE_CONTROL_BIDI_R34.test(modeloCrudo) ||
        RE_LOCAL_PROHIBIDO_R34.test(modeloCrudo) ||
        !esValorPreferenciaSeguro(modeloCrudo, "modelo");
      const esfuerzoInvalido =
        esfuerzoCrudo !== undefined &&
        (typeof esfuerzoCrudo !== "string" ||
          !esfuerzoCrudo ||
          RE_CONTROL_BIDI_R34.test(esfuerzoCrudo) ||
          RE_LOCAL_PROHIBIDO_R34.test(esfuerzoCrudo) ||
          !esValorPreferenciaSeguro(esfuerzoCrudo, "esfuerzo"));
      if (modeloInvalido || esfuerzoInvalido) {
        return {
          ok: false,
          sinGpuLocal: true,
          error: "Modelo o esfuerzo bloqueado por política sinGpuLocal / validación estricta.",
        };
      }
      const modeloId = modeloCrudo;
      const esfuerzoId = esfuerzoCrudo;

      const r = await solicitarJson<RespuestaSeleccionarModeloV3>(
        "POST",
        "/api/v3/modelos/seleccionar",
        { modeloId, ...(esfuerzoId ? { esfuerzoId } : {}) },
      );
      if (r.tipo === "ok") {
        if (r.datos.seleccionActual) seleccionDemo = { ...r.datos.seleccionActual };
        return { ...r.datos, sinGpuLocal: true };
      }
      if (r.tipo === "error-http") {
        return { ok: false, sinGpuLocal: true, error: r.error };
      }

      const modelo = MODELOS_CENTRO_BASE_R34.find((m) => m.id === modeloId);
      if (!modelo) {
        return { ok: false, sinGpuLocal: true, error: `Modelo '${modeloId}' no existe en el catálogo nube.` };
      }
      if (esfuerzoId && !modelo.esfuerzos.some((e) => e.id === esfuerzoId)) {
        const validos = modelo.esfuerzos.map((e) => e.id).join(", ");
        return {
          ok: false,
          sinGpuLocal: true,
          error: `Esfuerzo '${esfuerzoId}' no es válido para ${modelo.nombre} (permitidos: ${validos}).`,
        };
      }
      const esfuerzo = resolverEsfuerzoValidoDeModelo(modelo, esfuerzoId);
      seleccionDemo = { modeloId: modelo.id, esfuerzoId: esfuerzo.id };
      return {
        ok: true,
        sinGpuLocal: true,
        seleccionActual: { ...seleccionDemo },
        modelo,
        esfuerzo,
      };
    },
  };
}
