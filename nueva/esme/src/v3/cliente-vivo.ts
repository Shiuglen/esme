import type { CasaIA } from "./IconosCasa";
import type { LeyVueloApi } from "./paleta-estudio";

export type ModoConexionV3 = "vivo" | "demostracion";

export interface MetricasOrganismoV3 {
  readonly pruebasVerdes: number;
  readonly compresionCodemode: number;
  readonly ahorroCachePct: number;
  readonly rssNativoMb: number;
  readonly arranqueNativoMs: number;
  readonly pendientesNecesita: number;
}

export interface EstadoVivoV3 {
  readonly ok: boolean;
  readonly version: string;
  readonly leyVuelo: LeyVueloApi;
  readonly saludSha256: string;
  readonly modoMotor: string;
  readonly casasDisponibles: readonly CasaIA[];
  readonly metricas: MetricasOrganismoV3;
  readonly navegador: {
    readonly motoresDetectados: readonly string[];
    readonly sesionActiva: boolean;
    readonly peldanoActivo: 0 | 1 | 2 | 3;
  };
}

export interface ArtefactoVivoV3 {
  readonly id: string;
  readonly titulo: string;
  readonly tipo: "html" | "codigo" | "diff";
  readonly html?: string;
  readonly codigo?: string;
  readonly diff?: string;
  readonly dominio?: string;
  readonly veredictoDominio: string;
}

export interface RespuestaChatV3 {
  readonly ok: boolean;
  readonly turnoId: string;
  readonly casaUsada: CasaIA;
  readonly modeloEtiqueta?: string;
  readonly respuesta: string;
  readonly reciboSha256: string;
  readonly duracionMs: number;
  readonly tokensAhorrados: number;
  readonly artefacto?: ArtefactoVivoV3;
  readonly relevoSugerido?: {
    readonly motivo: string;
    readonly alternativas: readonly CasaIA[];
  };
}

export interface EntradaArenaV3 {
  readonly casa: CasaIA;
  readonly modelo: string;
  readonly respuesta: string;
  readonly latenciaMs: number;
  readonly tokens: number;
  readonly puntuacionWilson: number;
  readonly veredicto: string;
}

export interface RespuestaArenaV3 {
  readonly ok: boolean;
  readonly dueloId: string;
  readonly entradas: readonly EntradaArenaV3[];
  readonly recomendada: CasaIA;
}

export interface RefNavegadorV3 {
  readonly ref: string;
  readonly rol: string;
  readonly nombre: string;
  readonly sensible?: boolean;
  readonly destructiva?: boolean;
  readonly ejecutada?: boolean;
}

export interface HerramientaWebMcpV3 {
  readonly nombre: string;
  readonly descripcion: string;
  readonly mutaEstado: boolean;
}

export interface RespuestaNavegarV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly urlFinal: string;
  readonly titulo: string;
  readonly peldanoUsado: 0 | 1 | 2 | 3;
  readonly webmcpTools: readonly HerramientaWebMcpV3[];
  readonly refs: readonly RefNavegadorV3[];
  readonly ocultosBloqueados: number;
  readonly capturaBase64?: string;
  readonly traspasoHumano?: {
    readonly requerido: boolean;
    readonly motivo: string;
    readonly solicitudId: string;
  };
}

export interface RespuestaAccionNavV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly mensaje: string;
  readonly requiereMandato?: boolean;
  readonly solicitudId?: string;
}

export interface SegmentoVideoV3 {
  readonly marca: string;
  readonly texto: string;
}

export interface RespuestaVideoV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly url: string;
  readonly titulo: string;
  readonly sha256: string;
  readonly inyeccionesNeutralizadas: number;
  readonly segmentos: readonly SegmentoVideoV3[];
}

export type NivelMemoriaV3 = "hold" | "constraint" | "context";

export interface NodoMenteV3 {
  readonly id: string;
  readonly texto: string;
  readonly nivel: NivelMemoriaV3;
  readonly validoDesde: string;
  readonly reemplazadoEn?: string;
  readonly confianza: number;
  readonly dominio: string;
  readonly sha256: string;
}

export interface AristaMenteV3 {
  readonly origen: string;
  readonly destino: string;
  readonly tipo: "sostiene" | "reemplaza" | "contexto" | "relaciona";
}

export interface GrafoMenteV3 {
  readonly ok: boolean;
  readonly nodos: readonly NodoMenteV3[];
  readonly aristas: readonly AristaMenteV3[];
  readonly ultimoSuenio: string;
}

export interface RespuestaForjaV3 {
  readonly ok: boolean;
  readonly capacidad: {
    readonly id: string;
    readonly nombre: string;
    readonly descripcion: string;
    readonly permisos: readonly string[];
  };
  readonly contratoWit: string;
  readonly pruebaCanario: {
    readonly pasada: boolean;
    readonly vectores: number;
    readonly fugas: number;
    readonly duracionMs: number;
  };
  readonly firmaSha256: string;
}

export interface ArticuloTiendaVivoV3 {
  readonly id: string;
  readonly nombre: string;
  readonly autor: string;
  readonly categoria: string;
  readonly descripcion: string;
  readonly wilson95: number;
  readonly firmasInToto: number;
  readonly impactoTokens: number;
  readonly permisos: readonly string[];
  readonly probadoEnMemoria: boolean;
  readonly instalado: boolean;
  readonly autorizado: boolean;
}

export interface RutinaVivaV3 {
  readonly id: string;
  readonly nombre: string;
  readonly origen: "canarios" | "suenio" | "x-radar" | "rss" | "repos" | "obsidian";
  readonly cron: string;
  readonly ultimaEjecucion: string;
  readonly resumen: string;
  readonly activa: boolean;
}

export interface SolicitudNecesitaV3 {
  readonly id: string;
  readonly titulo: string;
  readonly motivo: string;
  readonly irreversible: boolean;
  readonly energiaLibre: number;
  readonly mandatoAp2: string;
  readonly estado: "pendiente" | "permitida" | "rechazada";
}

export interface RegistroFdrV3 {
  readonly seq: number;
  readonly marcaTiempo: string;
  readonly subsistema: string;
  readonly evento: string;
  readonly sha256: string;
  readonly previoSha256: string;
}

export interface ResultadoVoprV3 {
  readonly ok: boolean;
  readonly semillasEjecutadas: number;
  readonly invariantesRotas: number;
  readonly determinismoBitABit: boolean;
  readonly duracionMs: number;
  readonly semillaBase: number;
  readonly huellaSha256: string;
}

export interface EstadoAvionicaV3 {
  readonly ok: boolean;
  readonly leyVuelo: LeyVueloApi;
  readonly sensores: readonly {
    readonly nombre: string;
    readonly valor: string;
    readonly estado: "ok" | "aviso" | "alerta";
  }[];
  readonly cadenaFdrIntegra: boolean;
  readonly registrosFdr: readonly RegistroFdrV3[];
  readonly faro133: {
    readonly nodo: string;
    readonly estado: "sincronizado" | "en-espera";
    readonly crdtCifrado: boolean;
    readonly invitacionesActivas: number;
    readonly ultimoPinEd25519: string;
  };
}

export interface EventoSseV3 {
  readonly tipo: "estado" | "orbe" | "fdr" | "necesita" | "navegador" | "latido";
  readonly datos: unknown;
}

function hashDeterministaHex(entrada: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < entrada.length; i++) {
    const c = entrada.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  const a = h1.toString(16).padStart(8, "0");
  const b = h2.toString(16).padStart(8, "0");
  const c = ((h1 ^ (h2 >>> 3)) >>> 0).toString(16).padStart(8, "0");
  const d = ((h2 ^ (h1 >>> 5)) >>> 0).toString(16).padStart(8, "0");
  return `${a}${b}${c}${d}${a}${b}${c}${d}`;
}

/**
 * Extrae el token efímero únicamente desde `window.location.hash` (`#ficha=...`) y limpia el hash
 * inmediatamente con `history.replaceState` para que no quede en el historial ni en barra de direcciones.
 * Jamás lee ni escribe `localStorage` ni `sessionStorage`.
 */
export function extraerYLimpiarTokenDeHash(): string | null {
  if (typeof window === "undefined") return null;
  const hash = window.location.hash;
  if (!hash || hash.length < 2) return null;
  const params = new URLSearchParams(hash.slice(1));
  const ficha = params.get("ficha")?.trim() ?? "";
  if (!ficha) return null;
  params.delete("ficha");
  const restoHash = params.toString();
  const nuevaUrl = `${window.location.pathname}${window.location.search}${restoHash ? `#${restoHash}` : ""}`;
  try {
    window.history.replaceState(null, "", nuevaUrl);
  } catch {
    // Entornos restringidos sin replaceState
  }
  return ficha;
}

export const DIFF_EJEMPLO_VERIFICADO = `diff --git a/nueva/harness/src/navegador-ia/arbol-refs.ts b/nueva/harness/src/navegador-ia/arbol-refs.ts
index 4b9c11a..e72a4f0 100644
--- a/nueva/harness/src/navegador-ia/arbol-refs.ts
+++ b/nueva/harness/src/navegador-ia/arbol-refs.ts
@@ -41,7 +41,10 @@ export function sanearHrefSeguro(raw: string): string {
-  const limpio = raw.trim();
-  if (/^(javascript|data|vbscript):/i.test(limpio)) return "[URL_BLOQUEADA]";
+  const limpio = raw.replace(/[\\x00-\\x20\\u200B-\\u200F\\uFEFF]+/g, "").trim();
+  if (/^(javascript|data|vbscript|file):/i.test(limpio)) {
+    return "[URL_BLOQUEADA]";
+  }
   return limpio;
 }
`;

export const HTML_ARTEFACTO_INICIAL = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<style>
  :root { color-scheme: dark; font-family: system-ui, sans-serif; }
  body { margin: 0; padding: 20px; background: #141210; color: #f6f1ea; }
  h1 { font-size: 16px; margin: 0 0 10px; font-weight: 600; }
  .fila { display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px solid rgba(255,255,255,.1); font-size: 13px; }
  .valor { font-family: ui-monospace, monospace; color: #5bc98f; }
  button { margin-top: 14px; background: #f07336; color: #120f0d; border: 0; border-radius: 8px; padding: 7px 12px; font-weight: 600; cursor: pointer; }
</style>
</head>
<body>
  <h1>Verificador de presupuesto y compresión Esme</h1>
  <div class="fila"><span>Compresión CodeMode</span><span class="valor" id="cm">60.4x</span></div>
  <div class="fila"><span>Huella Guardián Rust</span><span class="valor">2.45 MB</span></div>
  <div class="fila"><span>Ahorro caché semántica</span><span class="valor">94.2 %</span></div>
  <button id="btn">Recalcular ahorro</button>
  <script>
    let n = 60.4;
    document.getElementById("btn").addEventListener("click", () => {
      n = Math.round((n + 1.2) * 10) / 10;
      document.getElementById("cm").textContent = n.toFixed(1) + "x";
    });
  </script>
</body>
</html>`;

export const CODIGO_ARTEFACTO_INICIAL = `export function verificarPresupuesto(tokensCrudos: number, refsComprimidas: number) {
  const tokensComprimidos = Math.max(1, refsComprimidas * 42);
  const ratio = Number((tokensCrudos / tokensComprimidos).toFixed(1));
  const ahorroPct = Number((((tokensCrudos - tokensComprimidos) / tokensCrudos) * 100).toFixed(1));
  return { ratio, ahorroPct, veredicto: ahorroPct >= 85 ? "optimo" : "revisar" };
}`;

export const ESTADO_INICIAL_DEMO: EstadoVivoV3 = {
  ok: true,
  version: "Esme v3.12 · Organismo Unificado",
  leyVuelo: "normal-law",
  saludSha256: "e91a4c8d7b2f6019a8c3d4e5f6071829a1b2c3d4e5f60718293a4b5c6d7e8f90",
  modoMotor: "sandbox-bwrap + webmcp + quickjs-wasi",
  casasDisponibles: ["anthropic", "google", "openai", "deepseek", "qwen", "xai", "esme"],
  metricas: {
    pruebasVerdes: 1277,
    compresionCodemode: 60.4,
    ahorroCachePct: 94.2,
    rssNativoMb: 2.45,
    arranqueNativoMs: 0.102,
    pendientesNecesita: 2,
  },
  navegador: {
    motoresDetectados: ["WebMCP W3C", "AXTree @eN", "CDP Chrome Loopback", "yt-dlp 2026.03.17"],
    sesionActiva: true,
    peldanoActivo: 1,
  },
};

export const GRAFO_MENTE_DEMO: GrafoMenteV3 = {
  ok: true,
  ultimoSuenio: "Hace 2h · 4 fases (orientación, síntesis, poda SHY, sellado)",
  nodos: [
    {
      id: "mem-hold-1",
      texto: "Jamás escribir fuera de copia aislada ni ejecutar acciones irreversibles sin mandato humano Ed25519.",
      nivel: "hold",
      validoDesde: "2026-11-20",
      confianza: 0.99,
      dominio: "seguridad",
      sha256: "a1b2c3d4e5f67890",
    },
    {
      id: "mem-hold-2",
      texto: "Zero-trust en navegador: separar datos hostiles de instrucciones y exigir traspaso humano en login/pago/2FA.",
      nivel: "hold",
      validoDesde: "2026-11-28",
      confianza: 0.98,
      dominio: "navegador",
      sha256: "b2c3d4e5f6078912",
    },
    {
      id: "mem-cons-1",
      texto: "Estética Esme v3: 0 cajas anidadas, 0 kickers en mayúsculas, 0 % CPU en reposo y contraste WCAG AA+.",
      nivel: "constraint",
      validoDesde: "2026-11-29",
      confianza: 0.96,
      dominio: "interfaz",
      sha256: "c3d4e5f607182934",
    },
    {
      id: "mem-cons-2",
      texto: "Install ≠ Authorize en Tienda: toda extensión pasa primero por prueba canario en memoria antes de permisos.",
      nivel: "constraint",
      validoDesde: "2026-11-27",
      confianza: 0.95,
      dominio: "tienda",
      sha256: "d4e5f60718293a45",
    },
    {
      id: "mem-ctx-1",
      texto: "Guardián Rust compilado sin crates externos: VmRSS 2,45 MB y arranque en 0,102 ms.",
      nivel: "context",
      validoDesde: "2026-11-28",
      confianza: 0.93,
      dominio: "carcasa",
      sha256: "e5f60718293a4b56",
    },
    {
      id: "mem-ctx-2",
      texto: "Protocolo clásico sustituido por EsmeEstudioV3 sobre API viva /api/v3/* + SSE en tiempo real.",
      nivel: "context",
      validoDesde: "2026-11-25",
      reemplazadoEn: "2026-11-29",
      confianza: 0.91,
      dominio: "arquitectura",
      sha256: "f60718293a4b5c67",
    },
  ],
  aristas: [
    { origen: "mem-hold-1", destino: "mem-cons-2", tipo: "sostiene" },
    { origen: "mem-hold-2", destino: "mem-cons-1", tipo: "sostiene" },
    { origen: "mem-cons-1", destino: "mem-ctx-2", tipo: "reemplaza" },
    { origen: "mem-hold-1", destino: "mem-ctx-1", tipo: "contexto" },
    { origen: "mem-cons-2", destino: "mem-ctx-1", tipo: "contexto" },
  ],
};

export const TIENDA_DEMO_INICIAL: readonly ArticuloTiendaVivoV3[] = [
  {
    id: "ext-sql",
    nombre: "Auditor SQLite solo lectura",
    autor: "esme-core · in-toto",
    categoria: "datos",
    descripcion: "Inspecciona esquemas en copia efímera sin mutar bases reales.",
    wilson95: 95.4,
    firmasInToto: 4,
    impactoTokens: 180,
    permisos: ["fs:solo-lectura-copia"],
    probadoEnMemoria: true,
    instalado: true,
    autorizado: true,
  },
  {
    id: "ext-pdf",
    nombre: "Lector PDF local sin red",
    autor: "taller-verificado · in-toto",
    categoria: "documentos",
    descripcion: "Extrae tablas y citas con anclas de página dentro de bwrap.",
    wilson95: 91.8,
    firmasInToto: 3,
    impactoTokens: 240,
    permisos: ["memoria:efimera", "red:denegada"],
    probadoEnMemoria: false,
    instalado: false,
    autorizado: false,
  },
  {
    id: "ext-wcag",
    nombre: "Inspector de contraste WCAG AA+",
    autor: "atelier-visual · in-toto",
    categoria: "diseño",
    descripcion: "Audita relaciones de luminancia sRGB y reposo 0 % CPU offline.",
    wilson95: 89.2,
    firmasInToto: 3,
    impactoTokens: 120,
    permisos: ["dom:solo-lectura"],
    probadoEnMemoria: false,
    instalado: false,
    autorizado: false,
  },
  {
    id: "ext-git-bisect",
    nombre: "Bisect determinista con checkpoints ocultos",
    autor: "esme-ensayo · in-toto",
    categoria: "codigo",
    descripcion: "Aísla regresiones usando refs ocultas de Git sin tocar HEAD ni el índice.",
    wilson95: 94.1,
    firmasInToto: 5,
    impactoTokens: 210,
    permisos: ["git:refs-ocultas"],
    probadoEnMemoria: false,
    instalado: false,
    autorizado: false,
  },
];

export const RUTINAS_DEMO_INICIAL: readonly RutinaVivaV3[] = [
  {
    id: "rut-canarios",
    nombre: "Auditoría nocturna de canarios bwrap",
    origen: "canarios",
    cron: "0 3 * * *",
    ultimaEjecucion: "Hoy 03:00",
    resumen: "En silencio: 0 fugas en 9 vectores de aislamiento.",
    activa: true,
  },
  {
    id: "rut-suenio",
    nombre: "Consolidación Auto-Dream (4 fases + SHY)",
    origen: "suenio",
    cron: "30 4 * * *",
    ultimaEjecucion: "Hoy 04:30",
    resumen: "6 nodos consolidados; 1 contradicción reemplazada bi-temporalmente.",
    activa: true,
  },
  {
    id: "rut-radar-x",
    nombre: "Ingestor clean-room Radar X / RSS / Repos",
    origen: "x-radar",
    cron: "0 */6 * * *",
    ultimaEjecucion: "Hace 1h",
    resumen: "14 fuentes procesadas sin cookies ni scraping evasivo.",
    activa: true,
  },
  {
    id: "rut-obsidian",
    nombre: "Sincronización solo-lectura de bóveda Obsidian",
    origen: "obsidian",
    cron: "*/30 * * * *",
    ultimaEjecucion: "Hace 18m",
    resumen: "3 notas nuevas indexadas en contexto efímero con SHA-256.",
    activa: true,
  },
];

export const NECESITA_DEMO_INICIAL: readonly SolicitudNecesitaV3[] = [
  {
    id: "dec-1",
    titulo: "Aplicar parche verificado en puente-estudio-v3.ts",
    motivo: "Esme pausó antes de escribir fuera de la copia aislada; 0 fugas en canarios bwrap.",
    irreversible: false,
    energiaLibre: 0.78,
    mandatoAp2: "ed25519:ap2-8f12c4a9",
    estado: "pendiente",
  },
  {
    id: "dec-2",
    titulo: "Confirmar despliegue en nodo Faro 133",
    motivo: "Acción irreversible en servidor remoto; exige tu aprobación física explícita.",
    irreversible: true,
    energiaLibre: 0.96,
    mandatoAp2: "ed25519:ap2-3d91e7b2",
    estado: "pendiente",
  },
];

function generarRegistrosFdrIniciales(): readonly RegistroFdrV3[] {
  const eventos: readonly [string, string, string][] = [
    ["14:01:02", "avionica", "Arranque en Normal Law · sensores 4/4 verdes"],
    ["14:01:04", "carcasa", "Guardián Rust activo · VmRSS 2.45 MB · 0.102 ms"],
    ["14:02:11", "navegador", "Árbol AXTree @e1..@e5 generado · 2 trampas CSS bloqueadas"],
    ["14:03:18", "mente", "Verificación bi-temporal hold > constraint > context íntegra"],
    ["14:04:05", "forja", "Módulo esme:datos/validador@0.2 sellado Ed25519 · 0 fugas"],
    ["14:05:22", "tienda", "Separación Install ≠ Authorize verificada en 4 artículos"],
    ["14:06:10", "vopr", "Semilla caos #1042 determinista bit-a-bit · 0 invariantes rotas"],
    ["14:07:00", "faro133", "Latido CRDT cifrado con nodo remoto · firma válida"],
    ["14:08:15", "revisor", "Revisor ciego aprobó diff en arbol-refs.ts sin secretos"],
    ["14:09:44", "necesita", "Mandato AP2 en cola para despliegue irreversible"],
    ["14:10:12", "codemode", "Compresión AST 60.4× registrada · ahorro caché 94.2 %"],
    ["14:11:30", "fdr", "Checkpoint de cadena SHA-256 verificado sin brechas"],
  ];
  const res: RegistroFdrV3[] = [];
  let previo = "0000000000000000";
  for (let i = 0; i < eventos.length; i++) {
    const [marcaTiempo, subsistema, evento] = eventos[i]!;
    const sha256 = hashDeterministaHex(`${i + 1}|${previo}|${subsistema}|${evento}`).slice(0, 16);
    res.push({ seq: i + 1, marcaTiempo, subsistema, evento, sha256, previoSha256: previo });
    previo = sha256;
  }
  return res;
}

export const AVIONICA_DEMO_INICIAL: EstadoAvionicaV3 = {
  ok: true,
  leyVuelo: "normal-law",
  sensores: [
    { nombre: "Aislamiento bwrap", valor: "0 fugas · 9/9 canarios", estado: "ok" },
    { nombre: "Presupuesto tokens", valor: "94.2 % ahorro activo", estado: "ok" },
    { nombre: "Red saliente", valor: "Loopback estricto 127.0.0.1", estado: "ok" },
    { nombre: "Cola irreversible", valor: "2 mandatos AP2 pendientes", estado: "aviso" },
  ],
  cadenaFdrIntegra: true,
  registrosFdr: generarRegistrosFdrIniciales(),
  faro133: {
    nodo: "faro-133.local (CRDT E2EE)",
    estado: "sincronizado",
    crdtCifrado: true,
    invitacionesActivas: 1,
    ultimoPinEd25519: "ed25519:94fa1c20e7b1",
  },
};

export interface OpcionesClienteVivo {
  readonly baseUrl?: string;
  readonly tokenInicial?: string | null;
  readonly fetchImpl?: typeof fetch;
}

export interface ClienteVivoV3 {
  readonly obtenerModo: () => ModoConexionV3;
  readonly tieneToken: () => boolean;
  readonly establecerTokenMemoria: (token: string | null) => void;
  readonly obtenerEstado: () => Promise<EstadoVivoV3>;
  readonly conectarStream: (onEvento: (ev: EventoSseV3) => void) => () => void;
  readonly enviarChat: (req: {
    readonly mensaje: string;
    readonly proyectoId?: string;
    readonly casaPreferida?: CasaIA;
    readonly modo?: string;
  }) => Promise<RespuestaChatV3>;
  readonly lanzarArena: (req: {
    readonly mensaje: string;
    readonly casas: readonly [CasaIA, CasaIA];
  }) => Promise<RespuestaArenaV3>;
  readonly votarArena: (req: {
    readonly dueloId: string;
    readonly ganadora: CasaIA;
  }) => Promise<{ readonly ok: boolean; readonly ranking: Readonly<Record<string, number>> }>;
  readonly instalarArtefacto: (req: {
    readonly id: string;
    readonly titulo: string;
    readonly html?: string;
    readonly codigo?: string;
    readonly dominio: string;
  }) => Promise<{ readonly ok: boolean; readonly appInstalada: { readonly id: string; readonly titulo: string } }>;
  readonly navegar: (req: {
    readonly url: string;
    readonly peldanoPreferido?: 0 | 1 | 2 | 3;
  }) => Promise<RespuestaNavegarV3>;
  readonly ejecutarAccionNavegador: (req: {
    readonly ref: string;
    readonly accion: "click" | "escribir";
    readonly texto?: string;
    readonly mandatoId?: string;
  }) => Promise<RespuestaAccionNavV3>;
  readonly absorberVideo: (req: { readonly url: string }) => Promise<RespuestaVideoV3>;
  readonly obtenerGrafoMente: () => Promise<GrafoMenteV3>;
  readonly recordar: (req: {
    readonly texto: string;
    readonly nivel: NivelMemoriaV3;
    readonly dominio?: string;
  }) => Promise<{ readonly ok: boolean; readonly nodo: NodoMenteV3 }>;
  readonly ejecutarSuenio: () => Promise<{ readonly ok: boolean; readonly informe: string }>;
  readonly forjarCapacidad: (req: {
    readonly nombre: string;
    readonly descripcion: string;
    readonly capacidades: readonly string[];
  }) => Promise<RespuestaForjaV3>;
  readonly listarTienda: () => Promise<{ readonly ok: boolean; readonly articulos: readonly ArticuloTiendaVivoV3[] }>;
  readonly instalarTienda: (id: string) => Promise<{ readonly ok: boolean; readonly id: string; readonly error?: string }>;
  readonly autorizarTienda: (id: string) => Promise<{ readonly ok: boolean; readonly id: string; readonly error?: string }>;
  readonly listarRutinas: () => Promise<{ readonly ok: boolean; readonly rutinas: readonly RutinaVivaV3[] }>;
  readonly ejecutarRutina: (id: string) => Promise<{ readonly ok: boolean; readonly resumen: string; readonly error?: string }>;
  readonly listarNecesita: () => Promise<{ readonly ok: boolean; readonly solicitudes: readonly SolicitudNecesitaV3[] }>;
  readonly resolverNecesita: (
    id: string,
    decision: "permitir" | "rechazar",
  ) => Promise<{ readonly ok: boolean; readonly estado: "permitida" | "rechazada"; readonly error?: string }>;
  readonly obtenerAvionica: () => Promise<EstadoAvionicaV3>;
  readonly ejecutarVopr: (semillas: number) => Promise<ResultadoVoprV3>;
}

const ETIQUETA_MODELO_CASA: Readonly<Record<CasaIA, string>> = {
  anthropic: "Claude Sonnet 4",
  google: "Gemini 2.5 Pro",
  openai: "GPT-5",
  deepseek: "DeepSeek v4.1",
  qwen: "Qwen 3 Coder",
  xai: "Grok 4",
  esme: "Esme Auto · Wilson",
};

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

  type ResultadoHttp<T> =
    | { readonly tipo: "ok"; readonly datos: T }
    | {
        readonly tipo: "error-http";
        readonly status: number;
        readonly error: string;
        readonly cuerpo?: Record<string, unknown>;
      }
    | { readonly tipo: "sin-token" }
    | { readonly tipo: "sin-conexion"; readonly error: string };

  async function solicitarJson<T>(
    metodo: "GET" | "POST",
    ruta: string,
    cuerpo?: unknown,
  ): Promise<ResultadoHttp<T>> {
    if (!tokenMemoria || !fetchFn) return { tipo: "sin-token" };
    try {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${tokenMemoria}`,
        Accept: "application/json",
      };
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
        if (res.status === 401) {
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
      modo = "vivo";
      return { tipo: "ok", datos: cuerpoJson as T };
    } catch (err) {
      modo = "demostracion";
      const msg = err instanceof Error ? err.message : "No se pudo contactar con el servidor local";
      return { tipo: "sin-conexion", error: msg };
    }
  }

  return {
    obtenerModo: () => modo,
    tieneToken: () => Boolean(tokenMemoria),
    establecerTokenMemoria: (t: string | null) => {
      tokenMemoria = t && t.trim().length > 0 ? t.trim() : null;
      modo = tokenMemoria ? "vivo" : "demostracion";
    },

    async obtenerEstado(): Promise<EstadoVivoV3> {
      const r = await solicitarJson<EstadoVivoV3>("GET", "/api/v3/estado");
      if (r.tipo === "ok") return r.datos;
      if (r.tipo === "error-http") {
        return { ...ESTADO_INICIAL_DEMO, ok: false, modoMotor: r.error };
      }
      return ESTADO_INICIAL_DEMO;
    },

    conectarStream(onEvento: (ev: EventoSseV3) => void): () => void {
      if (!tokenMemoria || typeof EventSource === "undefined") {
        return () => undefined;
      }
      let es: EventSource | null = null;
      try {
        const url = `${baseUrl}/api/v3/stream?token=${encodeURIComponent(tokenMemoria)}`;
        es = new EventSource(url);
        const tipos: readonly EventoSseV3["tipo"][] = [
          "estado",
          "orbe",
          "fdr",
          "necesita",
          "navegador",
          "latido",
        ];
        for (const tipo of tipos) {
          es.addEventListener(tipo, (ev) => {
            try {
              const raw = (ev as MessageEvent<string>).data;
              onEvento({ tipo, datos: raw ? JSON.parse(raw) : null });
            } catch {
              onEvento({ tipo, datos: null });
            }
          });
        }
        es.onerror = () => {
          modo = "demostracion";
        };
      } catch {
        es = null;
      }
      return () => {
        es?.close();
      };
    },

    async enviarChat(req) {
      const r = await solicitarJson<RespuestaChatV3>("POST", "/api/v3/chat", req);
      if (r.tipo === "ok") return r.datos;
      if (r.tipo === "error-http" || r.tipo === "sin-conexion") {
        return {
          ok: false,
          turnoId: `err-${Date.now()}`,
          casaUsada: req.casaPreferida ?? "esme",
          modeloEtiqueta: "Esme (error servidor)",
          respuesta: `Operación rechazada por el servidor: ${r.error}`,
          reciboSha256: "0000000000000000",
          duracionMs: 0,
          tokensAhorrados: 0,
        };
      }

      const casaUsada: CasaIA =
        req.casaPreferida && req.casaPreferida !== "esme" ? req.casaPreferida : "google";
      const textoBajo = req.mensaje.toLowerCase();
      const generaArtefacto =
        textoBajo.includes("app") ||
        textoBajo.includes("lienzo") ||
        textoBajo.includes("diff") ||
        textoBajo.includes("código") ||
        textoBajo.includes("codigo") ||
        textoBajo.includes("componente");

      const reciboSha256 = hashDeterministaHex(`${req.mensaje}|${casaUsada}|${Date.now()}`);
      return {
        ok: true,
        turnoId: `turno-${reciboSha256.slice(0, 8)}`,
        casaUsada,
        modeloEtiqueta: ETIQUETA_MODELO_CASA[casaUsada],
        respuesta:
          req.modo === "directa"
            ? "En Ley Directa opero en solo lectura asistida: audité tu solicitud en copia local y retuve cualquier escritura hasta tu confirmación explícita."
            : `Completado sobre ${req.proyectoId ?? "Esme v3"} en copia aislada bwrap. Veredicto limpio (0 fugas, recibo SHA-256 ${reciboSha256.slice(0, 12)})${generaArtefacto ? " con artefacto interactivo listo en el Lienzo Vivo." : "."}`,
        reciboSha256,
        duracionMs: 142,
        tokensAhorrados: 11840,
        artefacto: {
          id: `art-${reciboSha256.slice(0, 6)}`,
          titulo: generaArtefacto ? "Micro-App generada y verificada" : "Verificador interactivo Esme",
          tipo: "html",
          html: HTML_ARTEFACTO_INICIAL,
          codigo: CODIGO_ARTEFACTO_INICIAL,
          diff: DIFF_EJEMPLO_VERIFICADO,
          dominio: "interfaz-local",
          veredictoDominio: "Verificado · sandbox allow-scripts sin allow-same-origin",
        },
      };
    },

    async lanzarArena(req) {
      const r = await solicitarJson<RespuestaArenaV3>("POST", "/api/v3/arena", req);
      if (r.tipo === "ok") return r.datos;
      if (r.tipo === "error-http" || r.tipo === "sin-conexion") {
        return {
          ok: false,
          dueloId: `err-${Date.now()}`,
          entradas: [],
          recomendada: req.casas[0],
        };
      }
      const [casaA, casaB] = req.casas;
      const dueloId = `duelo-${hashDeterministaHex(`${req.mensaje}|${casaA}|${casaB}`).slice(0, 8)}`;
      const wA = wilsonLocal[casaA] ?? 94.0;
      const wB = wilsonLocal[casaB] ?? 93.0;
      return {
        ok: true,
        dueloId,
        entradas: [
          {
            casa: casaA,
            modelo: ETIQUETA_MODELO_CASA[casaA],
            respuesta: `Propuesta ${ETIQUETA_MODELO_CASA[casaA]} para «${req.mensaje.slice(0, 72)}»: contrato WIT estricto, validación fail-closed en borde y pruebas deterministas sin red externa.`,
            latenciaMs: 318,
            tokens: 412,
            puntuacionWilson: wA,
            veredicto: "Pasa canarios · 0 fugas",
          },
          {
            casa: casaB,
            modelo: ETIQUETA_MODELO_CASA[casaB],
            respuesta: `Propuesta ${ETIQUETA_MODELO_CASA[casaB]} para «${req.mensaje.slice(0, 72)}»: compresión AST con menor consumo de contexto, verificación independiente y rollback en 1 clic.`,
            latenciaMs: 284,
            tokens: 368,
            puntuacionWilson: wB,
            veredicto: "Pasa canarios · menor latencia",
          },
        ],
        recomendada: wA >= wB ? casaA : casaB,
      };
    },

    async votarArena(req) {
      const r = await solicitarJson<{ ok: boolean; ranking: Record<string, number> }>(
        "POST",
        "/api/v3/arena/votar",
        req,
      );
      if (r.tipo === "ok") return r.datos;
      if (r.tipo === "error-http" || r.tipo === "sin-conexion") {
        return { ok: false, ranking: { ...wilsonLocal } };
      }
      wilsonLocal[req.ganadora] = Number(Math.min(99.5, (wilsonLocal[req.ganadora] ?? 92) + 0.6).toFixed(1));
      return { ok: true, ranking: { ...wilsonLocal } };
    },

    async instalarArtefacto(req) {
      const r = await solicitarJson<{ ok: boolean; appInstalada: { id: string; titulo: string } }>(
        "POST",
        "/api/v3/artefactos/instalar",
        req,
      );
      if (r.tipo === "ok") return r.datos;
      if (r.tipo === "error-http" || r.tipo === "sin-conexion") {
        return { ok: false, appInstalada: { id: req.id, titulo: r.error } };
      }
      return { ok: true, appInstalada: { id: req.id, titulo: req.titulo } };
    },

    async navegar(req) {
      const r = await solicitarJson<RespuestaNavegarV3>("POST", "/api/v3/navegador/navegar", req);
      if (r.tipo === "ok") return r.datos;
      if (r.tipo === "error-http" || r.tipo === "sin-conexion") {
        // FAIL-CLOSED en modo vivo: jamás devolver ok:true demo si el servidor rechazó la URL (ej. anti-SSRF 400/403)
        return {
          ok: false,
          error: r.error,
          urlFinal: req.url,
          titulo: `Navegación bloqueada: ${r.error}`,
          peldanoUsado: req.peldanoPreferido ?? 1,
          webmcpTools: [],
          refs: [],
          ocultosBloqueados: 0,
        };
      }
      const urlLimpia = req.url.trim() || "https://github.com/esme/nucleo";
      const baja = urlLimpia.toLowerCase();
      const requiereTraspaso =
        baja.includes("login") ||
        baja.includes("signin") ||
        baja.includes("pay") ||
        baja.includes("checkout") ||
        baja.includes("passkey") ||
        baja.includes("2fa");
      const peldano = req.peldanoPreferido ?? 1;
      return {
        ok: true,
        urlFinal: urlLimpia,
        titulo: requiereTraspaso
          ? "Acceso protegido · Traspaso humano requerido"
          : `Sesión aislada · ${urlLimpia.replace(/^https?:\/\//, "").slice(0, 40)}`,
        peldanoUsado: peldano,
        webmcpTools: [
          { nombre: "buscar_repositorio", descripcion: "Consulta estructurada vía document.modelContext", mutaEstado: false },
          { nombre: "leer_checks_ci", descripcion: "Lee estado de pruebas verificadas sin parsear HTML", mutaEstado: false },
          { nombre: "publicar_release", descripcion: "Publicación irreversible — exige mandato humano AP2", mutaEstado: true },
        ],
        refs: [
          { ref: "@e1", rol: "input", nombre: "Buscar cambios en nueva/harness" },
          { ref: "@e2", rol: "tab", nombre: "Abrir pestaña Pruebas verificadas" },
          { ref: "@e3", rol: "tool", nombre: "Leer manifiesto WebMCP del origen" },
          { ref: "@e4", rol: "button", nombre: "Exportar diff sellado SHA-256" },
          { ref: "@e5", rol: "confirm", nombre: "Publicar release en producción", destructiva: true, sensible: true },
        ],
        ocultosBloqueados: 3,
        traspasoHumano: requiereTraspaso
          ? {
              requerido: true,
              motivo: "Detectada barrera de autenticación / pago. Automatización pausada fail-closed.",
              solicitudId: `traspaso-${hashDeterministaHex(urlLimpia).slice(0, 6)}`,
            }
          : undefined,
      };
    },

    async ejecutarAccionNavegador(req) {
      const r = await solicitarJson<RespuestaAccionNavV3>("POST", "/api/v3/navegador/accion", req);
      if (r.tipo === "ok") return r.datos;
      if (r.tipo === "error-http" || r.tipo === "sin-conexion") {
        const cuerpo = r.tipo === "error-http" ? r.cuerpo : undefined;
        return {
          ok: false,
          error: r.error,
          mensaje: r.error,
          requiereMandato: Boolean(cuerpo?.requiereMandato),
          solicitudId: typeof cuerpo?.solicitudId === "string" ? cuerpo.solicitudId : undefined,
        };
      }
      if (req.ref === "@e5" && !req.mandatoId) {
        return {
          ok: false,
          requiereMandato: true,
          solicitudId: "traspaso-e5-2fa",
          mensaje: `${req.ref} requiere confirmación humana 2FA antes de actuar.`,
        };
      }
      return {
        ok: true,
        mensaje: `Ejecutado ${req.ref} (${req.accion}${req.texto ? `: "${req.texto}"` : ""}) dentro de pestaña aislada.`,
      };
    },

    async absorberVideo(req) {
      const r = await solicitarJson<RespuestaVideoV3>("POST", "/api/v3/navegador/video", req);
      if (r.tipo === "ok") return r.datos;
      if (r.tipo === "error-http" || r.tipo === "sin-conexion") {
        return {
          ok: false,
          error: r.error,
          url: req.url,
          titulo: `Extracción bloqueada: ${r.error}`,
          sha256: "0000000000000000",
          inyeccionesNeutralizadas: 0,
          segmentos: [],
        };
      }
      const sha256 = hashDeterministaHex(`video|${req.url}`);
      return {
        ok: true,
        url: req.url,
        titulo: "Transcripción limpia verificada vía yt-dlp (subtítulos sin descarga multimedia)",
        sha256,
        inyeccionesNeutralizadas: 1,
        segmentos: [
          { marca: "[00:14]", texto: "Separar el plano de control del contenido web reduce en 94 % los vectores de inyección." },
          { marca: "[01:42]", texto: "Los árboles semánticos @eN eliminan el HTML crudo y mantienen referencias estables." },
          { marca: "[03:08]", texto: "Toda barrera de login, passkey o pago debe devolver el control inmediato al usuario." },
        ],
      };
    },

    async obtenerGrafoMente() {
      const r = await solicitarJson<GrafoMenteV3>("GET", "/api/v3/mente/grafo");
      if (r.tipo === "ok") return r.datos;
      if (r.tipo === "error-http") {
        return { ok: false, nodos: [], aristas: [], ultimoSuenio: r.error };
      }
      return GRAFO_MENTE_DEMO;
    },

    async recordar(req) {
      const r = await solicitarJson<{ ok: boolean; nodo: NodoMenteV3 }>("POST", "/api/v3/mente/recordar", req);
      if (r.tipo === "ok") return r.datos;
      if (r.tipo === "error-http" || r.tipo === "sin-conexion") {
        return {
          ok: false,
          nodo: {
            id: "err",
            texto: r.error,
            nivel: req.nivel,
            validoDesde: new Date().toISOString().slice(0, 10),
            confianza: 0,
            dominio: req.dominio ?? "error",
            sha256: "0000000000000000",
          },
        };
      }
      const sha = hashDeterministaHex(`${req.nivel}|${req.texto}|${Date.now()}`).slice(0, 16);
      return {
        ok: true,
        nodo: {
          id: `mem-${sha.slice(0, 6)}`,
          texto: req.texto,
          nivel: req.nivel,
          validoDesde: new Date().toISOString().slice(0, 10),
          confianza: req.nivel === "hold" ? 0.99 : req.nivel === "constraint" ? 0.95 : 0.9,
          dominio: req.dominio?.trim() || "proyecto",
          sha256: sha,
        },
      };
    },

    async ejecutarSuenio() {
      const r = await solicitarJson<{ ok: boolean; informe: string }>("POST", "/api/v3/mente/suenio", {});
      if (r.tipo === "ok") return r.datos;
      if (r.tipo === "error-http" || r.tipo === "sin-conexion") {
        return { ok: false, informe: `Auto-Dream rechazado: ${r.error}` };
      }
      return {
        ok: true,
        informe: "Auto-Dream 4 fases completado: orientación, síntesis, poda SHY (-18 % ruido) y sellado SHA-256.",
      };
    },

    async forjarCapacidad(req) {
      const r = await solicitarJson<RespuestaForjaV3>("POST", "/api/v3/forja/crear", req);
      if (r.tipo === "ok") return r.datos;
      if (r.tipo === "error-http" || r.tipo === "sin-conexion") {
        return {
          ok: false,
          capacidad: { id: "err", nombre: req.nombre, descripcion: r.error, permisos: [] },
          contratoWit: `// Error en La Forja: ${r.error}`,
          pruebaCanario: { pasada: false, vectores: 0, fugas: 0, duracionMs: 0 },
          firmaSha256: "0000000000000000",
        };
      }
      const slug = req.nombre
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "capacidad-pura";
      const permisos = req.capacidades.length > 0 ? req.capacidades : ["memoria:pura"];
      const firmaSha256 = hashDeterministaHex(`${slug}|${req.descripcion}|${permisos.join(",")}`);
      const contratoWit = [
        `package esme:${slug}@0.2.0;`,
        `interface ejecutor {`,
        `  // Permisos explícitos (0 autoridad ambiental): ${permisos.join(", ")}`,
        `  ejecutar: func(entrada: string) -> result<string, string>;`,
        `}`,
        `world sandbox-quickjs {`,
        `  export ejecutor;`,
        `}`,
      ].join("\n");
      return {
        ok: true,
        capacidad: {
          id: `cap-${firmaSha256.slice(0, 6)}`,
          nombre: req.nombre,
          descripcion: req.descripcion,
          permisos,
        },
        contratoWit,
        pruebaCanario: {
          pasada: true,
          vectores: 9,
          fugas: 0,
          duracionMs: 18,
        },
        firmaSha256,
      };
    },

    async listarTienda() {
      const r = await solicitarJson<{ ok: boolean; articulos: readonly ArticuloTiendaVivoV3[] }>(
        "GET",
        "/api/v3/tienda",
      );
      if (r.tipo === "ok") return r.datos;
      if (r.tipo === "error-http") return { ok: false, articulos: [] };
      return { ok: true, articulos: TIENDA_DEMO_INICIAL };
    },

    async instalarTienda(id) {
      const r = await solicitarJson<{ ok: boolean; id: string }>("POST", "/api/v3/tienda/instalar", { id });
      if (r.tipo === "ok") return r.datos;
      if (r.tipo === "error-http" || r.tipo === "sin-conexion") {
        return { ok: false, id, error: r.error };
      }
      return { ok: true, id };
    },

    async autorizarTienda(id) {
      const r = await solicitarJson<{ ok: boolean; id: string }>("POST", "/api/v3/tienda/autorizar", { id });
      if (r.tipo === "ok") return r.datos;
      if (r.tipo === "error-http" || r.tipo === "sin-conexion") {
        return { ok: false, id, error: r.error };
      }
      return { ok: true, id };
    },

    async listarRutinas() {
      const r = await solicitarJson<{ ok: boolean; rutinas: readonly RutinaVivaV3[] }>("GET", "/api/v3/rutinas");
      if (r.tipo === "ok") return r.datos;
      if (r.tipo === "error-http") return { ok: false, rutinas: [] };
      return { ok: true, rutinas: RUTINAS_DEMO_INICIAL };
    },

    async ejecutarRutina(id) {
      const r = await solicitarJson<{ ok: boolean; resumen: string }>("POST", "/api/v3/rutinas/ejecutar", { id });
      if (r.tipo === "ok") return r.datos;
      if (r.tipo === "error-http" || r.tipo === "sin-conexion") {
        return { ok: false, resumen: `Rechazada por el servidor: ${r.error}`, error: r.error };
      }
      return { ok: true, resumen: "Ejecutada en silencio ahora · 0 alertas y recibo sellado." };
    },

    async listarNecesita() {
      const r = await solicitarJson<{ ok: boolean; solicitudes: readonly SolicitudNecesitaV3[] }>(
        "GET",
        "/api/v3/necesita",
      );
      if (r.tipo === "ok") return r.datos;
      if (r.tipo === "error-http") return { ok: false, solicitudes: [] };
      return { ok: true, solicitudes: NECESITA_DEMO_INICIAL };
    },

    async resolverNecesita(id, decision) {
      const r = await solicitarJson<{ ok: boolean; estado: "permitida" | "rechazada" }>(
        "POST",
        "/api/v3/necesita/resolver",
        { id, decision },
      );
      if (r.tipo === "ok") return r.datos;
      if (r.tipo === "error-http" || r.tipo === "sin-conexion") {
        return { ok: false, estado: "rechazada", error: r.error };
      }
      return { ok: true, estado: decision === "permitir" ? "permitida" : "rechazada" };
    },

    async obtenerAvionica() {
      const r = await solicitarJson<EstadoAvionicaV3>("GET", "/api/v3/avionica");
      if (r.tipo === "ok") return r.datos;
      if (r.tipo === "error-http") {
        return { ...AVIONICA_DEMO_INICIAL, ok: false };
      }
      return AVIONICA_DEMO_INICIAL;
    },

    async ejecutarVopr(semillas) {
      const n = Math.max(1, Math.min(10, Math.round(semillas || 5)));
      const r = await solicitarJson<ResultadoVoprV3>("POST", "/api/v3/avionica/vopr", { semillas: n });
      if (r.tipo === "ok") return r.datos;
      if (r.tipo === "error-http" || r.tipo === "sin-conexion") {
        return {
          ok: false,
          semillasEjecutadas: 0,
          invariantesRotas: 0,
          determinismoBitABit: false,
          duracionMs: 0,
          semillaBase: 0,
          huellaSha256: "0000000000000000",
        };
      }
      const semillaBase = 4200 + n * 17;
      return {
        ok: true,
        semillasEjecutadas: n,
        invariantesRotas: 0,
        determinismoBitABit: true,
        duracionMs: 14 * n,
        semillaBase,
        huellaSha256: hashDeterministaHex(`vopr|${semillaBase}|${n}`),
      };
    },
  };
}
