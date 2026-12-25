// El canal cifrado de extremo a extremo entre un teléfono y el puente (TypeScript puro; tweetnacl, Unlicense).
// Lee PROTOCOLO-MOVIL.md: ahí está el diseño, el porqué de cada paso y lo que NO garantiza.
//
// Resumen:
//  - Claves X25519 (nacl.box). El puente tiene una clave fija (la del QR); el teléfono, otra fija que nace al emparejar.
//  - Saludo en dos mensajes: el teléfono manda una clave efímera y, cifrado con DH(efímera, puente), su clave fija, su
//    nombre, una prueba de que posee esa clave fija y (solo al emparejar) la prueba del código. El puente contesta cifrado
//    con la misma clave (solo quien tiene la clave secreta del puente puede) con su propia clave efímera.
//  - Claves de sesión = KDF(DH(e,P) ‖ DH(P,B) ‖ DH(e,eb) ‖ transcripción), una por sentido.
//  - Cada mensaje: secretbox con nonce = contador de 64 bits del sentido. El receptor exige EXACTAMENTE el contador esperado:
//    un mensaje repetido, reordenado, perdido o manipulado no descifra y la conexión se corta.
import nacl from "tweetnacl";
import { aBase64, aUtf8, bytesAleatorios, deBase64, deUtf8, iguales, unir } from "./bytes.js";

export const VERSION_CANAL = 1;
export const TAM_CLAVE = 32;
const ETIQUETA = "esme-movil/1";

export type ParDeClaves = { readonly publica: Uint8Array; readonly secreta: Uint8Array };

/** Un par X25519 nuevo. `aleatorio` permite inyectar la fuente (React Native); por defecto la del sistema. */
export function nuevoPar(aleatorio: (n: number) => Uint8Array = bytesAleatorios): ParDeClaves {
  const k = nacl.box.keyPair.fromSecretKey(aleatorio(TAM_CLAVE));
  return { publica: k.publicKey, secreta: k.secretKey };
}
export function parDeSecreta(secreta: Uint8Array): ParDeClaves {
  const k = nacl.box.keyPair.fromSecretKey(secreta);
  return { publica: k.publicKey, secreta: k.secretKey };
}

const u32 = (n: number) => new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);

/** KDF: SHA-512 con separación de dominio y longitudes delante de cada parte; se queda con 32 bytes. */
export function kdf(etiqueta: string, ...partes: Uint8Array[]): Uint8Array {
  const trozos: Uint8Array[] = [aUtf8(`${ETIQUETA}/${etiqueta}`)];
  for (const p of partes) trozos.push(u32(p.length), p);
  return nacl.hash(unir(...trozos)).subarray(0, TAM_CLAVE);
}

const dh = (publicaAjena: Uint8Array, secretaPropia: Uint8Array) => nacl.box.before(publicaAjena, secretaPropia);

/** Nonce fijo por etiqueta: solo se usa con claves que valen para UN mensaje (las derivadas de una efímera nueva). */
function nonceFijo(etiqueta: string): Uint8Array {
  const n = new Uint8Array(24);
  n.set(aUtf8(etiqueta).subarray(0, 24));
  return n;
}
const cerrarCaja = (clave: Uint8Array, etiqueta: string, texto: string) => nacl.secretbox(aUtf8(texto), nonceFijo(etiqueta), clave);
function abrirCaja(clave: Uint8Array, etiqueta: string, caja: Uint8Array): string | undefined {
  const x = nacl.secretbox.open(caja, nonceFijo(etiqueta), clave);
  return x ? deUtf8(x) : undefined;
}

// ---- Prueba del código de emparejar ---------------------------------------------------------------------------------
/** Lo que demuestra que se conoce el código sin enviarlo: un hash atado a las tres claves de este intento. */
export function pruebaDelCodigo(codigo: Uint8Array, clavePuente: Uint8Array, efimera: Uint8Array, claveTelefono: Uint8Array): Uint8Array {
  return kdf("codigo", codigo, clavePuente, efimera, claveTelefono);
}

// ---- Mensaje 1 (teléfono → puente) ------------------------------------------------------------------------------------
export type Hola = { readonly t: "hola"; readonly v: number; readonly ep: string; readonly c: string };
type CuerpoHola = { readonly pf: string; readonly nombre: string; readonly aut: string; readonly prueba?: string };

export type EstadoTelefono = { readonly efimera: ParDeClaves; readonly fija: ParDeClaves; readonly clavePuente: Uint8Array; readonly k1: Uint8Array; readonly transcripcion: Uint8Array; readonly ks: Uint8Array };

const transcripcion = (clavePuente: Uint8Array, ep: Uint8Array, pf: Uint8Array) => kdf("transcripcion", clavePuente, ep, pf);

export function crearHola(o: { fija: ParDeClaves; clavePuente: Uint8Array; nombre: string; codigo?: Uint8Array; aleatorio?: (n: number) => Uint8Array }): { mensaje: Hola; estado: EstadoTelefono } {
  const efimera = nuevoPar(o.aleatorio);
  const k1 = dh(o.clavePuente, efimera.secreta);
  const ks = dh(o.clavePuente, o.fija.secreta);
  const th = transcripcion(o.clavePuente, efimera.publica, o.fija.publica);
  const aut = nacl.secretbox(aUtf8("fija"), nonceFijo("hola-aut"), kdf("aut", ks, th));
  const cuerpo: CuerpoHola = {
    pf: aBase64(o.fija.publica), nombre: o.nombre, aut: aBase64(aut),
    ...(o.codigo ? { prueba: aBase64(pruebaDelCodigo(o.codigo, o.clavePuente, efimera.publica, o.fija.publica)) } : {}),
  };
  return {
    mensaje: { t: "hola", v: VERSION_CANAL, ep: aBase64(efimera.publica), c: aBase64(cerrarCaja(k1, "hola", JSON.stringify(cuerpo))) },
    estado: { efimera, fija: o.fija, clavePuente: o.clavePuente, k1, transcripcion: th, ks },
  };
}

export type HolaAbierto = { readonly efimeraTelefono: Uint8Array; readonly clavefijaTelefono: Uint8Array; readonly nombre: string; readonly prueba?: Uint8Array; readonly k1: Uint8Array; readonly transcripcion: Uint8Array; readonly ks: Uint8Array };

/** El puente abre el mensaje 1. Devuelve `undefined` si no descifra, o la prueba de posesión de la clave fija no vale. */
export function abrirHola(m: unknown, puente: ParDeClaves): HolaAbierto | undefined {
  try {
    if (typeof m !== "object" || m === null) return undefined;
    const h = m as Record<string, unknown>;
    if (h.t !== "hola" || h.v !== VERSION_CANAL || typeof h.ep !== "string" || typeof h.c !== "string") return undefined;
    const ep = deBase64(h.ep);
    if (ep.length !== TAM_CLAVE) return undefined;
    const k1 = dh(ep, puente.secreta);
    const texto = abrirCaja(k1, "hola", deBase64(h.c));
    if (texto === undefined) return undefined;
    const c = JSON.parse(texto) as Partial<CuerpoHola>;
    if (typeof c.pf !== "string" || typeof c.nombre !== "string" || typeof c.aut !== "string") return undefined;
    const pf = deBase64(c.pf);
    if (pf.length !== TAM_CLAVE || c.nombre.length > 80) return undefined;
    const ks = dh(pf, puente.secreta);
    const th = transcripcion(puente.publica, ep, pf);
    const marca = nacl.secretbox.open(deBase64(c.aut), nonceFijo("hola-aut"), kdf("aut", ks, th));
    if (!marca || deUtf8(marca) !== "fija") return undefined; // no posee la clave fija que dice tener
    const prueba = typeof c.prueba === "string" ? deBase64(c.prueba) : undefined;
    return { efimeraTelefono: ep, clavefijaTelefono: pf, nombre: c.nombre, ...(prueba ? { prueba } : {}), k1, transcripcion: th, ks };
  } catch { return undefined; }
}

// ---- Mensaje 2 (puente → teléfono) ------------------------------------------------------------------------------------
export type Respuesta = { readonly t: "listo"; readonly c: string };
export type MotivoRechazo = "codigo-caducado" | "codigo-usado" | "codigo-invalido" | "no-emparejado" | "demasiados-intentos";
export type CuerpoRespuesta = { readonly ok: true; readonly eb: string; readonly puente: string } | { readonly ok: false; readonly motivo: MotivoRechazo };

export function crearRespuesta(h: HolaAbierto, cuerpo: CuerpoRespuesta): Respuesta {
  return { t: "listo", c: aBase64(cerrarCaja(h.k1, "listo", JSON.stringify(cuerpo))) };
}

export type SesionCifrada = { readonly envia: Contador; readonly recibe: Contador; readonly nombrePuente: string };
export class Contador {
  private n = 0;
  constructor(private readonly clave: Uint8Array) {}
  private nonce(n: number): Uint8Array {
    const b = new Uint8Array(24);
    let x = n;
    for (let i = 23; i >= 16; i--) { b[i] = x % 256; x = Math.floor(x / 256); }
    return b;
  }
  /** Cifra el siguiente mensaje (el contador sube solo después de cifrar). */
  cifrar(texto: string): string {
    if (this.n >= Number.MAX_SAFE_INTEGER) throw new Error("canal agotado: reconecta");
    const caja = nacl.secretbox(aUtf8(texto), this.nonce(this.n), this.clave);
    this.n++;
    return aBase64(caja);
  }
  /** Abre el siguiente mensaje esperado. Un mensaje repetido, adelantado, perdido o manipulado devuelve `undefined`. */
  abrir(base64: string): string | undefined {
    let caja: Uint8Array;
    try { caja = deBase64(base64); } catch { return undefined; }
    const x = nacl.secretbox.open(caja, this.nonce(this.n), this.clave);
    if (!x) return undefined;
    let texto: string;
    try { texto = deUtf8(x); } catch { return undefined; } // bien cifrado pero no es texto: se trata como mensaje roto, nunca como excepción
    this.n++;
    return texto;
  }
  get contador(): number { return this.n; }
}

function claves(k1: Uint8Array, ks: Uint8Array, ee: Uint8Array, th: Uint8Array, ebPublica: Uint8Array) {
  const base = kdf("sesion", k1, ks, ee, th, ebPublica);
  return { alPuente: kdf("telefono-a-puente", base), alTelefono: kdf("puente-a-telefono", base) };
}

/** El puente: tras abrir el mensaje 1 y aceptar, genera su efímera y las claves de sesión. */
export function aceptar(h: HolaAbierto, nombrePuente: string, aleatorio?: (n: number) => Uint8Array): { respuesta: Respuesta; sesion: { enviar: Contador; recibir: Contador } } {
  const eb = nuevoPar(aleatorio);
  const ee = dh(h.efimeraTelefono, eb.secreta);
  const k = claves(h.k1, h.ks, ee, h.transcripcion, eb.publica);
  return {
    respuesta: crearRespuesta(h, { ok: true, eb: aBase64(eb.publica), puente: nombrePuente }),
    sesion: { enviar: new Contador(k.alTelefono), recibir: new Contador(k.alPuente) },
  };
}

/** El teléfono abre el mensaje 2. */
export function abrirRespuesta(m: unknown, e: EstadoTelefono): { ok: true; sesion: { enviar: Contador; recibir: Contador }; nombrePuente: string } | { ok: false; motivo: MotivoRechazo | "invalida" } {
  try {
    if (typeof m !== "object" || m === null) return { ok: false, motivo: "invalida" };
    const r = m as Record<string, unknown>;
    if (r.t !== "listo" || typeof r.c !== "string") return { ok: false, motivo: "invalida" };
    const texto = abrirCaja(e.k1, "listo", deBase64(r.c)); // solo quien tenga la clave secreta del puente pudo cifrarlo
    if (texto === undefined) return { ok: false, motivo: "invalida" };
    const c = JSON.parse(texto) as { ok?: boolean; eb?: string; puente?: string; motivo?: MotivoRechazo };
    if (c.ok !== true) return { ok: false, motivo: c.motivo ?? "invalida" };
    if (typeof c.eb !== "string" || typeof c.puente !== "string") return { ok: false, motivo: "invalida" };
    const eb = deBase64(c.eb);
    if (eb.length !== TAM_CLAVE) return { ok: false, motivo: "invalida" };
    const ee = dh(eb, e.efimera.secreta);
    const k = claves(e.k1, e.ks, ee, e.transcripcion, eb);
    return { ok: true, nombrePuente: c.puente.slice(0, 80), sesion: { enviar: new Contador(k.alPuente), recibir: new Contador(k.alTelefono) } };
  } catch { return { ok: false, motivo: "invalida" }; }
}

/** Huella corta y estable de una clave pública (para mostrarla y para el anuncio de la red local). */
export function huella(publica: Uint8Array): string {
  return [...nacl.hash(publica).subarray(0, 8)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
export { iguales };
