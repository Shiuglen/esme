// El bucle cerrado: qué se le dice a la IA cuando la comprobación no pasa, y cómo se reconoce que el fallo es «el mismo».
// Puro: sin disco ni procesos. Lo usa el servidor al acabar cada turno verificado.
import type { ReciboComprobacion, ReciboVerificacion } from "./esquema.js";

const MAX_COMPROBACIONES = 5;
const MAX_SALIDA = 2000;
const ESTADO: Record<ReciboComprobacion["estado"], string> = {
  paso: "pasó", fallo: "falló", plazo: "se pasó de tiempo", "salida-excedida": "dio demasiada salida", "no-ejecutada": "no se ejecutó",
};

export const fallidas = (r: ReciboVerificacion): readonly ReciboComprobacion[] => r.comprobaciones.filter((c) => !c.paso);

/** Lo que recibe la IA: qué falló, con qué orden, con qué código y qué salió. Y la regla: se arregla el trabajo, no la comprobación. */
export function textoDeArreglo(r: ReciboVerificacion, intento: number, de: number): string {
  const malas = fallidas(r);
  const partes = malas.slice(0, MAX_COMPROBACIONES).map((c) => {
    const salida = c.salida.trim() === "" ? "(no dejó salida)" : c.salida.length > MAX_SALIDA ? `…${c.salida.slice(-MAX_SALIDA)}` : c.salida;
    return [
      `- «${c.nombre}»: ${ESTADO[c.estado]}${c.codigo === null ? "" : ` (código ${c.codigo})`}${c.motivo ? `. ${c.motivo}` : ""}`,
      `  Orden: ${c.orden}`,
      "  Últimas líneas de su salida:",
      ...salida.split("\n").map((l) => `    ${l}`),
    ].join("\n");
  });
  const resto = malas.length > MAX_COMPROBACIONES ? `\n(y ${malas.length - MAX_COMPROBACIONES} comprobaciones más que tampoco pasaron)` : "";
  return [
    `La comprobación no pasó (intento de arreglo ${intento} de ${de}). Esto es lo que falló:`,
    "",
    partes.join("\n") + resto,
    "",
    "Arregla la causa en el trabajo que hiciste. No cambies las pruebas ni la configuración de la comprobación para que pase: se comprueba con las de la carpeta original, no con las de la copia. Si crees que la comprobación está mal, no la toques: explica por qué y para.",
  ].join("\n");
}

/** Huella de un fallo: las mismas comprobaciones, con el mismo estado, código y salida (sin los tiempos, que cambian solos). */
export function huellaDeFallo(r: ReciboVerificacion): string {
  return fallidas(r).map((c) => `${c.id}\u0000${c.estado}\u0000${c.codigo}\u0000${c.salida.replace(/\d+(?:[.,]\d+)?\s*(?:ms|s)\b/g, "")}`).join("\u0001");
}
