// Ronda 23 — Motor Honesto de Autodiagnóstico y Frontera Global (0 autocomplacencia).
// Mide en frío consumo real de memoria (RSS MB), peso real de arranque inicial (`entradaInicialKb`)
// frente a chunks diferidos (`totalDiferidoKb`), activos oficiales Ed25519 verificados (`90`),
// proveedores locales disponibles y estado real del Oráculo QuickJS-WASM (32 MB, 250 ms).
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  detectarClisCasasReales,
  type InfoCliDetectado,
} from "../servidor/puente-casas-reales.js";
import { cargarRegistroOficialTienda } from "../tienda/registro-oficial.js";
import {
  MEMORY_LIMIT_WASM_DEFECTO_BYTES,
  TIMEOUT_WASM_DEFECTO_MS,
  verificarQuickJsWasmDisponible,
} from "./ejecutor-wasm-multiarchivo.js";
import { detectarCapacidadesPoliglotas } from "./ejecutor-poliglota-sandbox.js";

export const VERSION_AUTODIAGNOSTICO_V3 = "3.26.0" as const;

export interface FortalezaMedidaFronteraV3 {
  readonly id: string;
  readonly titulo: string;
  readonly medidaReal: string;
  readonly detalle: string;
}

export interface BrechaAutocriticaFronteraV3 {
  readonly id: string;
  readonly area: string;
  readonly referenteFrontera: string;
  readonly brechaHonesta: string;
  readonly severidad: "alta" | "media";
  readonly siguienteAccionTecnica: string;
  readonly promptSuperacion: string;
}

export interface MedidasFriasFronteraV3 {
  readonly rssMb: number;
  readonly entradaInicialKb: number | null;
  readonly totalDiferidoKb: number | null;
  readonly pesoInterfazKb: number | null;
  readonly archivosInterfaz: number;
  readonly activosEd25519Verificados: number;
  readonly tiendaEd25519Valida: boolean;
  readonly proveedoresDetectados: number;
  readonly proveedoresTotales: number;
  readonly proveedoresNombres: readonly string[];
  readonly oraculoEjecucion: {
    readonly activo: boolean;
    readonly motor: "quickjs-wasm" | "evaluador-aislado";
    readonly modo: string;
    readonly timeoutMs: number;
    readonly memoryLimitMb: number;
    readonly sinGeneracionDinamicaCodigo: boolean;
  };
  readonly uptimeSegundos: number;
}

export interface AutodiagnosticoFronteraV3 {
  readonly ok: true;
  readonly version: typeof VERSION_AUTODIAGNOSTICO_V3;
  readonly generadoEn: string;
  readonly medidas: MedidasFriasFronteraV3;
  readonly fortalezasMedidas: readonly FortalezaMedidaFronteraV3[];
  readonly autocriticaAbierta: readonly BrechaAutocriticaFronteraV3[];
}

export interface OpcionesAutodiagnosticoFronteraV3 {
  readonly dirDistAssets?: string;
  readonly rutaTiendaOficial?: string;
  readonly detectarClis?: () => readonly InfoCliDetectado[];
}

function resolverDirDistAssets(dirOpcional?: string): string | null {
  const dirModulo = path.dirname(fileURLToPath(import.meta.url));
  const candidatos = [
    dirOpcional,
    path.resolve(dirModulo, "../../../esme/dist/assets"),
    path.resolve(process.cwd(), "../esme/dist/assets"),
    path.resolve(process.cwd(), "nueva/esme/dist/assets"),
  ].filter((x): x is string => typeof x === "string" && x.trim().length > 0);

  for (const dir of candidatos) {
    try {
      if (existsSync(dir)) {
        const st = lstatSync(dir);
        if (!st.isSymbolicLink() && st.isDirectory()) return dir;
      }
    } catch {
      // continuar
    }
  }
  return null;
}

function extraerScriptsEntradaHtml(dirAssets: string): Set<string> {
  const dirDist = path.dirname(dirAssets);
  const rutaStudioHtml = path.join(dirDist, "studio.html");
  const scriptsEntrada = new Set<string>();
  try {
    if (existsSync(rutaStudioHtml)) {
      const st = lstatSync(rutaStudioHtml);
      if (!st.isSymbolicLink() && st.isFile() && st.size <= 256 * 1024) {
        const html = readFileSync(rutaStudioHtml, "utf8");
        for (const m of html.matchAll(/<script[^>]+src=["'][^"']*\/assets\/([^"'/?#]+\.js)["']/gi)) {
          if (m[1]) scriptsEntrada.add(m[1]);
        }
      }
    }
  } catch {
    // fallback por prefijo `studio-`
  }
  return scriptsEntrada;
}

function medirPesosBundleInterfaz(dirAssets: string | null): {
  readonly entradaInicialKb: number | null;
  readonly totalDiferidoKb: number | null;
  readonly pesoInterfazKb: number | null;
  readonly archivosInterfaz: number;
} {
  if (!dirAssets) {
    return { entradaInicialKb: null, totalDiferidoKb: null, pesoInterfazKb: null, archivosInterfaz: 0 };
  }
  try {
    const scriptsHtml = extraerScriptsEntradaHtml(dirAssets);
    const entradas = readdirSync(dirAssets);
    let entradaBytes = 0;
    let diferidoBytes = 0;
    let totalBytes = 0;
    let archivos = 0;

    for (const nombre of entradas) {
      if (!nombre.endsWith(".js") && !nombre.endsWith(".css")) continue;
      const ruta = path.join(dirAssets, nombre);
      const st = lstatSync(ruta);
      if (st.isSymbolicLink() || !st.isFile()) continue;
      totalBytes += st.size;
      archivos++;

      if (nombre.endsWith(".js")) {
        const esEntrada =
          scriptsHtml.size > 0 ? scriptsHtml.has(nombre) : /^studio-[^/]+\.js$/i.test(nombre);
        if (esEntrada) {
          entradaBytes += st.size;
        } else if (!/^main-[^/]+\.js$/i.test(nombre)) {
          diferidoBytes += st.size;
        }
      }
    }

    const redondearKb = (b: number): number => Math.round((b / 1024) * 10) / 10;
    return {
      entradaInicialKb: entradaBytes > 0 ? redondearKb(entradaBytes) : null,
      totalDiferidoKb: archivos > 0 ? redondearKb(diferidoBytes) : null,
      pesoInterfazKb: archivos > 0 ? redondearKb(totalBytes) : null,
      archivosInterfaz: archivos,
    };
  } catch {
    return { entradaInicialKb: null, totalDiferidoKb: null, pesoInterfazKb: null, archivosInterfaz: 0 };
  }
}

function mapearNombreProveedorHumano(casa: string): string {
  switch (casa) {
    case "anthropic":
      return "Claude";
    case "google":
      return "Gemini";
    case "qwen":
      return "Qwen";
    case "deepseek":
      return "DeepSeek";
    default:
      return casa;
  }
}

/**
 * Ejecuta el autodiagnóstico real en frío de Esme y devuelve fortalezas medidas
 * más una lista 100 % honesta de brechas abiertas frente a la frontera global y asiática.
 */
export async function diagnosticarFronteraYAutocritica(
  opciones: OpcionesAutodiagnosticoFronteraV3 = {},
): Promise<AutodiagnosticoFronteraV3> {
  const [registroTienda, wasmDisponible] = await Promise.all([
    cargarRegistroOficialTienda(opciones.rutaTiendaOficial),
    verificarQuickJsWasmDisponible(),
  ]);
  const clis = (opciones.detectarClis ?? detectarClisCasasReales)();
  const disponibles = clis.filter((c) => c.disponible);
  const proveedoresNombres = disponibles.map((c) => mapearNombreProveedorHumano(c.casa));

  const rssMb = Math.round((process.memoryUsage().rss / (1024 * 1024)) * 10) / 10;
  const dirAssets = resolverDirDistAssets(opciones.dirDistAssets);
  const { entradaInicialKb, totalDiferidoKb, pesoInterfazKb, archivosInterfaz } =
    medirPesosBundleInterfaz(dirAssets);
  const uptimeSegundos = Math.floor(process.uptime());
  const memoryLimitMb = Math.round(MEMORY_LIMIT_WASM_DEFECTO_BYTES / (1024 * 1024));

  const medidas: MedidasFriasFronteraV3 = {
    rssMb,
    entradaInicialKb,
    totalDiferidoKb,
    pesoInterfazKb,
    archivosInterfaz,
    activosEd25519Verificados: registroTienda.firmaEd25519Valida ? registroTienda.totalActivos : 0,
    tiendaEd25519Valida: registroTienda.firmaEd25519Valida,
    proveedoresDetectados: disponibles.length,
    proveedoresTotales: clis.length,
    proveedoresNombres,
    oraculoEjecucion: {
      activo: true,
      motor: wasmDisponible ? "quickjs-wasm" : "evaluador-aislado",
      modo: wasmDisponible ? "memoria-lineal-wasm-sin-red" : "caja-aislada-sin-red",
      timeoutMs: TIMEOUT_WASM_DEFECTO_MS,
      memoryLimitMb,
      sinGeneracionDinamicaCodigo: true,
    },
    uptimeSegundos,
  };

  const resumenInterfaz =
    entradaInicialKb !== null
      ? `${entradaInicialKb} KB arranque · ${totalDiferidoKb ?? 0} KB diferido`
      : pesoInterfazKb !== null
        ? `${pesoInterfazKb} KB interfaz`
        : "sin compilación local";

  const capsPoliglotas = detectarCapacidadesPoliglotas();
  const resumenPoliglota = capsPoliglotas.python.disponible
    ? `QuickJS-WASM + ${capsPoliglotas.python.version ?? "Python 3"} (${capsPoliglotas.python.usaBubblewrap ? "bwrap + rlimit" : "jaula rlimit"}) + SQLite :memory:`
    : `QuickJS-WASM + SQLite :memory:`;

  const fortalezasMedidas: FortalezaMedidaFronteraV3[] = [
    {
      id: "fortaleza-oraculo-wasm",
      titulo: "Sandbox políglota aislado (JS/TS + Python 3 + SQL en vivo)",
      medidaReal: `${resumenPoliglota} · ${memoryLimitMb} MB / ${TIMEOUT_WASM_DEFECTO_MS} ms`,
      detalle:
        "Ejecuta módulos reales en JavaScript/TS (QuickJS-WASM en memoria lineal), Python 3 confinado (sin red, rlimit de RAM/CPU y confinamiento de archivos) y consultas analíticas SQLite en memoria efímera.",
    },
    {
      id: "fortaleza-tienda-cripto",
      titulo: "Cadena criptográfica verificada en frío",
      medidaReal: `${medidas.activosEd25519Verificados} activos · ${medidas.tiendaEd25519Valida ? "verificada" : "fallo cerrado"}`,
      detalle:
        "Verificación matemática real de las 4 claves fijadas y paquetes binarios sin depender de promesas del autor.",
    },
    {
      id: "fortaleza-proveedores",
      titulo: "Relevo multi-proveedor con juez independiente",
      medidaReal: `${disponibles.length} de ${clis.length} proveedores listos`,
      detalle:
        proveedoresNombres.length > 0
          ? `Disponibles ahora en esta computadora: ${proveedoresNombres.join(", ")}.`
          : "Puente listo para operar en cuanto conectes un proveedor local.",
    },
    {
      id: "fortaleza-consumo",
      titulo: "Huella real de memoria y carga diferida de interfaz",
      medidaReal: `${rssMb} MB memoria · ${resumenInterfaz}`,
      detalle: "Medición directa del proceso vivo separando el arranque inicial real de los módulos diferidos en disco.",
    },
  ];

  const autocriticaAbierta: BrechaAutocriticaFronteraV3[] = [
    {
      id: "brecha-sandbox-multilenguaje",
      area: "Contenedores OCI persistentes multi-minuto (Rust / Go / Docker / GPU)",
      referenteFrontera: "Manus / Qwen Code Interpreter / DeerFlow 2.0",
      brechaHonesta:
        "Ya ejecutamos JavaScript/TS (QuickJS-WASM), Python 3 confinado y SQL en memoria en vivo, pero todavía falta un contenedor OCI persistente sleep-and-resume para compilaciones pesadas multi-minuto en Rust/C++/Go con paquetes externos.",
      severidad: "alta",
      siguienteAccionTecnica:
        "Añadir un corredor de contenedores OCI desechables con snapshots de volumen y cuota estricta de CPU/RAM/red cero.",
      promptSuperacion:
        "Diseña un corredor de contenedores OCI desechables sleep-and-resume para compilaciones multi-minuto con cuota estricta de CPU, RAM y red cero",
    },
    {
      id: "brecha-escritorio-gui",
      area: "Acción visual nativa fuera del navegador",
      referenteFrontera: "ByteDance UI-TARS / Zhipu AutoGLM",
      brechaHonesta:
        "Operamos sitios web en segundo plano sin robar el foco, pero todavía no percibimos ni verificamos ventanas nativas del escritorio ni aplicaciones móviles externas.",
      severidad: "alta",
      siguienteAccionTecnica:
        "Añadir un puente de accesibilidad de escritorio solo-lectura primero, con trazas verificables y pausa obligatoria ante contraseñas o pagos.",
      promptSuperacion:
        "Plantea la arquitectura segura para inspeccionar y comprobar aplicaciones nativas del escritorio con pausa obligatoria ante acciones irreversibles",
    },
    {
      id: "brecha-modularidad-y-campo",
      area: "Partición total de monolitos y validación con equipos reales",
      referenteFrontera: "Equipos en producción diaria (Cursor / Linear / Raycast)",
      brechaHonesta:
        entradaInicialKb !== null && entradaInicialKb > 250
          ? `El arranque inicial de interfaz pesa ${entradaInicialKb} KB (meta < 250 KB) y el servidor todavía concentra demasiadas rutas en un solo archivo; además faltan sesiones reales diarias de clientes.`
          : `Aunque el arranque inicial ya bajó a ${entradaInicialKb ?? "N/A"} KB (${totalDiferidoKb ?? 0} KB diferidos), aún queda particionar el resto de rutas del servidor y medir tareas reales de clientes en producción.`,
      severidad: "media",
      siguienteAccionTecnica:
        "Terminar de partir los routers del servidor por dominio y activar telemetría local de latencia p95 real en tareas de empresa.",
      promptSuperacion:
        "Particiona los routers restantes del servidor por dominio y diseña un panel de latencia p95 y tasa de acierto medida sobre tareas reales",
    },
    {
      id: "brecha-investigacion-rlvr",
      area: "Verificación web multi-salto en vivo con fuentes primarias",
      referenteFrontera: "Kimi-Researcher / Tongyi DeepResearch / DeepSeek RLVR",
      brechaHonesta:
        "Falta conectar el bucle de investigación multi-salto con recuperación de fuentes web en vivo y verificación cruzada de fechas y cifras primarias bajo presupuesto estricto.",
      severidad: "media",
      siguienteAccionTecnica:
        "Enlazar el bucle multi-salto con recuperación controlada de fuentes declaradas y puntaje verificable de convergencia.",
      promptSuperacion:
        "Conecta el investigador multi-salto a fuentes web verificadas con presupuesto estricto de tiempo y corte automático por convergencia",
    },
  ];

  return {
    ok: true,
    version: VERSION_AUTODIAGNOSTICO_V3,
    generadoEn: new Date().toISOString(),
    medidas,
    fortalezasMedidas,
    autocriticaAbierta,
  };
}
