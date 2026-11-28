// Compañero Móvil y Escritorio PWA (Palanca P03) + Tokens de Aprobación Móvil Firmados de Un Solo Uso.
// Garantías de seguridad:
//  - `manifest.webmanifest` 100 % autocontenido con iconos SVG embebidos en data URI (0 red externa).
//  - Service Worker `sw.js` endurecido: solo cachea activos estáticos same-origin permitidos;
//    JAMÁS cachea respuestas autenticadas `/portal/*` ni `/organismo/*`, ni cabeceras `Authorization` / `X-Esme-Ficha` / `Cookie`.
//  - Tokens de aprobación móvil firmados con HMAC-SHA256 y comparación en tiempo constante (`timingSafeEqual`):
//    TTL corto obligatorio (≤ 120 s), un solo uso atómico (bloqueo anti-replay), vinculados a `(idDecision, accion)`,
//    y bloqueo fail-closed contra `permitir-siempre` y `bypassPermissions` desde móvil.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { redactarSecretosPty } from "./pty-persistente.js";

export const TTL_DEFECTO_TOKEN_MOVIL_MS = 90_000;
export const TTL_MAXIMO_TOKEN_MOVIL_MS = 120_000;
export const MAX_TOKENS_MOVIL_ACTIVOS = 256;

export const ACCIONES_MOVIL_PERMITIDAS = ["permitir-una-vez", "rechazar"] as const;
export type AccionAprobacionMovil = (typeof ACCIONES_MOVIL_PERMITIDAS)[number];

const ACCIONES_MOVIL_SET = new Set<string>(ACCIONES_MOVIL_PERMITIDAS);
const ACCIONES_MOVIL_PROHIBIDAS = new Set<string>([
  "permitir-siempre",
  "bypasspermissions",
  "bypass-permissions",
  "bypass_permissions",
  "bypass",
  "auto-aprobar",
  "deshacer",
]);

const ID_DECISION_SEGURO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/;
const CLAVES_PROTOTIPO = new Set(["__proto__", "prototype", "constructor"]);
const CONTROLES_UNA_LINEA = /[\x00-\x1f\x7f\u0085\u2028\u2029]/;
const TOKEN_FORMATO = /^esme_m1\.(tok-[a-f0-9]{16})\.([A-Za-z0-9_-]{24,64})\.([A-Za-z0-9_-]{32,64})$/;

const SVG_ICONO_ESME = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="#0B0F17"/><rect x="36" y="36" width="440" height="440" rx="88" fill="#121A28" stroke="#344869" stroke-width="14"/><circle cx="152" cy="156" r="34" fill="#34D399"/><path d="M148 256h216M148 336h156" stroke="#F5B749" stroke-width="34" stroke-linecap="round"/><circle cx="352" cy="336" r="24" fill="#60A5FA"/></svg>`;

export const ICONO_SVG_PWA_DATA_URI = `data:image/svg+xml;base64,${Buffer.from(SVG_ICONO_ESME, "utf8").toString("base64")}`;

export const RUTAS_ESTATICAS_SW_PERMITIDAS: ReadonlySet<string> = new Set([
  "/",
  "/portal",
  "/manifest.webmanifest",
]);

export const CSP_SERVICE_WORKER = "default-src 'none'; connect-src 'self'; script-src 'self'";

export type ManifestPwaEsme = {
  readonly name: string;
  readonly short_name: string;
  readonly description: string;
  readonly start_url: string;
  readonly scope: string;
  readonly display: "standalone";
  readonly orientation: "any";
  readonly background_color: string;
  readonly theme_color: string;
  readonly lang: string;
  readonly categories: readonly string[];
  readonly icons: readonly {
    readonly src: string;
    readonly sizes: string;
    readonly type: "image/svg+xml";
    readonly purpose: "any maskable";
  }[];
};

/** Construye el objeto `manifest.webmanifest` instalable en iOS, Android y escritorio con iconos embebidos (0 red externa). */
export function construirManifestPwa(): ManifestPwaEsme {
  return {
    name: "Esme · Portal Universal",
    short_name: "Esme",
    description: "Puerta universal multi-IA local, verificada y gobernada sin nube obligatoria.",
    start_url: "/portal",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#0B0F17",
    theme_color: "#0B0F17",
    lang: "es",
    categories: ["productivity", "developer", "utilities"],
    icons: [
      {
        src: ICONO_SVG_PWA_DATA_URI,
        sizes: "192x192",
        type: "image/svg+xml",
        purpose: "any maskable",
      },
      {
        src: ICONO_SVG_PWA_DATA_URI,
        sizes: "512x512",
        type: "image/svg+xml",
        purpose: "any maskable",
      },
    ],
  };
}

/** Renderiza `manifest.webmanifest` como JSON canónico listo para servir en bucle local. */
export function renderizarManifestPwa(): string {
  return `${JSON.stringify(construirManifestPwa(), null, 2)}\n`;
}

/**
 * Evaluador puro de la política del Service Worker:
 * devuelve `true` SOLO para GET same-origin de activos estáticos sin query ni credenciales.
 * Rechaza SIEMPRE `/portal/*`, `/organismo/*`, `/sw.js`, orígenes externos y peticiones con `Authorization`/`X-Esme-Ficha`/`Cookie`.
 */
export function esRutaCacheableEnSw(
  urlStr: string,
  origenPropio: string,
  metodo = "GET",
  cabeceras: Readonly<Record<string, string | undefined>> = {},
): boolean {
  if (metodo.toUpperCase() !== "GET") return false;
  let url: URL;
  let origen: URL;
  try {
    url = new URL(urlStr, origenPropio);
    origen = new URL(origenPropio);
  } catch {
    return false;
  }
  if (url.origin !== origen.origin) return false;
  if (url.search !== "" || url.hash !== "") return false;

  for (const [k, v] of Object.entries(cabeceras)) {
    const kl = k.toLowerCase();
    if ((kl === "authorization" || kl === "x-esme-ficha" || kl === "cookie") && v !== undefined && v !== "") {
      return false;
    }
  }

  let decodificada: string;
  try {
    decodificada = decodeURIComponent(url.pathname);
  } catch {
    return false;
  }
  const normalizada = decodificada.toLowerCase();
  if (
    normalizada.startsWith("/portal/") ||
    normalizada.startsWith("/organismo") ||
    normalizada === "/sw.js" ||
    normalizada.includes("..")
  ) {
    return false;
  }
  return RUTAS_ESTATICAS_SW_PERMITIDAS.has(url.pathname) && RUTAS_ESTATICAS_SW_PERMITIDAS.has(decodificada);
}

/**
 * Renderiza el Service Worker endurecido `sw.js`:
 * - Solo cachea activos estáticos permitidos same-origin (`/manifest.webmanifest`, `/`, `/portal` sin credenciales).
 * - JAMÁS cachea `/portal/*`, `/organismo/*`, peticiones con `Authorization`/`X-Esme-Ficha`/`Cookie`, ni respuestas `Set-Cookie`/`private`.
 */
export function renderizarServiceWorkerPwa(): string {
  return `"use strict";
const CACHE_NAME = "esme-portal-estatico-v2";
const RUTAS_ESTATICAS = new Set(["/", "/portal", "/manifest.webmanifest"]);

function esPeticionSensible(req, url) {
  if (req.method !== "GET") return true;
  if (url.origin !== self.location.origin) return true;
  if (url.search !== "" || url.hash !== "") return true;
  if (req.headers.has("authorization") || req.headers.has("x-esme-ficha") || req.headers.has("cookie")) return true;
  let dec = "";
  try {
    dec = decodeURIComponent(url.pathname);
  } catch {
    return true;
  }
  const low = dec.toLowerCase();
  if (low.startsWith("/portal/") || low.startsWith("/organismo") || low === "/sw.js" || low.includes("..")) {
    return true;
  }
  return !RUTAS_ESTATICAS.has(url.pathname) || !RUTAS_ESTATICAS.has(dec);
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.add("/manifest.webmanifest")).catch(() => undefined),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
    ).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }
  // Nunca intercepta ni cachea APIs autenticadas (/portal/*, /organismo/*), cabeceras Bearer ni orígenes externos
  if (esPeticionSensible(req, url)) {
    return;
  }
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (
          res &&
          res.ok &&
          res.type === "basic" &&
          !res.headers.get("set-cookie") &&
          !/private/i.test(res.headers.get("cache-control") || "")
        ) {
          const copia = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copia)).catch(() => undefined);
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || Response.error())),
  );
});
`;
}

export type SolicitudTokenMovil = {
  readonly idDecision: string;
  readonly accion: string;
  readonly ttlMs?: number;
  readonly dispositivo?: string;
};

export type ResultadoEmitirTokenMovil =
  | {
      readonly ok: true;
      readonly codigo: 201;
      readonly token: string;
      readonly tokenId: string;
      readonly idDecision: string;
      readonly accion: AccionAprobacionMovil;
      readonly dispositivo: string;
      readonly emitidoEn: string;
      readonly expiraEn: string;
      readonly ttlMs: number;
    }
  | {
      readonly ok: false;
      readonly codigo: 400 | 403 | 429;
      readonly error: string;
    };

export type SolicitudConsumirTokenMovil = {
  readonly token: unknown;
  readonly idDecision: string;
  readonly accion: string;
};

export type ResultadoConsumirTokenMovil =
  | {
      readonly ok: true;
      readonly codigo: 200;
      readonly tokenId: string;
      readonly idDecision: string;
      readonly accion: AccionAprobacionMovil;
      readonly dispositivo: string;
      readonly consumidoEn: string;
    }
  | {
      readonly ok: false;
      readonly codigo: 400 | 401 | 403 | 409 | 410;
      readonly error: string;
    };

type RegistroTokenMovil = {
  readonly tokenId: string;
  readonly nonce: string;
  readonly idDecision: string;
  readonly accion: AccionAprobacionMovil;
  readonly dispositivo: string;
  readonly emitidoEnMs: number;
  readonly expiraEnMs: number;
  readonly firma: string;
  usado: boolean;
};

function igualTiempoConstante(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a, "utf8").digest();
  const hb = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(ha, hb);
}

function esIdDecisionValido(raw: unknown): raw is string {
  return (
    typeof raw === "string" &&
    ID_DECISION_SEGURO.test(raw) &&
    !raw.includes("..") &&
    !raw.includes("/") &&
    !raw.includes("\\") &&
    !raw.includes("%") &&
    !CLAVES_PROTOTIPO.has(raw)
  );
}

/** Verifica si una acción está explícitamente prohibida desde dispositivos móviles (fail-closed). */
export function esAccionProhibidaDesdeMovil(accionRaw: unknown): boolean {
  if (typeof accionRaw !== "string") return false;
  const norm = accionRaw.trim().toLowerCase();
  return ACCIONES_MOVIL_PROHIBIDAS.has(norm) || norm.includes("bypass") || norm.includes("siempre");
}

export type OpcionesGestorTokensMovil = {
  readonly ahora?: () => number;
  readonly claveSecreta?: Buffer;
};

/** Gestor de tokens firmados de un solo uso para aprobaciones móviles (`permitir-una-vez` / `rechazar`). */
export class GestorTokensAprobacionMovil {
  private readonly ahora: () => number;
  private readonly clave: Buffer;
  private readonly registros = new Map<string, RegistroTokenMovil>();

  constructor(o: OpcionesGestorTokensMovil = {}) {
    this.ahora = o.ahora ?? (() => Date.now());
    this.clave = o.claveSecreta && o.claveSecreta.length >= 32 ? Buffer.from(o.claveSecreta) : randomBytes(32);
  }

  private firmar(
    tokenId: string,
    nonce: string,
    idDecision: string,
    accion: AccionAprobacionMovil,
    expiraEnMs: number,
  ): string {
    return createHmac("sha256", this.clave)
      .update(`${tokenId}.${nonce}.${idDecision}.${accion}.${expiraEnMs}`, "utf8")
      .digest("base64url");
  }

  private podarExpirados(ahoraMs: number): void {
    for (const [k, reg] of this.registros) {
      if (reg.usado || ahoraMs >= reg.expiraEnMs) {
        this.registros.delete(k);
      }
    }
  }

  /** Emite un token móvil firmado de un solo uso con TTL corto (≤ 120 s) vinculado a `(idDecision, accion)`. */
  emitirTokenAprobacionMovil(s: SolicitudTokenMovil): ResultadoEmitirTokenMovil {
    if (!esIdDecisionValido(s.idDecision)) {
      return { ok: false, codigo: 400, error: "idDecision inválido" };
    }
    const accionRaw = typeof s.accion === "string" ? s.accion.trim() : "";
    if (esAccionProhibidaDesdeMovil(accionRaw)) {
      return {
        ok: false,
        codigo: 403,
        error: `acción prohibida desde móvil: "${accionRaw}" (jamás se permite permitir-siempre ni bypassPermissions)`,
      };
    }
    if (!ACCIONES_MOVIL_SET.has(accionRaw)) {
      return {
        ok: false,
        codigo: 400,
        error: `acción móvil inválida; usa una de: ${ACCIONES_MOVIL_PERMITIDAS.join(", ")}`,
      };
    }

    let ttlMs = TTL_DEFECTO_TOKEN_MOVIL_MS;
    if (s.ttlMs !== undefined) {
      if (typeof s.ttlMs !== "number" || !Number.isFinite(s.ttlMs) || !Number.isInteger(s.ttlMs)) {
        return { ok: false, codigo: 400, error: "ttlMs debe ser un entero finito positivo" };
      }
      if (s.ttlMs <= 0 || s.ttlMs > TTL_MAXIMO_TOKEN_MOVIL_MS) {
        return {
          ok: false,
          codigo: 400,
          error: `ttlMs fuera de rango (1..${TTL_MAXIMO_TOKEN_MOVIL_MS} ms)`,
        };
      }
      ttlMs = s.ttlMs;
    }

    if (s.dispositivo !== undefined && typeof s.dispositivo !== "string") {
      return { ok: false, codigo: 400, error: "dispositivo inválido" };
    }
    const dispRaw = typeof s.dispositivo === "string" ? s.dispositivo.trim() : "movil-pwa";
    if (CONTROLES_UNA_LINEA.test(dispRaw)) {
      return { ok: false, codigo: 400, error: "dispositivo no puede contener caracteres de control" };
    }
    const dispositivo = redactarSecretosPty(dispRaw).slice(0, 64) || "movil-pwa";

    const ahoraMs = this.ahora();
    if (!Number.isFinite(ahoraMs)) {
      return { ok: false, codigo: 400, error: "reloj del sistema inválido" };
    }
    if (this.registros.size >= MAX_TOKENS_MOVIL_ACTIVOS) {
      this.podarExpirados(ahoraMs);
      if (this.registros.size >= MAX_TOKENS_MOVIL_ACTIVOS) {
        return {
          ok: false,
          codigo: 429,
          error: `límite de tokens móviles activos alcanzado (${MAX_TOKENS_MOVIL_ACTIVOS})`,
        };
      }
    }

    const accion = accionRaw as AccionAprobacionMovil;
    const tokenId = `tok-${randomBytes(8).toString("hex")}`;
    const nonce = randomBytes(24).toString("base64url");
    const expiraEnMs = ahoraMs + ttlMs;
    const firma = this.firmar(tokenId, nonce, s.idDecision, accion, expiraEnMs);

    const reg: RegistroTokenMovil = {
      tokenId,
      nonce,
      idDecision: s.idDecision,
      accion,
      dispositivo,
      emitidoEnMs: ahoraMs,
      expiraEnMs,
      firma,
      usado: false,
    };
    this.registros.set(tokenId, reg);

    return {
      ok: true,
      codigo: 201,
      token: `esme_m1.${tokenId}.${nonce}.${firma}`,
      tokenId,
      idDecision: s.idDecision,
      accion,
      dispositivo,
      emitidoEn: new Date(ahoraMs).toISOString(),
      expiraEn: new Date(expiraEnMs).toISOString(),
      ttlMs,
    };
  }

  /**
   * Valida y consume atómicamente un token móvil de un solo uso.
   * Garantías: timing-safe, vínculo exacto a `(idDecision, accion)`, TTL fail-closed, anti-replay síncrono y bloqueo de acciones prohibidas.
   */
  consumirTokenAprobacionMovil(s: SolicitudConsumirTokenMovil): ResultadoConsumirTokenMovil {
    const accionRaw = typeof s.accion === "string" ? s.accion.trim() : "";
    if (esAccionProhibidaDesdeMovil(accionRaw)) {
      return {
        ok: false,
        codigo: 403,
        error: `acción prohibida desde móvil: "${accionRaw}" (jamás se permite permitir-siempre ni bypassPermissions)`,
      };
    }
    if (!ACCIONES_MOVIL_SET.has(accionRaw)) {
      return {
        ok: false,
        codigo: 400,
        error: `acción móvil inválida; usa una de: ${ACCIONES_MOVIL_PERMITIDAS.join(", ")}`,
      };
    }
    if (!esIdDecisionValido(s.idDecision)) {
      return { ok: false, codigo: 400, error: "idDecision inválido" };
    }
    if (typeof s.token !== "string" || s.token.length === 0 || s.token.length > 256 || CONTROLES_UNA_LINEA.test(s.token)) {
      return { ok: false, codigo: 401, error: "token móvil ausente o malformado" };
    }

    const m = TOKEN_FORMATO.exec(s.token);
    if (!m) {
      return { ok: false, codigo: 401, error: "formato de token móvil inválido" };
    }
    const [, tokenId, nonceRecibido, firmaRecibida] = m as unknown as [string, string, string, string];
    const reg = this.registros.get(tokenId);
    if (!reg) {
      return { ok: false, codigo: 401, error: "token móvil desconocido o revocado" };
    }

    // Verificación criptográfica timing-safe sobre nonce y firma del registro original
    const nonceOk = igualTiempoConstante(reg.nonce, nonceRecibido);
    const firmaRegOk = igualTiempoConstante(reg.firma, firmaRecibida);
    if (!nonceOk || !firmaRegOk) {
      return { ok: false, codigo: 401, error: "firma o nonce de token móvil inválido" };
    }

    // Verifica vínculo estricto a (idDecision, accion)
    const accionTipada = accionRaw as AccionAprobacionMovil;
    const firmaVinculo = this.firmar(reg.tokenId, reg.nonce, s.idDecision, accionTipada, reg.expiraEnMs);
    if (
      reg.idDecision !== s.idDecision ||
      reg.accion !== accionTipada ||
      !igualTiempoConstante(firmaVinculo, firmaRecibida)
    ) {
      return {
        ok: false,
        codigo: 403,
        error: "token móvil no corresponde a esta decisión o acción",
      };
    }

    // Anti-replay estricto: un solo uso
    if (reg.usado) {
      return { ok: false, codigo: 409, error: "token móvil ya fue consumido (un solo uso)" };
    }

    // Caducidad fail-closed (ahora >= expiraEnMs)
    const ahoraMs = this.ahora();
    if (!Number.isFinite(ahoraMs) || !Number.isFinite(reg.expiraEnMs) || ahoraMs >= reg.expiraEnMs) {
      reg.usado = true;
      return { ok: false, codigo: 410, error: "token móvil caducado" };
    }

    // Consumo síncrono atómico (cierra carrera concurrente)
    reg.usado = true;
    return {
      ok: true,
      codigo: 200,
      tokenId: reg.tokenId,
      idDecision: reg.idDecision,
      accion: reg.accion,
      dispositivo: reg.dispositivo,
      consumidoEn: new Date(ahoraMs).toISOString(),
    };
  }
}

/** Atajo funcional para emitir un token de aprobación móvil sobre un gestor. */
export function emitirTokenAprobacionMovil(
  gestor: GestorTokensAprobacionMovil,
  solicitud: SolicitudTokenMovil,
): ResultadoEmitirTokenMovil {
  return gestor.emitirTokenAprobacionMovil(solicitud);
}

/** Atajo funcional para consumir un token de aprobación móvil sobre un gestor. */
export function consumirTokenAprobacionMovil(
  gestor: GestorTokensAprobacionMovil,
  solicitud: SolicitudConsumirTokenMovil,
): ResultadoConsumirTokenMovil {
  return gestor.consumirTokenAprobacionMovil(solicitud);
}
