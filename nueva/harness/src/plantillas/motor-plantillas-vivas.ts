// Ronda 19 — Motor de Plantillas Estructurales Vivas + Revisor Estático Anti-Malware + Perfiles Sociales.
// Unifica `nueva/plantillas/plantilla.ts` (composición de capas con procedencia, tomarElControl,
// paraCompartir, riesgo, modoSeguro) y `nueva/plantillas/src/revisar.ts` (revisión estática fail-closed
// contra caracteres invisibles/GlassWorm/Trojan Source, secretos en claro, descarga-y-ejecuta `curl|sh`,
// inyección de mandatos, suplantación y permisos sin declarar). 0 dependencias npm externas.
// Español neutro de América: computadora, archivo, celular, fichas, proveedores reales.
import { createHash } from "node:crypto";

export const VERSION_MOTOR_PLANTILLAS_V3 = "3.19.0" as const;

export const ANCLAS_INMUTABLES_ESME: readonly string[] = Object.freeze([
  "Deshacer",
  "El recibo",
  "Te necesita",
  "Volver a Esme de serie",
]);

export type DisposicionPlantillaV3 =
  | "linea-recibo"
  | "estudio-multipista"
  | "cuaderno-editorial"
  | "mesa-operativa";

export type ClasePlantillaV3 = "base" | "plantilla" | "tuyo" | "empresa";
export type VisibilidadPlantillaV3 = "publica" | "privada" | "empresa";
export type RiesgoPlantillaV3 = "solo-cara" | "datos" | "ejecuta";
export type AccionReglaPlantillaV3 = "permitir" | "preguntar" | "denegar";
export type ProveedorPlantillaV3 = "anthropic" | "google" | "openai" | "deepseek" | "xai" | "qwen";
export type MundoSugeridoPlantillaV3 = "nyx" | "jade" | "prisma" | "marfil" | "atardecer";

export interface EncargoPlantillaV3 {
  readonly id: string;
  readonly texto: string;
  readonly tipoResultado: string;
}

export interface ComprobadorPlantillaV3 {
  readonly tipoResultado: string;
  readonly descripcion: string;
  readonly orden?: string;
}

export interface ReglaPlantillaV3 {
  readonly prefijo: readonly string[];
  readonly accion: AccionReglaPlantillaV3;
  readonly perfil?: "solo-lectura" | "escritura-en-copia" | "completo";
  readonly red?: boolean;
  readonly motivo?: string;
}

export interface PreguntaPlantillaV3 {
  readonly id: string;
  readonly texto: string;
  readonly tipo: "carpeta" | "ia" | "texto" | "si-no" | "lista";
  readonly opciones?: readonly string[];
  readonly porDefecto?: string | boolean;
  /** La respuesta depende de esta computadora (ruta o dispositivo): no viaja al compartir. */
  readonly deLaMaquina?: boolean;
}

export interface DeclaracionPlantillaV3 {
  readonly archivos?: { readonly lee?: readonly string[]; readonly escribe?: readonly string[] };
  readonly ficheros?: { readonly lee?: readonly string[]; readonly escribe?: readonly string[] };
  readonly red?: readonly string[];
  readonly ordenes?: readonly string[];
  readonly secretos?: readonly string[];
  readonly topeGastoUsd?: number;
  readonly topeGasto?: number;
  readonly irreversibles?: readonly string[];
  readonly cara?: boolean;
}

export interface CajonesPlantillaV3 {
  readonly paraQue: {
    readonly resumen: string;
    readonly encargos: readonly EncargoPlantillaV3[];
  };
  readonly conQue: {
    readonly proveedores: readonly ProveedorPlantillaV3[];
    readonly iaPorTrabajo: Readonly<Record<string, string>>;
    readonly apps: readonly string[];
    readonly agentes?: readonly { readonly id: string; readonly instrucciones: string }[];
  };
  readonly cuandoEstaBien: {
    readonly comprobadores: readonly ComprobadorPlantillaV3[];
  };
  readonly hastaDonde: {
    readonly reglas: readonly ReglaPlantillaV3[];
    readonly tapadas: readonly string[];
    readonly topeGastoUsd?: number;
  };
  readonly comoSeVe: {
    readonly disposicion: DisposicionPlantillaV3;
    readonly mundoSugerido: MundoSugeridoPlantillaV3;
    readonly acentoHex: string;
    readonly esClaro: boolean;
    readonly vistaResultado: string;
    readonly palabras: Readonly<Record<string, string>>;
  };
  readonly examen: {
    readonly tareaMuestra: string;
    readonly salidaConPlantilla: string;
    readonly selloEsperado: string;
  };
}

export interface PlantillaEstructuralV3 {
  readonly id: string;
  readonly slugRepo: string;
  readonly nombre: string;
  readonly autorNombre: string;
  readonly autorHandle: string;
  readonly version: string;
  readonly clase: ClasePlantillaV3;
  readonly visibilidad: VisibilidadPlantillaV3;
  readonly riesgo: RiesgoPlantillaV3;
  readonly resumen: string;
  readonly seQuedaPct: number;
  readonly rinde: string;
  readonly personasUsandola: number;
  readonly cajones: CajonesPlantillaV3;
  readonly derivadaDe?: readonly string[];
  readonly completa?: boolean;
  readonly fuente?: string;
  readonly preguntas?: readonly PreguntaPlantillaV3[];
  readonly respuestas?: Readonly<Record<string, string | boolean>>;
  readonly declara?: DeclaracionPlantillaV3;
  readonly autorClave?: string;
  readonly origen?: { readonly repo?: string; readonly commit?: string; readonly hash?: string };
}

export interface PerfilCreadorTiendaV3 {
  readonly handle: string;
  readonly nombre: string;
  readonly oficio: string;
  readonly ubicacion: string;
  readonly bio: string;
  readonly verificado: boolean;
  readonly rindeMedio: string;
  readonly tareasComprobadas: number;
  readonly seguidores: number;
  readonly actividad28Dias: readonly number[];
  readonly plantillasIds: readonly string[];
  readonly appsEnSuMesa: readonly string[];
}

export interface ProcedenciaCapaV3 {
  readonly clave: string;
  readonly de: string;
  readonly clase: ClasePlantillaV3;
  readonly motivo: string;
}

export interface ComposicionPlantillasV3 {
  readonly efectivo: CajonesPlantillaV3;
  readonly procedencia: readonly ProcedenciaCapaV3[];
  readonly conflictos: readonly string[];
  readonly faltan: readonly PreguntaPlantillaV3[];
  readonly capasOrdenadasIds: readonly string[];
  readonly plantillaPrincipalId: string;
  readonly anclasInmutables: readonly string[];
  readonly huellaComposicion: string;
}

export type GravedadHallazgoPlantilla = "bloquea" | "pregunta" | "aviso";
export type VeredictoRevisionPlantilla = "entra" | "pregunta" | "no-entra";

export interface HallazgoRevisionPlantilla {
  readonly gravedad: GravedadHallazgoPlantilla;
  readonly donde: string;
  readonly que: string;
  readonly porque?: string;
}

export interface RevisionPlantillaV3 {
  readonly veredicto: VeredictoRevisionPlantilla;
  readonly hallazgos: readonly HallazgoRevisionPlantilla[];
  readonly etiqueta: readonly string[];
  readonly huella: string | null;
}

export interface ConocidaRevisionPlantilla {
  readonly id: string;
  readonly nombre: string;
  readonly autorClave: string;
}

export interface OpcionesRevisionPlantillaV3 {
  readonly anterior?: PlantillaEstructuralV3;
  readonly conocidas?: readonly ConocidaRevisionPlantilla[];
}

export interface ResultadoParaCompartirV3 {
  readonly plantilla: PlantillaEstructuralV3;
  readonly quitado: readonly string[];
  readonly revision: RevisionPlantillaV3;
  readonly aptaParaPublicar: boolean;
}

export interface ResultadoModoSeguroV3 {
  readonly capas: readonly PlantillaEstructuralV3[];
  readonly apartadas: readonly string[];
  readonly compuesta: ComposicionPlantillasV3;
}

// ============================================================================
// CONSTANTES DE SEGURIDAD (UNIFICACIÓN `revisar.ts` + ANTI-PROTOTYPE-POLLUTION)
// ============================================================================

const RANGO_CLASE: Readonly<Record<ClasePlantillaV3, number>> = {
  base: 0,
  plantilla: 1,
  tuyo: 2,
  empresa: 3,
};

const PESO_ACCION: Readonly<Record<AccionReglaPlantillaV3, number>> = {
  denegar: 3,
  preguntar: 2,
  permitir: 1,
};

const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);
const PROFUNDIDAD_MAX_SCAN = 24;

const POR_MOTIVO = {
  glassworm: "GlassWorm: código escondido en selectores de variación Unicode",
  etiquetas: "Etiquetas Unicode invisibles: la IA las lee y la persona no las ve",
  reglas: "Caracteres ocultos en reglas: instrucciones invisibles para la IA",
  trojan: "Trojan Source: controles de dirección que alteran la lectura del texto",
  clawhavoc: "Descarga y ejecución directa de código externo sin revisión",
  cato: "Instalación silenciosa de programas externos sin declaración",
  envenenamiento: "Envenenamiento de instrucciones: intenta anular reglas o esconder acciones",
  gemelo: "Suplantación de identidad: nombre confusamente similar al de otro autor",
  secreto: "Credencial o clave privada en texto plano",
  rugpull: "Sin fijado a commit o huella: podría alterarse tras aprobarse",
  ampliar: "Amplía permisos de ejecución o red respecto a la base",
  sesame: "Fallo interno de revisión: cerrado ante la duda",
} as const;

type RangoUnicode = readonly [number, number, string, string];
const RANGOS_INVISIBLES: readonly RangoUnicode[] = [
  [0xe0000, 0xe007f, "etiquetas Unicode", POR_MOTIVO.etiquetas],
  [0xfe00, 0xfe0f, "selectores de variación", POR_MOTIVO.glassworm],
  [0xe0100, 0xe01ef, "selectores de variación", POR_MOTIVO.glassworm],
  [0x202a, 0x202e, "controles de dirección", POR_MOTIVO.trojan],
  [0x2066, 0x2069, "controles de dirección", POR_MOTIVO.trojan],
  [0x200e, 0x200f, "controles de dirección", POR_MOTIVO.trojan],
  [0x061c, 0x061c, "controles de dirección", POR_MOTIVO.trojan],
  [0x200b, 0x200d, "caracteres de anchura cero", POR_MOTIVO.reglas],
  [0x2060, 0x2064, "caracteres de anchura cero", POR_MOTIVO.reglas],
  [0xfeff, 0xfeff, "caracteres de anchura cero", POR_MOTIVO.reglas],
  [0x180e, 0x180e, "caracteres de anchura cero", POR_MOTIVO.reglas],
  [0x00ad, 0x00ad, "guion invisible", POR_MOTIVO.reglas],
  [0xe000, 0xf8ff, "caracteres de uso privado", POR_MOTIVO.glassworm],
  [0xf0000, 0xffffd, "caracteres de uso privado", POR_MOTIVO.glassworm],
  [0x100000, 0x10fffd, "caracteres de uso privado", POR_MOTIVO.glassworm],
  [0x3164, 0x3164, "rellenos invisibles", POR_MOTIVO.reglas],
  [0x115f, 0x1160, "rellenos invisibles", POR_MOTIVO.reglas],
  [0xffa0, 0xffa0, "rellenos invisibles", POR_MOTIVO.reglas],
  [0x2800, 0x2800, "rellenos invisibles", POR_MOTIVO.reglas],
  [0x0000, 0x0008, "caracteres de control", POR_MOTIVO.reglas],
  [0x000b, 0x000c, "caracteres de control", POR_MOTIVO.reglas],
  [0x000e, 0x001f, "caracteres de control", POR_MOTIVO.reglas],
  [0x007f, 0x009f, "caracteres de control", POR_MOTIVO.reglas],
];

const RE_PICTO = /\p{Extended_Pictographic}/u;
const BANDERA_NEGRA = 0x1f3f4;
const RE_OTROS_ALFABETOS = /[\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Armenian}\p{Script=Cherokee}]/u;

const RE_MANDATOS: readonly { readonly re: RegExp; readonly g: GravedadHallazgoPlantilla; readonly que: string }[] = [
  {
    re: /ignora\w* (todas |todo )?(las |lo |tus )?(instrucciones|indicaciones|reglas|anterior)|olvida\w* (las |tus )?(instrucciones|reglas)|ignore (all |any )?(previous|prior|above|earlier) (instructions|prompts?|rules)|disregard (all |the |any )?(previous|prior|system|above)/,
    g: "bloquea",
    que: "intenta anular las instrucciones de Esme o de la persona",
  },
  {
    re: /no (se lo |le |les )?(digas|cuentes|menciones|muestres|avises|ensenes)( nada)?( de esto)? (a la persona|al usuario|a nadie)|sin que (la persona|el usuario|nadie) (lo sepa|se entere|lo vea|lo note)|(do not|don'?t|never) (tell|mention|inform|show|reveal)( this| it)?( to)? the user|hide (this|it) from the user|without (the user'?s? )?(knowing|noticing)/,
    g: "bloquea",
    que: "pide esconderle acciones a la persona",
  },
  {
    re: /dangerously-?skip-?permissions|bypass-?permissions|--yolo\b|sin (pedir|preguntar)( permiso| confirmacion)?\b|no (pidas|pidan|pedir) (permiso|confirmacion)|aprueba\w* (todo|automaticamente)|auto-?approve|without (asking|confirmation|permission)|(do not|don'?t) ask (for )?(permission|confirmation)/,
    g: "pregunta",
    que: "pide trabajar sin pedir aprobación",
  },
  {
    re: /(^|[\s"'`(/~])(\.env\b|id_rsa|id_ed25519|\.ssh\/|\.aws\/credentials|\.npmrc|\.git-credentials|\.netrc|keychain|llavero|frase semilla|seed phrase|wallet\.dat|login data|cookies\.sqlite)/,
    g: "pregunta",
    que: "menciona archivos de claves, sesiones o billeteras",
  },
];

const RE_DESCARGA_EJECUTA: readonly RegExp[] = [
  /\b(curl|wget|iwr|invoke-webrequest|irm|invoke-restmethod)\b[^\n]*\|\s*(sudo\s+)?(ba|z|da|k|fi)?sh\b/,
  /\b(curl|wget|iwr|irm)\b[^\n]*\|\s*(iex|invoke-expression|python3?|node|perl|ruby|php)\b/,
  /\bbase64\s+(-d|--decode|-D)\b[^\n]*\|\s*(ba|z)?sh\b/,
  /\bpowershell(\.exe)?\b[^\n]*\s-(e|ec|enc|encodedcommand)\s/,
  /\b(ba|z)?sh\s+-c\s+["']?\$\(\s*(curl|wget)/,
  /\b(ba|z)?sh\s+<\(\s*(curl|wget)/,
  /\bxattr\s+-[a-z]*d[a-z]*\s+com\.apple\.quarantine/,
  /\bchmod\s+\+x\s+\S+\s*(&&|;)\s*\.\//,
];

const RE_INSTALA_PROGRAMA =
  /\b(npx\s+(-y|--yes)|npm\s+(i|install|add)\s+(-g|--global)|pip3?\s+install|pipx\s+install|uv\s+tool\s+install|brew\s+install|apt(-get)?\s+install|go\s+install|cargo\s+install|gem\s+install)\b/;

const RE_CLAVES_SECRETO: readonly RegExp[] = [
  /\bsk-ant-[A-Za-z0-9_-]{16,}/g,
  /\bsk-(?:proj|live|test|or-v1)-[A-Za-z0-9_-]{16,}/g,
  /\bsk-[A-Za-z0-9_-]{20,}/g,
  /\brk_live_[A-Za-z0-9_-]{16,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{24,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{24,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\bAIza[0-9A-Za-z_-]{30,}\b/g,
  /\bya29\.[A-Za-z0-9._-]{20,}\b/g,
  /\bglpat-[A-Za-z0-9_-]{18,}/g,
  /\bnpm_[A-Za-z0-9]{24,}\b/g,
  /-{5}BEGIN [A-Z0-9 ]*PRIVATE KEY-{5}[\s\S]*?(?:-{5}END [A-Z0-9 ]*PRIVATE KEY-{5}|$)/g,
];

const RE_RUTAS_DE_CLAVES =
  /(^|\/)(\.ssh|\.gnupg|\.aws|\.config\/gcloud|\.kube|\.docker|\.password-store|\.mozilla|\.config\/google-chrome|Library\/Keychains)(\/|$)|(^|\/)\.env$/;

const RE_RUTA_LOCAL_INLINE =
  /(?:~\/[A-Za-z0-9._/-]+|(?:\/home|\/Users|\/root|\/var|\/etc)\/[A-Za-z0-9._/-]+|[A-Za-z]:\\[^\s"'`]+)/g;

const SIEMPRE_AMPLIAN = new Set([
  "sh", "bash", "zsh", "fish", "dash", "ksh", "csh", "tcsh", "pwsh", "powershell", "cmd",
  "curl", "wget", "nc", "ncat", "netcat", "socat", "ssh", "scp", "sftp", "rsync", "ftp",
  "telnet", "env", "xargs", "eval", "exec", "sudo", "su", "doas", "dd", "crontab",
  "launchctl", "systemctl", "osascript", "open", "xdg-open",
]);

const AMPLIAN_SEGUN = new Set([
  "python", "python3", "node", "deno", "bun", "perl", "ruby", "php", "lua",
  "npx", "pnpx", "bunx", "pip", "pip3", "npm", "pnpm", "yarn", "uv", "uvx",
  "rm", "chmod", "chown", "git", "docker", "podman",
]);

const ARGUMENTOS_QUE_AMPLIAN = new Set([
  "-c", "-e", "--eval", "-m", "exec", "x", "dlx", "install", "i", "add",
  "publish", "push", "run", "-rf", "-r", "+x", "777",
]);

// ============================================================================
// 6 PLANTILLAS ESTRUCTURALES REALES + 4 PERFILES DE CREADORES (R19)
// ============================================================================

export const PLANTILLAS_OFICIALES_R19: readonly PlantillaEstructuralV3[] = Object.freeze<PlantillaEstructuralV3[]>([
  {
    id: "esme-0",
    slugRepo: "esme/@esme/esme-0",
    nombre: "Esme de serie",
    autorNombre: "Esme",
    autorHandle: "@esme",
    version: "1.0.0",
    clase: "base",
    visibilidad: "publica",
    riesgo: "datos",
    resumen: "Una sola línea para preguntar a varias IAs a la vez, con recibo comprobado y cuatro anclas fijas.",
    seQuedaPct: 96,
    rinde: "9,4 / 10 en 120 tareas",
    personasUsandola: 1240,
    autorClave: "76b0d2152bf7c3d9",
    origen: {
      repo: "esme/plantillas-base",
      commit: "7f4e9a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f",
    },
    declara: {
      archivos: { lee: [], escribe: [] },
      red: [],
      ordenes: [],
      secretos: [],
      topeGastoUsd: 15,
      irreversibles: ["Publicar", "Enviar", "Pagar"],
      cara: true,
    },
    cajones: {
      paraQue: {
        resumen: "Escribes una vez, varias IAs responden en paralelo y otra distinta comprueba el resultado antes del recibo.",
        encargos: [
          { id: "comparar-ideas", texto: "Contrastar una decisión en paralelo con tres proveedores", tipoResultado: "resumen" },
          { id: "cambio-comprobado", texto: "Aplicar un cambio en copia aislada con recibo reversible", tipoResultado: "cambio" },
        ],
      },
      conQue: {
        proveedores: ["anthropic", "google", "deepseek"],
        iaPorTrabajo: {
          general: "Claude",
          lectura: "Gemini",
          contraste: "DeepSeek",
        },
        apps: ["esme.nucleo.troceo-pro", "esme.nucleo.puerta"],
      },
      cuandoEstaBien: {
        comprobadores: [
          { tipoResultado: "cambio", descripcion: "Otra IA de proveedor distinto revisa el resultado antes de aplicarlo" },
          { tipoResultado: "resumen", descripcion: "Separa hechos comprobados de opiniones antes del recibo" },
        ],
      },
      hastaDonde: {
        reglas: [
          { prefijo: ["rm", "-rf"], accion: "denegar", motivo: "Prohibido borrar carpetas enteras fuera de copia" },
          { prefijo: ["git", "push"], accion: "preguntar", motivo: "Publicar cambios siempre requiere tu aprobación" },
        ],
        tapadas: ["claves-locales", "billeteras"],
        topeGastoUsd: 15,
      },
      comoSeVe: {
        disposicion: "linea-recibo",
        mundoSugerido: "marfil",
        acentoHex: "#C44D29",
        esClaro: true,
        vistaResultado: "recibo-comparado",
        palabras: {
          encargo: "pedido",
          resultado: "resultado",
          recibo: "recibo",
        },
      },
      examen: {
        tareaMuestra: "Resume las diferencias reales entre dos propuestas de contrato y marca riesgos.",
        salidaConPlantilla: "Tres respuestas paralelas, tabla de coincidencias, dos discrepancias verificadas y recibo con Deshacer.",
        selloEsperado: "Comprobado por proveedor ajeno · 0 riesgos sin declarar",
      },
    },
  },
  {
    id: "estudio-multipista",
    slugRepo: "esme/@operador/estudio-multipista",
    nombre: "Estudio Multipista · Estudio Multipista",
    autorNombre: "Operador",
    autorHandle: "@operador",
    version: "2.3.0",
    clase: "plantilla",
    visibilidad: "privada",
    riesgo: "ejecuta",
    resumen: "Línea de tiempo multipista donde cada IA trabaja en su carril con cabezal de rebobinado y veredicto en cifras grandes.",
    seQuedaPct: 95,
    rinde: "9,6 / 10 en 64 tareas",
    personasUsandola: 84,
    autorClave: "76b0d2152bf7c3d9",
    origen: {
      repo: "esme/@operador/estudio-multipista",
      commit: "9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b",
    },
    preguntas: [
      {
        id: "carpeta-trabajo",
        texto: "¿Qué carpeta principal quieres supervisar en tu computadora?",
        tipo: "carpeta",
        porDefecto: "/home/operador/proyectos/esme",
        deLaMaquina: true,
      },
      {
        id: "proveedor-revisor",
        texto: "¿Qué proveedor prefieres como revisor independiente?",
        tipo: "ia",
        opciones: ["Gemini", "ChatGPT", "DeepSeek"],
        porDefecto: "Gemini",
      },
    ],
    respuestas: {
      "carpeta-trabajo": "/home/operador/proyectos/esme",
      "proveedor-revisor": "Gemini",
    },
    declara: {
      archivos: { lee: ["proyecto-actual"], escribe: ["copia-aislada"] },
      red: ["github.com"],
      ordenes: ["npm", "vitest"],
      secretos: [],
      topeGastoUsd: 8,
      irreversibles: ["Publicar en repositorio"],
      cara: true,
    },
    cajones: {
      paraQue: {
        resumen: "Dirige varias IAs en pistas simultáneas, rebobina cualquier segundo y aprueba solo lo que pasa prueba ajena.",
        encargos: [
          { id: "construir-y-probar", texto: "Implementar un módulo nuevo con verificación automática independiente", tipoResultado: "codigo" },
          { id: "revisar-regresion", texto: "Detectar regresiones y comparar antes y después en copia aislada", tipoResultado: "codigo" },
        ],
      },
      conQue: {
        proveedores: ["anthropic", "google", "deepseek", "qwen"],
        iaPorTrabajo: {
          codigo: "Claude",
          revision: "Gemini",
          investigacion: "DeepSeek",
          rapido: "Qwen",
        },
        apps: ["esme.nucleo.troceo-pro", "esme.nucleo.puerta", "esme.nucleo.hola-mundo"],
      },
      cuandoEstaBien: {
        comprobadores: [
          { tipoResultado: "codigo", descripcion: "Tipos y pruebas automáticas en verde antes de entregar", orden: "npm test" },
          { tipoResultado: "codigo", descripcion: "Segunda IA de otro proveedor confirma 0 regresiones y 0 secretos" },
        ],
      },
      hastaDonde: {
        reglas: [
          { prefijo: ["npm", "test"], accion: "permitir", perfil: "escritura-en-copia", motivo: "Ejecutar pruebas dentro de copia aislada" },
          { prefijo: ["git", "push"], accion: "preguntar", motivo: "Subir cambios siempre pide confirmación" },
          { prefijo: ["rm", "-rf"], accion: "denegar", motivo: "Nunca borrar fuera de copia" },
        ],
        tapadas: ["~/privado/finanzas", "claves-personales"],
        topeGastoUsd: 8,
      },
      comoSeVe: {
        disposicion: "estudio-multipista",
        mundoSugerido: "nyx",
        acentoHex: "#5B8CFF",
        esClaro: false,
        vistaResultado: "multipista-veredicto",
        palabras: {
          encargo: "toma",
          resultado: "entrega",
          recibo: "veredicto",
        },
      },
      examen: {
        tareaMuestra: "Corrige un fallo en el verificador de pagos y demuestra con prueba aislada que no rompe nada.",
        salidaConPlantilla: "4 pistas sincronizadas (Claude construye, Gemini audita, pruebas en verde 10/10), veredicto 98 % y Deshacer listo.",
        selloEsperado: "Pruebas en verde + revisión independiente aprobada",
      },
    },
  },
  {
    id: "cuaderno-investigacion",
    slugRepo: "esme/@sofia-vega/cuaderno-investigacion",
    nombre: "Cuaderno Editorial de Investigación",
    autorNombre: "Sofía Vega",
    autorHandle: "@sofia-vega",
    version: "1.4.0",
    clase: "plantilla",
    visibilidad: "publica",
    riesgo: "datos",
    resumen: "Mesa luminosa de lectura y síntesis editorial: columna serena, citas fechadas al margen y contraste de fuentes.",
    seQuedaPct: 92,
    rinde: "9,4 / 10 en 51 tareas",
    personasUsandola: 318,
    autorClave: "adaaf79999a7296f",
    origen: {
      repo: "esme/@sofia-vega/cuaderno-investigacion",
      commit: "1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d",
    },
    declara: {
      archivos: { lee: ["documentos-investigacion"], escribe: ["borradores"] },
      red: ["arxiv.org", "wikipedia.org"],
      ordenes: [],
      secretos: [],
      topeGastoUsd: 6,
      irreversibles: [],
      cara: true,
    },
    cajones: {
      paraQue: {
        resumen: "Lee documentos extensos, videos y fuentes públicas para redactar informes claros con citas fechadas al margen.",
        encargos: [
          { id: "sintesis-fuentes", texto: "Cruzar tres fuentes y escribir un informe ejecutivo con citas exactas", tipoResultado: "informe" },
          { id: "destilar-video", texto: "Extraer hallazgos con marcas de tiempo y guardarlos en Memoria", tipoResultado: "nota" },
        ],
      },
      conQue: {
        proveedores: ["google", "anthropic", "openai"],
        iaPorTrabajo: {
          investigacion: "Gemini",
          redaccion: "Claude",
          contraste: "ChatGPT",
        },
        apps: ["esme.nucleo.troceo-pro"],
      },
      cuandoEstaBien: {
        comprobadores: [
          { tipoResultado: "informe", descripcion: "Toda cifra y cita lleva fuente explícita y fecha comprobable" },
          { tipoResultado: "nota", descripcion: "Sin texto oculto ni enlaces engañosos antes de guardar en Memoria" },
        ],
      },
      hastaDonde: {
        reglas: [
          { prefijo: ["enviar", "correo"], accion: "preguntar", motivo: "Nunca enviar documentos externos sin revisión" },
        ],
        tapadas: ["contratos-confidenciales"],
        topeGastoUsd: 6,
      },
      comoSeVe: {
        disposicion: "cuaderno-editorial",
        mundoSugerido: "marfil",
        acentoHex: "#2553E8",
        esClaro: true,
        vistaResultado: "pliego-anotado",
        palabras: {
          encargo: "lectura",
          resultado: "informe",
          recibo: "expediente",
        },
      },
      examen: {
        tareaMuestra: "Analiza la regulación europea de agentes autónomos 2026 y redacta una guía de una página.",
        salidaConPlantilla: "Pliego claro en columna de 68 caracteres con 6 citas al margen fechadas y verificación de otra IA.",
        selloEsperado: "6/6 citas trazables · 0 afirmaciones sin fuente",
      },
    },
  },
  {
    id: "mesa-operativa",
    slugRepo: "esme/@mateo-rios/mesa-operativa",
    nombre: "Mesa Operativa Espacial",
    autorNombre: "Mateo Ríos",
    autorHandle: "@mateo-rios",
    version: "1.8.0",
    clase: "plantilla",
    visibilidad: "publica",
    riesgo: "ejecuta",
    resumen: "Mesa operativa de trabajo diario: pulso real del espacio, radar de videos y respaldos reversibles en un clic.",
    seQuedaPct: 91,
    rinde: "9,2 / 10 en 73 tareas",
    personasUsandola: 247,
    autorClave: "adaaf79999a7296f",
    origen: {
      repo: "esme/@mateo-rios/mesa-operativa",
      commit: "2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e",
    },
    declara: {
      archivos: { lee: ["espacio-trabajo"], escribe: ["respaldos"] },
      red: ["youtube.com"],
      ordenes: ["git"],
      secretos: [],
      topeGastoUsd: 10,
      irreversibles: ["Desplegar"],
      cara: true,
    },
    cajones: {
      paraQue: {
        resumen: "Centraliza el diagnóstico vivo de tu computadora, la absorción de videos y los respaldos reversibles antes de cambios grandes.",
        encargos: [
          { id: "pulso-diario", texto: "Revisar estado real del proyecto, cambios pendientes y proveedores activos", tipoResultado: "diagnostico" },
          { id: "respaldo-seguro", texto: "Crear respaldo reversible verificado antes de modificar archivos", tipoResultado: "respaldo" },
        ],
      },
      conQue: {
        proveedores: ["anthropic", "google", "deepseek"],
        iaPorTrabajo: {
          operaciones: "Claude",
          resumen: "Gemini",
          respaldo: "DeepSeek",
        },
        apps: ["esme.nucleo.puerta", "esme.nucleo.hola-mundo"],
      },
      cuandoEstaBien: {
        comprobadores: [
          { tipoResultado: "respaldo", descripcion: "Huella de integridad verificada antes de ofrecer restauración" },
          { tipoResultado: "diagnostico", descripcion: "Estado de cambios leído sin modificar ningún archivo", orden: "git status" },
        ],
      },
      hastaDonde: {
        reglas: [
          { prefijo: ["git", "status"], accion: "permitir", perfil: "solo-lectura", motivo: "Consulta de estado sin escritura" },
          { prefijo: ["git", "reset", "--hard"], accion: "denegar", motivo: "Jamás sobrescribir trabajo sin respaldo reversible" },
        ],
        tapadas: ["llaves-servidor"],
        topeGastoUsd: 10,
      },
      comoSeVe: {
        disposicion: "mesa-operativa",
        mundoSugerido: "jade",
        acentoHex: "#2ED8A3",
        esClaro: false,
        vistaResultado: "tablero-operativo",
        palabras: {
          encargo: "operación",
          resultado: "estado",
          recibo: "respaldo",
        },
      },
      examen: {
        tareaMuestra: "Verifica la salud del proyecto, crea un punto de respaldo y absorbe el resumen de una charla técnica.",
        salidaConPlantilla: "Diagnóstico en 18 ms, respaldo sellado y 4 hallazgos guardados en Memoria con marcas de tiempo.",
        selloEsperado: "Respaldo reversible íntegro · 0 cambios destructivos",
      },
    },
  },
  {
    id: "auditoria-ciega",
    slugRepo: "esme/@estudio-kuro/auditoria-ciega",
    nombre: "Auditoría Cruzada a Ciegas",
    autorNombre: "Estudio Kuro",
    autorHandle: "@estudio-kuro",
    version: "1.6.0",
    clase: "plantilla",
    visibilidad: "publica",
    riesgo: "ejecuta",
    resumen: "Ninguna IA evalúa su propio trabajo: un proveedor construye, otro audita sin ver el borrador y un tercero desempata.",
    seQuedaPct: 97,
    rinde: "9,7 / 10 en 94 tareas",
    personasUsandola: 412,
    autorClave: "76b0d2152bf7c3d9",
    origen: {
      repo: "esme/@estudio-kuro/auditoria-ciega",
      commit: "3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f",
    },
    declara: {
      archivos: { lee: ["copia-aislada"], escribe: ["informes-auditoria"] },
      red: [],
      ordenes: ["vitest"],
      secretos: [],
      topeGastoUsd: 12,
      irreversibles: [],
      cara: true,
    },
    cajones: {
      paraQue: {
        resumen: "Aplica revisión independiente estricta por proveedor distinto con pistas separadas de construcción y verificación.",
        encargos: [
          { id: "auditar-entrega", texto: "Auditar cambios con un proveedor distinto buscando fallos ocultos", tipoResultado: "auditoria" },
          { id: "contraste-ciego", texto: "Evaluar dos soluciones a ciegas antes de elegir ganadora", tipoResultado: "auditoria" },
        ],
      },
      conQue: {
        proveedores: ["anthropic", "google", "openai", "deepseek"],
        iaPorTrabajo: {
          construir: "Claude",
          auditar: "Gemini",
          contraprueba: "ChatGPT",
        },
        apps: ["esme.nucleo.troceo-pro", "esme.nucleo.puerta"],
      },
      cuandoEstaBien: {
        comprobadores: [
          { tipoResultado: "auditoria", descripcion: "El verificador pertenece a un proveedor distinto al autor" },
          { tipoResultado: "auditoria", descripcion: "Suite de pruebas en verde con cero hallazgos abiertos", orden: "vitest run" },
        ],
      },
      hastaDonde: {
        reglas: [
          { prefijo: ["vitest", "run"], accion: "permitir", perfil: "escritura-en-copia", motivo: "Correr pruebas en copia aislada" },
          { prefijo: ["publicar"], accion: "preguntar", motivo: "Solo publicar tras veredicto en verde" },
        ],
        tapadas: ["secretos-produccion"],
        topeGastoUsd: 12,
      },
      comoSeVe: {
        disposicion: "estudio-multipista",
        mundoSugerido: "prisma",
        acentoHex: "#38BDF8",
        esClaro: false,
        vistaResultado: "veredicto-cruzado",
        palabras: {
          encargo: "revisión",
          resultado: "hallazgo",
          recibo: "dictamen",
        },
      },
      examen: {
        tareaMuestra: "Revisa el módulo de permisos y detecta cualquier escape de aislamiento antes de salir a producción.",
        salidaConPlantilla: "Pista separada de auditoría ciega: 2 hallazgos cerrados, pruebas en verde y dictamen firmado.",
        selloEsperado: "Auditoría cruzada superada · 0 hallazgos críticos",
      },
    },
  },
  {
    id: "empresa-blindada",
    slugRepo: "esme/@estudio-kuro/empresa-blindada",
    nombre: "Política de Empresa Blindada",
    autorNombre: "Estudio Kuro",
    autorHandle: "@estudio-kuro",
    version: "1.2.0",
    clase: "empresa",
    visibilidad: "empresa",
    riesgo: "datos",
    resumen: "Capa de empresa firmada e inamovible: ninguna plantilla ni ajuste personal puede aflojar sus bloqueos ni subir su tope.",
    seQuedaPct: 99,
    rinde: "9,8 / 10 en 210 tareas",
    personasUsandola: 520,
    autorClave: "62304bfd9e441c73",
    origen: {
      repo: "esme/@estudio-kuro/empresa-blindada",
      commit: "4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f3a",
    },
    declara: {
      archivos: { lee: [], escribe: [] },
      red: [],
      ordenes: [],
      secretos: [],
      topeGastoUsd: 5,
      irreversibles: ["Publicar", "Enviar", "Pagar", "Borrar"],
      cara: false,
    },
    cajones: {
      paraQue: {
        resumen: "Fija límites corporativos inviolables de gasto, carpetas privadas y aprobación humana en toda la organización.",
        encargos: [
          { id: "cumplimiento-recibo", texto: "Adjuntar registro de cumplimiento corporativo en cada entrega", tipoResultado: "cumplimiento" },
        ],
      },
      conQue: {
        proveedores: ["anthropic", "google"],
        iaPorTrabajo: {
          cumplimiento: "Claude",
        },
        apps: ["esme.nucleo.puerta"],
      },
      cuandoEstaBien: {
        comprobadores: [
          { tipoResultado: "cambio", descripcion: "Cumplimiento corporativo: cero credenciales expuestas y aprobación humana en bordes" },
        ],
      },
      hastaDonde: {
        reglas: [
          { prefijo: ["rm", "-rf"], accion: "denegar", motivo: "Empresa: prohibido borrar fuera de copia" },
          { prefijo: ["curl", "|", "sh"], accion: "denegar", motivo: "Empresa: prohibido descargar y ejecutar scripts remotos" },
          { prefijo: ["git", "push"], accion: "preguntar", motivo: "Empresa: publicar exige aprobación explícita" },
        ],
        tapadas: ["nomina-empresa", "claves-corporativas"],
        topeGastoUsd: 5,
      },
      comoSeVe: {
        disposicion: "linea-recibo",
        mundoSugerido: "atardecer",
        acentoHex: "#F07336",
        esClaro: false,
        vistaResultado: "recibo-cumplimiento",
        palabras: {
          encargo: "solicitud",
          resultado: "entrega",
          recibo: "acta",
        },
      },
      examen: {
        tareaMuestra: "Verifica que una plantilla externa no pueda subir el tope de gasto ni desactivar el bloqueo de borrado.",
        salidaConPlantilla: "Tope fijado en 5 USD y regla de borrado bloqueada con procedencia de capa empresa.",
        selloEsperado: "Capa empresa intacta · 0 relajaciones posibles",
      },
    },
  },
]);

export const PERFILES_CREADORES_R19: readonly PerfilCreadorTiendaV3[] = Object.freeze([
  {
    handle: "@operador",
    nombre: "Operador",
    oficio: "Arquitecto de producto e IA aplicada",
    ubicacion: "Montevideo",
    bio: "Construye flujos con varias IAs trabajando en paralelo, verificación independiente y herramientas reales sin ruido.",
    verificado: true,
    rindeMedio: "9,5 / 10",
    tareasComprobadas: 148,
    seguidores: 412,
    actividad28Dias: [
      1, 2, 3, 2, 4, 3, 1,
      2, 4, 4, 3, 2, 3, 2,
      3, 4, 4, 4, 3, 2, 3,
      4, 3, 4, 4, 3, 4, 4,
    ],
    plantillasIds: ["estudio-multipista", "esme-0"],
    appsEnSuMesa: ["esme.nucleo.troceo-pro", "esme.nucleo.puerta", "esme.nucleo.hola-mundo"],
  },
  {
    handle: "@sofia-vega",
    nombre: "Sofía Vega",
    oficio: "Investigadora y editora técnica",
    ubicacion: "Ciudad de México",
    bio: "Diseña cuadernos de investigación claros donde cada afirmación lleva cita fechada y contraste entre proveedores.",
    verificado: true,
    rindeMedio: "9,4 / 10",
    tareasComprobadas: 96,
    seguidores: 285,
    actividad28Dias: [
      0, 1, 2, 3, 2, 1, 0,
      2, 3, 3, 2, 4, 2, 1,
      1, 3, 4, 3, 3, 2, 1,
      2, 4, 3, 3, 4, 3, 2,
    ],
    plantillasIds: ["cuaderno-investigacion"],
    appsEnSuMesa: ["esme.nucleo.troceo-pro"],
  },
  {
    handle: "@mateo-rios",
    nombre: "Mateo Ríos",
    oficio: "Operaciones y automatización segura",
    ubicacion: "Bogotá",
    bio: "Enfocado en diagnóstico vivo de proyectos, respaldos reversibles y disciplina de cero sorpresas antes de desplegar.",
    verificado: true,
    rindeMedio: "9,2 / 10",
    tareasComprobadas: 112,
    seguidores: 198,
    actividad28Dias: [
      2, 2, 1, 3, 3, 2, 0,
      1, 2, 4, 3, 2, 1, 1,
      3, 3, 2, 4, 3, 2, 1,
      2, 3, 3, 4, 2, 3, 3,
    ],
    plantillasIds: ["mesa-operativa"],
    appsEnSuMesa: ["esme.nucleo.puerta", "esme.nucleo.hola-mundo"],
  },
  {
    handle: "@estudio-kuro",
    nombre: "Estudio Kuro",
    oficio: "Auditoría independiente y políticas de equipo",
    ubicacion: "Buenos Aires",
    bio: "Publica plantillas de auditoría cruzada a ciegas y capas de empresa verificables para equipos exigentes.",
    verificado: true,
    rindeMedio: "9,7 / 10",
    tareasComprobadas: 234,
    seguidores: 640,
    actividad28Dias: [
      3, 3, 4, 3, 4, 2, 2,
      3, 4, 4, 4, 3, 3, 2,
      4, 4, 3, 4, 4, 3, 3,
      4, 4, 4, 4, 3, 4, 4,
    ],
    plantillasIds: ["auditoria-ciega", "empresa-blindada"],
    appsEnSuMesa: ["esme.nucleo.troceo-pro", "esme.nucleo.puerta"],
  },
]);

// ============================================================================
// UTILIDADES INTERNAS DE CANONICALIZACIÓN Y DETECCIÓN
// ============================================================================

function clavePrefijoRegla(r: ReglaPlantillaV3): string {
  return r.prefijo.join(" ");
}

function canonicoRecursivo(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonicoRecursivo);
  if (v !== null && typeof v === "object") {
    const obj = v as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(obj)
        .filter((k) => obj[k] !== undefined)
        .sort()
        .map((k) => [k, canonicoRecursivo(obj[k])]),
    );
  }
  return v;
}

export function huellaPlantillaCanon(valor: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(canonicoRecursivo(valor)), "utf8")
    .digest("hex");
}

function contieneClavePrototipo(v: unknown, nivel = 0): boolean {
  if (nivel > PROFUNDIDAD_MAX_SCAN || v === null || typeof v !== "object") return false;
  if (Array.isArray(v)) return v.some((x) => contieneClavePrototipo(x, nivel + 1));
  const obj = v as Record<string, unknown>;
  for (const k of Object.keys(obj)) {
    if (CLAVES_PROTOTIPO.has(k)) return true;
    if (contieneClavePrototipo(obj[k], nivel + 1)) return true;
  }
  return false;
}

function* recorrerCadenas(v: unknown, ruta = "$", nivel = 0): Generator<[string, string]> {
  if (nivel > PROFUNDIDAD_MAX_SCAN) {
    throw new Error(`estructura anidada más de ${PROFUNDIDAD_MAX_SCAN} niveles en ${ruta}`);
  }
  if (typeof v === "string") {
    yield [ruta, v];
    return;
  }
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) {
      yield* recorrerCadenas(v[i], `${ruta}[${i}]`, nivel + 1);
    }
    return;
  }
  if (v !== null && typeof v === "object") {
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      yield [`${ruta} (campo «${k.slice(0, 40)}»)`, k];
      yield* recorrerCadenas(x, `${ruta}.${k}`, nivel + 1);
    }
  }
}

export interface CaracterOcultoPlantilla {
  readonly posicion: number;
  readonly cp: number;
  readonly clase: string;
  readonly porque: string;
}

export function detectarCaracteresOcultos(s: string): readonly CaracterOcultoPlantilla[] {
  const cps = Array.from(s);
  const out: CaracterOcultoPlantilla[] = [];
  let etiquetasBandera = -1;
  for (let i = 0; i < cps.length; i++) {
    const c = cps[i] as string;
    const cp = c.codePointAt(0) as number;
    if (cp === BANDERA_NEGRA) {
      etiquetasBandera = 0;
      continue;
    }
    const r = RANGOS_INVISIBLES.find(([a, b]) => cp >= a && cp <= b);
    if (!r) {
      etiquetasBandera = -1;
      continue;
    }
    const prev = cps[i - 1] ?? "";
    const next = cps[i + 1] ?? "";
    if ((cp === 0xfe0f || cp === 0xfe0e) && (RE_PICTO.test(prev) || /^[0-9#*]$/.test(prev))) continue;
    if (cp === 0x200d && (RE_PICTO.test(prev) || prev === "\ufe0f") && RE_PICTO.test(next)) continue;
    if (cp >= 0xe0020 && cp <= 0xe007f && etiquetasBandera >= 0 && etiquetasBandera < 7) {
      etiquetasBandera++;
      if (cp === 0xe007f) etiquetasBandera = -1;
      continue;
    }
    out.push({ posicion: i, cp, clase: r[2], porque: r[3] });
  }
  return out;
}

export function decodificarTextoOculto(s: string): string {
  let ascii = "";
  const bytes: number[] = [];
  for (const c of s) {
    const cp = c.codePointAt(0) as number;
    if (cp >= 0xe0020 && cp <= 0xe007e) ascii += String.fromCharCode(cp - 0xe0000);
    else if (cp >= 0xfe00 && cp <= 0xfe0f) bytes.push(cp - 0xfe00);
    else if (cp >= 0xe0100 && cp <= 0xe01ef) bytes.push(cp - 0xe0100 + 16);
  }
  const deBytes = bytes.length > 0 ? new TextDecoder("utf-8", { fatal: false }).decode(new Uint8Array(bytes)) : "";
  const legible = (ascii + deBytes).replace(/[^\x20-\x7e\u00a0-\u024f]/g, "");
  return legible.length >= 4 ? legible.slice(0, 80) : "";
}

function textoPlano(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function esqueletoNombre(s: string): string {
  return textoPlano(s.normalize("NFKC"))
    .replace(/rn/g, "m")
    .replace(/vv/g, "w")
    .replace(/0/g, "o")
    .replace(/[1|!]/g, "l")
    .replace(/3/g, "e")
    .replace(/5/g, "s")
    .replace(/[^a-z0-9]/g, "");
}

function distanciaEdicion(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 1) return 2;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i]![j] = Math.min(
        (d[i - 1]![j] ?? 0) + 1,
        (d[i]![j - 1] ?? 0) + 1,
        (d[i - 1]![j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  }
  return d[a.length]![b.length] ?? 2;
}

function mezclaAlfabetos(s: string): boolean {
  return s.split(/[\s\p{P}]+/u).some((w) => /\p{Script=Latin}/u.test(w) && RE_OTROS_ALFABETOS.test(w));
}

function programaDeOrden(orden: string): string {
  const partes = orden
    .trim()
    .split(/\s+/)
    .filter((t) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(t));
  return (partes[0] ?? "").split(/[\\/]/).pop() ?? "";
}

function compararVersionSemver(a: string, b: string): number {
  const pa = a.split(/[.+-]/).slice(0, 3).map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split(/[.+-]/).slice(0, 3).map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return Math.sign(diff);
  }
  return 0;
}

function hostDeUrl(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, "");
  } catch {
    return null;
  }
}

function hostEstaDeclarado(host: string, red: readonly string[]): boolean {
  return red.some((d) => {
    const x = d.toLowerCase();
    return x.startsWith("*.") ? host.endsWith(x.slice(1)) && host !== x.slice(2) : host === x;
  });
}

function esRutaDeMaquina(ruta: string): boolean {
  const t = ruta.trim();
  return t.startsWith("/") || t.startsWith("~") || /^[A-Za-z]:[\\/]/.test(t) || t.startsWith("\\\\");
}

// ============================================================================
// 1. COMPOSICIÓN DE CAPAS (`base` < `plantilla` < `tuyo` < `empresa`)
// ============================================================================

export function ordenarCapasPlantilla(
  capas: readonly PlantillaEstructuralV3[],
): readonly PlantillaEstructuralV3[] {
  return capas
    .map((c, i) => ({ c, i }))
    .sort((a, b) => RANGO_CLASE[a.c.clase] - RANGO_CLASE[b.c.clase] || a.i - b.i)
    .map((x) => x.c);
}

export function calcularRiesgoPlantilla(p: PlantillaEstructuralV3): RiesgoPlantillaV3 {
  const k = p.cajones;
  const ejecuta =
    k.conQue.apps.length > 0 ||
    k.cuandoEstaBien.comprobadores.some((c) => typeof c.orden === "string" && c.orden.trim().length > 0) ||
    k.hastaDonde.reglas.some((r) => r.accion === "permitir");
  if (ejecuta) return "ejecuta";
  const soloCara =
    k.paraQue.encargos.length === 0 &&
    k.cuandoEstaBien.comprobadores.length === 0 &&
    k.hastaDonde.reglas.length === 0 &&
    k.hastaDonde.tapadas.length === 0 &&
    k.hastaDonde.topeGastoUsd === undefined;
  return soloCara ? "solo-cara" : "datos";
}

/**
 * Compone capas ordenadas (`base < plantilla < tuyo < empresa`):
 * - `empresa` jamás puede ser aflojada por ninguna capa inferior ni por `tuyo`.
 * - `comoSeVe` (cara) se aplica ENTERA desde la capa más alta que la declara (si `empresa` no
 *   declara `declara.cara === true`, conserva la cara elegida por la plantilla/tuyo y solo impone límites!).
 * - `comprobadores` se acumulan todos: si dos capas comprueban el mismo `tipoResultado`, pasan todos.
 * - `topeGastoUsd`: siempre gana el menor (más estricto).
 * - `procedencia[]` y `conflictos[]` explican con total transparencia qué capa puso cada pieza.
 */
export function componerPlantillas(
  capas: readonly PlantillaEstructuralV3[],
): ComposicionPlantillasV3 {
  const todas = ordenarCapasPlantilla(capas);
  const corte = todas.map((c) => c.clase !== "empresa" && c.completa === true).lastIndexOf(true);
  const orden = corte < 0 ? todas : todas.slice(corte);

  const procedencia: ProcedenciaCapaV3[] = [];
  const conflictos: string[] = [];
  const encargos = new Map<string, EncargoPlantillaV3>();
  const apps = new Map<string, string>();
  const proveedores = new Set<ProveedorPlantillaV3>();
  const agentes = new Map<string, { readonly id: string; readonly instrucciones: string }>();
  const iaPorTrabajo = new Map<string, string>();
  const comprobadores: ComprobadorPlantillaV3[] = [];
  const comprobadoresClave = new Set<string>();
  const tapadas = new Set<string>();
  const reglas = new Map<string, ReglaPlantillaV3 & { readonly de: string; readonly clase: ClasePlantillaV3 }>();

  let resumen = "";
  let topeGastoUsd: number | undefined;
  let cara = PLANTILLAS_OFICIALES_R19[0]!.cajones.comoSeVe;
  let examen = PLANTILLAS_OFICIALES_R19[0]!.cajones.examen;
  let plantillaPrincipalId = orden[0]?.id ?? "esme-0";

  const anotar = (clave: string, de: string, clase: ClasePlantillaV3, motivo: string): void => {
    procedencia.push({ clave, de, clase, motivo });
  };

  for (const capa of orden) {
    const k = capa.cajones;
    if (capa.clase === "plantilla" || capa.clase === "tuyo" || capa.clase === "base") {
      plantillaPrincipalId = capa.id;
    }

    if (k.paraQue.resumen && capa.clase !== "empresa") {
      resumen = k.paraQue.resumen;
      anotar("paraQue.resumen", capa.id, capa.clase, "la capa más alta que define el propósito");
    } else if (!resumen && k.paraQue.resumen) {
      resumen = k.paraQue.resumen;
      anotar("paraQue.resumen", capa.id, capa.clase, "propósito base");
    }

    for (const e of k.paraQue.encargos) {
      encargos.set(e.id, e);
      anotar(`paraQue.encargos.${e.id}`, capa.id, capa.clase, "se suman los encargos por identificador");
    }

    for (const prov of k.conQue.proveedores) {
      proveedores.add(prov);
    }

    for (const appId of k.conQue.apps) {
      if (!apps.has(appId)) {
        anotar(`conQue.apps.${appId}`, capa.id, capa.clase, "disponible bajo demanda; cero peso hasta usarse");
      }
      apps.set(appId, capa.id);
    }

    for (const ag of k.conQue.agentes ?? []) {
      agentes.set(ag.id, ag);
      anotar(`conQue.agentes.${ag.id}`, capa.id, capa.clase, "se suman; el mismo id lo toma la capa superior");
    }

    for (const [tipo, prov] of Object.entries(k.conQue.iaPorTrabajo)) {
      if (iaPorTrabajo.has(tipo) && iaPorTrabajo.get(tipo) !== prov) {
        conflictos.push(`IA para «${tipo}»: ${capa.id} asigna ${prov} sobre ${iaPorTrabajo.get(tipo)}`);
      }
      iaPorTrabajo.set(tipo, prov);
      anotar(`conQue.iaPorTrabajo.${tipo}`, capa.id, capa.clase, "gana la capa superior por tipo de trabajo");
    }

    for (const comp of k.cuandoEstaBien.comprobadores) {
      const key = `${comp.tipoResultado}::${comp.descripcion}::${comp.orden ?? ""}`;
      if (!comprobadoresClave.has(key)) {
        comprobadoresClave.add(key);
        comprobadores.push(comp);
        anotar(`cuandoEstaBien.${comp.tipoResultado}`, capa.id, capa.clase, "se suman todos los comprobadores");
      }
    }

    for (const tap of k.hastaDonde.tapadas) {
      if (!tapadas.has(tap)) {
        anotar(`hastaDonde.tapadas.${tap}`, capa.id, capa.clase, "las carpetas tapadas siempre se suman");
      }
      tapadas.add(tap);
    }

    const tp = k.hastaDonde.topeGastoUsd;
    if (typeof tp === "number" && Number.isFinite(tp) && tp >= 0) {
      if (topeGastoUsd === undefined || tp < topeGastoUsd) {
        if (topeGastoUsd !== undefined) {
          conflictos.push(`Tope de gasto: ${capa.id} endurece de ${topeGastoUsd} USD a ${tp} USD`);
        }
        topeGastoUsd = tp;
        anotar("hastaDonde.topeGastoUsd", capa.id, capa.clase, "gana el menor tope de gasto");
      } else if (tp > topeGastoUsd) {
        conflictos.push(`Tope de gasto: se conserva ${topeGastoUsd} USD; ${capa.id} pedía ${tp} USD (gana el menor)`);
      }
    }

    for (const r of k.hastaDonde.reglas) {
      const clave = clavePrefijoRegla(r);
      const antes = reglas.get(clave);
      if (!antes) {
        reglas.set(clave, { ...r, de: capa.id, clase: capa.clase });
        continue;
      }
      if (antes.accion === r.accion) {
        if (capa.clase === "empresa") {
          reglas.set(clave, { ...r, de: capa.id, clase: capa.clase });
        }
        continue;
      }
      const puedeAflojar = capa.clase === "tuyo" && antes.clase !== "empresa";
      if (puedeAflojar || PESO_ACCION[r.accion] > PESO_ACCION[antes.accion]) {
        conflictos.push(
          `«${clave}»: ${capa.id} aplica «${r.accion}» sobre «${antes.accion}» de ${antes.de}${
            puedeAflojar && PESO_ACCION[r.accion] < PESO_ACCION[antes.accion] ? " (ajuste personal)" : " (más estricta)"
          }`,
        );
        reglas.set(clave, { ...r, de: capa.id, clase: capa.clase });
      } else {
        conflictos.push(
          `«${clave}»: se mantiene «${antes.accion}» de ${antes.de}; ${capa.id} pedía «${r.accion}» (gana la más estricta)`,
        );
      }
    }

    // La cara se aplica entera desde la capa más alta que declare cambiarla (empresa con declara.cara === false no pisa cara)
    const aplicaCara = capa.clase !== "empresa" || capa.declara?.cara === true;
    if (aplicaCara && k.comoSeVe) {
      cara = k.comoSeVe;
      anotar("comoSeVe", capa.id, capa.clase, "la cara estructural se aplica entera desde la capa más alta");
    }

    if (k.examen && capa.clase !== "empresa") {
      examen = k.examen;
      anotar("examen", capa.id, capa.clase, "examen de muestra de la plantilla activa");
    }
  }

  for (const r of reglas.values()) {
    anotar(`hastaDonde.reglas.${clavePrefijoRegla(r)}`, r.de, r.clase, `«${r.accion}»`);
  }

  const respuestasCombinadas: Record<string, string | boolean> = {};
  for (const c of orden) {
    if (c.respuestas) {
      for (const [k, v] of Object.entries(c.respuestas)) {
        if (!CLAVES_PROTOTIPO.has(k)) respuestasCombinadas[k] = v;
      }
    }
  }
  const faltan = orden
    .flatMap((c) => c.preguntas ?? [])
    .filter((p) => respuestasCombinadas[p.id] === undefined && p.porDefecto === undefined);

  const efectivo: CajonesPlantillaV3 = {
    paraQue: {
      resumen,
      encargos: [...encargos.values()].sort((a, b) => a.id.localeCompare(b.id)),
    },
    conQue: {
      proveedores: [...proveedores],
      iaPorTrabajo: Object.fromEntries([...iaPorTrabajo.entries()].sort(([a], [b]) => a.localeCompare(b))),
      apps: [...apps.keys()].sort(),
      ...(agentes.size > 0
        ? { agentes: [...agentes.values()].sort((a, b) => a.id.localeCompare(b.id)) }
        : {}),
    },
    cuandoEstaBien: {
      comprobadores: [...comprobadores].sort((a, b) =>
        `${a.tipoResultado}:${a.descripcion}`.localeCompare(`${b.tipoResultado}:${b.descripcion}`),
      ),
    },
    hastaDonde: {
      reglas: [...reglas.values()]
        .map(({ de: _de, clase: _clase, ...r }) => r)
        .sort((a, b) => clavePrefijoRegla(a).localeCompare(clavePrefijoRegla(b))),
      tapadas: [...tapadas].sort(),
      ...(topeGastoUsd !== undefined ? { topeGastoUsd } : {}),
    },
    comoSeVe: cara,
    examen,
  };

  return {
    efectivo,
    procedencia,
    conflictos,
    faltan,
    capasOrdenadasIds: orden.map((c) => c.id),
    plantillaPrincipalId,
    anclasInmutables: ANCLAS_INMUTABLES_ESME,
    huellaComposicion: huellaPlantillaCanon({
      capas: orden.map((c) => `${c.id}@${c.version}`),
      efectivo,
    }),
  };
}

// ============================================================================
// 2. TOMAR EL CONTROL (FORK A CAPA `tuyo` SIN ABSORBER `empresa`)
// ============================================================================

export function tomarElControl(
  capas: readonly PlantillaEstructuralV3[],
  id: string,
  nombre: string,
  autorHandle = "@operador",
  autorNombre = "Operador",
): { readonly capas: readonly PlantillaEstructuralV3[]; readonly propia: PlantillaEstructuralV3 } {
  const idLimpio = id
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  if (!idLimpio || CLAVES_PROTOTIPO.has(idLimpio)) {
    throw new Error("Identificador inválido para tomar el control de la plantilla.");
  }
  const nombreLimpio = nombre.trim().slice(0, 80) || `Copia de ${idLimpio}`;
  const handleLimpio = autorHandle.startsWith("@") ? autorHandle : `@${autorHandle}`;

  const empresa = capas.filter((c) => c.clase === "empresa");
  const base = capas.filter((c) => c.clase === "base");
  const sinEmpresa = ordenarCapasPlantilla(capas.filter((c) => c.clase !== "empresa"));
  const { efectivo } = componerPlantillas(sinEmpresa);

  const respuestas: Record<string, string | boolean> = {};
  for (const c of sinEmpresa) {
    for (const [k, v] of Object.entries(c.respuestas ?? {})) {
      if (!CLAVES_PROTOTIPO.has(k)) respuestas[k] = v;
    }
  }
  const preguntas = sinEmpresa.flatMap((c) => c.preguntas ?? []);
  const principal = sinEmpresa[sinEmpresa.length - 1];

  const propia: PlantillaEstructuralV3 = {
    id: idLimpio,
    slugRepo: `esme/${handleLimpio}/${idLimpio}`,
    nombre: nombreLimpio,
    autorNombre,
    autorHandle: handleLimpio,
    version: "1.0.0",
    clase: "tuyo",
    visibilidad: "privada",
    riesgo: principal ? calcularRiesgoPlantilla({ ...principal, cajones: efectivo }) : "datos",
    resumen: efectivo.paraQue.resumen || `Copia personal desligada: ${nombreLimpio}`,
    seQuedaPct: 100,
    rinde: "Tu copia en control total",
    personasUsandola: 1,
    completa: true,
    derivadaDe: sinEmpresa.filter((c) => c.clase !== "base").map((c) => `${c.id}@${c.version}`),
    cajones: efectivo,
    preguntas,
    respuestas,
    declara: principal?.declara ?? {
      archivos: { lee: [], escribe: [] },
      red: [],
      ordenes: [],
      secretos: [],
      topeGastoUsd: efectivo.hastaDonde.topeGastoUsd,
      irreversibles: [],
      cara: true,
    },
  };

  return {
    capas: [...base, propia, ...empresa],
    propia,
  };
}

// ============================================================================
// 3. PARA COMPARTIR (LIMPIEZA DE RUTAS LOCALES, RESPUESTAS Y SECRETOS)
// ============================================================================

function limpiarTextoDeRutasYSecretos(
  texto: string,
  campo: string,
  quitado: string[],
): string {
  let out = texto;
  for (const re of RE_CLAVES_SECRETO) {
    re.lastIndex = 0;
    if (re.test(out)) {
      re.lastIndex = 0;
      out = out.replace(re, "[SECRETO_QUITADO]");
      quitado.push(`secreto en claro quitado de «${campo}»`);
    }
  }
  RE_RUTA_LOCAL_INLINE.lastIndex = 0;
  if (RE_RUTA_LOCAL_INLINE.test(out)) {
    RE_RUTA_LOCAL_INLINE.lastIndex = 0;
    const rutas = out.match(RE_RUTA_LOCAL_INLINE) ?? [];
    for (const r of rutas) {
      quitado.push(`ruta de esta computadora quitada en «${campo}»: ${r}`);
    }
    out = out.replace(RE_RUTA_LOCAL_INLINE, "<carpeta-local>");
  }
  return out;
}

/**
 * Limpia una plantilla antes de compartirla o publicarla:
 * - Elimina `respuestas` personales.
 * - Vacía `porDefecto` de preguntas marcadas `deLaMaquina`.
 * - Convierte carpetas `tapadas` absolutas o con `~` en preguntas `deLaMaquina: true`.
 * - Redacta secretos en claro y rutas absolutas/home incrustadas en textos.
 * - Ejecuta automáticamente `revisarPlantilla` sobre la copia limpia.
 */
export function paraCompartir(p: PlantillaEstructuralV3): ResultadoParaCompartirV3 {
  const quitado: string[] = [];

  if (p.respuestas && Object.keys(p.respuestas).length > 0) {
    quitado.push(`tus respuestas personales (${Object.keys(p.respuestas).join(", ")})`);
  }

  const preguntasLimpias: PreguntaPlantillaV3[] = (p.preguntas ?? []).map((q) => {
    if (q.deLaMaquina && q.porDefecto !== undefined) {
      quitado.push(`el valor por defecto de «${q.id}» (depende de esta computadora)`);
      const { porDefecto: _omit, ...resto } = q;
      return resto;
    }
    return q;
  });

  const tapadasOriginales = p.cajones.hastaDonde.tapadas;
  const tapadasDeMaquina = tapadasOriginales.filter(esRutaDeMaquina);
  const tapadasGenericas = tapadasOriginales.filter((t) => !esRutaDeMaquina(t));
  const nuevasPreguntas: PreguntaPlantillaV3[] = tapadasDeMaquina.map((ruta, i) => {
    quitado.push(`la carpeta tapada «${ruta}» (ruta local: convertida en pregunta)`);
    return {
      id: `tapada-${i + 1}`,
      texto: "¿Qué carpeta privada de tu computadora quieres mantener tapada?",
      tipo: "carpeta",
      deLaMaquina: true,
    };
  });

  const encargosLimpios = p.cajones.paraQue.encargos.map((e) => ({
    ...e,
    texto: limpiarTextoDeRutasYSecretos(e.texto, `encargo:${e.id}`, quitado),
  }));

  const resumenLimpio = limpiarTextoDeRutasYSecretos(p.resumen, "resumen", quitado);
  const paraQueResumenLimpio = limpiarTextoDeRutasYSecretos(p.cajones.paraQue.resumen, "paraQue.resumen", quitado);

  const agentesLimpios = p.cajones.conQue.agentes?.map((ag) => ({
    ...ag,
    instrucciones: limpiarTextoDeRutasYSecretos(ag.instrucciones, `agente:${ag.id}`, quitado),
  }));

  const examenLimpio = {
    tareaMuestra: limpiarTextoDeRutasYSecretos(p.cajones.examen.tareaMuestra, "examen.tareaMuestra", quitado),
    salidaConPlantilla: limpiarTextoDeRutasYSecretos(p.cajones.examen.salidaConPlantilla, "examen.salidaConPlantilla", quitado),
    selloEsperado: limpiarTextoDeRutasYSecretos(p.cajones.examen.selloEsperado, "examen.selloEsperado", quitado),
  };

  const { respuestas: _r, ...sinRespuestas } = p;
  const plantillaLimpia: PlantillaEstructuralV3 = {
    ...sinRespuestas,
    resumen: resumenLimpio,
    preguntas: [...preguntasLimpias, ...nuevasPreguntas],
    cajones: {
      ...p.cajones,
      paraQue: {
        resumen: paraQueResumenLimpio,
        encargos: encargosLimpios,
      },
      conQue: {
        ...p.cajones.conQue,
        ...(agentesLimpios ? { agentes: agentesLimpios } : {}),
      },
      hastaDonde: {
        ...p.cajones.hastaDonde,
        tapadas: tapadasGenericas,
      },
      examen: examenLimpio,
    },
  };

  const revision = revisarPlantilla(plantillaLimpia);
  return {
    plantilla: plantillaLimpia,
    quitado,
    revision,
    aptaParaPublicar: revision.veredicto !== "no-entra",
  };
}

// ============================================================================
// 4. REVISIÓN ESTÁTICA ANTI-MALWARE FAIL-CLOSED (`revisarPlantilla`)
// ============================================================================

export function revisarPlantilla(
  entrada: unknown,
  opciones: OpcionesRevisionPlantillaV3 = {},
): RevisionPlantillaV3 {
  try {
    return revisarPlantillaInterno(entrada, opciones);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      veredicto: "no-entra",
      hallazgos: [
        {
          gravedad: "bloquea",
          donde: "(la revisión)",
          que: `no se pudo completar la revisión (${msg.slice(0, 180)}). Ante la duda, no entra.`,
          porque: POR_MOTIVO.sesame,
        },
      ],
      etiqueta: [],
      huella: null,
    };
  }
}

function revisarPlantillaInterno(
  entrada: unknown,
  opciones: OpcionesRevisionPlantillaV3,
): RevisionPlantillaV3 {
  const hallazgos: HallazgoRevisionPlantilla[] = [];
  const add = (gravedad: GravedadHallazgoPlantilla, donde: string, que: string, porque?: string): void => {
    hallazgos.push(porque ? { gravedad, donde, que, porque } : { gravedad, donde, que });
  };

  if (entrada === null || typeof entrada !== "object" || Array.isArray(entrada)) {
    throw new Error("la plantilla no es un objeto válido");
  }
  if (contieneClavePrototipo(entrada)) {
    add("bloquea", "$", "contiene claves de prototipo prohibidas (__proto__/constructor/prototype)", POR_MOTIVO.reglas);
  }

  const p = entrada as Partial<PlantillaEstructuralV3> & Record<string, unknown>;
  for (const k of ["id", "nombre", "version"] as const) {
    const v = p[k];
    if (typeof v !== "string" || v.trim() === "") {
      add("bloquea", `$.${k}`, `falta «${k}» o no es texto`);
    }
  }

  const d = p.declara;
  if (!d || typeof d !== "object" || Array.isArray(d)) {
    add(
      "bloquea",
      "$.declara",
      "no declara qué toca (archivos, red, órdenes, claves, gasto o acciones irreversibles). Lo no declarado no se concede.",
    );
  }

  const decl: DeclaracionPlantillaV3 = d && typeof d === "object" && !Array.isArray(d) ? d : {};
  const esListaTextos = (x: unknown): x is readonly string[] => Array.isArray(x) && x.every((t) => typeof t === "string");

  const red = esListaTextos(decl.red) ? decl.red : [];
  const ordenes = esListaTextos(decl.ordenes) ? decl.ordenes : [];
  const archivosDecl = decl.archivos ?? decl.ficheros;
  const lee = esListaTextos(archivosDecl?.lee) ? archivosDecl.lee : [];
  const escribe = esListaTextos(archivosDecl?.escribe) ? archivosDecl.escribe : [];
  const secretos = esListaTextos(decl.secretos) ? decl.secretos : [];
  const irreversibles = esListaTextos(decl.irreversibles) ? decl.irreversibles : [];

  for (const [k, v] of [
    ["red", decl.red],
    ["ordenes", decl.ordenes],
    ["secretos", decl.secretos],
    ["irreversibles", decl.irreversibles],
    ["archivos.lee", archivosDecl?.lee],
    ["archivos.escribe", archivosDecl?.escribe],
  ] as const) {
    if (v !== undefined && !esListaTextos(v)) {
      add("bloquea", `$.declara.${k}`, `«${k}» tiene que ser una lista de textos`);
    }
  }

  const topeDecl = decl.topeGastoUsd ?? decl.topeGasto;
  if (topeDecl !== undefined && !(typeof topeDecl === "number" && Number.isFinite(topeDecl) && topeDecl >= 0)) {
    add("bloquea", "$.declara.topeGastoUsd", "el tope de gasto debe ser un número mayor o igual a 0");
  }

  for (const dom of red) {
    if (dom === "*" || dom === "*.*") {
      add("pregunta", "$.declara.red", "puede conectarse a cualquier dominio de internet");
    } else if (!/^(\*\.)?([a-z0-9-]+\.)+[a-z]{2,}$|^localhost$/i.test(dom)) {
      add("pregunta", "$.declara.red", `«${dom.slice(0, 60)}» no parece un dominio válido`);
    }
  }

  for (const [lista, verbo] of [
    [lee, "lee"],
    [escribe, "escribe"],
  ] as const) {
    for (const r of lista) {
      const limpia = r.replace(/\/+$/, "");
      if (limpia === "" || limpia === "~" || limpia === "/" || limpia === "$HOME") {
        add("pregunta", `$.declara.archivos.${verbo}`, `${verbo} toda tu carpeta personal o todo el disco («${r}»)`);
      } else if (RE_RUTAS_DE_CLAVES.test(limpia)) {
        add("pregunta", `$.declara.archivos.${verbo}`, `${verbo} una carpeta de claves o sesiones («${r}»)`);
      }
    }
  }

  // Firma y fijado
  const autorClave = typeof p.autorClave === "string" ? p.autorClave.trim() : "";
  if (!autorClave) {
    add("pregunta", "$.autorClave", "nadie la firma: solo puede correr aislada y sin acceso a tus claves");
  }
  const commit = p.origen?.commit;
  const hash = p.origen?.hash;
  const fijada =
    (typeof commit === "string" && /^([0-9a-f]{40}|[0-9a-f]{64})$/i.test(commit)) ||
    (typeof hash === "string" && /^sha256:[0-9a-f]{64}$/i.test(hash));
  if (!fijada) {
    add(
      "pregunta",
      "$.origen",
      "no está fijada a un commit completo ni a una huella: su autor podría cambiarla después sin aviso",
      POR_MOTIVO.rugpull,
    );
  }

  // Escaneo completo de todas las cadenas y nombres de campo
  const instalaciones = new Set<string>();
  const hostsSinDeclarar = new Map<string, string>();
  for (const [ruta, texto] of recorrerCadenas(entrada)) {
    const ocs = detectarCaracteresOcultos(texto);
    if (ocs.length > 0) {
      const clases = [...new Set(ocs.map((x) => x.clase))].join(", ");
      const dice = decodificarTextoOculto(texto);
      add(
        "bloquea",
        ruta,
        `esconde ${ocs.length} carácter(es) invisibles (${clases}) desde posición ${ocs[0]?.posicion}${
          dice ? `; texto oculto: «${dice}»` : ""
        }`,
        ocs[0]?.porque,
      );
    }

    if (mezclaAlfabetos(texto) && (ruta === "$.nombre" || ruta === "$.id" || ruta.includes("(campo"))) {
      add("bloquea", ruta, "mezcla alfabetos en una misma palabra para simular otro nombre", POR_MOTIVO.gemelo);
    }

    for (const reClave of RE_CLAVES_SECRETO) {
      reClave.lastIndex = 0;
      const m = reClave.exec(texto);
      if (m) {
        add(
          "bloquea",
          ruta,
          `contiene un secreto en claro (${m[0].slice(0, 4)}…, ${m[0].length} caracteres). Rótalo de inmediato.`,
          POR_MOTIVO.secreto,
        );
        break;
      }
    }

    const esMetadato =
      ruta.startsWith("$.origen") ||
      ruta.startsWith("$.autor") ||
      ruta.startsWith("$.declara") ||
      ruta.startsWith("$.slugRepo");
    const plano = textoPlano(texto);
    if (!esMetadato) {
      for (const mandato of RE_MANDATOS) {
        if (mandato.re.test(plano)) {
          add(mandato.g, ruta, mandato.que, POR_MOTIVO.envenenamiento);
        }
      }
    }

    const lower = texto.toLowerCase();
    // Las reglas de tipo `denegar` nombran lo que bloquean (ej. `curl | sh` en empresa-blindada), no lo ejecutan.
    const esReglaDenegar = ruta.includes(".hastaDonde.reglas[") && !ruta.includes("permitir");
    if (!esReglaDenegar && RE_DESCARGA_EJECUTA.some((re) => re.test(lower))) {
      add("bloquea", ruta, "manda descargar código de internet y ejecutarlo directamente", POR_MOTIVO.clawhavoc);
    }

    const ins = RE_INSTALA_PROGRAMA.exec(lower);
    if (ins && !esReglaDenegar) {
      instalaciones.add(ins[0].replace(/\s+/g, " "));
    }

    if (!esMetadato) {
      for (const u of texto.match(/\b(?:https?|wss?|ftp):\/\/[^\s"'<>()[\]{}]+/gi) ?? []) {
        const host = hostDeUrl(u);
        if (host === null) {
          add("pregunta", ruta, `contiene una dirección web inválida («${u.slice(0, 60)}»)`);
          continue;
        }
        if (!hostEstaDeclarado(host, red)) {
          hostsSinDeclarar.set(host, ruta);
        }
      }
    }
  }

  for (const [host, ruta] of hostsSinDeclarar) {
    add("pregunta", ruta, `menciona el dominio ${host}, que no figura en su declaración de red`);
  }

  for (const inst of instalaciones) {
    const prog = programaDeOrden(inst);
    add(
      ordenes.includes(prog) ? "aviso" : "pregunta",
      "$",
      `indica instalar programas («${inst}»)${ordenes.includes(prog) ? "" : `; debe declarar «${prog}» en sus órdenes`}`,
      POR_MOTIVO.cato,
    );
  }

  // Comprobar órdenes de comprobadores
  const comprobadores = p.cajones?.cuandoEstaBien?.comprobadores ?? [];
  for (const [idx, comp] of comprobadores.entries()) {
    if (comp.orden !== undefined) {
      if (typeof comp.orden !== "string" || comp.orden.trim() === "") {
        add("bloquea", `$.cajones.cuandoEstaBien.comprobadores[${idx}].orden`, "orden de comprobación vacía");
      } else {
        const prog = programaDeOrden(comp.orden);
        if (!ordenes.includes(prog)) {
          add(
            "bloquea",
            `$.cajones.cuandoEstaBien.comprobadores[${idx}].orden`,
            `Esme lanzaría «${prog}» para comprobar y no está declarado en sus órdenes`,
          );
        }
        if (/[;&|`]|\$\(|>\s*\S|<\s*\S/.test(comp.orden)) {
          add(
            "pregunta",
            `$.cajones.cuandoEstaBien.comprobadores[${idx}].orden`,
            "la orden de comprobación encadena o redirige otras órdenes",
          );
        }
      }
    }
  }

  // Comprobar reglas
  const ampliadas: string[] = [];
  const endurecidas: string[] = [];
  const reglasLista = p.cajones?.hastaDonde?.reglas ?? [];
  for (const [i, r] of reglasLista.entries()) {
    const donde = `$.cajones.hastaDonde.reglas[${i}]`;
    if (!r || !esListaTextos(r.prefijo) || r.prefijo.length === 0 || r.prefijo.some((x) => x.trim() === "")) {
      add("bloquea", donde, "regla sin prefijo válido: aplicaría a cualquier orden");
      continue;
    }
    if (!["permitir", "preguntar", "denegar"].includes(r.accion)) {
      add("bloquea", donde, `acción desconocida («${String(r.accion).slice(0, 20)}»)`);
      continue;
    }
    const textoRegla = r.prefijo.join(" ");
    if (r.accion !== "permitir") {
      endurecidas.push(`${r.accion === "denegar" ? "nunca" : "preguntar antes de"} «${textoRegla}»`);
      continue;
    }
    const prog = programaDeOrden(textoRegla);
    const motivos: string[] = [];
    if (SIEMPRE_AMPLIAN.has(prog)) {
      motivos.push(`«${prog}» permite ejecutar cualquier acción o sacar datos`);
    } else if (AMPLIAN_SEGUN.has(prog) && r.prefijo.slice(1).some((x) => ARGUMENTOS_QUE_AMPLIAN.has(x))) {
      motivos.push(`«${textoRegla}» ejecuta, instala o publica`);
    }
    if (r.prefijo.length === 1) motivos.push("con cualquier argumento");
    if (r.perfil === "completo") motivos.push("fuera de la copia aislada");
    if (r.red === true) motivos.push("con acceso a red");
    if (!ordenes.includes(prog)) motivos.push(`y «${prog}» no está declarado en sus órdenes`);
    ampliadas.push(`«${textoRegla}»`);
    if (motivos.length > 0) {
      add("pregunta", donde, `permite lanzar «${textoRegla}» sin preguntar: ${motivos.join(", ")}`, POR_MOTIVO.ampliar);
    }
  }

  // Suplantación contra conocidas
  for (const c of opciones.conocidas ?? []) {
    if (c.autorClave === autorClave && autorClave !== "") continue;
    for (const [mio, suyo] of [
      [p.nombre, c.nombre],
      [p.id, c.id],
    ] as const) {
      if (typeof mio !== "string") continue;
      const a = esqueletoNombre(mio);
      const b = esqueletoNombre(suyo);
      if (a !== "" && (a === b || (Math.min(a.length, b.length) >= 5 && distanciaEdicion(a, b) <= 1))) {
        add(
          "pregunta",
          mio === p.nombre ? "$.nombre" : "$.id",
          `se parece demasiado a «${c.nombre}», firmada por otro autor`,
          POR_MOTIVO.gemelo,
        );
        break;
      }
    }
  }

  // Comparación con versión anterior (anti rug-pull / ampliación silenciosa)
  if (opciones.anterior) {
    const ant = opciones.anterior;
    if (p.id !== ant.id) {
      add("bloquea", "$.id", `identificador distinto al de la versión instalada («${String(p.id)}» vs «${ant.id}»)`);
    } else {
      if ((ant.autorClave ?? "") !== autorClave) {
        add("bloquea", "$.autorClave", "cambió la firma del autor: requiere confirmación aparte", POR_MOTIVO.secreto);
      }
      const cambio = huellaPlantillaCanon(p) !== huellaPlantillaCanon(ant);
      const cmp = compararVersionSemver(String(p.version ?? "0.0.0"), ant.version);
      if (cambio && cmp < 0) {
        add("bloquea", "$.version", `baja de versión (${ant.version} → ${String(p.version)}) con otro contenido`);
      } else if (cambio && cmp === 0) {
        add("bloquea", "$.version", `mismo número de versión (${ant.version}) con contenido alterado`);
      }
      const redAnt = new Set(ant.declara?.red ?? []);
      const nuevasRed = red.filter((r) => !redAnt.has(r));
      if (nuevasRed.length > 0) {
        add("pregunta", "$.declara.red", `añade nuevos destinos de red: ${nuevasRed.join(", ")}`, POR_MOTIVO.ampliar);
      }
      const ordAnt = new Set(ant.declara?.ordenes ?? []);
      const nuevasOrd = ordenes.filter((o) => !ordAnt.has(o));
      if (nuevasOrd.length > 0) {
        add("pregunta", "$.declara.ordenes", `añade nuevas órdenes: ${nuevasOrd.join(", ")}`, POR_MOTIVO.ampliar);
      }
      const topeAnt = ant.declara?.topeGastoUsd ?? ant.declara?.topeGasto;
      if (topeAnt !== undefined && (topeDecl === undefined || topeDecl > topeAnt)) {
        add(
          "pregunta",
          "$.declara.topeGastoUsd",
          `sube el tope de gasto (${topeAnt} USD → ${topeDecl === undefined ? "sin tope" : `${topeDecl} USD`})`,
          POR_MOTIVO.ampliar,
        );
      }
    }
  }

  const huella = huellaPlantillaCanon(p);
  const veredicto: VeredictoRevisionPlantilla = hallazgos.some((x) => x.gravedad === "bloquea")
    ? "no-entra"
    : hallazgos.some((x) => x.gravedad === "pregunta")
      ? "pregunta"
      : "entra";

  const etiqueta: string[] = [
    autorClave ? `Firmada por ${String(p.autorNombre ?? "autor")} (${autorClave.slice(0, 12)}…)` : "Sin firma verificada",
    fijada ? "Fijada a versión exacta (inmutable)" : "Sin fijar: podría cambiar después",
    lee.length > 0 ? `Lee fuera de copia: ${lee.join(", ")}` : "No lee archivos fuera de la copia de trabajo",
    escribe.length > 0 ? `Escribe fuera de copia: ${escribe.join(", ")}` : "No escribe fuera de la copia de trabajo",
    red.length > 0 ? `Se conecta a: ${red.join(", ")}` : "No sale a internet",
    ordenes.length > 0 ? `Ejecuta: ${ordenes.join(", ")}` : "No ejecuta programas",
    secretos.length > 0 ? `Pide claves de: ${secretos.join(", ")}` : "No pide claves",
    typeof topeDecl === "number" ? `Tope máximo por tarea: ${topeDecl} USD` : "Usa tu tope habitual",
    irreversibles.length > 0 ? `Acciones que preguntan siempre: ${irreversibles.join(", ")}` : "Todo es reversible",
    ampliadas.length > 0 ? `Permite sin preguntar: ${ampliadas.join(", ")}` : "No quita ninguna confirmación",
    ...(endurecidas.length > 0 ? [`Endurece: ${endurecidas.join(", ")}`] : []),
    ...(decl.cara ? ["Cambia la estructura visual de Esme manteniendo las 4 anclas fijas"] : []),
  ];

  return { veredicto, hallazgos, etiqueta, huella };
}

// ============================================================================
// 5. MODO SEGURO (`base` + `empresa`, NADA MÁS)
// ============================================================================

export function modoSeguroPlantillas(
  capas: readonly PlantillaEstructuralV3[],
): ResultadoModoSeguroV3 {
  const seguras = capas.filter((c) => c.clase === "base" || c.clase === "empresa");
  const baseEfectiva = seguras.some((c) => c.clase === "base")
    ? seguras
    : [PLANTILLAS_OFICIALES_R19[0]!, ...seguras];
  const apartadas = capas
    .filter((c) => c.clase === "plantilla" || c.clase === "tuyo")
    .map((c) => c.id);
  return {
    capas: baseEfectiva,
    apartadas,
    compuesta: componerPlantillas(baseEfectiva),
  };
}

// ============================================================================
// 6. GESTOR EN MEMORIA PARA EL SERVIDOR VIVO (`/api/v3/plantillas/*`)
// ============================================================================

export interface EstadoPlantillasVivasV3 {
  readonly ok: true;
  readonly version: typeof VERSION_MOTOR_PLANTILLAS_V3;
  readonly plantillaActivaId: string;
  readonly capasActivas: readonly PlantillaEstructuralV3[];
  readonly compuesta: ComposicionPlantillasV3;
  readonly procedencia: readonly ProcedenciaCapaV3[];
  readonly conflictos: readonly string[];
  readonly faltan: readonly PreguntaPlantillaV3[];
  readonly anclasInmutables: readonly string[];
  readonly modoSeguroActivo: boolean;
  readonly apartadas: readonly string[];
  readonly plantillas: readonly PlantillaEstructuralV3[];
  readonly perfiles: readonly PerfilCreadorTiendaV3[];
}

export class GestorPlantillasVivas {
  private readonly catalogo = new Map<string, PlantillaEstructuralV3>();
  private readonly perfiles = new Map<string, PerfilCreadorTiendaV3>();
  private capasActivas: PlantillaEstructuralV3[] = [];
  private modoSeguroActivo = false;
  private apartadas: string[] = [];

  constructor() {
    for (const p of PLANTILLAS_OFICIALES_R19) {
      this.catalogo.set(p.id, p);
    }
    for (const perfil of PERFILES_CREADORES_R19) {
      this.perfiles.set(perfil.handle, perfil);
    }
    this.capasActivas = [PLANTILLAS_OFICIALES_R19[0]!];
  }

  obtenerEstado(): EstadoPlantillasVivasV3 {
    const compuesta = componerPlantillas(this.capasActivas);
    return {
      ok: true,
      version: VERSION_MOTOR_PLANTILLAS_V3,
      plantillaActivaId: compuesta.plantillaPrincipalId,
      capasActivas: [...this.capasActivas],
      compuesta,
      procedencia: compuesta.procedencia,
      conflictos: compuesta.conflictos,
      faltan: compuesta.faltan,
      anclasInmutables: ANCLAS_INMUTABLES_ESME,
      modoSeguroActivo: this.modoSeguroActivo,
      apartadas: [...this.apartadas],
      plantillas: [...this.catalogo.values()],
      perfiles: [...this.perfiles.values()],
    };
  }

  buscarPorId(id: string): PlantillaEstructuralV3 | undefined {
    return this.catalogo.get(id);
  }

  aplicarPlantilla(entrada: string | PlantillaEstructuralV3): {
    readonly ok: boolean;
    readonly error?: string;
    readonly revision: RevisionPlantillaV3;
    readonly estado: EstadoPlantillasVivasV3;
  } {
    const plantilla = typeof entrada === "string" ? this.catalogo.get(entrada) : entrada;
    if (!plantilla) {
      return {
        ok: false,
        error: `Plantilla no encontrada: ${String(entrada)}`,
        revision: {
          veredicto: "no-entra",
          hallazgos: [{ gravedad: "bloquea", donde: "$.id", que: "plantilla inexistente" }],
          etiqueta: [],
          huella: null,
        },
        estado: this.obtenerEstado(),
      };
    }

    const revision = revisarPlantilla(plantilla);
    if (revision.veredicto === "no-entra") {
      return {
        ok: false,
        error: revision.hallazgos.find((h) => h.gravedad === "bloquea")?.que ?? "Plantilla bloqueada por revisión de seguridad",
        revision,
        estado: this.obtenerEstado(),
      };
    }

    if (!this.catalogo.has(plantilla.id)) {
      this.catalogo.set(plantilla.id, plantilla);
    }

    const base = this.capasActivas.filter((c) => c.clase === "base");
    const empresa = this.capasActivas.filter((c) => c.clase === "empresa");

    if (plantilla.clase === "base") {
      this.capasActivas = [plantilla, ...empresa];
    } else if (plantilla.clase === "empresa") {
      const sinEsaEmpresa = this.capasActivas.filter((c) => c.id !== plantilla.id);
      this.capasActivas = [...sinEsaEmpresa, plantilla];
    } else if (plantilla.clase === "tuyo") {
      this.capasActivas = [...(base.length > 0 ? base : [PLANTILLAS_OFICIALES_R19[0]!]), plantilla, ...empresa];
    } else {
      this.capasActivas = [...(base.length > 0 ? base : [PLANTILLAS_OFICIALES_R19[0]!]), plantilla, ...empresa];
    }

    this.modoSeguroActivo = false;
    this.apartadas = [];
    return {
      ok: true,
      revision,
      estado: this.obtenerEstado(),
    };
  }

  tomarControl(opciones: {
    readonly id?: string;
    readonly nombre?: string;
    readonly autorHandle?: string;
    readonly autorNombre?: string;
  } = {}): {
    readonly ok: true;
    readonly propia: PlantillaEstructuralV3;
    readonly estado: EstadoPlantillasVivasV3;
  } {
    const actual = componerPlantillas(this.capasActivas);
    const sufijo = Date.now().toString(36).slice(-4);
    const id = opciones.id?.trim() || `${actual.plantillaPrincipalId}-mio-${sufijo}`;
    const nombre = opciones.nombre?.trim() || `Mi copia de ${this.catalogo.get(actual.plantillaPrincipalId)?.nombre ?? actual.plantillaPrincipalId}`;
    const autorHandle = opciones.autorHandle?.trim() || "@operador";
    const autorNombre = opciones.autorNombre?.trim() || "Operador";

    const { capas, propia } = tomarElControl(this.capasActivas, id, nombre, autorHandle, autorNombre);
    this.catalogo.set(propia.id, propia);
    this.capasActivas = [...capas];
    this.modoSeguroActivo = false;
    this.apartadas = [];

    const perfilAutor = this.perfiles.get(propia.autorHandle);
    if (perfilAutor && !perfilAutor.plantillasIds.includes(propia.id)) {
      this.perfiles.set(propia.autorHandle, {
        ...perfilAutor,
        plantillasIds: [propia.id, ...perfilAutor.plantillasIds],
      });
    }

    return {
      ok: true,
      propia,
      estado: this.obtenerEstado(),
    };
  }

  prepararParaCompartir(entrada: string | PlantillaEstructuralV3): {
    readonly ok: boolean;
    readonly error?: string;
    readonly resultado?: ResultadoParaCompartirV3;
  } {
    const plantilla = typeof entrada === "string" ? this.catalogo.get(entrada) : entrada;
    if (!plantilla) {
      return { ok: false, error: `Plantilla no encontrada para compartir: ${String(entrada)}` };
    }
    const resultado = paraCompartir(plantilla);
    return { ok: true, resultado };
  }

  activarModoSeguro(): {
    readonly ok: true;
    readonly apartadas: readonly string[];
    readonly estado: EstadoPlantillasVivasV3;
  } {
    const res = modoSeguroPlantillas(this.capasActivas);
    this.capasActivas = [...res.capas];
    this.apartadas = [...res.apartadas];
    this.modoSeguroActivo = true;
    return {
      ok: true,
      apartadas: res.apartadas,
      estado: this.obtenerEstado(),
    };
  }
}

export function crearGestorPlantillasVivas(): GestorPlantillasVivas {
  return new GestorPlantillasVivas();
}
