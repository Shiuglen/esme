// La roseta: el sello de tu Esme. Es un grabado de líneas como el de un billete o un certificado (lo que se imprime para decir
// «esto es de fiar»), y se dibuja con tus IAs: cada IA es una banda trenzada, así que el dibujo es distinto para cada persona.
// No es un adorno: es el estado. En reposo está entera y quieta (0 animaciones). Mientras se trabaja, una luz la recorre.
// Si la comprobación no pasa, se queda en gris. Cuando pasa, se entinta de un trazo.
import { useEffect, useRef } from "react";
import { cn } from "./base";

export type EstadoRoseta = "reposo" | "trabajando" | "fallo" | "comprobado";
export type Banda = { radio: number; ancho: number; ondas: number; hilos: number; fase: number };

const LOBULOS = 12;
const HUECO = 0.3;
const BORDE = 0.93;
const MAX_BANDAS = 7;

function semilla(texto: string): number {
  let h = 2166136261;
  for (let i = 0; i < texto.length; i++) { h ^= texto.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Una banda por IA, de dentro afuera. Mismas IAs, mismo dibujo: no hay azar. Sin ninguna IA queda una sola banda, neutra. */
export function bandasDe(ids: readonly string[]): Banda[] {
  const lista = ids.length > 0 ? [...new Set(ids)].slice(0, MAX_BANDAS) : ["esme"];
  const ancho = (BORDE - HUECO) / lista.length;
  return lista.map((id, i) => {
    const s = semilla(id);
    return {
      radio: HUECO + ancho * (i + 0.5),
      ancho: ancho * 0.86,
      // Múltiplos de 6: casan con los doce lóbulos del contorno y la trenza cierra limpia.
      ondas: 6 * (2 + ((s >>> 3) % 4) + i),
      hilos: 5 + ((s >>> 9) % 4),
      fase: ((s >>> 14) % 360) * (Math.PI / 180),
    };
  });
}

const PASOS = 1440;
type Tintas = { iris: string[]; gris: string };

function trazar(ctx: CanvasRenderingContext2D, lado: number, bandas: readonly Banda[]): void {
  const c = lado / 2;
  const R = lado / 2 - 2;
  const linea = (r: (t: number) => number) => {
    ctx.beginPath();
    for (let p = 0; p <= PASOS; p++) {
      const t = (p / PASOS) * Math.PI * 2;
      const rr = r(t) * R;
      const x = c + rr * Math.cos(t - Math.PI / 2), y = c + rr * Math.sin(t - Math.PI / 2);
      if (p === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
  };
  // El contorno ondula más cuanto más afuera: la silueta es una flor de doce lóbulos, no un círculo.
  const lobulo = (radio: number, t: number) => 1 + 0.055 * radio * radio * Math.cos(LOBULOS * t);
  for (const b of bandas) {
    for (let k = 0; k < b.hilos; k++) {
      const desfase = b.fase + (k / b.hilos) * Math.PI * 2;
      linea((t) => b.radio * lobulo(b.radio, t) + (b.ancho / 2) * Math.cos(b.ondas * t + desfase));
    }
  }
  // El filo: una línea que sigue los lóbulos y otra de onda muy fina, como el cordón de una moneda.
  linea((t) => 0.985 * lobulo(1, t));
  linea((t) => (0.955 + 0.012 * Math.cos(96 * t)) * lobulo(1, t));
  // El corazón: una estrella trenzada pequeña. La mente, una sola.
  for (let k = 0; k < 6; k++) linea((t) => 0.15 + 0.085 * Math.cos(5 * t + (k / 6) * Math.PI * 2));
  linea(() => 0.262);
}

function pintar(lienzo: HTMLCanvasElement, bandas: readonly Banda[], tintas: Tintas, o: { modo: "entera" | "gris" | "luz" | "entintar"; angulo: number }): void {
  const ctx = lienzo.getContext("2d");
  if (!ctx) return;
  const lado = lienzo.width;
  const dpr = lado / (lienzo.clientWidth || lado);
  ctx.clearRect(0, 0, lado, lado);
  ctx.lineWidth = Math.max(0.6, 0.72 * dpr);
  ctx.lineJoin = "round";
  // Entintado «iris», como en los billetes: un solo paso de tinta que cambia de color a lo largo de la plancha.
  const iris = ctx.createLinearGradient(lado * 0.08, lado * 0.9, lado * 0.92, lado * 0.1);
  tintas.iris.forEach((color, i) => iris.addColorStop(i / (tintas.iris.length - 1), color));
  const cuna = (desde: number, hasta: number) => {
    const c = lado / 2;
    ctx.beginPath(); ctx.moveTo(c, c); ctx.arc(c, c, lado, desde - Math.PI / 2, hasta - Math.PI / 2); ctx.closePath(); ctx.clip();
  };
  if (o.modo === "entera") { ctx.strokeStyle = iris; ctx.globalAlpha = 0.92; trazar(ctx, lado, bandas); return; }
  ctx.strokeStyle = tintas.gris; ctx.globalAlpha = o.modo === "gris" ? 0.7 : 0.38;
  trazar(ctx, lado, bandas);
  if (o.modo === "gris") return;
  ctx.save();
  if (o.modo === "luz") cuna(o.angulo, o.angulo + Math.PI * 0.42); else cuna(0, o.angulo);
  ctx.strokeStyle = iris; ctx.globalAlpha = 1;
  trazar(ctx, lado, bandas);
  ctx.restore();
}

/** `ias`: los ids de las IAs de la persona (una banda por cada una). `estado` decide si está quieta, viva, en gris o entintándose. */
export function Roseta({ ias, estado, className, etiqueta }: { ias: readonly string[]; estado: EstadoRoseta; className?: string; etiqueta?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const previo = useRef<EstadoRoseta>(estado);
  const clave = ias.join("|");
  useEffect(() => {
    const lienzo = ref.current;
    if (!lienzo || !lienzo.getContext("2d")) return;
    const bandas = bandasDe(clave === "" ? [] : clave.split("|"));
    const quieto = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let cuadro = 0;
    let vivo = true;
    const tintas = (): Tintas => {
      const e = getComputedStyle(lienzo);
      const v = (n: string, def: string) => e.getPropertyValue(n).trim() || def;
      return { iris: [v("--iris-1", "#2B3FE6"), v("--iris-2", "#7A2BD6"), v("--iris-3", "#D4267A"), v("--iris-4", "#F08A1C")], gris: v("--tinta-3", "#6A6F8E") };
    };
    const medir = () => {
      const lado = Math.round(lienzo.clientWidth * Math.min(window.devicePixelRatio || 1, 2.5));
      if (lado > 0 && lienzo.width !== lado) { lienzo.width = lado; lienzo.height = lado; }
    };
    const fija = () => { medir(); pintar(lienzo, bandas, tintas(), { modo: estado === "fallo" ? "gris" : "entera", angulo: 0 }); };
    const veniaDe = previo.current;
    previo.current = estado;
    if (estado === "trabajando" && !quieto) {
      const inicio = performance.now();
      const paso = (ahora: number) => {
        if (!vivo) return;
        medir();
        pintar(lienzo, bandas, tintas(), { modo: "luz", angulo: ((ahora - inicio) / 5200) * Math.PI * 2 });
        cuadro = requestAnimationFrame(paso);
      };
      cuadro = requestAnimationFrame(paso);
    } else if (estado === "comprobado" && veniaDe !== "comprobado" && veniaDe !== "reposo" && !quieto) {
      // El único momento orquestado: al pasar la comprobación, la tinta recorre la plancha una vez y se queda.
      const inicio = performance.now();
      const paso = (ahora: number) => {
        if (!vivo) return;
        const t = Math.min(1, (ahora - inicio) / 1100);
        const suave = 1 - Math.pow(1 - t, 3);
        medir();
        if (t < 1) { pintar(lienzo, bandas, tintas(), { modo: "entintar", angulo: suave * Math.PI * 2 }); cuadro = requestAnimationFrame(paso); } else fija();
      };
      cuadro = requestAnimationFrame(paso);
    } else fija();
    const ro = new ResizeObserver(() => { if (estado !== "trabajando" || quieto) fija(); });
    ro.observe(lienzo);
    // Si cambia el tema, las tintas cambian: se vuelve a pintar.
    const mo = new MutationObserver(() => { if (estado !== "trabajando" || quieto) fija(); });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-tema"] });
    return () => { vivo = false; cancelAnimationFrame(cuadro); ro.disconnect(); mo.disconnect(); };
  }, [clave, estado]);
  return <canvas ref={ref} role="img" aria-label={etiqueta ?? "El sello de tu Esme"} data-testid="roseta" data-estado={estado} data-bandas={bandasDe(clave === "" ? [] : clave.split("|")).length} className={cn("aspect-square w-full", className)} />;
}
