// Ronda 32 (v3.32.0) — Motor WebGL2 / Canvas2D de Atmósfera Procedural con pausa automática en `document.hidden === true`
// y respeto estricto de `prefers-reduced-motion` (0 rAF en reposo, oculto o movimiento reducido).

import {
  BAYER_8X8,
  calcularDimensionesTrama,
  FRAGMENT_SHADER_ATARDECER_GL2,
  PALETA_ATARDECER,
  PALETA_JADE,
  PALETA_NYX,
  PALETA_PAPEL,
  VERTEX_SHADER_GL2,
  type MundoVisual,
} from "./paletas-y-shaders";

export interface MotorWebGL2 {
  readonly dibujar: (w: number, h: number, fase: number) => void;
  readonly destruir: () => void;
}

function esEntornoHeadlessSinGpu(): boolean {
  if (typeof navigator === "undefined") return false;
  return /HeadlessChrome/i.test(navigator.userAgent ?? "");
}

export function intentarCrearMotorWebGL2(canvas: HTMLCanvasElement): MotorWebGL2 | null {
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

export function prefiereMovimientoReducido(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function renderizarAtardecer(ctx: CanvasRenderingContext2D, w: number, h: number, fase: number): void {
  const { cw, ch } = calcularDimensionesTrama(w, h);
  if (ctx.canvas.width !== cw || ctx.canvas.height !== ch) {
    ctx.canvas.width = cw;
    ctx.canvas.height = ch;
  }

  const img = ctx.createImageData(cw, ch);
  const data = img.data;
  const maxIdx = PALETA_ATARDECER.length - 1;
  const derivaNube = fase * 0.14;
  const derivaAgua = fase * 0.9;
  const aspecto = cw / ch;
  const esVertical = aspecto < 0.85;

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

      let tonoContinuo = 0;
      if (ny < horizonteSilueta) {
        const cenit = clamp01(1 - ny / Math.max(0.25, horizonteSilueta));
        const gradSol = clamp01(1.0 - distSol * 1.15);
        const luzHorizonte =
          Math.exp(-Math.pow((ny - (horizonteSilueta - 0.04)) / 0.14, 2)) * (0.45 + 0.55 * nx);

        const cirros = fbm(nx * escalaNubeX * 1.6 + derivaNube * 0.65, ny * escalaNubeY * 1.4 - derivaNube * 0.12, 3);
        const nubeMacro = fbm(nx * escalaNubeX + derivaNube, ny * escalaNubeY - derivaNube * 0.18, 4);
        const densidadNube = clamp01((nubeMacro * 0.72 + cirros * 0.28 - 0.36) * 2.25);

        const baseCielo = 1.4 + (1 - cenit) * 2.8 + gradSol * 3.4 + luzHorizonte * 2.1;
        const bordeOro = clamp01(Math.sin(densidadNube * Math.PI) * (0.45 + gradSol * 0.9 + luzHorizonte * 0.5));
        const sombraNube = Math.pow(densidadNube, 1.4) * (2.6 + cenit * 1.8);

        tonoContinuo = baseCielo - sombraNube + bordeOro * 1.75;
        if (distSol < 0.2) {
          tonoContinuo += Math.pow(1 - distSol / 0.2, 2.1) * 2.1;
        }
        tonoContinuo = Math.min(9.8, tonoContinuo);
      } else {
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

      const pesoX = esVertical ? 1.0 : Math.exp(-Math.pow((nx - 0.5) / 0.56, 2));
      const bandaLectura = Math.exp(-Math.pow((ny - 0.455) / 0.17, 2)) * pesoX;
      const vineteadoBorde = clamp01((Math.hypot(nx - 0.54, ny - 0.44) - 0.56) * 1.5) * 1.55;

      let tonoFinal = tonoContinuo - bandaLectura * 2.2 - vineteadoBorde;
      const techoLectura = maxIdx - bandaLectura * (maxIdx - 4.35);
      if (tonoFinal > techoLectura) {
        tonoFinal = techoLectura + (tonoFinal - techoLectura) * 0.08;
      }
      const valorFinal = clamp01(tonoFinal / maxIdx);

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
      const diag = Math.exp(-Math.pow((ny - (0.72 - nx * 0.56)) / 0.28, 2));
      const nube1 = fbm(nx * 3.8 + derivaX, ny * 3.4 - derivaY);
      const nube2 = fbm(nx * 7.5 - derivaX * 0.6, ny * 6.5 + derivaY);
      const halo = Math.exp(-Math.pow(Math.hypot((nx - 0.72) * 1.1, ny - 0.24) / 0.36, 2));
      const centroLectura = Math.exp(-Math.pow((nx - 0.5) / 0.48, 2)) * Math.exp(-Math.pow((ny - 0.52) / 0.34, 2));

      let tono = 0.7 + diag * 3.4 + nube1 * 2.8 + nube2 * 1.3 + halo * 2.6 - centroLectura * 2.1;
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
      const d1 = Math.hypot((nx - 0.78) * asp, ny - 0.28);
      const d2 = Math.hypot((nx - 0.22) * asp, ny - 0.76);
      const onda1 = Math.sin(d1 * 24 - fase * 1.4) * Math.exp(-d1 * 2.2) * 0.5 + 0.5;
      const onda2 = Math.sin(d2 * 19 - fase * 1.1) * Math.exp(-d2 * 2.0) * 0.5 + 0.5;
      const agua = fbm(nx * 4.2 + fase * 0.05, ny * 4.2 - fase * 0.04);
      const luzAgua = Math.exp(-Math.pow(Math.hypot((nx - 0.75) * 1.1, ny - 0.24) / 0.45, 2));
      const calmaCentro = Math.exp(-Math.pow((nx - 0.5) / 0.52, 2)) * Math.exp(-Math.pow((ny - 0.5) / 0.36, 2));

      let tono = 0.6 + agua * 2.5 + luzAgua * 2.9 + onda1 * 1.6 + onda2 * 1.1 - calmaCentro * 1.9;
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

  if (typeof ctx.arc === "function") {
    const paso = 18;
    for (let y = paso; y < ch; y += paso) {
      for (let x = paso; x < cw; x += paso) {
        const n = ruidoSuave(x * 0.008 + fase * 0.08, y * 0.008);
        const alpha = 0.04 + n * 0.14;
        const r = n > 0.62 ? 1.45 : 0.9;
        ctx.fillStyle =
          n > 0.68
            ? `rgba(56, 189, 248, ${alpha.toFixed(3)})`
            : `rgba(210, 222, 255, ${(alpha * 0.7).toFixed(3)})`;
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

export interface ConfigCicloAtmosfera {
  readonly mundoSeguro: MundoVisual;
  readonly trabajando: boolean;
  readonly preferirWebGL: boolean;
}

/**
 * Monta el ciclo de renderizado WebGL2 / Canvas2D con pausa automática cuando `document.hidden === true`
 * y respeto estricto de `prefers-reduced-motion` (0 rAF en reposo, oculto o movimiento reducido).
 */
export function montarCicloAtmosferaCanvas(
  canvas: HTMLCanvasElement,
  { mundoSeguro, trabajando, preferirWebGL }: ConfigCicloAtmosfera,
): () => void {
  const motorGl =
    preferirWebGL && mundoSeguro === "atardecer" ? intentarCrearMotorWebGL2(canvas) : null;

  let ctx: CanvasRenderingContext2D | null = null;
  if (!motorGl) {
    try {
      ctx = canvas.getContext("2d");
    } catch {
      ctx = null;
    }
    if (!ctx) return () => {};
  }
  canvas.dataset.motor = motorGl ? "webgl2" : "canvas2d";

  let fase = 0;
  let rafId = 0;
  let cancelado = false;
  let ultimoMs = 0;
  const INTERVALO_MS = 50; // ~20 fps suaves durante actividad real

  const documentoOculto = (): boolean =>
    typeof document !== "undefined" && Boolean(document.hidden);

  const estaAnimando = (): boolean =>
    trabajando && !prefiereMovimientoReducido() && !documentoOculto();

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
    const oculta = documentoOculto();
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

  // Fotograma base nítido síncrono (estático si movimiento reducido u oculto)
  dibujar(0, estaAnimando());

  const onResize = (): void => {
    if (documentoOculto()) return;
    const activo = estaAnimando();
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
}
