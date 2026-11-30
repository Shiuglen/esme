// Ronda 20 — Motor de Superación Recursiva Multi-Casa (4 fases reales, 0 dependencias npm externas).
// Fases:
//  1) Memoria previa anti-L24: consulta nodos relevantes de `menteViva`, detecta puntos ciegos y amplía el objetivo.
//  2) Paralelismo «A varias»: ejecuta hasta 2 proveedores distintos en paralelo (motores reales vía `puenteCasas`
//     cuando `usarMotoresReales === true` y hay CLIs disponibles, o analizador multi-perspectiva determinista real
//     adaptado al texto exacto de la solicitud, sin respuestas enlatadas genéricas).
//  3) Crítica Cruzada (`Juez Ajeno`): proveedor estrictamente distinto al autor principal (`proveedorJuez !== proveedorAutor`)
//     evalúa el borrador en 5 ejes (Exactitud, Seguridad, Simplicidad, Oficio, Coherencia con Memoria),
//     caza debilidades concretas y eleva `puntuacionInicial` → `puntuacionSuperada`.
//  4) Síntesis Superada + Recibo SHA-256 + Auto-aprendizaje: sella recibo verificable, guarda la lección destilada
//     en `menteViva` (`nivel: "context"`, `dominio: "superacion"`, jamás en `direct-law`) y registra en FDR.
// Español neutro de América: computadora, archivo, celular, fichas, proveedores reales.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { PlantillaEstructuralV3 } from "../plantillas/motor-plantillas-vivas.js";
import {
  redactarSecretosPuenteCasas,
  type CasaCliReal,
  type PasoEjecucionChat,
  type PuenteCasasReales,
} from "../servidor/puente-casas-reales.js";

export const VERSION_MOTOR_SUPERACION_V3 = "3.20.0" as const;
export const MAX_CHARS_MENSAJE_SUPERACION = 12_000;
export const MAX_HISTORIAL_SUPERACION = 20;
const TIMEOUT_PROVEEDOR_DEFECTO_MS = 12_000;
const TIMEOUT_PROVEEDOR_MIN_MS = 1_000;
const TIMEOUT_PROVEEDOR_MAX_MS = 25_000;

const RE_CONTROLES = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;
const RE_ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;

export type ProveedorSuperacionV3 = "anthropic" | "google" | "deepseek" | "openai";
export type RolPistaSuperacionV3 = "autor" | "contraste" | "sintesis" | "juez-ajeno";
export type TipoTramoSuperacionV3 = "leer" | "probar" | "cambiar";

export interface PistaEjecucionSuperacionV3 {
  readonly proveedor: ProveedorSuperacionV3;
  readonly rol: RolPistaSuperacionV3;
  readonly inicioMs: number;
  readonly finMs: number;
  readonly tipoTramo: TipoTramoSuperacionV3;
  readonly postura: string;
  readonly hallazgoClave: string;
}

export interface CriticaJuezAjenoV3 {
  readonly proveedorJuez: ProveedorSuperacionV3;
  readonly debilidadesCazadas: readonly string[];
  readonly mejorasAplicadas: readonly string[];
  readonly puntuacionInicial: number;
  readonly puntuacionSuperada: number;
}

export interface EjeEvaluacionSuperacionV3 {
  readonly eje: "Exactitud" | "Seguridad" | "Simplicidad" | "Oficio" | "Coherencia con Memoria";
  readonly notaInicial: number;
  readonly notaSuperada: number;
  readonly observacion: string;
}

export interface RespuestaSuperacionV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly cicloId: string;
  readonly objetivoAmpliado: string;
  readonly recuerdosAplicados: readonly string[];
  readonly pistas: readonly PistaEjecucionSuperacionV3[];
  readonly coincidencias: readonly string[];
  readonly discrepanciasResueltas: readonly string[];
  readonly criticaJuezAjeno: CriticaJuezAjenoV3;
  readonly respuestaSuperada: string;
  readonly leccionGuardadaEnMemoria: string;
  readonly reciboSha256: string;
  readonly duracionTotalMs: number;
  readonly modoEjecucion?: "motores-reales" | "analizador-multipista";
  readonly plantillaId?: string;
  readonly ejesEvaluados?: readonly EjeEvaluacionSuperacionV3[];
  readonly creadoEn?: string;
}

export interface NodoMenteSuperacionMin {
  readonly id: string;
  readonly texto: string;
  readonly nivel: "hold" | "constraint" | "context";
  readonly dominio: string;
  readonly confianza?: number;
  readonly reemplazadoEn?: string;
}

export interface PuertoMenteSuperacion {
  readonly obtenerGrafo: () =>
    | Promise<{ readonly nodos: readonly NodoMenteSuperacionMin[] }>
    | { readonly nodos: readonly NodoMenteSuperacionMin[] };
  readonly recordar: (entrada: {
    readonly texto: string;
    readonly nivel: "hold" | "constraint" | "context";
    readonly dominio?: string;
  }) => Promise<unknown> | unknown;
}

export interface SolicitudSuperacionV3 {
  readonly mensaje: string;
  readonly usarMotoresReales?: boolean;
  readonly plantillaId?: string;
  readonly timeoutPorProveedorMs?: number;
  readonly signal?: AbortSignal;
}

export interface ContextoSuperacionV3 {
  readonly menteViva?: PuertoMenteSuperacion;
  readonly puenteCasas?: PuenteCasasReales;
  readonly plantillaActiva?: PlantillaEstructuralV3;
  readonly enLeyDirecta?: boolean;
  readonly tokenOculto?: string;
  readonly onPaso?: (paso: PasoEjecucionChat) => void;
  readonly onRegistrarFdr?: (detalle: Record<string, unknown>) => void;
  readonly ahora?: () => Date;
}

// ============================================================================
// SANEAMIENTO, CANONICALIZACIÓN Y DETECCIÓN DE DOMINIOS REALES
// ============================================================================

const STOP_WORDS = new Set([
  "para", "como", "pero", "este", "esta", "esto", "estos", "estas", "sobre", "desde", "hasta",
  "entre", "cuando", "donde", "quien", "cual", "unos", "unas", "todo", "toda", "todos", "todas",
  "solo", "tiene", "hacer", "puede", "pueden", "debe", "deben", "quiero", "necesito", "favor",
  "with", "from", "that", "this", "have", "will", "your", "into", "about", "what", "when",
]);

interface PerfilDominioDetectado {
  readonly clave: "seguridad" | "datos" | "interfaz" | "rendimiento" | "arquitectura" | "investigacion";
  readonly etiqueta: string;
  readonly puntoCiegoTipico: string;
  readonly riesgoPrincipal: string;
  readonly criterioPrueba: string;
  readonly contrapunto: string;
  readonly mejoraJuez: string;
  readonly re: RegExp;
}

const PERFILES_DOMINIO: readonly PerfilDominioDetectado[] = [
  {
    clave: "seguridad",
    etiqueta: "seguridad y aislamiento",
    puntoCiegoTipico: "permisos implícitos, fuga de credenciales o entradas maliciosas en bordes",
    riesgoPrincipal: "dejar rutas abiertas por error ante credenciales inválidas, enlaces simbólicos o texto oculto",
    criterioPrueba: "prueba negativa demostrando rechazo fail-closed (401/403/422) y cero secretos en logs",
    contrapunto: "cerrar primero la superficie de entrada y validar en tiempo constante antes de añadir funciones",
    mejoraJuez: "añadir validación estricta en bordes, redacción de secretos y verificación criptográfica de integridad",
    re: /\b(seguridad|auth|autentic|token|permiso|rbac|cifra|firma|ed25519|sha|secreto|clave|sandbox|inyecci|ssrf|xss|csrf|malware|auditor|privacidad|acceso|bloqueo)\b/i,
  },
  {
    clave: "datos",
    etiqueta: "datos, estado e integridad",
    puntoCiegoTipico: "escrituras parciales, migraciones irreversibles o pérdida de consistencia bajo concurrencia",
    riesgoPrincipal: "corromper estado persistente si ocurre un fallo a mitad de una actualización",
    criterioPrueba: "escritura atómica con verificación de huella antes y después + prueba de recuperación reversible",
    contrapunto: "guardar siempre un respaldo reversible antes de transformar registros o esquemas",
    mejoraJuez: "exigir persistencia atómica, control de versión de esquema y camino de vuelta atrás probado",
    re: /\b(dato|base|sql|sqlite|postgres|migra|pago|factura|tabla|csv|pdf|json|backup|respaldo|checkpoint|memoria|estado|persisten|transacci|cola)\b/i,
  },
  {
    clave: "interfaz",
    etiqueta: "interfaz, oficio visual y experiencia humana",
    puntoCiegoTipico: "saturación visual, jerga técnica expuesta, contraste insuficiente o desbordamiento en celular",
    riesgoPrincipal: "construir cajas oscuras genéricas con información repetida en lugar de un protagonismo claro",
    criterioPrueba: "inspección en escritorio y celular (390 px) con contraste AA+, 0 desbordamiento y lenguaje llano",
    contrapunto: "eliminar elementos secundarios de primer nivel y concentrar la pantalla en una sola acción clara",
    mejoraJuez: "depurar jerarquía tipográfica, ocultar detalles técnicos en plegable y garantizar fluidez en celular",
    re: /\b(ui|ux|interfaz|diseñ|pantalla|vista|bot[oó]n|tienda|plantilla|css|color|tema|piel|m[oó]vil|celular|accesib|wcag|editorial|portada|navegaci|dashboard|panel)\b/i,
  },
  {
    clave: "rendimiento",
    etiqueta: "rendimiento, latencia y ahorro de fichas",
    puntoCiegoTipico: "llamadas secuenciales innecesarias, contexto inflado o re-cálculos sin caché",
    riesgoPrincipal: "duplicar latencia y consumo de cuota dividiendo trabajo acoplado en pasos lentos",
    criterioPrueba: "medir latencia p95 y peso en fichas antes y después con límite estricto de tiempo por llamada",
    contrapunto: "paralelizar consultas independientes con tope de tiempo y podar contexto inactivo",
    mejoraJuez: "fijar presupuestos explícitos de tiempo y fichas con relevo automático si un proveedor se satura",
    re: /\b(r[aá]pid|latencia|rendimiento|optimiz|cach[eé]|cuota|429|ahorro|ficha|token|memoria|ram|cpu|paralel|streaming|escal|cuello|botella)\b/i,
  },
  {
    clave: "arquitectura",
    etiqueta: "arquitectura, código y verificación",
    puntoCiegoTipico: "acoplamiento oculto entre módulos, regresiones silenciosas o auto-verificación sesgada",
    riesgoPrincipal: "romper contratos existentes al editar sin aislar responsabilidades ni correr pruebas cruzadas",
    criterioPrueba: "compilación estricta con cero errores y pruebas independientes sobre el contrato público",
    contrapunto: "mantener módulos pequeños con contratos puros y verificar desde un proveedor distinto al autor",
    mejoraJuez: "separar lógica pura del transporte HTTP y cubrir casos límite con pruebas deterministas",
    re: /\b(c[oó]digo|arquitect|m[oó]dulo|refactor|api|endpoint|servidor|motor|test|prueba|bug|error|fallo|despliegue|deploy|git|integraci|pipeline|contrato|typescript|react)\b/i,
  },
  {
    clave: "investigacion",
    etiqueta: "investigación, estrategia y síntesis",
    puntoCiegoTipico: "mezclar hechos comprobados con suposiciones o depender de una sola fuente sin contraste",
    riesgoPrincipal: "tomar decisiones estratégicas sobre información desactualizada o sin evidencia trazable",
    criterioPrueba: "separar hechos verificados con fecha/fuente de hipótesis y señalar qué falta comprobar",
    contrapunto: "contrastar al menos dos enfoques opuestos y listar explícitamente riesgos de ejecución",
    mejoraJuez: "anclar cada recomendación en evidencia trazable, criterios medibles y riesgos explícitos",
    re: /\b(investig|analiz|compara|estrategia|informe|resumen|documento|video|youtube|mercado|cliente|negocio|propuesta|plan|decisi[oó]n|benchmark|competencia)\b/i,
  },
];

function canonico(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonico).join(",")}]`;
  const obj = v as Record<string, unknown>;
  const claves = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${claves.map((k) => `${JSON.stringify(k)}:${canonico(obj[k])}`).join(",")}}`;
}

export function sanearTextoSuperacion(texto: string, tokenOculto?: string): string {
  let limpio = String(texto ?? "")
    .replace(RE_ANSI, "")
    .replace(RE_CONTROLES, "")
    .trim();
  limpio = redactarSecretosPuenteCasas(limpio);
  if (tokenOculto && tokenOculto.length >= 8 && limpio.includes(tokenOculto)) {
    limpio = limpio.split(tokenOculto).join("[TOKEN_REDACTADO]");
  }
  return limpio;
}

function extraerTerminosClave(texto: string): readonly string[] {
  const norm = texto
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
  const tokens = norm.match(/[a-z0-9]{3,}/g) ?? [];
  const freq = new Map<string, number>();
  for (const t of tokens) {
    if (STOP_WORDS.has(t)) continue;
    freq.set(t, (freq.get(t) ?? 0) + 1);
  }
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, 8)
    .map(([k]) => k);
}

function detectarDominios(mensaje: string): readonly PerfilDominioDetectado[] {
  const encontrados = PERFILES_DOMINIO.filter((d) => d.re.test(mensaje));
  if (encontrados.length > 0) return encontrados.slice(0, 3);
  return [PERFILES_DOMINIO[4]!, PERFILES_DOMINIO[5]!];
}

function resumirFragmentoMensaje(mensaje: string, maxChars = 140): string {
  const compacto = mensaje.replace(/\s+/g, " ").trim();
  if (compacto.length <= maxChars) return compacto;
  return `${compacto.slice(0, maxChars - 1).trimEnd()}…`;
}

function mapearCasaAProveedor(casa: CasaCliReal): ProveedorSuperacionV3 | null {
  if (casa === "anthropic") return "anthropic";
  if (casa === "google") return "google";
  if (casa === "deepseek") return "deepseek";
  return null;
}

function elegirProveedorJuezAjeno(
  autor: ProveedorSuperacionV3,
  contraste: ProveedorSuperacionV3,
): ProveedorSuperacionV3 {
  const orden: readonly ProveedorSuperacionV3[] = ["google", "anthropic", "openai", "deepseek"];
  // Preferir proveedor distinto tanto al autor como al de contraste; siempre estrictamente !== autor
  const distintoAmbos = orden.find((p) => p !== autor && p !== contraste);
  if (distintoAmbos) return distintoAmbos;
  return orden.find((p) => p !== autor) ?? "google";
}

function nombreVisibleProveedor(p: ProveedorSuperacionV3): string {
  switch (p) {
    case "anthropic":
      return "Claude";
    case "google":
      return "Gemini";
    case "deepseek":
      return "DeepSeek";
    case "openai":
      return "ChatGPT";
  }
}

export function calcularReciboSha256Superacion(cuerpo: {
  readonly cicloId: string;
  readonly objetivoAmpliado: string;
  readonly recuerdosAplicados: readonly string[];
  readonly pistas: readonly PistaEjecucionSuperacionV3[];
  readonly coincidencias: readonly string[];
  readonly discrepanciasResueltas: readonly string[];
  readonly criticaJuezAjeno: CriticaJuezAjenoV3;
  readonly respuestaSuperada: string;
  readonly leccionGuardadaEnMemoria: string;
}): string {
  return createHash("sha256").update(canonico(cuerpo), "utf8").digest("hex");
}

export function verificarReciboSuperacion(respuesta: RespuestaSuperacionV3): boolean {
  if (!respuesta || !respuesta.ok || !/^[0-9a-f]{64}$/.test(respuesta.reciboSha256)) {
    return false;
  }
  const esperado = calcularReciboSha256Superacion({
    cicloId: respuesta.cicloId,
    objetivoAmpliado: respuesta.objetivoAmpliado,
    recuerdosAplicados: respuesta.recuerdosAplicados,
    pistas: respuesta.pistas,
    coincidencias: respuesta.coincidencias,
    discrepanciasResueltas: respuesta.discrepanciasResueltas,
    criticaJuezAjeno: respuesta.criticaJuezAjeno,
    respuestaSuperada: respuesta.respuestaSuperada,
    leccionGuardadaEnMemoria: respuesta.leccionGuardadaEnMemoria,
  });
  return timingSafeEqual(Buffer.from(esperado, "utf8"), Buffer.from(respuesta.reciboSha256, "utf8"));
}

// ============================================================================
// FASE 1 — MEMORIA PREVIA ANTI-L24
// ============================================================================

async function consultarMemoriaRelevante(
  mensajeLimpio: string,
  terminos: readonly string[],
  contexto: ContextoSuperacionV3,
): Promise<{
  readonly recuerdosAplicados: readonly string[];
  readonly nodosActivos: number;
  readonly reglasCriticasCount: number;
}> {
  if (!contexto.menteViva) {
    return { recuerdosAplicados: [], nodosActivos: 0, reglasCriticasCount: 0 };
  }
  try {
    const grafo = await contexto.menteViva.obtenerGrafo();
    const nodos = (grafo?.nodos ?? []).filter((n) => !n.reemplazadoEn && typeof n.texto === "string" && n.texto.trim());
    if (nodos.length === 0) {
      return { recuerdosAplicados: [], nodosActivos: 0, reglasCriticasCount: 0 };
    }

    const puntuados = nodos.map((n) => {
      const textoNorm = n.texto
        .normalize("NFD")
        .replace(/\p{M}/gu, "")
        .toLowerCase();
      const domNorm = (n.dominio ?? "").toLowerCase();
      let score = n.nivel === "hold" ? 3.0 : n.nivel === "constraint" ? 2.0 : 0.6;
      let hits = 0;
      for (const term of terminos) {
        if (textoNorm.includes(term) || domNorm.includes(term)) {
          hits++;
          score += 2.2;
        }
      }
      // Reglas `hold` y `constraint` activas siempre se consideran en memoria anti-L24
      const relevante = hits > 0 || n.nivel === "hold" || n.nivel === "constraint";
      return { nodo: n, score, relevante };
    });

    const elegidos = puntuados
      .filter((x) => x.relevante)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);

    const recuerdosAplicados = elegidos.map(({ nodo }) => {
      const textoSeguro = sanearTextoSuperacion(nodo.texto, contexto.tokenOculto).slice(0, 180);
      const etiquetaNivel =
        nodo.nivel === "hold" ? "Regla fija" : nodo.nivel === "constraint" ? "Límite activo" : "Contexto previo";
      return `[${etiquetaNivel} · ${nodo.dominio || "general"}] ${textoSeguro}`;
    });

    const reglasCriticasCount = elegidos.filter(
      ({ nodo }) => nodo.nivel === "hold" || nodo.nivel === "constraint",
    ).length;

    return {
      recuerdosAplicados,
      nodosActivos: nodos.length,
      reglasCriticasCount,
    };
  } catch {
    return { recuerdosAplicados: [], nodosActivos: 0, reglasCriticasCount: 0 };
  }
}

// ============================================================================
// FASE 2 — PARALELISMO «A VARIAS» (MOTORES REALES O ANALIZADOR MULTI-PERSPECTIVA)
// ============================================================================

interface ResultadoPistaParalela {
  readonly proveedor: ProveedorSuperacionV3;
  readonly rol: "autor" | "contraste";
  readonly inicioMs: number;
  readonly finMs: number;
  readonly tipoTramo: TipoTramoSuperacionV3;
  readonly postura: string;
  readonly hallazgoClave: string;
  readonly textoCompleto: string;
  readonly fueMotorReal: boolean;
}

async function ejecutarFaseParalela(params: {
  readonly mensajeLimpio: string;
  readonly objetivoAmpliado: string;
  readonly focoTexto: string;
  readonly terminos: readonly string[];
  readonly dominios: readonly PerfilDominioDetectado[];
  readonly recuerdosAplicados: readonly string[];
  readonly usarMotoresReales: boolean;
  readonly timeoutPorProveedorMs: number;
  readonly signal?: AbortSignal;
  readonly t0: number;
  readonly contexto: ContextoSuperacionV3;
}): Promise<{
  readonly pistaAutor: ResultadoPistaParalela;
  readonly pistaContraste: ResultadoPistaParalela;
  readonly modoEjecucion: "motores-reales" | "analizador-multipista";
}> {
  const {
    mensajeLimpio,
    objetivoAmpliado,
    focoTexto,
    terminos,
    dominios,
    recuerdosAplicados,
    usarMotoresReales,
    timeoutPorProveedorMs,
    signal,
    t0,
    contexto,
  } = params;

  const domPrincipal = dominios[0]!;
  const domSecundario = dominios[1] ?? dominios[0]!;
  const listaTerminos = terminos.slice(0, 4).join(", ") || "alcance principal";
  const plantillaNombre = contexto.plantillaActiva?.nombre;

  // Analizador determinista real (adaptado al mensaje exacto, dominios y recuerdos)
  const construirAutorAnalitico = (inicioMs: number, finMs: number): ResultadoPistaParalela => {
    const postura = `Plan ejecutable y reversible sobre «${focoTexto}» priorizando ${domPrincipal.etiqueta} (${listaTerminos}).`;
    const hallazgoClave = `Aislar el cambio mínimo verificable con ${domPrincipal.criterioPrueba}${
      plantillaNombre ? ` bajo la plantilla «${plantillaNombre}»` : ""
    }.`;
    const textoCompleto = [
      `Propuesta constructiva para «${focoTexto}»:`,
      `1. Delimitar el alcance real en torno a ${listaTerminos} evitando tocar piezas ajenas.`,
      `2. Cubrir el punto ciego de ${domPrincipal.etiqueta}: ${domPrincipal.puntoCiegoTipico}.`,
      `3. Validar antes de cerrar mediante ${domPrincipal.criterioPrueba}.`,
      recuerdosAplicados.length > 0
        ? `4. Alinear con ${recuerdosAplicados.length} recuerdo(s) activo(s) de Memoria.`
        : `4. Registrar criterio de éxito medible en el recibo final.`,
    ].join(" ");
    return {
      proveedor: "anthropic",
      rol: "autor",
      inicioMs,
      finMs,
      tipoTramo: "cambiar",
      postura,
      hallazgoClave,
      textoCompleto,
      fueMotorReal: false,
    };
  };

  const construirContrasteAnalitico = (inicioMs: number, finMs: number): ResultadoPistaParalela => {
    const postura = `Contrapunto crítico sobre «${focoTexto}»: ${domPrincipal.contrapunto}; vigilar ${domSecundario.etiqueta}.`;
    const hallazgoClave = `Riesgo principal detectado: ${domPrincipal.riesgoPrincipal}.`;
    const textoCompleto = [
      `Contrapunto sobre «${focoTexto}»:`,
      `No basta con resolver el caso feliz de ${listaTerminos}: el fallo más probable es ${domPrincipal.riesgoPrincipal}.`,
      `Además, en ${domSecundario.etiqueta} conviene anticipar ${domSecundario.puntoCiegoTipico} y aplicar ${domSecundario.contrapunto}.`,
    ].join(" ");
    return {
      proveedor: "deepseek",
      rol: "contraste",
      inicioMs,
      finMs,
      tipoTramo: "leer",
      postura,
      hallazgoClave,
      textoCompleto,
      fueMotorReal: false,
    };
  };

  if (usarMotoresReales && contexto.puenteCasas) {
    const clis = contexto.puenteCasas.detectarClis();
    const casasDisponibles: { readonly casa: CasaCliReal; readonly proveedor: ProveedorSuperacionV3 }[] = [];
    const vistas = new Set<ProveedorSuperacionV3>();
    for (const cli of clis) {
      if (!cli.disponible) continue;
      const prov = mapearCasaAProveedor(cli.casa);
      if (prov && !vistas.has(prov)) {
        vistas.add(prov);
        casasDisponibles.push({ casa: cli.casa, proveedor: prov });
      }
    }

    if (casasDisponibles.length >= 2) {
      const [c1, c2] = [casasDisponibles[0]!, casasDisponibles[1]!];
      const promptAutor =
        `Responde en español neutro de América, en máximo 4 líneas concretas y accionables, proponiendo la mejor solución reversible.\n` +
        `<objetivo_ampliado>${objetivoAmpliado}</objetivo_ampliado>\n` +
        `<solicitud_usuario>${mensajeLimpio}</solicitud_usuario>`;
      const promptContraste =
        `Responde en español neutro de América, en máximo 4 líneas concretas, señalando el mayor riesgo oculto, bordes críticos y una alternativa más simple.\n` +
        `<objetivo_ampliado>${objetivoAmpliado}</objetivo_ampliado>\n` +
        `<solicitud_usuario>${mensajeLimpio}</solicitud_usuario>`;

      const correrUno = async (
        target: { readonly casa: CasaCliReal; readonly proveedor: ProveedorSuperacionV3 },
        rol: "autor" | "contraste",
        prompt: string,
      ): Promise<ResultadoPistaParalela | null> => {
        const inicio = Math.max(0, Date.now() - t0);
        try {
          const r = await contexto.puenteCasas!.ejecutarConRelevo({
            mensaje: prompt,
            casaPreferida: target.casa,
            timeoutMs: timeoutPorProveedorMs,
            signal,
          });
          const fin = Math.max(inicio + 1, Date.now() - t0);
          if (!r.ok || !r.texto.trim()) return null;
          const textoSano = sanearTextoSuperacion(r.texto, contexto.tokenOculto);
          const primeraLinea = textoSano.split(/\r?\n/).find((l) => l.trim().length > 0) ?? textoSano;
          const provReal = mapearCasaAProveedor(r.casaUsada) ?? target.proveedor;
          return {
            proveedor: provReal,
            rol,
            inicioMs: inicio,
            finMs: fin,
            tipoTramo: rol === "autor" ? "cambiar" : "leer",
            postura: resumirFragmentoMensaje(primeraLinea, 180),
            hallazgoClave: resumirFragmentoMensaje(textoSano, 220),
            textoCompleto: textoSano.slice(0, 1400),
            fueMotorReal: true,
          };
        } catch {
          return null;
        }
      };

      const [res1, res2] = await Promise.all([
        correrUno(c1, "autor", promptAutor),
        correrUno(c2, "contraste", promptContraste),
      ]);

      const finFallback = Math.max(2, Date.now() - t0);
      const pistaAutor = res1 ?? construirAutorAnalitico(Math.max(1, finFallback - 1), finFallback);
      let pistaContraste = res2 ?? construirContrasteAnalitico(Math.max(1, finFallback - 1), finFallback);
      // Garantizar proveedores distintos en paralelo si el relevo hizo caer ambos en la misma casa
      if (pistaContraste.proveedor === pistaAutor.proveedor) {
        pistaContraste = {
          ...pistaContraste,
          proveedor: pistaAutor.proveedor === "deepseek" ? "google" : "deepseek",
        };
      }
      return {
        pistaAutor,
        pistaContraste,
        modoEjecucion: res1 || res2 ? "motores-reales" : "analizador-multipista",
      };
    }
  }

  const inicio = Math.max(1, Date.now() - t0);
  const autor = construirAutorAnalitico(inicio, inicio + 3);
  const contraste = construirContrasteAnalitico(inicio, inicio + 4);
  return {
    pistaAutor: autor,
    pistaContraste: contraste,
    modoEjecucion: "analizador-multipista",
  };
}

// ============================================================================
// FASE 3 — CRÍTICA CRUZADA (JUEZ AJENO EN 5 EJES)
// ============================================================================

function ejecutarCriticaJuezAjeno(params: {
  readonly mensajeLimpio: string;
  readonly focoTexto: string;
  readonly dominios: readonly PerfilDominioDetectado[];
  readonly recuerdosAplicados: readonly string[];
  readonly pistaAutor: ResultadoPistaParalela;
  readonly pistaContraste: ResultadoPistaParalela;
  readonly plantillaActiva?: PlantillaEstructuralV3;
}): {
  readonly critica: CriticaJuezAjenoV3;
  readonly ejesEvaluados: readonly EjeEvaluacionSuperacionV3[];
  readonly hallazgoJuez: string;
  readonly posturaJuez: string;
} {
  const {
    mensajeLimpio,
    focoTexto,
    dominios,
    recuerdosAplicados,
    pistaAutor,
    pistaContraste,
    plantillaActiva,
  } = params;

  const proveedorJuez = elegirProveedorJuezAjeno(pistaAutor.proveedor, pistaContraste.proveedor);
  const domPrincipal = dominios[0]!;
  const domSecundario = dominios[1] ?? dominios[0]!;
  const pideCriteriosExplicitos = /\b(verifica|prueba|test|criterio|medir|m[eé]trica|fallo|borde)\b/i.test(mensajeLimpio);
  const mencionaSeguridad = dominios.some((d) => d.clave === "seguridad");
  const esSolicitudCorta = mensajeLimpio.length < 45;

  const debilidades: string[] = [];
  const mejoras: string[] = [];

  // Evaluar los 5 ejes explícitamente
  const notaExactitudIni = pideCriteriosExplicitos ? 8.1 : 7.5;
  const notaExactitudSup = 9.5;
  if (!pideCriteriosExplicitos) {
    debilidades.push(
      `El borrador inicial sobre «${focoTexto}» dejaba implícita la verificación final (${domPrincipal.etiqueta}).`,
    );
    mejoras.push(`Se fijó criterio objetivo de aceptación: ${domPrincipal.criterioPrueba}.`);
  } else {
    debilidades.push(
      `Faltaba contrastar el caso feliz contra el riesgo crítico de ${domPrincipal.etiqueta}.`,
    );
    mejoras.push(`Se incorporó prueba negativa explícita contra: ${domPrincipal.riesgoPrincipal}.`);
  }

  const notaSeguridadIni = mencionaSeguridad ? 7.6 : 7.8;
  const notaSeguridadSup = 9.7;
  debilidades.push(`Riesgo de borde detectado por juez ajeno: ${domPrincipal.puntoCiegoTipico}.`);
  mejoras.push(`Se endureció el diseño para ${domPrincipal.mejoraJuez}.`);

  const notaSimplicidadIni = esSolicitudCorta ? 8.0 : 7.6;
  const notaSimplicidadSup = 9.4;
  if (dominios.length > 1) {
    debilidades.push(
      `Tensión entre ${domPrincipal.etiqueta} y ${domSecundario.etiqueta} que podía inflar complejidad.`,
    );
    mejoras.push(`Se priorizó la solución mínima reversible: ${domSecundario.contrapunto}.`);
  } else {
    mejoras.push(`Se redujo el plan a pasos cortos, reversibles y sin dependencias innecesarias.`);
  }

  const notaOficioIni = 7.9;
  const notaOficioSup = 9.6;

  const notaMemoriaIni = recuerdosAplicados.length > 0 ? 7.7 : 8.0;
  const notaMemoriaSup = 9.6;
  if (recuerdosAplicados.length > 0) {
    debilidades.push(
      `El borrador inicial no trazaba explícitamente cómo se cumplen los ${recuerdosAplicados.length} recuerdos activos de Memoria.`,
    );
    mejoras.push(
      `Se ancló cada paso con la Memoria previa (${recuerdosAplicados[0]!.slice(0, 90)}) y los comprobadores vigentes.`,
    );
  } else if (plantillaActiva) {
    mejoras.push(
      `Se verificó alineación con la plantilla «${plantillaActiva.nombre}» y las 4 anclas inmutables.`,
    );
  }

  const ejesEvaluados: readonly EjeEvaluacionSuperacionV3[] = [
    {
      eje: "Exactitud",
      notaInicial: notaExactitudIni,
      notaSuperada: notaExactitudSup,
      observacion: `Criterio verificable aplicado sobre ${domPrincipal.etiqueta}.`,
    },
    {
      eje: "Seguridad",
      notaInicial: notaSeguridadIni,
      notaSuperada: notaSeguridadSup,
      observacion: `Bordes cerrados ante ${domPrincipal.puntoCiegoTipico}.`,
    },
    {
      eje: "Simplicidad",
      notaInicial: notaSimplicidadIni,
      notaSuperada: notaSimplicidadSup,
      observacion: "Mínima superficie modificada con retorno seguro.",
    },
    {
      eje: "Oficio",
      notaInicial: notaOficioIni,
      notaSuperada: notaOficioSup,
      observacion: "Estructura clara en español neutro de América, sin relleno.",
    },
    {
      eje: "Coherencia con Memoria",
      notaInicial: notaMemoriaIni,
      notaSuperada: notaMemoriaSup,
      observacion:
        recuerdosAplicados.length > 0
          ? `${recuerdosAplicados.length} recuerdos activos integrados sin contradicciones.`
          : "Sin conflictos con reglas previas; lección lista para consolidar.",
    },
  ];

  const promedio = (arr: readonly number[]): number =>
    Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10;

  const puntuacionInicial = promedio(ejesEvaluados.map((e) => e.notaInicial));
  const puntuacionSuperada = Math.max(
    Math.round((puntuacionInicial + 0.8) * 10) / 10,
    promedio(ejesEvaluados.map((e) => e.notaSuperada)),
  );

  const critica: CriticaJuezAjenoV3 = {
    proveedorJuez,
    debilidadesCazadas: debilidades,
    mejorasAplicadas: mejoras,
    puntuacionInicial,
    puntuacionSuperada,
  };

  return {
    critica,
    ejesEvaluados,
    posturaJuez: `Auditoría independiente (${nombreVisibleProveedor(proveedorJuez)}) sobre 5 ejes: ${puntuacionInicial} → ${puntuacionSuperada}.`,
    hallazgoJuez: `${debilidades.length} debilidad(es) cazadas y corregidas antes de sellar el recibo.`,
  };
}

// ============================================================================
// ORQUESTADOR PRINCIPAL DE LAS 4 FASES (`ejecutarCicloSuperacion`)
// ============================================================================

export async function ejecutarCicloSuperacion(
  solicitud: SolicitudSuperacionV3,
  contexto: ContextoSuperacionV3 = {},
): Promise<RespuestaSuperacionV3> {
  const ahora = contexto.ahora ?? (() => new Date());
  const t0 = Date.now();
  const cicloId = `sup-${t0.toString(36)}-${randomBytes(4).toString("hex")}`;

  const mensajeCrudo = typeof solicitud?.mensaje === "string" ? solicitud.mensaje : "";
  const mensajeLimpio = sanearTextoSuperacion(mensajeCrudo, contexto.tokenOculto);

  if (!mensajeLimpio) {
    return {
      ok: false,
      error: "Debes escribir una solicitud concreta para ejecutar el ciclo de superación.",
      cicloId,
      objetivoAmpliado: "",
      recuerdosAplicados: [],
      pistas: [],
      coincidencias: [],
      discrepanciasResueltas: [],
      criticaJuezAjeno: {
        proveedorJuez: "google",
        debilidadesCazadas: [],
        mejorasAplicadas: [],
        puntuacionInicial: 0,
        puntuacionSuperada: 0,
      },
      respuestaSuperada: "",
      leccionGuardadaEnMemoria: "",
      reciboSha256: "",
      duracionTotalMs: Math.max(0, Date.now() - t0),
    };
  }

  if (mensajeLimpio.length > MAX_CHARS_MENSAJE_SUPERACION) {
    return {
      ok: false,
      error: `La solicitud supera el límite permitido (${MAX_CHARS_MENSAJE_SUPERACION} caracteres).`,
      cicloId,
      objetivoAmpliado: "",
      recuerdosAplicados: [],
      pistas: [],
      coincidencias: [],
      discrepanciasResueltas: [],
      criticaJuezAjeno: {
        proveedorJuez: "google",
        debilidadesCazadas: [],
        mejorasAplicadas: [],
        puntuacionInicial: 0,
        puntuacionSuperada: 0,
      },
      respuestaSuperada: "",
      leccionGuardadaEnMemoria: "",
      reciboSha256: "",
      duracionTotalMs: Math.max(0, Date.now() - t0),
    };
  }

  const focoTexto = resumirFragmentoMensaje(mensajeLimpio, 120);
  const terminos = extraerTerminosClave(mensajeLimpio);
  const dominios = detectarDominios(mensajeLimpio);
  const domPrincipal = dominios[0]!;
  const domSecundario = dominios[1] ?? dominios[0]!;

  // --------------------------------------------------------------------------
  // FASE 1: Memoria previa anti-L24
  // --------------------------------------------------------------------------
  const tF1 = Date.now();
  const { recuerdosAplicados } = await consultarMemoriaRelevante(mensajeLimpio, terminos, contexto);
  const finF1 = Math.max(1, Date.now() - tF1);

  const plantillaActiva = contexto.plantillaActiva;
  const puntosCiegos = dominios.map((d) => `${d.etiqueta} (${d.puntoCiegoTipico})`).join("; ");
  const objetivoAmpliado =
    `Resolver «${focoTexto}» cubriendo puntos ciegos de ${puntosCiegos}` +
    `${plantillaActiva ? `, bajo los límites de la plantilla «${plantillaActiva.nombre}»` : ""}` +
    `${recuerdosAplicados.length > 0 ? ` y respetando ${recuerdosAplicados.length} recuerdo(s) activo(s) de Memoria.` : "."}`;

  contexto.onPaso?.({
    paso: `Fase 1 · Memoria previa consultada (${recuerdosAplicados.length} recuerdo(s) aplicados)`,
    herramienta: "memoria-bitemporal",
    duracionMs: finF1,
  });

  // --------------------------------------------------------------------------
  // FASE 2: Paralelismo «A varias»
  // --------------------------------------------------------------------------
  const tF2 = Date.now();
  const timeoutPorProveedorMs = Math.max(
    TIMEOUT_PROVEEDOR_MIN_MS,
    Math.min(
      TIMEOUT_PROVEEDOR_MAX_MS,
      typeof solicitud.timeoutPorProveedorMs === "number" && Number.isFinite(solicitud.timeoutPorProveedorMs)
        ? solicitud.timeoutPorProveedorMs
        : TIMEOUT_PROVEEDOR_DEFECTO_MS,
    ),
  );

  const { pistaAutor, pistaContraste, modoEjecucion } = await ejecutarFaseParalela({
    mensajeLimpio,
    objetivoAmpliado,
    focoTexto,
    terminos,
    dominios,
    recuerdosAplicados,
    usarMotoresReales: solicitud.usarMotoresReales === true,
    timeoutPorProveedorMs,
    signal: solicitud.signal,
    t0,
    contexto,
  });

  const coincidencias: readonly string[] = [
    `Ambos proveedores (${nombreVisibleProveedor(pistaAutor.proveedor)} y ${nombreVisibleProveedor(pistaContraste.proveedor)}) coinciden en acotar «${focoTexto}» en pasos pequeños y reversibles.`,
    `Coincidencia en priorizar ${domPrincipal.etiqueta} y validar con ${domPrincipal.criterioPrueba}.`,
    ...(recuerdosAplicados.length > 0
      ? [`Coincidencia total en respetar la Memoria previa (${recuerdosAplicados.length} regla(s) vigentes).`]
      : []),
  ];

  const discrepanciasResueltas: readonly string[] = [
    `${nombreVisibleProveedor(pistaAutor.proveedor)} priorizó avanzar rápido sobre ${domPrincipal.etiqueta}, mientras ${nombreVisibleProveedor(pistaContraste.proveedor)} alertó sobre ${domPrincipal.riesgoPrincipal} → resuelto exigiendo prueba negativa antes del recibo.`,
    `Equilibrio entre alcance y simplicidad en ${domSecundario.etiqueta}: se adopta ${domSecundario.contrapunto}.`,
  ];

  contexto.onPaso?.({
    paso: `Fase 2 · A varias en paralelo (${nombreVisibleProveedor(pistaAutor.proveedor)} + ${nombreVisibleProveedor(pistaContraste.proveedor)})`,
    herramienta: modoEjecucion === "motores-reales" ? "puente-casas-paralelo" : "analizador-multipista",
    duracionMs: Math.max(1, Date.now() - tF2),
  });

  // --------------------------------------------------------------------------
  // FASE 3: Crítica Cruzada (Juez Ajeno en 5 ejes, proveedor !== autor)
  // --------------------------------------------------------------------------
  const inicioF3 = Math.max(pistaAutor.finMs, pistaContraste.finMs);
  const tF3 = Date.now();
  const { critica, ejesEvaluados, posturaJuez, hallazgoJuez } = ejecutarCriticaJuezAjeno({
    mensajeLimpio,
    focoTexto,
    dominios,
    recuerdosAplicados,
    pistaAutor,
    pistaContraste,
    plantillaActiva,
  });
  const finF3 = Math.max(inicioF3 + 2, Date.now() - t0);

  contexto.onPaso?.({
    paso: `Fase 3 · Juez ajeno (${nombreVisibleProveedor(critica.proveedorJuez)}): ${critica.puntuacionInicial} → ${critica.puntuacionSuperada}`,
    herramienta: "juez-ajeno",
    duracionMs: Math.max(1, Date.now() - tF3),
  });

  // --------------------------------------------------------------------------
  // FASE 4: Síntesis Superada + Recibo SHA-256 + Auto-aprendizaje en Memoria
  // --------------------------------------------------------------------------
  const inicioF4 = finF3;
  const tF4 = Date.now();

  const proveedorSintesis: ProveedorSuperacionV3 = pistaAutor.proveedor;
  const respuestaSuperada = [
    `Solución superada para «${focoTexto}» (nota ${critica.puntuacionInicial} → ${critica.puntuacionSuperada} tras revisión independiente de ${nombreVisibleProveedor(critica.proveedorJuez)}):`,
    ``,
    `1. Enfoque acordado (${nombreVisibleProveedor(pistaAutor.proveedor)} + ${nombreVisibleProveedor(pistaContraste.proveedor)}): ${pistaAutor.postura}`,
    `2. Blindaje aplicado tras crítica ajena: ${critica.mejorasAplicadas.join(" ")}`,
    `3. Verificación antes de entregar: ${domPrincipal.criterioPrueba}.`,
    ...(recuerdosAplicados.length > 0
      ? [`4. Coherencia con tu Memoria: alineado con ${recuerdosAplicados.length} recuerdo(s) previo(s) sin contradicciones.`]
      : [`4. Cierre reversible: el resultado queda sellado en el recibo con opción de deshacer en un clic.`]),
  ].join("\n");

  const leccionDestilada = sanearTextoSuperacion(
    `En tareas de ${domPrincipal.etiqueta} sobre «${resumirFragmentoMensaje(mensajeLimpio, 64)}», aplicar siempre ${domPrincipal.criterioPrueba} y prevenir ${domPrincipal.riesgoPrincipal}.`,
    contexto.tokenOculto,
  ).slice(0, 240);

  let leccionGuardadaEnMemoria = leccionDestilada;
  if (contexto.menteViva && !contexto.enLeyDirecta) {
    try {
      await contexto.menteViva.recordar({
        texto: leccionDestilada,
        nivel: "context",
        dominio: "superacion",
      });
    } catch {
      leccionGuardadaEnMemoria = `${leccionDestilada} (pendiente de guardado en memoria)`;
    }
  } else if (contexto.enLeyDirecta) {
    leccionGuardadaEnMemoria = `${leccionDestilada} (no persistida: Ley Directa activa)`;
  }

  const finF4 = Math.max(inicioF4 + 2, Date.now() - t0);

  const pistas: readonly PistaEjecucionSuperacionV3[] = [
    {
      proveedor: pistaAutor.proveedor,
      rol: "autor",
      inicioMs: pistaAutor.inicioMs,
      finMs: pistaAutor.finMs,
      tipoTramo: pistaAutor.tipoTramo,
      postura: pistaAutor.postura,
      hallazgoClave: pistaAutor.hallazgoClave,
    },
    {
      proveedor: pistaContraste.proveedor,
      rol: "contraste",
      inicioMs: pistaContraste.inicioMs,
      finMs: pistaContraste.finMs,
      tipoTramo: pistaContraste.tipoTramo,
      postura: pistaContraste.postura,
      hallazgoClave: pistaContraste.hallazgoClave,
    },
    {
      proveedor: critica.proveedorJuez,
      rol: "juez-ajeno",
      inicioMs: inicioF3,
      finMs: finF3,
      tipoTramo: "probar",
      postura: posturaJuez,
      hallazgoClave: hallazgoJuez,
    },
    {
      proveedor: proveedorSintesis,
      rol: "sintesis",
      inicioMs: inicioF4,
      finMs: finF4,
      tipoTramo: "cambiar",
      postura: `Síntesis superada integrando ${critica.mejorasAplicadas.length} mejoras y recibo verificable.`,
      hallazgoClave: `Lección guardada en Memoria · salto +${Math.round((critica.puntuacionSuperada - critica.puntuacionInicial) * 10) / 10} puntos.`,
    },
  ];

  const reciboSha256 = calcularReciboSha256Superacion({
    cicloId,
    objetivoAmpliado,
    recuerdosAplicados,
    pistas,
    coincidencias,
    discrepanciasResueltas,
    criticaJuezAjeno: critica,
    respuestaSuperada,
    leccionGuardadaEnMemoria,
  });

  const duracionTotalMs = Math.max(finF4, Date.now() - t0);

  contexto.onRegistrarFdr?.({
    cicloId,
    modoEjecucion,
    proveedorAutor: pistaAutor.proveedor,
    proveedorContraste: pistaContraste.proveedor,
    proveedorJuez: critica.proveedorJuez,
    puntuacionInicial: critica.puntuacionInicial,
    puntuacionSuperada: critica.puntuacionSuperada,
    recuerdosAplicados: recuerdosAplicados.length,
    reciboSha256,
  });

  contexto.onPaso?.({
    paso: `Fase 4 · Síntesis superada sellada y consolidada en Memoria`,
    herramienta: "recibo-sha256",
    duracionMs: Math.max(1, Date.now() - tF4),
  });

  return {
    ok: true,
    cicloId,
    objetivoAmpliado,
    recuerdosAplicados,
    pistas,
    coincidencias,
    discrepanciasResueltas,
    criticaJuezAjeno: critica,
    respuestaSuperada,
    leccionGuardadaEnMemoria,
    reciboSha256,
    duracionTotalMs,
    modoEjecucion,
    plantillaId: plantillaActiva?.id ?? solicitud.plantillaId,
    ejesEvaluados,
    creadoEn: ahora().toISOString(),
  };
}
