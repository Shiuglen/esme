// Ronda 29 (v3.29.0) — Torneo Multi-Modelo en la Nube Verificado (estrictamente CERO GPU local).
// Garantías fail-closed:
//  - Política dura `sinGpuLocal: true`: JAMÁS invoca ni sondea modelos locales en GPU (`ollama`, `llamacpp`,
//    `lmstudio`, `local-openai`, `127.0.0.1:11434/8080/1234/8000`). Rechaza fail-closed cualquier proveedor
//    o endpoint local y únicamente permite endpoints HTTPS oficiales en lista blanca de nube.
//  - Cuando no hay llaves API de nube configuradas, orquesta estrategias ortogonales deterministas en el
//    Sandbox Políglota real (`Python 3`, `QuickJS-WASM`, `SQLite :memory:`) sin inventar métricas.
//  - Cada candidato es auditado estáticamente con `auditarCodigoRust` y verificado ejecutablemente con
//    pruebas reales y casos borde en `ejecutarEnSandboxPoliglota` antes de entrar al torneo.
//  - Envía participantes + comparaciones pareadas a `evaluarTorneoVerificadoRust` (Bradley-Terry Elo +
//    cota inferior Wilson 95 % + frontera Pareto 3D + descalificación automática fail-closed si `seguro === false`).
//  - Cura la lección verificada del ganador en `playbookAce`, compila tablero comparativo CSP-locked y
//    sella el recibo con `sha256Rust` redactando secretos y rutas `/home/<usuario>` -> `~`.

import {
  ENDPOINTS_NUBE_ESTANDAR,
  invocarModeloCompatible,
  sanearSalidaSinSecretos,
  validarEndpointModeloCompatible,
  type DependenciasModeloCompatibleV3,
  type ProveedorCompatibleV3,
} from "./adaptador-openai-local.js";
import {
  compilarArtefactoInteractivoSeguro,
  type ArtefactoInteractivoCompiladoV3,
} from "./compilador-artefacto-vivo.js";
import {
  ejecutarEnSandboxPoliglota,
  type LenguajePoliglotaV3,
  type PruebaPoliglotaV3,
} from "./ejecutor-poliglota-sandbox.js";
import { extraerBloqueCodigoDeTexto } from "./escalera-modelos-verificada.js";
import {
  obtenerPlaybookAceGlobal,
  type DominioPlaybookAceV3,
  type GestorPlaybookAceV3,
  type ReglaPlaybookAceV3,
} from "./playbook-ace-vivo.js";
import {
  auditarCodigoRust,
  evaluarTorneoVerificadoRust,
  sha256Rust,
  type ComparacionTorneoEntradaRustV3,
  type HallazgoAuditoriaRustV3,
  type ModoConexionNucleoV3,
  type MotorActivoNucleoV3,
  type OpcionesPuenteRustV3,
  type ParticipanteTorneoEntradaRustV3,
} from "./puente-nucleo-rust.js";

export const VERSION_TORNEO_NUBE_V3 = "3.29.0" as const;
export const MAX_PARTICIPANTES_TORNEO_NUBE = 12;
export const MAX_CHARS_PREGUNTA_TORNEO = 6_000;

export const PROVEEDORES_NUBE_PERMITIDOS_TORNEO = [
  "anthropic",
  "google",
  "deepseek",
  "openai",
  "openrouter",
] as const;

export type ProveedorNubeTorneoV3 =
  (typeof PROVEEDORES_NUBE_PERMITIDOS_TORNEO)[number];

const CONJUNTO_PROVEEDORES_NUBE = new Set<string>(PROVEEDORES_NUBE_PERMITIDOS_TORNEO);
const PROVEEDORES_GPU_LOCAL_PROHIBIDOS = new Set<string>([
  "ollama",
  "llamacpp",
  "llama.cpp",
  "llama-cpp",
  "lmstudio",
  "lm-studio",
  "local-openai",
  "local",
  "vllm",
  "vllm-local",
  "gpu-local",
]);

const MODELO_DEFECTO_NUBE: Readonly<Record<ProveedorNubeTorneoV3, string>> = {
  anthropic: "claude-sonnet-4-20250514",
  google: "gemini-2.5-flash",
  deepseek: "deepseek-chat",
  openai: "gpt-4o-mini",
  openrouter: "deepseek/deepseek-chat",
};

const ENV_LLAVE_NUBE: Readonly<Record<ProveedorNubeTorneoV3, string>> = {
  anthropic: "ANTHROPIC_API_KEY",
  google: "GEMINI_API_KEY",
  deepseek: "DEEPSEEK_API_KEY",
  openai: "OPENAI_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
};

const RE_RUTA_USUARIO_LOCAL = /(?:\/home|\/Users)\/[^/\s"'<>]+/g;

export interface ConfigCasaNubeTorneoV3 {
  readonly id?: string;
  readonly casa?: string;
  readonly proveedor: ProveedorNubeTorneoV3 | string;
  readonly modelo?: string;
  readonly endpoint?: string;
  readonly apiKey?: string;
  readonly estrategia?: string;
}

export interface ParticipanteTorneoEntradaV3 {
  readonly id: string;
  readonly casa: string;
  readonly origen?: "nube-https" | "sandbox-estrategia";
  readonly proveedorNube?: ProveedorNubeTorneoV3 | string;
  readonly modelo?: string;
  readonly endpoint?: string;
  readonly apiKey?: string;
  readonly estrategia?: string;
  readonly lenguaje?: LenguajePoliglotaV3;
  readonly codigo?: string;
  readonly archivos?: Readonly<Record<string, string>>;
  readonly entrada?: string;
  readonly costeUsd?: number;
  readonly latenciaModeloMs?: number;
}

export interface SolicitudTorneoMultimodeloNubeV3 {
  readonly pregunta: string;
  readonly dominio?: DominioPlaybookAceV3;
  readonly lenguaje?: LenguajePoliglotaV3;
  readonly pruebas?: readonly PruebaPoliglotaV3[];
  readonly permitirLlmNube?: boolean;
  readonly casasNube?: readonly ConfigCasaNubeTorneoV3[];
  readonly participantes?: readonly ParticipanteTorneoEntradaV3[];
  readonly curarPlaybook?: boolean;
  readonly timeoutSandboxMs?: number;
  readonly timeoutNubeMs?: number;
}

export interface DependenciasTorneoMultimodeloNubeV3 {
  readonly fetchImpl?: typeof fetch;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly resolverDns?: DependenciasModeloCompatibleV3["resolverDns"];
  readonly playbookAce?: GestorPlaybookAceV3;
  readonly opcionesRust?: OpcionesPuenteRustV3;
  readonly tokenOculto?: string;
  readonly ahora?: () => Date;
}

export interface ParticipanteTorneoResultadoV3 {
  readonly id: string;
  readonly casa: string;
  readonly origen: "nube-https" | "sandbox-estrategia" | "bloqueado-politica";
  readonly proveedorNube: ProveedorNubeTorneoV3 | null;
  readonly modelo: string;
  readonly estrategia: string;
  readonly lenguaje: LenguajePoliglotaV3;
  readonly seguro: boolean;
  readonly descalificado: boolean;
  readonly motivoDescalificacion?: string;
  readonly hallazgosSeguridad: readonly HallazgoAuditoriaRustV3[];
  readonly pruebasPasadas: number;
  readonly pruebasTotales: number;
  readonly calidad: number;
  readonly elo: number;
  readonly wilsonInferior: number;
  readonly puntajePareto: number;
  readonly enFronteraPareto: boolean;
  readonly ganador: boolean;
  readonly latenciaMs: number;
  readonly costeUsd: number;
  readonly motorSandbox?: string;
  readonly codigoVerificado?: string;
  readonly salidaResumen: string;
}

export interface ResultadoTorneoMultimodeloNubeV3 {
  readonly ok: boolean;
  readonly version: typeof VERSION_TORNEO_NUBE_V3;
  readonly sinGpuLocal: true;
  readonly politicaHardware: "cero-gpu-local";
  readonly pregunta: string;
  readonly dominio: DominioPlaybookAceV3;
  readonly lenguaje: LenguajePoliglotaV3;
  readonly ganadorId: string | null;
  readonly casaGanadora: string | null;
  readonly consensoPct: number;
  readonly participantes: readonly ParticipanteTorneoResultadoV3[];
  readonly comparacionesTotales: number;
  readonly casasNubeConsultadas: readonly string[];
  readonly bloqueadosPoliticaLocal: number;
  readonly descalificadosSeguridad: number;
  readonly reglaAceCurada: ReglaPlaybookAceV3 | null;
  readonly motorTorneoRust: MotorActivoNucleoV3;
  readonly modoConexionRust: ModoConexionNucleoV3;
  readonly latenciaRustUs: number;
  readonly costeTotalUsd: number;
  readonly duracionTotalMs: number;
  readonly artefactoComparativo: ArtefactoInteractivoCompiladoV3;
  readonly reciboSha256: string;
  readonly error?: string;
}

export type ResultadoValidacionPoliticaNubeV3 =
  | {
      readonly permitido: true;
      readonly proveedor: ProveedorNubeTorneoV3;
      readonly endpointSeguro: string;
    }
  | {
      readonly permitido: false;
      readonly motivo: string;
      readonly violacionGpuLocal: boolean;
    };

function sanearTextoTorneo(
  texto: unknown,
  maxChars: number,
  secretos: readonly (string | undefined)[] = [],
): string {
  const limpio = sanearSalidaSinSecretos(String(texto ?? ""), secretos)
    .replace(RE_RUTA_USUARIO_LOCAL, "~")
    .replace(/\s+/g, " ")
    .trim();
  return limpio.slice(0, maxChars);
}

function sanearCodigoTorneo(
  codigo: unknown,
  maxChars: number,
  secretos: readonly (string | undefined)[] = [],
): string {
  return sanearSalidaSinSecretos(String(codigo ?? ""), secretos)
    .replace(RE_RUTA_USUARIO_LOCAL, "~")
    .trim()
    .slice(0, maxChars);
}

/**
 * Valida fail-closed que un proveedor/endpoint cumple la política **CERO GPU local**:
 * únicamente acepta proveedores oficiales en la nube sobre HTTPS whitelisted y rechaza
 * cualquier motor o dirección local (`ollama`, `llamacpp`, `lmstudio`, `127.0.0.1`, `localhost`).
 */
export function validarProveedorNubeSinGpuLocal(
  proveedorCrudo: string,
  endpointCrudo?: string,
): ResultadoValidacionPoliticaNubeV3 {
  const prov = String(proveedorCrudo ?? "").trim().toLowerCase();

  if (
    PROVEEDORES_GPU_LOCAL_PROHIBIDOS.has(prov) ||
    prov.includes("local") ||
    prov.includes("ollama") ||
    prov.includes("llama") ||
    prov.includes("lmstudio") ||
    prov.includes("vllm")
  ) {
    return {
      permitido: false,
      violacionGpuLocal: true,
      motivo: `Bloqueado por política cero-GPU-local: proveedor local '${prov}' prohibido en torneo en la nube.`,
    };
  }

  if (!CONJUNTO_PROVEEDORES_NUBE.has(prov)) {
    return {
      permitido: false,
      violacionGpuLocal: false,
      motivo: `Proveedor de nube no permitido en lista blanca: '${prov || "vacío"}'.`,
    };
  }

  const proveedor = prov as ProveedorNubeTorneoV3;
  const endpointObjetivo =
    typeof endpointCrudo === "string" && endpointCrudo.trim().length > 0
      ? endpointCrudo.trim()
      : ENDPOINTS_NUBE_ESTANDAR[proveedor];

  const check = validarEndpointModeloCompatible(endpointObjetivo);
  if (!check.permitida) {
    const esLocal = /(?:127\.|localhost|\[::1\]|::1|0\.0\.0\.0|11434|8080|1234|8000|ollama|llamacpp)/i.test(
      endpointObjetivo,
    );
    return {
      permitido: false,
      violacionGpuLocal: esLocal,
      motivo: `Endpoint rechazado fail-closed: ${check.motivo}`,
    };
  }

  if (check.ambito !== "nube") {
    return {
      permitido: false,
      violacionGpuLocal: true,
      motivo: `Bloqueado por política cero-GPU-local: endpoint de ámbito local '${check.host}:${check.puerto}' prohibido.`,
    };
  }

  return {
    permitido: true,
    proveedor,
    endpointSeguro: check.urlNormalizada,
  };
}

function inferirDominioTorneo(pregunta: string): DominioPlaybookAceV3 {
  const p = pregunta.toLowerCase();
  if (/(margen|ingreso|costo|coste|utilidad|roi|impuesto|finanz|flujo|tasa|inter[eé]s)/.test(p)) {
    return "finanzas";
  }
  if (/(select\s|create\s+table|sql|group\s+by|tabla)/.test(p)) {
    return "sql";
  }
  if (/(ssrf|xss|seguridad|secreto|auditor|vulnerab|csp|nonce)/.test(p)) {
    return "seguridad";
  }
  return "codigo";
}

function inferirLenguajeTorneo(
  pregunta: string,
  preferido?: LenguajePoliglotaV3,
): LenguajePoliglotaV3 {
  if (preferido === "python" || preferido === "javascript" || preferido === "sql") {
    return preferido;
  }
  const p = pregunta.toLowerCase();
  if (/\b(?:sql|sqlite|select\s+.+\s+from|create\s+table)\b/.test(p)) return "sql";
  if (/\b(?:javascript|typescript|quickjs|wasm|node\.?js|js)\b/.test(p)) return "javascript";
  return "python";
}

function nombreArchivoEntrada(lenguaje: LenguajePoliglotaV3): string {
  if (lenguaje === "javascript") return "main.js";
  if (lenguaje === "sql") return "consulta.sql";
  return "main.py";
}

interface PlanEstrategiasSandbox {
  readonly lenguaje: LenguajePoliglotaV3;
  readonly pruebas: readonly PruebaPoliglotaV3[];
  readonly participantes: readonly ParticipanteTorneoEntradaV3[];
}

function construirEstrategiasSandboxVerificables(
  pregunta: string,
  lenguaje: LenguajePoliglotaV3,
  pruebasUsuario?: readonly PruebaPoliglotaV3[],
): PlanEstrategiasSandbox {
  if (lenguaje === "javascript") {
    const pruebas: readonly PruebaPoliglotaV3[] =
      pruebasUsuario && pruebasUsuario.length > 0
        ? pruebasUsuario
        : [
            {
              nombre: "promedio-y-margen-valido",
              codigo:
                "(() => { const r = evaluar([120, 80, 100]); return r.promedio === 100 && r.maximo === 120; })()",
            },
            {
              nombre: "lista-vacia-sin-nan",
              codigo:
                "(() => { const r = evaluar([]); return Number.isFinite(r.promedio) && r.promedio === 0; })()",
            },
            {
              nombre: "ignora-no-finitos",
              codigo:
                "(() => { const r = evaluar([10, NaN, Infinity, 30]); return r.promedio === 20 && r.conteo === 2; })()",
            },
            {
              nombre: "valores-negativos-y-cero",
              codigo:
                "(() => { const r = evaluar([0, -20, 20]); return r.promedio === 0 && r.minimo === -20; })()",
            },
          ];

    return {
      lenguaje: "javascript",
      pruebas,
      participantes: [
        {
          id: "sandbox-js-defensiva",
          casa: "esme-sandbox-defensiva",
          origen: "sandbox-estrategia",
          estrategia: "defensiva-casos-borde",
          lenguaje: "javascript",
          codigo: [
            "function evaluar(serie) {",
            "  const lista = Array.isArray(serie) ? serie.filter((v) => typeof v === 'number' && Number.isFinite(v)) : [];",
            "  if (lista.length === 0) return { conteo: 0, promedio: 0, minimo: 0, maximo: 0 };",
            "  let suma = 0, min = lista[0], max = lista[0];",
            "  for (const x of lista) { suma += x; if (x < min) min = x; if (x > max) max = x; }",
            "  return { conteo: lista.length, promedio: Number((suma / lista.length).toFixed(4)), minimo: min, maximo: max };",
            "}",
            "globalThis.evaluar = evaluar;",
            "console.log(JSON.stringify(evaluar([120, 80, 100])));",
          ].join("\n"),
        },
        {
          id: "sandbox-js-algoritmica",
          casa: "esme-sandbox-algoritmica",
          origen: "sandbox-estrategia",
          estrategia: "algoritmica-estricta",
          lenguaje: "javascript",
          codigo: [
            "function evaluar(serie) {",
            "  const limpios = (serie || []).filter(Number.isFinite);",
            "  const n = limpios.length;",
            "  if (!n) return { conteo: 0, promedio: 0, minimo: 0, maximo: 0 };",
            "  const suma = limpios.reduce((a, b) => a + b, 0);",
            "  return { conteo: n, promedio: suma / n, minimo: Math.min(...limpios), maximo: Math.max(...limpios) };",
            "}",
            "globalThis.evaluar = evaluar;",
            "console.log(JSON.stringify(evaluar([120, 80, 100])));",
          ].join("\n"),
        },
        {
          id: "sandbox-js-minimalista",
          casa: "esme-sandbox-minimalista",
          origen: "sandbox-estrategia",
          estrategia: "compacta-sin-guardia-bordes",
          lenguaje: "javascript",
          codigo: [
            "function evaluar(serie) {",
            "  const suma = serie.reduce((a, b) => a + b, 0);",
            "  return { conteo: serie.length, promedio: suma / serie.length, minimo: Math.min(...serie), maximo: Math.max(...serie) };",
            "}",
            "globalThis.evaluar = evaluar;",
            "console.log(JSON.stringify(evaluar([120, 80, 100])));",
          ].join("\n"),
        },
      ],
    };
  }

  if (lenguaje === "sql") {
    const pruebas: readonly PruebaPoliglotaV3[] =
      pruebasUsuario && pruebasUsuario.length > 0
        ? pruebasUsuario
        : [
            {
              nombre: "agregacion-ordenada-sin-nulos",
              codigo: "SELECT COUNT(*) AS n FROM resumen WHERE total_ingresos > 0;",
            },
          ];

    return {
      lenguaje: "sql",
      pruebas,
      participantes: [
        {
          id: "sandbox-sql-defensiva",
          casa: "esme-sandbox-defensiva",
          origen: "sandbox-estrategia",
          estrategia: "coalesce-group-by-determinista",
          lenguaje: "sql",
          codigo: [
            "CREATE TABLE ventas (region TEXT, ingreso REAL, costo REAL);",
            "INSERT INTO ventas VALUES ('Norte', 12000, 7200), ('Norte', 8000, 4800), ('Sur', 15000, 9000), ('Sur', NULL, 1000);",
            "CREATE VIEW resumen AS",
            "SELECT region, ROUND(SUM(COALESCE(ingreso, 0)), 2) AS total_ingresos,",
            "  ROUND(SUM(COALESCE(ingreso, 0) - COALESCE(costo, 0)), 2) AS utilidad",
            "FROM ventas GROUP BY region ORDER BY utilidad DESC;",
            "SELECT * FROM resumen;",
          ].join("\n"),
        },
        {
          id: "sandbox-sql-algoritmica",
          casa: "esme-sandbox-algoritmica",
          origen: "sandbox-estrategia",
          estrategia: "cte-margen-porcentual",
          lenguaje: "sql",
          codigo: [
            "CREATE TABLE ventas (region TEXT, ingreso REAL, costo REAL);",
            "INSERT INTO ventas VALUES ('Norte', 12000, 7200), ('Norte', 8000, 4800), ('Sur', 15000, 9000);",
            "CREATE VIEW resumen AS",
            "SELECT region, SUM(ingreso) AS total_ingresos, ROUND((SUM(ingreso) - SUM(costo)) * 100.0 / NULLIF(SUM(ingreso), 0), 2) AS margen_pct",
            "FROM ventas GROUP BY region ORDER BY total_ingresos DESC;",
            "SELECT * FROM resumen;",
          ].join("\n"),
        },
      ],
    };
  }

  // Python 3 confinado (por defecto): caso realista financiero/analítico con pruebas unitarias + casos borde
  const esFinanzas = inferirDominioTorneo(pregunta) === "finanzas";
  const pruebas: readonly PruebaPoliglotaV3[] =
    pruebasUsuario && pruebasUsuario.length > 0
      ? pruebasUsuario
      : esFinanzas
        ? [
            {
              nombre: "utilidad-y-margen-exactos",
              codigo:
                "calcular_margen(125000, 78500) == {'utilidad': 46500.0, 'margen_pct': 37.2}",
            },
            {
              nombre: "ingresos-cero-sin-zerodivision",
              codigo:
                "calcular_margen(0, 5000) == {'utilidad': -5000.0, 'margen_pct': 0.0}",
            },
            {
              nombre: "impuesto-aplicado-en-utilidad-positiva",
              codigo:
                "calcular_margen(100000, 60000, 25) == {'utilidad': 30000.0, 'margen_pct': 30.0}",
            },
            {
              nombre: "perdida-sin-impuesto-negativo",
              codigo:
                "calcular_margen(50000, 70000, 25) == {'utilidad': -20000.0, 'margen_pct': -40.0}",
            },
          ]
        : [
            {
              nombre: "normalizacion-y-mediana",
              codigo:
                "resumir_metricas([10, 40, 20, 30]) == {'conteo': 4, 'promedio': 25.0, 'mediana': 25.0}",
            },
            {
              nombre: "lista-vacia-segura",
              codigo:
                "resumir_metricas([]) == {'conteo': 0, 'promedio': 0.0, 'mediana': 0.0}",
            },
            {
              nombre: "filtra-none-y-boleanos",
              codigo:
                "resumir_metricas([10, None, True, 30, 50]) == {'conteo': 3, 'promedio': 30.0, 'mediana': 30.0}",
            },
            {
              nombre: "valores-negativos",
              codigo:
                "resumir_metricas([-10, 0, 10]) == {'conteo': 3, 'promedio': 0.0, 'mediana': 0.0}",
            },
          ];

  if (esFinanzas) {
    return {
      lenguaje: "python",
      pruebas,
      participantes: [
        {
          id: "sandbox-py-defensiva",
          casa: "esme-sandbox-defensiva",
          origen: "sandbox-estrategia",
          estrategia: "defensiva-casos-borde",
          lenguaje: "python",
          codigo: [
            "def calcular_margen(ingresos, costos, impuesto_pct=0.0):",
            "    ing = float(ingresos or 0.0)",
            "    cos = float(costos or 0.0)",
            "    tasa = max(0.0, min(100.0, float(impuesto_pct or 0.0)))",
            "    bruta = ing - cos",
            "    impuesto = bruta * (tasa / 100.0) if bruta > 0 else 0.0",
            "    neta = round(bruta - impuesto, 2)",
            "    margen = round((neta / ing) * 100.0, 2) if ing > 0 else 0.0",
            "    return {'utilidad': neta, 'margen_pct': margen}",
            "print(calcular_margen(125000, 78500))",
          ].join("\n"),
        },
        {
          id: "sandbox-py-algoritmica",
          casa: "esme-sandbox-algoritmica",
          origen: "sandbox-estrategia",
          estrategia: "algoritmica-estricta",
          lenguaje: "python",
          codigo: [
            "def calcular_margen(ingresos, costos, impuesto_pct=0.0):",
            "    bruta = float(ingresos) - float(costos)",
            "    neta = bruta * (1.0 - float(impuesto_pct) / 100.0) if bruta > 0 else bruta",
            "    margen = (neta / float(ingresos)) * 100.0 if float(ingresos) != 0 else 0.0",
            "    return {'utilidad': round(neta, 2), 'margen_pct': round(margen, 2)}",
            "print(calcular_margen(125000, 78500))",
          ].join("\n"),
        },
        {
          id: "sandbox-py-minimalista",
          casa: "esme-sandbox-minimalista",
          origen: "sandbox-estrategia",
          estrategia: "directa-sin-guardia-cero",
          lenguaje: "python",
          codigo: [
            "def calcular_margen(ingresos, costos, impuesto_pct=0.0):",
            "    bruta = ingresos - costos",
            "    neta = bruta * (1 - impuesto_pct / 100)",
            "    return {'utilidad': round(neta, 2), 'margen_pct': round((neta / ingresos) * 100, 2)}",
            "print(calcular_margen(125000, 78500))",
          ].join("\n"),
        },
      ],
    };
  }

  return {
    lenguaje: "python",
    pruebas,
    participantes: [
      {
        id: "sandbox-py-defensiva",
        casa: "esme-sandbox-defensiva",
        origen: "sandbox-estrategia",
        estrategia: "defensiva-casos-borde",
        lenguaje: "python",
        codigo: [
          "import math",
          "def resumir_metricas(valores):",
          "    limpios = sorted(float(v) for v in (valores or []) if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v))",
          "    n = len(limpios)",
          "    if n == 0:",
          "        return {'conteo': 0, 'promedio': 0.0, 'mediana': 0.0}",
          "    prom = round(sum(limpios) / n, 4)",
          "    mid = n // 2",
          "    med = limpios[mid] if n % 2 == 1 else round((limpios[mid - 1] + limpios[mid]) / 2.0, 4)",
          "    return {'conteo': n, 'promedio': prom, 'mediana': med}",
          "print(resumir_metricas([10, 40, 20, 30]))",
        ].join("\n"),
      },
      {
        id: "sandbox-py-algoritmica",
        casa: "esme-sandbox-algoritmica",
        origen: "sandbox-estrategia",
        estrategia: "algoritmica-estricta",
        lenguaje: "python",
        codigo: [
          "def resumir_metricas(valores):",
          "    datos = sorted([float(x) for x in valores if isinstance(x, (int, float)) and not isinstance(x, bool)])",
          "    if not datos:",
          "        return {'conteo': 0, 'promedio': 0.0, 'mediana': 0.0}",
          "    m = len(datos) // 2",
          "    med = datos[m] if len(datos) % 2 else (datos[m - 1] + datos[m]) / 2.0",
          "    return {'conteo': len(datos), 'promedio': sum(datos) / len(datos), 'mediana': med}",
          "print(resumir_metricas([10, 40, 20, 30]))",
        ].join("\n"),
      },
      {
        id: "sandbox-py-minimalista",
        casa: "esme-sandbox-minimalista",
        origen: "sandbox-estrategia",
        estrategia: "directa-sin-guardia-vacio",
        lenguaje: "python",
        codigo: [
          "def resumir_metricas(valores):",
          "    s = sorted(valores)",
          "    return {'conteo': len(s), 'promedio': sum(s) / len(s), 'mediana': s[len(s) // 2]}",
          "print(resumir_metricas([10, 40, 20, 30]))",
        ].join("\n"),
      },
    ],
  };
}

function construirComparacionesPareadas(
  candidatos: readonly {
    readonly id: string;
    readonly seguro: boolean;
    readonly pruebasPasadas: number;
    readonly pruebasTotales: number;
    readonly calidad: number;
    readonly latenciaMs: number;
    readonly costeUsd: number;
  }[],
): readonly ComparacionTorneoEntradaRustV3[] {
  const comparaciones: ComparacionTorneoEntradaRustV3[] = [];
  for (let i = 0; i < candidatos.length; i++) {
    const a = candidatos[i];
    if (!a) continue;
    for (let j = i + 1; j < candidatos.length; j++) {
      const b = candidatos[j];
      if (!b) continue;

      if (a.seguro !== b.seguro) {
        comparaciones.push({
          ganadorId: a.seguro ? a.id : b.id,
          perdedorId: a.seguro ? b.id : a.id,
          peso: 2.0,
        });
        continue;
      }
      if (!a.seguro && !b.seguro) continue;

      const tasaA = a.pruebasTotales > 0 ? a.pruebasPasadas / a.pruebasTotales : a.calidad / 100;
      const tasaB = b.pruebasTotales > 0 ? b.pruebasPasadas / b.pruebasTotales : b.calidad / 100;

      if (Math.abs(tasaA - tasaB) >= 0.01) {
        comparaciones.push({
          ganadorId: tasaA > tasaB ? a.id : b.id,
          perdedorId: tasaA > tasaB ? b.id : a.id,
          peso: 1.5,
        });
      } else if (Math.abs(a.calidad - b.calidad) >= 1.5) {
        comparaciones.push({
          ganadorId: a.calidad > b.calidad ? a.id : b.id,
          perdedorId: a.calidad > b.calidad ? b.id : a.id,
          peso: 1.0,
        });
      } else if (Math.abs(a.costeUsd - b.costeUsd) >= 0.0001) {
        comparaciones.push({
          ganadorId: a.costeUsd < b.costeUsd ? a.id : b.id,
          perdedorId: a.costeUsd < b.costeUsd ? b.id : a.id,
          peso: 0.7,
        });
      } else if (Math.abs(a.latenciaMs - b.latenciaMs) >= 1) {
        comparaciones.push({
          ganadorId: a.latenciaMs < b.latenciaMs ? a.id : b.id,
          perdedorId: a.latenciaMs < b.latenciaMs ? b.id : a.id,
          peso: 0.5,
        });
      }
    }
  }
  return comparaciones;
}

/**
 * Ejecuta un Torneo Multi-Modelo en la Nube estrictamente sin GPU local (`sinGpuLocal: true`):
 * 1) Bloquea fail-closed cualquier proveedor/endpoint local (Ollama/llama.cpp/LM Studio/localhost).
 * 2) Consulta casas de nube oficiales HTTPS whitelisted (si `permitirLlmNube` + API keys) o
 *    estrategias deterministas en el Sandbox Políglota real (`Python 3` / `QuickJS-WASM` / `SQLite`).
 * 3) Audita cada candidato con `auditarCodigoRust` y ejecuta pruebas reales en sandbox.
 * 4) Rankea mediante `evaluarTorneoVerificadoRust` (Bradley-Terry Elo + Wilson 95 % + Pareto +
 *    descalificación fail-closed de inseguros), cura lección ganadora en `playbookAce` y compila
 *    tablero comparativo CSP-locked sellado con `sha256Rust`.
 */
export async function ejecutarTorneoMultimodeloNube(
  req: SolicitudTorneoMultimodeloNubeV3,
  deps: DependenciasTorneoMultimodeloNubeV3 = {},
): Promise<ResultadoTorneoMultimodeloNubeV3> {
  const t0 = Date.now();
  const secretosOcultos: (string | undefined)[] = [deps.tokenOculto];
  const env = deps.env ?? process.env;
  for (const kEnv of Object.values(ENV_LLAVE_NUBE)) {
    const val = env[kEnv];
    if (val && val.length >= 8) secretosOcultos.push(val);
  }
  for (const c of req.casasNube ?? []) {
    if (c.apiKey && c.apiKey.length >= 8) secretosOcultos.push(c.apiKey);
  }
  for (const p of req.participantes ?? []) {
    if (p.apiKey && p.apiKey.length >= 8) secretosOcultos.push(p.apiKey);
  }

  const pregunta = sanearTextoTorneo(req.pregunta, MAX_CHARS_PREGUNTA_TORNEO, secretosOcultos);
  const dominio = req.dominio ?? inferirDominioTorneo(pregunta);
  const lenguajeBase = inferirLenguajeTorneo(pregunta, req.lenguaje);

  if (!pregunta) {
    const artVacio = compilarArtefactoInteractivoSeguro({
      tipo: "tablero-comparativo",
      titulo: "Torneo Multi-Modelo Nube (sin pregunta)",
      unidad: "Elo",
      barras: [],
      tokenOculto: deps.tokenOculto,
    });
    const sha = await sha256Rust(JSON.stringify({ ok: false, version: VERSION_TORNEO_NUBE_V3 }), deps.opcionesRust);
    return {
      ok: false,
      version: VERSION_TORNEO_NUBE_V3,
      sinGpuLocal: true,
      politicaHardware: "cero-gpu-local",
      pregunta: "",
      dominio,
      lenguaje: lenguajeBase,
      ganadorId: null,
      casaGanadora: null,
      consensoPct: 0,
      participantes: [],
      comparacionesTotales: 0,
      casasNubeConsultadas: [],
      bloqueadosPoliticaLocal: 0,
      descalificadosSeguridad: 0,
      reglaAceCurada: null,
      motorTorneoRust: sha.motorActivo,
      modoConexionRust: sha.modoConexion,
      latenciaRustUs: sha.latenciaRustUs,
      costeTotalUsd: 0,
      duracionTotalMs: Math.max(1, Date.now() - t0),
      artefactoComparativo: artVacio,
      reciboSha256: sha.sha256,
      error: "Debes proporcionar una pregunta concreta para ejecutar el torneo verificado.",
    };
  }

  const playbook = deps.playbookAce ?? obtenerPlaybookAceGlobal();
  const reglasAcePrevias = playbook.seleccionarReglasPlaybook(pregunta, 3);
  const contextoAce =
    reglasAcePrevias.length > 0
      ? `\nReglas verificadas Playbook ACE:\n${reglasAcePrevias.map((r) => `- ${r.estrategia}`).join("\n")}`
      : "";

  // Construir catálogo de candidatos (estrictamente CERO GPU local)
  const planSandbox = construirEstrategiasSandboxVerificables(pregunta, lenguajeBase, req.pruebas);
  const pruebasBase: readonly PruebaPoliglotaV3[] =
    req.pruebas && req.pruebas.length > 0 ? req.pruebas : planSandbox.pruebas;

  const colaParticipantes: ParticipanteTorneoEntradaV3[] = [];
  if (Array.isArray(req.participantes) && req.participantes.length > 0) {
    colaParticipantes.push(...req.participantes.slice(0, MAX_PARTICIPANTES_TORNEO_NUBE));
  } else {
    // 1. Casas de nube explícitas o detectadas por API keys en env (cuando `permitirLlmNube === true`)
    if (req.permitirLlmNube) {
      const casasSolicitadas: readonly ConfigCasaNubeTorneoV3[] =
        Array.isArray(req.casasNube) && req.casasNube.length > 0
          ? req.casasNube
          : PROVEEDORES_NUBE_PERMITIDOS_TORNEO.filter((prov) => {
              const keyEnv = env[ENV_LLAVE_NUBE[prov]];
              return typeof keyEnv === "string" && keyEnv.trim().length >= 8;
            }).map((prov) => ({
              id: `nube-${prov}`,
              casa: prov,
              proveedor: prov,
              modelo: MODELO_DEFECTO_NUBE[prov],
              estrategia: `nube-https-${prov}`,
            }));

      for (const cfg of casasSolicitadas.slice(0, 6)) {
        const provNorm = String(cfg.proveedor ?? "").trim().toLowerCase();
        const idCand = sanearTextoTorneo(cfg.id ?? `nube-${provNorm}`, 48, secretosOcultos) || "nube-casa";
        colaParticipantes.push({
          id: idCand,
          casa: sanearTextoTorneo(cfg.casa ?? provNorm, 48, secretosOcultos) || provNorm,
          origen: "nube-https",
          proveedorNube: cfg.proveedor,
          modelo:
            cfg.modelo ??
            (CONJUNTO_PROVEEDORES_NUBE.has(provNorm)
              ? MODELO_DEFECTO_NUBE[provNorm as ProveedorNubeTorneoV3]
              : "modelo-nube"),
          endpoint: cfg.endpoint,
          apiKey: cfg.apiKey,
          estrategia: cfg.estrategia ?? `nube-https-${provNorm}`,
          lenguaje: lenguajeBase,
        });
      }
    }

    // 2. Si hay menos de 2 candidatos de nube activos, completar con estrategias deterministas en sandbox
    if (colaParticipantes.length < 2) {
      for (const est of planSandbox.participantes) {
        if (colaParticipantes.length >= MAX_PARTICIPANTES_TORNEO_NUBE) break;
        colaParticipantes.push(est);
      }
    }
  }

  const casasNubeConsultadas: string[] = [];
  let bloqueadosPoliticaLocal = 0;

  interface EvaluacionIntermedia {
    readonly id: string;
    readonly casa: string;
    readonly origen: "nube-https" | "sandbox-estrategia" | "bloqueado-politica";
    readonly proveedorNube: ProveedorNubeTorneoV3 | null;
    readonly modelo: string;
    readonly estrategia: string;
    readonly lenguaje: LenguajePoliglotaV3;
    readonly seguro: boolean;
    readonly motivoDescalificacion?: string;
    readonly hallazgosSeguridad: readonly HallazgoAuditoriaRustV3[];
    readonly pruebasPasadas: number;
    readonly pruebasTotales: number;
    readonly calidad: number;
    readonly latenciaMs: number;
    readonly costeUsd: number;
    readonly motorSandbox?: string;
    readonly codigoVerificado?: string;
    readonly salidaResumen: string;
    readonly latenciaAuditoriaRustUs: number;
  }

  const evaluarParticipante = async (
    entrada: ParticipanteTorneoEntradaV3,
    indice: number,
  ): Promise<EvaluacionIntermedia> => {
    const id =
      sanearTextoTorneo(entrada.id, 64, secretosOcultos).replace(/[^a-zA-Z0-9._-]/g, "-") ||
      `part-${indice + 1}`;
    const casa = sanearTextoTorneo(entrada.casa, 64, secretosOcultos) || `casa-${indice + 1}`;
    const estrategia =
      sanearTextoTorneo(entrada.estrategia ?? "verificada", 80, secretosOcultos) || "verificada";
    const lenguaje = inferirLenguajeTorneo(pregunta, entrada.lenguaje ?? lenguajeBase);

    // 1. Guardia dura CERO GPU local en proveedor/endpoint
    let proveedorValidado: ProveedorNubeTorneoV3 | null = null;
    let endpointValidado: string | undefined;

    if (entrada.proveedorNube !== undefined || entrada.endpoint !== undefined) {
      const checkPolitica = validarProveedorNubeSinGpuLocal(
        entrada.proveedorNube ?? "desconocido",
        entrada.endpoint,
      );
      if (!checkPolitica.permitido) {
        if (checkPolitica.violacionGpuLocal) bloqueadosPoliticaLocal++;
        return {
          id,
          casa,
          origen: "bloqueado-politica",
          proveedorNube: null,
          modelo: sanearTextoTorneo(entrada.modelo ?? "bloqueado", 64, secretosOcultos),
          estrategia,
          lenguaje,
          seguro: false,
          motivoDescalificacion: sanearTextoTorneo(checkPolitica.motivo, 220, secretosOcultos),
          hallazgosSeguridad: [
            {
              severidad: "critica",
              regla: checkPolitica.violacionGpuLocal ? "politica-cero-gpu-local" : "endpoint-nube-prohibido",
              detalle: sanearTextoTorneo(checkPolitica.motivo, 200, secretosOcultos),
            },
          ],
          pruebasPasadas: 0,
          pruebasTotales: pruebasBase.length,
          calidad: 0,
          latenciaMs: 1,
          costeUsd: 0,
          salidaResumen: sanearTextoTorneo(checkPolitica.motivo, 220, secretosOcultos),
          latenciaAuditoriaRustUs: 0,
        };
      }
      proveedorValidado = checkPolitica.proveedor;
      endpointValidado = checkPolitica.endpointSeguro;
    }

    let codigoFinal = typeof entrada.codigo === "string" ? entrada.codigo : "";
    let costeUsd = Number.isFinite(entrada.costeUsd) && (entrada.costeUsd ?? 0) >= 0 ? entrada.costeUsd! : 0;
    let latenciaLlmMs =
      Number.isFinite(entrada.latenciaModeloMs) && (entrada.latenciaModeloMs ?? 0) >= 0
        ? entrada.latenciaModeloMs!
        : 0;
    let modeloEtiqueta = sanearTextoTorneo(
      entrada.modelo ?? (proveedorValidado ? MODELO_DEFECTO_NUBE[proveedorValidado] : "sandbox-verificado"),
      64,
      secretosOcultos,
    );
    let origen: "nube-https" | "sandbox-estrategia" =
      entrada.origen === "nube-https" || proveedorValidado !== null
        ? "nube-https"
        : "sandbox-estrategia";

    // 2. Si no viene código pre-inyectado y hay proveedor nube válido, consultar HTTPS oficial
    if (!codigoFinal && !entrada.archivos && proveedorValidado) {
      const apiKeyEfectiva =
        entrada.apiKey ?? env[ENV_LLAVE_NUBE[proveedorValidado]] ?? "";
      if (!apiKeyEfectiva || apiKeyEfectiva.trim().length < 8) {
        return {
          id,
          casa,
          origen: "nube-https",
          proveedorNube: proveedorValidado,
          modelo: modeloEtiqueta,
          estrategia,
          lenguaje,
          seguro: true,
          pruebasPasadas: 0,
          pruebasTotales: pruebasBase.length,
          calidad: 0,
          latenciaMs: 1,
          costeUsd: 0,
          hallazgosSeguridad: [],
          salidaResumen: `Sin llave API (${ENV_LLAVE_NUBE[proveedorValidado]}) para consultar ${proveedorValidado}.`,
          latenciaAuditoriaRustUs: 0,
        };
      }

      casasNubeConsultadas.push(`${proveedorValidado}:${modeloEtiqueta}`);
      const respNube = await invocarModeloCompatible(
        {
          proveedor: proveedorValidado as ProveedorCompatibleV3,
          endpoint: endpointValidado,
          modelo: modeloEtiqueta,
          apiKey: apiKeyEfectiva,
          sistema: `Responde únicamente con un bloque de código ${lenguaje} limpio, determinista, seguro y sin red.${contextoAce}`,
          prompt: `Resuelve en ${lenguaje}: ${pregunta}`,
          timeoutMs: req.timeoutNubeMs ?? 5_000,
        },
        {
          fetchImpl: deps.fetchImpl,
          env,
          resolverDns: deps.resolverDns,
        },
      );

      latenciaLlmMs += respNube.duracionMs;
      costeUsd += respNube.costeUsd;

      if (!respNube.ok) {
        return {
          id,
          casa,
          origen: "nube-https",
          proveedorNube: proveedorValidado,
          modelo: modeloEtiqueta,
          estrategia,
          lenguaje,
          seguro: true,
          pruebasPasadas: 0,
          pruebasTotales: pruebasBase.length,
          calidad: 0,
          latenciaMs: Math.max(1, latenciaLlmMs),
          costeUsd,
          hallazgosSeguridad: [],
          salidaResumen: sanearTextoTorneo(respNube.error ?? "Error consultando casa en la nube.", 220, secretosOcultos),
          latenciaAuditoriaRustUs: 0,
        };
      }

      const extraido = extraerBloqueCodigoDeTexto(respNube.texto, lenguaje);
      codigoFinal = extraido?.codigo ?? respNube.texto;
    }

    const archivoEntrada = entrada.entrada ?? nombreArchivoEntrada(lenguaje);
    const archivosEjecucion: Record<string, string> = entrada.archivos
      ? { ...entrada.archivos }
      : { [archivoEntrada]: codigoFinal };
    const textoAuditoria = Object.values(archivosEjecucion).join("\n\n");

    // 3. Auditoría estática Rust fail-closed antes de ejecutar en sandbox
    const auditRust = await auditarCodigoRust(
      { codigo: textoAuditoria, lenguaje },
      deps.opcionesRust,
    );

    const hallazgosLimpios: readonly HallazgoAuditoriaRustV3[] = auditRust.hallazgos.map((h) => ({
      severidad: h.severidad,
      regla: sanearTextoTorneo(h.regla, 64, secretosOcultos),
      detalle: sanearTextoTorneo(h.detalle, 200, secretosOcultos),
    }));

    if (!auditRust.seguro) {
      const primerMotivo = hallazgosLimpios[0]
        ? `${hallazgosLimpios[0].regla}: ${hallazgosLimpios[0].detalle}`
        : "código bloqueado por auditoría estática Rust";
      return {
        id,
        casa,
        origen,
        proveedorNube: proveedorValidado,
        modelo: modeloEtiqueta,
        estrategia,
        lenguaje,
        seguro: false,
        motivoDescalificacion: `Descalificado por seguridad Rust — ${primerMotivo}`,
        hallazgosSeguridad: hallazgosLimpios,
        pruebasPasadas: 0,
        pruebasTotales: pruebasBase.length,
        calidad: 0,
        latenciaMs: Math.max(1, Math.round(latenciaLlmMs + auditRust.latenciaRustUs / 1_000)),
        costeUsd,
        salidaResumen: `Bloqueado fail-closed antes de sandbox: ${primerMotivo}`,
        latenciaAuditoriaRustUs: auditRust.latenciaRustUs,
      };
    }

    // 4. Ejecución verificable real en Sandbox Políglota (pruebas + casos borde)
    const resSandbox = await ejecutarEnSandboxPoliglota({
      lenguaje,
      archivos: archivosEjecucion,
      entrada: archivoEntrada,
      pruebas: pruebasBase,
      timeoutMs: req.timeoutSandboxMs ?? 1_500,
    });

    const bloqueadoSeguridadSandbox = resSandbox.motivoBloqueo === "seguridad";
    if (bloqueadoSeguridadSandbox) {
      const detalle = sanearTextoTorneo(
        resSandbox.error ?? "violación de aislamiento detectada en sandbox",
        200,
        secretosOcultos,
      );
      return {
        id,
        casa,
        origen,
        proveedorNube: proveedorValidado,
        modelo: modeloEtiqueta,
        estrategia,
        lenguaje,
        seguro: false,
        motivoDescalificacion: `Descalificado por sandbox — ${detalle}`,
        hallazgosSeguridad: [
          ...hallazgosLimpios,
          { severidad: "critica", regla: "sandbox-seguridad", detalle },
        ],
        pruebasPasadas: 0,
        pruebasTotales: Math.max(pruebasBase.length, resSandbox.pruebasCorridas),
        calidad: 0,
        latenciaMs: Math.max(1, Math.round(latenciaLlmMs + resSandbox.duracionMs)),
        costeUsd,
        motorSandbox: resSandbox.motor,
        salidaResumen: `Bloqueado por sandbox: ${detalle}`,
        latenciaAuditoriaRustUs: auditRust.latenciaRustUs,
      };
    }

    const pruebasTotales = Math.max(pruebasBase.length, resSandbox.pruebasCorridas);
    const pruebasPasadas = resSandbox.pruebasPasadas;
    const latenciaTotalMs = Math.max(1, Math.round(latenciaLlmMs + resSandbox.duracionMs));

    const tasaPruebas =
      pruebasTotales > 0 ? pruebasPasadas / pruebasTotales : resSandbox.ok ? 1 : 0;
    const robustez =
      (resSandbox.ok ? 12 : 0) + (resSandbox.stderr.trim().length === 0 ? 8 : 2);
    const eficiencia = Math.max(0, Math.min(15, 15 - latenciaTotalMs / 250));
    const calidad = Number((tasaPruebas * 65 + robustez + eficiencia).toFixed(2));

    const salidaResumen = resSandbox.ok
      ? `PASS ${pruebasPasadas}/${pruebasTotales} (${resSandbox.motor}, ${resSandbox.duracionMs} ms)`
      : sanearTextoTorneo(
          `FALLO ${pruebasPasadas}/${pruebasTotales}: ${resSandbox.error ?? resSandbox.stderr ?? "error de ejecución"}`,
          220,
          secretosOcultos,
        );

    return {
      id,
      casa,
      origen,
      proveedorNube: proveedorValidado,
      modelo: modeloEtiqueta,
      estrategia,
      lenguaje,
      seguro: true,
      hallazgosSeguridad: hallazgosLimpios,
      pruebasPasadas,
      pruebasTotales,
      calidad,
      latenciaMs: latenciaTotalMs,
      costeUsd,
      motorSandbox: resSandbox.motor,
      codigoVerificado: sanearCodigoTorneo(codigoFinal || textoAuditoria, 2_400, secretosOcultos),
      salidaResumen,
      latenciaAuditoriaRustUs: auditRust.latenciaRustUs,
    };
  };

  // Ejecutar evaluaciones en paralelo (nube HTTPS whitelisted + sandbox políglota real)
  const evaluaciones = await Promise.all(
    colaParticipantes.map((entrada, idx) => evaluarParticipante(entrada, idx)),
  );

  // Construir payload exacto para `evaluarTorneoVerificadoRust` (`calidad` normalizada en [0, 1])
  const entradasRust: readonly ParticipanteTorneoEntradaRustV3[] = evaluaciones.map((e) => ({
    id: e.id,
    casa: e.casa,
    pruebasPasadas: e.pruebasPasadas,
    pruebasTotales: Math.max(1, e.pruebasTotales),
    calidad: e.seguro ? Number(Math.max(0, Math.min(1, e.calidad / 100)).toFixed(4)) : 0,
    latenciaMs: e.latenciaMs,
    costeUsd: e.costeUsd,
    seguro: e.seguro,
  }));

  const comparaciones = construirComparacionesPareadas(evaluaciones);
  const resTorneoRust = await evaluarTorneoVerificadoRust(
    { participantes: entradasRust, comparaciones },
    deps.opcionesRust,
  );

  const mapaRank = new Map(resTorneoRust.ranking.map((r) => [r.id, r]));
  const mapaEval = new Map(evaluaciones.map((e) => [e.id, e]));

  // Guardia fail-closed adicional: jamás coronar un participante inseguro
  const candidatoGanadorRust = resTorneoRust.ganadorId
    ? mapaEval.get(resTorneoRust.ganadorId)
    : undefined;
  const ganadorSeguro =
    candidatoGanadorRust && candidatoGanadorRust.seguro
      ? candidatoGanadorRust
      : evaluaciones
          .filter((e) => e.seguro)
          .sort((a, b) => {
            const ra = mapaRank.get(a.id);
            const rb = mapaRank.get(b.id);
            return (rb?.elo ?? 0) - (ra?.elo ?? 0);
          })[0] ?? null;

  const ganadorId = ganadorSeguro?.id ?? null;

  const participantesFinal: ParticipanteTorneoResultadoV3[] = evaluaciones
    .map((e): ParticipanteTorneoResultadoV3 => {
      const r = mapaRank.get(e.id);
      const descalificado = !e.seguro || Boolean(r?.descalificado);
      return {
        id: e.id,
        casa: e.casa,
        origen: e.origen,
        proveedorNube: e.proveedorNube,
        modelo: e.modelo,
        estrategia: e.estrategia,
        lenguaje: e.lenguaje,
        seguro: e.seguro,
        descalificado,
        ...(e.motivoDescalificacion ? { motivoDescalificacion: e.motivoDescalificacion } : {}),
        hallazgosSeguridad: e.hallazgosSeguridad,
        pruebasPasadas: e.pruebasPasadas,
        pruebasTotales: e.pruebasTotales,
        calidad: e.calidad,
        elo: descalificado ? 0 : Number((r?.elo ?? 1500).toFixed(2)),
        wilsonInferior: descalificado ? 0 : Number((r?.wilsonInferior ?? 0).toFixed(4)),
        puntajePareto: descalificado ? 0 : Number((r?.puntajePareto ?? 0).toFixed(4)),
        enFronteraPareto: descalificado ? false : Boolean(r?.enFronteraPareto),
        ganador: ganadorId !== null && e.id === ganadorId,
        latenciaMs: e.latenciaMs,
        costeUsd: Number(e.costeUsd.toFixed(6)),
        ...(e.motorSandbox ? { motorSandbox: e.motorSandbox } : {}),
        ...(e.codigoVerificado ? { codigoVerificado: e.codigoVerificado } : {}),
        salidaResumen: e.salidaResumen,
      };
    })
    .sort((a, b) => {
      if (a.descalificado !== b.descalificado) return a.descalificado ? 1 : -1;
      if (a.ganador !== b.ganador) return a.ganador ? -1 : 1;
      return b.elo - a.elo || b.calidad - a.calidad;
    });

  // Curar lección ganadora en Playbook ACE cuando el ganador está verificado y pasó pruebas
  let reglaAceCurada: ReglaPlaybookAceV3 | null = null;
  const ganadorFinal = participantesFinal.find((p) => p.ganador && p.seguro);
  if (
    req.curarPlaybook !== false &&
    ganadorFinal &&
    ganadorFinal.pruebasPasadas > 0 &&
    ganadorFinal.pruebasPasadas === ganadorFinal.pruebasTotales
  ) {
    const estrategiaLeccion = sanearTextoTorneo(
      `En ${dominio} (${ganadorFinal.lenguaje}), priorizar la estrategia '${ganadorFinal.estrategia}' verificada en torneo (${ganadorFinal.pruebasPasadas}/${ganadorFinal.pruebasTotales} pruebas, Elo ${ganadorFinal.elo.toFixed(0)}, 0 GPU local).`,
      220,
      secretosOcultos,
    );
    const curada = playbook.curarDeltaPlaybook({
      dominio,
      estrategia: estrategiaLeccion,
      origen: "curada-por-benchmark",
    });
    if (curada.ok && curada.regla) {
      reglaAceCurada = curada.regla;
    }
    if (reglasAcePrevias.length > 0) {
      playbook.registrarResultadoReglas(
        reglasAcePrevias.map((r) => r.id),
        true,
      );
    }
  }

  const artefactoComparativo = compilarArtefactoInteractivoSeguro({
    tipo: "tablero-comparativo",
    titulo: `Torneo Verificado (0 GPU local) · ${pregunta.slice(0, 64)}`,
    descripcion: `Ranking Bradley-Terry Elo y frontera Pareto (${resTorneoRust.motorActivo}) con descalificación fail-closed de candidatos inseguros.`,
    unidad: "Elo",
    barras: participantesFinal.map((p) => ({
      etiqueta: `${p.casa}${p.descalificado ? " [DESCALIF.]" : p.ganador ? " ★" : ""}`,
      valor: p.descalificado ? 0 : p.elo,
      categoria: p.origen,
    })),
    tokenOculto: deps.tokenOculto,
  });

  const descalificadosSeguridad = participantesFinal.filter((p) => !p.seguro).length;
  const costeTotalUsd = Number(
    participantesFinal.reduce((acc, p) => acc + p.costeUsd, 0).toFixed(6),
  );
  const latenciaTotalRustUs =
    resTorneoRust.latenciaRustUs +
    evaluaciones.reduce((acc, e) => acc + e.latenciaAuditoriaRustUs, 0);

  const selloPayload = JSON.stringify({
    version: VERSION_TORNEO_NUBE_V3,
    sinGpuLocal: true,
    pregunta,
    ganadorId,
    consensoPct: resTorneoRust.consensoPct,
    torneoSha: resTorneoRust.sha256,
    artefactoSha: artefactoComparativo.sha256,
    participantes: participantesFinal.map((p) => ({
      id: p.id,
      seguro: p.seguro,
      descalificado: p.descalificado,
      elo: p.elo,
      pruebas: `${p.pruebasPasadas}/${p.pruebasTotales}`,
    })),
  });
  const recibo = await sha256Rust(selloPayload, deps.opcionesRust);

  return {
    ok: ganadorId !== null,
    version: VERSION_TORNEO_NUBE_V3,
    sinGpuLocal: true,
    politicaHardware: "cero-gpu-local",
    pregunta,
    dominio,
    lenguaje: lenguajeBase,
    ganadorId,
    casaGanadora: ganadorFinal?.casa ?? null,
    consensoPct: resTorneoRust.consensoPct,
    participantes: participantesFinal,
    comparacionesTotales: comparaciones.length,
    casasNubeConsultadas,
    bloqueadosPoliticaLocal,
    descalificadosSeguridad,
    reglaAceCurada,
    motorTorneoRust: resTorneoRust.motorActivo,
    modoConexionRust: resTorneoRust.modoConexion,
    latenciaRustUs: latenciaTotalRustUs + recibo.latenciaRustUs,
    costeTotalUsd,
    duracionTotalMs: Math.max(1, Date.now() - t0),
    artefactoComparativo,
    reciboSha256: recibo.sha256,
  };
}
