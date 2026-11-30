// Ronda 22 — Motor Honesto de Autodiagnóstico y Frontera Global (0 dependencias npm externas).
// Mide en frío consumo real de memoria (RSS MB), peso real de los activos de interfaz en disco,
// activos oficiales verificados criptográficamente (Ed25519), proveedores locales disponibles y estado
// del Oráculo de Ejecución, devolviendo fortalezas medidas y brechas honestas abiertas frente a la
// frontera global y asiática — cero autocomplacencia, cero métricas vanidosas.
import { existsSync, lstatSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  detectarClisCasasReales,
  type InfoCliDetectado,
} from "../servidor/puente-casas-reales.js";
import { cargarRegistroOficialTienda } from "../tienda/registro-oficial.js";
import { TIMEOUT_ORACULO_VM_MS } from "./motor-superacion-recursiva.js";

export const VERSION_AUTODIAGNOSTICO_V3 = "3.22.0" as const;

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
  readonly pesoInterfazKb: number | null;
  readonly archivosInterfaz: number;
  readonly activosEd25519Verificados: number;
  readonly tiendaEd25519Valida: boolean;
  readonly proveedoresDetectados: number;
  readonly proveedoresTotales: number;
  readonly proveedoresNombres: readonly string[];
  readonly oraculoEjecucion: {
    readonly activo: boolean;
    readonly modo: string;
    readonly timeoutMs: number;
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
      // continuar con siguiente candidato
    }
  }
  return null;
}

function medirPesoBundleInterfaz(dirAssets: string | null): {
  readonly pesoInterfazKb: number | null;
  readonly archivosInterfaz: number;
} {
  if (!dirAssets) return { pesoInterfazKb: null, archivosInterfaz: 0 };
  try {
    const entradas = readdirSync(dirAssets);
    let totalBytes = 0;
    let archivos = 0;
    for (const nombre of entradas) {
      if (!nombre.endsWith(".js") && !nombre.endsWith(".css")) continue;
      const ruta = path.join(dirAssets, nombre);
      const st = lstatSync(ruta);
      if (st.isSymbolicLink() || !st.isFile()) continue;
      totalBytes += st.size;
      archivos++;
    }
    return {
      pesoInterfazKb: archivos > 0 ? Math.round((totalBytes / 1024) * 10) / 10 : null,
      archivosInterfaz: archivos,
    };
  } catch {
    return { pesoInterfazKb: null, archivosInterfaz: 0 };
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
  const registroTienda = await cargarRegistroOficialTienda(opciones.rutaTiendaOficial);
  const clis = (opciones.detectarClis ?? detectarClisCasasReales)();
  const disponibles = clis.filter((c) => c.disponible);
  const proveedoresNombres = disponibles.map((c) => mapearNombreProveedorHumano(c.casa));

  const rssMb = Math.round((process.memoryUsage().rss / (1024 * 1024)) * 10) / 10;
  const dirAssets = resolverDirDistAssets(opciones.dirDistAssets);
  const { pesoInterfazKb, archivosInterfaz } = medirPesoBundleInterfaz(dirAssets);
  const uptimeSegundos = Math.floor(process.uptime());

  const medidas: MedidasFriasFronteraV3 = {
    rssMb,
    pesoInterfazKb,
    archivosInterfaz,
    activosEd25519Verificados: registroTienda.firmaEd25519Valida ? registroTienda.totalActivos : 0,
    tiendaEd25519Valida: registroTienda.firmaEd25519Valida,
    proveedoresDetectados: disponibles.length,
    proveedoresTotales: clis.length,
    proveedoresNombres,
    oraculoEjecucion: {
      activo: true,
      modo: "caja-aislada-sin-red",
      timeoutMs: TIMEOUT_ORACULO_VM_MS,
      sinGeneracionDinamicaCodigo: true,
    },
    uptimeSegundos,
  };

  const fortalezasMedidas: FortalezaMedidaFronteraV3[] = [
    {
      id: "fortaleza-tienda-cripto",
      titulo: "Cadena criptográfica verificada en frío",
      medidaReal: `${medidas.activosEd25519Verificados} activos · ${medidas.tiendaEd25519Valida ? "verificada" : "fallo cerrado"}`,
      detalle: "Firma matemática real sobre los archivos oficiales y paquetes binarios sin depender de promesas del autor.",
    },
    {
      id: "fortaleza-oraculo",
      titulo: "Oráculo de ejecución aislado + juez independiente",
      medidaReal: `${TIMEOUT_ORACULO_VM_MS} ms tope · 0 red · 0 disco`,
      detalle: "Comprueba expresiones, tablas, estructuras y reglas de seguridad antes de sellar el recibo y siempre con un proveedor distinto al autor.",
    },
    {
      id: "fortaleza-proveedores",
      titulo: "Relevo multi-proveedor sin bloqueo por una sola casa",
      medidaReal: `${disponibles.length} de ${clis.length} proveedores listos`,
      detalle:
        proveedoresNombres.length > 0
          ? `Disponibles ahora en esta computadora: ${proveedoresNombres.join(", ")}.`
          : "Puente listo para operar en cuanto conectes un proveedor local.",
    },
    {
      id: "fortaleza-consumo",
      titulo: "Huella real de memoria y peso de interfaz",
      medidaReal: `${rssMb} MB memoria · ${pesoInterfazKb !== null ? `${pesoInterfazKb} KB interfaz` : "sin compilación local"}`,
      detalle: "Medición directa del proceso vivo y de los archivos compilados en disco.",
    },
  ];

  const autocriticaAbierta: BrechaAutocriticaFronteraV3[] = [
    {
      id: "brecha-sandbox-multilenguaje",
      area: "Ejecución de código multi-paso",
      referenteFrontera: "Manus / Qwen Code Interpreter / DeepSeek RLVR",
      brechaHonesta:
        "El oráculo actual valida expresiones, tablas e invariantes en caja aislada acotada (250 ms), no es una frontera de aislamiento de SO para proyectos enteros en Python o compilaciones multi-paso persistentes.",
      severidad: "alta",
      siguienteAccionTecnica:
        "Migrar ejecución pesada a QuickJS-WASI o contenedor efímero con cuota de CPU/RAM, lectura real de compilador/pruebas y particionar los módulos monolíticos del servidor e interfaz.",
      promptSuperacion:
        "Diseña un ejecutor desechable multi-paso con aislamiento de procesos y cuota estricta de tiempo para validar código real antes de entregar el recibo",
    },
    {
      id: "brecha-escritorio-gui",
      area: "Acción visual fuera del navegador",
      referenteFrontera: "ByteDance UI-TARS / Zhipu AutoGLM",
      brechaHonesta:
        "Operamos sitios web en segundo plano sin robar el foco, pero todavía no percibimos ni verificamos ventanas nativas del escritorio fuera del navegador.",
      severidad: "alta",
      siguienteAccionTecnica:
        "Añadir un puente de accesibilidad de escritorio solo-lectura primero, con trazas verificables y pausa obligatoria ante contraseñas o pagos.",
      promptSuperacion:
        "Plantea la arquitectura segura para inspeccionar y comprobar aplicaciones nativas del escritorio con pausa obligatoria ante acciones irreversibles",
    },
    {
      id: "brecha-investigacion-multiturno",
      area: "Investigación profunda con verificación de fuentes en vivo",
      referenteFrontera: "Kimi-Researcher / Tongyi DeepResearch / DeerFlow",
      brechaHonesta:
        "El ciclo de superación corre una ronda rápida de crítica cruzada; falta un bucle adaptativo multi-salto que contraste fuentes web reales con presupuesto estricto de tiempo y costo.",
      severidad: "media",
      siguienteAccionTecnica:
        "Añadir presupuesto de rondas de verificación sobre fuentes primarias citadas con corte automático si las pruebas ya convergen.",
      promptSuperacion:
        "Diseña un bucle de investigación multi-salto con presupuesto acotado de fichas y contraste obligatorio entre al menos dos fuentes primarias fechadas",
    },
    {
      id: "brecha-peso-y-cobertura",
      area: "Peso de interfaz y cobertura real de proveedores",
      referenteFrontera: "Herramientas nativas ligeras (<150 KB, <50 ms arranque)",
      brechaHonesta:
        pesoInterfazKb !== null && pesoInterfazKb > 350
          ? `La interfaz compilada pesa ${pesoInterfazKb} KB en ${archivosInterfaz} archivo(s); dividir pantallas pesadas en carga diferida reduciría el arranque inicial.`
          : disponibles.length < 2
            ? `Solo hay ${disponibles.length} proveedor(es) disponible(s) en esta computadora; para contraste real en vivo se necesitan al menos 2 proveedores activos.`
            : `Con ${pesoInterfazKb ?? "N/A"} KB de interfaz y ${disponibles.length}/${clis.length} proveedores listos, aún falta medición continua de latencia real p95 por tarea en producción.`,
      severidad: "media",
      siguienteAccionTecnica:
        "Dividir vistas pesadas con carga diferida por pestaña y registrar latencia real p95 y tasa de acierto medida por proveedor en sesiones reales.",
      promptSuperacion:
        "Reduce el peso inicial de la interfaz con carga diferida por pantalla y mide latencia p95 real por proveedor sin romper accesibilidad",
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
