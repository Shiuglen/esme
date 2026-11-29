// Contrato Tipado Congelado de la Carcasa Nativa Ultraligera de Esme (Tauri v2 MIT/Apache-2.0 + puente `nueva/movil/`).
// Garantías verificables de forma determinista y fail-closed:
//  - Memoria en reposo estrictamente < 80 MB RSS
//  - Arranque en frío estrictamente < 400 ms
//  - Cambio de hilo estrictamente < 1 ms
//  - 0 dependencias Electron (`electron`, `@electron/*`, `electron-builder`, etc.)
//  - 0 crates con licencia `GPL-3.0` / `AGPL-3.0` / `SSPL` / `CC-BY-NC`
//  - Compatibilidad verificada con Tauri v2 (`>= 2.0.0`, MIT/Apache-2.0) y puente `nueva/movil/`
import { createHash } from "node:crypto";

const CLAVES_PROTOTIPO = new Set(["__proto__", "prototype", "constructor"]);
const RE_ELECTRON = /(?:^|[\s/@_-])@?electron(?:js)?(?:$|[\s/@_-])|\belectronjs\b/i;
const RE_LICENCIA_PROHIBIDA =
  /(?:\bA?GPL(?:[\s_-]*v?[\s_-]*[23](?:\.0)?(?:[\s_-]*(?:only|or[\s_-]*later))?)?\b|\bGNU[\s_-]+(?:Affero[\s_-]+)?General[\s_-]+Public[\s_-]+License\b|\bAffero[\s_-]+General[\s_-]+Public[\s_-]+License\b|\bSSPL(?:[\s_-]*\d+(?:\.\d+)?)?\b|\bCC[\s_-]*BY[\s_-]*NC(?:[\s_-]*(?:SA|ND))?(?:[\s_-]*\d+(?:\.\d+)?)?\b|\bCreative[\s_-]+Commons[\s_-]+.*NonCommercial\b|\bNon[\s_-]*Commercial\b)/i;
const RE_SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([A-Za-z0-9.-]+))?$/;

export interface CrateDependenciaNativa {
  readonly nombre: string;
  readonly licencia: string;
  readonly version?: string;
}

export interface MetricasCarcasaNativa {
  readonly rssReposoMb: number;
  readonly arranqueMs: number;
  readonly cambioHiloMs: number;
  readonly dependenciasElectron: number;
  readonly cratesGpl3: number;
  readonly dependenciasNpm?: readonly string[];
  readonly crates?: readonly CrateDependenciaNativa[];
  readonly tauriVersion?: string;
  readonly licenciaRuntime?: string;
  readonly puenteMovilCompatible?: boolean;
  readonly animacionesEnReposo?: number;
  readonly peticionesExternasArranque?: number;
}

export interface ViolacionPresupuestoCarcasa {
  readonly regla:
    | "rss-reposo"
    | "arranque"
    | "cambio-hilo"
    | "electron-prohibido"
    | "licencia-gpl3-prohibida"
    | "tauri-v2"
    | "puente-movil"
    | "animaciones-reposo"
    | "red-externa"
    | "entrada-invalida";
  readonly valor: string;
  readonly limite: string;
  readonly detalle: string;
}

export interface ResultadoValidacionCarcasa {
  readonly ok: boolean;
  readonly violaciones: readonly ViolacionPresupuestoCarcasa[];
  readonly resumen: string;
  readonly contratoVersion: 1;
  readonly selloSha256: string;
}

export interface ContratoCarcasaNativa {
  readonly version: 1;
  readonly nombre: string;
  readonly runtimeObjetivo: "tauri-v2-webview";
  readonly presupuesto: {
    readonly maxRssReposoMbExclusivo: 80;
    readonly maxArranqueMsExclusivo: 400;
    readonly maxCambioHiloMsExclusivo: 1;
    readonly maxDependenciasElectron: 0;
    readonly maxCratesGpl3: 0;
    readonly maxAnimacionesEnReposo: 0;
    readonly maxPeticionesExternasArranque: 0;
  };
  readonly compatibilidad: {
    readonly tauriVersionMinima: "2.0.0";
    readonly licenciasRuntimePermitidas: readonly string[];
    readonly licenciasProhibidas: readonly string[];
    readonly puenteMovilRuta: "nueva/movil/";
    readonly protocolosLocales: readonly string[];
  };
  readonly selloSha256: string;
}

const CONTRATO_BASE = Object.freeze({
  version: 1 as const,
  nombre: "Esme Carcasa Nativa Ultraligera",
  runtimeObjetivo: "tauri-v2-webview" as const,
  presupuesto: Object.freeze({
    maxRssReposoMbExclusivo: 80 as const,
    maxArranqueMsExclusivo: 400 as const,
    maxCambioHiloMsExclusivo: 1 as const,
    maxDependenciasElectron: 0 as const,
    maxCratesGpl3: 0 as const,
    maxAnimacionesEnReposo: 0 as const,
    maxPeticionesExternasArranque: 0 as const,
  }),
  compatibilidad: Object.freeze({
    tauriVersionMinima: "2.0.0" as const,
    licenciasRuntimePermitidas: Object.freeze(["MIT", "Apache-2.0", "MIT OR Apache-2.0", "Apache-2.0 OR MIT"]),
    licenciasProhibidas: Object.freeze([
      "GPL-2.0",
      "GPL-3.0",
      "GPL-3.0-only",
      "GPL-3.0-or-later",
      "AGPL-3.0",
      "SSPL-1.0",
      "CC-BY-NC",
      "CC-BY-NC-SA",
    ]),
    puenteMovilRuta: "nueva/movil/" as const,
    protocolosLocales: Object.freeze([
      "http://127.0.0.1",
      "ws://127.0.0.1",
      "/manifest.webmanifest",
      "/sw.js",
      "/portal/*",
    ]),
  }),
});

export const CONTRATO_CARCASA_NATIVA: ContratoCarcasaNativa = Object.freeze({
  ...CONTRATO_BASE,
  selloSha256: createHash("sha256").update(JSON.stringify(CONTRATO_BASE), "utf8").digest("hex"),
});

function tieneClavesPrototipoObjeto(valor: unknown, profundidad = 0): boolean {
  if (!valor || typeof valor !== "object") return false;
  if (profundidad > 8) return true;
  if (Array.isArray(valor)) {
    for (const k of Object.getOwnPropertyNames(valor)) {
      if (CLAVES_PROTOTIPO.has(k)) return true;
    }
    return valor.some((x) => tieneClavesPrototipoObjeto(x, profundidad + 1));
  }
  const proto = Object.getPrototypeOf(valor);
  if (proto !== Object.prototype && proto !== null) return true;
  for (const k of Object.getOwnPropertyNames(valor)) {
    if (CLAVES_PROTOTIPO.has(k)) return true;
    if (tieneClavesPrototipoObjeto((valor as Record<string, unknown>)[k], profundidad + 1)) return true;
  }
  return false;
}

function esNumeroFinitoNoNegativo(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0;
}

function esEnteroNoNegativo(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 0;
}

/**
 * Valida de forma determinista y fail-closed que una compilación o medición de la Carcasa Nativa
 * cumple el presupuesto duro (`< 80 MB RSS`, `< 400 ms` arranque, `< 1 ms` cambio de hilo,
 * `0` Electron, `0` crates GPL-3.0, Tauri v2 MIT/Apache-2.0 y compatibilidad con `nueva/movil/`).
 */
export function validarPresupuestoCarcasaNativa(metricas: MetricasCarcasaNativa): ResultadoValidacionCarcasa {
  const violaciones: ViolacionPresupuestoCarcasa[] = [];

  if (!metricas || typeof metricas !== "object" || Array.isArray(metricas) || tieneClavesPrototipoObjeto(metricas)) {
    violaciones.push({
      regla: "entrada-invalida",
      valor: String(metricas),
      limite: "objeto MetricasCarcasaNativa válido sin claves de prototipo",
      detalle: "Las métricas de carcasa nativa son nulas, inválidas o contienen claves de prototipo.",
    });
    const sello = createHash("sha256")
      .update(JSON.stringify({ ok: false, violaciones, contrato: CONTRATO_CARCASA_NATIVA.selloSha256 }), "utf8")
      .digest("hex");
    return {
      ok: false,
      violaciones,
      resumen: "Carcasa nativa rechazada: entrada inválida.",
      contratoVersion: 1,
      selloSha256: sello,
    };
  }

  // 1. RSS reposo estrictamente < 80 MB y > 0
  if (!esNumeroFinitoNoNegativo(metricas.rssReposoMb) || metricas.rssReposoMb <= 0 || metricas.rssReposoMb >= 80) {
    violaciones.push({
      regla: "rss-reposo",
      valor: `${String(metricas.rssReposoMb)} MB`,
      limite: "> 0 y < 80 MB RSS",
      detalle: "La memoria en reposo debe ser estrictamente menor a 80 MB RSS (y mayor que 0).",
    });
  }

  // 2. Arranque estrictamente < 400 ms
  if (!esNumeroFinitoNoNegativo(metricas.arranqueMs) || metricas.arranqueMs >= 400) {
    violaciones.push({
      regla: "arranque",
      valor: `${String(metricas.arranqueMs)} ms`,
      limite: "< 400 ms",
      detalle: "El tiempo de arranque en frío debe ser estrictamente inferior a 400 ms.",
    });
  }

  // 3. Cambio de hilo estrictamente < 1 ms
  if (!esNumeroFinitoNoNegativo(metricas.cambioHiloMs) || metricas.cambioHiloMs >= 1) {
    violaciones.push({
      regla: "cambio-hilo",
      valor: `${String(metricas.cambioHiloMs)} ms`,
      limite: "< 1 ms",
      detalle: "El cambio de hilo local debe completarse estrictamente por debajo de 1 ms.",
    });
  }

  // 4. 0 dependencias Electron (conteo y escaneo de lista npm si se aporta)
  if (!esEnteroNoNegativo(metricas.dependenciasElectron) || metricas.dependenciasElectron !== 0) {
    violaciones.push({
      regla: "electron-prohibido",
      valor: String(metricas.dependenciasElectron),
      limite: "0 dependencias Electron",
      detalle: "Electron está prohibido en la carcasa nativa ultraligera de Esme.",
    });
  }
  if (metricas.dependenciasNpm !== undefined) {
    if (!Array.isArray(metricas.dependenciasNpm)) {
      violaciones.push({
        regla: "electron-prohibido",
        valor: typeof metricas.dependenciasNpm,
        limite: "lista de strings",
        detalle: "dependenciasNpm debe ser un arreglo de nombres de paquetes.",
      });
    } else {
      for (const dep of metricas.dependenciasNpm) {
        if (typeof dep !== "string" || dep.trim().length === 0 || RE_ELECTRON.test(dep.trim())) {
          violaciones.push({
            regla: "electron-prohibido",
            valor: String(dep),
            limite: "paquetes npm no vacíos y 0 paquetes Electron",
            detalle: `Dependencia inválida o prohibida detectada en carcasa nativa: "${String(dep)}".`,
          });
        }
      }
    }
  }

  // 5. 0 crates GPL-3.0 / AGPL / copyleft incompatible (conteo y auditoría por crate)
  if (!esEnteroNoNegativo(metricas.cratesGpl3) || metricas.cratesGpl3 !== 0) {
    violaciones.push({
      regla: "licencia-gpl3-prohibida",
      valor: String(metricas.cratesGpl3),
      limite: "0 crates GPL-3.0",
      detalle: "No se permiten crates GPL-3.0 en la carcasa nativa.",
    });
  }
  if (metricas.crates !== undefined) {
    if (!Array.isArray(metricas.crates)) {
      violaciones.push({
        regla: "licencia-gpl3-prohibida",
        valor: typeof metricas.crates,
        limite: "lista de crates con licencia",
        detalle: "crates debe ser un arreglo de objetos { nombre, licencia }.",
      });
    } else {
      for (const c of metricas.crates) {
        if (
          !c ||
          typeof c !== "object" ||
          Array.isArray(c) ||
          typeof c.nombre !== "string" ||
          c.nombre.trim().length === 0 ||
          typeof c.licencia !== "string" ||
          c.licencia.trim().length === 0
        ) {
          violaciones.push({
            regla: "licencia-gpl3-prohibida",
            valor: JSON.stringify(c),
            limite: "crate con nombre y licencia explícita no vacíos",
            detalle: "Crate sin nombre o licencia declarada rechazado fail-closed.",
          });
          continue;
        }
        if (RE_LICENCIA_PROHIBIDA.test(c.licencia)) {
          violaciones.push({
            regla: "licencia-gpl3-prohibida",
            valor: `${c.nombre} (${c.licencia})`,
            limite: "MIT / Apache-2.0 / BSD / ISC / MPL-2.0 (0 GPL-3.0)",
            detalle: `Crate con licencia prohibida detectado: ${c.nombre} [${c.licencia}].`,
          });
        }
      }
    }
  }

  // 6. Compatibilidad Tauri v2 (MIT / Apache-2.0) si se declara
  if (metricas.tauriVersion !== undefined) {
    const m = typeof metricas.tauriVersion === "string" ? RE_SEMVER.exec(metricas.tauriVersion.trim()) : null;
    const major = m ? Number.parseInt(m[1]!, 10) : -1;
    const minor = m ? Number.parseInt(m[2]!, 10) : -1;
    const patch = m ? Number.parseInt(m[3]!, 10) : -1;
    const prerelease = m ? m[4] : undefined;
    const esPrereleaseMenorA2 = major === 2 && minor === 0 && patch === 0 && prerelease !== undefined;
    if (!m || major < 2 || esPrereleaseMenorA2) {
      violaciones.push({
        regla: "tauri-v2",
        valor: String(metricas.tauriVersion),
        limite: "Tauri >= 2.0.0 (estable)",
        detalle: "La carcasa nativa requiere Tauri v2 (>= 2.0.0, sin prerelease de 2.0.0).",
      });
    }
  }
  if (metricas.licenciaRuntime !== undefined) {
    const lic = typeof metricas.licenciaRuntime === "string" ? metricas.licenciaRuntime.trim() : "";
    if (!CONTRATO_CARCASA_NATIVA.compatibilidad.licenciasRuntimePermitidas.includes(lic)) {
      violaciones.push({
        regla: "tauri-v2",
        valor: lic || "(vacía)",
        limite: CONTRATO_CARCASA_NATIVA.compatibilidad.licenciasRuntimePermitidas.join(" | "),
        detalle: "La licencia del runtime de carcasa debe ser MIT o Apache-2.0.",
      });
    }
  }

  // 7. Compatibilidad directa con puente `nueva/movil/`
  if (metricas.puenteMovilCompatible !== undefined) {
    if (typeof metricas.puenteMovilCompatible !== "boolean" || metricas.puenteMovilCompatible !== true) {
      violaciones.push({
        regla: "puente-movil",
        valor: String(metricas.puenteMovilCompatible),
        limite: "booleano true (compatible con nueva/movil/)",
        detalle: "La carcasa nativa debe declarar puenteMovilCompatible como booleano true.",
      });
    }
  }

  // 8. 0 animaciones en reposo y 0 red externa al arrancar (si se reportan)
  if (metricas.animacionesEnReposo !== undefined && (!esEnteroNoNegativo(metricas.animacionesEnReposo) || metricas.animacionesEnReposo !== 0)) {
    violaciones.push({
      regla: "animaciones-reposo",
      valor: String(metricas.animacionesEnReposo),
      limite: "0 animaciones en reposo",
      detalle: "El portal en la carcasa nativa no puede mantener animaciones activas en reposo (0 % CPU idle).",
    });
  }
  if (
    metricas.peticionesExternasArranque !== undefined &&
    (!esEnteroNoNegativo(metricas.peticionesExternasArranque) || metricas.peticionesExternasArranque !== 0)
  ) {
    violaciones.push({
      regla: "red-externa",
      valor: String(metricas.peticionesExternasArranque),
      limite: "0 peticiones externas en arranque",
      detalle: "El arranque de la carcasa nativa debe ser 100 % local (0 red externa).",
    });
  }

  const ok = violaciones.length === 0;
  const resumen = ok
    ? `Carcasa nativa APROBADA: ${metricas.rssReposoMb} MB RSS (<80), arranque ${metricas.arranqueMs} ms (<400), cambio de hilo ${metricas.cambioHiloMs} ms (<1), 0 Electron, 0 GPL-3.0.`
    : `Carcasa nativa RECHAZADA (${violaciones.length} violaciones): ${violaciones.map((v) => v.regla).join(", ")}.`;

  const entradaNormalizada = {
    rssReposoMb: metricas.rssReposoMb,
    arranqueMs: metricas.arranqueMs,
    cambioHiloMs: metricas.cambioHiloMs,
    dependenciasElectron: metricas.dependenciasElectron,
    cratesGpl3: metricas.cratesGpl3,
    dependenciasNpm: Array.isArray(metricas.dependenciasNpm)
      ? metricas.dependenciasNpm.map((d) => (typeof d === "string" ? d.trim() : String(d)))
      : metricas.dependenciasNpm === undefined
        ? null
        : String(metricas.dependenciasNpm),
    crates: Array.isArray(metricas.crates)
      ? metricas.crates.map((c) =>
          c && typeof c === "object" && !Array.isArray(c)
            ? {
                nombre: typeof c.nombre === "string" ? c.nombre.trim() : String(c.nombre),
                licencia: typeof c.licencia === "string" ? c.licencia.trim() : String(c.licencia),
                version: c.version ?? null,
              }
            : String(c),
        )
      : metricas.crates === undefined
        ? null
        : String(metricas.crates),
    tauriVersion: metricas.tauriVersion ?? null,
    licenciaRuntime: metricas.licenciaRuntime ?? null,
    puenteMovilCompatible: metricas.puenteMovilCompatible ?? null,
    animacionesEnReposo: metricas.animacionesEnReposo ?? null,
    peticionesExternasArranque: metricas.peticionesExternasArranque ?? null,
  };

  const selloSha256 = createHash("sha256")
    .update(
      JSON.stringify({
        ok,
        metricas: entradaNormalizada,
        violaciones,
        contrato: CONTRATO_CARCASA_NATIVA.selloSha256,
      }),
      "utf8",
    )
    .digest("hex");

  return {
    ok,
    violaciones,
    resumen,
    contratoVersion: 1,
    selloSha256,
  };
}
