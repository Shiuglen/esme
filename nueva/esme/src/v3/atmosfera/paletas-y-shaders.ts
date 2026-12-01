// Ronda 32 (v3.32.0) — Paletas WCAG AA+, matrices Bayer 8×8 y shaders WebGL2 de los Mundos Mutables (0 imports locales).

export type MundoVisual = "nyx" | "jade" | "prisma" | "marfil" | "atardecer" | "instrumento" | "papel";

export const MUNDOS_VISUALES: readonly MundoVisual[] = ["nyx", "jade", "prisma", "marfil", "atardecer"] as const;

export type Rgb = readonly [number, number, number];

export interface PaletaMundoVisual {
  readonly nombre: string;
  readonly suelo: string;
  readonly rail: string;
  readonly superficie: string;
  readonly superficieAlta: string;
  readonly tinta: string;
  readonly tintaSuave: string;
  readonly tintaTenue: string;
  readonly acento: string;
  readonly sobreAcento: string;
  readonly bordeControl: string;
  readonly exito: string;
  readonly aviso: string;
  readonly alerta: string;
}

/** Paletas hexadecimales exactas de los 5 Mundos Mutables + alias legados (auditadas WCAG AA+). */
export const PALETAS_MUNDOS: Readonly<Record<MundoVisual, PaletaMundoVisual>> = Object.freeze({
  nyx: Object.freeze({
    nombre: "Obsidiana",
    suelo: "#09090B",
    rail: "#0C0C0F",
    superficie: "#121216",
    superficieAlta: "#1A1A20",
    tinta: "#F4F4F6",
    tintaSuave: "#B8B8C2",
    tintaTenue: "#8F8F9C",
    acento: "#93C5FD",
    sobreAcento: "#09090B",
    bordeControl: "#6E6E7C",
    exito: "#34D399",
    aviso: "#FBBF24",
    alerta: "#FB7185",
  }),
  jade: Object.freeze({
    nombre: "Estanque Jade",
    suelo: "#051413",
    rail: "#081C1A",
    superficie: "#0D2623",
    superficieAlta: "#143531",
    tinta: "#ECFDF7",
    tintaSuave: "#AEE2D3",
    tintaTenue: "#7DB6A7",
    acento: "#2ED8A3",
    sobreAcento: "#051413",
    bordeControl: "#569C8E",
    exito: "#4ADE80",
    aviso: "#FACC15",
    alerta: "#F87171",
  }),
  prisma: Object.freeze({
    nombre: "Prisma Obsidiana",
    suelo: "#08090E",
    rail: "#0D0F17",
    superficie: "#131622",
    superficieAlta: "#1B2030",
    tinta: "#F5F7FF",
    tintaSuave: "#B9C0D4",
    tintaTenue: "#8D95AE",
    acento: "#38BDF8",
    sobreAcento: "#08090E",
    bordeControl: "#6D7B9B",
    exito: "#34D399",
    aviso: "#F59E0B",
    alerta: "#F43F5E",
  }),
  marfil: Object.freeze({
    nombre: "Galería Marfil",
    suelo: "#F6F6F2",
    rail: "#EEEFE9",
    superficie: "#FFFFFF",
    superficieAlta: "#E5E7DF",
    tinta: "#111827",
    tintaSuave: "#374151",
    tintaTenue: "#5B6472",
    acento: "#2553E8",
    sobreAcento: "#FFFFFF",
    bordeControl: "#6A7484",
    exito: "#0F766E",
    aviso: "#A16207",
    alerta: "#BE123C",
  }),
  atardecer: Object.freeze({
    nombre: "Atardecer Clásico",
    suelo: "#120F0D",
    rail: "#161311",
    superficie: "#1D1815",
    superficieAlta: "#26201B",
    tinta: "#F6F1EA",
    tintaSuave: "#C9BEB2",
    tintaTenue: "#A6988B",
    acento: "#F07336",
    sobreAcento: "#120F0D",
    bordeControl: "#786B5F",
    exito: "#5BC98F",
    aviso: "#F2B449",
    alerta: "#F47B6A",
  }),
  instrumento: Object.freeze({
    nombre: "Instrumento",
    suelo: "#08090E",
    rail: "#0D0F17",
    superficie: "#131622",
    superficieAlta: "#1B2030",
    tinta: "#F5F7FF",
    tintaSuave: "#B9C0D4",
    tintaTenue: "#8D95AE",
    acento: "#38BDF8",
    sobreAcento: "#08090E",
    bordeControl: "#6D7B9B",
    exito: "#34D399",
    aviso: "#F59E0B",
    alerta: "#F43F5E",
  }),
  papel: Object.freeze({
    nombre: "Papel",
    suelo: "#F6F6F2",
    rail: "#EEEFE9",
    superficie: "#FFFFFF",
    superficieAlta: "#E5E7DF",
    tinta: "#111827",
    tintaSuave: "#374151",
    tintaTenue: "#5B6472",
    acento: "#2553E8",
    sobreAcento: "#FFFFFF",
    bordeControl: "#6A7484",
    exito: "#0F766E",
    aviso: "#A16207",
    alerta: "#BE123C",
  }),
});

export const VERTEX_SHADER_GL2 = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

export const FRAGMENT_SHADER_ATARDECER_GL2 = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 outColor;
uniform vec2 u_res;
uniform float u_fase;

float bayer8(ivec2 p) {
  int x = p.x & 7;
  int y = p.y & 7;
  int m = 0;
  int xc = x ^ y;
  m = (m << 1) | ((y >> 2) & 1);
  m = (m << 1) | ((xc >> 2) & 1);
  m = (m << 1) | ((y >> 1) & 1);
  m = (m << 1) | ((xc >> 1) & 1);
  m = (m << 1) | (y & 1);
  m = (m << 1) | (xc & 1);
  return (float(m) + 0.5) / 64.0 - 0.5;
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float ruido(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  float norm = 0.0;
  for (int i = 0; i < 4; i++) {
    v += a * ruido(p);
    norm += a;
    p *= 2.03;
    a *= 0.5;
  }
  return v / norm;
}

vec3 paleta(int idx) {
  if (idx <= 0) return vec3(12.0, 10.0, 12.0) / 255.0;
  if (idx == 1) return vec3(22.0, 18.0, 22.0) / 255.0;
  if (idx == 2) return vec3(35.0, 29.0, 34.0) / 255.0;
  if (idx == 3) return vec3(54.0, 44.0, 47.0) / 255.0;
  if (idx == 4) return vec3(78.0, 52.0, 46.0) / 255.0;
  if (idx == 5) return vec3(112.0, 46.0, 25.0) / 255.0;
  if (idx == 6) return vec3(154.0, 58.0, 22.0) / 255.0;
  if (idx == 7) return vec3(196.0, 86.0, 29.0) / 255.0;
  if (idx == 8) return vec3(226.0, 130.0, 48.0) / 255.0;
  if (idx == 9) return vec3(241.0, 174.0, 86.0) / 255.0;
  return vec3(249.0, 212.0, 146.0) / 255.0;
}

void main() {
  vec2 uv = vec2(v_uv.x, 1.0 - v_uv.y);
  float aspecto = u_res.x / max(1.0, u_res.y);
  bool esVertical = aspecto < 0.85;
  vec2 sol = esVertical ? vec2(0.84, 0.11) : vec2(0.83, 0.16);
  float distSol = length(vec2((uv.x - sol.x) * clamp(aspecto, 0.72, 1.5), uv.y - sol.y));

  float crestaLejana = 0.565 + 0.032 * sin(uv.x * 4.8 + 0.7) + 0.015 * sin(uv.x * 11.2 - 0.4) + (fbm(vec2(uv.x * 6.0, 2.1)) - 0.5) * 0.05;
  float crestaMedia = 0.615 + 0.028 * sin(uv.x * 7.2 - 1.1) + (fbm(vec2(uv.x * 9.5, 5.4)) - 0.5) * 0.045;
  float ladIzq = uv.x < 0.35 ? pow(1.0 - uv.x / 0.35, 1.8) * 0.22 : 0.0;
  float ladDer = uv.x > 0.84 ? pow((uv.x - 0.84) / 0.16, 1.65) * 0.20 : 0.0;
  float horizonte = crestaLejana - ladIzq - ladDer;

  float tono = 0.0;
  if (uv.y < horizonte) {
    float cenit = clamp(1.0 - uv.y / max(0.25, horizonte), 0.0, 1.0);
    float gradSol = clamp(1.0 - distSol * 1.15, 0.0, 1.0);
    float luzHorizonte = exp(-pow((uv.y - (horizonte - 0.04)) / 0.14, 2.0)) * (0.45 + 0.55 * uv.x);
    vec2 esc = esVertical ? vec2(2.2, 7.6) : vec2(3.6, 7.2);
    float cirros = fbm(vec2(uv.x * esc.x * 1.6 + u_fase * 0.09, uv.y * esc.y * 1.4 - u_fase * 0.015));
    float nubeEstrato = fbm(vec2(uv.x * esc.x + u_fase * 0.14, uv.y * esc.y - u_fase * 0.025));
    float dens = clamp((nubeEstrato * 0.72 + cirros * 0.28 - 0.36) * 2.25, 0.0, 1.0);
    float base = 1.4 + (1.0 - cenit) * 2.8 + gradSol * 3.4 + luzHorizonte * 2.1;
    float bordeOro = clamp(sin(dens * 3.14159) * (0.45 + gradSol * 0.9 + luzHorizonte * 0.5), 0.0, 1.0);
    float cuerpoOscuro = pow(dens, 1.4) * (2.6 + cenit * 1.8);
    tono = base - cuerpoOscuro + bordeOro * 1.75;
    if (distSol < 0.20) {
      float corona = pow(1.0 - distSol / 0.20, 2.1) * 2.1;
      tono += corona;
    }
    tono = min(9.8, tono);
  } else {
    float prof = clamp((uv.y - horizonte) / max(0.15, 1.0 - horizonte), 0.0, 1.0);
    float centroRio = 0.64 + 0.11 * sin(prof * 4.2 + 0.7) - prof * 0.09;
    float anchoRio = (esVertical ? 0.105 : 0.068) + prof * (esVertical ? 0.21 : 0.175);
    float distRio = abs(uv.x - centroRio) / anchoRio + (fbm(uv * vec2(8.5, 11.0)) - 0.5) * 0.34;
    float factorAgua = clamp((1.0 - distRio) / 0.28, 0.0, 1.0) * clamp(prof / 0.07, 0.0, 1.0);
    float relieve = fbm(uv * 15.0);
    float capaCordillera = uv.y < crestaMedia ? 1.85 + relieve * 1.05 : 0.35 + relieve * 1.15;
    float onda = sin(uv.y * 92.0 + ruido(uv * vec2(12.0, 24.0)) * 4.8 + u_fase * 0.9) * 0.5 + 0.5;
    float destello = pow(clamp(1.0 - max(0.0, distRio) * 0.9, 0.0, 1.0), 1.6);
    float tonoAgua = min(9.4, 3.8 + destello * 4.3 + onda * 1.05);
    tono = mix(capaCordillera, tonoAgua, factorAgua);
  }

  float pesoX = esVertical ? 1.0 : exp(-pow((uv.x - 0.5) / 0.56, 2.0));
  float bandaLectura = exp(-pow((uv.y - 0.455) / 0.17, 2.0)) * pesoX;
  float vineteado = clamp((length(uv - vec2(0.54, 0.44)) - 0.56) * 1.5, 0.0, 1.0) * 1.55;
  float tonoFinal = tono - bandaLectura * 2.2 - vineteado;
  float techo = 10.0 - bandaLectura * 5.65;
  if (tonoFinal > techo) tonoFinal = techo + (tonoFinal - techo) * 0.08;

  float u = bayer8(ivec2(gl_FragCoord.xy));
  int idx = int(clamp(floor(clamp(tonoFinal / 10.0, 0.0, 1.0) * 10.0 + u * 0.88 + 0.5), 0.0, 10.0));
  outColor = vec4(paleta(idx), 1.0);
}`;

// Matriz ordenada de Bayer 8×8 estándar (valores 0..63) para tramado pictórico de alta artesanía
export const BAYER_8X8: readonly (readonly number[])[] = [
  [0, 32, 8, 40, 2, 34, 10, 42],
  [48, 16, 56, 24, 50, 18, 58, 26],
  [12, 44, 4, 36, 14, 46, 6, 38],
  [60, 28, 52, 20, 62, 30, 54, 22],
  [3, 35, 11, 43, 1, 33, 9, 41],
  [51, 19, 59, 27, 49, 17, 57, 25],
  [15, 47, 7, 39, 13, 45, 5, 37],
  [63, 31, 55, 23, 61, 29, 53, 21],
];

export const PALETA_ATARDECER: readonly Rgb[] = [
  [12, 10, 12],
  [22, 18, 22],
  [35, 29, 34],
  [54, 44, 47],
  [78, 52, 46],
  [112, 46, 25],
  [154, 58, 22],
  [196, 86, 29],
  [226, 130, 48],
  [241, 174, 86],
  [249, 212, 146],
];

export const PALETA_PAPEL: readonly Rgb[] = [
  [235, 229, 217],
  [241, 236, 226],
  [246, 242, 234],
  [250, 247, 240],
];

export const PALETA_NYX: readonly Rgb[] = [
  [5, 8, 20],
  [8, 13, 32],
  [12, 20, 48],
  [18, 30, 72],
  [28, 45, 108],
  [44, 66, 152],
  [68, 92, 198],
  [96, 118, 238],
  [136, 138, 250],
  [178, 168, 255],
  [230, 236, 255],
];

export const PALETA_JADE: readonly Rgb[] = [
  [4, 18, 17],
  [6, 26, 24],
  [9, 38, 35],
  [13, 54, 48],
  [18, 74, 64],
  [25, 102, 86],
  [36, 140, 114],
  [46, 186, 146],
  [64, 218, 170],
  [126, 240, 206],
];

/**
 * Calcula las dimensiones internas del canvas preservando exactamente la relación de aspecto real (`w/h`)
 * con celdas Bayer cuadradas de precisión fina (~2–3px CSS en ambos ejes tanto en 1440×900 como en 390×844).
 */
export function calcularDimensionesTrama(w: number, h: number): { readonly cw: number; readonly ch: number } {
  const ancho = Number.isFinite(w) && w > 0 ? w : 1200;
  const alto = Number.isFinite(h) && h > 0 ? h : 800;
  const ladoMax = Math.max(ancho, alto);
  const tamanoCelda = Math.max(2, Math.ceil(ladoMax / 440));
  const cw = Math.max(64, Math.round(ancho / tamanoCelda));
  const ch = Math.max(64, Math.round(alto / tamanoCelda));
  return { cw, ch };
}

export function normalizarMundo(mundo: MundoVisual): MundoVisual {
  if (mundo === "instrumento") return "prisma";
  if (mundo === "papel") return "marfil";
  return Object.prototype.hasOwnProperty.call(PALETAS_MUNDOS, mundo) ? mundo : "nyx";
}
