// Esme v4.0.0 — Bóveda Cifrada de Llaves Nube (AES-256-GCM at-rest, 0600, atómica, sinGpuLocal: true).
// Prioridad estricta: `boveda > entorno > cli > ninguno`. Jamás devuelve claves en texto plano en respuestas.

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { accessSync, chmodSync, constants as fsConstants, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { sanearTextoSoberaniaR33 } from "../organismo/centinela-y-al-dia.js";

export const VERSION_MOTOR_REAL_V4 = "4.0.0" as const;
export const PROVEEDORES_BOVEDA_V4 = ["anthropic", "openai", "google", "xai", "deepseek", "mistral", "openrouter"] as const;
export type ProveedorNubeV4 = (typeof PROVEEDORES_BOVEDA_V4)[number];
export type OrigenCredencialV4 = "boveda" | "entorno" | "cli" | "ninguno";

export interface DefinicionProveedorV4 {
  readonly proveedor: ProveedorNubeV4;
  readonly nombre: string;
  readonly varsEntorno: readonly string[];
  readonly cliOficial?: "claude" | "codex" | "gemini";
}

export const DEFINICIONES_PROVEEDORES_V4: readonly DefinicionProveedorV4[] = [
  { proveedor: "anthropic", nombre: "Anthropic", varsEntorno: ["ANTHROPIC_API_KEY"], cliOficial: "claude" },
  { proveedor: "openai", nombre: "OpenAI", varsEntorno: ["OPENAI_API_KEY"], cliOficial: "codex" },
  { proveedor: "google", nombre: "Google Gemini", varsEntorno: ["GEMINI_API_KEY", "GOOGLE_API_KEY"], cliOficial: "gemini" },
  { proveedor: "xai", nombre: "xAI Grok", varsEntorno: ["XAI_API_KEY"] },
  { proveedor: "deepseek", nombre: "DeepSeek", varsEntorno: ["DEEPSEEK_API_KEY"] },
  { proveedor: "mistral", nombre: "Mistral", varsEntorno: ["MISTRAL_API_KEY"] },
  { proveedor: "openrouter", nombre: "OpenRouter", varsEntorno: ["OPENROUTER_API_KEY"] },
];

export interface EstadoProveedorV4 {
  readonly proveedor: ProveedorNubeV4;
  readonly nombre: string;
  readonly configurada: boolean;
  readonly origen: OrigenCredencialV4;
  readonly huellaUltimos4?: string;
}

export interface CredencialResueltaV4 {
  readonly proveedor: ProveedorNubeV4;
  readonly clave: string | null;
  readonly origen: OrigenCredencialV4;
  readonly huellaUltimos4?: string;
}

export type ResultadoGuardarClaveV4 =
  | { readonly ok: true; readonly proveedor: ProveedorNubeV4; readonly configurada: true; readonly origen: "boveda"; readonly huellaUltimos4: string }
  | { readonly ok: false; readonly error: string };

export type ResultadoEliminarClaveV4 =
  | { readonly ok: true; readonly proveedor: ProveedorNubeV4; readonly configurada: false }
  | { readonly ok: false; readonly error: string };

export interface OpcionesBovedaLlavesV4 {
  readonly dirDatos?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly detectarCli?: (proveedor: ProveedorNubeV4) => boolean;
  readonly ahora?: () => Date;
  readonly soloMemoria?: boolean;
}

export interface BovedaLlavesNubeV4 {
  readonly sinGpuLocal: true;
  readonly persistidaEnDisco: boolean;
  readonly guardarClave: (proveedor: unknown, clave: unknown) => ResultadoGuardarClaveV4;
  readonly eliminarClave: (proveedor: unknown) => ResultadoEliminarClaveV4;
  readonly resolverCredencial: (proveedor: ProveedorNubeV4) => CredencialResueltaV4;
  readonly listarEstadosProveedores: () => readonly EstadoProveedorV4[];
  readonly listarTokensOcultos: () => readonly string[];
}

const SET_PROVEEDORES_V4 = new Set<string>(PROVEEDORES_BOVEDA_V4);
const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);
const AAD_BOVEDA_V1 = Buffer.from("esme-boveda-nube-v1", "utf8");
const RE_CONTROL_Y_BIDI = /[\x00-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;
const RE_TRAVERSAL_DIR = /(?:^|[\\/])\.\.(?:[\\/]|$)/;
const RE_CLAVE_PROHIBIDA_LOCAL =
  /(?:ollama|localhost|\bvllm\b|llama\.cpp|llamacpp|lm-studio|lmstudio|local-ai|localai|\bmlx\b|\.gguf|\bgguf\b|\.(?:lan|local|home|internal)\b|0\.0\.0\.0|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|\[?::1\]?|\b10\.\d{1,3}\.\d{1,3}\.\d{1,3}\b|\b192\.168\.\d{1,3}\.\d{1,3}\b|\b172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}\b|\b100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b)/i;
const RE_SECRETOS_CI_V4: readonly RegExp[] = [
  /\bsk-[a-z0-9_-]{8,}\b/gi,
  /\bgh[pousr]_[a-z0-9]{10,}\b/gi,
  /\bgithub_pat_[a-z0-9_]{12,}\b/gi,
  /\baiza[0-9a-z_-]{20,}\b/gi,
  /\b(?:akia|asia)[0-9a-z]{16}\b/gi,
  /\beyj[a-z0-9_-]{8,}\.eyj[a-z0-9_-]{8,}\.[a-z0-9_-]{8,}\b/gi,
  /\bbearer\s+[a-z0-9._~+/-]{10,}=*/gi,
  /-{3,}\s*begin\s+[a-z0-9\s-]{3,40}key\s*-{3,}/gi,
  /\bxox[baprs]-[a-z0-9-]{10,}\b/gi,
  /\bglpat-[a-z0-9_-]{10,}\b/gi,
];

export function esProveedorNubeV4(valor: unknown): valor is ProveedorNubeV4 {
  return typeof valor === "string" && SET_PROVEEDORES_V4.has(valor);
}

export function esObjetoPlanoSeguroV4(valor: unknown): valor is Record<string, unknown> {
  if (!valor || typeof valor !== "object" || Array.isArray(valor) || Object.getOwnPropertySymbols(valor).length > 0) return false;
  return !Object.getOwnPropertyNames(valor).some((k) => CLAVES_PROTOTIPO.has(k));
}

export function contieneSecretoCaseInsensitiveV4(texto: string, tokensOcultos: readonly string[] = []): boolean {
  for (const re of RE_SECRETOS_CI_V4) {
    re.lastIndex = 0;
    if (re.test(texto)) return true;
  }
  const low = texto.toLowerCase();
  return tokensOcultos.some((t) => typeof t === "string" && t.length >= 6 && low.includes(t.toLowerCase()));
}

/** Sanea secretos case-insensitive, tokens en bóveda y rutas privadas preservando saltos de línea (Markdown/código). */
export function sanearMultilineaSinSecretosV4(texto: unknown, tokensOcultos: readonly string[] = [], maxChars = 64_000): string {
  let out = typeof texto === "string" ? texto : "";
  out = out.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "");
  for (const re of RE_SECRETOS_CI_V4) {
    re.lastIndex = 0;
    out = out.replace(re, "[SECRETO_REDACTADO]");
  }
  out = out
    .replace(/\/(?:home|Users)\/[A-Za-z0-9._-]+(?=\/|\b)/gi, "[ruta-privada]")
    .replace(/[A-Za-z]:\\Users\\[A-Za-z0-9._-]+(?=\\|\b)/gi, "[ruta-privada]")
    .replace(/\/root(?=\/|\b)/gi, "[ruta-privada]")
    .replace(/~[\\/]/g, "[ruta-privada]/");
  for (const tok of tokensOcultos) {
    if (typeof tok === "string" && tok.length >= 6 && out.includes(tok)) out = out.split(tok).join("[SECRET_REDACTED]");
  }
  return out.length > maxChars ? out.slice(0, maxChars) : out;
}

/** Sanea secretos case-insensitive, tokens en bóveda y rutas privadas en una sola línea. */
export function sanearTextoSinSecretosV4(texto: unknown, tokensOcultos: readonly string[] = [], maxChars = 4_096): string {
  return sanearTextoSoberaniaR33(sanearMultilineaSinSecretosV4(texto, tokensOcultos, maxChars * 2), tokensOcultos, maxChars);
}

function huellaDeClave(clave: string): string {
  const limpia = clave.trim();
  return limpia.length >= 4 ? limpia.slice(-4) : "****";
}

export function validarClaveEntradaV4(
  clave: unknown,
): { readonly ok: true; readonly limpia: string } | { readonly ok: false; readonly error: string } {
  if (typeof clave !== "string") return { ok: false, error: "La clave API debe ser texto." };
  const limpia = clave.trim();
  if (limpia.length < 8 || limpia.length > 512) return { ok: false, error: "La clave API debe tener entre 8 y 512 caracteres." };
  if (RE_CONTROL_Y_BIDI.test(limpia) || /\s/.test(limpia)) return { ok: false, error: "La clave API contiene espacios o control prohibidos." };
  if (RE_CLAVE_PROHIBIDA_LOCAL.test(limpia)) return { ok: false, error: "Política cero GPU local: destino o credencial local rechazada." };
  return { ok: true, limpia };
}

function verificarNoSymlink(ruta: string): void {
  if (existsSync(ruta) && lstatSync(ruta).isSymbolicLink()) throw new Error("Archivo de bóveda rechazado por ser enlace simbólico.");
}

function escribirAtomico0600(rutaDestino: string, contenido: string): void {
  verificarNoSymlink(rutaDestino);
  const tmp = `${rutaDestino}.tmp.${process.pid}.${randomBytes(6).toString("hex")}`;
  writeFileSync(tmp, contenido, { encoding: "utf8", mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, rutaDestino);
  chmodSync(rutaDestino, 0o600);
}

function cargarOCrearClaveMaestra(rutaLlave: string): Buffer {
  verificarNoSymlink(rutaLlave);
  if (existsSync(rutaLlave)) {
    const raw = readFileSync(rutaLlave, "utf8").trim();
    if (!/^[a-f0-9]{64}$/i.test(raw)) throw new Error("Clave maestra de bóveda corrupta o inválida.");
    try { chmodSync(rutaLlave, 0o600); } catch { /* ignorar */ }
    return Buffer.from(raw, "hex");
  }
  const clave = randomBytes(32);
  escribirAtomico0600(rutaLlave, `${clave.toString("hex")}\n`);
  return clave;
}

function cifrarBovedaAes256Gcm(claveMaestra: Buffer, claves: Record<string, string>, ahoraIso: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", claveMaestra, iv);
  cipher.setAAD(AAD_BOVEDA_V1);
  const ct = Buffer.concat([cipher.update(JSON.stringify({ v: 1, actualizadoEn: ahoraIso, claves }), "utf8"), cipher.final()]);
  return JSON.stringify({ v: 1, alg: "aes-256-gcm", iv: iv.toString("hex"), tag: cipher.getAuthTag().toString("hex"), ct: ct.toString("hex") });
}

function descifrarBovedaAes256Gcm(claveMaestra: Buffer, contenido: string): Record<string, string> {
  const parsed: unknown = JSON.parse(contenido);
  if (!esObjetoPlanoSeguroV4(parsed) || parsed.v !== 1 || parsed.alg !== "aes-256-gcm") throw new Error("Sobre cifrado de bóveda inválido.");
  if (typeof parsed.iv !== "string" || typeof parsed.tag !== "string" || typeof parsed.ct !== "string") throw new Error("Campos criptográficos faltantes.");
  const iv = Buffer.from(parsed.iv, "hex");
  const tag = Buffer.from(parsed.tag, "hex");
  if (iv.length !== 12 || tag.length !== 16) throw new Error("Longitudes IV/tag inválidas en bóveda AES-256-GCM.");
  const decipher = createDecipheriv("aes-256-gcm", claveMaestra, iv);
  decipher.setAAD(AAD_BOVEDA_V1);
  decipher.setAuthTag(tag);
  const datos: unknown = JSON.parse(Buffer.concat([decipher.update(Buffer.from(parsed.ct, "hex")), decipher.final()]).toString("utf8"));
  if (!esObjetoPlanoSeguroV4(datos) || !esObjetoPlanoSeguroV4(datos.claves)) throw new Error("Carga útil de bóveda corrupta.");
  const mapa: Record<string, string> = {};
  for (const [k, v] of Object.entries(datos.claves)) {
    if (esProveedorNubeV4(k) && typeof v === "string" && v.trim().length >= 8) mapa[k] = v.trim();
  }
  return mapa;
}

function existeBinarioEnPathSeguro(binario: string, pathEnv: string): boolean {
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir.trim()) continue;
    try { accessSync(path.join(dir.trim(), binario), fsConstants.X_OK); return true; } catch { /* continuar */ }
  }
  return false;
}

/** Crea la bóveda cifrada AES-256-GCM (`boveda-nube.v1.enc` + `boveda-maestra.key` `0600`), prioridad `boveda > entorno > cli`. */
export function crearBovedaLlavesNube(opciones: OpcionesBovedaLlavesV4 = {}): BovedaLlavesNubeV4 {
  const env = opciones.env ?? process.env;
  const ahora = opciones.ahora ?? (() => new Date());
  const clavesBoveda = new Map<ProveedorNubeV4, string>();
  let rutaBoveda: string | null = null;
  let claveMaestra: Buffer | null = null;

  if (!opciones.soloMemoria && typeof opciones.dirDatos === "string" && opciones.dirDatos.trim().length > 0) {
    if (RE_CONTROL_Y_BIDI.test(opciones.dirDatos) || RE_TRAVERSAL_DIR.test(opciones.dirDatos)) {
      throw new Error("Directorio de bóveda rechazado por control o traversal '..'.");
    }
    const dirResuelto = path.resolve(opciones.dirDatos);
    mkdirSync(dirResuelto, { recursive: true, mode: 0o700 });
    const stDir = lstatSync(dirResuelto);
    if (stDir.isSymbolicLink() || !stDir.isDirectory()) throw new Error("Directorio de bóveda debe ser un directorio regular.");
    claveMaestra = cargarOCrearClaveMaestra(path.join(dirResuelto, "boveda-maestra.key"));
    rutaBoveda = path.join(dirResuelto, "boveda-nube.v1.enc");
    if (existsSync(rutaBoveda)) {
      verificarNoSymlink(rutaBoveda);
      for (const [k, v] of Object.entries(descifrarBovedaAes256Gcm(claveMaestra, readFileSync(rutaBoveda, "utf8")))) {
        if (esProveedorNubeV4(k)) clavesBoveda.set(k, v);
      }
    }
  }

  const persistir = (): void => {
    if (!rutaBoveda || !claveMaestra) return;
    const obj: Record<string, string> = {};
    for (const [k, v] of clavesBoveda.entries()) obj[k] = v;
    escribirAtomico0600(rutaBoveda, cifrarBovedaAes256Gcm(claveMaestra, obj, ahora().toISOString()));
  };

  const tieneCli = (def: DefinicionProveedorV4): boolean =>
    opciones.detectarCli ? Boolean(opciones.detectarCli(def.proveedor)) : Boolean(def.cliOficial && existeBinarioEnPathSeguro(def.cliOficial, env.PATH ?? ""));

  const resolverCredencial = (proveedor: ProveedorNubeV4): CredencialResueltaV4 => {
    const def = DEFINICIONES_PROVEEDORES_V4.find((d) => d.proveedor === proveedor);
    const enBoveda = clavesBoveda.get(proveedor);
    if (enBoveda) return { proveedor, clave: enBoveda, origen: "boveda", huellaUltimos4: huellaDeClave(enBoveda) };
    if (def) {
      for (const varName of def.varsEntorno) {
        const val = env[varName]?.trim();
        if (val && val.length >= 8 && !RE_CLAVE_PROHIBIDA_LOCAL.test(val)) {
          return { proveedor, clave: val, origen: "entorno", huellaUltimos4: huellaDeClave(val) };
        }
      }
      if (tieneCli(def)) return { proveedor, clave: null, origen: "cli" };
    }
    return { proveedor, clave: null, origen: "ninguno" };
  };

  return {
    sinGpuLocal: true,
    persistidaEnDisco: rutaBoveda !== null,
    guardarClave(proveedor, clave) {
      if (!esProveedorNubeV4(proveedor)) return { ok: false, error: `Proveedor nube no autorizado. Permitidos: ${PROVEEDORES_BOVEDA_V4.join(", ")}.` };
      const val = validarClaveEntradaV4(clave);
      if (!val.ok) return { ok: false, error: val.error };
      clavesBoveda.set(proveedor, val.limpia);
      try { persistir(); } catch (err) {
        clavesBoveda.delete(proveedor);
        return { ok: false, error: err instanceof Error ? err.message : "Error al persistir la bóveda cifrada." };
      }
      return { ok: true, proveedor, configurada: true, origen: "boveda", huellaUltimos4: huellaDeClave(val.limpia) };
    },
    eliminarClave(proveedor) {
      if (!esProveedorNubeV4(proveedor)) return { ok: false, error: `Proveedor nube no autorizado. Permitidos: ${PROVEEDORES_BOVEDA_V4.join(", ")}.` };
      clavesBoveda.delete(proveedor);
      try { persistir(); } catch (err) { return { ok: false, error: err instanceof Error ? err.message : "Error al actualizar la bóveda." }; }
      return { ok: true, proveedor, configurada: false };
    },
    resolverCredencial,
    listarEstadosProveedores: () =>
      DEFINICIONES_PROVEEDORES_V4.map((def) => {
        const r = resolverCredencial(def.proveedor);
        return { proveedor: def.proveedor, nombre: def.nombre, configurada: r.origen !== "ninguno", origen: r.origen, ...(r.huellaUltimos4 ? { huellaUltimos4: r.huellaUltimos4 } : {}) };
      }),
    listarTokensOcultos() {
      const vistos = new Set<string>(clavesBoveda.values());
      for (const def of DEFINICIONES_PROVEEDORES_V4) {
        for (const varName of def.varsEntorno) {
          const val = env[varName]?.trim();
          if (val && val.length >= 8) vistos.add(val);
        }
      }
      return [...vistos];
    },
  };
}
