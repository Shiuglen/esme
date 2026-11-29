import { useEffect, useState } from "react";
/** La hora, solo mientras `activo` (el trabajo en marcha o una cuenta atrás): en reposo no corre ningún reloj. */
export function useAhora(activo: boolean, cada = 1000): number {
  const [t, setT] = useState(() => Date.now());
  useEffect(() => {
    if (!activo) return;
    setT(Date.now());
    const i = setInterval(() => setT(Date.now()), cada);
    return () => clearInterval(i);
  }, [activo, cada]);
  return activo ? t : Date.now();
}
