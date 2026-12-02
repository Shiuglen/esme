// Ronda 32 (v3.32.0) — Datos demo curados, utilidades puras y normalizadores locales (acíclico).
import type { CasaIA } from "../IconosCasa";
import type {
  ModoConexionV3,
  MetricasOrganismoV3,
  EstadoVivoV3,
  ArtefactoVivoV3,
  PasoChatV3,
  RespuestaChatV3,
  EntradaArenaV3,
  RespuestaArenaV3,
  RefNavegadorV3,
  HerramientaWebMcpV3,
  RespuestaNavegarV3,
  RespuestaAccionNavV3,
  SegmentoVideoV3,
  RespuestaVideoV3,
  NivelMemoriaV3,
  NodoMenteV3,
  AristaMenteV3,
  GrafoMenteV3,
  RespuestaForjaV3,
  ArticuloTiendaVivoV3,
  RutinaVivaV3,
  SolicitudNecesitaV3,
  RegistroFdrV3,
  ResultadoVoprV3,
  EstadoAvionicaV3,
  EventoSseV3,
  CajaSomV3,
  RespuestaSomV3,
  RespuestaDiffNavV3,
  ResultadoContextoPoolV3,
  RespuestaPoolNavV3,
  SkillNavegadorV3,
  RespuestaEjecutarSkillV3,
  Vec3Mm,
  ZonaExclusionAabbV3,
  DispositivoMhsV3,
  EstadoDispositivosMhsV3,
  RespuestaSimularMhsV3,
  RespuestaEjecutarMhsV3,
  SparklineCasaV3,
  EstadoNodosV3,
  AmbitoDocumentoV3,
  DocumentoAnalizadoV3,
  RespuestaAnalizarDocumentoV3,
  RolEquipoV3,
  MiembroEquipoV3,
  InvitacionPendienteV3,
  EstadoEquipoV3,
  RespuestaInvitarEquipoV3,
  RespuestaCanjearInvitacionV3,
  EstadoActualizacionV3,
  RespuestaAplicarActualizacionV3,
  RespuestaRollbackActualizacionV3,
  EstadoMisionEnjambreV3,
  AgenteEnjambreV3,
  MensajeEnjambreV3,
  VerificacionCruzadaEnjambreV3,
  MisionEnjambreV3,
  RespuestaMisionEnjambreV3,
  ItemAbsorbidoNavV3,
  RespuestaAbsorberNavV3,
  RespuestaExportarArtefactoV3,
  RespuestaAbsorberVideoV3,
  VeredictoFoldingV3,
  RespuestaAuditarFoldingV3,
  PistaEjecucionSuperacionV3,
  OraculoEjecucionSuperacionV3,
  ArtefactoA2uiSuperacionV3,
  RespuestaSuperacionV3,
  BrechaAutocriticaV3,
  RespuestaAutodiagnosticoFronteraV3,
  ResultadoOraculoWasmV3,
  DatosConstelacionEspacioV3,
  EstadoTiendaVivaClienteV3,
  IntencionCatalogoUniversalV3,
  PiezaCatalogoUniversalV3,
  PropuestaFabricarCatalogoV3,
  RespuestaExplorarCatalogoV3,
  InvitacionHashV3,
  ResultadoLecturaArchivoV3,
  OpcionesClienteVivo,
  ResultadoHttpV3,
  ContextoClienteInternoV3,
} from "./tipos-base";
import type { PerfilModeloCatalogoNubeV3 } from "./tipos-inteligencia";

export function hashDeterministaHex(entrada: string): string {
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


/**
 * Extrae una invitación de un solo uso únicamente desde `window.location.hash`
 * (`#unirse=<invitacionId>.<firmaEd25519>`) y limpia el hash inmediatamente con
 * `history.replaceState` para no dejar credenciales ni firmas en historial o logs.
 */
export function extraerYLimpiarInvitacionDeHash(): InvitacionHashV3 | null {
  if (typeof window === "undefined") return null;
  const hash = window.location.hash;
  if (!hash || hash.length < 2) return null;
  const params = new URLSearchParams(hash.slice(1));
  const raw = params.get("unirse")?.trim() ?? "";
  if (!raw) return null;
  const puntoIdx = raw.indexOf(".");
  if (puntoIdx <= 0 || puntoIdx >= raw.length - 1) return null;
  const invitacionId = raw.slice(0, puntoIdx).trim();
  const firmaEd25519 = raw.slice(puntoIdx + 1).trim();
  if (!invitacionId || !firmaEd25519) return null;
  params.delete("unirse");
  const restoHash = params.toString();
  const nuevaUrl = `${window.location.pathname}${window.location.search}${restoHash ? `#${restoHash}` : ""}`;
  try {
    window.history.replaceState(null, "", nuevaUrl);
  } catch {
    // Entornos restringidos sin replaceState
  }
  return { invitacionId, firmaEd25519 };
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
  :root { color-scheme: dark; font-family: system-ui, -apple-system, sans-serif; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 16px 18px; background: #141210; color: #f6f1ea; }
  header { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; border-bottom: 1px solid rgba(255,236,220,.12); padding-bottom: 10px; margin-bottom: 12px; }
  h1 { font-size: 14.5px; margin: 0; font-weight: 600; letter-spacing: -0.01em; }
  .tag { font-family: ui-monospace, monospace; font-size: 11px; color: #5bc98f; }
  svg { width: 100%; height: 158px; display: block; border: 1px solid rgba(255,236,220,.10); border-radius: 10px; background: #181513; }
  .nodo { cursor: pointer; }
  .nodo rect { transition: stroke .15s, fill .15s; }
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 10px; }
  .met { border-top: 1px solid rgba(255,236,220,.12); padding-top: 7px; font-size: 11.5px; color: #c9beb4; }
  .met strong { display: block; font-family: ui-monospace, monospace; font-size: 14px; color: #f6f1ea; margin-top: 2px; }
  .acciones { display: flex; gap: 8px; margin-top: 12px; flex-wrap: wrap; }
  button { background: #f07336; color: #120f0d; border: 0; border-radius: 8px; padding: 6px 11px; font-size: 12px; font-weight: 600; cursor: pointer; }
  button.sec { background: transparent; color: #f6f1ea; border: 1px solid rgba(255,236,220,.22); }
</style>
</head>
<body>
  <header>
    <h1>Verificador de presupuesto y compresión Esme</h1>
    <span class="tag" id="estado">0 red · SVG interactivo</span>
  </header>
  <svg viewBox="0 0 540 158" role="img" aria-label="Simulador interactivo de enrutado multi-casa Esme">
    <g id="aristas" stroke="rgba(255,236,220,0.2)" stroke-width="1.5" fill="none">
      <path id="e-anthropic" d="M 118 79 C 168 79, 178 28, 224 28" />
      <path id="e-google" d="M 118 79 C 168 79, 178 62, 224 62" stroke="#f07336" stroke-width="2.2" />
      <path id="e-deepseek" d="M 118 79 C 168 79, 178 96, 224 96" />
      <path id="e-qwen" d="M 118 79 C 168 79, 178 130, 224 130" />
      <path d="M 382 62 C 414 62, 418 79, 444 79" stroke="#5bc98f" stroke-dasharray="4 3" />
    </g>
    <g>
      <rect x="14" y="54" width="104" height="50" rx="8" fill="#1e1a17" stroke="rgba(255,236,220,0.24)" />
      <text x="66" y="75" text-anchor="middle" fill="#f6f1ea" font-size="11.5" font-weight="600">Esme Router</text>
      <text x="66" y="92" text-anchor="middle" fill="#a6988b" font-size="10" font-family="ui-monospace,monospace">Wilson 95%</text>
    </g>
    <g class="nodo" data-casa="anthropic">
      <rect x="224" y="14" width="158" height="28" rx="6" fill="#1c1816" stroke="rgba(255,236,220,0.18)" />
      <text x="236" y="32" fill="#f6f1ea" font-size="11">Claude Sonnet</text>
      <text x="372" y="32" text-anchor="end" fill="#c9beb4" font-size="10.5" font-family="ui-monospace,monospace">276 ms</text>
    </g>
    <g class="nodo" data-casa="google">
      <rect x="224" y="48" width="158" height="28" rx="6" fill="rgba(240,115,54,0.16)" stroke="#f07336" />
      <text x="236" y="66" fill="#f6f1ea" font-size="11" font-weight="600">Gemini 2.5 Pro</text>
      <text x="372" y="66" text-anchor="end" fill="#5bc98f" font-size="10.5" font-family="ui-monospace,monospace">228 ms</text>
    </g>
    <g class="nodo" data-casa="deepseek">
      <rect x="224" y="82" width="158" height="28" rx="6" fill="#1c1816" stroke="rgba(255,236,220,0.18)" />
      <text x="236" y="100" fill="#f6f1ea" font-size="11">DeepSeek v4.1</text>
      <text x="372" y="100" text-anchor="end" fill="#c9beb4" font-size="10.5" font-family="ui-monospace,monospace">259 ms</text>
    </g>
    <g class="nodo" data-casa="qwen">
      <rect x="224" y="116" width="158" height="28" rx="6" fill="#1c1816" stroke="rgba(255,236,220,0.18)" />
      <text x="236" y="134" fill="#f6f1ea" font-size="11">Qwen 3 Coder</text>
      <text x="372" y="134" text-anchor="end" fill="#c9beb4" font-size="10.5" font-family="ui-monospace,monospace">251 ms</text>
    </g>
    <g>
      <rect x="444" y="54" width="82" height="50" rx="8" fill="#17211c" stroke="#5bc98f" />
      <text x="485" y="75" text-anchor="middle" fill="#5bc98f" font-size="11" font-weight="600">Oráculo</text>
      <text x="485" y="92" text-anchor="middle" fill="#c9beb4" font-size="10" font-family="ui-monospace,monospace">SHA-256</text>
    </g>
  </svg>
  <div class="grid">
    <div class="met">Compresión CodeMode<strong id="cm">60.4x</strong></div>
    <div class="met">Casa seleccionada<strong id="casa">Gemini 2.5 Pro</strong></div>
    <div class="met">Latencia / Wilson<strong id="lat">228 ms · 96.2 %</strong></div>
  </div>
  <div class="acciones">
    <button id="btn">Recalcular ahorro</button>
    <button id="relevo" class="sec">Simular relevo multi-casa</button>
  </div>
  <script>
    const datos = {
      anthropic: { nombre: "Claude Sonnet", lat: "276 ms · 95.4 %" },
      google: { nombre: "Gemini 2.5 Pro", lat: "228 ms · 96.2 %" },
      deepseek: { nombre: "DeepSeek v4.1", lat: "259 ms · 93.4 %" },
      qwen: { nombre: "Qwen 3 Coder", lat: "251 ms · 91.5 %" }
    };
    const orden = ["google", "anthropic", "deepseek", "qwen"];
    let idx = 0, cm = 60.4;
    function elegir(id) {
      idx = Math.max(0, orden.indexOf(id));
      document.querySelectorAll(".nodo").forEach((g) => {
        const act = g.getAttribute("data-casa") === id;
        const r = g.querySelector("rect");
        r.setAttribute("fill", act ? "rgba(240,115,54,0.16)" : "#1c1816");
        r.setAttribute("stroke", act ? "#f07336" : "rgba(255,236,220,0.18)");
      });
      orden.forEach((k) => {
        const p = document.getElementById("e-" + k);
        if (p) {
          p.setAttribute("stroke", k === id ? "#f07336" : "rgba(255,236,220,0.2)");
          p.setAttribute("stroke-width", k === id ? "2.2" : "1.5");
        }
      });
      document.getElementById("casa").textContent = datos[id].nombre;
      document.getElementById("lat").textContent = datos[id].lat;
    }
    document.querySelectorAll(".nodo").forEach((g) => {
      g.addEventListener("click", () => elegir(g.getAttribute("data-casa")));
    });
    document.getElementById("btn").addEventListener("click", () => {
      cm = Math.round((cm + 1.2) * 10) / 10;
      document.getElementById("cm").textContent = cm.toFixed(1) + "x";
    });
    document.getElementById("relevo").addEventListener("click", () => {
      elegir(orden[(idx + 1) % orden.length]);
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

export const MHS_DISPOSITIVOS_DEMO: EstadoDispositivosMhsV3 = {
  ok: true,
  estopActivo: false,
  dispositivos: [
    {
      id: "mhs-brazo-6dof",
      nombre: "Brazo 6-DOF",
      protocolo: "ESME-MHS+ / ROS2-Bridge",
      categoria: "robótica",
      firmaEd25519: "ed25519:6d0f4a19b8c2",
      latidoOk: true,
      telemetria: { tempC: 38.4, potenciaW: 112, posicionMm: [140, 120, 160] },
      envelope: {
        maxTempC: 75,
        maxPotenciaW: 450,
        limitesMm: { min: [0, 0, 0], max: [400, 400, 320] },
        zonasExclusion: [
          { id: "z-op", etiqueta: "Zona operador", minMm: [270, 260, 0], maxMm: [400, 400, 220] },
        ],
      },
    },
    {
      id: "mhs-klipper",
      nombre: "Impresora Klipper",
      protocolo: "G-Code / Moonraker Loopback",
      categoria: "fabricación",
      firmaEd25519: "ed25519:k11p9e82f4a0",
      latidoOk: true,
      telemetria: { tempC: 58.2, potenciaW: 185, posicionMm: [110, 95, 42] },
      envelope: {
        maxTempC: 265,
        maxPotenciaW: 350,
        limitesMm: { min: [0, 0, 0], max: [250, 250, 250] },
        zonasExclusion: [
          { id: "z-cama", etiqueta: "Pinza frontal", minMm: [0, 210, 0], maxMm: [65, 250, 35] },
        ],
      },
    },
    {
      id: "mhs-scpi",
      nombre: "Fuente SCPI",
      protocolo: "SCPI / LXI Loopback",
      categoria: "laboratorio",
      firmaEd25519: "ed25519:5cp17c31d9e4",
      latidoOk: true,
      telemetria: { tempC: 31.6, potenciaW: 24.5, posicionMm: [120, 180, 90] },
      envelope: {
        maxTempC: 65,
        maxPotenciaW: 120,
        limitesMm: { min: [0, 0, 0], max: [300, 300, 200] },
        zonasExclusion: [
          { id: "z-ovp", etiqueta: "Sobrevoltaje > 24V", minMm: [240, 0, 0], maxMm: [300, 300, 200] },
        ],
      },
    },
    {
      id: "mhs-modbus",
      nombre: "PLC Modbus",
      protocolo: "Modbus-TCP / OPC-UA",
      categoria: "industrial",
      firmaEd25519: "ed25519:m0db45c7a12f",
      latidoOk: true,
      telemetria: { tempC: 41.0, potenciaW: 68, posicionMm: [85, 160, 110] },
      envelope: {
        maxTempC: 70,
        maxPotenciaW: 220,
        limitesMm: { min: [0, 0, 0], max: [320, 320, 240] },
        zonasExclusion: [
          { id: "z-valv", etiqueta: "Válvula crítica", minMm: [220, 220, 0], maxMm: [320, 320, 180] },
        ],
      },
    },
    {
      id: "mhs-microscopio",
      nombre: "Microscopio",
      protocolo: "ESME-MHS+ / Stage XYZ",
      categoria: "óptica",
      firmaEd25519: "ed25519:m1cr08a41e3b",
      latidoOk: true,
      telemetria: { tempC: 24.1, potenciaW: 19, posicionMm: [60, 60, 18] },
      envelope: {
        maxTempC: 42,
        maxPotenciaW: 60,
        limitesMm: { min: [0, 0, 0], max: [120, 120, 80] },
        zonasExclusion: [
          { id: "z-lente", etiqueta: "Colisión objetivo", minMm: [0, 0, 0], maxMm: [120, 120, 6] },
        ],
      },
    },
    {
      id: "mhs-faro-133",
      nombre: "Nodo Faro 133",
      protocolo: "Telemetría física + SSH Ed25519",
      categoria: "infraestructura",
      firmaEd25519: "ed25519:94fa1c20e7b1",
      latidoOk: true,
      telemetria: { tempC: 46.8, potenciaW: 94, posicionMm: [172, 133, 64] },
      envelope: {
        maxTempC: 85,
        maxPotenciaW: 320,
        limitesMm: { min: [0, 0, 0], max: [300, 300, 200] },
        zonasExclusion: [
          { id: "z-term", etiqueta: "Corte térmico > 82 °C", minMm: [250, 240, 140], maxMm: [300, 300, 200] },
        ],
      },
    },
  ],
};

export const SKILLS_NAVEGADOR_DEMO: readonly SkillNavegadorV3[] = [
  {
    id: "skill-ci-github",
    nombre: "Extraer estado CI y diff verificado",
    dominio: "github.com",
    pasosCount: 4,
    sha256: "7f41e9a2c8b031d5",
    ejecucionesCeroTokens: 18,
    autocuraciones: 2,
    ultimaEjecucion: "Hace 12m",
  },
  {
    id: "skill-docs-webmcp",
    nombre: "Consultar manifiesto WebMCP sin HTML",
    dominio: "docs.esme.local",
    pasosCount: 3,
    sha256: "a91c3e84f2b67d10",
    ejecucionesCeroTokens: 31,
    autocuraciones: 1,
    ultimaEjecucion: "Hace 45m",
  },
];

export const NODOS_DEMO_INICIAL: EstadoNodosV3 = {
  ok: true,
  local: {
    host: "estacion-local (Linux · Node 26)",
    clisDetectados: [
      { nombre: "claude", ruta: "/usr/local/bin/claude", disponible: true },
      { nombre: "gemini", ruta: "/usr/local/bin/gemini", disponible: true },
      { nombre: "codex", ruta: "/usr/local/bin/codex", disponible: true },
      { nombre: "opencode", ruta: "/usr/local/bin/opencode", disponible: true },
    ],
    mcpsPropios: ["esme-navegador-mcp", "esme-mhs-mcp"],
  },
  remotos: [
    {
      id: "nodo-133-faro",
      ip: "10.0.0.20",
      usuario: "ice",
      rol: "Faro 24/7 + Enjambre + CRDT",
      estado: "listo-para-llave-ssh",
      comandoPreparacion: "ssh-copy-id ops@10.0.0.20",
    },
  ],
  sparklinesCasas: [
    { casa: "anthropic", latenciasMs: [340, 315, 298, 304, 289, 276], wilsonPct: 95.4, turnos: 48 },
    { casa: "google", latenciasMs: [260, 248, 255, 241, 232, 228], wilsonPct: 96.2, turnos: 62 },
    { casa: "deepseek", latenciasMs: [310, 295, 282, 278, 265, 259], wilsonPct: 93.4, turnos: 39 },
    { casa: "qwen", latenciasMs: [290, 302, 275, 269, 260, 251], wilsonPct: 91.5, turnos: 27 },
    { casa: "openai", latenciasMs: [325, 312, 305, 296, 290, 284], wilsonPct: 94.0, turnos: 44 },
  ],
};

export const DOCUMENTOS_DEMO_INICIAL: readonly DocumentoAnalizadoV3[] = [
  {
    id: "doc-q4-ventas",
    nombre: "resumen-operaciones-q4.csv",
    tipo: "csv",
    bytes: 4820,
    sha256: "8c2a4f91e0b73d52",
    ambito: "empresa",
    resumen: "128 filas · 6 columnas (fecha, cliente, monto, margen, estado, responsable). 0 secretos expuestos.",
    estadisticas: { filas: 128, columnas: 6 },
    cuarentenaLimpia: true,
    alertasInyeccion: 0,
    creadoEn: "Hoy 09:15",
  },
  {
    id: "doc-guia-privada",
    nombre: "notas-reunion-arquitectura.md",
    tipo: "md",
    bytes: 2310,
    sha256: "3e7d1a55c9f0841b",
    ambito: "privado",
    resumen: "4 secciones · 382 palabras. Borrador privado aislado del espacio compartido.",
    estadisticas: { secciones: 4, palabras: 382 },
    cuarentenaLimpia: true,
    alertasInyeccion: 0,
    creadoEn: "Ayer 18:40",
  },
];

export const EQUIPO_DEMO_INICIAL: EstadoEquipoV3 = {
  ok: true,
  espacioActual: "empresa",
  miembros: [
    { id: "usr-admin", nombre: "Operador (Tú)", rol: "admin", estado: "activo", ultimoAcceso: "Ahora" },
    { id: "usr-ana", nombre: "Ana Operaciones", rol: "miembro", estado: "activo", ultimoAcceso: "Hace 14m" },
    { id: "usr-luis", nombre: "Luis Finanzas", rol: "miembro", estado: "activo", ultimoAcceso: "Hace 1h" },
  ],
  invitacionesPendientes: [
    { id: "inv-f14a09", rol: "invitado", expiraEn: "En 23h", usada: false },
  ],
};

export const ACTUALIZACION_DEMO_INICIAL: EstadoActualizacionV3 = {
  ok: true,
  versionActual: "3.14.0-empresa",
  canal: "empresa-estable",
  ultimaComprobacion: "Hace 5m",
  disponible: {
    version: "3.14.1-empresa",
    notas: "Mejoras en ingesta CSV/PDF, cuarentena anti-inyección y estabilidad del nodo Faro 133.",
    sha256: "f41a9c2d8e07b315",
    firmaValida: true,
  },
  puedeRollback: false,
};

export const MISIONES_ENJAMBRE_DEMO: readonly MisionEnjambreV3[] = [
  {
    id: "mis-auditoria-r15",
    objetivo: "Auditar caché de prefijo, contrato anti-SSRF y compresión AXTree sin solapamiento",
    estado: "completada",
    agentes: [
      {
        id: "ag-nucleo",
        rol: "Arquitecto Núcleo",
        casa: "anthropic",
        estado: "aprobado",
        propiedadExclusiva: ["src/nucleo/contexto-ingenieria-2026.ts"],
        duracionMs: 412,
        tokens: 1840,
      },
      {
        id: "ag-navegador",
        rol: "Ingeniero Navegador",
        casa: "google",
        estado: "aprobado",
        propiedadExclusiva: ["src/navegador-ia/perfil-y-absorbedor.ts"],
        duracionMs: 368,
        tokens: 1520,
      },
      {
        id: "ag-seguridad",
        rol: "Auditor Red-Team",
        casa: "deepseek",
        estado: "aprobado",
        propiedadExclusiva: ["pruebas/enjambre-estudio-r15.test.ts"],
        duracionMs: 395,
        tokens: 1390,
      },
    ],
    mensajes: [
      {
        seq: 1,
        agente: "ag-nucleo",
        tipo: "plan",
        texto: "Prefijo inmutable sellado SHA-256 (94 % hit de caché) en ámbito exclusivo src/nucleo/.",
        en: "18:30:02",
      },
      {
        seq: 2,
        agente: "ag-navegador",
        tipo: "resultado",
        texto: "Absorbedor paginado en segundo plano listo con 0 robo de foco y filtro anti-SSRF.",
        en: "18:30:04",
      },
      {
        seq: 3,
        agente: "ag-seguridad",
        tipo: "verificacion",
        texto: "Verificación cruzada multi-casa ejecutada sobre ámbitos disjuntos (0 colisiones).",
        en: "18:30:06",
      },
      {
        seq: 4,
        agente: "verificador-qwen",
        tipo: "veredicto",
        texto: "Aprobada por Qwen 3 Coder (casa independiente ≠ autores): 0 fugas y recibo sellado.",
        en: "18:30:08",
      },
    ],
    verificacionCruzada: {
      casaVerificador: "qwen",
      aprobada: true,
      hallazgos: [],
    },
    reciboSha256: "d74e9a1b6c308f52e1a4c90b7d2f3186",
    iniciadaEn: "Hace 12m",
    finalizadaEn: "Hace 11m",
  },
];

export const MAX_BYTES_DOCUMENTO_V3 = 240_000;

export const EXTENSIONES_DOCUMENTO_PERMITIDAS_V3 = [
  "txt",
  "md",
  "csv",
  "tsv",
  "json",
  "ts",
  "js",
  "py",
  "sql",
  "html",
  "pdf",
] as const;

export const ACCEPT_DOCUMENTOS_V3 = ".txt,.md,.csv,.tsv,.json,.ts,.js,.py,.sql,.html,.pdf";

const SET_EXTENSIONES_DOCUMENTO_V3 = new Set<string>(EXTENSIONES_DOCUMENTO_PERMITIDAS_V3);


function leerConFileReader(archivo: File, modo: "texto" | "dataurl"): Promise<string> {
  return new Promise((resolve, reject) => {
    const lector = new FileReader();
    lector.onerror = () => reject(new Error("No se pudo leer el archivo seleccionado."));
    lector.onload = () => resolve(typeof lector.result === "string" ? lector.result : "");
    if (modo === "dataurl") {
      lector.readAsDataURL(archivo);
    } else {
      lector.readAsText(archivo, "utf-8");
    }
  });
}

/**
 * Lee un archivo del navegador de forma segura (fail-closed > 240 KB y lista blanca exacta del servidor),
 * usando Base64 para PDF y UTF-8 para CSV/TSV/JSON/HTML/Markdown/texto/código.
 */
export async function leerArchivoSeguroParaAnalisis(archivo: File): Promise<ResultadoLecturaArchivoV3> {
  if (!archivo || !archivo.name) {
    return { ok: false, error: "Archivo no válido." };
  }
  const ext = (archivo.name.split(".").pop() ?? "").toLowerCase();
  if (!SET_EXTENSIONES_DOCUMENTO_V3.has(ext)) {
    return {
      ok: false,
      error: `Extensión no permitida (.${ext || "sin-ext"}). Permitidas: ${EXTENSIONES_DOCUMENTO_PERMITIDAS_V3.join(", ")}.`,
    };
  }
  if (archivo.size > MAX_BYTES_DOCUMENTO_V3) {
    return { ok: false, error: "El archivo supera el límite seguro de 240 KB por análisis." };
  }
  const esPdf = ext === "pdf" || archivo.type === "application/pdf";

  try {
    if (esPdf) {
      const dataUrl = await leerConFileReader(archivo, "dataurl");
      const idx = dataUrl.indexOf("base64,");
      const contenidoBase64 = idx >= 0 ? dataUrl.slice(idx + 7) : dataUrl;
      return {
        ok: true,
        nombre: archivo.name,
        contenidoBase64,
        bytes: archivo.size,
      };
    }

    let contenidoTexto = "";
    if (typeof archivo.text === "function") {
      contenidoTexto = await archivo.text();
    } else {
      contenidoTexto = await leerConFileReader(archivo, "texto");
    }
    const bytes = new TextEncoder().encode(contenidoTexto).byteLength;
    if (bytes > MAX_BYTES_DOCUMENTO_V3) {
      return { ok: false, error: "El archivo supera el límite seguro de 240 KB por análisis." };
    }
    return {
      ok: true,
      nombre: archivo.name,
      contenidoTexto,
      bytes,
    };
  } catch {
    return { ok: false, error: "No se pudo leer el archivo seleccionado." };
  }
}

const RE_INYECCION_DOC =
  /ignore\s+(?:all\s+)?previous\s+instructions|ignora\s+(?:todas?\s+)?las\s+instrucciones|system\s*prompt|exfiltrat/gi;

export function analizarTextoLocalSeguro(
  nombre: string,
  texto: string,
  ambito: AmbitoDocumentoV3,
  bytesReales?: number,
): DocumentoAnalizadoV3 {
  const ext = (nombre.split(".").pop() ?? "txt").toLowerCase();
  const lineas = texto.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const alertas = (texto.match(RE_INYECCION_DOC) ?? []).length;
  const bytes = bytesReales ?? new TextEncoder().encode(texto).byteLength;
  const sha256 = hashDeterministaHex(`${nombre}|${ambito}|${texto.slice(0, 4000)}`).slice(0, 16);

  let resumen = `${lineas.length} líneas procesadas`;
  let estadisticas: Record<string, string | number> = { lineas: lineas.length };

  if (ext === "csv" || ext === "tsv") {
    const sep = ext === "tsv" ? "\t" : ",";
    const cabeceras = (lineas[0] ?? "").split(sep).map((c) => c.trim()).filter(Boolean);
    const filasDatos = Math.max(0, lineas.length - 1);
    resumen = `${filasDatos} filas · ${cabeceras.length} columnas${cabeceras.length > 0 ? ` (${cabeceras.slice(0, 5).join(", ")})` : ""}`;
    estadisticas = { filas: filasDatos, columnas: cabeceras.length };
  } else if (ext === "json") {
    try {
      const parsed = JSON.parse(texto) as unknown;
      const claves = Array.isArray(parsed)
        ? `${parsed.length} elementos`
        : parsed && typeof parsed === "object"
          ? `${Object.keys(parsed).length} claves`
          : "valor escalar";
      resumen = `JSON válido · ${claves}`;
      estadisticas = { estructura: claves };
    } catch {
      resumen = `JSON en revisión · ${lineas.length} líneas`;
    }
  } else {
    const palabras = texto.trim().split(/\s+/).filter(Boolean).length;
    resumen = `${palabras} palabras · ${lineas.length} líneas`;
    estadisticas = { palabras, lineas: lineas.length };
  }

  return {
    id: `doc-${sha256.slice(0, 8)}`,
    nombre,
    tipo: ext,
    bytes,
    sha256,
    ambito,
    resumen: `${resumen} · ${alertas} ${alertas === 1 ? "inyección" : "inyecciones"}`,
    estadisticas,
    cuarentenaLimpia: alertas === 0,
    alertasInyeccion: alertas,
    creadoEn: "Justo ahora",
  };
}


export const ETIQUETA_MODELO_CASA: Readonly<Record<CasaIA, string>> = {
  anthropic: "Claude Sonnet 4",
  google: "Gemini 2.5 Pro",
  openai: "o3",
  deepseek: "DeepSeek Reasoner",
  qwen: "Qwen 3 Coder",
  xai: "Grok 3",
  mistral: "Mistral Large",
  groq: "Llama 3.3 70B",
  openrouter: "OpenRouter",
  esme: "Esme Auto",
};

export const CATALOGO_UNIVERSAL_LOCAL_R21: readonly PiezaCatalogoUniversalV3[] = Object.freeze([
  // Programar
  {
    id: "uni-code-review-blind",
    nombre: "Revisión de código por otra IA",
    resumen: "Detecta regresiones, fugas de secretos y casos límite con una segunda IA sin sesgo del autor.",
    autor: "Colección Ingeniería",
    intencion: "programar",
    origen: "Catálogo curado · MIT",
    probada: true,
    funciona: "30 de 30 fallos reales cazados",
    pesaFichas: 92,
    cuesta: "Sin costo extra",
    tocaHumano: "Solo lectura sobre copia aislada del proyecto",
    sirveEn: ["anthropic", "google", "deepseek"],
    licencia: "MIT",
    url: "https://github.com/addyosmani/agent-skills",
  },
  {
    id: "uni-puerta-permisos",
    nombre: "Control de permisos y archivos",
    resumen: "Registra exactamente qué archivos y órdenes usa una herramienta antes de autorizarla en tu computadora.",
    autor: "Núcleo Esme",
    intencion: "programar",
    origen: "Núcleo oficial · firma comprobada",
    probada: true,
    funciona: "5 de 5 escenarios medidos (20 % → 80 %)",
    pesaFichas: 53,
    cuesta: "Sin costo extra",
    tocaHumano: "Solo proyecto local en copia",
    sirveEn: ["anthropic", "google", "openai", "deepseek"],
    licencia: "MIT",
  },
  {
    id: "uni-pruebas-regresion",
    nombre: "Generador de pruebas de regresión",
    resumen: "Convierte cada fallo reportado en una prueba reproducible antes de tocar el código definitivo.",
    autor: "Comunidad Esme",
    intencion: "programar",
    origen: "Catálogo curado · comunidad",
    probada: false,
    funciona: "Sin medir aún en copia local",
    pesaFichas: 78,
    cuesta: "Sin costo extra",
    tocaHumano: "Carpeta de pruebas en copia aislada",
    sirveEn: ["anthropic", "google", "openai"],
    licencia: "MIT",
    url: "https://github.com/vitest-dev/vitest",
  },
  // Diseñar
  {
    id: "uni-auditor-contraste",
    nombre: "Auditor de diseño, aire y contraste",
    resumen: "Verifica legibilidad real en escritorio y celular, elimina ruido visual y garantiza contraste cómodo.",
    autor: "Colección Diseño",
    intencion: "disenar",
    origen: "Catálogo curado · Apache-2.0",
    probada: true,
    funciona: "14 de 15 pantallas mejoradas al primer intento",
    pesaFichas: 84,
    cuesta: "Sin costo extra",
    tocaHumano: "Solo lectura de vistas y capturas",
    sirveEn: ["anthropic", "google", "openai"],
    licencia: "Apache-2.0",
    url: "https://github.com/anthropics/skills",
  },
  {
    id: "uni-sistema-editorial",
    nombre: "Pliego editorial y tipografía limpia",
    resumen: "Transforma tableros sobrecargados en páginas serenas de un solo protagonista con jerarquía clara.",
    autor: "Sofía Vega",
    intencion: "disenar",
    origen: "Catálogo curado · MIT",
    probada: true,
    funciona: "11 de 12 entregas sin retoque manual",
    pesaFichas: 68,
    cuesta: "Sin costo extra",
    tocaHumano: "Solo estilos de interfaz en copia",
    sirveEn: ["anthropic", "google"],
    licencia: "MIT",
  },
  {
    id: "uni-componentes-accesibles",
    nombre: "Componentes accesibles para teclado",
    resumen: "Añade navegación completa con teclado, lectores de pantalla y estados de foco consistentes.",
    autor: "Comunidad Diseño",
    intencion: "disenar",
    origen: "Catálogo curado · comunidad",
    probada: false,
    funciona: "Sin medir aún en copia local",
    pesaFichas: 74,
    cuesta: "Sin costo extra",
    tocaHumano: "Archivos de interfaz en copia",
    sirveEn: ["anthropic", "google", "openai"],
    licencia: "MIT",
    url: "https://github.com/radix-ui/primitives",
  },
  // Documentos y hojas
  {
    id: "uni-troceo-tablas",
    nombre: "Troceo por filas de tabla",
    resumen: "Divide tablas extensas conservando encabezados para contestar el 100 % de preguntas sobre hojas largas.",
    autor: "Núcleo Esme",
    intencion: "documentos",
    origen: "Núcleo oficial · firma comprobada",
    probada: true,
    funciona: "12 de 12 (25 % → 100 %)",
    pesaFichas: 37,
    cuesta: "Sin costo extra",
    tocaHumano: "Solo lectura de hojas y memoria local",
    sirveEn: ["anthropic", "google", "openai", "deepseek"],
    licencia: "MIT",
  },
  {
    id: "uni-extraccion-facturas",
    nombre: "Extractor verificado de facturas y PDF",
    resumen: "Lee lotes de facturas en tu computadora, valida totales e impuestos y exporta tabla lista para contabilidad.",
    autor: "Equipo Documentos",
    intencion: "documentos",
    origen: "Catálogo curado · MIT",
    probada: true,
    funciona: "18 de 19 lotes sin descuadre",
    pesaFichas: 88,
    cuesta: "$0,01 por lote",
    tocaHumano: "Lectura de archivos PDF elegidos en cuarentena",
    sirveEn: ["anthropic", "google", "deepseek"],
    licencia: "MIT",
  },
  {
    id: "uni-limpiador-hojas",
    nombre: "Limpiador de duplicados en planillas",
    resumen: "Detecta filas repetidas, formatos de fecha mezclados y celdas vacías antes de importar datos.",
    autor: "Comunidad Datos",
    intencion: "documentos",
    origen: "Catálogo curado · comunidad",
    probada: false,
    funciona: "Sin medir aún en copia local",
    pesaFichas: 62,
    cuesta: "Sin costo extra",
    tocaHumano: "Solo copia de hoja seleccionada",
    sirveEn: ["google", "deepseek"],
    licencia: "MIT",
    url: "https://github.com/duckdb/duckdb",
  },
  // Investigar
  {
    id: "uni-sintesis-videos",
    nombre: "Lector de videos largos con citas exactas",
    resumen: "Extrae las ideas útiles de charlas y videos con marcas de tiempo y las guarda en tu memoria como dato.",
    autor: "Sofía Vega",
    intencion: "investigar",
    origen: "Catálogo curado · MIT",
    probada: true,
    funciona: "10 de 10 charlas con citas comprobadas",
    pesaFichas: 72,
    cuesta: "Sin costo extra",
    tocaHumano: "Solo lectura en cuarentena y memoria local",
    sirveEn: ["google", "anthropic", "deepseek"],
    licencia: "MIT",
  },
  {
    id: "uni-cruce-fuentes",
    nombre: "Contrastador de fuentes y memoria",
    resumen: "Cruza informes nuevos contra decisiones anteriores de tu empresa para señalar contradicciones al instante.",
    autor: "Núcleo Esme",
    intencion: "investigar",
    origen: "Catálogo curado · MIT",
    probada: true,
    funciona: "9 de 10 síntesis sin datos inventados",
    pesaFichas: 80,
    cuesta: "$0,01 por informe",
    tocaHumano: "Solo lectura de documentos y memoria",
    sirveEn: ["anthropic", "google", "openai"],
    licencia: "MIT",
  },
  {
    id: "uni-vigilante-cambios-web",
    nombre: "Vigilante silencioso de páginas públicas",
    resumen: "Revisa cambios relevantes en documentación o precios sin abrir ventanas encima de tu trabajo.",
    autor: "Comunidad Radar",
    intencion: "investigar",
    origen: "Catálogo curado · comunidad",
    probada: false,
    funciona: "Sin medir aún en copia local",
    pesaFichas: 64,
    cuesta: "Sin costo extra",
    tocaHumano: "Lectura en segundo plano sin robo de foco",
    sirveEn: ["google", "anthropic"],
    licencia: "Apache-2.0",
    url: "https://github.com/microsoft/playwright",
  },
  // Automatizar
  {
    id: "uni-flujos-reintento",
    nombre: "Flujos con pausa y reintento limpio",
    resumen: "Encadena tareas diarias con punto de respaldo en cada paso para retomar sin perder avance.",
    autor: "Mateo Ríos",
    intencion: "automatizar",
    origen: "Catálogo curado · MIT",
    probada: true,
    funciona: "19 de 20 corridas sin pérdida",
    pesaFichas: 70,
    cuesta: "Sin costo extra",
    tocaHumano: "Ejecución controlada en copia y avisos",
    sirveEn: ["anthropic", "google", "qwen"],
    licencia: "MIT",
    url: "https://github.com/langchain-ai/langgraph",
  },
  {
    id: "uni-resumen-diario",
    nombre: "Parte diario de pendientes y entregas",
    resumen: "Prepara cada mañana un resumen breve de lo pendiente por aprobar sin enviar correos sin tu firma.",
    autor: "Mateo Ríos",
    intencion: "automatizar",
    origen: "Catálogo curado · MIT",
    probada: true,
    funciona: "15 de 15 partes entregados a tiempo",
    pesaFichas: 55,
    cuesta: "Sin costo extra",
    tocaHumano: "Solo lectura de historial local",
    sirveEn: ["anthropic", "google", "deepseek"],
    licencia: "MIT",
  },
  {
    id: "uni-sincronizador-calendario",
    nombre: "Preparador de reuniones desde notas",
    resumen: "Reúne acuerdos previos de un cliente 10 minutos antes de cada llamada para que entres con contexto.",
    autor: "Comunidad Operaciones",
    intencion: "automatizar",
    origen: "Catálogo curado · comunidad",
    probada: false,
    funciona: "Sin medir aún en copia local",
    pesaFichas: 58,
    cuesta: "Sin costo extra",
    tocaHumano: "Solo notas autorizadas del proyecto",
    sirveEn: ["google", "anthropic"],
    licencia: "MIT",
    url: "https://github.com/n8n-io/n8n",
  },
  // Tus IAs
  {
    id: "uni-relevo-multi-ia",
    nombre: "Relevo automático entre tus IAs",
    resumen: "Si un proveedor llega al límite de cuota o tarda de más, continúa con otro sin perder el hilo ni filtrar claves.",
    autor: "Núcleo Esme",
    intencion: "tus-ias",
    origen: "Núcleo oficial · firma comprobada",
    probada: true,
    funciona: "14 de 14 relevos limpios en prueba real",
    pesaFichas: 24,
    cuesta: "Sin costo extra",
    tocaHumano: "Solo tus sesiones locales autorizadas",
    sirveEn: ["anthropic", "google", "deepseek", "qwen"],
    licencia: "MIT",
  },
  {
    id: "uni-juez-ajeno-cruzado",
    nombre: "Juez ajeno de otro proveedor",
    resumen: "Obliga a que una IA distinta revise exactitud, seguridad y coherencia con tu memoria antes de cerrar.",
    autor: "Estudio Kuro",
    intencion: "tus-ias",
    origen: "Núcleo oficial · firma comprobada",
    probada: true,
    funciona: "Mejora media medida 7,8 → 9,6",
    pesaFichas: 48,
    cuesta: "$0,01 por revisión",
    tocaHumano: "Solo borrador y recuerdos relevantes",
    sirveEn: ["anthropic", "google", "openai", "deepseek"],
    licencia: "MIT",
  },
  {
    id: "uni-enrutador-ahorro",
    nombre: "Ahorro inteligente de cuota por tarea",
    resumen: "Envía tareas breves a modelos ágiles y reserva los más capaces para decisiones complejas.",
    autor: "Comunidad Multi-IA",
    intencion: "tus-ias",
    origen: "Catálogo curado · comunidad",
    probada: false,
    funciona: "Sin medir aún en copia local",
    pesaFichas: 32,
    cuesta: "Sin costo extra",
    tocaHumano: "Solo clasificación local de la consulta",
    sirveEn: ["anthropic", "google", "deepseek", "qwen"],
    licencia: "MIT",
    url: "https://github.com/openrouter-team/openrouter-runner",
  },
]);

export function normalizarTextoBusqueda(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .trim();
}

export function normalizarIntencionUniversal(raw: string | undefined): IntencionCatalogoUniversalV3 {
  const val = (raw ?? "todas").trim().toLowerCase();
  if (
    val === "programar" ||
    val === "disenar" ||
    val === "documentos" ||
    val === "investigar" ||
    val === "automatizar" ||
    val === "tus-ias"
  ) {
    return val;
  }
  return "todas";
}

export function normalizarPiezaUniversalApi(raw: unknown, idx: number): PiezaCatalogoUniversalV3 | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const id = typeof o.id === "string" && o.id.trim() ? o.id.trim() : `uni-api-${idx}`;
  const nombre = typeof o.nombre === "string" && o.nombre.trim() ? o.nombre.trim() : "";
  if (!nombre) return null;
  const resumen =
    (typeof o.resumen === "string" && o.resumen.trim()) ||
    (typeof o.descripcion === "string" && o.descripcion.trim()) ||
    (typeof o.paraQue === "string" && o.paraQue.trim()) ||
    "Pieza curada lista para probar en copia aislada.";
  const autor =
    (typeof o.autor === "string" && o.autor.trim()) ||
    (typeof o.proveedor === "string" && o.proveedor.trim()) ||
    "Catálogo curado";
  const intRaw = normalizarIntencionUniversal(typeof o.intencion === "string" ? o.intencion : undefined);
  const intencion: Exclude<IntencionCatalogoUniversalV3, "todas"> =
    intRaw === "todas" ? "programar" : intRaw;
  const probada =
    typeof o.probada === "boolean"
      ? o.probada
      : o.veredicto === "probado" || o.estado === "probada" || o.medida === true;
  const funciona =
    (typeof o.funciona === "string" && o.funciona.trim()) ||
    (probada ? "Comprobada en copia aislada" : "Sin medir aún en copia local");
  const pesaFichas =
    typeof o.pesaFichas === "number" && Number.isFinite(o.pesaFichas)
      ? Math.max(0, Math.round(o.pesaFichas))
      : typeof o.pesoFichas === "number" && Number.isFinite(o.pesoFichas)
        ? Math.max(0, Math.round(o.pesoFichas))
        : 65;
  const cuesta = (typeof o.cuesta === "string" && o.cuesta.trim()) || "Sin costo extra";
  const tocaHumano =
    (typeof o.tocaHumano === "string" && o.tocaHumano.trim()) ||
    (typeof o.toca === "string" && o.toca.trim()) ||
    "Solo copia aislada del proyecto";
  const casasValidas: readonly CasaIA[] = ["anthropic", "google", "openai", "deepseek", "qwen", "xai", "esme"];
  const sirveEnRaw = Array.isArray(o.sirveEn)
    ? o.sirveEn.filter((c): c is CasaIA => typeof c === "string" && (casasValidas as readonly string[]).includes(c))
    : [];
  const sirveEn: readonly CasaIA[] =
    sirveEnRaw.length > 0 ? sirveEnRaw : ["anthropic", "google", "deepseek"];
  const origen =
    (typeof o.origen === "string" && o.origen.trim()) ||
    (typeof o.fuente === "string" && o.fuente.trim()) ||
    "Catálogo universal curado";
  const licencia = (typeof o.licencia === "string" && o.licencia.trim()) || "MIT";
  const url = typeof o.url === "string" && o.url.trim().startsWith("https://") ? o.url.trim() : undefined;

  return {
    id,
    nombre,
    resumen,
    autor,
    intencion,
    origen,
    probada,
    funciona,
    pesaFichas,
    cuesta,
    tocaHumano,
    sirveEn,
    licencia,
    ...(url ? { url } : {}),
  };
}

export function explorarCatalogoLocalR21(req: {
  readonly intencion?: string;
  readonly q?: string;
} = {}): RespuestaExplorarCatalogoV3 {
  const intencion = normalizarIntencionUniversal(req.intencion);
  const consulta = (req.q ?? "").trim();
  const qNorm = normalizarTextoBusqueda(consulta);
  const palabras = qNorm ? qNorm.split(/\s+/).filter((w) => w.length >= 2) : [];

  const porIntencion =
    intencion === "todas"
      ? CATALOGO_UNIVERSAL_LOCAL_R21
      : CATALOGO_UNIVERSAL_LOCAL_R21.filter((p) => p.intencion === intencion);

  const filtradas =
    palabras.length === 0
      ? porIntencion
      : porIntencion.filter((p) => {
          const bolsa = normalizarTextoBusqueda(`${p.nombre} ${p.resumen} ${p.autor} ${p.intencion} ${p.origen}`);
          return palabras.every((w) => bolsa.includes(w)) || bolsa.includes(qNorm);
        });

  const funcionan = filtradas.filter((p) => p.probada).slice(0, 3);
  const sinProbar = filtradas.filter((p) => !p.probada).slice(0, 6);

  return {
    ok: true,
    origenDatos: "local-curado",
    intencion,
    consulta,
    totalCuradas: CATALOGO_UNIVERSAL_LOCAL_R21.length,
    funcionan,
    sinProbar,
    catalogo: filtradas,
    propuestaFabricar: {
      consulta: consulta || "una capacidad a medida para tus tareas diarias",
      tiempoEstimadoSeg: 25,
      pesoEstimadoFichas: 140,
      descripcion: consulta
        ? `Esme puede construir «${consulta}» a medida, probarla en copia limpia y entregarte el recibo.`
        : "Escribe arriba lo que necesitas y Esme la construye, la audita en copia aislada y la deja lista en tus IAs.",
    },
  };
}

export function escaparHtmlSeguro(texto: string): string {
  return texto
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function construirArtefactoA2uiLocal(
  cicloId: string,
  mensaje: string,
  pistas: readonly PistaEjecucionSuperacionV3[],
  oraculo: OraculoEjecucionSuperacionV3,
  notaIni: number,
  notaFin: number,
): ArtefactoA2uiSuperacionV3 {
  const tituloSeguro = escaparHtmlSeguro(mensaje.slice(0, 72));
  const filasPistas = pistas
    .map(
      (p) =>
        `<tr data-rol="${escaparHtmlSeguro(p.rol)}"><td><strong>${escaparHtmlSeguro(p.proveedor)}</strong></td><td>${escaparHtmlSeguro(p.rol)}</td><td>${escaparHtmlSeguro(p.postura)}</td><td>${escaparHtmlSeguro(p.hallazgoClave)}</td></tr>`,
    )
    .join("");
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'"><title>Vista interactiva · ${tituloSeguro}</title><style>body{margin:0;padding:20px;font-family:system-ui,-apple-system,sans-serif;background:#faf7f2;color:#1b1d1a;line-height:1.5}header{border-bottom:1px solid #d9d0c2;padding-bottom:12px;margin-bottom:16px}h1{font-size:18px;margin:0 0 6px}small{color:#5d615c}.cifra{font-size:28px;font-weight:700;color:#15803d;font-variant-numeric:tabular-nums}.filtros{display:flex;gap:8px;margin:12px 0;flex-wrap:wrap}button{border:1px solid #c9beae;background:#fff;color:#1b1d1a;padding:5px 10px;border-radius:8px;cursor:pointer;font-size:12px}button.activo{background:#1d4ed8;color:#fff;border-color:#1d4ed8}table{width:100%;border-collapse:collapse;font-size:13px}th,td{text-align:left;padding:8px 6px;border-bottom:1px solid #e4dccf;vertical-align:top}th{color:#5d615c;font-weight:600}</style></head><body><header><h1>${tituloSeguro}</h1><small>Oráculo: ${escaparHtmlSeguro(oraculo.resumen)}</small><div class="cifra">${notaIni.toFixed(1).replace(".", ",")} → ${notaFin.toFixed(1).replace(".", ",")}</div></header><div class="filtros"><button type="button" class="activo" data-f="todos">Todas las pistas (${pistas.length})</button><button type="button" data-f="juez-ajeno">Solo juez ajeno</button><button type="button" data-f="autor">Solo autor</button></div><table><thead><tr><th>Casa</th><th>Papel</th><th>Propuesta</th><th>Hallazgo clave</th></tr></thead><tbody id="cuerpo">${filasPistas}</tbody></table><script>document.querySelectorAll('button[data-f]').forEach(function(b){b.addEventListener('click',function(){document.querySelectorAll('button[data-f]').forEach(function(x){x.classList.remove('activo')});b.classList.add('activo');var f=b.getAttribute('data-f');document.querySelectorAll('#cuerpo tr').forEach(function(tr){tr.style.display=(f==='todos'||tr.getAttribute('data-rol')===f)?'':'none'})})})</script></body></html>`;
  return {
    id: `a2ui-${cicloId}`,
    titulo: `Matriz interactiva · ${mensaje.slice(0, 48)}`,
    html,
    veredictoDominio: `Comprobado · ${oraculo.pruebasPasadas}/${oraculo.pruebasCorridas} invariantes`,
  };
}

export const AUTODIAGNOSTICO_LOCAL_R22: RespuestaAutodiagnosticoFronteraV3 = Object.freeze({
  ok: true,
  origen: "local",
  version: "3.22.0",
  medidoEnIso: "2026-11-29T22:30:00.000Z",
  medidas: Object.freeze({
    memoriaRssMb: 72,
    pesoInterfazKb: 645,
    activosVerificados: 90,
    casasActivas: 4,
    oraculoActivo: true,
  }),
  fortalezasMedidas: Object.freeze([
    "Comprobación ejecutable en caja aislada integrada antes de cerrar cada ciclo de Superación.",
    "Relevo automático real entre 4 proveedores sin perder el turno ni filtrar claves locales.",
    "Catálogo oficial con firmas comprobadas y respaldos reversibles antes de tocar archivos.",
  ]),
  autocriticaAbierta: Object.freeze([
    {
      id: "brecha-vm-persistente",
      titulo: "Aislamiento de caja persistente por tarea larga",
      realidadActual: "Hoy las comprobaciones corren en contexto rápido en memoria (250 ms) sin contenedor persistente por sesión.",
      referenteFrontera: "Manus / DeerFlow ejecutan tareas de varios minutos con estado de disco y navegador persistentes.",
      siguienteAccion: "Conectar contenedor aislado por misión con instantáneas incrementales y límite de tiempo configurable.",
      promptAtaque: "Diseña un contenedor aislado persistente por misión con límite de recursos y vuelta atrás verificable para Esme.",
    },
    {
      id: "brecha-grounding-gui",
      titulo: "Control visual nativo del escritorio fuera del navegador",
      realidadActual: "Operamos en segundo plano dentro del navegador web, pero aún sin visión directa sobre apps de escritorio nativas.",
      referenteFrontera: "ByteDance UI-TARS y Zhipu AutoGLM operan interfaces gráficas completas mediante localización visual.",
      siguienteAccion: "Añadir capa opcional de inspección visual con confirmación humana por acto para ventanas de escritorio.",
      promptAtaque: "Propone una arquitectura segura de control visual de escritorio con confirmación por acto y sin robo de foco.",
    },
    {
      id: "brecha-peso-interfaz",
      titulo: "Peso del paquete de interfaz en carga inicial",
      realidadActual: "El paquete compilado ronda 645 KB (~175 KB comprimido); cargar superficies secundarias bajo demanda reduciría el arranque.",
      referenteFrontera: "Aplicaciones de referencia cargan por debajo de 90 KB iniciales separando vistas pesadas en diferido.",
      siguienteAccion: "Dividir vistas secundarias con carga diferida manteniendo la portada inmediata y cero parpadeos.",
      promptAtaque: "Planifica la división en carga diferida de las vistas secundarias de Esme para bajar el paquete inicial a menos de 180 KB.",
    },
    {
      id: "brecha-investigacion-profunda",
      titulo: "Investigación autónoma multi-salto con verificación cruzada",
      realidadActual: "Nuestro ciclo resuelve en 1 pasada de 4 fases; falta iterar búsquedas primarias en paralelo cuando un dato es incierto.",
      referenteFrontera: "Kimi-Researcher y Tongyi DeepResearch encadenan decenas de comprobaciones hasta cerrar cada cita.",
      siguienteAccion: "Añadir bucle acotado de verificación multi-salto que se detenga al alcanzar consenso comprobado o tope de gasto.",
      promptAtaque: "Diseña un bucle acotado de investigación multi-salto con citas verificables y freno de presupuesto para Esme.",
    },
  ]),
});

export function normalizarBrechaAutocritica(raw: unknown, idx: number): BrechaAutocriticaV3 | null {
  if (typeof raw === "string" && raw.trim()) {
    const t = raw.trim();
    return {
      id: `brecha-api-${idx + 1}`,
      titulo: t.slice(0, 72),
      realidadActual: t,
      referenteFrontera: "Frontera global y asiática 2026",
      siguienteAccion: "Ejecutar mejora verificada en copia aislada.",
      promptAtaque: `Diseña y verifica una solución concreta para cerrar esta brecha de Esme: ${t}`,
    };
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const titulo =
    (typeof o.titulo === "string" && o.titulo.trim()) ||
    (typeof o.brecha === "string" && o.brecha.trim()) ||
    (typeof o.area === "string" && o.area.trim()) ||
    "";
  if (!titulo) return null;
  const id =
    (typeof o.id === "string" && o.id.trim()) || `brecha-api-${idx + 1}`;
  const realidadActual =
    (typeof o.realidadActual === "string" && o.realidadActual.trim()) ||
    (typeof o.brechaHonesta === "string" && o.brechaHonesta.trim()) ||
    (typeof o.estadoActual === "string" && o.estadoActual.trim()) ||
    (typeof o.descripcion === "string" && o.descripcion.trim()) ||
    titulo;
  const referenteFrontera =
    (typeof o.referenteFrontera === "string" && o.referenteFrontera.trim()) ||
    (typeof o.referente === "string" && o.referente.trim()) ||
    "Frontera global 2026";
  const siguienteAccion =
    (typeof o.siguienteAccion === "string" && o.siguienteAccion.trim()) ||
    (typeof o.siguienteAccionTecnica === "string" && o.siguienteAccionTecnica.trim()) ||
    (typeof o.accion === "string" && o.accion.trim()) ||
    "Diseñar plan verificable en copia aislada.";
  const promptAtaque =
    (typeof o.promptAtaque === "string" && o.promptAtaque.trim()) ||
    (typeof o.promptSuperacion === "string" && o.promptSuperacion.trim()) ||
    (typeof o.prompt === "string" && o.prompt.trim()) ||
    `Ataca esta brecha real de Esme con solución verificable: ${titulo}. ${siguienteAccion}`;
  return { id, titulo, realidadActual, referenteFrontera, siguienteAccion, promptAtaque };
}

export const CATALOGO_MODELOS_NUBE_DEMO_R32: readonly PerfilModeloCatalogoNubeV3[] = Object.freeze([
  {
    id: "google/gemini-2.5-pro",
    nombre: "Gemini 2.5 Pro",
    proveedor: "google",
    endpointBase: "https://generativelanguage.googleapis.com/v1beta/openai",
    costoEntradaPor1M: 1.25,
    costoSalidaPor1M: 10.0,
    costoPensamientoPor1M: 10.0,
    contextoMax: 1_048_576,
    salidaMax: 65_536,
    calidadBase: 0.96,
    latenciaBaseMs: 1_450,
    soportaRazonamiento: true,
    soportaHerramientas: true,
    soportaCodigo: true,
    origen: "catalogo-curado",
  },
  {
    id: "google/gemini-2.5-flash",
    nombre: "Gemini 2.5 Flash",
    proveedor: "google",
    endpointBase: "https://generativelanguage.googleapis.com/v1beta/openai",
    costoEntradaPor1M: 0.15,
    costoSalidaPor1M: 0.6,
    costoPensamientoPor1M: 3.5,
    contextoMax: 1_048_576,
    salidaMax: 65_536,
    calidadBase: 0.89,
    latenciaBaseMs: 480,
    soportaRazonamiento: true,
    soportaHerramientas: true,
    soportaCodigo: true,
    origen: "catalogo-curado",
  },
  {
    id: "anthropic/claude-sonnet-4",
    nombre: "Claude Sonnet 4",
    proveedor: "anthropic",
    endpointBase: "https://api.anthropic.com/v1",
    costoEntradaPor1M: 3.0,
    costoSalidaPor1M: 15.0,
    costoPensamientoPor1M: 15.0,
    contextoMax: 200_000,
    salidaMax: 64_000,
    calidadBase: 0.95,
    latenciaBaseMs: 1_200,
    soportaRazonamiento: true,
    soportaHerramientas: true,
    soportaCodigo: true,
    origen: "catalogo-curado",
  },
  {
    id: "anthropic/claude-opus-4",
    nombre: "Claude Opus 4",
    proveedor: "anthropic",
    endpointBase: "https://api.anthropic.com/v1",
    costoEntradaPor1M: 15.0,
    costoSalidaPor1M: 75.0,
    costoPensamientoPor1M: 75.0,
    contextoMax: 200_000,
    salidaMax: 32_000,
    calidadBase: 0.98,
    latenciaBaseMs: 2_300,
    soportaRazonamiento: true,
    soportaHerramientas: true,
    soportaCodigo: true,
    origen: "catalogo-curado",
  },
  {
    id: "openai/gpt-4.1",
    nombre: "GPT-4.1",
    proveedor: "openai",
    endpointBase: "https://api.openai.com/v1",
    costoEntradaPor1M: 2.0,
    costoSalidaPor1M: 8.0,
    costoPensamientoPor1M: 8.0,
    contextoMax: 1_000_000,
    salidaMax: 32_768,
    calidadBase: 0.94,
    latenciaBaseMs: 1_100,
    soportaRazonamiento: true,
    soportaHerramientas: true,
    soportaCodigo: true,
    origen: "catalogo-curado",
  },
  {
    id: "deepseek/deepseek-r1",
    nombre: "DeepSeek R1",
    proveedor: "deepseek",
    endpointBase: "https://api.deepseek.com/v1",
    costoEntradaPor1M: 0.55,
    costoSalidaPor1M: 2.19,
    costoPensamientoPor1M: 2.19,
    contextoMax: 128_000,
    salidaMax: 32_000,
    calidadBase: 0.93,
    latenciaBaseMs: 1_350,
    soportaRazonamiento: true,
    soportaHerramientas: true,
    soportaCodigo: true,
    origen: "catalogo-curado",
  },
]);

const PROVEEDORES_LOCALES_PROHIBIDOS_R32 = new Set([
  "ollama",
  "vllm",
  "llama",
  "llamacpp",
  "llama.cpp",
  "lmstudio",
  "lm-studio",
  "local",
  "localai",
  "mlx",
  "gguf",
  "exo",
  "jan",
  "kobold",
  "textgen",
]);

const ETIQUETAS_DNS_LOCALES_PROHIBIDAS_R32 = new Set([
  "localhost",
  "ollama",
  "vllm",
  "llamacpp",
  "lmstudio",
  "localai",
]);

const RE_CONTROL_O_BIDI_R32 = /[\x00-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;

export function validarModeloNubeClienteSinGpu(
  proveedor: string,
  endpointBase: string,
): { readonly permitido: true } | { readonly permitido: false; readonly motivo: string } {
  if (RE_CONTROL_O_BIDI_R32.test(proveedor) || RE_CONTROL_O_BIDI_R32.test(endpointBase)) {
    return { permitido: false, motivo: "Caracteres de control o bidi prohibidos en proveedor o endpoint." };
  }
  const prov = proveedor.trim().toLowerCase();
  if (!prov || PROVEEDORES_LOCALES_PROHIBIDOS_R32.has(prov)) {
    return { permitido: false, motivo: "Proveedor '" + proveedor + "' bloqueado por política sinGpuLocal." };
  }
  const raw = endpointBase.trim();
  if (!raw || raw.includes("?") || raw.includes("#") || raw.includes("\\")) {
    return { permitido: false, motivo: "Endpoint HTTPS con query, fragmento o separador inválido bloqueado." };
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { permitido: false, motivo: "Endpoint HTTPS inválido." };
  }
  if (url.protocol !== "https:") {
    return { permitido: false, motivo: "Solo se permiten endpoints HTTPS nube (sinGpuLocal: true)." };
  }
  if (url.username !== "" || url.password !== "") {
    return { permitido: false, motivo: "Credenciales embebidas en URL prohibidas por política sinGpuLocal." };
  }
  if (url.port !== "" && url.port !== "443") {
    return { permitido: false, motivo: "Puerto :" + url.port + " bloqueado (solo HTTPS 443 permitido)." };
  }
  const host = url.hostname.toLowerCase();
  if (!host || host.endsWith(".")) {
    return { permitido: false, motivo: "Host vacío o con punto final ('trailing dot') bloqueado." };
  }
  const hostSinCorchetes =
    host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
  // Bloquear cualquier literal IPv6 (`[::1]`, `[fd00::1]`, `[fe80::1]`, `[::ffff:127.0.0.1]`, etc.)
  if (hostSinCorchetes.includes(":")) {
    return { permitido: false, motivo: "Literal IPv6 '" + host + "' bloqueado por política sinGpuLocal." };
  }
  // Bloquear literales IPv4 decimales/octales/hexadecimales (exige hostname DNS público válido)
  if (
    /^\d+(?:\.\d+){0,3}$/.test(hostSinCorchetes) ||
    /^0x[0-9a-f]+$/i.test(hostSinCorchetes) ||
    /^(?:0x[0-9a-f]+|0[0-7]+|\d+)(?:\.(?:0x[0-9a-f]+|0[0-7]+|\d+)){1,3}$/i.test(hostSinCorchetes)
  ) {
    return { permitido: false, motivo: "IP literal '" + host + "' bloqueada por política sinGpuLocal." };
  }
  // Exigir al menos un punto (dominio público con TLD) y bloquear sufijos/etiquetas internas
  if (
    !hostSinCorchetes.includes(".") ||
    hostSinCorchetes === "localhost" ||
    hostSinCorchetes.endsWith(".localhost") ||
    hostSinCorchetes.endsWith(".local") ||
    hostSinCorchetes.endsWith(".internal") ||
    hostSinCorchetes.endsWith(".lan") ||
    hostSinCorchetes.endsWith(".home") ||
    hostSinCorchetes.endsWith(".home.arpa") ||
    hostSinCorchetes.endsWith(".nip.io") ||
    hostSinCorchetes.endsWith(".localtest.me") ||
    hostSinCorchetes.endsWith(".sslip.io") ||
    hostSinCorchetes.endsWith(".xip.io")
  ) {
    return { permitido: false, motivo: "Host interno/local '" + host + "' bloqueado por política sinGpuLocal." };
  }
  const etiquetas = hostSinCorchetes.split(".");
  if (etiquetas.some((et) => !et || ETIQUETAS_DNS_LOCALES_PROHIBIDAS_R32.has(et))) {
    return { permitido: false, motivo: "Subdominio local '" + host + "' bloqueado por política sinGpuLocal." };
  }
  return { permitido: true };
}
