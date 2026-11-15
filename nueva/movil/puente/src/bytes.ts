// Utilidades de bytes en TypeScript puro (sin Buffer ni nada de Node): las usan el puente y la app del teléfono.
const ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const INVERSO: Record<string, number> = Object.fromEntries([...ABC].map((c, i) => [c, i]));

export function aBase64(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i]! << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    s += ABC[(n >> 18) & 63]! + ABC[(n >> 12) & 63]! + (i + 1 < b.length ? ABC[(n >> 6) & 63]! : "=") + (i + 2 < b.length ? ABC[n & 63]! : "=");
  }
  return s;
}

/** Decodifica base64 estricto (con relleno, sin espacios). Lanza si no es válido. */
export function deBase64(s: string): Uint8Array {
  if (s.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(s)) throw new Error("base64 no válido");
  const relleno = s.endsWith("==") ? 2 : s.endsWith("=") ? 1 : 0;
  const salida = new Uint8Array((s.length / 4) * 3 - relleno);
  let o = 0;
  for (let i = 0; i < s.length; i += 4) {
    const n = (INVERSO[s[i]!]! << 18) | (INVERSO[s[i + 1]!]! << 12) | ((INVERSO[s[i + 2]!] ?? 0) << 6) | (INVERSO[s[i + 3]!] ?? 0);
    if (o < salida.length) salida[o++] = (n >> 16) & 255;
    if (o < salida.length) salida[o++] = (n >> 8) & 255;
    if (o < salida.length) salida[o++] = n & 255;
  }
  return salida;
}

export const aBase64Url = (b: Uint8Array): string => aBase64(b).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export function deBase64Url(s: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error("base64url no válido");
  const t = s.replace(/-/g, "+").replace(/_/g, "/");
  return deBase64(t + "=".repeat((4 - (t.length % 4)) % 4));
}

export function aUtf8(t: string): Uint8Array {
  const s = unescape(encodeURIComponent(t));
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b;
}
export function deUtf8(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 0x2000) s += String.fromCharCode(...b.subarray(i, i + 0x2000));
  return decodeURIComponent(escape(s));
}

export function aHex(b: Uint8Array): string { return [...b].map((x) => x.toString(16).padStart(2, "0")).join(""); }

export function unir(...partes: Uint8Array[]): Uint8Array {
  const salida = new Uint8Array(partes.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of partes) { salida.set(p, o); o += p.length; }
  return salida;
}

/** Comparación en tiempo constante (con la misma longitud). */
export function iguales(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i]! ^ b[i]!;
  return d === 0;
}

/** Bytes aleatorios del sistema (crypto.getRandomValues: Node, navegadores y React Native con polyfill). Nunca cae en algo débil. */
export function bytesAleatorios(n: number): Uint8Array {
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (!c?.getRandomValues) throw new Error("este dispositivo no tiene generador de números aleatorios seguro: instala react-native-get-random-values");
  const b = new Uint8Array(n);
  c.getRandomValues(b);
  return b;
}
