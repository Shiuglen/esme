// Motor de Plantillas Mutables Firmadas con Ed25519 (superando a T3 Code):
// - Usa `node:crypto` nativo (`Ed25519` + SHA-512 con separación de dominio, 0 dependencias nuevas).
// - Esquema TypeBox estrictamente cerrado: `identidad` (pública o privada), `interfaz` (tokens de tema
//   y superficie A2UI validada por `validarSuperficieA2UI`, sin scripts ni URLs externas, 0 animaciones en reposo),
//   `reparto` (casas/modelos y listón mínimo sin gasto automático), `reglasRuta` (OKF `hold`/`constraint`/`context`)
//   y `permisos` (`deny-all` obligatorio por defecto, sin red ni shell sin aislamiento).
// - `firmarPlantilla` / `verificarPlantilla` con llaves fijadas (`llavesFijadas`) y revocación (`llavesRevocadas`).
// - `RegistroPlantillasConDeshacer`: prueba en copia aislada (`probarEnCopia`), bloqueo de elevación de permisos
//   y debilitamiento del listón, activación como predeterminada y **deshacer en 1 paso** restaurando exactamente
//   el estado anterior con historial auditable.
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign as cryptoSign,
  timingSafeEqual,
  verify as cryptoVerify,
} from "node:crypto";
import Type, { type Static, type TSchema } from "typebox";
import { Compile } from "typebox/compile";
import { EsquemaSuperficieA2UI, validarSuperficieA2UI, type SuperficieA2UI } from "../ensayo/catalogo-a2ui.js";
import { GobernanzaRutas, normalizarGlob } from "../memoria/gobernanza-y-callejones.js";

export const VERSION_PLANTILLA_ESME = 1;
const DOMINIO_FIRMA_PLANTILLA = "esme-plantilla-mutable-v1";
const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);
const RE_CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;

// Patrones de rutas sensibles que ninguna plantilla puede solicitar leer/escribir
const RE_RUTAS_SENSIBLES_PLANTILLA: readonly RegExp[] = [
  /(?:^|\/)\.ssh(?:\/|$)/i,
  /(?:^|\/)\.aws(?:\/|$)/i,
  /(?:^|\/)\.gnupg(?:\/|$)/i,
  /(?:^|\/)\.claude(?:\/|$)/i,
  /(?:^|\/)\.config\/esme(?:\/|$)/i,
  /(?:^|\/)mente_v2(?:\/|$)/i,
  /(?:^|\/)claves\.env(?:\b|$)/i,
  /(?:^|\/)\.env(?:\.|$|\*)/i,
  /(?:^|\/)credentials(?:\.json)?(?:\/|$)/i,
  /(?:^|\/)\.netrc$/i,
  /(?:^|\/)rea(?:\/|$)/i,
  /(?:^|\/)id_(?:rsa|ed25519|ecdsa)(?:\.|$)/i,
  /\.(?:pem|key|p12|pfx)$/i,
];
const RE_BASE64_ESTRICTO = /^[A-Za-z0-9+/]+={0,2}$/;

export const HERRAMIENTAS_PLANTILLA_PERMITIDAS = [
  "leer",
  "editar",
  "pruebas",
  "memoria-lectura",
  "memoria-escritura",
  "a2ui",
] as const;
export type HerramientaPlantilla = (typeof HERRAMIENTAS_PLANTILLA_PERMITIDAS)[number];

export const CASAS_PLANTILLA = ["anthropic", "google", "opencode", "openrouter"] as const;
export type CasaPlantilla = (typeof CASAS_PLANTILLA)[number];

const Ce = <T extends Record<string, TSchema>>(p: T) => Type.Object(p, { additionalProperties: false });
const HexColor = () => Type.String({ pattern: "^#[0-9a-fA-F]{6}$" });

export const EsquemaIdentidadPlantilla = Ce({
  id: Type.String({ minLength: 2, maxLength: 64, pattern: "^[a-z0-9][a-z0-9._-]{1,63}$" }),
  version: Type.String({ minLength: 5, maxLength: 32, pattern: "^\\d+\\.\\d+\\.\\d+(?:-[a-z0-9.-]+)?$" }),
  nombre: Type.String({ minLength: 1, maxLength: 120 }),
  descripcion: Type.String({ minLength: 1, maxLength: 500 }),
  autor: Type.String({ minLength: 1, maxLength: 120 }),
  visibilidad: Type.Union([Type.Literal("publica"), Type.Literal("privada")]),
  etiquetas: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 32 }), { maxItems: 16 })),
});

export const EsquemaInterfazPlantilla = Ce({
  tema: Ce({
    fondo: HexColor(),
    superficie: HexColor(),
    texto: HexColor(),
    acento: HexColor(),
    exito: HexColor(),
    alerta: HexColor(),
    densidad: Type.Union([Type.Literal("compacta"), Type.Literal("comoda")]),
    /** Invariante del creador: 0 % CPU en reposo (cero animaciones infinitas). */
    animacionesEnReposo: Type.Literal(false),
  }),
  superficieA2UI: EsquemaSuperficieA2UI,
});

export const EsquemaRepartoPlantilla = Ce({
  casasPreferidas: Type.Array(
    Type.Union([Type.Literal("anthropic"), Type.Literal("google"), Type.Literal("opencode"), Type.Literal("openrouter")]),
    { minItems: 1, maxItems: 8 },
  ),
  modelosPreferidos: Type.Array(Type.String({ minLength: 2, maxLength: 120, pattern: "^[a-z0-9][a-z0-9._:/-]{1,119}$" }), {
    maxItems: 16,
  }),
  listonVerificacion: Type.Number({ minimum: 0.5, maximum: 1.0 }),
  /** Ninguna plantilla puede autorizar gasto automático de dinero sin permiso del creador. */
  permitirDePagoAutomatico: Type.Literal(false),
  exigirLectorOtraCasa: Type.Boolean(),
});

export const EsquemaReglaRutaPlantilla = Ce({
  id: Type.String({ minLength: 1, maxLength: 128, pattern: "^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$" }),
  nivel: Type.Union([Type.Literal("hold"), Type.Literal("constraint"), Type.Literal("context")]),
  texto: Type.String({ minLength: 1, maxLength: 600 }),
  code_refs: Type.Array(Type.String({ minLength: 1, maxLength: 256 }), { minItems: 1, maxItems: 16 }),
  motivo: Type.Optional(Type.String({ maxLength: 240 })),
});

export const EsquemaPermisosPlantilla = Ce({
  politicaBase: Type.Literal("deny-all"),
  lecturaPermitida: Type.Array(Type.String({ minLength: 1, maxLength: 256 }), { maxItems: 32 }),
  escrituraPermitida: Type.Array(Type.String({ minLength: 1, maxLength: 256 }), { maxItems: 32 }),
  herramientasPermitidas: Type.Array(
    Type.Union([
      Type.Literal("leer"),
      Type.Literal("editar"),
      Type.Literal("pruebas"),
      Type.Literal("memoria-lectura"),
      Type.Literal("memoria-escritura"),
      Type.Literal("a2ui"),
    ]),
    { maxItems: 16 },
  ),
  redPermitida: Type.Literal(false),
  ejecutarShellSinAislamiento: Type.Literal(false),
});

export const EsquemaPlantillaEsme = Ce({
  version: Type.Literal(VERSION_PLANTILLA_ESME),
  identidad: EsquemaIdentidadPlantilla,
  interfaz: EsquemaInterfazPlantilla,
  reparto: EsquemaRepartoPlantilla,
  reglasRuta: Type.Array(EsquemaReglaRutaPlantilla, { maxItems: 64 }),
  permisos: EsquemaPermisosPlantilla,
});

export const EsquemaFirmaPlantilla = Ce({
  algoritmo: Type.Literal("ed25519-sha512"),
  keyId: Type.String({ minLength: 16, maxLength: 64, pattern: "^[0-9a-f]{16,64}$" }),
  digestSha512: Type.String({ minLength: 128, maxLength: 128, pattern: "^[0-9a-f]{128}$" }),
  valorBase64: Type.String({ minLength: 64, maxLength: 256 }),
  firmadoEn: Type.String({ minLength: 10, maxLength: 64 }),
});

export const EsquemaPlantillaFirmada = Ce({
  plantilla: EsquemaPlantillaEsme,
  firma: EsquemaFirmaPlantilla,
});

export type PlantillaEsme = Static<typeof EsquemaPlantillaEsme>;
export type FirmaPlantilla = Static<typeof EsquemaFirmaPlantilla>;
export type PlantillaFirmada = Static<typeof EsquemaPlantillaFirmada>;

const validadorPlantilla = Compile(EsquemaPlantillaEsme);
const validadorPlantillaFirmada = Compile(EsquemaPlantillaFirmada);

// ── Serialización canónica y criptografía Ed25519 nativa ───────────────────────────────────────────────

/** JSON canónico portable (orden UTF-16, sin prototipos, con guarda de ciclos). */
export function jsonCanonicoPlantilla(x: unknown, vistos: WeakSet<object> = new WeakSet()): string {
  if (x === null || x === undefined) return "null";
  if (typeof x === "number") {
    if (!Number.isFinite(x)) throw new Error("valor numérico no finito no permitido en plantilla");
    return JSON.stringify(x);
  }
  if (typeof x !== "object") return JSON.stringify(x);
  if (vistos.has(x)) throw new Error("ciclo detectado en plantilla");
  vistos.add(x);
  try {
    if (Array.isArray(x)) return `[${x.map((item) => jsonCanonicoPlantilla(item, vistos)).join(",")}]`;
    const o = x as Record<string, unknown>;
    const claves = Object.keys(o)
      .filter((k) => {
        if (CLAVES_PROTOTIPO.has(k)) throw new Error(`clave prohibida en plantilla: ${k}`);
        return Object.prototype.hasOwnProperty.call(o, k) && o[k] !== undefined;
      })
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${claves.map((k) => `${JSON.stringify(k)}:${jsonCanonicoPlantilla(o[k], vistos)}`).join(",")}}`;
  } finally {
    vistos.delete(x);
  }
}

function contieneClavePrototipoOControl(valor: unknown, vistos: WeakSet<object> = new WeakSet(), prof = 0): string | null {
  if (prof > 32) return "profundidad excesiva";
  if (typeof valor === "string") {
    return RE_CONTROL.test(valor) ? "contiene caracteres de control" : null;
  }
  if (valor === null || typeof valor !== "object") return null;
  if (vistos.has(valor)) return "ciclo detectado";
  vistos.add(valor);
  try {
    if (Array.isArray(valor)) {
      for (const item of valor) {
        const err = contieneClavePrototipoOControl(item, vistos, prof + 1);
        if (err) return err;
      }
      return null;
    }
    const o = valor as Record<string, unknown>;
    for (const k of Object.keys(o)) {
      if (CLAVES_PROTOTIPO.has(k)) return `clave prohibida «${k}»`;
      const err = contieneClavePrototipoOControl(o[k], vistos, prof + 1);
      if (err) return err;
    }
    return null;
  } finally {
    vistos.delete(valor);
  }
}

export interface ParLlavesEd25519 {
  readonly keyId: string;
  readonly clavePublicaPem: string;
  readonly clavePrivadaPem: string;
}

/** Calcula la huella estable `keyId` (32 hex = 128 bits del SPKI DER en SHA-256) de una llave pública Ed25519. */
export function calcularKeyIdEd25519(clavePublicaPem: string): string {
  const pub = createPublicKey(clavePublicaPem);
  if (pub.asymmetricKeyType !== "ed25519") {
    throw new Error(`se esperaba llave pública Ed25519, recibida: ${String(pub.asymmetricKeyType)}`);
  }
  const spki = pub.export({ type: "spki", format: "der" });
  return createHash("sha256").update(spki).digest("hex").slice(0, 32);
}

/** Genera un par de llaves Ed25519 nativo con `node:crypto` (0 dependencias externas). */
export function generarParLlavesPlantilla(): ParLlavesEd25519 {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const clavePublicaPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const clavePrivadaPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  return {
    keyId: calcularKeyIdEd25519(clavePublicaPem),
    clavePublicaPem,
    clavePrivadaPem,
  };
}

// Caracteres de expansión avanzada de glob prohibidos en permisos (bloquea `{.ssh,.env}`, `.s?h/**`, `[.]ssh/**`, extglobs)
const RE_META_GLOB_PELIGROSO = /[{}\[\]?()!@+]/;

function esGlobRutaSensible(glob: string): boolean {
  if (/^[*?/]+$/.test(glob)) return true;
  if (RE_META_GLOB_PELIGROSO.test(glob)) return true;
  const segmentos = glob.split("/").filter((s) => s.length > 0);
  if (segmentos.length === 0) return true;
  const primero = segmentos[0]!;
  // El primer segmento debe ser una subcarpeta/archivo concreto del proyecto (sin `*` ni dotfiles ocultos)
  if (primero.includes("*") || primero.startsWith(".")) return true;
  // Ningún segmento puede ser un dotfile/directorio oculto ni un patrón `.foo`
  for (const seg of segmentos) {
    if (seg.startsWith(".")) return true;
  }
  return RE_RUTAS_SENSIBLES_PLANTILLA.some((re) => re.test(glob));
}

function validarSemanticaPlantilla(plantilla: PlantillaEsme): {
  readonly ok: boolean;
  readonly a2uiValido: boolean;
  readonly errores: readonly string[];
} {
  const errores: string[] = [];

  const valA2UI = validarSuperficieA2UI(plantilla.interfaz.superficieA2UI);
  if (!valA2UI.ok) {
    for (const e of valA2UI.errores) errores.push(`interfaz.superficieA2UI: ${e}`);
  }

  const idsReglas = new Set<string>();
  for (const r of plantilla.reglasRuta) {
    if (idsReglas.has(r.id)) errores.push(`reglasRuta: id duplicado «${r.id}»`);
    idsReglas.add(r.id);
    for (const ref of r.code_refs) {
      if (!normalizarGlob(ref)) {
        errores.push(`reglasRuta[${r.id}]: patrón code_refs inválido «${ref}»`);
      }
    }
  }

  for (const campo of ["lecturaPermitida", "escrituraPermitida"] as const) {
    for (const pat of plantilla.permisos[campo]) {
      const norm = normalizarGlob(pat);
      if (!norm) {
        errores.push(`permisos.${campo}: patrón inválido o traversal «${pat}»`);
      } else if (esGlobRutaSensible(norm)) {
        errores.push(`permisos.${campo}: patrón demasiado amplio o ruta sensible bloqueada «${pat}»`);
      }
    }
  }

  if (!Number.isFinite(plantilla.reparto.listonVerificacion)) {
    errores.push("reparto.listonVerificacion debe ser finito");
  }

  return { ok: errores.length === 0, a2uiValido: valA2UI.ok, errores };
}

function payloadFirma(
  plantilla: PlantillaEsme,
  keyId: string,
  firmadoEn: string,
): { readonly digestSha512: string; readonly mensaje: Buffer } {
  const canonico = jsonCanonicoPlantilla(plantilla);
  const digestSha512 = createHash("sha512").update(`${DOMINIO_FIRMA_PLANTILLA}\0${canonico}`).digest("hex");
  const mensaje = Buffer.from(
    `${DOMINIO_FIRMA_PLANTILLA}\0ed25519-sha512\0${keyId}\0${firmadoEn}\0${digestSha512}\0${canonico}`,
    "utf-8",
  );
  return { digestSha512, mensaje };
}

/** Valida y firma una `PlantillaEsme` con Ed25519 + SHA-512 canónico. */
export function firmarPlantilla(
  plantilla: PlantillaEsme,
  clavePrivadaPem: string,
  clavePublicaPem?: string,
): PlantillaFirmada {
  const errProto = contieneClavePrototipoOControl(plantilla);
  if (errProto) throw new Error(`plantilla rechazada antes de firmar: ${errProto}`);
  if (!validadorPlantilla.Check(plantilla)) {
    const errs = [...validadorPlantilla.Errors(plantilla)].slice(0, 6).map((e) => `${e.instancePath || "/"}: ${e.message}`);
    throw new Error(`plantilla no cumple su esquema TypeBox: ${errs.join("; ")}`);
  }
  const sem = validarSemanticaPlantilla(plantilla);
  if (!sem.ok) {
    throw new Error(`plantilla rechazada por validación semántica/A2UI: ${sem.errores.join("; ")}`);
  }

  const privKey = createPrivateKey(clavePrivadaPem);
  if (privKey.asymmetricKeyType !== "ed25519") {
    throw new Error(`se esperaba llave privada Ed25519, recibida: ${String(privKey.asymmetricKeyType)}`);
  }
  const pubDerivada = createPublicKey(privKey);
  const pubPem = clavePublicaPem ?? pubDerivada.export({ type: "spki", format: "pem" }).toString();
  const keyId = calcularKeyIdEd25519(pubPem);
  if (calcularKeyIdEd25519(pubDerivada.export({ type: "spki", format: "pem" }).toString()) !== keyId) {
    throw new Error("la clave pública proporcionada no corresponde a la clave privada Ed25519");
  }

  const firmadoEn = new Date().toISOString();
  const { digestSha512, mensaje } = payloadFirma(plantilla, keyId, firmadoEn);
  const sig = cryptoSign(null, mensaje, privKey);
  return {
    plantilla: structuredClone(plantilla),
    firma: {
      algoritmo: "ed25519-sha512",
      keyId,
      digestSha512,
      valorBase64: sig.toString("base64"),
      firmadoEn,
    },
  };
}

export interface OpcionesVerificacionPlantilla {
  /** Llaves públicas Ed25519 fijadas (por keyId -> PEM, o lista de PEMs). */
  readonly llavesFijadas: ReadonlyMap<string, string> | readonly string[];
  /** Lista de keyIds (o PEMs) revocados: cualquier firma con una llave revocada se rechaza en seco. */
  readonly llavesRevocadas?: ReadonlySet<string> | readonly string[];
}

export interface ResultadoVerificacionPlantilla {
  readonly valida: boolean;
  readonly firmaValida: boolean;
  readonly esquemaValido: boolean;
  readonly a2uiValido: boolean;
  readonly revocada: boolean;
  readonly keyId: string | null;
  readonly errores: readonly string[];
}

function normalizarMapaLlaves(llaves: ReadonlyMap<string, string> | readonly string[]): Map<string, string> {
  const mapa = new Map<string, string>();
  if (Array.isArray(llaves)) {
    for (const pem of llaves) {
      const id = calcularKeyIdEd25519(pem);
      mapa.set(id, pem);
    }
  } else {
    for (const [k, pem] of llaves as ReadonlyMap<string, string>) {
      const realId = calcularKeyIdEd25519(pem);
      if (k !== realId) {
        throw new Error(`keyId fijado «${k}» no coincide con la huella real «${realId}»`);
      }
      mapa.set(realId, pem);
    }
  }
  return mapa;
}

function normalizarSetRevocadas(revocadas?: ReadonlySet<string> | readonly string[]): Set<string> {
  const out = new Set<string>();
  if (!revocadas) return out;
  for (const entrada of revocadas) {
    const limpia = entrada.trim();
    if (!limpia) continue;
    if (limpia.includes("BEGIN PUBLIC KEY")) {
      out.add(calcularKeyIdEd25519(limpia));
    } else {
      out.add(limpia.toLowerCase());
    }
  }
  return out;
}

/** Verifica firma Ed25519-SHA512, llave fijada, revocación, esquema TypeBox cerrado y superficie A2UI. */
export function verificarPlantilla(
  entrada: unknown,
  opciones: OpcionesVerificacionPlantilla,
): ResultadoVerificacionPlantilla {
  const errProto = contieneClavePrototipoOControl(entrada);
  if (errProto) {
    return { valida: false, firmaValida: false, esquemaValido: false, a2uiValido: false, revocada: false, keyId: null, errores: [errProto] };
  }
  if (!validadorPlantillaFirmada.Check(entrada)) {
    const errs = [...validadorPlantillaFirmada.Errors(entrada)].slice(0, 8).map((e) => `${e.instancePath || "/"}: ${e.message}`);
    return { valida: false, firmaValida: false, esquemaValido: false, a2uiValido: false, revocada: false, keyId: null, errores: errs };
  }

  const firmada = entrada as PlantillaFirmada;
  const keyId = firmada.firma.keyId.toLowerCase();
  const errores: string[] = [];

  let mapaFijadas: Map<string, string>;
  let setRevocadas: Set<string>;
  try {
    mapaFijadas = normalizarMapaLlaves(opciones.llavesFijadas);
    setRevocadas = normalizarSetRevocadas(opciones.llavesRevocadas);
  } catch (e) {
    return {
      valida: false,
      firmaValida: false,
      esquemaValido: true,
      a2uiValido: false,
      revocada: false,
      keyId,
      errores: [(e as Error).message],
    };
  }

  const sem = validarSemanticaPlantilla(firmada.plantilla);
  if (!sem.ok) errores.push(...sem.errores);

  // 1. Revocación primero (fail-closed incluso si la llave seguía en llavesFijadas)
  if (setRevocadas.has(keyId)) {
    errores.push(`llave revocada: ${keyId}`);
    return { valida: false, firmaValida: false, esquemaValido: true, a2uiValido: sem.a2uiValido, revocada: true, keyId, errores };
  }

  // 2. Llave fijada obligatoria
  const pubPem = mapaFijadas.get(keyId);
  if (!pubPem) {
    errores.push(`llave pública no fijada ni autorizada: ${keyId}`);
    return { valida: false, firmaValida: false, esquemaValido: true, a2uiValido: sem.a2uiValido, revocada: false, keyId, errores };
  }

  // 3. Digest SHA-512 canónico + verificación criptográfica Ed25519 (incluyendo keyId y firmadoEn)
  let firmaValida = false;
  try {
    if (!Number.isFinite(Date.parse(firmada.firma.firmadoEn))) {
      errores.push("firma.firmadoEn no es una fecha ISO válida");
    } else if (!RE_BASE64_ESTRICTO.test(firmada.firma.valorBase64)) {
      errores.push("firma.valorBase64 no es base64 estricto");
    } else {
      const { digestSha512, mensaje } = payloadFirma(firmada.plantilla, keyId, firmada.firma.firmadoEn);
      const d1 = Buffer.from(digestSha512, "utf-8");
      const d2 = Buffer.from(firmada.firma.digestSha512, "utf-8");
      const digestOk = d1.length === d2.length && timingSafeEqual(d1, d2);
      if (!digestOk) {
        errores.push("digest SHA-512 no coincide: la plantilla fue alterada después de firmarse");
      } else {
        const sigBuf = Buffer.from(firmada.firma.valorBase64, "base64");
        if (sigBuf.length !== 64 || sigBuf.toString("base64") !== firmada.firma.valorBase64) {
          errores.push("longitud o codificación de firma Ed25519 inválida (se esperan 64 bytes canónicos)");
        } else {
          firmaValida = cryptoVerify(null, mensaje, createPublicKey(pubPem), sigBuf);
          if (!firmaValida) {
            errores.push("firma Ed25519 inválida");
          }
        }
      }
    }
  } catch (e) {
    errores.push(`error al verificar firma Ed25519: ${(e as Error).message}`);
  }

  const valida = firmaValida && sem.ok && errores.length === 0;
  return {
    valida,
    firmaValida,
    esquemaValido: true,
    a2uiValido: sem.a2uiValido,
    revocada: false,
    keyId,
    errores,
  };
}

// ── RegistroPlantillasConDeshacer ──────────────────────────────────────────────────────────────────────

export interface EstadoAplicadoPlantilla {
  readonly plantillaActivaId: string | null;
  readonly versionActiva: string | null;
  readonly visibilidad: "publica" | "privada" | null;
  readonly tema: PlantillaEsme["interfaz"]["tema"] | null;
  readonly superficieA2UI: SuperficieA2UI | null;
  readonly reparto: {
    readonly casasPreferidas: readonly CasaPlantilla[];
    readonly modelosPreferidos: readonly string[];
    readonly listonVerificacion: number;
    readonly exigirLectorOtraCasa: boolean;
  };
  readonly reglasRutaIds: readonly string[];
  readonly permisos: {
    readonly politicaBase: "deny-all";
    readonly lecturaPermitida: readonly string[];
    readonly escrituraPermitida: readonly string[];
    readonly herramientasPermitidas: readonly HerramientaPlantilla[];
    readonly redPermitida: false;
    readonly ejecutarShellSinAislamiento: false;
  };
}

export interface PoliticaAprobacionPlantillas {
  /** Listón mínimo inviolable que ninguna plantilla puede rebajar (por defecto 0.8). */
  readonly listonMinimoInvariante?: number;
  /** Si es `true` (por defecto hereda del estado inicial, `true` en `ESTADO_PLANTILLA_BASE`), ninguna plantilla puede bajar `exigirLectorOtraCasa` a `false`. */
  readonly exigirLectorOtraCasaInvariante?: boolean;
  /** Herramientas que el usuario ha aprobado para plantillas (por defecto solo lectura/a2ui/memoria-lectura). */
  readonly herramientasAprobadas?: readonly HerramientaPlantilla[];
  /** Si es `false` (por defecto), rechaza plantillas que pidan `escrituraPermitida` no vacía salvo aprobación explícita. */
  readonly permitirEscrituraArchivos?: boolean;
  /** Prefijos/globs de escritura permitidos cuando `permitirEscrituraArchivos` es `true`. */
  readonly rutasEscrituraAprobadas?: readonly string[];
}

export interface ResultadoPruebaEnCopia {
  readonly ok: boolean;
  readonly verificacion: ResultadoVerificacionPlantilla;
  readonly vistaPrevia: EstadoAplicadoPlantilla | null;
  readonly soloLocal: boolean;
  readonly errores: readonly string[];
}

export interface EntradaHistorialPlantillas {
  readonly paso: number;
  readonly accion: "activar" | "deshacer" | "revocar";
  readonly plantillaId: string | null;
  readonly keyId: string | null;
  readonly timestamp: string;
  readonly huellaAntes: string;
  readonly huellaDespues: string;
}

export interface OpcionesRegistroPlantillas {
  readonly llavesFijadas: ReadonlyMap<string, string> | readonly string[];
  readonly llavesRevocadas?: ReadonlySet<string> | readonly string[];
  readonly estadoInicial?: EstadoAplicadoPlantilla;
  readonly politica?: PoliticaAprobacionPlantillas;
}

export const ESTADO_PLANTILLA_BASE: EstadoAplicadoPlantilla = {
  plantillaActivaId: null,
  versionActiva: null,
  visibilidad: null,
  tema: null,
  superficieA2UI: null,
  reparto: {
    casasPreferidas: ["anthropic", "google", "opencode"],
    modelosPreferidos: ["claude-code/haiku", "claude-code/sonnet"],
    listonVerificacion: 0.8,
    exigirLectorOtraCasa: true,
  },
  reglasRutaIds: [],
  permisos: {
    politicaBase: "deny-all",
    lecturaPermitida: [],
    escrituraPermitida: [],
    herramientasPermitidas: ["leer", "memoria-lectura", "a2ui"],
    redPermitida: false,
    ejecutarShellSinAislamiento: false,
  },
};

function huellaEstado(estado: EstadoAplicadoPlantilla): string {
  return createHash("sha256").update(jsonCanonicoPlantilla(estado)).digest("hex");
}

interface SnapshotEstadoPlantilla {
  readonly estado: EstadoAplicadoPlantilla;
  readonly keyId: string | null;
}

export class RegistroPlantillasConDeshacer {
  private readonly llavesFijadas: Map<string, string>;
  private readonly llavesRevocadas: Set<string>;
  private readonly politica: Required<
    Pick<
      PoliticaAprobacionPlantillas,
      "listonMinimoInvariante" | "exigirLectorOtraCasaInvariante" | "permitirEscrituraArchivos"
    >
  > & {
    readonly herramientasAprobadas: ReadonlySet<HerramientaPlantilla>;
    readonly rutasEscrituraAprobadas: ReadonlySet<string>;
  };
  private readonly estadoBaseSeguro: EstadoAplicadoPlantilla;
  private estadoActual: EstadoAplicadoPlantilla;
  private estadoActualKeyId: string | null = null;
  private readonly pilaDeshacer: SnapshotEstadoPlantilla[] = [];
  private readonly historial: EntradaHistorialPlantillas[] = [];
  private readonly catalogo = new Map<string, PlantillaFirmada>();

  constructor(opciones: OpcionesRegistroPlantillas) {
    this.llavesFijadas = normalizarMapaLlaves(opciones.llavesFijadas);
    this.llavesRevocadas = normalizarSetRevocadas(opciones.llavesRevocadas);
    this.estadoBaseSeguro = structuredClone(opciones.estadoInicial ?? ESTADO_PLANTILLA_BASE);
    this.estadoActual = structuredClone(this.estadoBaseSeguro);
    const pol = opciones.politica ?? {};
    const listonMin =
      typeof pol.listonMinimoInvariante === "number" && Number.isFinite(pol.listonMinimoInvariante)
        ? Math.max(0.5, Math.min(1.0, pol.listonMinimoInvariante))
        : 0.8;
    this.politica = {
      listonMinimoInvariante: listonMin,
      exigirLectorOtraCasaInvariante:
        pol.exigirLectorOtraCasaInvariante ?? this.estadoBaseSeguro.reparto.exigirLectorOtraCasa,
      permitirEscrituraArchivos: Boolean(pol.permitirEscrituraArchivos),
      herramientasAprobadas: new Set<HerramientaPlantilla>(
        pol.herramientasAprobadas ?? ["leer", "pruebas", "memoria-lectura", "a2ui"],
      ),
      rutasEscrituraAprobadas: new Set<string>(
        (pol.rutasEscrituraAprobadas ?? []).map((p) => normalizarGlob(p)).filter((x): x is string => x !== null),
      ),
    };
  }

  private esSnapshotSeguro(snap: SnapshotEstadoPlantilla): boolean {
    if (snap.keyId === null) return true;
    const k = snap.keyId.toLowerCase();
    if (this.llavesRevocadas.has(k) || !this.llavesFijadas.has(k)) return false;
    const pid = snap.estado.plantillaActivaId;
    if (pid) {
      const pf = this.catalogo.get(pid);
      if (pf && pf.firma.keyId.toLowerCase() === k) {
        const v = verificarPlantilla(pf, {
          llavesFijadas: this.llavesFijadas,
          llavesRevocadas: this.llavesRevocadas,
        });
        if (!v.valida) return false;
      }
    }
    return true;
  }

  private purgarSnapshotsRevocados(): void {
    for (let i = this.pilaDeshacer.length - 1; i >= 0; i--) {
      if (!this.esSnapshotSeguro(this.pilaDeshacer[i]!)) {
        this.pilaDeshacer.splice(i, 1);
      }
    }
  }

  obtenerEstadoActual(): EstadoAplicadoPlantilla {
    return structuredClone(this.estadoActual);
  }

  obtenerHistorial(): readonly EntradaHistorialPlantillas[] {
    return this.historial.map((e) => ({ ...e }));
  }

  puedeDeshacer(): boolean {
    this.purgarSnapshotsRevocados();
    return this.pilaDeshacer.length > 0;
  }

  /**
   * Revoca una llave (por keyId o PEM):
   * - Purga de `pilaDeshacer` cualquier snapshot firmado por la llave revocada (impidiendo resucitarlo vía `deshacer`).
   * - Si la plantilla activa estaba firmada por esa llave, la desactiva de inmediato revirtiendo al último estado seguro (o base).
   */
  revocarLlave(llaveOKeyId: string): {
    readonly revocada: string;
    readonly afectabaActiva: boolean;
    readonly revertidaA: string | null;
  } {
    const id = llaveOKeyId.includes("BEGIN PUBLIC KEY")
      ? calcularKeyIdEd25519(llaveOKeyId)
      : llaveOKeyId.trim().toLowerCase();
    this.llavesRevocadas.add(id);
    this.purgarSnapshotsRevocados();

    const afectabaActiva = this.estadoActualKeyId !== null && this.estadoActualKeyId.toLowerCase() === id;
    const huellaAntes = huellaEstado(this.estadoActual);

    if (afectabaActiva) {
      const ultimoSeguro = this.pilaDeshacer.pop();
      if (ultimoSeguro && this.esSnapshotSeguro(ultimoSeguro)) {
        this.estadoActual = structuredClone(ultimoSeguro.estado);
        this.estadoActualKeyId = ultimoSeguro.keyId;
      } else {
        this.estadoActual = structuredClone(this.estadoBaseSeguro);
        this.estadoActualKeyId = null;
      }
    }

    const huellaDespues = huellaEstado(this.estadoActual);
    this.historial.push({
      paso: this.historial.length + 1,
      accion: "revocar",
      plantillaId: this.estadoActual.plantillaActivaId,
      keyId: id,
      timestamp: new Date().toISOString(),
      huellaAntes,
      huellaDespues,
    });
    return {
      revocada: id,
      afectabaActiva,
      revertidaA: this.estadoActual.plantillaActivaId,
    };
  }

  /**
   * Evalúa una plantilla firmada en modo vista previa aislada (sin tocar el estado actual):
   * comprueba firma Ed25519, revocación, A2UI, invariante de listón, no-elevación de permisos
   * y consistencia OKF de `reglasRuta`.
   */
  probarEnCopia(firmada: PlantillaFirmada | unknown): ResultadoPruebaEnCopia {
    const verificacion = verificarPlantilla(firmada, {
      llavesFijadas: this.llavesFijadas,
      llavesRevocadas: this.llavesRevocadas,
    });
    const errores: string[] = [...verificacion.errores];
    if (!verificacion.valida) {
      return { ok: false, verificacion, vistaPrevia: null, soloLocal: true, errores };
    }

    const pf = firmada as PlantillaFirmada;
    const p = pf.plantilla;

    // 1. Invariante de listón mínimo y lector de otra casa (una plantilla jamás puede debilitar las guardas)
    if (p.reparto.listonVerificacion < this.politica.listonMinimoInvariante) {
      errores.push(
        `la plantilla rebaja listonVerificacion (${p.reparto.listonVerificacion}) por debajo del invariante (${this.politica.listonMinimoInvariante})`,
      );
    }
    if (this.politica.exigirLectorOtraCasaInvariante && !p.reparto.exigirLectorOtraCasa) {
      errores.push("la plantilla intenta desactivar exigirLectorOtraCasa (invariante de revisión cruzada activo)");
    }

    // 2. Bloqueo de elevación de permisos no aprobados
    for (const h of p.permisos.herramientasPermitidas) {
      if (!this.politica.herramientasAprobadas.has(h)) {
        errores.push(`elevación de permisos rechazada: herramienta «${h}» no aprobada por el usuario`);
      }
    }
    if (p.permisos.escrituraPermitida.length > 0) {
      if (!this.politica.permitirEscrituraArchivos) {
        errores.push("elevación de permisos rechazada: la plantilla solicita escrituraPermitida sin aprobación");
      } else {
        for (const pat of p.permisos.escrituraPermitida) {
          const norm = normalizarGlob(pat);
          if (!norm || !this.politica.rutasEscrituraAprobadas.has(norm)) {
            errores.push(`elevación de permisos rechazada: ruta de escritura «${pat}» no aprobada`);
          }
        }
      }
    }

    // 3. Ensayo aislado de reglas OKF en copia efímera de GobernanzaRutas
    try {
      const gobCopia = new GobernanzaRutas();
      for (const r of p.reglasRuta) {
        gobCopia.registrarRegla({
          id: r.id,
          nivel: r.nivel,
          texto: r.texto,
          code_refs: r.code_refs,
          fuente: `plantilla:${p.identidad.id}`,
          motivo: r.motivo,
        });
      }
    } catch (e) {
      errores.push(`reglasRuta inválidas en copia aislada: ${(e as Error).message}`);
    }

    if (errores.length > 0) {
      return { ok: false, verificacion, vistaPrevia: null, soloLocal: p.identidad.visibilidad === "privada", errores };
    }

    const vistaPrevia: EstadoAplicadoPlantilla = {
      plantillaActivaId: p.identidad.id,
      versionActiva: p.identidad.version,
      visibilidad: p.identidad.visibilidad,
      tema: structuredClone(p.interfaz.tema),
      superficieA2UI: structuredClone(p.interfaz.superficieA2UI),
      reparto: {
        casasPreferidas: [...p.reparto.casasPreferidas],
        modelosPreferidos: [...p.reparto.modelosPreferidos],
        listonVerificacion: p.reparto.listonVerificacion,
        exigirLectorOtraCasa: p.reparto.exigirLectorOtraCasa,
      },
      reglasRutaIds: p.reglasRuta.map((r) => r.id),
      permisos: {
        politicaBase: "deny-all",
        lecturaPermitida: [...p.permisos.lecturaPermitida],
        escrituraPermitida: [...p.permisos.escrituraPermitida],
        herramientasPermitidas: [...p.permisos.herramientasPermitidas],
        redPermitida: false,
        ejecutarShellSinAislamiento: false,
      },
    };

    return {
      ok: true,
      verificacion,
      vistaPrevia,
      soloLocal: p.identidad.visibilidad === "privada",
      errores: [],
    };
  }

  /** Valida en copia y activa una plantilla firmada como predeterminada, guardando snapshot para deshacer en 1 paso. */
  activar(firmada: PlantillaFirmada | unknown): {
    readonly activada: boolean;
    readonly estado: EstadoAplicadoPlantilla;
    readonly errores: readonly string[];
  } {
    const prueba = this.probarEnCopia(firmada);
    if (!prueba.ok || !prueba.vistaPrevia) {
      return { activada: false, estado: this.obtenerEstadoActual(), errores: prueba.errores };
    }
    const pf = firmada as PlantillaFirmada;
    const anterior = structuredClone(this.estadoActual);
    const huellaAntes = huellaEstado(anterior);
    this.pilaDeshacer.push({ estado: anterior, keyId: this.estadoActualKeyId });
    this.estadoActual = structuredClone(prueba.vistaPrevia);
    this.estadoActualKeyId = pf.firma.keyId.toLowerCase();
    this.catalogo.set(pf.plantilla.identidad.id, structuredClone(pf));
    const huellaDespues = huellaEstado(this.estadoActual);
    this.historial.push({
      paso: this.historial.length + 1,
      accion: "activar",
      plantillaId: pf.plantilla.identidad.id,
      keyId: pf.firma.keyId,
      timestamp: new Date().toISOString(),
      huellaAntes,
      huellaDespues,
    });
    return { activada: true, estado: this.obtenerEstadoActual(), errores: [] };
  }

  /** Deshace la última activación en 1 paso, re-verificando seguridad/revocación antes de restaurar. */
  deshacer(): {
    readonly deshecho: boolean;
    readonly estado: EstadoAplicadoPlantilla;
    readonly plantillaRevertidaId: string | null;
    readonly motivo?: string;
  } {
    let previo: SnapshotEstadoPlantilla | undefined;
    while (this.pilaDeshacer.length > 0) {
      const cand = this.pilaDeshacer.pop()!;
      if (this.esSnapshotSeguro(cand)) {
        previo = cand;
        break;
      }
    }
    if (!previo) {
      return {
        deshecho: false,
        estado: this.obtenerEstadoActual(),
        plantillaRevertidaId: null,
        motivo: "no hay ninguna activación segura que deshacer",
      };
    }
    const revertida = this.estadoActual.plantillaActivaId;
    const huellaAntes = huellaEstado(this.estadoActual);
    this.estadoActual = structuredClone(previo.estado);
    this.estadoActualKeyId = previo.keyId;
    const huellaDespues = huellaEstado(this.estadoActual);
    this.historial.push({
      paso: this.historial.length + 1,
      accion: "deshacer",
      plantillaId: this.estadoActual.plantillaActivaId,
      keyId: null,
      timestamp: new Date().toISOString(),
      huellaAntes,
      huellaDespues,
    });
    return {
      deshecho: true,
      estado: this.obtenerEstadoActual(),
      plantillaRevertidaId: revertida,
    };
  }

  /**
   * Exporta solo plantillas con `visibilidad === "publica"` cuyas llaves no estén revocadas
   * (regla del creador del 7-nov: las plantillas privadas jamás se publican ni salen del equipo local).
   */
  exportarCatalogoPublico(): readonly PlantillaFirmada[] {
    return [...this.catalogo.values()]
      .filter(
        (pf) =>
          pf.plantilla.identidad.visibilidad === "publica" &&
          !this.llavesRevocadas.has(pf.firma.keyId.toLowerCase()),
      )
      .map((pf) => structuredClone(pf))
      .sort((a, b) => a.plantilla.identidad.id.localeCompare(b.plantilla.identidad.id));
  }
}
