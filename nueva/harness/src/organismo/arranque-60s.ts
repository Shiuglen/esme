// Diagnóstico y Onboarding de Primer Minuto (<= 60 s) para incorporar a los primeros 3–5 compañeros de equipo:
//  - Detecta binarios instalados (`claude`, `gemini`, `opencode`, `qwen`, `bwrap`, `git`, `python3`) sin shell
//    (`execFile` directo, timeout corto, 0 lectura de credenciales ni gastos de API).
//  - Evalúa higiene del llavero Linux (avisa con claridad si falta `secret-service` / llavero real).
//  - Inicializa el primer proyecto limpio en `AlmacenProyectos` (idempotente, validado contra traversal/symlinks/secretos).
//  - Devuelve un plan de arranque accionable sellado con SHA-256 y 0 secretos en logs.

import { execFile } from "node:child_process";
import { createHash, timingSafeEqual } from "node:crypto";
import path from "node:path";
import { jsonCanonico } from "../dirigir/recibo.js";
import {
  AlmacenProyectos,
  contieneClavePrototipo,
  esDominioProyectoValido,
  redactarSecretosTextoEspacio,
  validarRutaSeguraEspacio,
  type DominioProyecto,
} from "../espacio/proyectos.js";

export const BINARIOS_ARRANQUE = [
  "claude",
  "gemini",
  "opencode",
  "qwen",
  "bwrap",
  "git",
  "python3",
] as const;

export type BinarioArranque = (typeof BINARIOS_ARRANQUE)[number];

export interface EstadoBinarioArranque {
  readonly binario: BinarioArranque;
  readonly disponible: boolean;
  readonly version: string | null;
  readonly duracionMs: number;
}

export interface DiagnosticoLlavero {
  readonly plataforma: NodeJS.Platform;
  readonly llaveroRealDisponible: boolean;
  readonly mecanismoDetectado: string | null;
  readonly nivel: "ok" | "aviso";
  readonly mensaje: string;
  readonly recomendacion?: string;
}

export interface PasoAccionableArranque {
  readonly orden: number;
  readonly categoria: "aislamiento" | "llavero" | "casas-ia" | "proyecto" | "listo";
  readonly prioridad: "obligatorio" | "recomendado" | "listo";
  readonly titulo: string;
  readonly detalle: string;
}

export interface InformeArranque60s {
  readonly version: 1;
  readonly generadoEn: string;
  readonly plataforma: NodeJS.Platform;
  readonly duracionMs: number;
  readonly dentroDe60s: boolean;
  readonly estadoGeneral: "listo" | "listo-con-avisos" | "requiere-requisitos";
  readonly binarios: Readonly<Record<BinarioArranque, EstadoBinarioArranque>>;
  readonly casasDetectadas: readonly string[];
  readonly aislamientoBwrapListo: boolean;
  readonly higieneLlavero: DiagnosticoLlavero;
  readonly proyectoInicial: {
    readonly id: string;
    readonly nombre: string;
    readonly dominio: DominioProyecto;
    readonly namespaceMemoria: string;
    readonly creadoAhora: boolean;
  };
  readonly pasosAccionables: readonly PasoAccionableArranque[];
  readonly selloSha256: string;
}

export type SondaBinarioFn = (
  binario: string,
  args: readonly string[],
) => Promise<{ readonly ok: boolean; readonly salida: string }>;

export interface OpcionesArranque60s {
  /** Carpeta de datos segura donde inicializar el primer proyecto limpio (p. ej. `/tmp/...` o carpeta local de equipo). */
  readonly carpetaDatos: string;
  readonly proyectoInicial?: {
    readonly id?: string;
    readonly nombre?: string;
    readonly dominio?: DominioProyecto;
    readonly descripcion?: string;
  };
  readonly plataforma?: NodeJS.Platform;
  readonly home?: string;
  /** Variables de entorno mínimas no sensibles para diagnóstico de sesión (se filtran estrictamente antes de usar). */
  readonly entornoDiagnostico?: Readonly<{
    readonly DBUS_SESSION_BUS_ADDRESS?: string;
    readonly XDG_CURRENT_DESKTOP?: string;
    readonly SSH_CONNECTION?: string;
  }>;
  /** Sonda inyectable para pruebas deterministas sin ejecutar subprocesos reales. */
  readonly probarBinario?: SondaBinarioFn;
  readonly timeoutSondaMs?: number;
  readonly ahora?: () => Date;
}

const TIMEOUT_SONDA_DEFECTO_MS = 1_500;
const PRESUPUESTO_ARRANQUE_MS = 60_000;

function normalizarTimeoutSondaMs(valor: unknown, defecto: number, maximo: number): number {
  if (typeof valor !== "number" || !Number.isFinite(valor)) return defecto;
  return Math.min(maximo, Math.max(200, Math.floor(valor)));
}

function ejecutarSondaSegura(
  binario: string,
  args: readonly string[],
  timeoutMs: number,
): Promise<{ readonly ok: boolean; readonly salida: string }> {
  const timeoutSeguro = normalizarTimeoutSondaMs(timeoutMs, TIMEOUT_SONDA_DEFECTO_MS, 10_000);
  return new Promise((resolve) => {
    try {
      execFile(
        binario,
        [...args],
        {
          timeout: timeoutSeguro,
          maxBuffer: 16 * 1024,
          encoding: "utf8",
          // Entorno mínimo libre de secretos: solo PATH y LANG para responder `--version`
          env: {
            PATH: process.env["PATH"] ?? "/usr/local/bin:/usr/bin:/bin",
            LANG: "C",
          },
        },
        (err, stdout, stderr) => {
          const texto = `${stdout ?? ""}\n${stderr ?? ""}`.trim();
          resolve({ ok: !err, salida: texto });
        },
      );
    } catch {
      resolve({ ok: false, salida: "" });
    }
  });
}

function limpiarLineaVersion(salida: string): string | null {
  const primera = salida
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  if (!primera) return null;
  const limpia = redactarSecretosTextoEspacio(primera.replace(/[\u0000-\u001F\u007F-\u009F]/g, " ")).trim();
  return limpia ? limpia.slice(0, 96) : null;
}

/** Detecta en paralelo los 7 binarios clave del ecosistema Esme sin invocar shell ni tocar credenciales. */
export async function detectarBinariosEntorno(opciones: {
  readonly probarBinario?: SondaBinarioFn;
  readonly timeoutSondaMs?: number;
} = {}): Promise<Readonly<Record<BinarioArranque, EstadoBinarioArranque>>> {
  const timeoutMs = normalizarTimeoutSondaMs(opciones.timeoutSondaMs, TIMEOUT_SONDA_DEFECTO_MS, 5_000);
  const sonda: SondaBinarioFn = opciones.probarBinario ?? ((b, a) => ejecutarSondaSegura(b, a, timeoutMs));

  const resultados = await Promise.all(
    BINARIOS_ARRANQUE.map(async (binario): Promise<[BinarioArranque, EstadoBinarioArranque]> => {
      const t0 = Date.now();
      let res: { readonly ok: boolean; readonly salida: string };
      try {
        res = await sonda(binario, ["--version"]);
      } catch {
        res = { ok: false, salida: "" };
      }
      return [
        binario,
        {
          binario,
          disponible: Boolean(res?.ok),
          version: res?.ok ? limpiarLineaVersion(res.salida) : null,
          duracionMs: Math.max(0, Date.now() - t0),
        },
      ];
    }),
  );

  return Object.fromEntries(resultados) as Record<BinarioArranque, EstadoBinarioArranque>;
}

/**
 * Comprueba la higiene del llavero de credenciales del sistema SIN leer jamás ningún secreto ni entrada del llavero.
 * En Linux avisa claramente si falta `secret-service` (gnome-keyring / KWallet / secret-tool / pass).
 */
export async function diagnosticarLlaveroSistema(opciones: {
  readonly plataforma?: NodeJS.Platform;
  readonly entornoDiagnostico?: OpcionesArranque60s["entornoDiagnostico"];
  readonly probarBinario?: SondaBinarioFn;
  readonly timeoutSondaMs?: number;
} = {}): Promise<DiagnosticoLlavero> {
  const plataforma = opciones.plataforma ?? process.platform;
  if (plataforma === "darwin") {
    return {
      plataforma,
      llaveroRealDisponible: true,
      mecanismoDetectado: "macOS Keychain",
      nivel: "ok",
      mensaje: "Llavero nativo de macOS disponible para custodiar credenciales.",
    };
  }
  if (plataforma === "win32") {
    return {
      plataforma,
      llaveroRealDisponible: true,
      mecanismoDetectado: "Windows Credential Manager",
      nivel: "ok",
      mensaje: "Administrador de credenciales de Windows disponible.",
    };
  }

  const timeoutMs = normalizarTimeoutSondaMs(opciones.timeoutSondaMs, 1_000, 3_000);
  const sonda: SondaBinarioFn = opciones.probarBinario ?? ((b, a) => ejecutarSondaSegura(b, a, timeoutMs));
  const envDiag = opciones.entornoDiagnostico ?? {
    DBUS_SESSION_BUS_ADDRESS: process.env["DBUS_SESSION_BUS_ADDRESS"],
    XDG_CURRENT_DESKTOP: process.env["XDG_CURRENT_DESKTOP"],
    SSH_CONNECTION: process.env["SSH_CONNECTION"],
  };
  const tieneBusDbus = typeof envDiag.DBUS_SESSION_BUS_ADDRESS === "string" && envDiag.DBUS_SESSION_BUS_ADDRESS.trim().length > 0;

  const candidatos: readonly [string, readonly string[], string, boolean][] = [
    ["secret-tool", ["--version"], "libsecret (secret-service)", true],
    ["gnome-keyring-daemon", ["--version"], "gnome-keyring (secret-service)", true],
    ["kwalletd6", ["--version"], "KWallet 6 (secret-service)", true],
    ["pass", ["--version"], "pass (GPG password-store)", false],
  ];

  for (const [bin, args, etiqueta, requiereBus] of candidatos) {
    let ok = false;
    try {
      ok = (await sonda(bin, args)).ok;
    } catch {
      ok = false;
    }
    if (ok && (!requiereBus || tieneBusDbus)) {
      return {
        plataforma,
        llaveroRealDisponible: true,
        mecanismoDetectado: etiqueta,
        nivel: "ok",
        mensaje: `Higiene de llavero Linux correcta: detectado ${etiqueta}.`,
      };
    }
  }

  const motivoBus = tieneBusDbus
    ? "No se detectó un proveedor secret-service (gnome-keyring / KWallet / libsecret) ni pass."
    : "No hay sesión D-Bus activa (`DBUS_SESSION_BUS_ADDRESS` ausente) ni proveedor secret-service disponible.";
  return {
    plataforma,
    llaveroRealDisponible: false,
    mecanismoDetectado: null,
    nivel: "aviso",
    mensaje: `Aviso de higiene de llavero Linux: ${motivoBus}`,
    recomendacion:
      "Instala y activa gnome-keyring o KWallet (secret-service) y evita guardar API keys o tokens en texto claro en archivos del disco.",
  };
}

/**
 * Ejecuta el diagnóstico completo y onboarding de Primer Minuto (<= 60 s):
 * detecta binarios, evalúa higiene del llavero, inicializa el primer proyecto limpio y emite plan sellado SHA-256.
 */
export async function ejecutarArranque60s(opciones: OpcionesArranque60s): Promise<InformeArranque60s> {
  if (!opciones || typeof opciones !== "object" || contieneClavePrototipo(opciones)) {
    throw new Error("opciones de arranque-60s inválidas o con claves de prototipo");
  }
  const t0 = Date.now();
  const plataforma = opciones.plataforma ?? process.platform;
  const ahora = opciones.ahora ?? (() => new Date());

  const vrDatos = validarRutaSeguraEspacio(opciones.carpetaDatos, {
    ...(opciones.home ? { home: opciones.home } : {}),
    exigirSinSymlinks: true,
  });
  if (!vrDatos.ok) {
    throw new Error(`carpetaDatos insegura para arranque-60s: ${vrDatos.motivo}`);
  }

  const [binarios, higieneLlavero] = await Promise.all([
    detectarBinariosEntorno({
      ...(opciones.probarBinario ? { probarBinario: opciones.probarBinario } : {}),
      ...(opciones.timeoutSondaMs !== undefined ? { timeoutSondaMs: opciones.timeoutSondaMs } : {}),
    }),
    diagnosticarLlaveroSistema({
      plataforma,
      ...(opciones.entornoDiagnostico ? { entornoDiagnostico: opciones.entornoDiagnostico } : {}),
      ...(opciones.probarBinario ? { probarBinario: opciones.probarBinario } : {}),
      ...(opciones.timeoutSondaMs !== undefined ? { timeoutSondaMs: opciones.timeoutSondaMs } : {}),
    }),
  ]);

  // Inicialización idempotente del primer proyecto limpio
  const almacen = new AlmacenProyectos({
    raizDatos: path.join(vrDatos.rutaReal, "proyectos"),
    ...(opciones.home ? { home: opciones.home } : {}),
  });
  const idProyecto = opciones.proyectoInicial?.id ?? "primer-espacio";
  const dominioProyecto: DominioProyecto =
    opciones.proyectoInicial?.dominio && esDominioProyectoValido(opciones.proyectoInicial.dominio)
      ? opciones.proyectoInicial.dominio
      : "codigo";

  let creadoAhora = false;
  let proyecto = almacen.listarProyectos().find((p) => p.id === idProyecto);
  if (!proyecto) {
    proyecto = almacen.crearProyecto({
      id: idProyecto,
      nombre: opciones.proyectoInicial?.nombre ?? "Primer espacio de equipo",
      descripcion:
        opciones.proyectoInicial?.descripcion ??
        "Proyecto inicial limpio de Esme listo para conversar, investigar y construir con pruebas verificadas.",
      dominio: dominioProyecto,
      instruccionesSistema:
        "Prioriza claridad, verificación con pruebas reales y cero fugas de secretos. Escala a copia aislada solo al editar.",
      etiquetas: ["arranque-60s", "equipo"],
    });
    almacen.crearHilo(proyecto.id, {
      id: "bienvenida",
      titulo: "Inicio rápido",
      mensajeInicial: {
        id: "m1",
        rol: "sistema",
        contenido: "Espacio inicial listo. Puedes preguntar en modo conversar o usar /dirigir, /investigar, /comparar.",
      },
    });
    creadoAhora = true;
  }

  const casasDetectadas: string[] = [];
  if (binarios.claude.disponible) casasDetectadas.push("anthropic");
  if (binarios.gemini.disponible) casasDetectadas.push("google");
  if (binarios.opencode.disponible) casasDetectadas.push("opencode");
  if (binarios.qwen.disponible) casasDetectadas.push("qwen");

  const aislamientoBwrapListo = plataforma !== "linux" || binarios.bwrap.disponible;
  const pasos: PasoAccionableArranque[] = [];
  let orden = 1;

  if (!aislamientoBwrapListo) {
    pasos.push({
      orden: orden++,
      categoria: "aislamiento",
      prioridad: "obligatorio",
      titulo: "Instalar bubblewrap (bwrap)",
      detalle: "Ejecuta `sudo apt install bubblewrap` para activar copias aisladas con red desactivada por defecto.",
    });
  }
  if (!binarios.git.disponible) {
    pasos.push({
      orden: orden++,
      categoria: "aislamiento",
      prioridad: "obligatorio",
      titulo: "Instalar Git",
      detalle: "Git es necesario para copias limpias, checkpoints y revert en dos fases.",
    });
  }
  if (casasDetectadas.length === 0) {
    pasos.push({
      orden: orden++,
      categoria: "casas-ia",
      prioridad: "obligatorio",
      titulo: "Conectar al menos una casa de IA",
      detalle: "Inicia sesión en Claude Code (`claude`), Gemini CLI (`gemini`) u OpenCode (`opencode`) con tu cuenta.",
    });
  } else if (casasDetectadas.length === 1) {
    pasos.push({
      orden: orden++,
      categoria: "casas-ia",
      prioridad: "recomendado",
      titulo: "Añadir una segunda casa para revisión cruzada y relevo",
      detalle: `Solo se detectó ${casasDetectadas[0]}. Conectar una segunda casa (p. ej. Gemini CLI u OpenCode) habilita contraste multi-casa y relevo ante negativas.`,
    });
  }
  if (!higieneLlavero.llaveroRealDisponible) {
    pasos.push({
      orden: orden++,
      categoria: "llavero",
      prioridad: "recomendado",
      titulo: "Activar llavero seguro del sistema (secret-service)",
      detalle: higieneLlavero.recomendacion ?? higieneLlavero.mensaje,
    });
  }
  if (!binarios.python3.disponible) {
    pasos.push({
      orden: orden++,
      categoria: "proyecto",
      prioridad: "recomendado",
      titulo: "Instalar Python 3 para Memoria Viva / Sueño v2",
      detalle: "Python 3 habilita el motor local de consolidación de memoria y sueño incremental.",
    });
  }
  pasos.push({
    orden: orden++,
    categoria: "listo",
    prioridad: "listo",
    titulo: `Abrir proyecto «${proyecto.nombre}»`,
    detalle: `Proyecto «${proyecto.id}» (${proyecto.dominio}, memoria ${proyecto.namespaceMemoria}) listo en ${creadoAhora ? "primer arranque" : "sesión existente"}.`,
  });

  const tieneObligatorios = pasos.some((p) => p.prioridad === "obligatorio");
  const tieneRecomendados = pasos.some((p) => p.prioridad === "recomendado");
  const estadoGeneral: InformeArranque60s["estadoGeneral"] = tieneObligatorios
    ? "requiere-requisitos"
    : tieneRecomendados
      ? "listo-con-avisos"
      : "listo";

  const duracionMs = Math.max(0, Date.now() - t0);
  const sinSello = {
    version: 1 as const,
    generadoEn: ahora().toISOString(),
    plataforma,
    duracionMs,
    dentroDe60s: duracionMs <= PRESUPUESTO_ARRANQUE_MS,
    estadoGeneral,
    binarios,
    casasDetectadas,
    aislamientoBwrapListo,
    higieneLlavero,
    proyectoInicial: {
      id: proyecto.id,
      nombre: proyecto.nombre,
      dominio: proyecto.dominio,
      namespaceMemoria: proyecto.namespaceMemoria,
      creadoAhora,
    },
    pasosAccionables: pasos,
  };
  const selloSha256 = createHash("sha256").update(jsonCanonico(sinSello), "utf8").digest("hex");
  return { ...sinSello, selloSha256 };
}

/** Verifica integridad SHA-256 en tiempo constante de un `InformeArranque60s`. */
export function verificarInformeArranque60s(informe: unknown): { readonly valido: boolean; readonly motivo?: string } {
  if (!informe || typeof informe !== "object" || Array.isArray(informe) || contieneClavePrototipo(informe)) {
    return { valido: false, motivo: "informe inválido o con claves de prototipo" };
  }
  const inf = informe as Partial<InformeArranque60s>;
  if (inf.version !== 1 || typeof inf.selloSha256 !== "string" || !/^[0-9a-f]{64}$/.test(inf.selloSha256)) {
    return { valido: false, motivo: "versión o sello SHA-256 inválido" };
  }
  const { selloSha256, ...sinSello } = inf as InformeArranque60s;
  const esperado = createHash("sha256").update(jsonCanonico(sinSello), "utf8").digest("hex");
  if (!timingSafeEqual(Buffer.from(selloSha256, "hex"), Buffer.from(esperado, "hex"))) {
    return { valido: false, motivo: "sello SHA-256 del informe de arranque alterado" };
  }
  return { valido: true };
}
