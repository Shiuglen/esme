// El reloj de la app: solo se redibuja el texto que cuenta el tiempo, no la pantalla entera.
import { useEffect, useState } from "react";
import { hace, horaCorta } from "../logica/palabras";
import { Texto } from "./Texto";

/** La hora de ahora, refrescada cada `cada` ms. Con `fijo` (pruebas) no hay reloj. Úsalo solo en componentes pequeños. */
export function useAhora(fijo?: number, cada = 15_000): number {
  const [t, setT] = useState(() => Date.now());
  useEffect(() => {
    if (fijo !== undefined) return undefined;
    const i = setInterval(() => setT(Date.now()), cada);
    return () => clearInterval(i);
  }, [fijo, cada]);
  return fijo ?? t;
}

/** Verdadero cuando llega `vence`: un solo aviso a la hora exacta, sin reloj cada pocos segundos. */
export function useVencida(vence: number, fijo?: number): boolean {
  const [pasado, setPasado] = useState(() => vence <= Date.now());
  useEffect(() => {
    if (fijo !== undefined) return undefined;
    const falta = vence - Date.now();
    if (falta <= 0) { setPasado(true); return undefined; }
    setPasado(false);
    const i = setTimeout(() => setPasado(true), Math.min(falta, 2_000_000_000));
    return () => clearTimeout(i);
  }, [vence, fijo]);
  return fijo !== undefined ? vence <= fijo : pasado;
}

/** «Terminada · hace 12 minutos»: solo este texto se refresca. */
export function Hace({ ms, ahora, antes = "", despues = "" }: { ms: number; ahora?: number; antes?: string; despues?: string }) {
  const a = useAhora(ahora);
  return <Texto v="pie" suave>{antes}{hace(ms, a)}{despues}</Texto>;
}

/** «Tienes hasta las 14:05…» o «Se acabó el tiempo…». */
export function Plazo({ vence, ahora }: { vence: number; ahora?: number }) {
  const vencida = useVencida(vence, ahora);
  return <Texto v="pie" tenue>{vencida ? "Se acabó el tiempo: Esme lo tomará como un «no»." : `Tienes hasta las ${horaCorta(vence)}; si no contestas, Esme lo toma como un «no».`}</Texto>;
}
