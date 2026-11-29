// Verificador Universal de 10 Dominios de Esme (Invención I07 — «cada resultado trae su prueba», ahora también en el mundo físico):
//  - Delega íntegramente los 7 dominios existentes (`codigo`, `escritos`, `investigacion`, `datos`, `diseno`,
//    `automatizacion`, `personal`) a `src/artefactos/verificador-dominios.ts`.
//  - Añade 3 oráculos físicos/matemáticos deterministas que operan sobre reportes verificados o subprocesos CLI externos
//    opcionales aislados (0 enlazado GPL/LGPL, 0 redistribución de binarios copyleft):
//      8. `cad-3d` (`FreeCAD` LGPL-2.1-or-later / `Blender --background` GPL-2.0-or-later): sólido manifold/watertight,
//         0 auto-intersecciones, espesor mínimo >= umbral, volumen finito > 0 y caja envolvente dentro de fabricación.
//      9. `electronica-pcb` (`kicad-cli` GPL-3.0-or-later): 0 errores ERC, 0 violaciones DRC, 0 redes sin conectar,
//         clearance mínimo >= umbral y huellas SHA-256 válidas de esquemático y PCB.
//     10. `audiovisual` (`ffmpeg` LGPL-2.1-or-later o GPL con `--enable-gpl`): sonoridad EBU R128 `lufsIntegrado` en rango,
//         `truePeakDbTP <= -1.0`, desfase A/V acotado, 0 fotogramas corruptos y `ssim`/`psnrDb` finitos sobre mínimo.
//  - Si el binario externo no está instalado y no hay reporte verificado del corredor aislado, devuelve estado honesto
//    `sin-binario` (`ok: false`, jamás falso positivo `aprobado`), sellado criptográficamente con SHA-256.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  DOMINIOS_ESME,
  verificarDominio,
  type ComprobacionDominio,
  type DominioEsme,
  type EstadoVeredictoDominio,
  type MapaEntradasDominio,
} from "../artefactos/verificador-dominios.js";
import { jsonCanonico } from "../dirigir/recibo.js";

export const DOMINIOS_FISICOS_3 = ["cad-3d", "electronica-pcb", "audiovisual"] as const;
export type DominioFisico3 = (typeof DOMINIOS_FISICOS_3)[number];

export const DOMINIOS_ESME_10 = [...DOMINIOS_ESME, ...DOMINIOS_FISICOS_3] as const;
export type DominioEsme10 = (typeof DOMINIOS_ESME_10)[number];

export type EstadoVeredicto10Dominios = EstadoVeredictoDominio | "sin-binario";

export type BinarioFisicoPermitido = "freecadcmd" | "freecad" | "blender" | "kicad-cli" | "ffmpeg";

export const METADATOS_ORACULOS_FISICOS: Readonly<
  Record<
    DominioFisico3,
    {
      readonly herramientas: readonly string[];
      readonly licenciasExternas: readonly string[];
      readonly invocacion: "subproceso-cli-externo-sin-enlazado";
      readonly enlazado: false;
    }
  >
> = Object.freeze({
  "cad-3d": Object.freeze({
    herramientas: Object.freeze(["freecadcmd", "freecad", "blender"]),
    licenciasExternas: Object.freeze(["FreeCAD: LGPL-2.1-or-later", "Blender: GPL-2.0-or-later"]),
    invocacion: "subproceso-cli-externo-sin-enlazado",
    enlazado: false,
  }),
  "electronica-pcb": Object.freeze({
    herramientas: Object.freeze(["kicad-cli"]),
    licenciasExternas: Object.freeze(["kicad-cli: GPL-3.0-or-later"]),
    invocacion: "subproceso-cli-externo-sin-enlazado",
    enlazado: false,
  }),
  audiovisual: Object.freeze({
    herramientas: Object.freeze(["ffmpeg"]),
    licenciasExternas: Object.freeze(["ffmpeg: LGPL-2.1-or-later (o GPL si compilado con --enable-gpl)"]),
    invocacion: "subproceso-cli-externo-sin-enlazado",
    enlazado: false,
  }),
});

export type Veredicto10Dominios = {
  readonly version: 1;
  readonly dominio: DominioEsme10;
  readonly estado: EstadoVeredicto10Dominios;
  readonly ok: boolean;
  readonly binarioRequerido?: string;
  readonly binarioDisponible?: boolean;
  readonly comprobaciones: readonly ComprobacionDominio[];
  readonly totalComprobaciones: number;
  readonly comprobacionesAprobadas: number;
  readonly resumenClaro: string;
  readonly selloSha256: string;
};

// ---- Tipos de entrada de los 3 nuevos dominios físicos --------------------------------------------------------------

export type CajaEnvolvente3DMm = {
  readonly x: number;
  readonly y: number;
  readonly z: number;
};

export type ReporteCad3D = {
  readonly archivoModelo: string;
  readonly sha256Archivo: string;
  readonly esCerradoManifold: boolean;
  readonly autoIntersecciones: number;
  readonly espesorMinimoMm: number;
  readonly volumenMm3: number;
  readonly cajaEnvolventeMm: CajaEnvolvente3DMm;
  readonly carasDegeneradas?: number;
  readonly bRepValido?: boolean;
};

export type LimitesCad3D = {
  readonly espesorMinimoMm?: number;
  readonly maxCajaMm?: CajaEnvolvente3DMm;
};

export type EntradaDominioCad3D = {
  readonly herramienta?: "freecad" | "blender";
  readonly binarioDisponible?: boolean;
  readonly reporteVerificadoCorredorAislado?: boolean;
  readonly reporte?: ReporteCad3D;
  readonly limites?: LimitesCad3D;
};

export type ReporteElectronicaPcb = {
  readonly proyecto: string;
  readonly sha256Esquematico: string;
  readonly sha256Pcb: string;
  readonly erroresErc: number;
  readonly violacionesDrc: number;
  readonly redesSinConectar: number;
  readonly clearanceMinimoMm: number;
  readonly anchoPistaMinimoMm?: number;
  readonly codigoSalidaKicad?: number;
};

export type LimitesElectronicaPcb = {
  readonly clearanceMinimoMm?: number;
  readonly anchoPistaMinimoMm?: number;
};

export type EntradaDominioElectronicaPcb = {
  readonly herramienta?: "kicad-cli";
  readonly binarioDisponible?: boolean;
  readonly reporteVerificadoCorredorAislado?: boolean;
  readonly reporte?: ReporteElectronicaPcb;
  readonly limites?: LimitesElectronicaPcb;
};

export type ReporteAudiovisual = {
  readonly archivoMedio: string;
  readonly sha256Medio: string;
  readonly lufsIntegrado: number;
  readonly truePeakDbTP: number;
  readonly desfaseAudioVideoMs: number;
  readonly fotogramasCorruptos: number;
  readonly ssim?: number;
  readonly psnrDb?: number;
  readonly duracionSegundos?: number;
};

export type LimitesAudiovisual = {
  readonly lufsObjetivo?: number;
  readonly toleranciaLufs?: number;
  readonly maxTruePeakDbTP?: number;
  readonly maxDesfaseAudioVideoMs?: number;
  readonly minSsim?: number;
  readonly minPsnrDb?: number;
};

export type EntradaDominioAudiovisual = {
  readonly herramienta?: "ffmpeg";
  readonly binarioDisponible?: boolean;
  readonly reporteVerificadoCorredorAislado?: boolean;
  readonly reporte?: ReporteAudiovisual;
  readonly limites?: LimitesAudiovisual;
};

export type MapaEntradas10Dominios = MapaEntradasDominio & {
  readonly "cad-3d": EntradaDominioCad3D;
  readonly "electronica-pcb": EntradaDominioElectronicaPcb;
  readonly audiovisual: EntradaDominioAudiovisual;
};

// ---- Guardas fail-closed de estructura, seguridad y sellado SHA-256 ------------------------------------------------

const CLAVES_PROTOTIPO_PROHIBIDAS = new Set(["__proto__", "prototype", "constructor"]);
const RE_SHA256_HEX = /^[0-9a-f]{64}$/;
const RE_CONTROL_CHAR = /[\x00-\x1f\x7f]/;
const BINARIOS_PERMITIDOS_SET = new Set<string>(["freecadcmd", "freecad", "blender", "kicad-cli", "ffmpeg"]);
const DOMINIOS_7_SET = new Set<string>(DOMINIOS_ESME);
const ESTADOS_VEREDICTO_10_SET = new Set<string>(["aprobado", "rechazado", "requiere-confirmacion", "sin-binario"]);
const SEVERIDADES_COMPROBACION_SET = new Set<string>(["critica", "alta", "media"]);
const CLAVES_COMPROBACION_SET = new Set<string>(["id", "nombre", "cumple", "severidad", "detalle", "evidencia"]);

const LIMITES_CAD3D_DEFECTO = Object.freeze({
  espesorMinimoMm: 0.8,
  maxCajaMm: Object.freeze({ x: 250, y: 250, z: 250 }),
});

const LIMITES_PCB_DEFECTO = Object.freeze({
  clearanceMinimoMm: 0.15,
  anchoPistaMinimoMm: 0.127,
});

const LIMITES_AV_DEFECTO = Object.freeze({
  lufsObjetivo: -14.0,
  toleranciaLufs: 1.0,
  maxTruePeakDbTP: -1.0,
  maxDesfaseAudioVideoMs: 25,
  minSsim: 0.95,
  minPsnrDb: 35.0,
});

function esNumeroFinito(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function esEnteroNoNegativo(v: unknown): v is number {
  return typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
}

function esSha256Hex(v: unknown): v is string {
  return typeof v === "string" && RE_SHA256_HEX.test(v);
}

function esNombreArchivoSeguro(v: unknown): v is string {
  if (typeof v !== "string") return false;
  const t = v.trim();
  if (t.length === 0 || t.length > 260) return false;
  if (RE_CONTROL_CHAR.test(t)) return false;
  if (t.includes("..") || t.startsWith("/") || t.startsWith("\\") || /^[A-Za-z]:/.test(t)) return false;
  return true;
}

function auditarObjetoSeguro(valor: unknown, ruta = "entrada", vistos: WeakSet<object> = new WeakSet(), prof = 0): string[] {
  const errores: string[] = [];
  if (prof > 24) {
    errores.push(`profundidad excesiva en ${ruta}`);
    return errores;
  }
  if (valor === null || valor === undefined || typeof valor !== "object") return errores;
  if (vistos.has(valor)) {
    errores.push(`referencia circular prohibida en ${ruta}`);
    return errores;
  }
  vistos.add(valor);
  try {
    if (Object.getOwnPropertySymbols(valor).length > 0) {
      errores.push(`propiedades Symbol prohibidas en ${ruta}`);
    }
    if (Array.isArray(valor)) {
      for (let i = 0; i < valor.length; i++) {
        errores.push(...auditarObjetoSeguro(valor[i], `${ruta}[${i}]`, vistos, prof + 1));
      }
      return errores;
    }
    const proto = Object.getPrototypeOf(valor);
    if (proto !== Object.prototype && proto !== null) {
      errores.push(`prototipo no estándar prohibido en ${ruta}`);
      return errores;
    }
    for (const k of Object.getOwnPropertyNames(valor)) {
      if (CLAVES_PROTOTIPO_PROHIBIDAS.has(k)) {
        errores.push(`clave de prototipo prohibida en ${ruta}.${k}`);
        continue;
      }
      errores.push(...auditarObjetoSeguro((valor as Record<string, unknown>)[k], `${ruta}.${k}`, vistos, prof + 1));
    }
  } finally {
    vistos.delete(valor);
  }
  return errores;
}

function calcularSello10Dominios(base: Omit<Veredicto10Dominios, "selloSha256">): string {
  return createHash("sha256").update(jsonCanonico(base)).digest("hex");
}

function emitirVeredicto10(
  dominio: DominioEsme10,
  comprobaciones: readonly ComprobacionDominio[],
  opciones: {
    readonly estadoForzado?: EstadoVeredicto10Dominios;
    readonly binarioRequerido?: string;
    readonly binarioDisponible?: boolean;
  } = {},
): Veredicto10Dominios {
  const aprobadas = comprobaciones.filter((c) => c.cumple).length;
  const todasOk = aprobadas === comprobaciones.length && comprobaciones.length > 0;
  const estado: EstadoVeredicto10Dominios = opciones.estadoForzado ?? (todasOk ? "aprobado" : "rechazado");
  const ok = estado === "aprobado" && todasOk;
  const fallidas = comprobaciones.filter((c) => !c.cumple);

  const resumenClaro =
    estado === "aprobado"
      ? `Dominio «${dominio}» aprobado (${aprobadas}/${comprobaciones.length} comprobaciones superadas).`
      : estado === "sin-binario"
      ? `Dominio «${dominio}» sin binario externo verificado (${opciones.binarioRequerido ?? "herramienta externa"}): estado honesto sin-binario (ok=false).`
      : estado === "requiere-confirmacion"
      ? `Dominio «${dominio}» requiere confirmación humana: ${fallidas.map((f) => f.detalle).join(" | ")}`
      : `Dominio «${dominio}» rechazado (${fallidas.length} fallo(s)): ${fallidas.map((f) => f.detalle).join(" | ")}`;

  const base: Omit<Veredicto10Dominios, "selloSha256"> = {
    version: 1,
    dominio,
    estado,
    ok,
    ...(opciones.binarioRequerido !== undefined ? { binarioRequerido: opciones.binarioRequerido } : {}),
    ...(opciones.binarioDisponible !== undefined ? { binarioDisponible: opciones.binarioDisponible } : {}),
    comprobaciones,
    totalComprobaciones: comprobaciones.length,
    comprobacionesAprobadas: aprobadas,
    resumenClaro,
  };
  return { ...base, selloSha256: calcularSello10Dominios(base) };
}

function emitirRechazoEstructura(dominio: DominioFisico3, motivo: string, binarioRequerido: string): Veredicto10Dominios {
  return emitirVeredicto10(
    dominio,
    [
      {
        id: `${dominio}-estructura-invalida`,
        nombre: "Integridad estructural de entrada física",
        cumple: false,
        severidad: "critica",
        detalle: motivo,
      },
    ],
    { estadoForzado: "rechazado", binarioRequerido, binarioDisponible: false },
  );
}

function emitirSinBinario(dominio: DominioFisico3, binarioRequerido: string, motivo: string): Veredicto10Dominios {
  return emitirVeredicto10(
    dominio,
    [
      {
        id: `${dominio}-binario-disponible`,
        nombre: `Subproceso externo opcional (${binarioRequerido})`,
        cumple: false,
        severidad: "critica",
        detalle: motivo,
      },
    ],
    { estadoForzado: "sin-binario", binarioRequerido, binarioDisponible: false },
  );
}

/** Verifica criptográficamente el sello SHA-256 y la coherencia interna de un `Veredicto10Dominios`. */
export function verificarSelloVeredicto10Dominios(
  v: unknown,
): { readonly valido: boolean; readonly motivo?: string } {
  if (!v || typeof v !== "object" || Array.isArray(v)) {
    return { valido: false, motivo: "veredicto nulo o malformado" };
  }
  const errProto = auditarObjetoSeguro(v, "veredicto");
  if (errProto.length > 0) {
    return { valido: false, motivo: errProto[0]! };
  }
  const cand = v as Partial<Veredicto10Dominios>;
  if (
    cand.version !== 1 ||
    typeof cand.dominio !== "string" ||
    !(DOMINIOS_ESME_10 as readonly string[]).includes(cand.dominio) ||
    typeof cand.estado !== "string" ||
    !ESTADOS_VEREDICTO_10_SET.has(cand.estado) ||
    typeof cand.resumenClaro !== "string" ||
    cand.resumenClaro.trim().length === 0 ||
    !Array.isArray(cand.comprobaciones) ||
    typeof cand.ok !== "boolean" ||
    typeof cand.selloSha256 !== "string" ||
    !RE_SHA256_HEX.test(cand.selloSha256)
  ) {
    return { valido: false, motivo: "campos obligatorios del veredicto inválidos o incompletos" };
  }
  for (let i = 0; i < cand.comprobaciones.length; i++) {
    const c = cand.comprobaciones[i] as unknown;
    if (!c || typeof c !== "object" || Array.isArray(c)) {
      return { valido: false, motivo: `comprobación nula o malformada en índice ${i}` };
    }
    for (const k of Object.getOwnPropertyNames(c)) {
      if (!CLAVES_COMPROBACION_SET.has(k)) {
        return { valido: false, motivo: `campo inesperado en comprobación[${i}]: ${k}` };
      }
    }
    const comp = c as Partial<ComprobacionDominio>;
    if (
      typeof comp.id !== "string" ||
      comp.id.trim().length === 0 ||
      typeof comp.nombre !== "string" ||
      comp.nombre.trim().length === 0 ||
      typeof comp.cumple !== "boolean" ||
      typeof comp.severidad !== "string" ||
      !SEVERIDADES_COMPROBACION_SET.has(comp.severidad) ||
      typeof comp.detalle !== "string" ||
      comp.detalle.trim().length === 0 ||
      (comp.evidencia !== undefined && typeof comp.evidencia !== "string")
    ) {
      return { valido: false, motivo: `estructura de comprobación[${i}] inválida o incompleta` };
    }
  }
  if (cand.totalComprobaciones !== cand.comprobaciones.length) {
    return { valido: false, motivo: "totalComprobaciones no coincide con comprobaciones.length" };
  }
  const aprobadasReales = cand.comprobaciones.filter((c) => c && c.cumple === true).length;
  if (cand.comprobacionesAprobadas !== aprobadasReales) {
    return { valido: false, motivo: "comprobacionesAprobadas inconsistente con comprobaciones" };
  }
  const todasCumplen = cand.comprobaciones.length > 0 && aprobadasReales === cand.comprobaciones.length;
  if (cand.estado === "aprobado" && (!todasCumplen || cand.ok !== true)) {
    return { valido: false, motivo: "veredicto marcado como aprobado pese a tener comprobaciones fallidas o ok=false" };
  }
  if (cand.estado !== "aprobado" && cand.ok !== false) {
    return { valido: false, motivo: `veredicto en estado «${String(cand.estado)}» no puede tener ok=true` };
  }
  const { selloSha256, ...resto } = cand as Veredicto10Dominios;
  if (calcularSello10Dominios(resto) !== selloSha256) {
    return { valido: false, motivo: "el sello SHA-256 del veredicto de 10 dominios no coincide" };
  }
  return { valido: true };
}

/**
 * Sonda opcional de disponibilidad de un binario CLI externo permitido (sin shell, 0 enlazado).
 * Usa una lista blanca cerrada de binarios físicos opcionales (`freecadcmd`, `freecad`, `blender`, `kicad-cli`, `ffmpeg`).
 */
export function detectarBinarioExternoOpcional(
  binario: BinarioFisicoPermitido,
  opciones: { readonly timeoutMs?: number } = {},
): { readonly binario: BinarioFisicoPermitido; readonly disponible: boolean; readonly versionLinea?: string } {
  if (!BINARIOS_PERMITIDOS_SET.has(binario)) {
    throw new RangeError(`binario físico no permitido en lista blanca: ${String(binario)}`);
  }
  const timeout = opciones.timeoutMs ?? 2_000;
  if (!Number.isSafeInteger(timeout) || timeout < 100 || timeout > 15_000) {
    throw new RangeError(`timeoutMs inválido: ${String(timeout)}`);
  }
  const arg = binario === "ffmpeg" ? "-version" : "--version";
  try {
    const out = execFileSync(binario, [arg], {
      encoding: "utf8",
      timeout,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const primera = out.split(/\r?\n/).find((l) => l.trim().length > 0)?.trim().slice(0, 120);
    return { binario, disponible: true, ...(primera ? { versionLinea: primera } : {}) };
  } catch {
    return { binario, disponible: false };
  }
}

// =====================================================================================================================
// 8. Dominio `cad-3d` (FreeCAD LGPL-2.1-or-later / Blender --background GPL-2.0-or-later — subproceso CLI sin enlazado)
// =====================================================================================================================

function verificarCad3D(e: unknown): Veredicto10Dominios {
  if (!e || typeof e !== "object" || Array.isArray(e)) {
    return emitirRechazoEstructura("cad-3d", "entrada cad-3d nula o malformada", "freecad");
  }
  const errSeg = auditarObjetoSeguro(e, "cad-3d");
  if (errSeg.length > 0) return emitirRechazoEstructura("cad-3d", errSeg[0]!, "freecad");

  const ent = e as EntradaDominioCad3D;
  if (ent.binarioDisponible !== undefined && typeof ent.binarioDisponible !== "boolean") {
    return emitirRechazoEstructura("cad-3d", "binarioDisponible debe ser booleano", "freecad");
  }
  if (ent.reporteVerificadoCorredorAislado !== undefined && typeof ent.reporteVerificadoCorredorAislado !== "boolean") {
    return emitirRechazoEstructura("cad-3d", "reporteVerificadoCorredorAislado debe ser booleano", "freecad");
  }
  if (ent.limites !== undefined && (!ent.limites || typeof ent.limites !== "object" || Array.isArray(ent.limites))) {
    return emitirRechazoEstructura("cad-3d", "limites cad-3d debe ser un objeto", "freecad");
  }
  const herramienta = ent.herramienta ?? "freecad";
  if (herramienta !== "freecad" && herramienta !== "blender") {
    return emitirRechazoEstructura("cad-3d", `herramienta cad-3d desconocida: ${String(herramienta)}`, "freecad");
  }

  // Degradación honesta `sin-binario` (`ok: false`): exige explícitamente binario disponible O reporte verificado del corredor aislado
  const fuenteVerificada = ent.binarioDisponible === true || ent.reporteVerificadoCorredorAislado === true;
  if (!fuenteVerificada) {
    return emitirSinBinario(
      "cad-3d",
      herramienta,
      `Binario externo «${herramienta}» no confirmado (binarioDisponible !== true) y sin reporte verificado del corredor aislado.`,
    );
  }
  if (ent.reporte === undefined) {
    return emitirSinBinario(
      "cad-3d",
      herramienta,
      `No se proporcionó reporte geométrico de «${herramienta}» (subproceso externo requerido).`,
    );
  }
  if (!ent.reporte || typeof ent.reporte !== "object" || Array.isArray(ent.reporte)) {
    return emitirRechazoEstructura("cad-3d", "reporte cad-3d inválido", herramienta);
  }

  // Validar límites (evitar debilitamiento con NaN, 0 o negativos)
  const limEspesor = ent.limites?.espesorMinimoMm ?? LIMITES_CAD3D_DEFECTO.espesorMinimoMm;
  const limCaja = ent.limites?.maxCajaMm ?? LIMITES_CAD3D_DEFECTO.maxCajaMm;
  if (
    !esNumeroFinito(limEspesor) ||
    limEspesor <= 0 ||
    !limCaja ||
    typeof limCaja !== "object" ||
    !esNumeroFinito(limCaja.x) ||
    !esNumeroFinito(limCaja.y) ||
    !esNumeroFinito(limCaja.z) ||
    limCaja.x <= 0 ||
    limCaja.y <= 0 ||
    limCaja.z <= 0 ||
    limCaja.x > 10_000 ||
    limCaja.y > 10_000 ||
    limCaja.z > 10_000
  ) {
    return emitirRechazoEstructura("cad-3d", "límites de fabricación cad-3d inválidos o no finitos", herramienta);
  }

  const r = ent.reporte;
  const checks: ComprobacionDominio[] = [];

  const archivoOk = esNombreArchivoSeguro(r.archivoModelo) && esSha256Hex(r.sha256Archivo);
  checks.push({
    id: "cad3d-identidad-sha256",
    nombre: "Archivo y huella SHA-256 del modelo 3D",
    cumple: archivoOk,
    severidad: "critica",
    detalle: archivoOk
      ? `Modelo «${r.archivoModelo}» sellado (${r.sha256Archivo.slice(0, 12)}…).`
      : "Nombre de archivo o sha256Archivo inválido/ausente.",
  });

  const manifoldOk = r.esCerradoManifold === true && (r.bRepValido === undefined || r.bRepValido === true);
  checks.push({
    id: "cad3d-manifold-watertight",
    nombre: "Sólido cerrado manifold / watertight",
    cumple: manifoldOk,
    severidad: "critica",
    detalle: manifoldOk
      ? "Malla/sólido cerrado (manifold/watertight) verificado matemáticamente."
      : `Geometría no-manifold o B-rep inválido (esCerradoManifold=${String(r.esCerradoManifold)}, bRepValido=${String(r.bRepValido)}).`,
  });

  const interOk =
    esEnteroNoNegativo(r.autoIntersecciones) &&
    r.autoIntersecciones === 0 &&
    (r.carasDegeneradas === undefined || (esEnteroNoNegativo(r.carasDegeneradas) && r.carasDegeneradas === 0));
  checks.push({
    id: "cad3d-cero-autointersecciones",
    nombre: "Cero auto-intersecciones y caras degeneradas",
    cumple: interOk,
    severidad: "critica",
    detalle: interOk
      ? "0 auto-intersecciones y 0 caras degeneradas."
      : `Defectos topológicos detectados (autoIntersecciones=${String(r.autoIntersecciones)}, carasDegeneradas=${String(r.carasDegeneradas ?? 0)}).`,
  });

  const espesorOk = esNumeroFinito(r.espesorMinimoMm) && r.espesorMinimoMm >= limEspesor;
  checks.push({
    id: "cad3d-espesor-minimo",
    nombre: `Espesor de pared >= ${limEspesor} mm`,
    cumple: espesorOk,
    severidad: "alta",
    detalle: espesorOk
      ? `Espesor mínimo ${r.espesorMinimoMm} mm >= umbral ${limEspesor} mm.`
      : `Espesor mínimo insuficiente o no finito (${String(r.espesorMinimoMm)} mm < ${limEspesor} mm).`,
  });

  const volumenOk = esNumeroFinito(r.volumenMm3) && r.volumenMm3 > 0;
  checks.push({
    id: "cad3d-volumen-positivo",
    nombre: "Volumen físico finito y positivo",
    cumple: volumenOk,
    severidad: "critica",
    detalle: volumenOk
      ? `Volumen sólido verificado: ${r.volumenMm3} mm³.`
      : `Volumen inválido o no finito (${String(r.volumenMm3)} mm³).`,
  });

  const c = r.cajaEnvolventeMm;
  const cajaOk =
    Boolean(c && typeof c === "object" && !Array.isArray(c)) &&
    esNumeroFinito(c.x) &&
    esNumeroFinito(c.y) &&
    esNumeroFinito(c.z) &&
    c.x > 0 &&
    c.y > 0 &&
    c.z > 0 &&
    c.x <= limCaja.x &&
    c.y <= limCaja.y &&
    c.z <= limCaja.z;
  checks.push({
    id: "cad3d-caja-envolvente",
    nombre: "Caja envolvente dentro de límites de fabricación",
    cumple: cajaOk,
    severidad: "alta",
    detalle: cajaOk
      ? `Caja ${c.x}×${c.y}×${c.z} mm dentro de límite ${limCaja.x}×${limCaja.y}×${limCaja.z} mm.`
      : `Caja envolvente fuera de límites o con valores no finitos (${c ? `${String(c.x)}×${String(c.y)}×${String(c.z)}` : "ausente"}).`,
  });

  // Invariantes físicos de consistencia geométrica: el volumen jamás excede la caja envolvente y el espesor jamás excede la menor arista
  const volCaja = cajaOk ? c.x * c.y * c.z : Number.NaN;
  const minArista = cajaOk ? Math.min(c.x, c.y, c.z) : Number.NaN;
  const coherenciaFisicaOk =
    cajaOk &&
    volumenOk &&
    espesorOk &&
    Number.isFinite(volCaja) &&
    r.volumenMm3 <= volCaja + 1e-6 &&
    r.espesorMinimoMm <= minArista + 1e-6;
  checks.push({
    id: "cad3d-coherencia-fisica-geometria",
    nombre: "Coherencia física volumen <= caja y espesor <= menor arista",
    cumple: coherenciaFisicaOk,
    severidad: "critica",
    detalle: coherenciaFisicaOk
      ? `Geometría físicamente consistente (volumen ${r.volumenMm3} <= ${volCaja.toFixed(2)} mm³, espesor ${r.espesorMinimoMm} <= ${minArista} mm).`
      : `Geometría físicamente imposible o inconsistente (volumen=${String(r.volumenMm3)} vs caja=${Number.isFinite(volCaja) ? volCaja.toFixed(2) : "N/A"} mm³, espesor=${String(r.espesorMinimoMm)} vs aristaMin=${Number.isFinite(minArista) ? minArista : "N/A"} mm).`,
  });

  return emitirVeredicto10("cad-3d", checks, {
    binarioRequerido: herramienta,
    binarioDisponible: ent.binarioDisponible === true,
  });
}

// =====================================================================================================================
// 9. Dominio `electronica-pcb` (`kicad-cli` GPL-3.0-or-later — subproceso CLI externo sin enlazado)
// =====================================================================================================================

function verificarElectronicaPcb(e: unknown): Veredicto10Dominios {
  if (!e || typeof e !== "object" || Array.isArray(e)) {
    return emitirRechazoEstructura("electronica-pcb", "entrada electronica-pcb nula o malformada", "kicad-cli");
  }
  const errSeg = auditarObjetoSeguro(e, "electronica-pcb");
  if (errSeg.length > 0) return emitirRechazoEstructura("electronica-pcb", errSeg[0]!, "kicad-cli");

  const ent = e as EntradaDominioElectronicaPcb;
  if (ent.binarioDisponible !== undefined && typeof ent.binarioDisponible !== "boolean") {
    return emitirRechazoEstructura("electronica-pcb", "binarioDisponible debe ser booleano", "kicad-cli");
  }
  if (ent.reporteVerificadoCorredorAislado !== undefined && typeof ent.reporteVerificadoCorredorAislado !== "boolean") {
    return emitirRechazoEstructura("electronica-pcb", "reporteVerificadoCorredorAislado debe ser booleano", "kicad-cli");
  }
  if (ent.limites !== undefined && (!ent.limites || typeof ent.limites !== "object" || Array.isArray(ent.limites))) {
    return emitirRechazoEstructura("electronica-pcb", "limites electronica-pcb debe ser un objeto", "kicad-cli");
  }
  const herramienta = ent.herramienta ?? "kicad-cli";
  if (herramienta !== "kicad-cli") {
    return emitirRechazoEstructura("electronica-pcb", `herramienta PCB desconocida: ${String(herramienta)}`, "kicad-cli");
  }

  const fuenteVerificada = ent.binarioDisponible === true || ent.reporteVerificadoCorredorAislado === true;
  if (!fuenteVerificada) {
    return emitirSinBinario(
      "electronica-pcb",
      herramienta,
      "Binario externo «kicad-cli» no confirmado (binarioDisponible !== true) y sin reporte ERC/DRC verificado del corredor aislado.",
    );
  }
  if (ent.reporte === undefined) {
    return emitirSinBinario(
      "electronica-pcb",
      herramienta,
      "No se proporcionó reporte ERC/DRC de «kicad-cli» (subproceso externo requerido).",
    );
  }
  if (!ent.reporte || typeof ent.reporte !== "object" || Array.isArray(ent.reporte)) {
    return emitirRechazoEstructura("electronica-pcb", "reporte electronica-pcb inválido", herramienta);
  }

  const limClearance = ent.limites?.clearanceMinimoMm ?? LIMITES_PCB_DEFECTO.clearanceMinimoMm;
  const limPista = ent.limites?.anchoPistaMinimoMm ?? LIMITES_PCB_DEFECTO.anchoPistaMinimoMm;
  if (!esNumeroFinito(limClearance) || limClearance < 0.05 || !esNumeroFinito(limPista) || limPista < 0.05) {
    return emitirRechazoEstructura("electronica-pcb", "límites DRC de PCB inválidos (mínimo físico >= 0.05 mm)", herramienta);
  }

  const r = ent.reporte;
  const checks: ComprobacionDominio[] = [];

  const huellasOk = esNombreArchivoSeguro(r.proyecto) && esSha256Hex(r.sha256Esquematico) && esSha256Hex(r.sha256Pcb);
  checks.push({
    id: "pcb-huellas-sha256",
    nombre: "Huellas SHA-256 de esquemático y PCB",
    cumple: huellasOk,
    severidad: "critica",
    detalle: huellasOk
      ? `Proyecto «${r.proyecto}» sellado (sch=${r.sha256Esquematico.slice(0, 10)}…, pcb=${r.sha256Pcb.slice(0, 10)}…).`
      : "Proyecto o huellas SHA-256 de esquemático/PCB inválidas o ausentes.",
  });

  const ercOk = esEnteroNoNegativo(r.erroresErc) && r.erroresErc === 0;
  checks.push({
    id: "pcb-cero-erc",
    nombre: "Cero errores eléctricos (ERC)",
    cumple: ercOk,
    severidad: "critica",
    detalle: ercOk ? "ERC limpio (0 errores eléctricos)." : `ERC fallido: erroresErc=${String(r.erroresErc)}.`,
  });

  const drcOk =
    esEnteroNoNegativo(r.violacionesDrc) &&
    r.violacionesDrc === 0 &&
    (r.codigoSalidaKicad === undefined || (esEnteroNoNegativo(r.codigoSalidaKicad) && r.codigoSalidaKicad === 0));
  checks.push({
    id: "pcb-cero-drc",
    nombre: "Cero violaciones de reglas de diseño (DRC)",
    cumple: drcOk,
    severidad: "critica",
    detalle: drcOk
      ? "DRC limpio (0 violaciones, código de salida 0)."
      : `DRC fallido: violacionesDrc=${String(r.violacionesDrc)}, codigoSalidaKicad=${String(r.codigoSalidaKicad ?? 0)}.`,
  });

  const redesOk = esEnteroNoNegativo(r.redesSinConectar) && r.redesSinConectar === 0;
  checks.push({
    id: "pcb-cero-redes-sin-conectar",
    nombre: "Cero redes sin conectar (unconnected)",
    cumple: redesOk,
    severidad: "critica",
    detalle: redesOk
      ? "Todas las redes del esquemático están enrutadas (0 sin conectar)."
      : `Detectadas redes sin conectar o dato inválido: redesSinConectar=${String(r.redesSinConectar)}.`,
  });

  const clearanceOk =
    esNumeroFinito(r.clearanceMinimoMm) &&
    r.clearanceMinimoMm >= limClearance &&
    (r.anchoPistaMinimoMm === undefined || (esNumeroFinito(r.anchoPistaMinimoMm) && r.anchoPistaMinimoMm >= limPista));
  checks.push({
    id: "pcb-clearance-y-pista",
    nombre: `Clearance >= ${limClearance} mm y ancho de pista >= ${limPista} mm`,
    cumple: clearanceOk,
    severidad: "alta",
    detalle: clearanceOk
      ? `Clearance mínimo ${r.clearanceMinimoMm} mm >= ${limClearance} mm.`
      : `Clearance o ancho de pista fuera de especificación (clearance=${String(r.clearanceMinimoMm)}, pista=${String(r.anchoPistaMinimoMm ?? "N/A")}).`,
  });

  return emitirVeredicto10("electronica-pcb", checks, {
    binarioRequerido: herramienta,
    binarioDisponible: ent.binarioDisponible === true,
  });
}

// =====================================================================================================================
// 10. Dominio `audiovisual` (`ffmpeg` LGPL-2.1-or-later / GPL `--enable-gpl` — subproceso CLI externo sin enlazado)
// =====================================================================================================================

function verificarAudiovisual(e: unknown): Veredicto10Dominios {
  if (!e || typeof e !== "object" || Array.isArray(e)) {
    return emitirRechazoEstructura("audiovisual", "entrada audiovisual nula o malformada", "ffmpeg");
  }
  const errSeg = auditarObjetoSeguro(e, "audiovisual");
  if (errSeg.length > 0) return emitirRechazoEstructura("audiovisual", errSeg[0]!, "ffmpeg");

  const ent = e as EntradaDominioAudiovisual;
  if (ent.binarioDisponible !== undefined && typeof ent.binarioDisponible !== "boolean") {
    return emitirRechazoEstructura("audiovisual", "binarioDisponible debe ser booleano", "ffmpeg");
  }
  if (ent.reporteVerificadoCorredorAislado !== undefined && typeof ent.reporteVerificadoCorredorAislado !== "boolean") {
    return emitirRechazoEstructura("audiovisual", "reporteVerificadoCorredorAislado debe ser booleano", "ffmpeg");
  }
  if (ent.limites !== undefined && (!ent.limites || typeof ent.limites !== "object" || Array.isArray(ent.limites))) {
    return emitirRechazoEstructura("audiovisual", "limites audiovisual debe ser un objeto", "ffmpeg");
  }
  const herramienta = ent.herramienta ?? "ffmpeg";
  if (herramienta !== "ffmpeg") {
    return emitirRechazoEstructura("audiovisual", `herramienta audiovisual desconocida: ${String(herramienta)}`, "ffmpeg");
  }

  const fuenteVerificada = ent.binarioDisponible === true || ent.reporteVerificadoCorredorAislado === true;
  if (!fuenteVerificada) {
    return emitirSinBinario(
      "audiovisual",
      herramienta,
      "Binario externo «ffmpeg» no confirmado (binarioDisponible !== true) y sin reporte EBU R128/calidad verificado del corredor aislado.",
    );
  }
  if (ent.reporte === undefined) {
    return emitirSinBinario(
      "audiovisual",
      herramienta,
      "No se proporcionó reporte EBU R128/calidad de «ffmpeg» (subproceso externo requerido).",
    );
  }
  if (!ent.reporte || typeof ent.reporte !== "object" || Array.isArray(ent.reporte)) {
    return emitirRechazoEstructura("audiovisual", "reporte audiovisual inválido", herramienta);
  }

  // Límites acotados (jamás se puede relajar truePeak por encima de -1.0 dBTP ni deshabilitar SSIM/PSNR)
  const lufsObj = ent.limites?.lufsObjetivo ?? LIMITES_AV_DEFECTO.lufsObjetivo;
  const tolLufs = ent.limites?.toleranciaLufs ?? LIMITES_AV_DEFECTO.toleranciaLufs;
  const maxPeak = ent.limites?.maxTruePeakDbTP ?? LIMITES_AV_DEFECTO.maxTruePeakDbTP;
  const maxDesfase = ent.limites?.maxDesfaseAudioVideoMs ?? LIMITES_AV_DEFECTO.maxDesfaseAudioVideoMs;
  const minSsim = ent.limites?.minSsim ?? LIMITES_AV_DEFECTO.minSsim;
  const minPsnr = ent.limites?.minPsnrDb ?? LIMITES_AV_DEFECTO.minPsnrDb;

  if (
    !esNumeroFinito(lufsObj) ||
    lufsObj < -28 ||
    lufsObj > -9 ||
    !esNumeroFinito(tolLufs) ||
    tolLufs <= 0 ||
    tolLufs > 3 ||
    !esNumeroFinito(maxPeak) ||
    maxPeak > -1.0 ||
    maxPeak < -12.0 ||
    !esNumeroFinito(maxDesfase) ||
    maxDesfase < 0 ||
    maxDesfase > 100 ||
    !esNumeroFinito(minSsim) ||
    minSsim < 0.5 ||
    minSsim > 1.0 ||
    !esNumeroFinito(minPsnr) ||
    minPsnr < 20 ||
    minPsnr > 100
  ) {
    return emitirRechazoEstructura(
      "audiovisual",
      "límites EBU R128 / calidad audiovisual fuera de rango seguro (truePeak <= -1.0 dBTP obligatorio)",
      herramienta,
    );
  }

  const r = ent.reporte;
  const checks: ComprobacionDominio[] = [];

  const archivoOk =
    esNombreArchivoSeguro(r.archivoMedio) &&
    esSha256Hex(r.sha256Medio) &&
    (r.duracionSegundos === undefined || (esNumeroFinito(r.duracionSegundos) && r.duracionSegundos > 0));
  checks.push({
    id: "av-identidad-sha256",
    nombre: "Archivo multimedia y huella SHA-256",
    cumple: archivoOk,
    severidad: "critica",
    detalle: archivoOk
      ? `Medio «${r.archivoMedio}» sellado (${r.sha256Medio.slice(0, 12)}…).`
      : "Nombre de archivo, duración o sha256Medio inválido/ausente.",
  });

  const lufsOk = esNumeroFinito(r.lufsIntegrado) && Math.abs(r.lufsIntegrado - lufsObj) <= tolLufs + 1e-9;
  checks.push({
    id: "av-ebu-r128-lufs",
    nombre: `Sonoridad EBU R128 (${lufsObj} ± ${tolLufs} LUFS)`,
    cumple: lufsOk,
    severidad: "alta",
    detalle: lufsOk
      ? `Sonoridad integrada ${r.lufsIntegrado} LUFS dentro de [${lufsObj - tolLufs}, ${lufsObj + tolLufs}] LUFS.`
      : `Sonoridad integrada fuera de rango o no finita: ${String(r.lufsIntegrado)} LUFS.`,
  });

  const peakOk = esNumeroFinito(r.truePeakDbTP) && r.truePeakDbTP <= maxPeak && r.truePeakDbTP <= -1.0;
  checks.push({
    id: "av-true-peak",
    nombre: `Pico verdadero <= ${Math.min(maxPeak, -1.0)} dBTP`,
    cumple: peakOk,
    severidad: "critica",
    detalle: peakOk
      ? `True Peak ${r.truePeakDbTP} dBTP <= ${Math.min(maxPeak, -1.0)} dBTP (0 clipping).`
      : `True Peak excede techo seguro (-1.0 dBTP) o no es finito: ${String(r.truePeakDbTP)} dBTP.`,
  });

  const desfaseOk = esNumeroFinito(r.desfaseAudioVideoMs) && Math.abs(r.desfaseAudioVideoMs) <= maxDesfase;
  checks.push({
    id: "av-sincronia-av",
    nombre: `Desfase audio/vídeo <= ${maxDesfase} ms`,
    cumple: desfaseOk,
    severidad: "alta",
    detalle: desfaseOk
      ? `Desfase A/V ${r.desfaseAudioVideoMs} ms dentro de ±${maxDesfase} ms.`
      : `Desfase A/V excesivo o no finito: ${String(r.desfaseAudioVideoMs)} ms.`,
  });

  const framesOk = esEnteroNoNegativo(r.fotogramasCorruptos) && r.fotogramasCorruptos === 0;
  checks.push({
    id: "av-cero-fotogramas-corruptos",
    nombre: "Cero fotogramas corruptos",
    cumple: framesOk,
    severidad: "critica",
    detalle: framesOk
      ? "0 fotogramas corruptos detectados en decodificación completa."
      : `Fotogramas corruptos detectados o dato inválido: ${String(r.fotogramasCorruptos)}.`,
  });

  const tieneSsim = r.ssim !== undefined;
  const tienePsnr = r.psnrDb !== undefined;
  const ssimValido = !tieneSsim || (esNumeroFinito(r.ssim) && r.ssim >= minSsim && r.ssim <= 1.0);
  const psnrValido = !tienePsnr || (esNumeroFinito(r.psnrDb) && r.psnrDb >= minPsnr && r.psnrDb <= 120);
  const calidadOk = (tieneSsim || tienePsnr) && ssimValido && psnrValido;
  checks.push({
    id: "av-calidad-ssim-psnr",
    nombre: `Calidad objetiva (SSIM >= ${minSsim} / PSNR >= ${minPsnr} dB)`,
    cumple: calidadOk,
    severidad: "alta",
    detalle: calidadOk
      ? `Calidad verificada (SSIM=${r.ssim ?? "N/A"}, PSNR=${r.psnrDb ?? "N/A"} dB).`
      : `Calidad objetiva ausente, no finita o bajo umbral (SSIM=${String(r.ssim)}, PSNR=${String(r.psnrDb)}).`,
  });

  return emitirVeredicto10("audiovisual", checks, {
    binarioRequerido: herramienta,
    binarioDisponible: ent.binarioDisponible === true,
  });
}

// =====================================================================================================================
// Punto de entrada unificado de los 10 Dominios de Esme
// =====================================================================================================================

/**
 * Punto de entrada único para verificar resultados en los **10 dominios reales de Esme**:
 *  - Los 7 dominios previos se delegan exactamente a `verificarDominio(...)`.
 *  - Los 3 dominios físicos (`cad-3d`, `electronica-pcb`, `audiovisual`) ejecutan oráculos deterministas fail-closed
 *    con degradación honesta `sin-binario` (`ok: false`) cuando falta binario externo o reporte verificado.
 */
export function verificarDominio10<D extends DominioEsme10>(
  dominio: D,
  entrada: MapaEntradas10Dominios[D],
): Veredicto10Dominios {
  if (DOMINIOS_7_SET.has(dominio)) {
    const dom7 = dominio as DominioEsme;
    const v7 = verificarDominio(dom7, entrada as MapaEntradasDominio[typeof dom7]);
    return emitirVeredicto10(dom7, v7.comprobaciones, { estadoForzado: v7.estado });
  }
  switch (dominio) {
    case "cad-3d":
      return verificarCad3D(entrada);
    case "electronica-pcb":
      return verificarElectronicaPcb(entrada);
    case "audiovisual":
      return verificarAudiovisual(entrada);
    default:
      throw new RangeError(`dominio de 10-dominios no soportado: ${String(dominio)}`);
  }
}

/**
 * Ejecutor con sonda de binario opcional para los 3 dominios físicos:
 * si el binario no está presente en el host (o según sonda inyectada) y no hay reporte verificado del corredor aislado,
 * devuelve `estado: "sin-binario"` (`ok: false`) sin jamás producir falsos positivos.
 */
export function verificarDominioFisicoConSonda<D extends DominioFisico3>(
  dominio: D,
  entrada: MapaEntradas10Dominios[D],
  sondaBinario: (binario: BinarioFisicoPermitido) => { readonly disponible: boolean } = detectarBinarioExternoOpcional,
): Veredicto10Dominios {
  if (!entrada || typeof entrada !== "object" || Array.isArray(entrada)) {
    return verificarDominio10(dominio, entrada);
  }
  const entObj = entrada as { readonly herramienta?: string; readonly binarioDisponible?: boolean; readonly reporteVerificadoCorredorAislado?: boolean };
  const binPorDefecto: BinarioFisicoPermitido =
    dominio === "cad-3d"
      ? entObj.herramienta === "blender"
        ? "blender"
        : "freecadcmd"
      : dominio === "electronica-pcb"
      ? "kicad-cli"
      : "ffmpeg";
  const disponible =
    entObj.binarioDisponible !== undefined
      ? entObj.binarioDisponible
      : sondaBinario(binPorDefecto).disponible;

  return verificarDominio10(dominio, {
    ...entrada,
    binarioDisponible: disponible,
  } as MapaEntradas10Dominios[D]);
}
