// Ronda 35 (v3.35.0) — Métodos Cliente R35: Voz Natural (`POST /api/v3/voz/estructurar`)
// y Artefactos Emergentes (`POST /api/v3/artefactos/emerger`), fail-closed ante 4xx/5xx y sinGpuLocal: true.
import {
  detectarMemoriaImplicitaLocal,
  sintetizarArtefactoDemoLocal,
} from "../extractor-artefactos-emergentes";
import {
  calcularVadVoz,
  MAX_BYTES_VOZ_R35,
  purificarIntencionVozLocal,
} from "../motor-voz-vivo";
import type { ContextoClienteInternoV3 } from "./tipos-base";
import type {
  EntradaPurificarVozV3,
  RespuestaEmergerArtefactoV3,
  ResultadoPurificarVozV3,
  SolicitudEmergerArtefactoV3,
} from "./tipos-experiencia-r35";

const RE_CONTROL_BIDI_R35 = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;
const RE_GPU_LOCAL_R35 =
  /(?:\blocalhost\b|(?:^|[\s"'(\[/:@=])(?:127\.\d{1,3}\.\d{1,3}\.\d{1,3}|0\.0\.0\.0|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|169\.254\.\d{1,3}\.\d{1,3}|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3})|\[[^\]]*:[^\]]*\]|::1\b|\b(?:fd[0-9a-f]{2}|fe80):|[a-z0-9-]+\.(?:lan|local|home|localhost)\b|\b(?:ollama|vllm|llama\.cpp|llamacpp|lm-studio|lmstudio|localai|gguf|mlx)\b|\.gguf\b)/i;

export function crearMetodosExperienciaR35(ctx: ContextoClienteInternoV3) {
  const { solicitarJson } = ctx;

  return {
    async purificarIntencionVoz(req: EntradaPurificarVozV3): Promise<ResultadoPurificarVozV3> {
      const vad = calcularVadVoz(req.energiaRms, req.silencioMs);
      const textoCrudo = typeof req.transcripcionCruda === "string" ? req.transcripcionCruda : "";
      if (
        !textoCrudo.trim() ||
        new TextEncoder().encode(textoCrudo).length > MAX_BYTES_VOZ_R35 ||
        RE_CONTROL_BIDI_R35.test(textoCrudo)
      ) {
        return purificarIntencionVozLocal(textoCrudo, req.idioma, req.energiaRms, req.silencioMs);
      }

      const r = await solicitarJson<ResultadoPurificarVozV3>("POST", "/api/v3/voz/estructurar", {
        transcripcionCruda: textoCrudo,
        idioma: req.idioma ?? "auto",
        ...(typeof req.energiaRms === "number" ? { energiaRms: req.energiaRms } : {}),
        ...(typeof req.silencioMs === "number" ? { silencioMs: req.silencioMs } : {}),
      });

      if (r.tipo === "ok") {
        return { ...r.datos, vad: r.datos.vad ?? vad };
      }
      if (r.tipo === "error-http") {
        return {
          ok: false,
          error: r.error,
          motor: "respaldo-ts",
          idiomaDetectado: "es",
          textoLimpio: "",
          muletillasEliminadas: 0,
          autocorreccionesAplicadas: 0,
          segmentosDescartados: [],
          intencion: "consulta",
          accionIrreversibleDetectada: false,
          requiereConfirmacionHumana: false,
          motivoSeguridad: null,
          sha256: "",
          duracionUs: 1,
          vad,
        };
      }
      return purificarIntencionVozLocal(textoCrudo, req.idioma, req.energiaRms, req.silencioMs);
    },

    async emergerArtefacto(req: SolicitudEmergerArtefactoV3): Promise<RespuestaEmergerArtefactoV3> {
      const prompt = typeof req.prompt === "string" ? req.prompt : "";
      const codigoActual = typeof req.codigoActual === "string" ? req.codigoActual : undefined;
      const tituloActual = typeof req.tituloActual === "string" ? req.tituloActual : undefined;
      if (
        !prompt.trim() ||
        RE_CONTROL_BIDI_R35.test(prompt) ||
        (codigoActual !== undefined && RE_CONTROL_BIDI_R35.test(codigoActual)) ||
        (tituloActual !== undefined && RE_CONTROL_BIDI_R35.test(tituloActual))
      ) {
        return { ok: false, sinGpuLocal: true, error: "Entrada inválida para generar artefacto." };
      }
      if (
        RE_GPU_LOCAL_R35.test(prompt) ||
        (codigoActual !== undefined && RE_GPU_LOCAL_R35.test(codigoActual)) ||
        (tituloActual !== undefined && RE_GPU_LOCAL_R35.test(tituloActual))
      ) {
        return {
          ok: false,
          sinGpuLocal: true,
          error: "Destino local/GPU bloqueado por política sinGpuLocal.",
        };
      }

      const r = await solicitarJson<RespuestaEmergerArtefactoV3>("POST", "/api/v3/artefactos/emerger", {
        prompt,
        ...(codigoActual !== undefined ? { codigoActual } : {}),
        ...(tituloActual !== undefined ? { tituloActual } : {}),
        ...(req.tipoActual !== undefined ? { tipoActual: req.tipoActual } : {}),
        ...(typeof req.versionBase === "number" ? { versionBase: req.versionBase } : {}),
      });

      if (r.tipo === "ok") {
        return { ...r.datos, sinGpuLocal: true };
      }
      if (r.tipo === "error-http") {
        return { ok: false, sinGpuLocal: true, error: r.error };
      }

      const artefacto = sintetizarArtefactoDemoLocal(prompt);
      const memoriaActualizada = detectarMemoriaImplicitaLocal(prompt);
      return {
        ok: true,
        sinGpuLocal: true,
        artefacto,
        respuestaMarkdown: `He generado **${artefacto.titulo}** en vivo y lo abrí en el panel lateral para que puedas probarlo, editarlo o descargarlo.`,
        memoriaActualizada,
      };
    },
  };
}
