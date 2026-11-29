import { readFileSync } from "node:fs";
import path from "node:path";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AtmosferaDither,
  calcularDimensionesTrama,
  MUNDOS_VISUALES,
  PALETAS_MUNDOS,
  type MundoVisual,
} from "../v3/AtmosferaDither";
import { CASAS_IA, ETIQUETA_CASA, IconoCasa } from "../v3/IconosCasa";
import { ESTADOS_ORBE, OrbePresencia } from "../v3/OrbePresencia";

// Cálculo exacto WCAG 2.1 (luminancia relativa sRGB)
function canalLineal(c8: number): number {
  const s = c8 / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function luminanciaRelativa(hex: string): number {
  const limpio = hex.replace("#", "");
  const r = parseInt(limpio.slice(0, 2), 16);
  const g = parseInt(limpio.slice(2, 4), 16);
  const b = parseInt(limpio.slice(4, 6), 16);
  return 0.2126 * canalLineal(r) + 0.7152 * canalLineal(g) + 0.0722 * canalLineal(b);
}

function contrasteWcag(hexA: string, hexB: string): number {
  const l1 = luminanciaRelativa(hexA);
  const l2 = luminanciaRelativa(hexB);
  const maxL = Math.max(l1, l2);
  const minL = Math.min(l1, l2);
  return (maxL + 0.05) / (minL + 0.05);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Ronda 11 — Materia Física y 3 Mundos Mutables (`nueva/esme/src/v3/`)", () => {
  it("mundos.css: cumple contraste WCAG AA+ (>= 4.5:1 texto, >= 3:1 controles), reduced-motion 0s y 0 animaciones infinitas", () => {
    for (const mundo of MUNDOS_VISUALES) {
      const p = PALETAS_MUNDOS[mundo];
      // Texto principal, suave y tenue sobre suelo, rail, superficie y superficieAlta >= 4.5:1
      for (const fondo of [p.suelo, p.rail, p.superficie, p.superficieAlta]) {
        expect(contrasteWcag(p.tinta, fondo), `${mundo} tinta/${fondo}`).toBeGreaterThanOrEqual(4.5);
        expect(contrasteWcag(p.tintaSuave, fondo), `${mundo} tintaSuave/${fondo}`).toBeGreaterThanOrEqual(4.5);
        expect(contrasteWcag(p.tintaTenue, fondo), `${mundo} tintaTenue/${fondo}`).toBeGreaterThanOrEqual(4.5);
      }
      // Acento sobre suelo y superficie >= 4.5:1; texto sobre acento >= 4.5:1
      expect(contrasteWcag(p.acento, p.suelo), `${mundo} acento/suelo`).toBeGreaterThanOrEqual(4.5);
      expect(contrasteWcag(p.acento, p.superficie), `${mundo} acento/superficie`).toBeGreaterThanOrEqual(4.5);
      expect(contrasteWcag(p.sobreAcento, p.acento), `${mundo} sobreAcento/acento`).toBeGreaterThanOrEqual(4.5);
      // Semántica de estados sobre superficie >= 4.5:1
      expect(contrasteWcag(p.exito, p.superficie), `${mundo} exito/superficie`).toBeGreaterThanOrEqual(4.5);
      expect(contrasteWcag(p.aviso, p.superficie), `${mundo} aviso/superficie`).toBeGreaterThanOrEqual(4.5);
      expect(contrasteWcag(p.alerta, p.superficie), `${mundo} alerta/superficie`).toBeGreaterThanOrEqual(4.5);
      // Borde de control sobre superficie >= 3.0:1 (WCAG 2.1 non-text)
      expect(contrasteWcag(p.bordeControl, p.superficie), `${mundo} bordeControl/superficie`).toBeGreaterThanOrEqual(3.0);
    }

    const css = readFileSync(path.resolve(process.cwd(), "src/v3/mundos.css"), "utf8");
    const cssLower = css.toLowerCase();
    // Paridad exacta CSS <-> PALETAS_MUNDOS: todo color hex auditado existe en mundos.css
    for (const mundo of MUNDOS_VISUALES) {
      const p = PALETAS_MUNDOS[mundo];
      for (const hex of [
        p.suelo,
        p.rail,
        p.superficie,
        p.superficieAlta,
        p.tinta,
        p.tintaSuave,
        p.tintaTenue,
        p.acento,
        p.sobreAcento,
        p.bordeControl,
        p.exito,
        p.aviso,
        p.alerta,
      ]) {
        expect(cssLower, `${mundo} ${hex}`).toContain(hex.toLowerCase());
      }
    }
    expect(css).toContain('[data-mundo="atardecer"]');
    expect(css).toContain('[data-mundo="instrumento"]');
    expect(css).toContain('[data-mundo="papel"]');
    expect(css).toContain("::selection");
    expect(css).toContain("caret-color");
    expect(css).toContain("font-variant-numeric: tabular-nums");
    expect(css).toContain("prefers-reduced-motion: reduce");
    expect(css).toContain("animation-duration: 0s !important");
    expect(css).toContain("transition-duration: 0s !important");
    expect(css).not.toMatch(/0\.01ms/);
    expect(css).not.toMatch(/animation[^;]*infinite/i);
    // Orden image-rendering en .esme-atmosfera-pixelada: crisp-edges ANTES de pixelated (Chromium)
    const idxCrisp = css.indexOf("image-rendering: crisp-edges;");
    const idxPix = css.indexOf("image-rendering: pixelated;");
    expect(idxCrisp).toBeGreaterThan(-1);
    expect(idxPix).toBeGreaterThan(idxCrisp);
    // :focus-visible no debe forzar border-radius global sobre botones circulares/píldora
    const bloqueFocus = /\[data-mundo\]\s*:focus-visible\s*\{[^}]*\}/.exec(css)?.[0] ?? "";
    expect(bloqueFocus).toContain("outline:");
    expect(bloqueFocus).not.toContain("border-radius");
  });

  it("AtmosferaDither: dibuja 1 fotograma con 0 bucle rAF en reposo, atenúa en conversación y anima solo cuando trabajando=true", () => {
    const mockCtx = {
      canvas: { width: 0, height: 0 },
      createImageData: vi.fn((w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h })),
      putImageData: vi.fn(),
      fillRect: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
    };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(mockCtx as unknown as CanvasRenderingContext2D);
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 101);
    const cancelSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => undefined);

    // 1. Reposo en los 3 mundos: 0 llamadas a requestAnimationFrame!
    for (const mundo of MUNDOS_VISUALES as readonly MundoVisual[]) {
      mockCtx.putImageData.mockClear();
      mockCtx.fillRect.mockClear();
      rafSpy.mockClear();

      const { unmount } = render(<AtmosferaDither mundo={mundo} trabajando={false} />);
      const canvas = screen.getByTestId("atmosfera-dither");
      expect(canvas).toHaveAttribute("data-mundo", mundo);
      expect(canvas).toHaveAttribute("data-trabajando", "false");
      expect(canvas).toHaveAttribute("aria-hidden", "true");
      expect(rafSpy).not.toHaveBeenCalled();
      if (mundo === "instrumento" || mundo === "prisma" || mundo === "marfil" || mundo === "papel") {
        expect(mockCtx.fillRect).toHaveBeenCalled();
      } else {
        expect(mockCtx.putImageData).toHaveBeenCalledTimes(1);
      }
      unmount();
    }

    // 2. Atenuada reduce opacidad para priorizar el texto de la conversación
    const { rerender, unmount } = render(<AtmosferaDither mundo="atardecer" trabajando={false} atenuada={true} />);
    const canvasAt = screen.getByTestId("atmosfera-dither");
    expect(canvasAt).toHaveAttribute("data-atenuada", "true");
    expect(Number((canvasAt as HTMLElement).style.opacity)).toBeLessThan(0.5);
    expect(rafSpy).not.toHaveBeenCalled();

    // 3. Al pasar a `trabajando={true}`, sí inicia el bucle rAF y lo cancela limpiamente al volver a reposo/desmontar
    rerender(<AtmosferaDither mundo="atardecer" trabajando={true} atenuada={false} />);
    expect(rafSpy).toHaveBeenCalledTimes(1);
    unmount();
    expect(cancelSpy).toHaveBeenCalledWith(101);
  });

  it("OrbePresencia: renderiza los 8 estados con puntos esféricos tramados y 0 bucle rAF en reposo/listo/direct-law", () => {
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 202);
    const cancelSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => undefined);

    for (const estado of ESTADOS_ORBE) {
      rafSpy.mockClear();
      const { container, unmount } = render(<OrbePresencia estado={estado} mundo="atardecer" tamano={56} />);
      const svg = screen.getByTestId("orbe-presencia");
      expect(svg).toHaveAttribute("data-estado", estado);
      expect(svg).toHaveAttribute("width", "56");
      expect(svg).toHaveAttribute("height", "56");
      const circulos = container.querySelectorAll("circle");
      expect(circulos.length).toBeGreaterThan(100);

      const esQuieto = estado === "reposo" || estado === "listo" || estado === "direct-law";
      if (esQuieto) {
        expect(svg).toHaveAttribute("data-animando", "false");
        expect(rafSpy).not.toHaveBeenCalled();
      } else {
        expect(svg).toHaveAttribute("data-animando", "true");
        expect(rafSpy).toHaveBeenCalledTimes(1);
      }
      unmount();
    }
    expect(cancelSpy).toHaveBeenCalled();
  });

  it("IconoCasa: renderiza los 7 iconos SVG reales (6 de @lobehub/icons-static-svg + emblema geométrico Esme)", () => {
    for (const casa of CASAS_IA) {
      const { container, unmount } = render(<IconoCasa casa={casa} tamano={20} />);
      const svg = screen.getByTestId(`icono-casa-${casa}`);
      expect(svg.tagName.toLowerCase()).toBe("svg");
      expect(svg).toHaveAttribute("width", "20");
      expect(svg).toHaveAttribute("height", "20");
      expect(svg).toHaveAttribute("aria-label", ETIQUETA_CASA[casa]);
      if (casa === "esme") {
        expect(container.querySelectorAll("polygon").length).toBe(6);
      } else {
        const paths = container.querySelectorAll("path");
        expect(paths.length, casa).toBeGreaterThanOrEqual(1);
        expect(paths[0]!.getAttribute("d")!.length, casa).toBeGreaterThan(20);
      }
      unmount();
    }
  });

  it("Red-Team: respeta prefers-reduced-motion (0 rAF incluso activo), firma visual distinta en los 8 estados y entradas malformadas seguras", () => {
    const mockCtx = {
      canvas: { width: 0, height: 0 },
      createImageData: vi.fn((w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h })),
      putImageData: vi.fn(),
      fillRect: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
    };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(mockCtx as unknown as CanvasRenderingContext2D);
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) =>
        ({
          matches: query.includes("prefers-reduced-motion"),
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        }) as unknown as MediaQueryList,
    );
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 303);

    // Con prefers-reduced-motion=reduce, 0 rAF incluso en estado activo
    const rAtm = render(<AtmosferaDither mundo="atardecer" trabajando={true} />);
    const rOrb = render(<OrbePresencia estado="trabajando" mundo="atardecer" tamano={Number.NaN} />);
    expect(rafSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId("orbe-presencia")).toHaveAttribute("data-animando", "false");
    expect(screen.getByTestId("orbe-presencia")).toHaveAttribute("width", "48");
    rAtm.unmount();
    rOrb.unmount();

    // Los 8 estados tienen firmas visuales distintas incluso en fotograma estático
    const firmas = new Set<string>();
    for (const estado of ESTADOS_ORBE) {
      const { container, unmount } = render(<OrbePresencia estado={estado} mundo="instrumento" tamano={48} />);
      const firma = Array.from(container.querySelectorAll("circle"))
        .map((c) => `${c.getAttribute("r")}:${c.getAttribute("fill")}`)
        .join("|");
      firmas.add(firma);
      unmount();
    }
    expect(firmas.size).toBe(ESTADOS_ORBE.length);

    // Entradas inválidas en tiempo de ejecución no rompen ni leen Object.prototype
    const rBadIcon = render(<IconoCasa casa={"__proto__" as never} tamano={-20} />);
    expect(screen.getByTestId("icono-casa-esme")).toHaveAttribute("width", "18");
    rBadIcon.unmount();
  });

  it("AtmosferaDither: al activar prefers-reduced-motion redibuja fotograma estático limpio y pausa en pestaña oculta (visibilitychange)", () => {
    const mockCtx = {
      canvas: { width: 0, height: 0 },
      createImageData: vi.fn((w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h })),
      putImageData: vi.fn(),
      fillRect: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
    };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(mockCtx as unknown as CanvasRenderingContext2D);

    let reduced = false;
    const motionListeners = new Set<() => void>();
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) =>
        ({
          get matches() {
            return query.includes("prefers-reduced-motion") ? reduced : false;
          },
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn((_ev: string, fn: () => void) => {
            motionListeners.add(fn);
          }),
          removeEventListener: vi.fn((_ev: string, fn: () => void) => {
            motionListeners.delete(fn);
          }),
          dispatchEvent: vi.fn(),
        }) as unknown as MediaQueryList,
    );

    let nextRafId = 500;
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => ++nextRafId);
    const cancelSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => undefined);

    let oculta = false;
    const origHidden = Object.getOwnPropertyDescriptor(document, "hidden");
    Object.defineProperty(document, "hidden", { configurable: true, get: () => oculta });

    try {
      const { unmount } = render(<AtmosferaDither mundo="instrumento" trabajando={true} />);
      // En estado activo inicial, dibuja el haz (createLinearGradient) e inicia rAF
      expect(mockCtx.createLinearGradient).toHaveBeenCalledTimes(1);
      expect(rafSpy).toHaveBeenCalledTimes(1);

      // 1. Ocultar pestaña -> pausa rAF (0 % CPU en segundo plano)
      oculta = true;
      document.dispatchEvent(new Event("visibilitychange"));
      expect(cancelSpy).toHaveBeenCalledWith(501);

      // 2. Volver a mostrar pestaña -> reanuda rAF
      oculta = false;
      document.dispatchEvent(new Event("visibilitychange"));
      expect(rafSpy).toHaveBeenCalledTimes(2);

      // 3. Activar prefers-reduced-motion dinámicamente -> detiene rAF y redibuja fotograma estático SIN haz naranja
      mockCtx.fillRect.mockClear();
      mockCtx.createLinearGradient.mockClear();
      reduced = true;
      for (const fn of motionListeners) fn();
      expect(cancelSpy).toHaveBeenCalledWith(502);
      expect(mockCtx.fillRect).toHaveBeenCalledTimes(1);
      expect(mockCtx.createLinearGradient).not.toHaveBeenCalled();

      unmount();
      expect(motionListeners.size).toBe(0);
    } finally {
      if (origHidden) {
        Object.defineProperty(document, "hidden", origHidden);
      } else {
        delete (document as unknown as Record<string, unknown>).hidden;
      }
    }
  });

  it("AtmosferaDither atardecer: preserva celdas Bayer cuadradas (1440×900 y 390×844), contraste AA+ detrás del titular y 0 bloques crema planos", () => {
    for (const [w, h] of [
      [1200, 900],
      [1440, 900],
      [390, 844],
    ] as const) {
      const { cw, ch } = calcularDimensionesTrama(w, h);
      expect(Math.abs(cw / ch - w / h), `aspecto ${w}x${h}`).toBeLessThan(0.03);
    }

    const lumTinta = luminanciaRelativa(PALETAS_MUNDOS.atardecer.tinta);

    for (const caso of [
      { nombre: "escritorio", w: 1200, h: 900, nxMin: 0.22, nxMax: 0.78 },
      { nombre: "movil", w: 390, h: 844, nxMin: 0.06, nxMax: 0.94 },
    ]) {
      let imagenCapturada: { data: Uint8ClampedArray; width: number; height: number } | null = null;
      const mockCtx = {
        canvas: { width: 0, height: 0 },
        createImageData: vi.fn((cw: number, ch: number) => ({
          data: new Uint8ClampedArray(cw * ch * 4),
          width: cw,
          height: ch,
        })),
        putImageData: vi.fn((img: { data: Uint8ClampedArray; width: number; height: number }) => {
          imagenCapturada = img;
        }),
        fillRect: vi.fn(),
        beginPath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        stroke: vi.fn(),
        createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
        fillStyle: "",
        strokeStyle: "",
        lineWidth: 1,
      };
      vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
        mockCtx as unknown as CanvasRenderingContext2D,
      );
      vi.spyOn(HTMLCanvasElement.prototype, "getBoundingClientRect").mockReturnValue({
        width: caso.w,
        height: caso.h,
        top: 0,
        left: 0,
        right: caso.w,
        bottom: caso.h,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      } as DOMRect);

      const { unmount } = render(<AtmosferaDither mundo="atardecer" trabajando={false} />);
      expect(imagenCapturada, caso.nombre).not.toBeNull();
      const img = imagenCapturada!;

      // 1. Celdas Bayer cuadradas reales en el canvas renderizado
      expect(Math.abs(img.width / img.height - caso.w / caso.h), caso.nombre).toBeLessThan(0.03);

      // 2. Contraste WCAG AA+ (>= 4.5:1) detrás de toda la franja del titular blanco
      const pyIni = Math.floor(img.height * 0.40);
      const pyFin = Math.ceil(img.height * 0.49);
      const pxIni = Math.floor(img.width * caso.nxMin);
      const pxFin = Math.ceil(img.width * caso.nxMax);
      let sumaLum = 0;
      let totalFranja = 0;
      let minContraste = Infinity;
      for (let py = pyIni; py <= pyFin; py++) {
        for (let px = pxIni; px < pxFin; px++) {
          const pos = (py * img.width + px) * 4;
          const lum =
            0.2126 * canalLineal(img.data[pos]!) +
            0.7152 * canalLineal(img.data[pos + 1]!) +
            0.0722 * canalLineal(img.data[pos + 2]!);
          sumaLum += lum;
          totalFranja++;
          const contraste = (Math.max(lumTinta, lum) + 0.05) / (Math.min(lumTinta, lum) + 0.05);
          if (contraste < minContraste) minContraste = contraste;
        }
      }
      const lumMedia = sumaLum / totalFranja;
      const contrasteMedio = (lumTinta + 0.05) / (lumMedia + 0.05);
      expect(contrasteMedio, `${caso.nombre} contraste medio titular`).toBeGreaterThanOrEqual(6.0);
      expect(minContraste, `${caso.nombre} contraste mínimo titular`).toBeGreaterThanOrEqual(4.5);

      // 3. Sin mancha crema plana masiva: el tono más claro (#F6C680) es un acento delicado (< 6 %)
      let pixelesClaros = 0;
      const totalPx = img.width * img.height;
      for (let i = 0; i < img.data.length; i += 4) {
        if (img.data[i]! >= 240 && img.data[i + 1]! >= 190) pixelesClaros++;
      }
      expect(pixelesClaros / totalPx, `${caso.nombre} proporción filo dorado`).toBeLessThan(0.06);

      unmount();
      vi.restoreAllMocks();
    }
  });
});
