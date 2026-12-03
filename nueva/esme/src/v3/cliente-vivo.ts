// Ronda 32 (v3.32.0) — Fachada delgada acíclica de `cliente-vivo.ts` (7 131 L -> < 180 L, 0 ciclos AST).
// Re-exporta 100 % de los tipos, constantes, utilidades y `crearClienteVivo` sin romper ningún consumidor.

export {
  ACCEPT_DOCUMENTOS_V3,
  ACTUALIZACION_DEMO_INICIAL,
  AVIONICA_DEMO_INICIAL,
  CATALOGO_MODELOS_NUBE_DEMO_R32,
  CODIGO_ARTEFACTO_INICIAL,
  DIFF_EJEMPLO_VERIFICADO,
  DOCUMENTOS_DEMO_INICIAL,
  EQUIPO_DEMO_INICIAL,
  ESTADO_INICIAL_DEMO,
  explorarCatalogoLocalR21,
  EXTENSIONES_DOCUMENTO_PERMITIDAS_V3,
  extraerYLimpiarInvitacionDeHash,
  extraerYLimpiarTokenDeHash,
  GRAFO_MENTE_DEMO,
  HTML_ARTEFACTO_INICIAL,
  leerArchivoSeguroParaAnalisis,
  MAX_BYTES_DOCUMENTO_V3,
  MHS_DISPOSITIVOS_DEMO,
  MISIONES_ENJAMBRE_DEMO,
  NECESITA_DEMO_INICIAL,
  NODOS_DEMO_INICIAL,
  RUTINAS_DEMO_INICIAL,
  SKILLS_NAVEGADOR_DEMO,
  TIENDA_DEMO_INICIAL,
  validarModeloNubeClienteSinGpu,
} from "./cliente/datos-demo";
export type * from "./cliente/tipos-base";
export type * from "./cliente/tipos-experiencia-r35";
export type * from "./cliente/tipos-inteligencia";
export type * from "./cliente/tipos-modelos-r34";
export type * from "./cliente/tipos-soberania-r33";

import { extraerYLimpiarTokenDeHash } from "./cliente/datos-demo";
import { crearMetodosEstudioYEcosistema } from "./cliente/metodos-estudio-y-ecosistema";
import { crearMetodosExperienciaR35 } from "./cliente/metodos-experiencia-r35";
import { crearMetodosInteligenciaYRust } from "./cliente/metodos-inteligencia-y-rust";
import { crearMetodosModelosR34 } from "./cliente/metodos-modelos-r34";
import { crearMetodosSoberaniaR33 } from "./cliente/metodos-soberania-r33";
import type {
  ContextoClienteInternoV3,
  ModoConexionV3,
  OpcionesClienteVivo,
  RespuestaSuperacionV3,
  ResultadoHttpV3,
} from "./cliente/tipos-base";
import type { ClienteVivoV3 } from "./cliente/tipos-inteligencia";

export function crearClienteVivo(opciones: OpcionesClienteVivo = {}): ClienteVivoV3 {
  // Token guardado estrictamente en memoria del cierre léxico (jamás localStorage/sessionStorage)
  let tokenMemoria: string | null =
    opciones.tokenInicial !== undefined ? opciones.tokenInicial : extraerYLimpiarTokenDeHash();
  let modo: ModoConexionV3 = tokenMemoria ? "vivo" : "demostracion";
  const baseUrl = (opciones.baseUrl ?? "").replace(/\/+$/, "");
  const fetchFn: typeof fetch | null =
    opciones.fetchImpl ?? (typeof fetch === "function" ? fetch.bind(globalThis) : null);

  // Estado reactivo local para ranking Wilson en modo demostración
  const wilsonLocal: Record<string, number> = {
    anthropic: 95.1,
    google: 96.2,
    openai: 94.0,
    deepseek: 93.4,
    qwen: 91.5,
    xai: 90.2,
    esme: 96.8,
  };
  let historialSuperacionLocal: RespuestaSuperacionV3[] = [];

  async function solicitarJson<T>(
    metodo: "GET" | "POST",
    ruta: string,
    cuerpo?: unknown,
    opts?: { readonly sinAuth?: boolean },
  ): Promise<ResultadoHttpV3<T>> {
    if (!fetchFn) return { tipo: "sin-token" };
    if (!opts?.sinAuth && !tokenMemoria) return { tipo: "sin-token" };
    try {
      const headers: Record<string, string> = {
        Accept: "application/json",
      };
      if (!opts?.sinAuth && tokenMemoria) {
        headers.Authorization = `Bearer ${tokenMemoria}`;
      }
      if (cuerpo !== undefined) {
        headers["Content-Type"] = "application/json";
      }
      const res = await fetchFn(`${baseUrl}${ruta}`, {
        method: metodo,
        headers,
        body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
      });
      let cuerpoJson: Record<string, unknown> | undefined;
      try {
        cuerpoJson = (await res.json()) as Record<string, unknown>;
      } catch {
        cuerpoJson = undefined;
      }
      if (!res.ok) {
        if (res.status === 401 && !opts?.sinAuth) {
          modo = "demostracion";
        }
        const msgServidor =
          typeof cuerpoJson?.error === "string" && cuerpoJson.error.trim().length > 0
            ? cuerpoJson.error.trim()
            : typeof cuerpoJson?.mensaje === "string" && cuerpoJson.mensaje.trim().length > 0
              ? cuerpoJson.mensaje.trim()
              : `Error HTTP ${res.status} del servidor local`;
        return { tipo: "error-http", status: res.status, error: msgServidor, cuerpo: cuerpoJson };
      }
      if (tokenMemoria) modo = "vivo";
      return { tipo: "ok", datos: cuerpoJson as T };
    } catch (err) {
      if (!opts?.sinAuth) modo = "demostracion";
      const msg = err instanceof Error ? err.message : "No se pudo contactar con el servidor local";
      return { tipo: "sin-conexion", error: msg };
    }
  }

  const ctx: ContextoClienteInternoV3 = {
    baseUrl,
    fetchFn,
    obtenerToken: () => tokenMemoria,
    establecerToken: (t: string | null) => {
      tokenMemoria = t && t.trim().length > 0 ? t.trim() : null;
    },
    obtenerModo: () => modo,
    establecerModo: (m: ModoConexionV3) => {
      modo = m;
    },
    wilsonLocal,
    obtenerHistorialSuperacion: () => historialSuperacionLocal,
    establecerHistorialSuperacion: (lista: RespuestaSuperacionV3[]) => {
      historialSuperacionLocal = lista;
    },
    solicitarJson,
  };

  return {
    obtenerModo: () => modo,
    tieneToken: () => Boolean(tokenMemoria),
    establecerTokenMemoria: (t: string | null) => {
      tokenMemoria = t && t.trim().length > 0 ? t.trim() : null;
      modo = tokenMemoria ? "vivo" : "demostracion";
    },
    ...crearMetodosEstudioYEcosistema(ctx),
    ...crearMetodosInteligenciaYRust(ctx),
    ...crearMetodosSoberaniaR33(ctx),
    ...crearMetodosModelosR34(ctx),
    ...crearMetodosExperienciaR35(ctx),
  };
}
