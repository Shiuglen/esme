import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { MundoVisual } from "../AtmosferaDither";

export interface PropsCampoLuzEsme {
  readonly mundo: MundoVisual;
  readonly acentoHex?: string;
  /** Cuando es `true`, permite deriva lenta GPU/Canvas si el usuario no pidió reducir movimiento. Por defecto `false` (0 % CPU en reposo). */
  readonly animado?: boolean;
  readonly intensidad?: number;
  readonly className?: string;
}

interface PaletaOpticaCampo {
  readonly esClaro: boolean;
  readonly posterCss: string;
  readonly capaBase: readonly [number, number, number];
  readonly capaMedia: readonly [number, number, number];
  readonly capaAlta: readonly [number, number, number];
  readonly fuentes: readonly (readonly [number, number, number])[];
}

const PALETAS_OPTICAS: Readonly<Record<MundoVisual, PaletaOpticaCampo>> = Object.freeze({
  nyx: {
    esClaro: false,
    posterCss:
      "radial-gradient(62% 54% at 22% 16%, rgba(107, 173, 255, 0.22) 0%, rgba(184, 133, 255, 0.11) 40%, transparent 72%), radial-gradient(56% 52% at 80% 22%, rgba(87, 255, 184, 0.13) 0%, rgba(107, 173, 255, 0.06) 44%, transparent 74%), radial-gradient(64% 54% at 50% 88%, rgba(255, 158, 61, 0.11) 0%, rgba(255, 92, 143, 0.06) 38%, transparent 70%), linear-gradient(168deg, #07090F 0%, #0D121D 52%, #141C2E 100%)",
    capaBase: [7 / 255, 9 / 255, 15 / 255],
    capaMedia: [13 / 255, 18 / 255, 29 / 255],
    capaAlta: [20 / 255, 28 / 255, 46 / 255],
    // 5 fuentes cromáticas fieles a nueva/marca/v2/salida/marca.html:
    // Azul #6BADFF · Violeta #B885FF · Menta #57FFB8 · Ámbar #FF9E3D · Coral #FF5C8F
    fuentes: [
      [107 / 255, 173 / 255, 255 / 255],
      [184 / 255, 133 / 255, 255 / 255],
      [87 / 255, 255 / 255, 184 / 255],
      [255 / 255, 158 / 255, 61 / 255],
      [255 / 255, 92 / 255, 143 / 255],
    ],
  },
  jade: {
    esClaro: false,
    posterCss:
      "radial-gradient(60% 52% at 24% 18%, rgba(46, 216, 163, 0.22) 0%, rgba(14, 165, 233, 0.09) 42%, transparent 72%), radial-gradient(52% 48% at 78% 76%, rgba(94, 234, 212, 0.14) 0%, transparent 68%), linear-gradient(168deg, #051211 0%, #091E1C 54%, #102D29 100%)",
    capaBase: [5 / 255, 18 / 255, 17 / 255],
    capaMedia: [9 / 255, 30 / 255, 28 / 255],
    capaAlta: [16 / 255, 45 / 255, 41 / 255],
    fuentes: [
      [0.18, 0.847, 0.639],
      [0.369, 0.918, 0.831],
      [0.22, 0.741, 0.973],
      [0.29, 0.871, 0.502],
      [0.545, 0.792, 0.98],
    ],
  },
  prisma: {
    esClaro: false,
    posterCss:
      "radial-gradient(58% 50% at 26% 18%, rgba(56, 189, 248, 0.20) 0%, rgba(192, 132, 252, 0.10) 40%, transparent 72%), radial-gradient(52% 48% at 76% 74%, rgba(99, 102, 241, 0.14) 0%, transparent 70%), linear-gradient(168deg, #07090F 0%, #0E121D 52%, #171D2E 100%)",
    capaBase: [7 / 255, 9 / 255, 15 / 255],
    capaMedia: [14 / 255, 18 / 255, 29 / 255],
    capaAlta: [23 / 255, 29 / 255, 46 / 255],
    fuentes: [
      [0.22, 0.741, 0.973],
      [0.753, 0.518, 0.988],
      [0.388, 0.4, 0.945],
      [0.204, 0.827, 0.6],
      [0.957, 0.447, 0.714],
    ],
  },
  instrumento: {
    esClaro: false,
    posterCss:
      "radial-gradient(58% 50% at 26% 18%, rgba(56, 189, 248, 0.18) 0%, rgba(192, 132, 252, 0.08) 40%, transparent 72%), linear-gradient(168deg, #07090F 0%, #0E121D 52%, #171D2E 100%)",
    capaBase: [7 / 255, 9 / 255, 15 / 255],
    capaMedia: [14 / 255, 18 / 255, 29 / 255],
    capaAlta: [23 / 255, 29 / 255, 46 / 255],
    fuentes: [
      [0.22, 0.741, 0.973],
      [0.753, 0.518, 0.988],
      [0.388, 0.4, 0.945],
      [0.204, 0.827, 0.6],
      [0.58, 0.639, 0.722],
    ],
  },
  marfil: {
    esClaro: true,
    posterCss:
      "radial-gradient(64% 52% at 18% 14%, rgba(37, 83, 232, 0.085) 0%, rgba(180, 135, 84, 0.06) 44%, transparent 72%), radial-gradient(58% 50% at 84% 80%, rgba(15, 118, 110, 0.075) 0%, transparent 68%), linear-gradient(168deg, #FAF7F2 0%, #F4EFE6 56%, #EDE6DA 100%)",
    capaBase: [250 / 255, 247 / 255, 242 / 255],
    capaMedia: [244 / 255, 239 / 255, 230 / 255],
    capaAlta: [237 / 255, 230 / 255, 218 / 255],
    fuentes: [
      [0.145, 0.325, 0.91],
      [0.059, 0.463, 0.431],
      [0.745, 0.541, 0.286],
      [0.392, 0.455, 0.784],
      [0.62, 0.365, 0.486],
    ],
  },
  papel: {
    esClaro: true,
    posterCss:
      "radial-gradient(64% 52% at 18% 14%, rgba(37, 83, 232, 0.08) 0%, rgba(180, 135, 84, 0.05) 44%, transparent 72%), linear-gradient(168deg, #FAF7F2 0%, #F4EFE6 56%, #EDE6DA 100%)",
    capaBase: [250 / 255, 247 / 255, 242 / 255],
    capaMedia: [244 / 255, 239 / 255, 230 / 255],
    capaAlta: [237 / 255, 230 / 255, 218 / 255],
    fuentes: [
      [0.145, 0.325, 0.91],
      [0.059, 0.463, 0.431],
      [0.745, 0.541, 0.286],
      [0.392, 0.455, 0.784],
      [0.62, 0.365, 0.486],
    ],
  },
  atardecer: {
    esClaro: false,
    posterCss:
      "radial-gradient(62% 54% at 24% 18%, rgba(240, 115, 54, 0.22) 0%, rgba(242, 180, 73, 0.10) 42%, transparent 72%), radial-gradient(56% 52% at 78% 76%, rgba(190, 62, 92, 0.14) 0%, transparent 70%), linear-gradient(168deg, #120F0D 0%, #1B1512 52%, #261E19 100%)",
    capaBase: [18 / 255, 15 / 255, 13 / 255],
    capaMedia: [27 / 255, 21 / 255, 18 / 255],
    capaAlta: [38 / 255, 30 / 255, 25 / 255],
    fuentes: [
      [0.941, 0.451, 0.212],
      [0.949, 0.706, 0.286],
      [0.745, 0.243, 0.361],
      [0.357, 0.788, 0.561],
      [0.655, 0.545, 0.98],
    ],
  },
});

const VERT_SRC = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

/**
 * Fragment shader GLSL ES 3.00:
 * Interferencia óptica de 5 fuentes (fiel a nueva/marca/v2) + grano dither sutil
 * sobre elevación obsidiana `#07090F -> #0D121D -> #141C2E` o papel mineral `#FAF7F2`.
 */
const FRAG_SRC = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform vec2 u_res;
uniform float u_time;
uniform float u_light;
uniform float u_intensity;
uniform vec3 u_base;
uniform vec3 u_mid;
uniform vec3 u_high;
uniform vec3 u_c0;
uniform vec3 u_c1;
uniform vec3 u_c2;
uniform vec3 u_c3;
uniform vec3 u_c4;
out vec4 fragColor;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec2 uv = v_uv;
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = vec2((uv.x - 0.5) * aspect, uv.y - 0.5);

  // Elevación diagonal por capas (sin negro puro #000)
  float grad = clamp(uv.x * 0.35 + (1.0 - uv.y) * 0.65, 0.0, 1.0);
  vec3 col = mix(u_base, u_mid, smoothstep(0.0, 0.62, grad));
  col = mix(col, u_high, smoothstep(0.45, 1.0, grad) * 0.65);

  // 5 fuentes de interferencia óptica (marca/v2)
  float t = u_time * 0.18;
  vec2 s0 = vec2(-0.42 * aspect + sin(t * 0.9) * 0.05,  0.30 + cos(t * 0.7) * 0.04);
  vec2 s1 = vec2( 0.44 * aspect + cos(t * 0.8) * 0.05,  0.26 + sin(t * 0.6) * 0.04);
  vec2 s2 = vec2( 0.02 * aspect + sin(t * 0.5) * 0.04, -0.34 + cos(t * 0.8) * 0.04);
  vec2 s3 = vec2(-0.34 * aspect + cos(t * 0.6) * 0.04, -0.26 + sin(t * 0.9) * 0.04);
  vec2 s4 = vec2( 0.36 * aspect + sin(t * 0.7) * 0.04, -0.18 + cos(t * 0.5) * 0.04);

  float d0 = length(p - s0);
  float d1 = length(p - s1);
  float d2 = length(p - s2);
  float d3 = length(p - s3);
  float d4 = length(p - s4);

  float w0 = exp(-d0 * d0 * 2.4) * (0.72 + 0.28 * cos(d0 * 11.5 - t * 2.1));
  float w1 = exp(-d1 * d1 * 2.7) * (0.74 + 0.26 * cos(d1 * 10.2 + t * 1.7));
  float w2 = exp(-d2 * d2 * 2.2) * (0.76 + 0.24 * cos(d2 * 9.6 - t * 1.4));
  float w3 = exp(-d3 * d3 * 3.1) * (0.78 + 0.22 * cos(d3 * 12.0 + t * 1.2));
  float w4 = exp(-d4 * d4 * 3.3) * (0.78 + 0.22 * cos(d4 * 11.0 - t * 1.5));

  vec3 iris = u_c0 * w0 * 0.34
            + u_c1 * w1 * 0.26
            + u_c2 * w2 * 0.22
            + u_c3 * w3 * 0.16
            + u_c4 * w4 * 0.14;

  // Anillos sutiles de interferencia constructiva
  float wave = sin(d0 * 16.0 - d1 * 14.0 + d2 * 10.0) * 0.5 + 0.5;
  float ribbon = smoothstep(0.68, 0.98, wave) * exp(-length(p) * 1.35);

  if (u_light > 0.5) {
    col = mix(col, mix(col, iris, 0.22), clamp(u_intensity * 0.42, 0.0, 0.55));
    col -= vec3(0.018, 0.016, 0.010) * ribbon * u_intensity;
  } else {
    col += iris * (0.68 * u_intensity);
    col += mix(u_c0, u_c2, 0.5) * ribbon * (0.075 * u_intensity);
  }

  // Grano dither óptico sutil para eliminar banding
  float grain = (hash12(gl_FragCoord.xy) - 0.5) * (u_light > 0.5 ? 0.012 : 0.018);
  col = clamp(col + grain, 0.0, 1.0);
  fragColor = vec4(col, 1.0);
}`;

function compilarShader(gl: WebGL2RenderingContext, tipo: number, src: string): WebGLShader | null {
  const sh = gl.createShader(tipo);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

function pintarFallbackPath2D(
  canvas: HTMLCanvasElement,
  paleta: PaletaOpticaCampo,
  intensidad: number,
  fase: number,
): boolean {
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext("2d");
  } catch {
    return false;
  }
  if (!ctx) return false;

  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const grad = ctx.createLinearGradient(0, 0, w, h);
  const aRgb = (c: readonly [number, number, number]) =>
    `rgb(${Math.round(c[0] * 255)}, ${Math.round(c[1] * 255)}, ${Math.round(c[2] * 255)})`;
  grad.addColorStop(0, aRgb(paleta.capaBase));
  grad.addColorStop(0.55, aRgb(paleta.capaMedia));
  grad.addColorStop(1, aRgb(paleta.capaAlta));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const centros: readonly (readonly [number, number, number])[] = [
    [w * (0.22 + Math.sin(fase) * 0.02), h * 0.18, Math.max(w, h) * 0.44],
    [w * (0.80 + Math.cos(fase) * 0.02), h * 0.24, Math.max(w, h) * 0.40],
    [w * 0.52, h * 0.86, Math.max(w, h) * 0.48],
    [w * 0.18, h * 0.74, Math.max(w, h) * 0.34],
    [w * 0.78, h * 0.72, Math.max(w, h) * 0.34],
  ];

  centros.forEach(([cx, cy, r], idx) => {
    const c = paleta.fuentes[idx % paleta.fuentes.length]!;
    const alpha = (paleta.esClaro ? 0.08 : 0.20) * intensidad;
    const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    rg.addColorStop(
      0,
      `rgba(${Math.round(c[0] * 255)}, ${Math.round(c[1] * 255)}, ${Math.round(c[2] * 255)}, ${alpha.toFixed(3)})`,
    );
    rg.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, w, h);
  });

  // Lote Path2D de arcos de interferencia de 5 fuentes (practices-web-design.md)
  if (typeof Path2D === "function") {
    const lote = new Path2D();
    for (let i = 0; i < 6; i += 1) {
      const radio = Math.min(w, h) * (0.18 + i * 0.11);
      lote.moveTo(w * 0.24 + radio, h * 0.22);
      lote.arc(w * 0.24, h * 0.22, radio, 0, Math.PI * 2);
    }
    ctx.strokeStyle = paleta.esClaro
      ? `rgba(37, 83, 232, ${(0.045 * intensidad).toFixed(3)})`
      : `rgba(147, 197, 253, ${(0.065 * intensidad).toFixed(3)})`;
    ctx.lineWidth = 1;
    ctx.stroke(lote);
  }

  return true;
}

function hexARgbNormalizado(hex: string | undefined): readonly [number, number, number] | null {
  if (!hex) return null;
  const limpio = hex.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(limpio)) return null;
  return [
    parseInt(limpio.slice(0, 2), 16) / 255,
    parseInt(limpio.slice(2, 4), 16) / 255,
    parseInt(limpio.slice(4, 6), 16) / 255,
  ];
}

/**
 * Fondo óptico vivo de nivel museo de Esme (Ronda 23).
 * - Póster CSS instantáneo en fotograma 0 (LCP inmediato sin parpadeos).
 * - En pantallas angostas (< 768 px) conserva el póster CSS puro (0 ms de bloqueo móvil).
 * - Detección limpia `"WebGL2RenderingContext" in window` sin sondas costosas.
 * - Shader WebGL2 de interferencia iridiscente de 5 fuentes (`nueva/marca/v2`) + dither sutil.
 * - Fallback Canvas2D con lotes `Path2D`.
 * - Respeta estrictamente `prefers-reduced-motion` y mantiene 0 % CPU en reposo.
 */
export function CampoLuzEsme({
  mundo,
  acentoHex,
  animado = false,
  intensidad = 1,
  className = "",
}: PropsCampoLuzEsme): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [motorActivo, setMotorActivo] = useState<"poster" | "webgl2" | "canvas2d">("poster");
  const paleta = useMemo<PaletaOpticaCampo>(() => {
    const base = PALETAS_OPTICAS[mundo] ?? PALETAS_OPTICAS.nyx;
    const acentoRgb = hexARgbNormalizado(acentoHex);
    if (!acentoRgb) return base;
    return {
      ...base,
      fuentes: [acentoRgb, base.fuentes[1]!, base.fuentes[2]!, base.fuentes[3]!, base.fuentes[4]!],
    };
  }, [acentoHex, mundo]);
  const intensidadSegura = Math.max(0.2, Math.min(1.5, intensidad));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === "undefined") return;

    // En móvil (< 768 px) conservamos el póster CSS instantáneo (practices-web-design.md)
    const anchoVentana = window.innerWidth || 1280;
    if (anchoVentana < 768) {
      setMotorActivo("poster");
      return;
    }

    const prefiereReducido =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const debeAnimar = animado && !prefiereReducido;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const ancho = Math.max(320, Math.round((rect.width || window.innerWidth || 1280) * dpr * 0.65));
    const alto = Math.max(240, Math.round((rect.height || window.innerHeight || 800) * dpr * 0.65));
    canvas.width = ancho;
    canvas.height = alto;

    // Detección limpia de soporte WebGL2 (evita fallback software en HeadlessChrome sin GPU)
    const esHeadlessSinGpu =
      typeof navigator !== "undefined" && /HeadlessChrome/i.test(navigator.userAgent ?? "");
    const soportaWebGL2 = !esHeadlessSinGpu && "WebGL2RenderingContext" in window;
    let gl: WebGL2RenderingContext | null = null;
    if (soportaWebGL2) {
      try {
        gl = canvas.getContext("webgl2", {
          alpha: false,
          antialias: false,
          depth: false,
          stencil: false,
          failIfMajorPerformanceCaveat: true,
          powerPreference: "low-power",
          preserveDrawingBuffer: false,
        });
      } catch {
        gl = null;
      }
    }

    let rafId = 0;

    if (gl) {
      const vs = compilarShader(gl, gl.VERTEX_SHADER, VERT_SRC);
      const fs = compilarShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
      if (vs && fs) {
        const prog = gl.createProgram();
        if (prog) {
          gl.attachShader(prog, vs);
          gl.attachShader(prog, fs);
          gl.linkProgram(prog);
          if (gl.getProgramParameter(prog, gl.LINK_STATUS)) {
            const buf = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, buf);
            gl.bufferData(
              gl.ARRAY_BUFFER,
              new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
              gl.STATIC_DRAW,
            );
            const locPos = gl.getAttribLocation(prog, "a_pos");
            gl.useProgram(prog);
            gl.enableVertexAttribArray(locPos);
            gl.vertexAttribPointer(locPos, 2, gl.FLOAT, false, 0, 0);

            const uRes = gl.getUniformLocation(prog, "u_res");
            const uTime = gl.getUniformLocation(prog, "u_time");
            const uLight = gl.getUniformLocation(prog, "u_light");
            const uInt = gl.getUniformLocation(prog, "u_intensity");
            const uBase = gl.getUniformLocation(prog, "u_base");
            const uMid = gl.getUniformLocation(prog, "u_mid");
            const uHigh = gl.getUniformLocation(prog, "u_high");
            const uCols = [
              gl.getUniformLocation(prog, "u_c0"),
              gl.getUniformLocation(prog, "u_c1"),
              gl.getUniformLocation(prog, "u_c2"),
              gl.getUniformLocation(prog, "u_c3"),
              gl.getUniformLocation(prog, "u_c4"),
            ];

            const dibujarGl = (seg: number) => {
              if (!gl) return;
              gl.viewport(0, 0, canvas.width, canvas.height);
              gl.uniform2f(uRes, canvas.width, canvas.height);
              gl.uniform1f(uTime, seg);
              gl.uniform1f(uLight, paleta.esClaro ? 1.0 : 0.0);
              gl.uniform1f(uInt, intensidadSegura);
              gl.uniform3fv(uBase, paleta.capaBase);
              gl.uniform3fv(uMid, paleta.capaMedia);
              gl.uniform3fv(uHigh, paleta.capaAlta);
              uCols.forEach((loc, idx) => {
                gl!.uniform3fv(loc, paleta.fuentes[idx]!);
              });
              gl.drawArrays(gl.TRIANGLES, 0, 6);
            };

            dibujarGl(1.4);
            setMotorActivo("webgl2");

            if (debeAnimar) {
              const inicio = performance.now();
              const tick = (ahora: number) => {
                if (!document.hidden) {
                  dibujarGl(1.4 + (ahora - inicio) * 0.001);
                }
                rafId = window.requestAnimationFrame(tick);
              };
              rafId = window.requestAnimationFrame(tick);
            }

            return () => {
              if (rafId) window.cancelAnimationFrame(rafId);
              gl?.deleteBuffer(buf);
              gl?.deleteProgram(prog);
              gl?.deleteShader(vs);
              gl?.deleteShader(fs);
            };
          }
          gl.deleteProgram(prog);
        }
      }
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
    }

    // Fallback Canvas2D Path2D
    const ok2d = pintarFallbackPath2D(canvas, paleta, intensidadSegura, 0.8);
    if (ok2d) {
      setMotorActivo("canvas2d");
      if (debeAnimar) {
        const inicio = performance.now();
        const tick2d = (ahora: number) => {
          if (!document.hidden) {
            pintarFallbackPath2D(canvas, paleta, intensidadSegura, 0.8 + (ahora - inicio) * 0.00025);
          }
          rafId = window.requestAnimationFrame(tick2d);
        };
        rafId = window.requestAnimationFrame(tick2d);
      }
    } else {
      setMotorActivo("poster");
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [animado, intensidadSegura, paleta]);

  return (
    <div
      data-testid="campo-luz-esme"
      data-mundo={mundo}
      data-motor-optico={motorActivo}
      aria-hidden="true"
      className={`pointer-events-none fixed inset-0 z-0 overflow-hidden ${className}`}
      style={{ backgroundImage: paleta.posterCss }}
    >
      <canvas
        ref={canvasRef}
        className="esme-atmosfera-canvas h-full w-full"
        style={{ opacity: motorActivo === "poster" ? 0 : 1 }}
      />
      {/* Rayos cenitales ópticos desde la cúpula + retícula hexagonal micro-grabada (eco del Copo de Nieve) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage: paleta.esClaro
            ? "conic-gradient(from 180deg at 50% -12%, transparent 132deg, rgba(37,99,235,0.06) 156deg, rgba(124,58,237,0.05) 180deg, rgba(14,165,233,0.06) 204deg, transparent 228deg)"
            : "conic-gradient(from 180deg at 50% -12%, transparent 132deg, rgba(125,211,252,0.10) 158deg, rgba(129,140,248,0.11) 180deg, rgba(87,255,184,0.06) 204deg, transparent 228deg)",
        }}
      />
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full"
        style={{
          opacity: paleta.esClaro ? 0.3 : 0.28,
          WebkitMaskImage: "radial-gradient(ellipse 66% 56% at 50% 42%, #000 0%, rgba(0,0,0,0.42) 55%, transparent 92%)",
          maskImage: "radial-gradient(ellipse 66% 56% at 50% 42%, #000 0%, rgba(0,0,0,0.42) 55%, transparent 92%)",
        }}
      >
        <defs>
          <pattern id={`esme-hex-${mundo}`} width="56" height="48.5" patternUnits="userSpaceOnUse">
            <path
              d="M28 0 L56 12.125 L56 36.375 L28 48.5 L0 36.375 L0 12.125 Z"
              fill="none"
              stroke={paleta.esClaro ? "rgba(37,99,235,0.16)" : "rgba(125,211,252,0.18)"}
              strokeWidth="0.65"
            />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill={`url(#esme-hex-${mundo})`} />
      </svg>
    </div>
  );
}
