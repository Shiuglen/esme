import type React from "react";
import { useEffect, useRef } from "react";

export type MundoVisual = "atardecer" | "instrumento" | "papel";

export const MUNDOS_VISUALES: readonly MundoVisual[] = ["atardecer", "instrumento", "papel"] as const;

/** Paletas hexadecimales exactas de los 3 Mundos Mutables (sincronizadas con `mundos.css` y auditadas WCAG AA+). */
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
  atardecer: Object.freeze({
    nombre: "Atardecer",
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
    suelo: "#0A0A0B",
    rail: "#0E0E10",
    superficie: "#141416",
    superficieAlta: "#1C1C20",
    tinta: "#F4F4F5",
    tintaSuave: "#B8B8C0",
    tintaTenue: "#94949E",
    acento: "#FF6226",
    sobreAcento: "#0A0A0B",
    bordeControl: "#686872",
    exito: "#3FD48E",
    aviso: "#F5B73B",
    alerta: "#FF6E5C",
  }),
  papel: Object.freeze({
    nombre: "Papel",
    suelo: "#F6F2EA",
    rail: "#EFEAE0",
    superficie: "#FBF8F3",
    superficieAlta: "#E7E1D5",
    tinta: "#1A1714",
    tintaSuave: "#4B443D",
    tintaTenue: "#625A51",
    acento: "#B84718",
    sobreAcento: "#FBF8F3",
    bordeControl: "#82786D",
    exito: "#1A6E47",
    aviso: "#8A5600",
    alerta: "#B42F22",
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
  if (idx <= 0) return vec3(14.0, 11.0, 10.0) / 255.0;
  if (idx == 1) return vec3(26.0, 20.0, 17.0) / 255.0;
  if (idx == 2) return vec3(44.0, 36.0, 33.0) / 255.0;
  if (idx == 3) return vec3(69.0, 57.0, 52.0) / 255.0;
  if (idx == 4) return vec3(110.0, 44.0, 21.0) / 255.0;
  if (idx == 5) return vec3(158.0, 59.0, 21.0) / 255.0;
  if (idx == 6) return vec3(202.0, 88.0, 28.0) / 255.0;
  if (idx == 7) return vec3(232.0, 140.0, 54.0) / 255.0;
  return vec3(246.0, 198.0, 128.0) / 255.0;
}

void main() {
  vec2 uv = vec2(v_uv.x, 1.0 - v_uv.y);
  float aspecto = u_res.x / max(1.0, u_res.y);
  bool esVertical = aspecto < 0.85;
  vec2 sol = esVertical ? vec2(0.86, 0.08) : vec2(0.85, 0.13);
  float distSol = length(vec2((uv.x - sol.x) * clamp(aspecto, 0.72, 1.5), uv.y - sol.y));

  float cresta = 0.555 + 0.036 * sin(uv.x * 5.0 + 0.7) + 0.018 * sin(uv.x * 10.6 - 0.5) + (fbm(vec2(uv.x * 6.4, 2.3)) - 0.5) * 0.055;
  float ladIzq = uv.x < 0.36 ? pow(1.0 - uv.x / 0.36, 1.75) * 0.23 : 0.0;
  float ladDer = uv.x > 0.84 ? pow((uv.x - 0.84) / 0.16, 1.65) * 0.21 : 0.0;
  float horizonte = cresta - ladIzq - ladDer;

  float tono = 0.0;
  if (uv.y < horizonte) {
    float gradSol = clamp(1.02 - distSol * 1.18, 0.0, 1.0);
    float banda = clamp(1.0 - abs(uv.y - 0.34) * 2.25, 0.0, 1.0) * (0.42 + 0.58 * uv.x);
    vec2 esc = esVertical ? vec2(2.4, 6.8) : vec2(3.9, 6.2);
    float n1 = fbm(vec2(uv.x * esc.x + u_fase * 0.14, uv.y * esc.y - u_fase * 0.025));
    float dens = clamp((n1 - 0.34) * 2.2, 0.0, 1.0);
    float base = 2.05 + gradSol * 3.45 + banda * 1.35;
    float borde = clamp(sin(dens * 3.14159) * (0.45 + gradSol * 0.78), 0.0, 1.0);
    float sombra = pow(dens, 1.35) * (2.45 + (1.0 - gradSol) * 1.45);
    tono = base - sombra + borde * 1.38;
    if (distSol < 0.17) tono += pow(1.0 - distSol / 0.17, 1.95) * 1.75;
    tono = min(7.85, tono);
  } else {
    float prof = clamp((uv.y - horizonte) / max(0.15, 1.0 - horizonte), 0.0, 1.0);
    float centroRio = 0.65 + 0.105 * sin(prof * 4.3 + 0.65) - prof * 0.085;
    float anchoRio = (esVertical ? 0.105 : 0.068) + prof * (esVertical ? 0.20 : 0.165);
    float distRio = abs(uv.x - centroRio) / anchoRio + (fbm(uv * vec2(8.5, 11.0)) - 0.5) * 0.36;
    float factorAgua = clamp((1.0 - distRio) / 0.30, 0.0, 1.0) * clamp(prof / 0.08, 0.0, 1.0);
    float relieve = fbm(uv * 15.0);
    float tonoTierra = 0.22 + relieve * 1.28;
    float onda = sin(uv.y * 78.0 + ruido(uv * vec2(11.0, 20.0)) * 5.0 + u_fase * 0.85) * 0.5 + 0.5;
    float tonoAgua = min(7.5, 3.15 + clamp(1.0 - max(0.0, distRio) * 0.82, 0.0, 1.0) * 3.25 + onda * 0.78);
    tono = mix(tonoTierra, tonoAgua, factorAgua);
  }

  float pesoX = esVertical ? 1.0 : exp(-pow((uv.x - 0.5) / 0.44, 2.0));
  float bandaLectura = exp(-pow((uv.y - 0.46) / 0.165, 2.0)) * pesoX;
  float vineteado = clamp((length(uv - vec2(0.54, 0.44)) - 0.54) * 1.55, 0.0, 1.0) * 1.35;
  float tonoFinal = tono - bandaLectura * 1.65 - vineteado;
  float techo = 8.0 - bandaLectura * 3.85;
  if (tonoFinal > techo) tonoFinal = techo + (tonoFinal - techo) * 0.12;

  float u = bayer8(ivec2(gl_FragCoord.xy));
  int idx = int(clamp(floor(clamp(tonoFinal / 8.0, 0.0, 1.0) * 8.0 + u * 0.90 + 0.5), 0.0, 8.0));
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

// Paleta pictórica de 9 tonos cálidos del atardecer (inspirada en m090-0.jpg: carbón -> umbría -> pizarra -> siena -> terracota -> ámbar -> filo dorado)
type Rgb = readonly [number, number, number];
const PALETA_ATARDECER: readonly Rgb[] = [
  [14, 11, 10],     // 0: carbón profundo (silueta pinos / rocas)
  [26, 20, 17],     // 1: tierra umbría
  [44, 36, 33],     // 2: bruma cálida / nubes en sombra
  [69, 57, 52],     // 3: cielo ceniza de ocaso
  [110, 44, 21],    // 4: siena tostado (nubes bajas / orilla)
  [158, 59, 21],    // 5: terracota viva
  [202, 88, 28],    // 6: naranja de atardecer
  [232, 140, 54],   // 7: ámbar dorado (reflejo agua / bordes nube)
  [246, 198, 128],  // 8: filo dorado solar (solo acentos finos, jamás bloque plano)
];

const PALETA_PAPEL: readonly Rgb[] = [
  [235, 229, 217],
  [241, 236, 226],
  [246, 242, 234],
  [250, 247, 240],
];

/**
 * Calcula las dimensiones internas del canvas preservando exactamente la relación de aspecto real (`w/h`)
 * con celdas Bayer cuadradas (~3–4px CSS en ambos ejes tanto en 1440×900 como en 390×844).
 */
export function calcularDimensionesTrama(w: number, h: number): { readonly cw: number; readonly ch: number } {
  const ancho = Number.isFinite(w) && w > 0 ? w : 1200;
  const alto = Number.isFinite(h) && h > 0 ? h : 800;
  const ladoMax = Math.max(ancho, alto);
  const tamanoCelda = Math.max(3, Math.ceil(ladoMax / 360));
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
  // Celdas Bayer cuadradas preservando relación de aspecto real en escritorio y móvil vertical
  const { cw, ch } = calcularDimensionesTrama(w, h);
  if (ctx.canvas.width !== cw || ctx.canvas.height !== ch) {
    ctx.canvas.width = cw;
    ctx.canvas.height = ch;
  }

  const img = ctx.createImageData(cw, ch);
  const data = img.data;
  const maxIdx = PALETA_ATARDECER.length - 1;
  const derivaNube = fase * 0.14;
  const derivaAgua = fase * 0.85;
  const aspecto = cw / ch;
  const esVertical = aspecto < 0.85;

  // Sol alto en cuadrante superior derecho (encuadre adaptado a la relación de aspecto, lejos de la franja del titular)
  const solX = esVertical ? 0.86 : 0.85;
  const solY = esVertical ? 0.08 : 0.13;
  const escalaNubeX = esVertical ? 2.4 : 3.9;
  const escalaNubeY = esVertical ? 6.8 : 6.2;

  for (let py = 0; py < ch; py++) {
    const ny = py / ch;
    const bayerFila = BAYER_8X8[py & 7]!;

    for (let px = 0; px < cw; px++) {
      const nx = px / cw;
      const dxSol = (nx - solX) * Math.max(0.72, Math.min(1.5, aspecto));
      const dySol = ny - solY;
      const distSol = Math.hypot(dxSol, dySol);

      // Perfil orgánico del horizonte montañoso y laderas boscosas laterales (sin cortes rectos)
      const crestaLejana =
        0.555 +
        0.036 * Math.sin(nx * 5.0 + 0.7) +
        0.018 * Math.sin(nx * 10.6 - 0.5) +
        (fbm(nx * 6.4, 2.3, 3) - 0.5) * 0.055;

      const laderaIzq = nx < 0.36 ? Math.pow(1 - nx / 0.36, 1.75) * 0.23 : 0;
      const copaIzq = laderaIzq > 0 ? (fbm(nx * 28, 7.1, 2) - 0.38) * 0.065 * (1 - nx / 0.36) : 0;
      const laderaDer = nx > 0.84 ? Math.pow((nx - 0.84) / 0.16, 1.65) * 0.21 : 0;
      const copaDer = laderaDer > 0 ? (fbm(nx * 26, 13.7, 2) - 0.36) * 0.055 : 0;

      const horizonteSilueta = crestaLejana - laderaIzq - copaIzq - laderaDer - copaDer;

      let tonoContinuo = 0; // 0..8 índice continuo en PALETA_ATARDECER

      if (ny < horizonteSilueta) {
        // CIELO + ESTRATOS DE NUBES RETROILUMINADAS POR EL ATARDECER (sin bloques crema planos)
        const gradSol = clamp01(1.02 - distSol * 1.18);
        const bandaOcaso = clamp01(1 - Math.abs(ny - 0.34) * 2.25) * (0.42 + 0.58 * nx);
        const nubeMacro = fbm(nx * escalaNubeX + derivaNube, ny * escalaNubeY - derivaNube * 0.18, 4);
        const nubeDetalle = fbm(
          nx * escalaNubeX * 2.25 + derivaNube * 1.3 + 4.1,
          ny * escalaNubeY * 1.95 + 1.7,
          3,
        );
        const densidadNube = clamp01((nubeMacro * 0.68 + nubeDetalle * 0.32 - 0.34) * 2.2);

        const baseCielo = 2.05 + gradSol * 3.45 + bandaOcaso * 1.35;
        const bordeIluminado = clamp01(Math.sin(densidadNube * Math.PI) * (0.45 + gradSol * 0.78));
        const sombraNube = Math.pow(densidadNube, 1.35) * (2.45 + (1 - gradSol) * 1.45);

        tonoContinuo = baseCielo - sombraNube + bordeIluminado * 1.38;

        // Halo solar contenido en el borde superior derecho (filo dorado delicado, nunca mancha plana)
        if (distSol < 0.17) {
          tonoContinuo += Math.pow(1 - distSol / 0.17, 1.95) * 1.75;
        }
        tonoContinuo = Math.min(7.85, tonoContinuo);
      } else {
        // PAISAJE INFERIOR: RÍO SERPENTEANTE CON ORILLAS 100 % ORGÁNICAS MODULADAS POR RUIDO (0 cortes rectos)
        const profAgua = clamp01((ny - horizonteSilueta) / Math.max(0.15, 1 - horizonteSilueta));
        const centroRio = 0.65 + 0.105 * Math.sin(profAgua * 4.3 + 0.65) - profAgua * 0.085;
        const anchoRio = (esVertical ? 0.105 : 0.068) + profAgua * (esVertical ? 0.20 : 0.165);
        const meandroOrilla = (fbm(nx * 8.5 + 1.3, ny * 11.0 + 2.7, 3) - 0.5) * 0.36;
        const distRioNorm = Math.abs(nx - centroRio) / anchoRio + meandroOrilla;

        // Promontorio izquierdo y orilla derecha orgánicos (suaves, sin escalones ni líneas rectas)
        const bordePeninsulaIzq =
          0.16 + Math.pow(profAgua, 1.35) * 0.24 + (fbm(nx * 5.2, ny * 6.4 + 9.1, 3) - 0.5) * 0.16;
        const mascaraIzq = clamp01((nx - bordePeninsulaIzq) / 0.15);
        const bordeOrillaDer = 0.94 - (fbm(nx * 5.8, ny * 6.2 + 3.4, 2) - 0.5) * 0.11;
        const mascaraDer = clamp01((bordeOrillaDer - nx) / 0.11);
        const factorAgua =
          clamp01((1.0 - distRioNorm) / 0.30) * mascaraIzq * mascaraDer * clamp01(profAgua / 0.08);

        // Terreno y laderas en sombra cálida con ligera bruma de horizonte
        const relieve = fbm(nx * 15, ny * 15, 3);
        const luzRasante = clamp01(1 - profAgua * 1.25) * clamp01(1.15 - distRioNorm * 0.38);
        let tonoTierra = 0.22 + relieve * 1.28 + luzRasante * 1.15;
        if (ny < crestaLejana + 0.07) {
          tonoTierra = Math.max(tonoTierra, 1.45 + relieve * 0.85);
        }

        // Agua reflectante con ondas horizontales tramadas y reflejo cálido
        const brilloCentro = clamp01(1 - Math.max(0, distRioNorm) * 0.82);
        const onda = Math.sin(ny * 78 + ruidoSuave(nx * 11, ny * 20) * 5.0 + derivaAgua) * 0.5 + 0.5;
        const reflejoNube = fbm(nx * 5.2, (1 - ny) * 6.2 + derivaNube * 0.5, 3);
        const tonoAgua = Math.min(7.5, 3.15 + brilloCentro * 3.25 + onda * 0.78 - (1 - reflejoNube) * 0.95);

        tonoContinuo = tonoTierra + (tonoAgua - tonoTierra) * factorAgua;
      }

      // Colchón de lectura cálido y uniforme sobre la franja del titular y compositor (garantiza contraste WCAG AA+ en desktop y móvil)
      const pesoX = esVertical ? 1.0 : Math.exp(-Math.pow((nx - 0.5) / 0.44, 2));
      const bandaLectura = Math.exp(-Math.pow((ny - 0.46) / 0.165, 2)) * pesoX;
      const vineteadoBorde = clamp01((Math.hypot(nx - 0.54, ny - 0.44) - 0.54) * 1.55) * 1.35;

      let tonoFinal = tonoContinuo - bandaLectura * 1.65 - vineteadoBorde;
      // Techo suave en la franja central del titular para impedir que el cielo claro cruce detrás de texto blanco
      const techoLectura = maxIdx - bandaLectura * (maxIdx - 4.15);
      if (tonoFinal > techoLectura) {
        tonoFinal = techoLectura + (tonoFinal - techoLectura) * 0.12;
      }
      const valorFinal = clamp01(tonoFinal / maxIdx);

      // Cuantización ordenada Bayer 8×8
      const umbral = (bayerFila[px & 7]! + 0.5) / 64 - 0.5;
      const escalado = valorFinal * maxIdx + umbral * 0.90;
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

function normalizarMundo(mundo: MundoVisual): MundoVisual {
  return Object.prototype.hasOwnProperty.call(PALETAS_MUNDOS, mundo) ? mundo : "atardecer";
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
      } else if (mundoSeguro === "atardecer") {
        renderizarAtardecer(ctx!, w, h, f);
      } else if (mundoSeguro === "instrumento") {
        renderizarInstrumento(ctx!, w, h, f, mostrarActividad);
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

  const opacidad = atenuada ? (mundoSeguro === "atardecer" ? 0.24 : 0.45) : 1;
  const clasePixel = mundoSeguro === "atardecer" ? "esme-atmosfera-pixelada" : "";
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
