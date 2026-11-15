// Quien contesta a las aprobaciones desde la línea de órdenes. Falla cerrado: sin terminal, EOF, plazo o señal => denegar.
import { createInterface } from "node:readline";
import type { Aprobador, PeticionAprobacion, ResultadoAprobacion } from "../contratos/index.js";

export const aprobadorSinTerminal: Aprobador = {
  async pedir(): Promise<ResultadoAprobacion> {
    return { respuesta: "denegar", razon: "no hay terminal para preguntar (se deniega: falla cerrado)" };
  },
};

/** Aprobador que contesta siempre lo mismo (solo para pruebas: `--permitir-ejecutar`). */
export const aprobadorQueAcepta: Aprobador = { async pedir(): Promise<ResultadoAprobacion> { return { respuesta: "permitir-una-vez" }; } };

export function crearAprobadorTerminal(o: { entrada: NodeJS.ReadableStream; salida: NodeJS.WritableStream }): Aprobador {
  return {
    async pedir(p: PeticionAprobacion, senal: AbortSignal): Promise<ResultadoAprobacion> {
      const ofrece = p.respuestasPosibles.includes("permitir-prefijo");
      o.salida.write(
        `\n¿Permitir esta llamada?\n  herramienta: ${p.herramienta}\n${p.orden !== undefined ? `  orden: ${p.orden}\n` : ""}  motivo: ${p.motivo}\n  perfil: ${p.perfil}${p.red ? " + red" : ""}\n` +
        `  [u] una vez${ofrece ? `   [s] siempre «${p.prefijo!.join(" ")}» en esta sesión` : ""}   [n] denegar (por defecto)\n`,
      );
      const rl = createInterface({ input: o.entrada, output: o.salida, terminal: false });
      const cerrar = () => rl.close();
      senal.addEventListener("abort", cerrar, { once: true });
      try {
        const resp = await new Promise<string>((res) => {
          rl.once("close", () => res("n"));
          rl.question("> ", (r) => res(r));
        });
        const t = resp.trim().toLowerCase();
        if (t === "u" || t === "una vez" || t === "si" || t === "sí") return { respuesta: "permitir-una-vez" };
        if ((t === "s" || t === "siempre") && ofrece) return { respuesta: "permitir-prefijo" };
        return { respuesta: "denegar", razon: "la persona denegó" };
      } finally { senal.removeEventListener("abort", cerrar); rl.close(); }
    },
  };
}
