import type React from "react";
import { useEffect, useMemo, useState } from "react";
import { PALETAS_MUNDOS, type MundoVisual } from "./AtmosferaDither";

export type EstadoOrbe =
  | "reposo"
  | "pensando"
  | "trabajando"
  | "verificando"
  | "necesita"
  | "relevo"
  | "direct-law"
  | "listo";

export const ESTADOS_ORBE: readonly EstadoOrbe[] = [
  "reposo",
  "pensando",
  "trabajando",
  "verificando",
  "necesita",
  "relevo",
  "direct-law",
  "listo",
] as const;

export const ETIQUETA_ESTADO_ORBE: Readonly<Record<EstadoOrbe, string>> = Object.freeze({
  reposo: "Esme en reposo",
  pensando: "Esme pensando",
  trabajando: "Esme trabajando",
  verificando: "Esme verificando resultados",
  necesita: "Esme te necesita para decidir",
  relevo: "Esme cambiando de modelo",
  "direct-law": "Ley Directa activa: control manual",
  listo: "Resultado listo y verificado",
});

export interface PropsOrbePresencia {
  readonly estado: EstadoOrbe;
  readonly mundo: MundoVisual;
  readonly tamano?: number;
  readonly className?: string;
}

// Matriz ordenada de Bayer 4×4 para tramado esférico nítido (inspirado en dither-orb.png MIT)
const BAYER_4X4: readonly (readonly number[])[] = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

const ESTADOS_ACTIVOS = new Set<EstadoOrbe>(["pensando", "trabajando", "verificando", "necesita", "relevo"]);

type PuntoEsferaBase = {
  readonly gx: number;
  readonly gy: number;
  readonly nx: number; // -1..1
  readonly ny: number; // -1..1
  readonly nz: number; // 0..1 (hemisferio frontal)
  readonly rDist: number;
  readonly bayer: number; // 0..1
};

const REJILLA_LADO = 15;

// Precomputa la retícula esférica determinista una sola vez
const PUNTOS_ESFERA_BASE: readonly PuntoEsferaBase[] = (() => {
  const lista: PuntoEsferaBase[] = [];
  const centro = (REJILLA_LADO - 1) / 2;
  const radio = centro + 0.35;
  for (let gy = 0; gy < REJILLA_LADO; gy++) {
    for (let gx = 0; gx < REJILLA_LADO; gx++) {
      const nx = (gx - centro) / radio;
      const ny = (gy - centro) / radio;
      const r2 = nx * nx + ny * ny;
      if (r2 > 0.98) continue;
      const nz = Math.sqrt(Math.max(0, 1 - r2));
      const bayer = (BAYER_4X4[gy & 3]![gx & 3]! + 0.5) / 16;
      lista.push({ gx, gy, nx, ny, nz, rDist: Math.sqrt(r2), bayer });
    }
  }
  return lista;
})();

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function prefiereMovimientoReducido(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function calcularColorEstado(estado: EstadoOrbe, mundo: MundoVisual): { readonly primario: string; readonly secundario: string } {
  const pal = PALETAS_MUNDOS[mundo];
  switch (estado) {
    case "reposo":
      return { primario: pal.tinta, secundario: pal.tintaSuave };
    case "pensando":
      return { primario: pal.tinta, secundario: pal.acento };
    case "trabajando":
      return { primario: pal.acento, secundario: pal.tinta };
    case "verificando":
      return { primario: pal.exito, secundario: pal.tinta };
    case "necesita":
      return { primario: pal.aviso, secundario: pal.tinta };
    case "relevo":
      return { primario: pal.acento, secundario: pal.exito };
    case "direct-law":
      return { primario: pal.alerta, secundario: pal.tintaTenue };
    case "listo":
      return { primario: pal.exito, secundario: pal.tinta };
  }
}

function normalizarEstado(estado: EstadoOrbe): EstadoOrbe {
  return Object.prototype.hasOwnProperty.call(ETIQUETA_ESTADO_ORBE, estado) ? estado : "reposo";
}

function normalizarMundo(mundo: MundoVisual): MundoVisual {
  return Object.prototype.hasOwnProperty.call(PALETAS_MUNDOS, mundo) ? mundo : "atardecer";
}

function normalizarTamano(tamano: number | undefined, defecto: number): number {
  if (typeof tamano !== "number" || !Number.isFinite(tamano) || tamano <= 0) return defecto;
  return Math.min(512, Math.max(8, Math.round(tamano)));
}

/**
 * Orbe esférico de puntos tramados (inspirado en `dither-orb.png` MIT) de 8 estados en SVG determinista.
 * Completamente quieto en `reposo`, `listo` y `direct-law` (0 bucles `rAF` ni spinners genéricos).
 */
export function OrbePresencia({
  estado,
  mundo,
  tamano = 48,
  className,
}: PropsOrbePresencia): React.JSX.Element {
  const estadoSeguro = normalizarEstado(estado);
  const mundoSeguro = normalizarMundo(mundo);
  const tamanoSeguro = normalizarTamano(tamano, 48);

  const [fase, setFase] = useState(0);
  const [reducido, setReducido] = useState<boolean>(() => prefiereMovimientoReducido());
  const [oculta, setOculta] = useState<boolean>(
    () => typeof document !== "undefined" && Boolean(document.hidden),
  );

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mql = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducido(mql.matches);
    const onChange = (ev: MediaQueryListEvent): void => setReducido(ev.matches);
    mql.addEventListener?.("change", onChange);
    return () => {
      mql.removeEventListener?.("change", onChange);
    };
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const onVisibility = (): void => setOculta(Boolean(document.hidden));
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const debeAnimar = ESTADOS_ACTIVOS.has(estadoSeguro) && !reducido && !oculta;

  useEffect(() => {
    if (!debeAnimar) {
      setFase(0);
      return;
    }
    let rafId = 0;
    let cancelado = false;
    let ultimoMs = 0;
    let t = 0;
    const INTERVALO_MS = 55; // ~18 fps serenos

    const tick = (ahoraMs: number): void => {
      if (cancelado) return;
      if (ultimoMs === 0 || ahoraMs - ultimoMs >= INTERVALO_MS) {
        ultimoMs = ahoraMs;
        t += 0.14;
        setFase(t);
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);

    return () => {
      cancelado = true;
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [debeAnimar]);

  const { primario, secundario } = calcularColorEstado(estadoSeguro, mundoSeguro);

  const puntos = useMemo(() => {
    const paso = 100 / (REJILLA_LADO + 1);
    // Vector de luz 3D según estado
    let lx = -0.62;
    let ly = -0.58;
    let lz = 0.53;

    if (estadoSeguro === "pensando") {
      lx = Math.cos(fase) * 0.78;
      ly = Math.sin(fase) * 0.62;
      lz = 0.48;
    } else if (estadoSeguro === "trabajando") {
      lx = Math.cos(fase * 1.2) * 0.55;
      ly = -0.45 + Math.sin(fase * 0.8) * 0.25;
      lz = 0.70;
    } else if (estadoSeguro === "relevo") {
      lx = Math.cos(fase * 1.5) * 0.88;
      ly = -0.18;
      lz = 0.44;
    } else if (estadoSeguro === "listo") {
      lx = -0.25;
      ly = -0.65;
      lz = 0.72;
    }

    return PUNTOS_ESFERA_BASE.map((p) => {
      const difusa = Math.max(0, p.nx * lx + p.ny * ly + p.nz * lz);
      let intensidad = 0.16 + difusa * 0.84;
      let usarAcento = false;

      if (estadoSeguro === "trabajando") {
        const onda = Math.sin(p.rDist * 7.5 - fase * 2.2) * 0.28;
        intensidad = clamp01(0.28 + difusa * 0.55 + onda);
        usarAcento = onda > 0.08;
      } else if (estadoSeguro === "verificando") {
        const bandaY = Math.sin(fase * 1.3) * 0.85;
        const distBanda = Math.abs(p.ny - bandaY);
        const haz = distBanda < 0.34 ? (1 - distBanda / 0.34) * 0.65 : 0;
        intensidad = clamp01(0.20 + difusa * 0.48 + haz);
        usarAcento = haz > 0.22;
      } else if (estadoSeguro === "necesita") {
        const pulso = 0.5 + 0.5 * Math.sin(fase * 1.6);
        const nucleo = clamp01(1 - p.rDist * 1.15);
        intensidad = clamp01(0.24 + difusa * 0.45 + nucleo * (0.25 + 0.30 * pulso));
        usarAcento = nucleo > 0.35;
      } else if (estadoSeguro === "relevo") {
        const frontera = Math.sin(fase * 1.5) * 0.45;
        usarAcento = p.nx > frontera;
        intensidad = clamp01(0.22 + difusa * 0.65 + (Math.abs(p.nx - frontera) < 0.22 ? 0.25 : 0));
      } else if (estadoSeguro === "direct-law") {
        // Anillo ecuatorial rígido de control manual (quieto, austero e inconfundible)
        const enBanda = Math.abs(p.ny) < 0.22;
        const enBorde = p.rDist > 0.74;
        intensidad = enBanda || enBorde ? 0.92 : 0.18 + difusa * 0.28;
        usarAcento = enBanda || enBorde;
      } else if (estadoSeguro === "listo") {
        usarAcento = difusa > 0.45;
        intensidad = clamp01(0.24 + difusa * 0.76);
      } else if (estadoSeguro === "pensando") {
        usarAcento = difusa > 0.58;
      }

      // Tramado Bayer 4×4: modula radio y visibilidad del punto
      const tramado = intensidad + (p.bayer - 0.5) * 0.34;
      const radioPunto = tramado < 0.14 ? 0.55 : Math.min(2.65, 0.75 + tramado * 1.85);
      const opacidadPunto = clamp01(0.24 + tramado * 0.78);

      return {
        clave: `${p.gx}-${p.gy}`,
        cx: Number(((p.gx + 1) * paso).toFixed(2)),
        cy: Number(((p.gy + 1) * paso).toFixed(2)),
        r: Number(radioPunto.toFixed(2)),
        fill: usarAcento ? primario : secundario,
        opacity: Number(opacidadPunto.toFixed(2)),
      };
    });
  }, [estadoSeguro, fase, primario, secundario]);

  return (
    <svg
      width={tamanoSeguro}
      height={tamanoSeguro}
      viewBox="0 0 100 100"
      role="img"
      aria-label={ETIQUETA_ESTADO_ORBE[estadoSeguro]}
      data-testid="orbe-presencia"
      data-estado={estadoSeguro}
      data-mundo={mundoSeguro}
      data-animando={debeAnimar ? "true" : "false"}
      className={className}
      style={{ display: "block", flex: "none", backgroundColor: "transparent" }}
    >
      <title>{ETIQUETA_ESTADO_ORBE[estadoSeguro]}</title>
      {puntos.map((pt) => (
        <circle key={pt.clave} cx={pt.cx} cy={pt.cy} r={pt.r} fill={pt.fill} fillOpacity={pt.opacity} />
      ))}
    </svg>
  );
}
