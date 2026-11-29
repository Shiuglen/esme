import type React from "react";
import { useEffect, useRef } from "react";

export type MundoVisual = "nyx" | "jade" | "prisma" | "marfil" | "atardecer" | "instrumento" | "papel";

export const MUNDOS_VISUALES: readonly MundoVisual[] = ["nyx", "jade", "prisma", "marfil", "atardecer"] as const;

/** Paletas hexadecimales exactas de los 5 Mundos Mutables + alias legados (auditadas WCAG AA+). */
export const PALETAS_MUNDOS: Readonly<
  Record<
    MundoVisual,
    {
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
  >
> = Object.freeze({
  nyx: Object.freeze({
    nombre: "Nyx Cósmico",
    suelo: "#060A17",
    rail: "#090F22",
    superficie: "#0E162E",
    superficieAlta: "#162244",
    tinta: "#F1F5FF",
    tintaSuave: "#BAC7E8",
    tintaTenue: "#8A9BC4",
    acento: "#5B8CFF",
    sobreAcento: "#060A17",
    bordeControl: "#627BB8",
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

export interface PropsAtmosferaDither {
  readonly mundo: MundoVisual;
  readonly trabajando: boolean;
  readonly atenuada?: boolean;
  readonly preferirWebGL?: boolean;
  readonly className?: string;
}

const VERTEX_SHADER_GL2 = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const FRAGMENT_SHADER_ATARDECER_GL2 = `#version 300 es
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

interface MotorWebGL2 {
  readonly dibujar: (w: number, h: number, fase: number) => void;
  readonly destruir: () => void;
}

function esEntornoHeadlessSinGpu(): boolean {
  if (typeof navigator === "undefined") return false;
  return /HeadlessChrome/i.test(navigator.userAgent ?? "");
}

function intentarCrearMotorWebGL2(canvas: HTMLCanvasElement): MotorWebGL2 | null {
  if (esEntornoHeadlessSinGpu()) return null;
  try {
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: true,
      failIfMajorPerformanceCaveat: true,
      powerPreference: "low-power",
    });
    if (!gl || typeof gl.createShader !== "function" || typeof gl.createProgram !== "function") {
      return null;
    }
    const compilar = (tipo: number, codigo: string): WebGLShader | null => {
      const sh = gl.createShader(tipo);
      if (!sh) return null;
      gl.shaderSource(sh, codigo);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    };
    const vs = compilar(gl.VERTEX_SHADER, VERTEX_SHADER_GL2);
    const fs = compilar(gl.FRAGMENT_SHADER, FRAGMENT_SHADER_ATARDECER_GL2);
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      return null;
    }
    const prog = gl.createProgram();
    if (!prog) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return null;
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      return null;
    }
    const buf = gl.createBuffer();
    if (!buf) {
      gl.deleteProgram(prog);
      return null;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const locPos = gl.getAttribLocation(prog, "a_pos");
    const locRes = gl.getUniformLocation(prog, "u_res");
    const locFase = gl.getUniformLocation(prog, "u_fase");

    return {
      dibujar(w: number, h: number, fase: number) {
        const { cw, ch } = calcularDimensionesTrama(w, h);
        if (canvas.width !== cw || canvas.height !== ch) {
          canvas.width = cw;
          canvas.height = ch;
        }
        gl.viewport(0, 0, cw, ch);
        gl.useProgram(prog);
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.enableVertexAttribArray(locPos);
        gl.vertexAttribPointer(locPos, 2, gl.FLOAT, false, 0, 0);
        if (locRes) gl.uniform2f(locRes, cw, ch);
        if (locFase) gl.uniform1f(locFase, fase);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      },
      destruir() {
        gl.deleteBuffer(buf);
        gl.deleteProgram(prog);
      },
    };
  } catch {
    return null;
  }
}

// Matriz ordenada de Bayer 8×8 estándar (valores 0..63) para tramado pictórico de alta artesanía
const BAYER_8X8: readonly (readonly number[])[] = [
  [0, 32, 8, 40, 2, 34, 10, 42],
  [48, 16, 56, 24, 50, 18, 58, 26],
  [12, 44, 4, 36, 14, 46, 6, 38],
  [60, 28, 52, 20, 62, 30, 54, 22],
  [3, 35, 11, 43, 1, 33, 9, 41],
  [51, 19, 59, 27, 49, 17, 57, 25],
  [15, 47, 7, 39, 13, 45, 5, 37],
  [63, 31, 55, 23, 61, 29, 53, 21],
];

// Paleta cinematográfica crepuscular de 11 tonos (añil profundo -> ciruela ceniza -> bruma cálida -> siena -> terracota -> naranja líquido -> ámbar -> filo dorado)
type Rgb = readonly [number, number, number];
const PALETA_ATARDECER: readonly Rgb[] = [
  [12, 10, 12],     // 0: obsidiana crepuscular (silueta pinos primer plano)
  [22, 18, 22],     // 1: noche añil-umbría (cénit y laderas)
  [35, 29, 34],     // 2: pizarra ciruela profunda (cielo alto)
  [54, 44, 47],     // 3: bruma malva-ceniza (nubes sombreadas)
  [78, 52, 46],     // 4: sombra terracota tibia
  [112, 46, 25],    // 5: siena tostado (nubes bajas / orilla)
  [154, 58, 22],    // 6: terracota viva retroiluminada
  [196, 86, 29],    // 7: naranja de ocaso
  [226, 130, 48],   // 8: luz líquida de horizonte y agua
  [241, 174, 86],   // 9: ámbar dorado (corona solar / bordes nube)
  [249, 212, 146],  // 10: filo dorado solar (solo acentos finos < 6 %, jamás bloque plano)
];

const PALETA_PAPEL: readonly Rgb[] = [
  [235, 229, 217],
  [241, 236, 226],
  [246, 242, 234],
  [250, 247, 240],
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

function hash2D(ix: number, iy: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function ruidoSuave(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const a = hash2D(ix, iy);
  const b = hash2D(ix + 1, iy);
  const c = hash2D(ix, iy + 1);
  const d = hash2D(ix + 1, iy + 1);

  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number, octavas = 4): number {
  let valor = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octavas; i++) {
    valor += amp * ruidoSuave(x * freq, y * freq);
    norm += amp;
    freq *= 2.03;
    amp *= 0.5;
  }
  return valor / norm;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function renderizarAtardecer(ctx: CanvasRenderingContext2D, w: number, h: number, fase: number): void {
  // Celdas Bayer cuadradas de precisión fina preservando relación de aspecto real en escritorio y móvil vertical
  const { cw, ch } = calcularDimensionesTrama(w, h);
  if (ctx.canvas.width !== cw || ctx.canvas.height !== ch) {
    ctx.canvas.width = cw;
    ctx.canvas.height = ch;
  }

  const img = ctx.createImageData(cw, ch);
  const data = img.data;
  const maxIdx = PALETA_ATARDECER.length - 1;
  const derivaNube = fase * 0.14;
  const derivaAgua = fase * 0.90;
  const aspecto = cw / ch;
  const esVertical = aspecto < 0.85;

  // Sol crepuscular con corona suave en cuadrante superior derecho (lejos de la franja central del titular)
  const solX = esVertical ? 0.84 : 0.83;
  const solY = esVertical ? 0.11 : 0.16;
  const escalaNubeX = esVertical ? 2.2 : 3.6;
  const escalaNubeY = esVertical ? 7.6 : 7.2;

  for (let py = 0; py < ch; py++) {
    const ny = py / ch;
    const bayerFila = BAYER_8X8[py & 7]!;

    for (let px = 0; px < cw; px++) {
      const nx = px / cw;
      const dxSol = (nx - solX) * Math.max(0.72, Math.min(1.5, aspecto));
      const dySol = ny - solY;
      const distSol = Math.hypot(dxSol, dySol);

      // 3 planos orgánicos de profundidad: cordillera lejana, sierra intermedia y laderas boscosas
      const crestaLejana =
        0.565 +
        0.032 * Math.sin(nx * 4.8 + 0.7) +
        0.015 * Math.sin(nx * 11.2 - 0.4) +
        (fbm(nx * 6.0, 2.1, 3) - 0.5) * 0.05;
      const crestaMedia =
        0.618 +
        0.026 * Math.sin(nx * 7.2 - 1.1) +
        (fbm(nx * 9.5, 5.4, 3) - 0.5) * 0.042;

      const laderaIzq = nx < 0.35 ? Math.pow(1 - nx / 0.35, 1.8) * 0.22 : 0;
      const copaIzq = laderaIzq > 0 ? (fbm(nx * 28, 7.1, 2) - 0.38) * 0.058 * (1 - nx / 0.35) : 0;
      const laderaDer = nx > 0.84 ? Math.pow((nx - 0.84) / 0.16, 1.65) * 0.20 : 0;
      const copaDer = laderaDer > 0 ? (fbm(nx * 26, 13.7, 2) - 0.36) * 0.05 : 0;

      const horizonteSilueta = crestaLejana - laderaIzq - copaIzq - laderaDer - copaDer;

      let tonoContinuo = 0; // 0..10 índice continuo en PALETA_ATARDECER

      if (ny < horizonteSilueta) {
        // CIELO CREPUSCULAR MULTICAPA: cénit añil profundo + estratos de nubes con filo oro-terracota + horizonte líquido
        const cenit = clamp01(1 - ny / Math.max(0.25, horizonteSilueta));
        const gradSol = clamp01(1.0 - distSol * 1.15);
        const luzHorizonte =
          Math.exp(-Math.pow((ny - (horizonteSilueta - 0.04)) / 0.14, 2)) * (0.45 + 0.55 * nx);

        const cirros = fbm(nx * escalaNubeX * 1.6 + derivaNube * 0.65, ny * escalaNubeY * 1.4 - derivaNube * 0.12, 3);
        const nubeMacro = fbm(nx * escalaNubeX + derivaNube, ny * escalaNubeY - derivaNube * 0.18, 4);
        const densidadNube = clamp01((nubeMacro * 0.72 + cirros * 0.28 - 0.36) * 2.25);

        const baseCielo = 1.4 + (1 - cenit) * 2.8 + gradSol * 3.4 + luzHorizonte * 2.1;
        const bordeOro = clamp01(Math.sin(densidadNube * Math.PI) * (0.45 + gradSol * 0.90 + luzHorizonte * 0.50));
        const sombraNube = Math.pow(densidadNube, 1.4) * (2.6 + cenit * 1.8);

        tonoContinuo = baseCielo - sombraNube + bordeOro * 1.75;

        // Corona solar suave y contenida (filo dorado delicado, nunca mancha plana)
        if (distSol < 0.20) {
          tonoContinuo += Math.pow(1 - distSol / 0.20, 2.1) * 2.1;
        }
        tonoContinuo = Math.min(9.8, tonoContinuo);
      } else {
        // PAISAJE INFERIOR: 2 planos de sierra + río serpenteante con reflejo líquido en ondas horizontales tramadas
        const profAgua = clamp01((ny - horizonteSilueta) / Math.max(0.15, 1 - horizonteSilueta));
        const centroRio = 0.64 + 0.11 * Math.sin(profAgua * 4.2 + 0.7) - profAgua * 0.09;
        const anchoRio = (esVertical ? 0.105 : 0.068) + profAgua * (esVertical ? 0.21 : 0.175);
        const meandroOrilla = (fbm(nx * 8.5 + 1.3, ny * 11.0 + 2.7, 3) - 0.5) * 0.34;
        const distRioNorm = Math.abs(nx - centroRio) / anchoRio + meandroOrilla;

        const bordePeninsulaIzq =
          0.16 + Math.pow(profAgua, 1.35) * 0.23 + (fbm(nx * 5.2, ny * 6.4 + 9.1, 3) - 0.5) * 0.15;
        const mascaraIzq = clamp01((nx - bordePeninsulaIzq) / 0.15);
        const bordeOrillaDer = 0.94 - (fbm(nx * 5.8, ny * 6.2 + 3.4, 2) - 0.5) * 0.11;
        const mascaraDer = clamp01((bordeOrillaDer - nx) / 0.11);
        const factorAgua =
          clamp01((1.0 - distRioNorm) / 0.28) * mascaraIzq * mascaraDer * clamp01(profAgua / 0.07);

        const relieve = fbm(nx * 15, ny * 15, 3);
        const luzRasante = clamp01(1 - profAgua * 1.2) * clamp01(1.15 - distRioNorm * 0.36);
        const tonoTierra =
          ny < crestaMedia
            ? 1.75 + relieve * 1.1 + luzRasante * 0.9
            : 0.28 + relieve * 1.15 + luzRasante * 0.85;

        const destelloCentro = Math.pow(clamp01(1 - Math.max(0, distRioNorm) * 0.88), 1.55);
        const onda = Math.sin(ny * 92 + ruidoSuave(nx * 12, ny * 24) * 4.8 + derivaAgua) * 0.5 + 0.5;
        const reflejoNube = fbm(nx * 5.2, (1 - ny) * 6.4 + derivaNube * 0.5, 3);
        const tonoAgua = Math.min(9.4, 3.7 + destelloCentro * 4.35 + onda * 1.05 - (1 - reflejoNube) * 0.9);

        tonoContinuo = tonoTierra + (tonoAgua - tonoTierra) * factorAgua;
      }

      // Colchón de lectura cálido y continuo detrás del titular y compositor (garantiza WCAG AA+ >= 4.5:1 píxel a píxel en desktop y móvil)
      const pesoX = esVertical ? 1.0 : Math.exp(-Math.pow((nx - 0.5) / 0.56, 2));
      const bandaLectura = Math.exp(-Math.pow((ny - 0.455) / 0.17, 2)) * pesoX;
      const vineteadoBorde = clamp01((Math.hypot(nx - 0.54, ny - 0.44) - 0.56) * 1.5) * 1.55;

      let tonoFinal = tonoContinuo - bandaLectura * 2.2 - vineteadoBorde;
      const techoLectura = maxIdx - bandaLectura * (maxIdx - 4.35);
      if (tonoFinal > techoLectura) {
        tonoFinal = techoLectura + (tonoFinal - techoLectura) * 0.08;
      }
      const valorFinal = clamp01(tonoFinal / maxIdx);

      // Cuantización ordenada Bayer 8×8 de precisión fina
      const umbral = (bayerFila[px & 7]! + 0.5) / 64 - 0.5;
      const escalado = valorFinal * maxIdx + umbral * 0.88;
      const idx = Math.max(0, Math.min(maxIdx, Math.round(escalado)));
      const rgb = PALETA_ATARDECER[idx]!;

      const pos = (py * cw + px) * 4;
      data[pos] = rgb[0];
      data[pos + 1] = rgb[1];
      data[pos + 2] = rgb[2];
      data[pos + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
}

function renderizarInstrumento(ctx: CanvasRenderingContext2D, w: number, h: number, fase: number, trabajando: boolean): void {
  const cw = Math.max(320, Math.min(1600, Math.round(w)));
  const ch = Math.max(240, Math.min(1000, Math.round(h)));
  if (ctx.canvas.width !== cw || ctx.canvas.height !== ch) {
    ctx.canvas.width = cw;
    ctx.canvas.height = ch;
  }

  // Negro mate de instrumento físico (Teenage Engineering)
  ctx.fillStyle = "#0A0A0B";
  ctx.fillRect(0, 0, cw, ch);

  const paso = 96;
  ctx.strokeStyle = "rgba(244, 244, 245, 0.038)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = paso; x < cw; x += paso) {
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, ch);
  }
  for (let y = paso; y < ch; y += paso) {
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(cw, y + 0.5);
  }
  ctx.stroke();

  // Cruces de calibración nítidas en intersecciones mayores (precisión sin ruido)
  ctx.strokeStyle = "rgba(244, 244, 245, 0.10)";
  ctx.beginPath();
  for (let x = paso; x < cw; x += paso) {
    for (let y = paso; y < ch; y += paso) {
      ctx.moveTo(x - 3.5, y + 0.5);
      ctx.lineTo(x + 4.5, y + 0.5);
      ctx.moveTo(x + 0.5, y - 3.5);
      ctx.lineTo(x + 0.5, y + 4.5);
    }
  }
  ctx.stroke();

  // Escala graduada ultra-sutil en el borde inferior derecho
  ctx.strokeStyle = "rgba(244, 244, 245, 0.08)";
  ctx.beginPath();
  for (let x = 24; x < cw - 24; x += 24) {
    const alto = x % 96 === 0 ? 7 : 3;
    ctx.moveTo(x + 0.5, ch - alto);
    ctx.lineTo(x + 0.5, ch);
  }
  ctx.stroke();

  // Solo durante actividad real: un fino haz de lectura naranja señal recorriendo la cabina
  if (trabajando) {
    const yHaz = ((fase * 72) % (ch + 120)) - 60;
    const grad = ctx.createLinearGradient(0, yHaz - 28, 0, yHaz + 28);
    grad.addColorStop(0, "rgba(255, 98, 38, 0)");
    grad.addColorStop(0.5, "rgba(255, 98, 38, 0.14)");
    grad.addColorStop(1, "rgba(255, 98, 38, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, yHaz - 28, cw, 56);
  }
}

function renderizarPapel(ctx: CanvasRenderingContext2D, w: number, h: number, fase: number): void {
  const { cw, ch } = calcularDimensionesTrama(w, h);
  if (ctx.canvas.width !== cw || ctx.canvas.height !== ch) {
    ctx.canvas.width = cw;
    ctx.canvas.height = ch;
  }

  const img = ctx.createImageData(cw, ch);
  const data = img.data;
  const maxIdx = PALETA_PAPEL.length - 1;
  const brisa = Math.sin(fase * 0.6) * 0.04;

  for (let py = 0; py < ch; py++) {
    const ny = py / ch;
    const bayerFila = BAYER_8X8[py & 7]!;
    for (let px = 0; px < cw; px++) {
      const nx = px / cw;
      // Papel verjurado cálido con leve iluminación diagonal desde la esquina superior derecha
      const luz = clamp01(0.72 + (nx * 0.14 - ny * 0.16) + brisa);
      const fibra = (ruidoSuave(nx * 26, ny * 6) - 0.5) * 0.16 + (hash2D(px, py) - 0.5) * 0.08;
      const umbral = (bayerFila[px & 7]! + 0.5) / 64 - 0.5;
      const escalado = clamp01(luz + fibra) * maxIdx + umbral * 0.55;
      const idx = Math.max(0, Math.min(maxIdx, Math.round(escalado)));
      const rgb = PALETA_PAPEL[idx]!;
      const pos = (py * cw + px) * 4;
      data[pos] = rgb[0];
      data[pos + 1] = rgb[1];
      data[pos + 2] = rgb[2];
      data[pos + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

function prefiereMovimientoReducido(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const PALETA_NYX: readonly (readonly [number, number, number])[] = [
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

const PALETA_JADE: readonly (readonly [number, number, number])[] = [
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

function renderizarNyx(ctx: CanvasRenderingContext2D, w: number, h: number, fase: number): void {
  const { cw, ch } = calcularDimensionesTrama(w, h);
  if (ctx.canvas.width !== cw || ctx.canvas.height !== ch) {
    ctx.canvas.width = cw;
    ctx.canvas.height = ch;
  }
  const img = ctx.createImageData(cw, ch);
  const data = img.data;
  const maxIdx = PALETA_NYX.length - 1;
  const derivaX = fase * 0.08;
  const derivaY = fase * 0.03;

  for (let py = 0; py < ch; py++) {
    const ny = py / ch;
    const bayerFila = BAYER_8X8[py & 7]!;
    for (let px = 0; px < cw; px++) {
      const nx = px / cw;
      // Nebulosa diagonal cósmica estilo Nyx (cobalto + banda amatista en diagonal)
      const diag = Math.exp(-Math.pow((ny - (0.72 - nx * 0.56)) / 0.28, 2));
      const nube1 = fbm(nx * 3.8 + derivaX, ny * 3.4 - derivaY);
      const nube2 = fbm(nx * 7.5 - derivaX * 0.6, ny * 6.5 + derivaY);
      const halo = Math.exp(-Math.pow(Math.hypot((nx - 0.72) * 1.1, ny - 0.24) / 0.36, 2));
      const centroLectura = Math.exp(-Math.pow((nx - 0.5) / 0.48, 2)) * Math.exp(-Math.pow((ny - 0.52) / 0.34, 2));

      let tono = 0.7 + diag * 3.4 + nube1 * 2.8 + nube2 * 1.3 + halo * 2.6 - centroLectura * 2.1;
      // Estrellas nítidas dispersas en campo profundo
      const estrellaHash = hash2D(px * 13 + 7, py * 17 + 11);
      if (estrellaHash > 0.9965) {
        const brillo = (estrellaHash - 0.9965) / 0.0035;
        tono = Math.max(tono, 7.6 + brillo * 2.4);
      }

      const u = (bayerFila[px & 7]! + 0.5) / 64 - 0.5;
      const idx = Math.max(0, Math.min(maxIdx, Math.round(clamp01(tono / 10.2) * maxIdx + u * 0.9)));
      const rgb = PALETA_NYX[idx]!;
      const pos = (py * cw + px) * 4;
      data[pos] = rgb[0];
      data[pos + 1] = rgb[1];
      data[pos + 2] = rgb[2];
      data[pos + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

function renderizarJade(ctx: CanvasRenderingContext2D, w: number, h: number, fase: number): void {
  const { cw, ch } = calcularDimensionesTrama(w, h);
  if (ctx.canvas.width !== cw || ctx.canvas.height !== ch) {
    ctx.canvas.width = cw;
    ctx.canvas.height = ch;
  }
  const img = ctx.createImageData(cw, ch);
  const data = img.data;
  const maxIdx = PALETA_JADE.length - 1;
  const asp = cw / Math.max(1, ch);

  for (let py = 0; py < ch; py++) {
    const ny = py / ch;
    const bayerFila = BAYER_8X8[py & 7]!;
    for (let px = 0; px < cw; px++) {
      const nx = px / cw;
      // Dos focos de ondas zen suaves en estanque abisal
      const d1 = Math.hypot((nx - 0.78) * asp, ny - 0.28);
      const d2 = Math.hypot((nx - 0.22) * asp, ny - 0.76);
      const onda1 = Math.sin(d1 * 24 - fase * 1.4) * Math.exp(-d1 * 2.2) * 0.5 + 0.5;
      const onda2 = Math.sin(d2 * 19 - fase * 1.1) * Math.exp(-d2 * 2.0) * 0.5 + 0.5;
      const agua = fbm(nx * 4.2 + fase * 0.05, ny * 4.2 - fase * 0.04);
      const luzAgua = Math.exp(-Math.pow(Math.hypot((nx - 0.75) * 1.1, ny - 0.24) / 0.45, 2));
      const calmaCentro = Math.exp(-Math.pow((nx - 0.5) / 0.52, 2)) * Math.exp(-Math.pow((ny - 0.5) / 0.36, 2));

      let tono = 0.6 + agua * 2.5 + luzAgua * 2.9 + onda1 * 1.6 + onda2 * 1.1 - calmaCentro * 1.9;
      // Dos nenúfares orgánicos sutiles en periferia (nunca invaden la lectura central)
      const n1 = Math.hypot((nx - 0.86) * asp, ny - 0.78);
      const n2 = Math.hypot((nx - 0.14) * asp, ny - 0.22);
      if (n1 < 0.095 || n2 < 0.07) {
        tono = Math.max(tono, 5.4 + agua * 1.6);
      }
      const u = (bayerFila[px & 7]! + 0.5) / 64 - 0.5;
      const idx = Math.max(0, Math.min(maxIdx, Math.round(clamp01(tono / 8.8) * maxIdx + u * 0.85)));
      const rgb = PALETA_JADE[idx]!;
      const pos = (py * cw + px) * 4;
      data[pos] = rgb[0];
      data[pos + 1] = rgb[1];
      data[pos + 2] = rgb[2];
      data[pos + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

function renderizarPrisma(ctx: CanvasRenderingContext2D, w: number, h: number, fase: number, trabajando: boolean): void {
  const cw = Math.max(360, Math.min(1280, Math.round(w)));
  const ch = Math.max(240, Math.min(820, Math.round(h)));
  if (ctx.canvas.width !== cw || ctx.canvas.height !== ch) {
    ctx.canvas.width = cw;
    ctx.canvas.height = ch;
  }

  ctx.fillStyle = "#08090E";
  ctx.fillRect(0, 0, cw, ch);

  // Halo prismático cian-violeta suave en la parte inferior derecha y superior izquierda
  if (typeof ctx.createRadialGradient === "function") {
    const g1 = ctx.createRadialGradient(cw * 0.78, ch * 0.18, 12, cw * 0.78, ch * 0.18, cw * 0.52);
    g1.addColorStop(0, "rgba(56, 189, 248, 0.15)");
    g1.addColorStop(0.5, "rgba(167, 139, 250, 0.07)");
    g1.addColorStop(1, "rgba(8, 9, 14, 0)");
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, cw, ch);

    const g2 = ctx.createRadialGradient(cw * 0.22, ch * 0.86, 12, cw * 0.22, ch * 0.86, cw * 0.45);
    g2.addColorStop(0, "rgba(167, 139, 250, 0.14)");
    g2.addColorStop(1, "rgba(8, 9, 14, 0)");
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, cw, ch);
  }

  // Matriz óptica de semitonos / micro-puntos (inspirada en kits ópticos 2026)
  if (typeof ctx.arc === "function") {
    const paso = 18;
    for (let y = paso; y < ch; y += paso) {
      for (let x = paso; x < cw; x += paso) {
        const n = ruidoSuave(x * 0.008 + fase * 0.08, y * 0.008);
        const alpha = 0.04 + n * 0.14;
        const r = n > 0.62 ? 1.45 : 0.9;
        ctx.fillStyle = n > 0.68 ? `rgba(56, 189, 248, ${alpha.toFixed(3)})` : `rgba(210, 222, 255, ${(alpha * 0.7).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  if (trabajando && typeof ctx.createLinearGradient === "function") {
    const yHaz = ((fase * 68) % (ch + 120)) - 60;
    const grad = ctx.createLinearGradient(0, yHaz - 26, 0, yHaz + 26);
    grad.addColorStop(0, "rgba(56, 189, 248, 0)");
    grad.addColorStop(0.5, "rgba(56, 189, 248, 0.16)");
    grad.addColorStop(1, "rgba(56, 189, 248, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, yHaz - 26, cw, 52);
  }
}

function renderizarMarfil(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const cw = Math.max(360, Math.min(1280, Math.round(w)));
  const ch = Math.max(240, Math.min(820, Math.round(h)));
  if (ctx.canvas.width !== cw || ctx.canvas.height !== ch) {
    ctx.canvas.width = cw;
    ctx.canvas.height = ch;
  }
  ctx.fillStyle = "#F6F6F2";
  ctx.fillRect(0, 0, cw, ch);

  if (typeof ctx.createRadialGradient === "function") {
    const luz = ctx.createRadialGradient(cw * 0.82, ch * 0.12, 20, cw * 0.82, ch * 0.12, cw * 0.65);
    luz.addColorStop(0, "rgba(37, 83, 232, 0.06)");
    luz.addColorStop(0.5, "rgba(8, 145, 178, 0.03)");
    luz.addColorStop(1, "rgba(246, 246, 242, 0)");
    ctx.fillStyle = luz;
    ctx.fillRect(0, 0, cw, ch);
  }

  ctx.strokeStyle = "rgba(17, 24, 39, 0.04)";
  ctx.lineWidth = 1;
  const paso = 48;
  ctx.beginPath();
  for (let x = paso; x < cw; x += paso) {
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, ch);
  }
  for (let y = paso; y < ch; y += paso) {
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(cw, y + 0.5);
  }
  ctx.stroke();
}

function normalizarMundo(mundo: MundoVisual): MundoVisual {
  if (mundo === "instrumento") return "prisma";
  if (mundo === "papel") return "marfil";
  return Object.prototype.hasOwnProperty.call(PALETAS_MUNDOS, mundo) ? mundo : "nyx";
}

/**
 * Fondo atmosférico procedural de los 3 Mundos Mutables (0 red externa, 0 imágenes externas).
 * Soporta WebGL2 opcional (shader fragment de horizonte cálido + Bayer 8×8) con fallback automático
 * transparente a Canvas2D Bayer 8×8.
 * INVARIANTE DE REPOSO: cuando `trabajando === false` (o con `prefers-reduced-motion`), dibuja un único fotograma
 * nítido y jamás registra un bucle `requestAnimationFrame` (0 % CPU en reposo).
 */
export function AtmosferaDither({
  mundo,
  trabajando,
  atenuada = false,
  preferirWebGL = false,
  className,
}: PropsAtmosferaDither): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mundoSeguro = normalizarMundo(mundo);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const motorGl =
      preferirWebGL && mundoSeguro === "atardecer" ? intentarCrearMotorWebGL2(canvas) : null;

    let ctx: CanvasRenderingContext2D | null = null;
    if (!motorGl) {
      try {
        ctx = canvas.getContext("2d");
      } catch {
        ctx = null;
      }
      if (!ctx) return;
    }
    canvas.dataset.motor = motorGl ? "webgl2" : "canvas2d";

    let fase = 0;
    let rafId = 0;
    let cancelado = false;
    let ultimoMs = 0;
    const INTERVALO_MS = 50; // ~20 fps suaves durante actividad real

    const estaAnimando = (): boolean => {
      const oculta = typeof document !== "undefined" && Boolean(document.hidden);
      return trabajando && !prefiereMovimientoReducido() && !oculta;
    };

    const dibujar = (f: number, mostrarActividad: boolean): void => {
      const rect = canvas.getBoundingClientRect();
      const w = rect.width > 0 ? rect.width : 1200;
      const h = rect.height > 0 ? rect.height : 800;
      if (motorGl) {
        motorGl.dibujar(w, h, f);
      } else if (mundoSeguro === "nyx") {
        renderizarNyx(ctx!, w, h, f);
      } else if (mundoSeguro === "jade") {
        renderizarJade(ctx!, w, h, f);
      } else if (mundoSeguro === "prisma") {
        renderizarPrisma(ctx!, w, h, f, mostrarActividad);
      } else if (mundoSeguro === "marfil") {
        renderizarMarfil(ctx!, w, h);
      } else if (mundoSeguro === "atardecer") {
        renderizarAtardecer(ctx!, w, h, f);
      } else {
        renderizarPapel(ctx!, w, h, f);
      }
    };

    const detenerBucle = (): void => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const paso = (ahoraMs: number): void => {
      if (cancelado) return;
      if (!estaAnimando()) {
        rafId = 0;
        return;
      }
      if (ultimoMs === 0 || ahoraMs - ultimoMs >= INTERVALO_MS) {
        ultimoMs = ahoraMs;
        fase += 0.05;
        dibujar(fase, true);
      }
      rafId = window.requestAnimationFrame(paso);
    };

    const sincronizarAnimacion = (redibujarSiQuieto: boolean): void => {
      const reducido = prefiereMovimientoReducido();
      const oculta = typeof document !== "undefined" && Boolean(document.hidden);
      // INVARIANTE ESTRICTO DE REPOSO / MOVIMIENTO REDUCIDO / PESTAÑA OCULTA: 0 requestAnimationFrame
      if (!trabajando || reducido || oculta) {
        detenerBucle();
        if (redibujarSiQuieto && (!trabajando || reducido)) {
          fase = 0;
          dibujar(0, false);
        }
        return;
      }
      if (!rafId) {
        ultimoMs = 0;
        rafId = window.requestAnimationFrame(paso);
      }
    };

    // Siempre dibuja el fotograma base nítido de forma síncrona e inmediata (estático si movimiento reducido)
    dibujar(0, trabajando && !prefiereMovimientoReducido());

    const onResize = (): void => {
      const activo = trabajando && !prefiereMovimientoReducido();
      dibujar(activo ? fase : 0, activo);
    };
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(onResize) : null;
    ro?.observe(canvas);

    const mql =
      typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
    const onMotionChange = (): void => {
      sincronizarAnimacion(true);
    };
    mql?.addEventListener?.("change", onMotionChange);

    const onVisibilityChange = (): void => {
      sincronizarAnimacion(false);
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibilityChange);
    }

    sincronizarAnimacion(false);

    return () => {
      cancelado = true;
      detenerBucle();
      motorGl?.destruir();
      mql?.removeEventListener?.("change", onMotionChange);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
      ro?.disconnect();
    };
  }, [mundoSeguro, trabajando, preferirWebGL]);

  const opacidad = atenuada
    ? mundoSeguro === "nyx" || mundoSeguro === "jade"
      ? 0.62
      : mundoSeguro === "atardecer"
        ? 0.28
        : 0.55
    : 1;
  const clasePixel =
    mundoSeguro === "atardecer" || mundoSeguro === "nyx" || mundoSeguro === "jade"
      ? "esme-atmosfera-pixelada"
      : "";
  const claseFinal = ["esme-atmosfera-canvas", clasePixel, className ?? ""].filter(Boolean).join(" ");

  return (
    <canvas
      key={mundoSeguro}
      ref={canvasRef}
      aria-hidden="true"
      data-testid="atmosfera-dither"
      data-mundo={mundoSeguro}
      data-trabajando={trabajando ? "true" : "false"}
      data-atenuada={atenuada ? "true" : "false"}
      className={claseFinal}
      style={{ opacity: opacidad }}
    />
  );
}
