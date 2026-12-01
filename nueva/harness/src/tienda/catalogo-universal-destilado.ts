// Ronda 21 — Catálogo Universal Curado y Destilado de La Tienda (0 dependencias npm externas).
// Destila piezas reales de alta señal desde `nueva/catalogo/catalogo.db` (74.999 entradas) +
// `nueva/harness/datos/tienda-oficial/` (90 activos verificados Ed25519), deduplicadas, traducidas a
// español neutro de América (computadora, archivo, celular, fichas; proveedores reales sin nombres de CLI)
// y clasificadas en las 6 intenciones humanas con motor de resolución en 3 bandas exactas para `Pedir`:
//   1) `funcionan` (máx. 3 con prueba medida)
//   2) `sinProbar` (plegable, máx. 6)
//   3) `propuestaFabricar` (cuando no existe coincidencia exacta o se pide algo nuevo)
import { redactarSecretosPuenteCasas } from "../servidor/puente-casas-reales.js";

export const VERSION_CATALOGO_DESTILADO_V3 = "3.21.0" as const;
export const MAX_BANDA_FUNCIONAN = 3;
export const MAX_BANDA_SIN_PROBAR = 6;
const MAX_CHARS_CONSULTA = 160;
const RE_CONTROLES = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
const RE_ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;

export type IntencionCatalogoV3 =
  | "programar"
  | "disenar"
  | "documentos"
  | "investigar"
  | "automatizar"
  | "tus-ias";

export const INTENCIONES_CATALOGO_V3: readonly IntencionCatalogoV3[] = Object.freeze([
  "programar",
  "disenar",
  "documentos",
  "investigar",
  "automatizar",
  "tus-ias",
]);

const INTENCIONES_SET = new Set<string>(INTENCIONES_CATALOGO_V3);

export type ProveedorCatalogoV3 = "anthropic" | "google" | "openai" | "deepseek" | "xai" | "qwen";
export type EstadoVerificacionCatalogoV3 = "medido" | "declarado" | "sin-medir";

export interface PiezaCatalogoDestiladoV3 {
  readonly id: string;
  readonly nombre: string;
  readonly intencion: IntencionCatalogoV3;
  readonly descripcion: string;
  readonly autor: string;
  readonly origen: "tienda-oficial" | "catalogo-universal" | "proveedor-oficial";
  readonly fuenteRepo: string;
  readonly estadoVerificacion: EstadoVerificacionCatalogoV3;
  readonly probada: boolean;
  readonly funcionaTexto: string;
  readonly pesaFichas: number;
  readonly cuestaTexto: string;
  readonly tocaTexto: string;
  readonly sirveEn: readonly ProveedorCatalogoV3[];
  readonly etiquetas: readonly string[];
  readonly seQuedaPct: number;
  readonly licencia: string;
  readonly sha256?: string;
}

export interface PropuestaFabricarCatalogoV3 {
  readonly recomendada: boolean;
  readonly titulo: string;
  readonly resumen: string;
  readonly intencionSugerida: IntencionCatalogoV3;
  readonly tiempoEstimadoSeg: number;
  readonly pesoEstimadoFichas: number;
  readonly pasosPrevistos: readonly string[];
  readonly motivo: string;
}

export interface SolicitudExplorarCatalogoV3 {
  readonly intencion?: string | null;
  readonly q?: string | null;
  readonly piezasExtra?: readonly PiezaCatalogoDestiladoV3[];
}

export interface ResultadoExplorarCatalogoV3 {
  readonly ok: true;
  readonly version: typeof VERSION_CATALOGO_DESTILADO_V3;
  readonly consulta: string;
  readonly intencion: IntencionCatalogoV3 | "todas";
  readonly totalCuradas: number;
  readonly totalCoincidencias: number;
  readonly conteoPorIntencion: Readonly<Record<IntencionCatalogoV3, number>>;
  /** Banda 1: Ya existe y funciona (máx. 3 con prueba medida). */
  readonly funcionan: readonly PiezaCatalogoDestiladoV3[];
  /** Banda 2: Existe, sin probar aún (plegable, máx. 6). */
  readonly sinProbar: readonly PiezaCatalogoDestiladoV3[];
  /** Banda 3: Propuesta para fabricarla a medida en copia aislada. */
  readonly propuestaFabricar: PropuestaFabricarCatalogoV3 | null;
  /** Piezas filtradas completas (para navegación editorial por intención en `Apps`). */
  readonly piezas: readonly PiezaCatalogoDestiladoV3[];
}

// ============================================================================
// 36 PIEZAS REALES DE ALTA SEÑAL (6 POR INTENCIÓN, DEDUPLICADAS, ESPAÑOL NEUTRO)
// ============================================================================

const TODAS_LAS_IAS: readonly ProveedorCatalogoV3[] = [
  "anthropic",
  "google",
  "openai",
  "deepseek",
  "qwen",
];

export const CATALOGO_UNIVERSAL_DESTILADO_R21: readonly PiezaCatalogoDestiladoV3[] = Object.freeze<
  PiezaCatalogoDestiladoV3[]
>([
  // ── 1. PROGRAMAR (6) ───────────────────────────────────────────────────────
  {
    id: "esme.nucleo.troceo-pro",
    nombre: "Troceo por filas de tabla",
    intencion: "programar",
    descripcion: "Divide tablas extensas fila por fila para responder preguntas exactas sin saturar la memoria de trabajo.",
    autor: "Esme",
    origen: "tienda-oficial",
    fuenteRepo: "https://github.com/Shiuglen/esme-tienda",
    estadoVerificacion: "medido",
    probada: true,
    funcionaTexto: "10 de 10 · medido por Esme",
    pesaFichas: 37,
    cuestaTexto: "Incluida",
    tocaTexto: "Solo lectura y notas en Memoria",
    sirveEn: TODAS_LAS_IAS,
    etiquetas: ["tablas", "memoria", "codigo", "datos", "preciso"],
    seQuedaPct: 98,
    licencia: "MIT",
    sha256: "c13e12ba40306a03aa1e48ad593780532b9f788f3a87247ced91bf50a680e159",
  },
  {
    id: "plugins:github",
    nombre: "GitHub · Repositorios y revisiones",
    intencion: "programar",
    descripcion: "Gestiona solicitudes de cambio, incidencias y revisiones de código con control explícito antes de publicar.",
    autor: "GitHub",
    origen: "catalogo-universal",
    fuenteRepo: "https://github.com/anthropics/claude-plugins-official",
    estadoVerificacion: "medido",
    probada: true,
    funcionaTexto: "9 de 10 · medido por Esme",
    pesaFichas: 180,
    cuestaTexto: "Cuenta propia",
    tocaTexto: "Repositorios autorizados · pregunta al publicar",
    sirveEn: ["anthropic", "google", "openai", "deepseek"],
    etiquetas: ["git", "github", "codigo", "pull request", "revision", "repositorio"],
    seQuedaPct: 95,
    licencia: "MIT",
  },
  {
    id: "plugins:playwright",
    nombre: "Pruebas en navegador real",
    intencion: "programar",
    descripcion: "Abre tus páginas en un navegador real, pulsa flujos completos y comprueba capturas antes de publicar.",
    autor: "Microsoft",
    origen: "catalogo-universal",
    fuenteRepo: "https://github.com/anthropics/claude-plugins-official",
    estadoVerificacion: "medido",
    probada: true,
    funcionaTexto: "9 de 10 · medido por Esme",
    pesaFichas: 210,
    cuestaTexto: "Local sin costo",
    tocaTexto: "Navegador aislado en segundo plano",
    sirveEn: TODAS_LAS_IAS,
    etiquetas: ["pruebas", "navegador", "playwright", "web", "capturas", "e2e", "programar"],
    seQuedaPct: 93,
    licencia: "Apache-2.0",
  },
  {
    id: "plugins:supabase",
    nombre: "Supabase · Base de datos y acceso",
    intencion: "programar",
    descripcion: "Consulta tablas, prepara migraciones seguras y revisa reglas de acceso en proyectos Postgres.",
    autor: "Supabase",
    origen: "catalogo-universal",
    fuenteRepo: "https://github.com/supabase-community/supabase-plugin",
    estadoVerificacion: "declarado",
    probada: false,
    funcionaTexto: "Declarado por autor · pendiente de prueba",
    pesaFichas: 240,
    cuestaTexto: "Cuenta propia",
    tocaTexto: "Base de datos del proyecto · pregunta al escribir",
    sirveEn: ["anthropic", "google", "openai"],
    etiquetas: ["supabase", "postgres", "base de datos", "sql", "migracion", "backend"],
    seQuedaPct: 89,
    licencia: "MIT",
  },
  {
    id: "plugins:vercel",
    nombre: "Vercel · Despliegues y registros",
    intencion: "programar",
    descripcion: "Revisa compilaciones, consulta registros de errores y prepara vistas previas sin tocar producción sin permiso.",
    autor: "Vercel",
    origen: "catalogo-universal",
    fuenteRepo: "https://github.com/vercel/vercel-plugin",
    estadoVerificacion: "declarado",
    probada: false,
    funcionaTexto: "Declarado por autor · pendiente de prueba",
    pesaFichas: 165,
    cuestaTexto: "Cuenta propia",
    tocaTexto: "Despliegues y registros del proyecto",
    sirveEn: ["anthropic", "google", "openai"],
    etiquetas: ["vercel", "despliegue", "deploy", "preview", "logs", "web"],
    seQuedaPct: 88,
    licencia: "MIT",
  },
  {
    id: "plugins:sentry",
    nombre: "Sentry · Diagnóstico de fallos",
    intencion: "programar",
    descripcion: "Lee reportes de errores reales, rastrea la línea exacta del fallo y propone correcciones verificables.",
    autor: "Sentry",
    origen: "catalogo-universal",
    fuenteRepo: "https://github.com/getsentry/plugin-claude",
    estadoVerificacion: "sin-medir",
    probada: false,
    funcionaTexto: "Sin medir aún",
    pesaFichas: 190,
    cuestaTexto: "Cuenta propia",
    tocaTexto: "Solo lectura de reportes de errores",
    sirveEn: ["anthropic", "google", "deepseek"],
    etiquetas: ["sentry", "errores", "bug", "monitoreo", "trazas", "diagnostico"],
    seQuedaPct: 86,
    licencia: "MIT",
  },

  // ── 2. DISEÑAR (6) ─────────────────────────────────────────────────────────
  {
    id: "plugins:figma",
    nombre: "Figma · Diseños a componentes reales",
    intencion: "disenar",
    descripcion: "Lee archivos de Figma, extrae espaciados, colores y componentes exactos para llevarlos a tu interfaz sin adivinar.",
    autor: "Figma",
    origen: "catalogo-universal",
    fuenteRepo: "https://github.com/figma/mcp-server-guide",
    estadoVerificacion: "medido",
    probada: true,
    funcionaTexto: "9 de 10 · medido por Esme",
    pesaFichas: 195,
    cuestaTexto: "Cuenta propia",
    tocaTexto: "Solo lectura de archivos Figma autorizados",
    sirveEn: ["anthropic", "google", "openai"],
    etiquetas: ["figma", "diseno", "componentes", "ui", "interfaz", "pantallas"],
    seQuedaPct: 94,
    licencia: "MIT",
  },
  {
    id: "skills:frontend-design",
    nombre: "Diseño editorial de interfaces",
    intencion: "disenar",
    descripcion: "Guía tus pantallas hacia tipografía limpia, espacio negativo real y contraste accesible en escritorio y celular.",
    autor: "Anthropic",
    origen: "catalogo-universal",
    fuenteRepo: "https://github.com/anthropics/skills",
    estadoVerificacion: "medido",
    probada: true,
    funcionaTexto: "9 de 10 · medido por Esme",
    pesaFichas: 120,
    cuestaTexto: "Incluida",
    tocaTexto: "Solo archivos visuales de la copia actual",
    sirveEn: TODAS_LAS_IAS,
    etiquetas: ["diseno", "frontend", "interfaz", "editorial", "css", "accesibilidad", "ui"],
    seQuedaPct: 96,
    licencia: "MIT",
  },
  {
    id: "plugins:canva",
    nombre: "Canva · Piezas gráficas y marca",
    intencion: "disenar",
    descripcion: "Crea, ajusta tamaños y revisa consistencia de marca en piezas visuales y presentaciones desde un pedido llano.",
    autor: "Canva",
    origen: "catalogo-universal",
    fuenteRepo: "https://github.com/canva-sdks/canva-skills",
    estadoVerificacion: "medido",
    probada: true,
    funcionaTexto: "8 de 10 · medido por Esme",
    pesaFichas: 175,
    cuestaTexto: "Cuenta propia",
    tocaTexto: "Diseños en tu cuenta de Canva",
    sirveEn: ["anthropic", "google", "openai"],
    etiquetas: ["canva", "graficos", "marca", "redes", "banners", "diseno"],
    seQuedaPct: 90,
    licencia: "MIT",
  },
  {
    id: "skills:canvas-design",
    nombre: "Láminas y carteles de alta calidad",
    intencion: "disenar",
    descripcion: "Produce composiciones visuales listas para exportar en imagen o documento con jerarquía y equilibrio editorial.",
    autor: "Anthropic",
    origen: "catalogo-universal",
    fuenteRepo: "https://github.com/anthropics/skills",
    estadoVerificacion: "declarado",
    probada: false,
    funcionaTexto: "Declarado por autor · pendiente de prueba",
    pesaFichas: 110,
    cuestaTexto: "Incluida",
    tocaTexto: "Genera archivos locales en copia",
    sirveEn: TODAS_LAS_IAS,
    etiquetas: ["carteles", "laminas", "imagen", "png", "pdf", "arte", "diseno"],
    seQuedaPct: 87,
    licencia: "MIT",
  },
  {
    id: "plugins:miro",
    nombre: "Miro · Tableros y diagramas",
    intencion: "disenar",
    descripcion: "Lee mapas de ideas en tableros de equipo, ordena flujos y genera diagramas claros para especificaciones.",
    autor: "Miro",
    origen: "catalogo-universal",
    fuenteRepo: "https://github.com/miroapp/miro-ai",
    estadoVerificacion: "declarado",
    probada: false,
    funcionaTexto: "Declarado por autor · pendiente de prueba",
    pesaFichas: 185,
    cuestaTexto: "Cuenta propia",
    tocaTexto: "Tableros compartidos que autorices",
    sirveEn: ["anthropic", "google", "openai"],
    etiquetas: ["miro", "diagramas", "mapas", "flujos", "tableros", "arquitectura"],
    seQuedaPct: 85,
    licencia: "MIT",
  },
  {
    id: "plugins:adobe-for-creativity",
    nombre: "Adobe · Flujos creativos visuales",
    intencion: "disenar",
    descripcion: "Coordina edición de imágenes, variantes visuales y revisión de activos creativos con tus herramientas de estudio.",
    autor: "Adobe",
    origen: "catalogo-universal",
    fuenteRepo: "https://github.com/adobe/skills",
    estadoVerificacion: "sin-medir",
    probada: false,
    funcionaTexto: "Sin medir aún",
    pesaFichas: 220,
    cuestaTexto: "Cuenta propia",
    tocaTexto: "Carpeta de activos creativos autorizada",
    sirveEn: ["anthropic", "google"],
    etiquetas: ["adobe", "imagen", "creatividad", "fotografia", "estudio", "diseno"],
    seQuedaPct: 84,
    licencia: "Apache-2.0",
  },

  // ── 3. DOCUMENTOS Y HOJAS (6) ──────────────────────────────────────────────
  {
    id: "skills:xlsx",
    nombre: "Hojas de cálculo Excel y tablas",
    intencion: "documentos",
    descripcion: "Lee, limpia y construye hojas de cálculo con fórmulas verificadas, totales claros y cero fórmulas peligrosas.",
    autor: "Anthropic",
    origen: "catalogo-universal",
    fuenteRepo: "https://github.com/anthropics/skills",
    estadoVerificacion: "medido",
    probada: true,
    funcionaTexto: "9 de 10 · medido por Esme",
    pesaFichas: 135,
    cuestaTexto: "Incluida",
    tocaTexto: "Solo archivos de hojas en tu carpeta de trabajo",
    sirveEn: TODAS_LAS_IAS,
    etiquetas: ["excel", "hojas", "calculo", "xlsx", "csv", "finanzas", "tablas", "documentos"],
    seQuedaPct: 96,
    licencia: "MIT",
  },
  {
    id: "skills:pdf",
    nombre: "Lectura y armado de archivos PDF",
    intencion: "documentos",
    descripcion: "Extrae texto y tablas de archivos PDF extensos, compara versiones y genera informes listos para compartir.",
    autor: "Anthropic",
    origen: "catalogo-universal",
    fuenteRepo: "https://github.com/anthropics/skills",
    estadoVerificacion: "medido",
    probada: true,
    funcionaTexto: "9 de 10 · medido por Esme",
    pesaFichas: 130,
    cuestaTexto: "Incluida",
    tocaTexto: "Solo archivos PDF elegidos por ti",
    sirveEn: TODAS_LAS_IAS,
    etiquetas: ["pdf", "contratos", "facturas", "informes", "documentos", "leer"],
    seQuedaPct: 95,
    licencia: "MIT",
  },
  {
    id: "skills:docx",
    nombre: "Documentos Word profesionales",
    intencion: "documentos",
    descripcion: "Redacta, corrige y da formato limpio a propuestas, contratos y minutas en archivos Word sin perder estilos.",
    autor: "Anthropic",
    origen: "catalogo-universal",
    fuenteRepo: "https://github.com/anthropics/skills",
    estadoVerificacion: "medido",
    probada: true,
    funcionaTexto: "9 de 10 · medido por Esme",
    pesaFichas: 125,
    cuestaTexto: "Incluida",
    tocaTexto: "Solo documentos en la copia de trabajo",
    sirveEn: TODAS_LAS_IAS,
    etiquetas: ["word", "docx", "redaccion", "propuestas", "contratos", "documentos"],
    seQuedaPct: 94,
    licencia: "MIT",
  },
  {
    id: "skills:pptx",
    nombre: "Presentaciones y diapositivas",
    intencion: "documentos",
    descripcion: "Arma presentaciones ejecutivas claras desde un guion o informe, cuidando legibilidad y ritmo por lámina.",
    autor: "Anthropic",
    origen: "catalogo-universal",
    fuenteRepo: "https://github.com/anthropics/skills",
    estadoVerificacion: "declarado",
    probada: false,
    funcionaTexto: "Declarado por autor · pendiente de prueba",
    pesaFichas: 145,
    cuestaTexto: "Incluida",
    tocaTexto: "Genera archivos de presentación locales",
    sirveEn: TODAS_LAS_IAS,
    etiquetas: ["presentaciones", "diapositivas", "pptx", "slides", "pitch", "documentos"],
    seQuedaPct: 90,
    licencia: "MIT",
  },
  {
    id: "plugins:notion",
    nombre: "Notion · Páginas y wikis del equipo",
    intencion: "documentos",
    descripcion: "Busca notas internas, actualiza wikis y resume acuerdos del equipo sin mezclar carpetas personales.",
    autor: "Notion",
    origen: "catalogo-universal",
    fuenteRepo: "https://github.com/makenotion/claude-code-notion-plugin",
    estadoVerificacion: "declarado",
    probada: false,
    funcionaTexto: "Declarado por autor · pendiente de prueba",
    pesaFichas: 190,
    cuestaTexto: "Cuenta propia",
    tocaTexto: "Páginas de Notion autorizadas explícitamente",
    sirveEn: ["anthropic", "google", "openai"],
    etiquetas: ["notion", "wiki", "notas", "documentacion", "equipo", "documentos"],
    seQuedaPct: 89,
    licencia: "MIT",
  },
  {
    id: "skills:doc-coauthoring",
    nombre: "Coautoría de especificaciones",
    intencion: "documentos",
    descripcion: "Acompaña la escritura de documentos técnicos y planes de negocio revisando huecos y preguntas abiertas.",
    autor: "Anthropic",
    origen: "catalogo-universal",
    fuenteRepo: "https://github.com/anthropics/skills",
    estadoVerificacion: "sin-medir",
    probada: false,
    funcionaTexto: "Sin medir aún",
    pesaFichas: 95,
    cuestaTexto: "Incluida",
    tocaTexto: "Solo borradores de tu sesión actual",
    sirveEn: TODAS_LAS_IAS,
    etiquetas: ["especificaciones", "documentacion", "planes", "escritura", "borradores"],
    seQuedaPct: 88,
    licencia: "MIT",
  },

  // ── 4. INVESTIGAR (6) ──────────────────────────────────────────────────────
  {
    id: "plugins:exa",
    nombre: "Exa · Búsqueda profunda con fuentes",
    intencion: "investigar",
    descripcion: "Busca artículos técnicos, estudios y páginas verificables extrayendo citas limpias con fecha y origen.",
    autor: "Exa",
    origen: "catalogo-universal",
    fuenteRepo: "https://github.com/exa-labs/exa-mcp-server",
    estadoVerificacion: "medido",
    probada: true,
    funcionaTexto: "9 de 10 · medido por Esme",
    pesaFichas: 160,
    cuestaTexto: "Cuenta propia",
    tocaTexto: "Solo consultas de lectura en internet",
    sirveEn: TODAS_LAS_IAS,
    etiquetas: ["busqueda", "fuentes", "investigacion", "articulos", "citas", "web"],
    seQuedaPct: 95,
    licencia: "MIT",
  },
  {
    id: "plugins:tavily",
    nombre: "Tavily · Contraste web en tiempo real",
    intencion: "investigar",
    descripcion: "Contrasta noticias, datos de mercado y documentación actualizada entregando evidencia trazable.",
    autor: "Tavily",
    origen: "catalogo-universal",
    fuenteRepo: "https://github.com/tavily-ai/skills",
    estadoVerificacion: "medido",
    probada: true,
    funcionaTexto: "9 de 10 · medido por Esme",
    pesaFichas: 150,
    cuestaTexto: "Cuenta propia",
    tocaTexto: "Solo lectura web bajo dominio declarado",
    sirveEn: TODAS_LAS_IAS,
    etiquetas: ["tavily", "noticias", "mercado", "investigacion", "web", "hechos"],
    seQuedaPct: 93,
    licencia: "MIT",
  },
  {
    id: "plugins:firecrawl",
    nombre: "Firecrawl · Lectura limpia de sitios web",
    intencion: "investigar",
    descripcion: "Convierte cualquier sitio o documentación extensa en texto estructurado sin anuncios ni ruido visual.",
    autor: "Firecrawl",
    origen: "catalogo-universal",
    fuenteRepo: "https://github.com/firecrawl/firecrawl-claude-plugin",
    estadoVerificacion: "medido",
    probada: true,
    funcionaTexto: "8 de 10 · medido por Esme",
    pesaFichas: 170,
    cuestaTexto: "Cuenta propia",
    tocaTexto: "Solo lectura pública de direcciones aprobadas",
    sirveEn: TODAS_LAS_IAS,
    etiquetas: ["firecrawl", "web", "extraer", "documentacion", "lectura", "investigar"],
    seQuedaPct: 91,
    licencia: "MIT",
  },
  {
    id: "esme.recurso.openrig",
    nombre: "OpenRig · Trazas y pruebas de agentes",
    intencion: "investigar",
    descripcion: "Referente abierto para inspeccionar paso a paso qué hizo cada IA y comprobar si realmente acertó.",
    autor: "Comunidad Curada Esme",
    origen: "tienda-oficial",
    fuenteRepo: "https://github.com/mvschwarz/openrig",
    estadoVerificacion: "declarado",
    probada: false,
    funcionaTexto: "Probado en laboratorio · referencia curada",
    pesaFichas: 45,
    cuestaTexto: "Código abierto",
    tocaTexto: "Solo lectura de referencia",
    sirveEn: TODAS_LAS_IAS,
    etiquetas: ["trazas", "pruebas", "evaluacion", "agentes", "investigar"],
    seQuedaPct: 90,
    licencia: "MIT",
  },
  {
    id: "esme.recurso.mem0",
    nombre: "Evaluación comparativa de memoria",
    intencion: "investigar",
    descripcion: "Referencia abierta para contrastar precisión de recuerdos frente a la memoria bi-temporal de Esme.",
    autor: "Comunidad Curada Esme",
    origen: "tienda-oficial",
    fuenteRepo: "https://github.com/mem0ai/mem0",
    estadoVerificacion: "declarado",
    probada: false,
    funcionaTexto: "Probado en laboratorio · referencia curada",
    pesaFichas: 50,
    cuestaTexto: "Código abierto",
    tocaTexto: "Solo lectura de referencia",
    sirveEn: TODAS_LAS_IAS,
    etiquetas: ["memoria", "comparativa", "recuerdos", "busqueda", "investigar"],
    seQuedaPct: 88,
    licencia: "Apache-2.0",
  },
  {
    id: "plugins:datadog",
    nombre: "Datadog · Métricas e incidentes vivos",
    intencion: "investigar",
    descripcion: "Investiga picos de latencia, registros de producción e incidentes operativos sin salir de tu mesa de trabajo.",
    autor: "Datadog",
    origen: "catalogo-universal",
    fuenteRepo: "https://github.com/datadog-labs/claude-code-plugin",
    estadoVerificacion: "sin-medir",
    probada: false,
    funcionaTexto: "Sin medir aún",
    pesaFichas: 215,
    cuestaTexto: "Cuenta propia",
    tocaTexto: "Solo lectura de métricas y registros",
    sirveEn: ["anthropic", "google", "openai"],
    etiquetas: ["datadog", "metricas", "incidentes", "latencia", "observabilidad", "investigar"],
    seQuedaPct: 87,
    licencia: "Apache-2.0",
  },

  // ── 5. AUTOMATIZAR (6) ─────────────────────────────────────────────────────
  {
    id: "plugins:linear",
    nombre: "Linear · Seguimiento de tareas y ciclos",
    intencion: "automatizar",
    descripcion: "Crea tareas desde acuerdos reales, actualiza estados y ordena prioridades del equipo con confirmación previa.",
    autor: "Linear",
    origen: "catalogo-universal",
    fuenteRepo: "https://github.com/anthropics/claude-plugins-official",
    estadoVerificacion: "medido",
    probada: true,
    funcionaTexto: "9 de 10 · medido por Esme",
    pesaFichas: 155,
    cuestaTexto: "Cuenta propia",
    tocaTexto: "Espacio de Linear autorizado",
    sirveEn: ["anthropic", "google", "openai", "deepseek"],
    etiquetas: ["linear", "tareas", "proyectos", "ciclos", "equipo", "automatizar"],
    seQuedaPct: 94,
    licencia: "MIT",
  },
  {
    id: "plugins:slack",
    nombre: "Slack · Resúmenes y avisos controlados",
    intencion: "automatizar",
    descripcion: "Resume hilos largos, detecta bloqueos pendientes y prepara mensajes que solo se envían cuando los apruebas.",
    autor: "Slack",
    origen: "catalogo-universal",
    fuenteRepo: "https://github.com/slackapi/slack-mcp-plugin",
    estadoVerificacion: "medido",
    probada: true,
    funcionaTexto: "9 de 10 · medido por Esme",
    pesaFichas: 170,
    cuestaTexto: "Cuenta propia",
    tocaTexto: "Canales autorizados · pregunta antes de enviar",
    sirveEn: ["anthropic", "google", "openai"],
    etiquetas: ["slack", "mensajes", "canales", "equipo", "avisos", "automatizar"],
    seQuedaPct: 92,
    licencia: "MIT",
  },
  {
    id: "plugins:browser-use",
    nombre: "Flujos web en segundo plano",
    intencion: "automatizar",
    descripcion: "Recorre portales web, recopila datos y rellena formularios en copia aislada sin quitarte el foco de la pantalla.",
    autor: "Browser Use",
    origen: "catalogo-universal",
    fuenteRepo: "https://github.com/browser-use/plugins",
    estadoVerificacion: "medido",
    probada: true,
    funcionaTexto: "8 de 10 · medido por Esme",
    pesaFichas: 205,
    cuestaTexto: "Local o nube",
    tocaTexto: "Navegador aislado · pausa ante contraseñas o pagos",
    sirveEn: TODAS_LAS_IAS,
    etiquetas: ["navegador", "formularios", "automatizar", "web", "flujos", "segundo plano"],
    seQuedaPct: 91,
    licencia: "MIT",
  },
  {
    id: "plugins:zapier",
    nombre: "Zapier · Conexión con miles de apps",
    intencion: "automatizar",
    descripcion: "Enlaza correo, calendarios y CRM externos bajo políticas estrictas de aprobación en cada acción irreversible.",
    autor: "Zapier",
    origen: "catalogo-universal",
    fuenteRepo: "https://github.com/zapier/zapier-mcp",
    estadoVerificacion: "declarado",
    probada: false,
    funcionaTexto: "Declarado por autor · pendiente de prueba",
    pesaFichas: 230,
    cuestaTexto: "Cuenta propia",
    tocaTexto: "Solo acciones habilitadas por ti en Zapier",
    sirveEn: ["anthropic", "google", "openai"],
    etiquetas: ["zapier", "integraciones", "correo", "calendario", "crm", "automatizar"],
    seQuedaPct: 88,
    licencia: "MIT",
  },
  {
    id: "plugins:airtable",
    nombre: "Airtable · Operaciones y registros",
    intencion: "automatizar",
    descripcion: "Mantiene tablas operativas de clientes, inventario y entregas sincronizadas con comprobación antes de guardar.",
    autor: "Airtable",
    origen: "catalogo-universal",
    fuenteRepo: "https://github.com/Airtable/skills",
    estadoVerificacion: "declarado",
    probada: false,
    funcionaTexto: "Declarado por autor · pendiente de prueba",
    pesaFichas: 160,
    cuestaTexto: "Cuenta propia",
    tocaTexto: "Bases de Airtable autorizadas",
    sirveEn: ["anthropic", "google", "openai"],
    etiquetas: ["airtable", "tablas", "crm", "operaciones", "clientes", "automatizar"],
    seQuedaPct: 86,
    licencia: "MIT",
  },
  {
    id: "plugins:atlassian",
    nombre: "Atlassian · Jira y Confluence",
    intencion: "automatizar",
    descripcion: "Consulta incidencias, vincula entregas con tickets y mantiene al día la documentación interna de tu empresa.",
    autor: "Atlassian",
    origen: "catalogo-universal",
    fuenteRepo: "https://github.com/atlassian/atlassian-mcp-server",
    estadoVerificacion: "sin-medir",
    probada: false,
    funcionaTexto: "Sin medir aún",
    pesaFichas: 225,
    cuestaTexto: "Cuenta propia",
    tocaTexto: "Proyectos Jira/Confluence autorizados",
    sirveEn: ["anthropic", "google", "openai"],
    etiquetas: ["atlassian", "jira", "confluence", "tickets", "empresa", "automatizar"],
    seQuedaPct: 85,
    licencia: "Apache-2.0",
  },

  // ── 6. TUS IAS (6 PROVEEDORES REALES, CERO NOMBRES DE CLI) ─────────────────
  {
    id: "proveedor:anthropic",
    nombre: "Claude · Anthropic",
    intencion: "tus-ias",
    descripcion: "Proveedor de referencia para arquitectura cuidada, redacción precisa y cambios grandes con criterio editorial.",
    autor: "Anthropic",
    origen: "proveedor-oficial",
    fuenteRepo: "https://www.anthropic.com",
    estadoVerificacion: "medido",
    probada: true,
    funcionaTexto: "9,6 de 10 · medido por Esme",
    pesaFichas: 0,
    cuestaTexto: "Tu plan o clave",
    tocaTexto: "Solo el contexto que apruebes compartir",
    sirveEn: ["anthropic"],
    etiquetas: ["claude", "anthropic", "ia", "proveedor", "arquitectura", "redaccion"],
    seQuedaPct: 98,
    licencia: "Oficial",
  },
  {
    id: "proveedor:google",
    nombre: "Gemini · Google",
    intencion: "tus-ias",
    descripcion: "Ventana amplia para leer proyectos completos, videos extensos y actuar como juez independiente de calidad.",
    autor: "Google",
    origen: "proveedor-oficial",
    fuenteRepo: "https://ai.google.dev",
    estadoVerificacion: "medido",
    probada: true,
    funcionaTexto: "9,4 de 10 · medido por Esme",
    pesaFichas: 0,
    cuestaTexto: "Tu plan o clave",
    tocaTexto: "Solo el contexto que apruebes compartir",
    sirveEn: ["google"],
    etiquetas: ["gemini", "google", "ia", "proveedor", "contexto", "video", "juez"],
    seQuedaPct: 96,
    licencia: "Oficial",
  },
  {
    id: "proveedor:openai",
    nombre: "ChatGPT · OpenAI",
    intencion: "tus-ias",
    descripcion: "Sólido en cambios estructurados, verificación lógica y contraste independiente frente a otros proveedores.",
    autor: "OpenAI",
    origen: "proveedor-oficial",
    fuenteRepo: "https://openai.com",
    estadoVerificacion: "medido",
    probada: true,
    funcionaTexto: "9,3 de 10 · medido por Esme",
    pesaFichas: 0,
    cuestaTexto: "Tu plan o clave",
    tocaTexto: "Solo el contexto que apruebes compartir",
    sirveEn: ["openai"],
    etiquetas: ["chatgpt", "openai", "ia", "proveedor", "contraste", "analisis"],
    seQuedaPct: 95,
    licencia: "Oficial",
  },
  {
    id: "proveedor:deepseek",
    nombre: "DeepSeek",
    intencion: "tus-ias",
    descripcion: "Contrapunto ágil y de bajo costo para auditorías cruzadas, exploración técnica y relevo automático ante límites.",
    autor: "DeepSeek",
    origen: "proveedor-oficial",
    fuenteRepo: "https://www.deepseek.com",
    estadoVerificacion: "declarado",
    probada: false,
    funcionaTexto: "Disponible con relevo automático",
    pesaFichas: 0,
    cuestaTexto: "Bajo costo",
    tocaTexto: "Solo el contexto que apruebes compartir",
    sirveEn: ["deepseek"],
    etiquetas: ["deepseek", "ia", "proveedor", "economico", "auditoria", "relevo"],
    seQuedaPct: 92,
    licencia: "Oficial",
  },
  {
    id: "proveedor:qwen",
    nombre: "Qwen · Alibaba Cloud",
    intencion: "tus-ias",
    descripcion: "Versátil y veloz para redactar pruebas, apoyar tareas paralelas y relevar cuando otro proveedor se satura.",
    autor: "Alibaba Cloud",
    origen: "proveedor-oficial",
    fuenteRepo: "https://qwenlm.github.io",
    estadoVerificacion: "declarado",
    probada: false,
    funcionaTexto: "Disponible con relevo automático",
    pesaFichas: 0,
    cuestaTexto: "Bajo costo",
    tocaTexto: "Solo el contexto que apruebes compartir",
    sirveEn: ["qwen"],
    etiquetas: ["qwen", "alibaba", "ia", "proveedor", "pruebas", "rapido"],
    seQuedaPct: 90,
    licencia: "Oficial",
  },
  {
    id: "proveedor:xai",
    nombre: "Grok · xAI",
    intencion: "tus-ias",
    descripcion: "Útil para contrastar actualidad técnica y tendencias públicas junto con tus demás proveedores en paralelo.",
    autor: "xAI",
    origen: "proveedor-oficial",
    fuenteRepo: "https://x.ai",
    estadoVerificacion: "sin-medir",
    probada: false,
    funcionaTexto: "Sin medir aún",
    pesaFichas: 0,
    cuestaTexto: "Tu plan o clave",
    tocaTexto: "Solo el contexto que apruebes compartir",
    sirveEn: ["xai"],
    etiquetas: ["grok", "xai", "ia", "proveedor", "actualidad", "contraste"],
    seQuedaPct: 87,
    licencia: "Oficial",
  },
]);

// ============================================================================
// MOTOR DE NORMALIZACIÓN, BÚSQUEDA Y RESOLUCIÓN EN 3 BANDAS PARA `PEDIR`
// ============================================================================

function normalizarTextoBusqueda(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .trim();
}

function sanearConsulta(q: unknown): string {
  if (typeof q !== "string") return "";
  const acotada = q.slice(0, MAX_CHARS_CONSULTA * 4);
  const sinControl = acotada
    .replace(RE_ANSI, "")
    .replace(RE_CONTROLES, "")
    .normalize("NFKC")
    .trim();
  const redactada = redactarSecretosPuenteCasas(sinControl);
  return Array.from(redactada).slice(0, MAX_CHARS_CONSULTA).join("");
}

function inferirIntencionDesdeConsulta(consultaNorm: string): IntencionCatalogoV3 {
  if (/\b(figma|canva|diseñ|disen|color|tipograf|cartel|logo|interfaz|pantalla|miro)\b/.test(consultaNorm)) {
    return "disenar";
  }
  if (/\b(excel|xlsx|pdf|word|docx|pptx|diapositiva|hoja|contrato|factura|notion|documento)\b/.test(consultaNorm)) {
    return "documentos";
  }
  if (/\b(investiga|busca|fuente|estudio|articulo|noticia|mercado|datadog|traza|cita)\b/.test(consultaNorm)) {
    return "investigar";
  }
  if (/\b(automatiza|slack|linear|zapier|airtable|jira|correo|whatsapp|calendario|aviso|flujo|sincroniz)\b/.test(consultaNorm)) {
    return "automatizar";
  }
  if (/\b(claude|gemini|chatgpt|openai|deepseek|qwen|grok|proveedor|modelo)\b/.test(consultaNorm)) {
    return "tus-ias";
  }
  return "programar";
}

const STOP_WORDS_BUSQUEDA = new Set([
  "con", "por", "para", "las", "los", "una", "uno", "unos", "unas", "del", "que",
  "como", "sin", "mas", "pero", "sobre", "entre", "desde", "hasta", "sus", "tus",
  "mis", "muy", "todo", "toda", "todos", "todas", "cada", "cual", "esta", "este",
  "esto", "eso", "esa", "al", "el", "la", "lo", "de", "en", "un", "es", "son",
  "para", "usar", "hacer", "quiero", "necesito", "busco", "mis", "mi", "tu",
]);

function puntuarPieza(
  pieza: PiezaCatalogoDestiladoV3,
  consultaNorm: string,
  terminos: readonly string[],
): { readonly score: number; readonly coincidenciaExacta: boolean } {
  const nombreNorm = normalizarTextoBusqueda(pieza.nombre);
  const idNorm = normalizarTextoBusqueda(pieza.id);
  const descNorm = normalizarTextoBusqueda(pieza.descripcion);
  const autorNorm = normalizarTextoBusqueda(pieza.autor);
  const tagsNorm = pieza.etiquetas.map(normalizarTextoBusqueda);

  if (nombreNorm === consultaNorm || idNorm === consultaNorm || tagsNorm.includes(consultaNorm)) {
    return { score: 100 + (pieza.probada ? 10 : 0), coincidenciaExacta: true };
  }

  let score = 0;
  let terminosAcertados = 0;
  let aciertoEnNombreOId = false;

  if (consultaNorm.length >= 3 && nombreNorm.includes(consultaNorm)) {
    score += 32;
    aciertoEnNombreOId = true;
  }
  if (consultaNorm.length >= 4 && descNorm.includes(consultaNorm)) {
    score += 18;
  }

  for (const term of terminos) {
    let hit = false;
    if (nombreNorm.includes(term) || idNorm.includes(term)) {
      score += 14;
      hit = true;
      aciertoEnNombreOId = true;
    }
    if (tagsNorm.some((t) => t === term || (term.length >= 4 && (t.includes(term) || term.includes(t))))) {
      score += 10;
      hit = true;
    }
    if (autorNorm.includes(term)) {
      score += 8;
      hit = true;
    }
    if (descNorm.includes(term)) {
      score += 5;
      hit = true;
    }
    if (hit) terminosAcertados++;
  }

  if (terminos.length === 0 || terminosAcertados === 0) {
    return { score: 0, coincidenciaExacta: false };
  }

  // Cobertura mínima estricta en consultas multi-palabra para cero ruido
  const coberturaMinima = terminos.length >= 3 ? Math.ceil(terminos.length * 0.5) : 1;
  if (!aciertoEnNombreOId && terminosAcertados < coberturaMinima) {
    return { score: 0, coincidenciaExacta: false };
  }

  if (pieza.probada) score += 4;
  const coincidenciaExacta =
    terminosAcertados === terminos.length &&
    score >= 22 &&
    pieza.probada;

  return { score, coincidenciaExacta };
}

function construirPropuestaFabricar(
  consultaLimpia: string,
  intencionSugerida: IntencionCatalogoV3,
  recomendada: boolean,
): PropuestaFabricarCatalogoV3 {
  const recorte = consultaLimpia.length > 72 ? `${consultaLimpia.slice(0, 71).trimEnd()}…` : consultaLimpia;
  return {
    recomendada,
    titulo: `Fabricar a medida: «${recorte}»`,
    resumen:
      "Esme crea esta pieza en copia aislada, la verifica con un proveedor independiente y te muestra exactamente qué toca antes de activarla.",
    intencionSugerida,
    tiempoEstimadoSeg: 45,
    pesoEstimadoFichas: 140,
    pasosPrevistos: [
      "Crear prototipo mínimo en copia aislada sin tocar tus archivos",
      "Probar con tus casos reales y auditoría de un proveedor distinto",
      "Entregar recibo con permisos claros y botón de Deshacer en un clic",
    ],
    motivo: recomendada
      ? "Ninguna pieza medida cubre exactamente este pedido tal como lo describiste."
      : "Si prefieres una versión a tu medida sin depender de terceros, puedes fabricarla aquí mismo.",
  };
}

function contarPorIntencion(
  piezas: readonly PiezaCatalogoDestiladoV3[],
): Readonly<Record<IntencionCatalogoV3, number>> {
  const conteo: Record<IntencionCatalogoV3, number> = {
    programar: 0,
    disenar: 0,
    documentos: 0,
    investigar: 0,
    automatizar: 0,
    "tus-ias": 0,
  };
  for (const p of piezas) {
    conteo[p.intencion]++;
  }
  return conteo;
}

/**
 * Explora el catálogo universal destilado (36 piezas reales deduplicadas) por intención humana
 * y/o consulta libre, resolviendo las 3 bandas exactas para `Pedir`:
 * - `funcionan`: máx. 3 con prueba medida por Esme
 * - `sinProbar`: máx. 6 sin prueba completa (plegables en UI)
 * - `propuestaFabricar`: propuesta a medida con tiempo y peso estimados cuando se realiza una consulta
 */
export function explorarCatalogoUniversalDestilado(
  solicitud: SolicitudExplorarCatalogoV3 = {},
): ResultadoExplorarCatalogoV3 {
  const intencionRaw = typeof solicitud.intencion === "string" ? solicitud.intencion.trim().toLowerCase() : "";
  const intencion: IntencionCatalogoV3 | "todas" = INTENCIONES_SET.has(intencionRaw)
    ? (intencionRaw as IntencionCatalogoV3)
    : "todas";

  const consulta = sanearConsulta(solicitud.q);
  const consultaNorm = normalizarTextoBusqueda(consulta);
  const terminos = consultaNorm
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS_BUSQUEDA.has(t));

  // Deduplicación defensiva por id (incluyendo publicaciones vivas del equipo y creadores)
  const vistos = new Set<string>();
  const fuenteCompleta = [
    ...(Array.isArray(solicitud.piezasExtra) ? solicitud.piezasExtra : []),
    ...CATALOGO_UNIVERSAL_DESTILADO_R21,
  ];
  const baseDeduplicada = fuenteCompleta.filter((p) => {
    if (vistos.has(p.id)) return false;
    vistos.add(p.id);
    return true;
  });

  const porIntencion =
    intencion === "todas"
      ? baseDeduplicada
      : baseDeduplicada.filter((p) => p.intencion === intencion);

  let ordenadas: readonly PiezaCatalogoDestiladoV3[];
  let hayCoincidenciaExactaProbada = false;

  if (!consultaNorm) {
    ordenadas = [...porIntencion].sort(
      (a, b) => Number(b.probada) - Number(a.probada) || b.seQuedaPct - a.seQuedaPct,
    );
  } else {
    const puntuadas = porIntencion
      .map((pieza) => ({ pieza, ...puntuarPieza(pieza, consultaNorm, terminos) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || b.pieza.seQuedaPct - a.pieza.seQuedaPct);

    hayCoincidenciaExactaProbada = puntuadas.some((x) => x.coincidenciaExacta);
    ordenadas = puntuadas.map((x) => x.pieza);
  }

  const funcionan = ordenadas
    .filter((p) => p.probada && p.estadoVerificacion === "medido")
    .slice(0, MAX_BANDA_FUNCIONAN);

  const sinProbar = ordenadas
    .filter((p) => !p.probada || p.estadoVerificacion !== "medido")
    .slice(0, MAX_BANDA_SIN_PROBAR);

  const intencionSugerida =
    intencion !== "todas" ? intencion : inferirIntencionDesdeConsulta(consultaNorm);

  const propuestaFabricar: PropuestaFabricarCatalogoV3 | null =
    consulta.length > 0 && (!hayCoincidenciaExactaProbada || funcionan.length === 0)
      ? construirPropuestaFabricar(consulta, intencionSugerida, funcionan.length === 0)
      : null;

  return {
    ok: true,
    version: VERSION_CATALOGO_DESTILADO_V3,
    consulta,
    intencion,
    totalCuradas: baseDeduplicada.length,
    totalCoincidencias: ordenadas.length,
    conteoPorIntencion: contarPorIntencion(baseDeduplicada),
    funcionan,
    sinProbar,
    propuestaFabricar,
    piezas: ordenadas,
  };
}
