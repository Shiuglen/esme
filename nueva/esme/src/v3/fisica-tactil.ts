// Ronda 28 (`v3.28.0`) — Física táctil clean-room (integrador armónico RK4 + refracción especular de borde).
// Cero dependencias externas, invariante estricta de 0 rAF en reposo y respeto absoluto a `prefers-reduced-motion`.
import { useCallback, useEffect, useRef, useState } from "react";
import type React from "react";

export interface ParametrosResorteRk4 {
  readonly rigidez: number;
  readonly amortiguamiento: number;
  readonly masa: number;
}

export interface EstadoResorteRk4 {
  readonly x: number;
  readonly v: number;
}

export const PRESETS_RESORTE = {
  /** Tacto seco tipo interruptor mecánico (Teenage Engineering / Linear). */
  teclaMecanica: { rigidez: 420, amortiguamiento: 34, masa: 1 } as const,
  /** Transición suave críticamente amortiguada para paneles y tarjetas. */
  panelSuave: { rigidez: 260, amortiguamiento: 28, masa: 1 } as const,
  /** Pulso orgánico con ligero rebote para victorias de verificación. */
  pulsoVital: { rigidez: 310, amortiguamiento: 20, masa: 1 } as const,
} satisfies Record<string, ParametrosResorteRk4>;

/**
 * Integrador Runge-Kutta de 4.º orden (RK4) para oscilador armónico amortiguado:
 * `a(x, v) = (-k * (x - objetivo) - c * v) / m`.
 */
export function integrarResorteRk4(
  estado: EstadoResorteRk4,
  objetivo: number,
  dtSegundos: number,
  params: ParametrosResorteRk4 = PRESETS_RESORTE.panelSuave,
): EstadoResorteRk4 {
  const dt = Math.max(0.001, Math.min(0.05, dtSegundos));
  const { rigidez: k, amortiguamiento: c, masa: m } = params;
  const invM = 1 / Math.max(0.05, m);

  const acel = (x: number, v: number): number => (-k * (x - objetivo) - c * v) * invM;

  const k1x = estado.v;
  const k1v = acel(estado.x, estado.v);

  const k2x = estado.v + 0.5 * dt * k1v;
  const k2v = acel(estado.x + 0.5 * dt * k1x, estado.v + 0.5 * dt * k1v);

  const k3x = estado.v + 0.5 * dt * k2v;
  const k3v = acel(estado.x + 0.5 * dt * k2x, estado.v + 0.5 * dt * k2v);

  const k4x = estado.v + dt * k3v;
  const k4v = acel(estado.x + dt * k3x, estado.v + dt * k3v);

  const xNuevo = estado.x + (dt / 6) * (k1x + 2 * k2x + 2 * k3x + k4x);
  const vNuevo = estado.v + (dt / 6) * (k1v + 2 * k2v + 2 * k3v + k4v);

  if (Math.abs(xNuevo - objetivo) < 0.005 && Math.abs(vNuevo) < 0.005) {
    return { x: objetivo, v: 0 };
  }
  return { x: xNuevo, v: vNuevo };
}

function prefiereMovimientoReducido(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return true;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Hook de valor numérico animado por resorte RK4.
 * Se detiene automáticamente al converger: garantiza 0 ciclos `requestAnimationFrame` en reposo.
 */
export function usarResorteValor(
  objetivo: number,
  params: ParametrosResorteRk4 = PRESETS_RESORTE.panelSuave,
): number {
  const [valor, setValor] = useState(objetivo);
  const estadoRef = useRef<EstadoResorteRk4>({ x: objetivo, v: 0 });

  useEffect(() => {
    if (prefiereMovimientoReducido() || typeof requestAnimationFrame !== "function") {
      estadoRef.current = { x: objetivo, v: 0 };
      setValor(objetivo);
      return;
    }
    if (Math.abs(estadoRef.current.x - objetivo) < 0.005 && Math.abs(estadoRef.current.v) < 0.005) {
      return;
    }

    let activo = true;
    let rafId = 0;
    let ultimoMs = performance.now();

    const paso = (ahoraMs: number) => {
      if (!activo) return;
      const dt = Math.min(0.033, Math.max(0.004, (ahoraMs - ultimoMs) / 1000));
      ultimoMs = ahoraMs;
      const sig = integrarResorteRk4(estadoRef.current, objetivo, dt, params);
      estadoRef.current = sig;
      setValor(sig.x);
      if (sig.x !== objetivo || sig.v !== 0) {
        rafId = requestAnimationFrame(paso);
      }
    };

    rafId = requestAnimationFrame(paso);
    return () => {
      activo = false;
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [objetivo, params]);

  return valor;
}

export interface ResultadoLuzEspecular {
  readonly onPointerMove: (e: React.PointerEvent<HTMLElement>) => void;
  readonly onPointerLeave: (e: React.PointerEvent<HTMLElement>) => void;
  readonly estiloLuz: React.CSSProperties;
}

/**
 * Refractor especular de borde sensible al puntero (cero rAF en reposo, cero re-renders).
 * Actualiza variables CSS `--luz-x`, `--luz-y` y `--luz-op` directamente en el nodo DOM.
 */
export function usarLuzEspecular(colorBrillo = "rgba(240, 115, 54, 0.16)"): ResultadoLuzEspecular {
  const onPointerMove = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (prefiereMovimientoReducido()) return;
    const el = e.currentTarget;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.round(e.clientX - rect.left);
    const y = Math.round(e.clientY - rect.top);
    el.style.setProperty("--luz-x", `${x}px`);
    el.style.setProperty("--luz-y", `${y}px`);
    el.style.setProperty("--luz-op", "1");
  }, []);

  const onPointerLeave = useCallback((e: React.PointerEvent<HTMLElement>) => {
    e.currentTarget.style.setProperty("--luz-op", "0");
  }, []);

  const estiloLuz: React.CSSProperties = {
    backgroundImage: `radial-gradient(280px circle at var(--luz-x, 50%) var(--luz-y, 0%), ${colorBrillo}, transparent 68%)`,
    backgroundBlendMode: "normal",
  };

  return { onPointerMove, onPointerLeave, estiloLuz };
}
