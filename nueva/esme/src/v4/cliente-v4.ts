// Esme v4 — Cliente tipado 1:1 para /api/v4/* + SSE ReadableStream con AbortController + /api/v3/voz/estructurar.
// Bearer solo en memoria (jamás localStorage/sessionStorage), 0 respuestas simuladas falsas, sinGpuLocal: true.
import { MODELOS_CENTRO_BASE_R34 } from "../v3/catalogo-modelos-ui";
import { extraerYLimpiarTokenDeHash } from "../v3/cliente/datos-demo";
import type { ResultadoPurificarVozV3 } from "../v3/cliente/tipos-experiencia-r35";
import type { ModeloCentroV3 } from "../v3/cliente/tipos-modelos-r34";
import { purificarIntencionVozLocal } from "../v3/motor-voz-vivo";

export type TemaV4 = "obsidiana" | "piedra" | "papel" | "halftone";
export type ProveedorNubeV4 = "anthropic" | "openai" | "google" | "xai" | "deepseek" | "mistral" | "openrouter";
export type CategoriaMemoriaV4 = "preferencia" | "decision" | "hecho" | "regla";

export interface ResumenEjecucionPersistenteV4 {
  readonly id: string;
  readonly hiloId: string | null;
  readonly titulo: string;
  readonly modeloId: string;
  readonly estado: "ejecutando" | "completado" | "abortado" | "error";
  readonly pasoActual: string;
  readonly iniciadoEnIso: string;
  readonly actualizadoEnIso: string;
  readonly totalEventos: number;
  readonly steersAplicados: number;
}

export interface NodoRoamInspeccionadoV4 {
  readonly ok: true;
  readonly tipo: "youtube" | "web";
  readonly url: string;
  readonly dominio: string;
  readonly titulo: string;
  readonly resumen: string;
  readonly youtubeVideoId?: string;
  readonly embedSeguroUrl?: string;
  readonly enlacesSalientes: readonly { readonly titulo: string; readonly url: string }[];
}

export interface MemoriaPortableV4 {
  readonly id: string;
  readonly proyectoId?: string | null;
  readonly categoria: CategoriaMemoriaV4;
  readonly contenido: string;
  readonly origenModelo?: string | null;
  readonly activa: boolean;
  readonly creadaEnIso?: string;
  readonly actualizadaEnIso?: string;
}

export interface MemoriaUsadaV4 {
  readonly id: string;
  readonly categoria: string;
  readonly contenido: string;
}

export interface EstadoProveedorV4 {
  readonly proveedor: ProveedorNubeV4;
  readonly nombre: string;
  readonly configurada: boolean;
  readonly origen: "boveda" | "entorno" | "cli" | "ninguno";
  readonly huellaUltimos4?: string;
}

export interface ResumenGastoV4 {
  readonly hoyUsd: number;
  readonly mesUsd: number;
  readonly limiteDiarioUsd: number;
  readonly limiteMensualUsd: number;
}

export interface EstadoV4 {
  readonly ok: boolean;
  readonly version: string;
  readonly sinGpuLocal: true;
  readonly proveedores: readonly EstadoProveedorV4[];
  readonly modelos: readonly ModeloCentroV3[];
  readonly totalConectados: number;
  readonly gasto: ResumenGastoV4;
  readonly conteos: { readonly hilos: number; readonly proyectos: number; readonly artefactos: number; readonly memorias?: number };
  readonly conectadoServidor?: boolean;
  readonly error?: string;
}

export interface HiloResumenV4 {
  readonly id: string;
  readonly titulo: string;
  readonly padreHiloId?: string | null;
  readonly proyectoId?: string | null;
  readonly modeloId?: string;
  readonly esfuerzoId?: string;
  readonly creadaEnIso?: string;
  readonly actualizadaEnIso: string;
  readonly totalMensajes?: number;
}

export interface CitaWebV4 {
  readonly titulo: string;
  readonly url: string;
}

export interface PasoHerramientaV4 {
  readonly id: string;
  readonly nombre: string;
  readonly resumen: string;
  readonly estado: "ejecutando" | "ok" | "error";
  readonly citas?: readonly CitaWebV4[];
  readonly salida?: string;
}

export interface UsoTurnoV4 {
  readonly ttftMs: number;
  readonly duracionMs: number;
  readonly tokensEntrada: number;
  readonly tokensSalida: number;
  readonly tokensCache: number;
  readonly tokensPorSegundo: number;
  readonly costoUsd: number;
}

export interface ArtefactoV4 {
  readonly id: string;
  readonly titulo: string;
  readonly tipo: "html-interactivo" | "svg-diagrama" | "documento-md" | "codigo";
  readonly lenguaje: string;
  readonly codigo: string;
  readonly hiloId?: string | null;
  readonly version?: number;
  readonly vistaUrl?: string;
  readonly sha256?: string;
  readonly creadoEnIso?: string;
}

export interface MensajeV4 {
  readonly id: string;
  readonly rol: "usuario" | "asistente";
  readonly contenido: string;
  readonly modeloId?: string;
  readonly esfuerzoId?: string;
  readonly proveedor?: string;
  readonly pensamiento?: string;
  readonly memoriasUsadas?: readonly MemoriaUsadaV4[];
  readonly herramientas?: readonly PasoHerramientaV4[];
  readonly artefacto?: ArtefactoV4 | null;
  readonly uso?: UsoTurnoV4 | null;
  readonly sinCredenciales?: {
    readonly proveedor: string;
    readonly modeloId: string;
    readonly mensaje: string;
    readonly proveedoresDisponibles: readonly string[];
  } | null;
  readonly error?: string | null;
  readonly creadoEnIso?: string;
}

export interface ProyectoV4 {
  readonly id: string;
  readonly nombre: string;
  readonly descripcion?: string;
  readonly instrucciones?: string;
  readonly archivos?: readonly { readonly nombre: string; readonly contenido: string }[];
  readonly actualizadaEnIso?: string;
}

export type EventoStreamV4 =
  | { readonly tipo: "inicio"; readonly datos: { readonly hiloId: string; readonly mensajeUsuarioId: string; readonly mensajeAsistenteId: string; readonly proveedor: string; readonly modeloId: string; readonly esfuerzoId: string } }
  | { readonly tipo: "memoria_usada"; readonly datos: { readonly items: readonly MemoriaUsadaV4[] } }
  | { readonly tipo: "pensamiento"; readonly datos: { readonly texto: string } }
  | { readonly tipo: "herramienta_inicio"; readonly datos: { readonly id: string; readonly nombre: string; readonly resumen: string } }
  | { readonly tipo: "herramienta_resultado"; readonly datos: { readonly id: string; readonly nombre: string; readonly ok: boolean; readonly resumen: string; readonly citas?: readonly CitaWebV4[]; readonly salida?: string } }
  | { readonly tipo: "delta"; readonly datos: { readonly texto: string } }
  | { readonly tipo: "steer_aplicado"; readonly datos: { readonly instruccion: string; readonly paso: number } }
  | { readonly tipo: "artefacto"; readonly datos: { readonly artefacto: ArtefactoV4 } }
  | { readonly tipo: "uso"; readonly datos: UsoTurnoV4 }
  | { readonly tipo: "sin_credenciales"; readonly datos: { readonly proveedor: string; readonly modeloId: string; readonly mensaje: string; readonly proveedoresDisponibles: readonly string[] } }
  | { readonly tipo: "error"; readonly datos: { readonly mensaje: string; readonly codigo?: string } }
  | { readonly tipo: "fin"; readonly datos: { readonly ok: boolean; readonly hiloId: string; readonly mensajeId: string; readonly abortado?: boolean } };

export interface SolicitudChatStreamV4 {
  readonly hiloId?: string;
  readonly mensaje: string;
  readonly modeloId?: string;
  readonly esfuerzoId?: string;
  readonly proyectoId?: string;
  readonly habilitarWeb?: boolean;
  readonly soloComparar?: boolean;
  readonly adjuntos?: readonly { readonly nombre: string; readonly contenido: string }[];
}

export interface OpcionesClienteV4 {
  readonly baseUrl?: string;
  readonly tokenInicial?: string | null;
  readonly fetchImpl?: typeof fetch;
}

export const PROVEEDORES_BASE_V4: readonly EstadoProveedorV4[] = Object.freeze([
  { proveedor: "anthropic", nombre: "Anthropic (Claude)", configurada: false, origen: "ninguno" },
  { proveedor: "openai", nombre: "OpenAI (GPT / o3)", configurada: false, origen: "ninguno" },
  { proveedor: "google", nombre: "Google (Gemini)", configurada: false, origen: "ninguno" },
  { proveedor: "xai", nombre: "xAI (Grok)", configurada: false, origen: "ninguno" },
  { proveedor: "deepseek", nombre: "DeepSeek", configurada: false, origen: "ninguno" },
  { proveedor: "mistral", nombre: "Mistral", configurada: false, origen: "ninguno" },
  { proveedor: "openrouter", nombre: "OpenRouter", configurada: false, origen: "ninguno" },
]);

export function crearEstadoSinConexionV4(): EstadoV4 {
  return {
    ok: true,
    version: "4.1.0",
    sinGpuLocal: true,
    proveedores: PROVEEDORES_BASE_V4,
    modelos: MODELOS_CENTRO_BASE_R34,
    totalConectados: 0,
    gasto: { hoyUsd: 0, mesUsd: 0, limiteDiarioUsd: 5, limiteMensualUsd: 50 },
    conteos: { hilos: 0, proyectos: 0, artefactos: 0, memorias: 0 },
    conectadoServidor: false,
  };
}

export interface ClienteV4 {
  readonly tieneToken: () => boolean;
  readonly obtenerEstado: () => Promise<EstadoV4>;
  readonly guardarClave: (proveedor: ProveedorNubeV4, clave: string) => Promise<{ readonly ok: boolean; readonly proveedor: ProveedorNubeV4; readonly configurada?: boolean; readonly origen?: string; readonly huellaUltimos4?: string; readonly error?: string }>;
  readonly eliminarClave: (proveedor: ProveedorNubeV4) => Promise<{ readonly ok: boolean; readonly proveedor: ProveedorNubeV4; readonly error?: string }>;
  readonly probarClave: (proveedor: ProveedorNubeV4, clave?: string) => Promise<{ readonly ok: boolean; readonly proveedor: ProveedorNubeV4; readonly latenciaMs: number; readonly detalle: string }>;
  readonly actualizarConfig: (req: { readonly limiteDiarioUsd?: number; readonly limiteMensualUsd?: number }) => Promise<{ readonly ok: boolean; readonly gasto?: ResumenGastoV4; readonly error?: string }>;
  readonly listarHilos: (opts?: { readonly q?: string; readonly proyectoId?: string }) => Promise<{ readonly ok: boolean; readonly hilos: readonly HiloResumenV4[]; readonly error?: string }>;
  readonly crearHilo: (req?: { readonly titulo?: string; readonly proyectoId?: string; readonly modeloId?: string; readonly esfuerzoId?: string }) => Promise<{ readonly ok: boolean; readonly hilo?: HiloResumenV4; readonly error?: string }>;
  readonly obtenerHilo: (id: string) => Promise<{ readonly ok: boolean; readonly hilo?: HiloResumenV4; readonly mensajes: readonly MensajeV4[]; readonly error?: string }>;
  readonly actualizarHilo: (id: string, req: { readonly titulo?: string; readonly proyectoId?: string | null; readonly modeloId?: string; readonly esfuerzoId?: string }) => Promise<{ readonly ok: boolean; readonly hilo?: HiloResumenV4; readonly error?: string }>;
  readonly eliminarHilo: (id: string) => Promise<{ readonly ok: boolean; readonly id?: string; readonly error?: string }>;
  readonly ramificarHilo: (id: string, hastaMensajeId: string) => Promise<{ readonly ok: boolean; readonly hilo?: HiloResumenV4; readonly mensajes?: readonly MensajeV4[]; readonly error?: string }>;
  readonly listarProyectos: () => Promise<{ readonly ok: boolean; readonly proyectos: readonly ProyectoV4[]; readonly error?: string }>;
  readonly crearProyecto: (req: { readonly nombre: string; readonly descripcion?: string; readonly instrucciones?: string; readonly archivos?: readonly { readonly nombre: string; readonly contenido: string }[] }) => Promise<{ readonly ok: boolean; readonly proyecto?: ProyectoV4; readonly error?: string }>;
  readonly actualizarProyecto: (id: string, req: Partial<Omit<ProyectoV4, "id">>) => Promise<{ readonly ok: boolean; readonly proyecto?: ProyectoV4; readonly error?: string }>;
  readonly eliminarProyecto: (id: string) => Promise<{ readonly ok: boolean; readonly error?: string }>;
  readonly listarArtefactos: () => Promise<{ readonly ok: boolean; readonly artefactos: readonly ArtefactoV4[]; readonly error?: string }>;
  readonly registrarArtefacto: (req: { readonly titulo: string; readonly tipo: ArtefactoV4["tipo"]; readonly lenguaje?: string; readonly codigo: string; readonly hiloId?: string; readonly versionBase?: number }) => Promise<{ readonly ok: boolean; readonly artefacto?: ArtefactoV4; readonly error?: string }>;
  readonly listarMemorias: (opts?: { readonly proyectoId?: string; readonly soloActivas?: boolean }) => Promise<{ readonly ok: boolean; readonly memorias: readonly MemoriaPortableV4[]; readonly error?: string }>;
  readonly guardarMemoria: (req: { readonly contenido: string; readonly categoria?: CategoriaMemoriaV4; readonly proyectoId?: string | null; readonly origenModelo?: string | null }) => Promise<{ readonly ok: boolean; readonly memoria?: MemoriaPortableV4; readonly error?: string }>;
  readonly actualizarMemoria: (id: string, req: { readonly activa?: boolean; readonly contenido?: string; readonly categoria?: CategoriaMemoriaV4 }) => Promise<{ readonly ok: boolean; readonly memoria?: MemoriaPortableV4; readonly error?: string }>;
  readonly eliminarMemoria: (id: string) => Promise<{ readonly ok: boolean; readonly error?: string }>;
  readonly purificarVoz: (transcripcionCruda: string, idioma?: "es" | "en" | "auto") => Promise<ResultadoPurificarVozV3>;
  readonly listarEjecuciones?: () => Promise<{ readonly ok: boolean; readonly ejecuciones: readonly ResumenEjecucionPersistenteV4[]; readonly error?: string }>;
  readonly inyectarSteer?: (ejecucionId: string, instruccion: string) => Promise<{ readonly ok: boolean; readonly pendientes?: number; readonly ejecucion?: ResumenEjecucionPersistenteV4; readonly error?: string }>;
  readonly detenerEjecucion?: (ejecucionId: string) => Promise<{ readonly ok: boolean; readonly ejecucion?: ResumenEjecucionPersistenteV4; readonly error?: string }>;
  readonly inspeccionarRoam: (entrada: string) => Promise<{ readonly ok: boolean; readonly nodo?: NodoRoamInspeccionadoV4; readonly error?: string }>;
  readonly streamChat: (req: SolicitudChatStreamV4, onEvento: (ev: EventoStreamV4) => void, signal?: AbortSignal) => Promise<void>;
}

export function crearClienteV4(opciones: OpcionesClienteV4 = {}): ClienteV4 {
  const tokenMemoria: string | null =
    opciones.tokenInicial !== undefined ? opciones.tokenInicial : extraerYLimpiarTokenDeHash();
  const baseUrl = (opciones.baseUrl ?? "").replace(/\/+$/, "");
  const fetchFn: typeof fetch | null =
    opciones.fetchImpl ?? (typeof fetch === "function" ? fetch.bind(globalThis) : null);

  async function reqJson<T>(
    metodo: "GET" | "POST" | "PATCH" | "DELETE",
    ruta: string,
    cuerpo?: unknown,
  ): Promise<{ readonly ok: true; readonly datos: T } | { readonly ok: false; readonly status: number; readonly error: string }> {
    if (!fetchFn || !tokenMemoria) {
      return { ok: false, status: 0, error: "Sin sesión conectada al servidor local." };
    }
    try {
      const headers: Record<string, string> = { Accept: "application/json", Authorization: `Bearer ${tokenMemoria}` };
      if (cuerpo !== undefined) headers["Content-Type"] = "application/json";
      const res = await fetchFn(`${baseUrl}${ruta}`, {
        method: metodo,
        headers,
        body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
      });
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        const msg = typeof json.error === "string" && json.error.trim() ? json.error.trim() : `Error HTTP ${res.status}`;
        return { ok: false, status: res.status, error: msg };
      }
      return { ok: true, datos: json as T };
    } catch (err) {
      return { ok: false, status: 0, error: err instanceof Error ? err.message : "Error de red local." };
    }
  }

  return {
    tieneToken: () => Boolean(tokenMemoria),

    async obtenerEstado() {
      const r = await reqJson<EstadoV4>("GET", "/api/v4/estado");
      if (r.ok) return { ...r.datos, sinGpuLocal: true, conectadoServidor: true };
      if (r.status >= 400) return { ...crearEstadoSinConexionV4(), ok: false, conectadoServidor: false, error: r.error };
      return crearEstadoSinConexionV4();
    },

    async guardarClave(proveedor, clave) {
      const r = await reqJson<{ ok: boolean; proveedor: ProveedorNubeV4; configurada: boolean; origen: string; huellaUltimos4?: string }>("POST", "/api/v4/claves", { proveedor, clave });
      return r.ok ? r.datos : { ok: false, proveedor, error: r.error };
    },

    async eliminarClave(proveedor) {
      const r = await reqJson<{ ok: boolean; proveedor: ProveedorNubeV4 }>("DELETE", `/api/v4/claves/${encodeURIComponent(proveedor)}`);
      return r.ok ? r.datos : { ok: false, proveedor, error: r.error };
    },

    async probarClave(proveedor, clave) {
      const r = await reqJson<{ ok: boolean; proveedor: ProveedorNubeV4; latenciaMs: number; detalle: string }>(
        "POST",
        "/api/v4/claves/probar",
        clave ? { proveedor, clave } : { proveedor },
      );
      return r.ok ? r.datos : { ok: false, proveedor, latenciaMs: 0, detalle: r.error };
    },

    async actualizarConfig(req) {
      const r = await reqJson<{ ok: boolean; gasto: ResumenGastoV4 }>("PATCH", "/api/v4/config", req);
      return r.ok ? r.datos : { ok: false, error: r.error };
    },

    async listarHilos(opts) {
      const params = new URLSearchParams();
      if (opts?.q) params.set("q", opts.q);
      if (opts?.proyectoId) params.set("proyectoId", opts.proyectoId);
      const qs = params.toString();
      const r = await reqJson<{ ok: boolean; hilos: readonly HiloResumenV4[] }>("GET", `/api/v4/hilos${qs ? `?${qs}` : ""}`);
      return r.ok ? r.datos : { ok: false, hilos: [], error: r.error };
    },

    async crearHilo(req) {
      const r = await reqJson<{ ok: boolean; hilo: HiloResumenV4 }>("POST", "/api/v4/hilos", req ?? {});
      return r.ok ? r.datos : { ok: false, error: r.error };
    },

    async obtenerHilo(id) {
      const r = await reqJson<{ ok: boolean; hilo: HiloResumenV4; mensajes: readonly MensajeV4[] }>("GET", `/api/v4/hilos/${encodeURIComponent(id)}`);
      return r.ok ? r.datos : { ok: false, mensajes: [], error: r.error };
    },

    async actualizarHilo(id, req) {
      const r = await reqJson<{ ok: boolean; hilo: HiloResumenV4 }>("PATCH", `/api/v4/hilos/${encodeURIComponent(id)}`, req);
      return r.ok ? r.datos : { ok: false, error: r.error };
    },

    async eliminarHilo(id) {
      const r = await reqJson<{ ok: boolean; id: string }>("DELETE", `/api/v4/hilos/${encodeURIComponent(id)}`);
      return r.ok ? r.datos : { ok: false, error: r.error };
    },

    async ramificarHilo(id, hastaMensajeId) {
      const r = await reqJson<{ ok: boolean; hilo: HiloResumenV4; mensajes: readonly MensajeV4[] }>(
        "POST",
        `/api/v4/hilos/${encodeURIComponent(id)}/ramificar`,
        { hastaMensajeId },
      );
      return r.ok ? r.datos : { ok: false, error: r.error };
    },

    async listarProyectos() {
      const r = await reqJson<{ ok: boolean; proyectos: readonly ProyectoV4[] }>("GET", "/api/v4/proyectos");
      return r.ok ? r.datos : { ok: false, proyectos: [], error: r.error };
    },

    async crearProyecto(req) {
      const r = await reqJson<{ ok: boolean; proyecto: ProyectoV4 }>("POST", "/api/v4/proyectos", req);
      return r.ok ? r.datos : { ok: false, error: r.error };
    },

    async actualizarProyecto(id, req) {
      const r = await reqJson<{ ok: boolean; proyecto: ProyectoV4 }>("PATCH", `/api/v4/proyectos/${encodeURIComponent(id)}`, req);
      return r.ok ? r.datos : { ok: false, error: r.error };
    },

    async eliminarProyecto(id) {
      const r = await reqJson<{ ok: boolean }>("DELETE", `/api/v4/proyectos/${encodeURIComponent(id)}`);
      return r.ok ? r.datos : { ok: false, error: r.error };
    },

    async listarArtefactos() {
      const r = await reqJson<{ ok: boolean; artefactos: readonly ArtefactoV4[] }>("GET", "/api/v4/artefactos");
      return r.ok ? r.datos : { ok: false, artefactos: [], error: r.error };
    },

    async registrarArtefacto(req) {
      const r = await reqJson<{ ok: boolean; artefacto: ArtefactoV4 }>("POST", "/api/v4/artefactos/registrar", req);
      return r.ok ? r.datos : { ok: false, error: r.error };
    },

    async listarMemorias(opts) {
      const params = new URLSearchParams();
      if (opts?.proyectoId) params.set("proyectoId", opts.proyectoId);
      if (opts?.soloActivas) params.set("soloActivas", "1");
      const qs = params.toString();
      const r = await reqJson<{ ok: boolean; memorias: readonly MemoriaPortableV4[] }>("GET", `/api/v4/memorias${qs ? `?${qs}` : ""}`);
      return r.ok ? r.datos : { ok: false, memorias: [], error: r.error };
    },

    async guardarMemoria(req) {
      const r = await reqJson<{ ok: boolean; memoria: MemoriaPortableV4 }>("POST", "/api/v4/memorias", req);
      return r.ok ? r.datos : { ok: false, error: r.error };
    },

    async actualizarMemoria(id, req) {
      const r = await reqJson<{ ok: boolean; memoria: MemoriaPortableV4 }>("PATCH", `/api/v4/memorias/${encodeURIComponent(id)}`, req);
      return r.ok ? r.datos : { ok: false, error: r.error };
    },

    async eliminarMemoria(id) {
      const r = await reqJson<{ ok: boolean }>("DELETE", `/api/v4/memorias/${encodeURIComponent(id)}`);
      return r.ok ? r.datos : { ok: false, error: r.error };
    },

    async purificarVoz(transcripcionCruda, idioma = "auto") {
      const r = await reqJson<ResultadoPurificarVozV3>("POST", "/api/v3/voz/estructurar", { transcripcionCruda, idioma });
      if (r.ok) return r.datos;
      if (r.status >= 400) {
        return {
          ok: false,
          error: r.error,
          motor: "respaldo-ts",
          idiomaDetectado: idioma === "en" ? "en" : "es",
          textoLimpio: "",
          muletillasEliminadas: 0,
          autocorreccionesAplicadas: 0,
          segmentosDescartados: [],
          intencion: "consulta",
          accionIrreversibleDetectada: false,
          requiereConfirmacionHumana: false,
          motivoSeguridad: r.error,
          sha256: "",
          duracionUs: 0,
          vad: { vozDetectada: false, finDeTurnoSugerido: false },
        };
      }
      return purificarIntencionVozLocal(transcripcionCruda, idioma);
    },

    async listarEjecuciones() {
      const r = await reqJson<{ ok: boolean; ejecuciones: readonly ResumenEjecucionPersistenteV4[] }>("GET", "/api/v4/ejecuciones");
      return r.ok ? r.datos : { ok: false, ejecuciones: [], error: r.error };
    },

    async inyectarSteer(ejecucionId, instruccion) {
      const r = await reqJson<{ ok: boolean; pendientes: number; ejecucion: ResumenEjecucionPersistenteV4 }>(
        "POST",
        `/api/v4/ejecuciones/${encodeURIComponent(ejecucionId)}/steer`,
        { instruccion },
      );
      return r.ok ? r.datos : { ok: false, error: r.error };
    },

    async detenerEjecucion(ejecucionId) {
      const r = await reqJson<{ ok: boolean; ejecucion: ResumenEjecucionPersistenteV4 }>(
        "POST",
        `/api/v4/ejecuciones/${encodeURIComponent(ejecucionId)}/detener`,
      );
      return r.ok ? r.datos : { ok: false, error: r.error };
    },

    async inspeccionarRoam(entrada) {
      const r = await reqJson<{ ok: boolean; nodo: NodoRoamInspeccionadoV4 }>("POST", "/api/v4/roam/inspeccionar", { entrada });
      return r.ok ? r.datos : { ok: false, error: r.error };
    },

    async streamChat(req, onEvento, signal) {
      if (!fetchFn || !tokenMemoria) {
        onEvento({
          tipo: "sin_credenciales",
          datos: {
            proveedor: (req.modeloId ?? "esme/auto").split("/")[0] ?? "anthropic",
            modeloId: req.modeloId ?? "esme/auto",
            mensaje: "Conecta al menos un proveedor de IA (API key cifrada o CLI oficial) para conversar con modelos reales.",
            proveedoresDisponibles: PROVEEDORES_BASE_V4.map((p) => p.proveedor),
          },
        });
        onEvento({ tipo: "fin", datos: { ok: false, hiloId: req.hiloId ?? "", mensajeId: "" } });
        return;
      }

      try {
        const res = await fetchFn(`${baseUrl}/api/v4/chat/stream`, {
          method: "POST",
          headers: {
            Accept: "text/event-stream",
            "Content-Type": "application/json",
            Authorization: `Bearer ${tokenMemoria}`,
          },
          body: JSON.stringify(req),
          signal,
        });

        if (!res.ok) {
          const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
          const mensaje = typeof json.error === "string" ? json.error : `Error HTTP ${res.status}`;
          onEvento({ tipo: "error", datos: { mensaje, codigo: `HTTP_${res.status}` } });
          onEvento({ tipo: "fin", datos: { ok: false, hiloId: req.hiloId ?? "", mensajeId: "" } });
          return;
        }

        const reader = res.body?.getReader();
        if (!reader) {
          onEvento({ tipo: "error", datos: { mensaje: "El servidor no devolvió un flujo SSE legible." } });
          onEvento({ tipo: "fin", datos: { ok: false, hiloId: req.hiloId ?? "", mensajeId: "" } });
          return;
        }

        const decoder = new TextDecoder();
        let buffer = "";

        const procesarBloque = (bloque: string) => {
          let eventoActual = "delta";
          const lineasData: string[] = [];
          for (const linea of bloque.split("\n")) {
            if (linea.startsWith("event:")) eventoActual = linea.slice(6).trim();
            else if (linea.startsWith("data:")) lineasData.push(linea.slice(5).trim());
          }
          if (lineasData.length === 0) return;
          try {
            const datos = JSON.parse(lineasData.join("\n")) as unknown;
            onEvento({ tipo: eventoActual, datos } as EventoStreamV4);
          } catch {
            // Ignorar fragmento SSE no JSON
          }
        };

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
          const bloques = buffer.split("\n\n");
          buffer = bloques.pop() ?? "";
          for (const bloque of bloques) procesarBloque(bloque);
        }
        buffer += decoder.decode().replace(/\r\n/g, "\n");
        if (buffer.trim()) procesarBloque(buffer);
      } catch (err) {
        const abortado = err instanceof Error && err.name === "AbortError";
        if (!abortado) {
          onEvento({ tipo: "error", datos: { mensaje: err instanceof Error ? err.message : "Conexión interrumpida." } });
        }
        onEvento({ tipo: "fin", datos: { ok: false, hiloId: req.hiloId ?? "", mensajeId: "", abortado } });
      }
    },
  };
}
