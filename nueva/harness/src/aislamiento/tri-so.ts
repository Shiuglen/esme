// Aislamiento Tri-SO (`Palanca P01`):
// Contrato unificado de confinamiento OS-level para Linux (`bwrap`), macOS (`sandbox-exec` / Seatbelt SBPL)
// y Windows (`JobObject` + `AppContainer` / contenedor restringido con lista blanca de rutas), más
// puerta **fail-closed** de autonomía y llavero (bloquea modo autónomo manos libres si falta sandbox o si
// el llavero cae a `basic_text` / texto plano sin almacenamiento seguro del sistema).
import { createHash } from "node:crypto";
import path from "node:path";
import type { PerfilAislamiento } from "../contratos/index.js";
import { AislamientoBwrap, type OpcionesBwrap } from "./bwrap.js";
import type { EstadoAislamiento, OpcionesOrden, ResultadoOrden } from "./tipos.js";

export type PlataformaTriSO = "linux" | "darwin" | "win32" | "otra";
export type BackendTriSO = "linux-bwrap" | "macos-seatbelt" | "windows-mxc" | "ninguno";
export type TipoLlaveroSO = "secret-service" | "kwallet" | "keychain" | "dpapi" | "basic_text" | "ausente";

const LLAVEROS_SEGUROS_POR_SO: Readonly<Record<PlataformaTriSO, ReadonlySet<TipoLlaveroSO>>> = {
  linux: new Set<TipoLlaveroSO>(["secret-service", "kwallet"]),
  darwin: new Set<TipoLlaveroSO>(["keychain"]),
  win32: new Set<TipoLlaveroSO>(["dpapi"]),
  otra: new Set<TipoLlaveroSO>(),
};

const BACKEND_ESPERADO_POR_SO: Readonly<Record<PlataformaTriSO, BackendTriSO | null>> = {
  linux: "linux-bwrap",
  darwin: "macos-seatbelt",
  win32: "windows-mxc",
  otra: null,
};

// Caracteres prohibidos en rutas SBPL para impedir cualquier escape de cadena o inyección de S-expression
// (bloquea `") (allow network-outbound`, comillas, paréntesis, saltos de línea, backslashes, comodines y control)
const RE_CARACTER_PROHIBIDO_SBPL = /[\x00-\x1f\x7f"'\\();`$*?<>|&]/;
// Caracteres prohibidos en rutas Windows MXC / AppContainer
const RE_CARACTER_PROHIBIDO_WIN = /[\x00-\x1f\x7f"'`$;|&<>?*%/]/;
const RE_RUTA_WIN_ABSOLUTA = /^[A-Za-z]:\\(?:[^\\]+(?:\\[^\\]+)*)?$/;
const RE_NOMBRE_RESERVADO_WIN32 = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i;

const SUBRUTAS_CREDENCIALES_POSIX: readonly string[] = [
  ".ssh",
  ".aws",
  ".gnupg",
  ".claude",
  ".config/Esme",
  ".config/gh",
  ".kube",
  ".netrc",
  ".npmrc",
  ".envrc",
  "rea",
  "Daimon/data/mente_v2",
];

const SUBRUTAS_CREDENCIALES_WINDOWS: readonly string[] = [
  ".ssh",
  ".aws",
  ".gnupg",
  ".claude",
  "AppData\\Roaming\\Esme",
  "AppData\\Local\\Esme\\mente",
  ".netrc",
  ".npmrc",
  ".envrc",
  "rea",
];

const RE_RUTA_SENSIBLE_ESCRITURA =
  /(?:^|[\\/])(?:\.ssh|\.aws|\.gnupg|\.claude|\.config[\\/]esme|mente_v2|claves\.env|\.envrc|\.env(?:\.|$)|rea|etc|root|system|windows|program files)(?:[\\/]|$)/i;

export interface EstadoTriSO {
  readonly plataforma: PlataformaTriSO;
  readonly backend: BackendTriSO;
  readonly disponible: boolean;
  readonly version?: string;
  readonly tipoLlavero: TipoLlaveroSO;
  readonly motivo?: string;
}

export interface ResultadoPuertaAutonomia {
  readonly permitirAutonomia: boolean;
  readonly requiereConfirmacionExplicita: boolean;
  readonly backend: BackendTriSO;
  readonly tipoLlavero: TipoLlaveroSO;
  readonly bloqueos: readonly string[];
  readonly motivo: string;
}

export interface OpcionesPerfilSeatbelt {
  /** Carpeta de trabajo aislada (ruta POSIX absoluta sin metacaracteres SBPL). */
  readonly carpetaCopia: string;
  /** Home del usuario (ruta POSIX absoluta) para bloquear subárboles de credenciales. */
  readonly homeUsuario: string;
  readonly soloLectura?: boolean;
  readonly permitirRed?: boolean;
  readonly rutasLecturaExtra?: readonly string[];
  readonly rutasDenegadasExtra?: readonly string[];
}

export interface PerfilSeatbeltGenerado {
  readonly backend: "macos-seatbelt";
  readonly sbpl: string;
  readonly carpetaCopia: string;
  readonly soloLectura: boolean;
  readonly redPermitida: boolean;
  readonly huellaSha256: string;
}

export interface OpcionesWindowsMxc {
  /** Carpeta de trabajo aislada Windows (`C:\...`). */
  readonly carpetaCopia: string;
  /** Perfil de usuario Windows (`C:\Users\...`) para bloquear credenciales. */
  readonly perfilUsuario: string;
  readonly soloLectura?: boolean;
  readonly permitirRed?: boolean;
  readonly memoriaMaxMB?: number;
  readonly limiteProcesos?: number;
  readonly rutasLecturaExtra?: readonly string[];
  readonly rutasDenegadasExtra?: readonly string[];
}

export interface EspecificacionWindowsMxc {
  readonly backend: "windows-mxc";
  readonly version: 1;
  readonly jobObject: {
    readonly killOnJobClose: true;
    readonly activeProcessLimit: number;
    readonly processMemoryLimitBytes: number;
    readonly jobMemoryLimitBytes: number;
    readonly uiRestrictions: readonly [
      "noReadClipboard",
      "noWriteClipboard",
      "noDesktop",
      "noGlobalAtoms",
      "noExitWindows",
    ];
  };
  readonly appContainer: {
    readonly enabled: true;
    readonly lowPrivilegeAppContainer: true;
    readonly capabilities: readonly string[];
    readonly redBloqueada: boolean;
  };
  readonly listaBlancaRutas: {
    readonly lectura: readonly string[];
    readonly escritura: readonly string[];
    readonly denegadas: readonly string[];
  };
  readonly huellaSha256: string;
}

function sha256(txt: string): string {
  return createHash("sha256").update(txt, "utf-8").digest("hex");
}

function normalizarPlataforma(raw: string): PlataformaTriSO {
  if (raw === "linux" || raw === "darwin" || raw === "win32") return raw;
  return "otra";
}

/** Valida estrictamente una ruta POSIX para uso seguro en SBPL (0 inyección de comillas, paréntesis ni saltos). */
export function validarRutaPosixSBPL(ruta: string, etiqueta = "ruta"): string {
  if (typeof ruta !== "string") {
    throw new Error(`${etiqueta} SBPL debe ser texto`);
  }
  const limpia = ruta.trim();
  if (!limpia || limpia.length > 512) {
    throw new Error(`${etiqueta} SBPL vacía o demasiado larga`);
  }
  if (!limpia.startsWith("/")) {
    throw new Error(`${etiqueta} SBPL debe ser absoluta (/...): ${limpia}`);
  }
  if (RE_CARACTER_PROHIBIDO_SBPL.test(limpia)) {
    throw new Error(`${etiqueta} SBPL contiene caracteres prohibidos (posible inyección SBPL)`);
  }
  const segs = limpia.split("/").filter(Boolean);
  if (segs.some((s) => s === ".." || s === ".")) {
    throw new Error(`${etiqueta} SBPL contiene segmentos de traversal prohibidos (.. / .)`);
  }
  return segs.length === 0 ? "/" : `/${segs.join("/")}`;
}

/** Valida estrictamente una ruta absoluta Windows (`C:\...`) rechazando UNC, ADS (`:`), nombres reservados, trailing spaces/dots y traversal. */
export function validarRutaWindowsMxc(ruta: string, etiqueta = "ruta"): string {
  if (typeof ruta !== "string") {
    throw new Error(`${etiqueta} Windows MXC debe ser texto`);
  }
  const limpia = ruta.trim();
  if (!limpia || limpia.length > 512) {
    throw new Error(`${etiqueta} Windows MXC vacía o demasiado larga`);
  }
  if (limpia.startsWith("\\\\")) {
    throw new Error(`${etiqueta} Windows MXC rechaza rutas UNC o de dispositivo (\\\\...)`);
  }
  if (RE_CARACTER_PROHIBIDO_WIN.test(limpia) || !RE_RUTA_WIN_ABSOLUTA.test(limpia)) {
    throw new Error(`${etiqueta} Windows MXC inválida o con caracteres peligrosos`);
  }
  const sinUnidad = limpia.slice(3);
  if (sinUnidad.includes(":")) {
    throw new Error(`${etiqueta} Windows MXC rechaza Alternate Data Streams (:) tras la unidad`);
  }
  const segs = sinUnidad.split("\\").filter(Boolean);
  for (const s of segs) {
    if (s === ".." || s === "." || s.startsWith(" ") || s.endsWith(" ") || s.endsWith(".")) {
      throw new Error(`${etiqueta} Windows MXC contiene segmento traversal o con espacios/puntos finales prohibidos`);
    }
    if (RE_NOMBRE_RESERVADO_WIN32.test(s)) {
      throw new Error(`${etiqueta} Windows MXC contiene nombre reservado Win32 prohibido: «${s}»`);
    }
  }
  const unidad = limpia.slice(0, 2).toUpperCase();
  return segs.length === 0 ? `${unidad}\\` : `${unidad}\\${segs.join("\\")}`;
}

function esAncestroOIgualPosix(candidata: string, objetivo: string): boolean {
  return candidata === "/" || candidata === objetivo || objetivo.startsWith(`${candidata}/`);
}

function esAncestroOIgualWin(candidata: string, objetivo: string): boolean {
  const a = candidata.toLowerCase();
  const b = objetivo.toLowerCase();
  return a.length <= 3 || a === b || b.startsWith(`${a}\\`);
}

function verificarParentesisBalanceadosSBPL(sbpl: string): boolean {
  let nivel = 0;
  let enComillas = false;
  for (let i = 0; i < sbpl.length; i++) {
    const ch = sbpl[i]!;
    if (ch === '"') {
      enComillas = !enComillas;
      continue;
    }
    if (enComillas) continue;
    if (ch === "(") nivel += 1;
    else if (ch === ")") {
      nivel -= 1;
      if (nivel < 0) return false;
    }
  }
  return !enComillas && nivel === 0;
}

/**
 * Genera un perfil macOS Seatbelt (SBPL) endurecido real:
 * - `(version 1)` + `(deny default)` + sin red por defecto (`(deny network*)`).
 * - Permite escritura únicamente sobre `carpetaCopia` (si no es `soloLectura`) y bloquea `.git` y credenciales
 *   al final del perfil (en Seatbelt SBPL prevalece la última regla coincidente).
 * - Rechaza cualquier intento de inyección SBPL (`") (allow network-outbound`, `\n`, `\`, `$`, `;`).
 */
export function generarPerfilSeatbeltSBPL(opciones: OpcionesPerfilSeatbelt): PerfilSeatbeltGenerado {
  const copia = validarRutaPosixSBPL(opciones.carpetaCopia, "carpetaCopia");
  const home = validarRutaPosixSBPL(opciones.homeUsuario, "homeUsuario");
  if (esAncestroOIgualPosix(copia, home) || RE_RUTA_SENSIBLE_ESCRITURA.test(copia)) {
    throw new Error(`carpetaCopia rechazada por seguridad en Seatbelt SBPL (ancestro de home o ruta sensible): ${copia}`);
  }
  const soloLectura = Boolean(opciones.soloLectura);
  const redPermitida = Boolean(opciones.permitirRed);

  const lecturasExtra = (opciones.rutasLecturaExtra ?? []).map((r, i) => {
    const val = validarRutaPosixSBPL(r, `rutasLecturaExtra[${i}]`);
    if (esAncestroOIgualPosix(val, home) || RE_RUTA_SENSIBLE_ESCRITURA.test(val)) {
      throw new Error(`rutasLecturaExtra[${i}] rechazada (raíz, ancestro de home o ruta sensible): ${val}`);
    }
    return val;
  });
  const denegadasExtra = (opciones.rutasDenegadasExtra ?? []).map((r, i) =>
    validarRutaPosixSBPL(r, `rutasDenegadasExtra[${i}]`),
  );

  const denegadasCredenciales = [
    ...SUBRUTAS_CREDENCIALES_POSIX.map((sub) => validarRutaPosixSBPL(`${home}/${sub}`, "credencial")),
    ...denegadasExtra,
  ];
  const gitCopia = validarRutaPosixSBPL(`${copia}/.git`, "gitCopia");

  const lineas: string[] = [
    "(version 1)",
    "(deny default)",
    '(allow process-exec* (subpath "/usr") (subpath "/bin") (subpath "/opt/homebrew"))',
    "(allow process-fork)",
    "(allow sysctl-read)",
    '(allow file-read* (subpath "/usr") (subpath "/bin") (subpath "/System/Library") (subpath "/Library/Frameworks") (subpath "/private/var/tmp"))',
    `(allow file-read* (subpath "${copia}"))`,
  ];

  for (const r of lecturasExtra) {
    lineas.push(`(allow file-read* (subpath "${r}"))`);
  }

  if (!soloLectura) {
    lineas.push(`(allow file-write* (subpath "${copia}"))`);
  } else {
    lineas.push('(deny file-write* (subpath "/"))');
  }

  // En Seatbelt SBPL la ÚLTIMA regla coincidente prevalece: las negaciones críticas van siempre al final
  if (!redPermitida) {
    lineas.push("(deny network*)");
    lineas.push("(deny network-outbound)");
    lineas.push("(deny network-inbound)");
  } else {
    lineas.push('(allow network-outbound (remote ip "localhost:*"))');
  }

  for (const cred of denegadasCredenciales) {
    lineas.push(`(deny file-read* file-write* (subpath "${cred}"))`);
  }
  // Proteger `.git` de la copia en solo lectura incluso en modo escritura
  lineas.push(`(deny file-write* (subpath "${gitCopia}"))`);

  const sbpl = `${lineas.join("\n")}\n`;
  if (!verificarParentesisBalanceadosSBPL(sbpl)) {
    throw new Error("perfil SBPL generado con paréntesis desbalanceados (invariante roto)");
  }
  if (!redPermitida && /\(allow\s+network/i.test(sbpl)) {
    throw new Error("perfil SBPL violó el invariante de red bloqueada");
  }

  return {
    backend: "macos-seatbelt",
    sbpl,
    carpetaCopia: copia,
    soloLectura,
    redPermitida,
    huellaSha256: sha256(sbpl),
  };
}

/**
 * Genera la especificación determinista de confinamiento Windows (`JobObject` + `AppContainer` restringido
 * con lista blanca de rutas y bloqueo de red/portapapeles/credenciales).
 */
export function generarEspecificacionWindowsMxc(opciones: OpcionesWindowsMxc): EspecificacionWindowsMxc {
  const copia = validarRutaWindowsMxc(opciones.carpetaCopia, "carpetaCopia");
  const perfil = validarRutaWindowsMxc(opciones.perfilUsuario, "perfilUsuario");
  if (esAncestroOIgualWin(copia, perfil) || RE_RUTA_SENSIBLE_ESCRITURA.test(copia)) {
    throw new Error(`carpetaCopia rechazada por seguridad en Windows MXC (ancestro de perfil o ruta sensible): ${copia}`);
  }
  const soloLectura = Boolean(opciones.soloLectura);
  const redPermitida = Boolean(opciones.permitirRed);
  const memoriaMaxMB =
    typeof opciones.memoriaMaxMB === "number" && Number.isFinite(opciones.memoriaMaxMB)
      ? Math.max(128, Math.min(8192, Math.floor(opciones.memoriaMaxMB)))
      : 1500;
  const limiteProcesos =
    typeof opciones.limiteProcesos === "number" && Number.isFinite(opciones.limiteProcesos)
      ? Math.max(2, Math.min(256, Math.floor(opciones.limiteProcesos)))
      : 32;

  const lecturaExtra = (opciones.rutasLecturaExtra ?? []).map((r, i) => {
    const val = validarRutaWindowsMxc(r, `rutasLecturaExtra[${i}]`);
    if (esAncestroOIgualWin(val, perfil) || RE_RUTA_SENSIBLE_ESCRITURA.test(val)) {
      throw new Error(`rutasLecturaExtra[${i}] rechazada en Windows MXC (raíz, ancestro de perfil o ruta sensible): ${val}`);
    }
    return val;
  });
  const denegadasExtra = (opciones.rutasDenegadasExtra ?? []).map((r, i) =>
    validarRutaWindowsMxc(r, `rutasDenegadasExtra[${i}]`),
  );

  const denegadas = [
    ...SUBRUTAS_CREDENCIALES_WINDOWS.map((sub) => validarRutaWindowsMxc(`${perfil}\\${sub}`, "credencial")),
    validarRutaWindowsMxc(`${copia}\\.git`, "gitCopia"),
    ...denegadasExtra,
  ];

  const sinHuella = {
    backend: "windows-mxc" as const,
    version: 1 as const,
    jobObject: {
      killOnJobClose: true as const,
      activeProcessLimit: limiteProcesos,
      processMemoryLimitBytes: memoriaMaxMB * 1024 * 1024,
      jobMemoryLimitBytes: memoriaMaxMB * 1024 * 1024,
      uiRestrictions: [
        "noReadClipboard",
        "noWriteClipboard",
        "noDesktop",
        "noGlobalAtoms",
        "noExitWindows",
      ] as const,
    },
    appContainer: {
      enabled: true as const,
      lowPrivilegeAppContainer: true as const,
      capabilities: redPermitida ? (["internetClient"] as const) : ([] as const),
      redBloqueada: !redPermitida,
    },
    listaBlancaRutas: {
      lectura: [copia, ...lecturaExtra],
      escritura: soloLectura ? [] : [copia],
      denegadas,
    },
  };

  return {
    ...sinHuella,
    huellaSha256: sha256(JSON.stringify(sinHuella)),
  };
}

/**
 * Puerta **fail-closed** de autonomía manos libres y llavero:
 * - Si el SO carece de backend de aislamiento válido (`disponible === false` o `backend === "ninguno"`), BLOQUEA.
 * - Si Linux cae en `basic_text` (almacenamiento de secretos en texto plano sin `secret-service`/`kwallet`), BLOQUEA.
 * - Si cualquier SO carece de su llavero nativo cifrado, BLOQUEA y exige confirmación humana explícita.
 */
export function evaluarPuertaAutonomiaTriSO(estado: EstadoTriSO): ResultadoPuertaAutonomia {
  const bloqueos: string[] = [];
  const backendEsperado = BACKEND_ESPERADO_POR_SO[estado.plataforma];
  if (!estado.disponible || estado.backend === "ninguno") {
    bloqueos.push("sin-backend-aislamiento");
  } else if (!backendEsperado || estado.backend !== backendEsperado) {
    bloqueos.push("backend-incompatible-con-plataforma");
  }
  const llaverosValidos = LLAVEROS_SEGUROS_POR_SO[estado.plataforma];
  if (!llaverosValidos || !llaverosValidos.has(estado.tipoLlavero)) {
    if (estado.tipoLlavero === "basic_text") {
      bloqueos.push("llavero-basic-text-inseguro");
    } else {
      bloqueos.push("sin-llavero-seguro-sistema");
    }
  }

  if (bloqueos.length > 0) {
    return {
      permitirAutonomia: false,
      requiereConfirmacionExplicita: true,
      backend: estado.backend,
      tipoLlavero: estado.tipoLlavero,
      bloqueos,
      motivo: `autonomía manos libres bloqueada (fail-closed): ${bloqueos.join(", ")}`,
    };
  }

  return {
    permitirAutonomia: true,
    requiereConfirmacionExplicita: false,
    backend: estado.backend,
    tipoLlavero: estado.tipoLlavero,
    bloqueos: [],
    motivo: `aislamiento ${estado.backend} y llavero ${estado.tipoLlavero} verificados`,
  };
}

export interface OpcionesAislamientoTriSO {
  readonly plataforma?: string;
  readonly bwrap?: OpcionesBwrap;
  readonly tipoLlavero?: TipoLlaveroSO;
  readonly detectorSeatbelt?: () => Promise<{ readonly disponible: boolean; readonly motivo?: string }>;
  readonly detectorWindowsMxc?: () => Promise<{ readonly disponible: boolean; readonly motivo?: string }>;
}

/** Orquestador unificado Tri-SO: delega en `AislamientoBwrap` en Linux, perfil SBPL en macOS y MXC en Windows. */
export class AislamientoTriSO {
  private readonly plataforma: PlataformaTriSO;
  private readonly bwrap: AislamientoBwrap;
  private readonly tipoLlaveroOverride?: TipoLlaveroSO;
  private readonly detectorSeatbelt?: () => Promise<{ readonly disponible: boolean; readonly motivo?: string }>;
  private readonly detectorWindowsMxc?: () => Promise<{ readonly disponible: boolean; readonly motivo?: string }>;

  constructor(opciones: OpcionesAislamientoTriSO = {}) {
    this.plataforma = normalizarPlataforma(opciones.plataforma ?? process.platform);
    this.bwrap = new AislamientoBwrap(opciones.bwrap);
    this.tipoLlaveroOverride = opciones.tipoLlavero;
    this.detectorSeatbelt = opciones.detectorSeatbelt;
    this.detectorWindowsMxc = opciones.detectorWindowsMxc;
  }

  private detectarTipoLlavero(): TipoLlaveroSO {
    if (this.tipoLlaveroOverride) return this.tipoLlaveroOverride;
    if (this.plataforma === "darwin") return "keychain";
    if (this.plataforma === "win32") return "dpapi";
    if (this.plataforma === "linux") {
      if (process.env["ESME_LLAVERO"] === "basic_text") return "basic_text";
      if (process.env["DBUS_SESSION_BUS_ADDRESS"]) return "secret-service";
      return "basic_text";
    }
    return "ausente";
  }

  async diagnosticar(): Promise<EstadoTriSO> {
    const tipoLlavero = this.detectarTipoLlavero();
    if (this.plataforma === "linux") {
      const est: EstadoAislamiento = await this.bwrap.disponible();
      return {
        plataforma: "linux",
        backend: est.disponible ? "linux-bwrap" : "ninguno",
        disponible: est.disponible,
        ...(est.version ? { version: est.version } : {}),
        tipoLlavero,
        ...(est.motivo ? { motivo: est.motivo } : {}),
      };
    }
    if (this.plataforma === "darwin") {
      const det = this.detectorSeatbelt
        ? await this.detectorSeatbelt()
        : { disponible: false, motivo: "sandbox-exec solo disponible en host macOS real" };
      return {
        plataforma: "darwin",
        backend: det.disponible ? "macos-seatbelt" : "ninguno",
        disponible: det.disponible,
        tipoLlavero,
        ...(det.motivo ? { motivo: det.motivo } : {}),
      };
    }
    if (this.plataforma === "win32") {
      const det = this.detectorWindowsMxc
        ? await this.detectorWindowsMxc()
        : { disponible: false, motivo: "AppContainer/JobObject solo disponible en host Windows real" };
      return {
        plataforma: "win32",
        backend: det.disponible ? "windows-mxc" : "ninguno",
        disponible: det.disponible,
        tipoLlavero,
        ...(det.motivo ? { motivo: det.motivo } : {}),
      };
    }
    return {
      plataforma: "otra",
      backend: "ninguno",
      disponible: false,
      tipoLlavero,
      motivo: "sistema operativo sin backend de aislamiento soportado",
    };
  }

  async evaluarAutonomia(): Promise<ResultadoPuertaAutonomia> {
    return evaluarPuertaAutonomiaTriSO(await this.diagnosticar());
  }

  /**
   * Ejecuta una orden en modo autónomo únicamente si pasa la puerta fail-closed de aislamiento + llavero.
   * En Linux delega ejecución viva a `AislamientoBwrap` (jamás permite `perfil === "completo"` en modo autónomo).
   */
  async ejecutarAutonomo(
    ordenShell: string,
    perfil: Exclude<PerfilAislamiento, "completo">,
    opciones: OpcionesOrden,
  ): Promise<ResultadoOrden & { readonly puertaAutonomia: ResultadoPuertaAutonomia }> {
    const puerta = await this.evaluarAutonomia();
    if ((perfil as string) === "completo" || (perfil !== "escritura-en-copia" && perfil !== "solo-lectura")) {
      return {
        aislado: false,
        perfil: "solo-lectura",
        ms: 0,
        codigo: null,
        senal: null,
        salida: "",
        vencio: false,
        abortado: false,
        truncada: false,
        noEjecutada: "perfil «completo» sin jaula prohibido en modo autónomo (se exige escritura-en-copia o solo-lectura)",
        puertaAutonomia: {
          ...puerta,
          permitirAutonomia: false,
          requiereConfirmacionExplicita: true,
          bloqueos: [...puerta.bloqueos, "perfil-sin-jaula-prohibido"],
          motivo: "perfil sin aislamiento rechazado en modo autónomo",
        },
      };
    }
    if (!puerta.permitirAutonomia) {
      return {
        aislado: false,
        perfil,
        ms: 0,
        codigo: null,
        senal: null,
        salida: "",
        vencio: false,
        abortado: false,
        truncada: false,
        noEjecutada: puerta.motivo,
        puertaAutonomia: puerta,
      };
    }
    if (puerta.backend === "linux-bwrap") {
      const r = await this.bwrap.ejecutar(ordenShell, perfil, opciones);
      return { ...r, puertaAutonomia: puerta };
    }
    // En hosts no Linux dentro de este entorno, devolver diagnóstico estructurado sin ejecutar sin jaula
    return {
      aislado: false,
      perfil,
      ms: 0,
      codigo: null,
      senal: null,
      salida: "",
      vencio: false,
      abortado: false,
      truncada: false,
      noEjecutada: `backend ${puerta.backend} requiere ejecución nativa en su SO destino`,
      puertaAutonomia: puerta,
    };
  }
}

export function rutaNormalizadaParaTriSO(carpeta: string, plataforma: PlataformaTriSO): string {
  if (plataforma === "win32") return validarRutaWindowsMxc(carpeta, "carpeta");
  // Validar sobre la cadena cruda ANTES de cualquier normalización para impedir colapso de `..`
  return validarRutaPosixSBPL(carpeta, "carpeta");
}
