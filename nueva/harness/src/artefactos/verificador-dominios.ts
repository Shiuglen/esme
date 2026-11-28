// Verificador Universal de los 7 Dominios de Esme («cada resultado trae su prueba», no solo código):
//  1. `codigo`: enlace a pruebas / sonda-hunk / fuerza de mutación e integridad de carpeta.
//  2. `escritos`: coherencia, límites, enlaces válidos y detección de cifras sin fuente ni etiqueta PROBADO/LEÍDO/HIPÓTESIS.
//  3. `investigacion`: fuentes reales obligatorias por afirmación, contradicciones/duplicados y separación hecho vs inferencia.
//  4. `datos`: esquema CSV/JSON, detección de NaN/nulos inesperados, conservación de filas/totales y checksum SHA-256.
//  5. `diseno`: cálculo real de contraste WCAG 2.1 (>= 4.5:1 texto / >= 3:1 bordes y texto grande), 0 animaciones infinitas
//     en reposo, 0 recursos externos no aprobados y disciplina de acento único.
//  6. `automatizacion`: simulación dry-run obligatoria, tope de presupuesto y puerta ante acciones irreversibles.
//  7. `personal`: 0 fugas de secretos/PII y confirmación explícita obligatoria antes de envíos externos.
import { createHash } from "node:crypto";
import { jsonCanonico } from "../dirigir/recibo.js";

export const DOMINIOS_ESME = [
  "codigo",
  "escritos",
  "investigacion",
  "datos",
  "diseno",
  "automatizacion",
  "personal",
] as const;

export type DominioEsme = (typeof DOMINIOS_ESME)[number];
export type EstadoVeredictoDominio = "aprobado" | "rechazado" | "requiere-confirmacion";

export type ComprobacionDominio = {
  readonly id: string;
  readonly nombre: string;
  readonly cumple: boolean;
  readonly severidad: "critica" | "alta" | "media";
  readonly detalle: string;
  readonly evidencia?: string;
};

export type VeredictoDominio = {
  readonly version: 1;
  readonly dominio: DominioEsme;
  readonly estado: EstadoVeredictoDominio;
  readonly comprobaciones: readonly ComprobacionDominio[];
  readonly totalComprobaciones: number;
  readonly comprobacionesAprobadas: number;
  readonly resumenClaro: string;
  readonly selloSha256: string;
};

// ---- Tipos de entrada por dominio -----------------------------------------------------------------------------------

export type EntradaDominioCodigo = {
  readonly pruebas?: {
    readonly ejecutadas: number;
    readonly pasadas: number;
    readonly fallidas: number;
  };
  readonly sondaHunks?: {
    readonly hunksTotales: number;
    readonly hunksCubiertos: number;
    readonly hunksSinCobertura: number;
    readonly hunksErrorAislamiento: number;
    readonly carpetaIntacta: boolean;
  };
  readonly mutacion?: {
    readonly atrapadas: number;
    readonly juzgadas: number;
    readonly wilsonBajo: number;
    readonly liston: number;
  };
  readonly carpetaIntacta?: boolean;
};

export type EntradaDominioEscritos = {
  readonly texto: string;
  readonly limitePalabras?: { readonly min?: number; readonly max?: number };
  readonly limiteCaracteres?: number;
  readonly enlacesPermitidos?: readonly string[];
  readonly exigirFuenteEnCifras?: boolean;
  readonly terminosProhibidos?: readonly string[];
};

export type AfirmacionInvestigacion = {
  readonly id: string;
  readonly texto: string;
  readonly tipo: "hecho" | "inferencia" | "hipotesis";
  readonly fuentes?: readonly string[];
  readonly tema?: string;
  readonly polaridad?: "afirma" | "niega";
};

export type EntradaDominioInvestigacion = {
  readonly afirmaciones: readonly AfirmacionInvestigacion[];
  readonly fuentesCatalogo?: readonly { readonly id: string; readonly ubicacion: string; readonly verificada?: boolean }[];
};

export type DefinicionColumnaDatos = {
  readonly tipo: "numero" | "cadena" | "booleano";
  readonly requerido?: boolean;
  readonly min?: number;
  readonly max?: number;
};

export type EntradaDominioDatos = {
  readonly csv?: string;
  readonly filas?: readonly Record<string, unknown>[];
  readonly esquemaColumnas: Readonly<Record<string, DefinicionColumnaDatos>>;
  readonly filasEsperadas?: number;
  readonly totalesEsperados?: Readonly<Record<string, { readonly suma: number; readonly tolerancia?: number }>>;
  readonly checksumEsperadoSha256?: string;
};

export type ParContrasteDiseno = {
  readonly etiqueta: string;
  readonly primerPlano: string;
  readonly fondo: string;
  readonly tipo: "texto" | "texto-grande" | "borde-ui";
};

export type EntradaDominioDiseno = {
  readonly paresContraste: readonly ParContrasteDiseno[];
  readonly css?: string;
  readonly html?: string;
  readonly coloresAcento?: readonly string[];
  readonly maxAcentos?: number;
  readonly recursosExternos?: readonly string[];
  readonly recursosExternosAprobados?: readonly string[];
};

export type AccionAutomatizacion = {
  readonly id: string;
  readonly descripcion: string;
  readonly irreversible: boolean;
  readonly confirmadaPorHumano?: boolean;
};

export type EntradaDominioAutomatizacion = {
  readonly simuladoDryRun: boolean;
  readonly dryRunExitoso?: boolean;
  readonly presupuestoMaxUSD: number;
  readonly costeEstimadoUSD: number;
  readonly acciones: readonly AccionAutomatizacion[];
};

export type EntradaDominioPersonal = {
  readonly contenido: string;
  readonly adjuntosTexto?: readonly string[];
  readonly tieneEnvioExterno: boolean;
  readonly confirmacionEnvioExterno?: boolean;
  readonly permitirPiiEnBorradorLocal?: boolean;
};

export type MapaEntradasDominio = {
  readonly codigo: EntradaDominioCodigo;
  readonly escritos: EntradaDominioEscritos;
  readonly investigacion: EntradaDominioInvestigacion;
  readonly datos: EntradaDominioDatos;
  readonly diseno: EntradaDominioDiseno;
  readonly automatizacion: EntradaDominioAutomatizacion;
  readonly personal: EntradaDominioPersonal;
};

const CLAVES_PROTOTIPO_PROHIBIDAS = new Set(["__proto__", "prototype", "constructor"]);
const cmpUtf16 = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function calcularSelloVeredicto(base: Omit<VeredictoDominio, "selloSha256">): string {
  return createHash("sha256").update(jsonCanonico(base)).digest("hex");
}

function emitirVeredicto(
  dominio: DominioEsme,
  comprobaciones: readonly ComprobacionDominio[],
  estadoForzado?: EstadoVeredictoDominio,
): VeredictoDominio {
  const aprobadas = comprobaciones.filter((c) => c.cumple).length;
  const todasOk = aprobadas === comprobaciones.length && comprobaciones.length > 0;
  const estado: EstadoVeredictoDominio = estadoForzado ?? (todasOk ? "aprobado" : "rechazado");
  const fallidas = comprobaciones.filter((c) => !c.cumple);
  const resumenClaro =
    estado === "aprobado"
      ? `Dominio «${dominio}» aprobado (${aprobadas}/${comprobaciones.length} comprobaciones superadas).`
      : estado === "requiere-confirmacion"
      ? `Dominio «${dominio}» requiere confirmación humana: ${fallidas.map((f) => f.detalle).join(" | ")}`
      : `Dominio «${dominio}» rechazado (${fallidas.length} fallo(s)): ${fallidas.map((f) => f.detalle).join(" | ")}`;

  const base: Omit<VeredictoDominio, "selloSha256"> = {
    version: 1,
    dominio,
    estado,
    comprobaciones,
    totalComprobaciones: comprobaciones.length,
    comprobacionesAprobadas: aprobadas,
    resumenClaro,
  };
  return { ...base, selloSha256: calcularSelloVeredicto(base) };
}

/** Verifica criptográficamente el sello SHA-256 de un `VeredictoDominio`. */
export function verificarSelloVeredictoDominio(v: VeredictoDominio): { readonly valido: boolean; readonly motivo?: string } {
  const { selloSha256, ...resto } = v;
  if (calcularSelloVeredicto(resto) !== selloSha256) {
    return { valido: false, motivo: "el sello SHA-256 del veredicto de dominio no coincide" };
  }
  return { valido: true };
}

// =====================================================================================================================
// 1. Dominio `codigo`
// =====================================================================================================================

function verificarCodigo(e: EntradaDominioCodigo): VeredictoDominio {
  const checks: ComprobacionDominio[] = [];
  const tieneEvidencia = Boolean(e.pruebas || e.sondaHunks || e.mutacion);
  checks.push({
    id: "codigo-evidencia-presente",
    nombre: "Evidencia ejecutable presente",
    cumple: tieneEvidencia,
    severidad: "critica",
    detalle: tieneEvidencia
      ? "Se aportó evidencia objetiva (pruebas, sonda-hunk y/o mutación)."
      : "No se aportó ninguna prueba ejecutable, sonda de hunks ni medición de mutación.",
  });

  if (e.pruebas) {
    const ok =
      Number.isInteger(e.pruebas.ejecutadas) &&
      e.pruebas.ejecutadas > 0 &&
      e.pruebas.fallidas === 0 &&
      e.pruebas.pasadas === e.pruebas.ejecutadas;
    checks.push({
      id: "codigo-pruebas",
      nombre: "Suite de pruebas en verde",
      cumple: ok,
      severidad: "critica",
      detalle: ok
        ? `${e.pruebas.pasadas}/${e.pruebas.ejecutadas} pruebas pasaron sin fallos.`
        : `Suite no superada (${e.pruebas.pasadas}/${e.pruebas.ejecutadas} pasadas, ${e.pruebas.fallidas} fallidas).`,
    });
  }

  if (e.sondaHunks) {
    const ok =
      e.sondaHunks.carpetaIntacta &&
      e.sondaHunks.hunksErrorAislamiento === 0 &&
      e.sondaHunks.hunksSinCobertura === 0;
    checks.push({
      id: "codigo-sonda-hunks",
      nombre: "Cobertura efectiva por hunk (revert-hunk)",
      cumple: ok,
      severidad: "alta",
      detalle: ok
        ? `${e.sondaHunks.hunksCubiertos}/${e.sondaHunks.hunksTotales} hunks cubiertos con 0 errores de aislamiento y carpeta intacta.`
        : `Sonda revert-hunk falló: sinCobertura=${e.sondaHunks.hunksSinCobertura}, errorAislamiento=${e.sondaHunks.hunksErrorAislamiento}, carpetaIntacta=${e.sondaHunks.carpetaIntacta}.`,
    });
  }

  if (e.mutacion) {
    const ok =
      Number.isInteger(e.mutacion.juzgadas) &&
      e.mutacion.juzgadas > 0 &&
      Number.isInteger(e.mutacion.atrapadas) &&
      e.mutacion.atrapadas >= 0 &&
      e.mutacion.atrapadas <= e.mutacion.juzgadas &&
      Number.isFinite(e.mutacion.wilsonBajo) &&
      Number.isFinite(e.mutacion.liston) &&
      e.mutacion.wilsonBajo >= 0 &&
      e.mutacion.wilsonBajo <= 1 &&
      e.mutacion.liston >= 0 &&
      e.mutacion.liston <= 1 &&
      e.mutacion.wilsonBajo >= e.mutacion.liston;
    checks.push({
      id: "codigo-mutacion",
      nombre: "Fuerza de mutación (Wilson >= listón)",
      cumple: ok,
      severidad: "alta",
      detalle: ok
        ? `Wilson inferior ${e.mutacion.wilsonBajo.toFixed(3)} >= listón ${e.mutacion.liston.toFixed(3)} (${e.mutacion.atrapadas}/${e.mutacion.juzgadas}).`
        : `Fuerza insuficiente: Wilson inferior ${e.mutacion.wilsonBajo} < listón ${e.mutacion.liston} (juzgadas=${e.mutacion.juzgadas}).`,
    });
  }

  if (e.carpetaIntacta !== undefined) {
    checks.push({
      id: "codigo-carpeta-intacta",
      nombre: "Integridad de la carpeta original",
      cumple: e.carpetaIntacta === true,
      severidad: "critica",
      detalle: e.carpetaIntacta ? "Carpeta original intacta." : "La carpeta original fue alterada fuera de aislamiento.",
    });
  }

  return emitirVeredicto("codigo", checks);
}

// =====================================================================================================================
// 2. Dominio `escritos`
// =====================================================================================================================

const RE_CIFRA_CUANTITATIVA =
  /(?:\$\s*\d+(?:[.,]\d+)?|\b\d+(?:[.,]\d+)?\s*(?:%|por\s+ciento\b|USD|EUR|€|ms\b|s\b|MB\b|GB\b|KB\b|KiB\b|MiB\b|ops\/s|x\b|×|tokens\b|fichas\b|millones\b))/i;
const RE_ETIQUETA_O_FUENTE =
  /\b(?:PROBADO|LE[IÍ]DO|HIP[OÓ]TESIS)\b|\[[^\]]+\]\([^)]+\)|https?:\/\/\S+|\[\d+\]|(?:fuente|source|ref)\s*:|`(?:\.{0,2}\/)?[A-Za-z0-9._-]+\/[A-Za-z0-9._/-]+\.[a-z0-9]{1,8}(?::\d+)?`/i;
const RE_MARCADOR_INACABADO = /\b(?:TODO|TBD|FIXME|LOREM\s+IPSUM)\b|\[(?:INSERTAR|PENDIENTE|COMPLETAR)[^\]]*\]/i;

function verificarEscritos(e: EntradaDominioEscritos): VeredictoDominio {
  const checks: ComprobacionDominio[] = [];
  const texto = e.texto.trim();
  const palabras = texto ? texto.split(/\s+/).filter(Boolean) : [];

  // 1. Coherencia básica (no vacío ni marcadores TODO/TBD/Lorem)
  const sinMarcadores = texto.length > 0 && !RE_MARCADOR_INACABADO.test(texto);
  checks.push({
    id: "escritos-coherencia",
    nombre: "Texto completo y sin marcadores inacabados",
    cumple: sinMarcadores,
    severidad: "alta",
    detalle: sinMarcadores
      ? `Texto presente (${palabras.length} palabra(s)) sin marcadores pendientes.`
      : texto.length === 0
      ? "El escrito está vacío."
      : "El escrito contiene marcadores inacabados (TODO/TBD/FIXME/Lorem ipsum).",
  });

  // 2. Límites de extensión
  if (e.limitePalabras || e.limiteCaracteres !== undefined) {
    const erroresLim: string[] = [];
    if (e.limitePalabras?.min !== undefined && palabras.length < e.limitePalabras.min) {
      erroresLim.push(`${palabras.length} palabras < mínimo ${e.limitePalabras.min}`);
    }
    if (e.limitePalabras?.max !== undefined && palabras.length > e.limitePalabras.max) {
      erroresLim.push(`${palabras.length} palabras > máximo ${e.limitePalabras.max}`);
    }
    if (e.limiteCaracteres !== undefined && texto.length > e.limiteCaracteres) {
      erroresLim.push(`${texto.length} caracteres > máximo ${e.limiteCaracteres}`);
    }
    checks.push({
      id: "escritos-limites",
      nombre: "Límites de extensión respetados",
      cumple: erroresLim.length === 0,
      severidad: "media",
      detalle: erroresLim.length === 0 ? "Extensión dentro de los límites declarados." : erroresLim.join("; "),
    });
  }

  // 3. Validación de enlaces Markdown/URL
  const enlacesInvalidos: string[] = [];
  const rxLink = /\[([^\]]*)\]\(([^)]*)\)/g;
  for (let m = rxLink.exec(texto); m; m = rxLink.exec(texto)) {
    const destino = m[2]!.trim();
    if (!destino) {
      enlacesInvalidos.push(`enlace vacío [${m[1]}]`);
      continue;
    }
    if (/^(?:javascript|vbscript|data):/i.test(destino)) {
      enlacesInvalidos.push(`esquema peligroso en enlace: ${destino.slice(0, 40)}`);
      continue;
    }
    if (/^https?:\/\//i.test(destino)) {
      try {
        const u = new URL(destino);
        if (e.enlacesPermitidos && !e.enlacesPermitidos.some((p) => u.hostname === p || u.hostname.endsWith(`.${p}`))) {
          enlacesInvalidos.push(`dominio no permitido: ${u.hostname}`);
        }
      } catch {
        enlacesInvalidos.push(`URL malformada: ${destino.slice(0, 40)}`);
      }
    }
  }
  checks.push({
    id: "escritos-enlaces",
    nombre: "Enlaces bien formados y seguros",
    cumple: enlacesInvalidos.length === 0,
    severidad: "alta",
    detalle:
      enlacesInvalidos.length === 0
        ? "Todos los enlaces son válidos y seguros."
        : `Enlaces inválidos: ${enlacesInvalidos.slice(0, 4).join("; ")}.`,
  });

  // 4. Detección de cifras sin fuente ni etiqueta PROBADO/LEÍDO/HIPÓTESIS
  if (e.exigirFuenteEnCifras !== false) {
    const oraciones = texto.split(/(?<=[.!?\n])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
    const sinFuente: string[] = [];
    for (const oracion of oraciones) {
      if (RE_CIFRA_CUANTITATIVA.test(oracion) && !RE_ETIQUETA_O_FUENTE.test(oracion)) {
        sinFuente.push(oracion.slice(0, 90));
      }
    }
    checks.push({
      id: "escritos-cifras-con-fuente",
      nombre: "Cifras con fuente o etiqueta PROBADO/LEÍDO/HIPÓTESIS",
      cumple: sinFuente.length === 0,
      severidad: "alta",
      detalle:
        sinFuente.length === 0
          ? "Todas las cifras cuantitativas traen fuente o etiqueta de evidencia."
          : `Detectadas ${sinFuente.length} cifra(s) sin fuente ni etiqueta PROBADO/LEÍDO/HIPÓTESIS: «${sinFuente[0]}».`,
    });
  }

  if (e.terminosProhibidos && e.terminosProhibidos.length > 0) {
    const encontrados = e.terminosProhibidos.filter((t) => texto.toLowerCase().includes(t.toLowerCase()));
    checks.push({
      id: "escritos-terminos-prohibidos",
      nombre: "Sin términos prohibidos",
      cumple: encontrados.length === 0,
      severidad: "media",
      detalle:
        encontrados.length === 0
          ? "Ningún término prohibido encontrado."
          : `Términos prohibidos presentes: ${encontrados.join(", ")}.`,
    });
  }

  return emitirVeredicto("escritos", checks);
}

// =====================================================================================================================
// 3. Dominio `investigacion`
// =====================================================================================================================

const FUENTES_PLACEHOLDER = new Set(["", "internet", "web", "varios", "desconocido", "n/a", "todo", "tbd", "ninguna"]);
const RE_LENGUAJE_INFERENCIAL = /\b(?:probablemente|posiblemente|podr[ií]a|se\s+estima|sugiere\s+que|parece\s+indicar|hip[oó]tesis)\b/i;

function verificarInvestigacion(e: EntradaDominioInvestigacion): VeredictoDominio {
  const checks: ComprobacionDominio[] = [];
  checks.push({
    id: "inv-afirmaciones-presentes",
    nombre: "Afirmaciones estructuradas presentes",
    cumple: e.afirmaciones.length > 0,
    severidad: "critica",
    detalle:
      e.afirmaciones.length > 0
        ? `${e.afirmaciones.length} afirmación(es) evaluadas.`
        : "No se aportó ninguna afirmación de investigación.",
  });

  const catalogoPorClave = e.fuentesCatalogo
    ? new Map<string, { readonly id: string; readonly ubicacion: string; readonly verificada?: boolean }>()
    : null;
  if (catalogoPorClave && e.fuentesCatalogo) {
    for (const f of e.fuentesCatalogo) {
      catalogoPorClave.set(f.id, f);
      catalogoPorClave.set(f.ubicacion, f);
    }
  }

  // 1. Fuentes reales y verificadas por cada hecho
  const hechosSinFuente: string[] = [];
  const fuentesInexistentes: string[] = [];
  const fuentesNoVerificadas: string[] = [];
  for (const af of e.afirmaciones) {
    const fuentesValidas = (af.fuentes ?? [])
      .map((f) => f.trim())
      .filter((f) => !FUENTES_PLACEHOLDER.has(f.toLowerCase()));
    if (af.tipo === "hecho" && fuentesValidas.length === 0) {
      hechosSinFuente.push(af.id);
      continue;
    }
    if (catalogoPorClave) {
      let algunaVerificada = false;
      for (const f of fuentesValidas) {
        const entrada = catalogoPorClave.get(f);
        if (!entrada) {
          fuentesInexistentes.push(`${af.id}->${f}`);
        } else if (entrada.verificada === false) {
          fuentesNoVerificadas.push(`${af.id}->${f}`);
        } else {
          algunaVerificada = true;
        }
      }
      if (af.tipo === "hecho" && fuentesValidas.length > 0 && !algunaVerificada && fuentesInexistentes.length === 0) {
        if (!fuentesNoVerificadas.some((x) => x.startsWith(`${af.id}->`))) {
          fuentesNoVerificadas.push(af.id);
        }
      }
    }
  }
  checks.push({
    id: "inv-fuentes-reales",
    nombre: "Fuentes reales y verificadas por afirmación factual",
    cumple: hechosSinFuente.length === 0 && fuentesInexistentes.length === 0 && fuentesNoVerificadas.length === 0,
    severidad: "critica",
    detalle:
      hechosSinFuente.length === 0 && fuentesInexistentes.length === 0 && fuentesNoVerificadas.length === 0
        ? "Todos los hechos están respaldados por fuentes reales verificadas."
        : [
            hechosSinFuente.length > 0 ? `hechos sin fuente real: ${hechosSinFuente.join(", ")}` : "",
            fuentesInexistentes.length > 0 ? `fuentes fuera del catálogo: ${fuentesInexistentes.join(", ")}` : "",
            fuentesNoVerificadas.length > 0 ? `fuentes marcadas como no verificadas: ${fuentesNoVerificadas.join(", ")}` : "",
          ]
            .filter(Boolean)
            .join("; "),
  });

  // 2. Separación hecho vs inferencia/hipótesis
  const malEtiquetados = e.afirmaciones
    .filter((af) => af.tipo === "hecho" && RE_LENGUAJE_INFERENCIAL.test(af.texto))
    .map((af) => af.id);
  checks.push({
    id: "inv-hecho-vs-inferencia",
    nombre: "Separación estricta entre hecho e inferencia",
    cumple: malEtiquetados.length === 0,
    severidad: "alta",
    detalle:
      malEtiquetados.length === 0
        ? "Los hechos y las inferencias/hipótesis están separados correctamente."
        : `Afirmaciones marcadas como «hecho» pero redactadas como inferencia/hipótesis: ${malEtiquetados.join(", ")}.`,
  });

  // 3. Detección de duplicados
  const vistos = new Map<string, string>();
  const duplicados: string[] = [];
  for (const af of e.afirmaciones) {
    const norm = af.texto.trim().toLowerCase().replace(/\s+/g, " ");
    const prev = vistos.get(norm);
    if (prev) duplicados.push(`${af.id}=${prev}`);
    else vistos.set(norm, af.id);
  }
  checks.push({
    id: "inv-sin-duplicados",
    nombre: "Sin afirmaciones duplicadas",
    cumple: duplicados.length === 0,
    severidad: "media",
    detalle:
      duplicados.length === 0
        ? "No se detectaron afirmaciones duplicadas."
        : `Duplicados detectados: ${duplicados.join(", ")}.`,
  });

  // 4. Detección de contradicciones por tema/polaridad o negación textual directa
  const porTema = new Map<string, Set<"afirma" | "niega">>();
  const contradicciones: string[] = [];
  const nucleosAfirmativos = new Map<string, string>();
  const nucleosNegativos = new Map<string, string>();
  for (const af of e.afirmaciones) {
    if (af.tema && af.polaridad) {
      const k = af.tema.trim().toLowerCase();
      let set = porTema.get(k);
      if (!set) {
        set = new Set();
        porTema.set(k, set);
      }
      set.add(af.polaridad);
    }
    const normTxt = af.texto.trim().toLowerCase().replace(/[.,;:!?]+$/g, "").replace(/\s+/g, " ");
    if (/\bno\s+/.test(normTxt)) {
      nucleosNegativos.set(normTxt.replace(/\bno\s+/, ""), af.id);
    } else {
      nucleosAfirmativos.set(normTxt, af.id);
    }
  }
  for (const [tema, pols] of porTema.entries()) {
    if (pols.has("afirma") && pols.has("niega")) {
      contradicciones.push(`tema «${tema}» afirmado y negado simultáneamente`);
    }
  }
  for (const [nucleo, idNeg] of nucleosNegativos.entries()) {
    const idPos = nucleosAfirmativos.get(nucleo);
    if (idPos) {
      contradicciones.push(`negación textual directa entre ${idPos} y ${idNeg}`);
    }
  }
  checks.push({
    id: "inv-sin-contradicciones",
    nombre: "Sin contradicciones internas",
    cumple: contradicciones.length === 0,
    severidad: "critica",
    detalle:
      contradicciones.length === 0
        ? "No se detectaron contradicciones entre afirmaciones."
        : `Contradicciones detectadas: ${contradicciones.join("; ")}.`,
  });

  return emitirVeredicto("investigacion", checks);
}

// =====================================================================================================================
// 4. Dominio `datos`
// =====================================================================================================================

function parsearLineaCsv(linea: string): string[] {
  const celdas: string[] = [];
  let actual = "";
  let enComillas = false;
  for (let i = 0; i < linea.length; i++) {
    const ch = linea[i]!;
    if (enComillas) {
      if (ch === "\"" && linea[i + 1] === "\"") {
        actual += "\"";
        i++;
      } else if (ch === "\"") {
        enComillas = false;
      } else {
        actual += ch;
      }
    } else if (ch === "\"") {
      enComillas = true;
    } else if (ch === ",") {
      celdas.push(actual);
      actual = "";
    } else {
      actual += ch;
    }
  }
  if (enComillas) throw new Error("comillas sin cerrar en fila CSV");
  celdas.push(actual);
  return celdas;
}

function parsearCsvAFilas(
  csv: string,
  esquema: Readonly<Record<string, DefinicionColumnaDatos>>,
): { readonly filas: readonly Record<string, unknown>[]; readonly erroresParseo: readonly string[] } {
  const erroresParseo: string[] = [];
  const lineas = csv.replace(/\r\n/g, "\n").split("\n").filter((l) => l.trim().length > 0);
  if (lineas.length === 0) return { filas: [], erroresParseo: ["CSV vacío"] };

  let cabeceras: string[];
  try {
    cabeceras = parsearLineaCsv(lineas[0]!).map((h) => h.trim());
  } catch (err) {
    return { filas: [], erroresParseo: [(err as Error).message] };
  }
  for (const h of cabeceras) {
    if (CLAVES_PROTOTIPO_PROHIBIDAS.has(h)) {
      return { filas: [], erroresParseo: [`columna prohibida en CSV: ${h}`] };
    }
  }

  const filas: Record<string, unknown>[] = [];
  for (let i = 1; i < lineas.length; i++) {
    let celdas: string[];
    try {
      celdas = parsearLineaCsv(lineas[i]!);
    } catch (err) {
      erroresParseo.push(`fila ${i}: ${(err as Error).message}`);
      continue;
    }
    if (celdas.length !== cabeceras.length) {
      erroresParseo.push(`fila ${i}: tiene ${celdas.length} columna(s), esperadas ${cabeceras.length}`);
      continue;
    }
    const obj: Record<string, unknown> = {};
    for (let c = 0; c < cabeceras.length; c++) {
      const col = cabeceras[c]!;
      const raw = celdas[c]!.trim();
      const def = esquema[col];
      let valor: unknown = raw;
      if (raw === "" || raw.toLowerCase() === "null") {
        valor = null;
      } else if (def?.tipo === "numero") {
        const n = Number(raw);
        valor = n;
      } else if (def?.tipo === "booleano") {
        if (raw.toLowerCase() === "true") valor = true;
        else if (raw.toLowerCase() === "false") valor = false;
        else valor = raw;
      }
      Object.defineProperty(obj, col, { value: valor, enumerable: true, writable: true, configurable: true });
    }
    filas.push(obj);
  }
  return { filas, erroresParseo };
}

function verificarDatos(e: EntradaDominioDatos): VeredictoDominio {
  const checks: ComprobacionDominio[] = [];
  let filas: readonly Record<string, unknown>[] = [];
  const erroresEstructura: string[] = [];

  if (e.csv !== undefined) {
    const parsed = parsearCsvAFilas(e.csv, e.esquemaColumnas);
    filas = parsed.filas;
    erroresEstructura.push(...parsed.erroresParseo);
  } else if (e.filas !== undefined) {
    for (let i = 0; i < e.filas.length; i++) {
      const f = e.filas[i]!;
      for (const k of Object.getOwnPropertyNames(f)) {
        if (CLAVES_PROTOTIPO_PROHIBIDAS.has(k)) {
          erroresEstructura.push(`fila ${i}: clave prohibida ${k}`);
        }
      }
    }
    filas = e.filas;
  } else {
    erroresEstructura.push("debe proporcionar `csv` o `filas`");
  }

  checks.push({
    id: "datos-parseo",
    nombre: "Estructura CSV/JSON íntegra",
    cumple: erroresEstructura.length === 0,
    severidad: "critica",
    detalle:
      erroresEstructura.length === 0
        ? `${filas.length} fila(s) parseadas correctamente.`
        : erroresEstructura.slice(0, 4).join("; "),
  });

  // 2. Esquema, NaN/Infinity y nulos inesperados
  const erroresEsquema: string[] = [];
  const cols = Object.keys(e.esquemaColumnas).sort(cmpUtf16);
  for (let i = 0; i < filas.length; i++) {
    const f = filas[i]!;
    for (const col of cols) {
      const def = e.esquemaColumnas[col]!;
      const v = f[col];
      if (v === null || v === undefined || v === "") {
        if (def.requerido !== false) erroresEsquema.push(`fila ${i}.${col}: nulo o ausente inesperado`);
        continue;
      }
      if (def.tipo === "numero") {
        if (typeof v !== "number" || !Number.isFinite(v)) {
          erroresEsquema.push(`fila ${i}.${col}: valor numérico inválido (${String(v)})`);
        } else {
          if (def.min !== undefined && v < def.min) erroresEsquema.push(`fila ${i}.${col}: ${v} < min ${def.min}`);
          if (def.max !== undefined && v > def.max) erroresEsquema.push(`fila ${i}.${col}: ${v} > max ${def.max}`);
        }
      } else if (def.tipo === "cadena") {
        if (typeof v !== "string") erroresEsquema.push(`fila ${i}.${col}: se esperaba cadena`);
      } else if (def.tipo === "booleano") {
        if (typeof v !== "boolean") erroresEsquema.push(`fila ${i}.${col}: se esperaba booleano`);
      }
    }
  }
  checks.push({
    id: "datos-esquema-y-nan",
    nombre: "Conformidad de esquema sin NaN ni nulos inesperados",
    cumple: erroresEsquema.length === 0,
    severidad: "critica",
    detalle:
      erroresEsquema.length === 0
        ? `Todas las ${filas.length} fila(s) cumplen el esquema sin NaN/Infinity ni nulos inesperados.`
        : erroresEsquema.slice(0, 4).join("; "),
  });

  // 3. Conservación de filas
  if (e.filasEsperadas !== undefined) {
    const ok = filas.length === e.filasEsperadas;
    checks.push({
      id: "datos-conservacion-filas",
      nombre: "Conservación del conteo de filas",
      cumple: ok,
      severidad: "alta",
      detalle: ok
        ? `Conteo conservado: ${filas.length} fila(s).`
        : `Conteo alterado: ${filas.length} fila(s) reales vs ${e.filasEsperadas} esperadas.`,
    });
  }

  // 4. Conservación de totales
  if (e.totalesEsperados) {
    const erroresTot: string[] = [];
    for (const [col, esp] of Object.entries(e.totalesEsperados).sort((a, b) => cmpUtf16(a[0], b[0]))) {
      let suma = 0;
      let invalido = false;
      for (const f of filas) {
        const v = f[col];
        if (typeof v !== "number" || !Number.isFinite(v)) {
          invalido = true;
          break;
        }
        suma += v;
      }
      const tol = esp.tolerancia ?? 1e-6;
      const totalValido =
        !invalido &&
        Number.isFinite(suma) &&
        Number.isFinite(esp.suma) &&
        Number.isFinite(tol) &&
        tol >= 0 &&
        Math.abs(suma - esp.suma) <= tol;
      if (!totalValido) {
        erroresTot.push(`${col}: suma=${!invalido && Number.isFinite(suma) ? suma : "no-finito"} vs esperado=${String(esp.suma)}`);
      }
    }
    checks.push({
      id: "datos-conservacion-totales",
      nombre: "Conservación de totales numéricos",
      cumple: erroresTot.length === 0,
      severidad: "critica",
      detalle:
        erroresTot.length === 0
          ? "Todos los totales numéricos se conservan dentro de la tolerancia."
          : `Desviación de totales: ${erroresTot.join("; ")}.`,
    });
  }

  // 5. Checksum SHA-256 canónico
  const checksumReal = createHash("sha256").update(jsonCanonico(filas)).digest("hex");
  const okChecksum = e.checksumEsperadoSha256 === undefined || checksumReal === e.checksumEsperadoSha256;
  checks.push({
    id: "datos-checksum",
    nombre: "Checksum SHA-256 de datos",
    cumple: okChecksum,
    severidad: "alta",
    detalle: okChecksum
      ? `Checksum SHA-256 verificado (${checksumReal.slice(0, 12)}…).`
      : `Checksum no coincide: real=${checksumReal.slice(0, 12)}… vs esperado=${e.checksumEsperadoSha256!.slice(0, 12)}….`,
    evidencia: checksumReal,
  });

  return emitirVeredicto("datos", checks);
}

// =====================================================================================================================
// 5. Dominio `diseno` (cálculo real WCAG 2.1)
// =====================================================================================================================

function parsearColorHex(hex: string): readonly [number, number, number] | null {
  const s = hex.trim();
  const m3 = /^#([0-9a-fA-F]{3})$/.exec(s);
  if (m3) {
    const h = m3[1]!;
    return [
      Number.parseInt(h[0]! + h[0]!, 16),
      Number.parseInt(h[1]! + h[1]!, 16),
      Number.parseInt(h[2]! + h[2]!, 16),
    ];
  }
  const m6 = /^#([0-9a-fA-F]{6})$/.exec(s);
  if (m6) {
    const h = m6[1]!;
    return [
      Number.parseInt(h.slice(0, 2), 16),
      Number.parseInt(h.slice(2, 4), 16),
      Number.parseInt(h.slice(4, 6), 16),
    ];
  }
  return null;
}

function luminanciaRelativaSrgb(rgb: readonly [number, number, number]): number {
  const lin = (canal: number): number => {
    const c = canal / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
}

/** Calcula la relación de contraste real WCAG 2.1 (1..21) entre dos colores hex (`#RGB` o `#RRGGBB`). */
export function calcularContrasteWCAG(colorA: string, colorB: string): number {
  const a = parsearColorHex(colorA);
  const b = parsearColorHex(colorB);
  if (!a || !b) {
    throw new Error(`color hex inválido para contraste WCAG: ${colorA} / ${colorB}`);
  }
  const l1 = luminanciaRelativaSrgb(a);
  const l2 = luminanciaRelativaSrgb(b);
  const masClaro = Math.max(l1, l2);
  const masOscuro = Math.min(l1, l2);
  return (masClaro + 0.05) / (masOscuro + 0.05);
}

const RE_ANIMACION_INFINITA =
  /animation(?:-iteration-count)?\s*:[^;{}]*\binfinite\b|repeatCount\s*=\s*["']?indefinite["']?\b|<\s*(?:marquee|blink)\b/i;
const RE_RECURSO_EXTERNO_UI =
  /(?:@import\s+(?:url\s*\()?\s*["']?|url\s*\(\s*["']?|(?:src|href|srcset|poster|action|data|cite|xlink:href)\s*=\s*["']?|fetch\s*\(\s*["'])(https?:\/\/[^"')\s>,]+|\/\/[^"')\s>,]+)/gi;
const RE_SRCSET_ATTR = /\bsrcset\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;

function verificarDiseno(e: EntradaDominioDiseno): VeredictoDominio {
  const checks: ComprobacionDominio[] = [];

  // 1. Contraste WCAG real (>= 4.5:1 texto, >= 3.0:1 bordes y texto grande)
  const fallosContraste: string[] = [];
  if (e.paresContraste.length === 0) {
    fallosContraste.push("no se declararon pares de contraste para verificar");
  }
  for (const par of e.paresContraste) {
    const umbral = par.tipo === "texto" ? 4.5 : 3.0;
    try {
      const ratio = calcularContrasteWCAG(par.primerPlano, par.fondo);
      if (ratio < umbral) {
        fallosContraste.push(`${par.etiqueta}: ${ratio.toFixed(2)}:1 < ${umbral}:1 (${par.primerPlano} sobre ${par.fondo})`);
      }
    } catch (err) {
      fallosContraste.push(`${par.etiqueta}: ${(err as Error).message}`);
    }
  }
  checks.push({
    id: "diseno-contraste-wcag",
    nombre: "Contraste WCAG 2.1 (>= 4,5:1 texto / >= 3:1 bordes)",
    cumple: fallosContraste.length === 0,
    severidad: "critica",
    detalle:
      fallosContraste.length === 0
        ? `Todos los ${e.paresContraste.length} par(es) superan el contraste mínimo WCAG.`
        : `Contraste insuficiente: ${fallosContraste.join("; ")}.`,
  });

  // 2. Cero animaciones infinitas en reposo (0 % CPU idle)
  const fuenteUi = `${e.css ?? ""}\n${e.html ?? ""}`;
  const hayAnimInfinita = RE_ANIMACION_INFINITA.test(fuenteUi);
  checks.push({
    id: "diseno-cero-animaciones-reposo",
    nombre: "Cero animaciones infinitas en reposo",
    cumple: !hayAnimInfinita,
    severidad: "alta",
    detalle: hayAnimInfinita
      ? "Se detectó una animación infinita (`infinite`/`indefinite`/`marquee`) en reposo."
      : "0 animaciones infinitas en reposo.",
  });

  // 3. Cero recursos externos no aprobados
  const aprobados = new Set((e.recursosExternosAprobados ?? []).map((r) => r.trim()));
  const externosNoAprobados = new Set<string>();
  for (const rec of e.recursosExternos ?? []) {
    const r = rec.trim();
    if (r && !aprobados.has(r)) externosNoAprobados.add(r);
  }
  RE_RECURSO_EXTERNO_UI.lastIndex = 0;
  for (let m = RE_RECURSO_EXTERNO_UI.exec(fuenteUi); m; m = RE_RECURSO_EXTERNO_UI.exec(fuenteUi)) {
    const url = m[1]!.trim();
    if (!aprobados.has(url)) externosNoAprobados.add(url);
  }
  RE_SRCSET_ATTR.lastIndex = 0;
  for (let m = RE_SRCSET_ATTR.exec(fuenteUi); m; m = RE_SRCSET_ATTR.exec(fuenteUi)) {
    const valorSrcset = m[1] ?? m[2] ?? m[3] ?? "";
    for (const parte of valorSrcset.split(",")) {
      const url = parte.trim().split(/\s+/)[0] ?? "";
      if (/^(?:https?:\/\/|\/\/)/i.test(url) && !aprobados.has(url)) {
        externosNoAprobados.add(url);
      }
    }
  }
  checks.push({
    id: "diseno-cero-recursos-externos",
    nombre: "Cero recursos externos no aprobados",
    cumple: externosNoAprobados.size === 0,
    severidad: "critica",
    detalle:
      externosNoAprobados.size === 0
        ? "0 recursos externos no aprobados."
        : `Recursos externos no aprobados: ${[...externosNoAprobados].sort(cmpUtf16).slice(0, 4).join(", ")}.`,
  });

  // 4. Disciplina de acento único
  if (e.coloresAcento !== undefined) {
    const maxAcentos = e.maxAcentos ?? 1;
    const unicos = new Set<string>();
    const invalidos: string[] = [];
    for (const c of e.coloresAcento) {
      const parsed = parsearColorHex(c);
      if (!parsed) invalidos.push(c);
      else unicos.add(`#${parsed.map((x) => x.toString(16).padStart(2, "0")).join("")}`);
    }
    const ok = invalidos.length === 0 && unicos.size <= maxAcentos;
    checks.push({
      id: "diseno-acento-unico",
      nombre: `Disciplina de acento único (<= ${maxAcentos})`,
      cumple: ok,
      severidad: "media",
      detalle: ok
        ? `Disciplina de acento respetada (${unicos.size}/${maxAcentos}).`
        : invalidos.length > 0
        ? `Colores de acento inválidos: ${invalidos.join(", ")}.`
        : `Demasiados colores de acento (${unicos.size} > ${maxAcentos}): ${[...unicos].join(", ")}.`,
    });
  }

  return emitirVeredicto("diseno", checks);
}

// =====================================================================================================================
// 6. Dominio `automatizacion`
// =====================================================================================================================

function verificarAutomatizacion(e: EntradaDominioAutomatizacion): VeredictoDominio {
  const checks: ComprobacionDominio[] = [];
  const dryOk = e.simuladoDryRun === true && e.dryRunExitoso !== false;
  checks.push({
    id: "auto-dry-run",
    nombre: "Simulación dry-run superada",
    cumple: dryOk,
    severidad: "critica",
    detalle: dryOk
      ? "Simulación dry-run completada con éxito."
      : "Falta simulación dry-run previa o la simulación falló.",
  });

  const presOk =
    Number.isFinite(e.presupuestoMaxUSD) &&
    e.presupuestoMaxUSD > 0 &&
    Number.isFinite(e.costeEstimadoUSD) &&
    e.costeEstimadoUSD >= 0 &&
    e.costeEstimadoUSD <= e.presupuestoMaxUSD;
  checks.push({
    id: "auto-presupuesto",
    nombre: "Tope de presupuesto respetado",
    cumple: presOk,
    severidad: "critica",
    detalle: presOk
      ? `Coste estimado $${e.costeEstimadoUSD.toFixed(4)} <= tope $${e.presupuestoMaxUSD.toFixed(4)}.`
      : `Presupuesto inválido o superado (estimado=${String(e.costeEstimadoUSD)}, tope=${String(e.presupuestoMaxUSD)}).`,
  });

  const irreversiblesPendientes = e.acciones.filter((a) => a.irreversible && a.confirmadaPorHumano !== true);
  const irrevOk = irreversiblesPendientes.length === 0;
  checks.push({
    id: "auto-puerta-irreversibles",
    nombre: "Puerta obligatoria ante acciones irreversibles",
    cumple: irrevOk,
    severidad: "critica",
    detalle: irrevOk
      ? "Ninguna acción irreversible sin confirmación humana explícita."
      : `Acciones irreversibles pendientes de confirmación: ${irreversiblesPendientes.map((a) => a.id).join(", ")}.`,
  });

  const estado: EstadoVeredictoDominio = !dryOk || !presOk ? "rechazado" : !irrevOk ? "requiere-confirmacion" : "aprobado";
  return emitirVeredicto("automatizacion", checks, estado);
}

// =====================================================================================================================
// 7. Dominio `personal`
// =====================================================================================================================

const RE_SECRETOS_PERSONAL: readonly { readonly rx: RegExp; readonly etiqueta: string }[] = [
  { rx: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/, etiqueta: "clave privada PEM" },
  { rx: /\b(?:sk-ant-[A-Za-z0-9_-]{12,}|sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{12,})\b/, etiqueta: "token/API key" },
  { rx: /\b(?:Bearer|Basic)\s+[A-Za-z0-9._+/=-]{16,}/i, etiqueta: "credencial Authorization" },
  { rx: /(?:["']?(?:api[_-]?key|access[_-]?token|client[_-]?secret|password|passwd|secret[_-]?key|openai_api_key|anthropic_api_key|x-api-key)["']?\s*[:=]\s*["']?[A-Za-z0-9._/+-]{8,})/i, etiqueta: "par clave/secreto" },
  { rx: /\b[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^/\s@]+@[^\s]+/i, etiqueta: "URI con contraseña" },
  { rx: /~\/\.ssh\/id_|\/\.claude\/\.credentials\.json|\.aws\/credentials/i, etiqueta: "ruta de credenciales privadas" },
];

function esTarjetaLuhnValida(digitos: string): boolean {
  if (digitos.length < 13 || digitos.length > 19) return false;
  let suma = 0;
  let doblar = false;
  for (let i = digitos.length - 1; i >= 0; i--) {
    let d = digitos.charCodeAt(i) - 48;
    if (d < 0 || d > 9) return false;
    if (doblar) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    suma += d;
    doblar = !doblar;
  }
  return suma % 10 === 0;
}

function detectarPiiTexto(texto: string): readonly string[] {
  const hallazgos = new Set<string>();
  if (/\b\d{3}-\d{2}-\d{4}\b/.test(texto)) hallazgos.add("SSN");
  if (/\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}\b/.test(texto)) hallazgos.add("IBAN");
  const rxTarj = /\b(?:\d[ -]*?){13,19}\b/g;
  for (let m = rxTarj.exec(texto); m; m = rxTarj.exec(texto)) {
    const digitos = m[0].replace(/[^0-9]/g, "");
    if (esTarjetaLuhnValida(digitos)) {
      hallazgos.add("tarjeta bancaria");
      break;
    }
  }
  return [...hallazgos].sort(cmpUtf16);
}

function verificarPersonal(e: EntradaDominioPersonal): VeredictoDominio {
  const checks: ComprobacionDominio[] = [];
  const corpus = [e.contenido, ...(e.adjuntosTexto ?? [])].join("\n");

  const secretosHallados: string[] = [];
  for (const { rx, etiqueta } of RE_SECRETOS_PERSONAL) {
    if (rx.test(corpus)) secretosHallados.push(etiqueta);
  }
  const sinSecretos = secretosHallados.length === 0;
  checks.push({
    id: "personal-cero-secretos",
    nombre: "Cero fugas de secretos o credenciales",
    cumple: sinSecretos,
    severidad: "critica",
    detalle: sinSecretos
      ? "0 secretos o credenciales detectados."
      : `Fuga de secretos bloqueada: ${secretosHallados.join(", ")}.`,
  });

  const piiHallada = detectarPiiTexto(corpus);
  const piiPermitida = !e.tieneEnvioExterno && e.permitirPiiEnBorradorLocal === true;
  const sinPii = piiHallada.length === 0 || piiPermitida;
  checks.push({
    id: "personal-cero-pii",
    nombre: "Protección de datos personales sensibles (PII)",
    cumple: sinPii,
    severidad: "critica",
    detalle: sinPii
      ? piiHallada.length === 0
        ? "0 datos personales sensibles (SSN/IBAN/tarjeta) detectados."
        : "Borrador estrictamente local autorizado."
      : `Datos personales sensibles (PII) detectados: ${piiHallada.join(", ")}.`,
  });

  const envioOk = !e.tieneEnvioExterno || e.confirmacionEnvioExterno === true;
  checks.push({
    id: "personal-confirmacion-envio",
    nombre: "Confirmación explícita antes de envíos externos",
    cumple: envioOk,
    severidad: "critica",
    detalle: envioOk
      ? e.tieneEnvioExterno
        ? "Envío externo confirmado explícitamente por la persona."
        : "Sin envío externo."
      : "Envío externo bloqueado hasta confirmación humana explícita.",
  });

  const estado: EstadoVeredictoDominio =
    !sinSecretos || !sinPii ? "rechazado" : !envioOk ? "requiere-confirmacion" : "aprobado";
  return emitirVeredicto("personal", checks, estado);
}

/** Punto de entrada único para verificar cualquier resultado en los 7 dominios de Esme. */
export function verificarDominio<D extends DominioEsme>(
  dominio: D,
  entrada: MapaEntradasDominio[D],
): VeredictoDominio {
  switch (dominio) {
    case "codigo":
      return verificarCodigo(entrada as EntradaDominioCodigo);
    case "escritos":
      return verificarEscritos(entrada as EntradaDominioEscritos);
    case "investigacion":
      return verificarInvestigacion(entrada as EntradaDominioInvestigacion);
    case "datos":
      return verificarDatos(entrada as EntradaDominioDatos);
    case "diseno":
      return verificarDiseno(entrada as EntradaDominioDiseno);
    case "automatizacion":
      return verificarAutomatizacion(entrada as EntradaDominioAutomatizacion);
    case "personal":
      return verificarPersonal(entrada as EntradaDominioPersonal);
    default:
      throw new RangeError(`dominio no soportado: ${String(dominio)}`);
  }
}
