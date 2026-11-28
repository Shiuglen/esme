// Lo que la persona puede decidir al final, con los datos que lo respaldan y la orden que lo hace. Puro: lo comparten `dirigir` y quien rehaga un recibo.
import path from "node:path";
import { porcentaje } from "./formato.js";
import type { ReciboDirigir } from "./recibo.js";
import type { Veredicto } from "./veredicto.js";

export type EntradaDecisiones = {
  readonly id: string;
  readonly datos: string;
  readonly datosExplicitos: boolean;
  readonly liston: number;
  /** Hay una copia pendiente de aplicar o descartar. */
  readonly hayCopia: boolean;
  readonly sinCambio: boolean;
  readonly veredicto: Pick<Veredicto, "nivel" | "titulo" | "razones">;
  readonly errorDeLaIA: boolean;
  /** Roturas que siguen vivas dentro de muestra (las de fuera de muestra no se le enseñan a la IA). */
  readonly vivasQuedan: number;
  readonly sinContestar: number;
  readonly siguienteIA: string | undefined;
};

export function construirDecisiones(e: EntradaDecisiones): ReciboDirigir["decisiones"] {
  const orden = (verbo: string) => `esme-dirigir ${verbo} ${e.id}${e.datosExplicitos ? ` --datos ${JSON.stringify(path.resolve(e.datos))}` : ""}`;
  const nivel = e.veredicto.nivel;
  return [
    {
      id: "aplicar", etiqueta: "Aplicar el cambio a tu carpeta", disponible: e.hayCopia && !e.sinCambio && nivel !== "no-paso",
      dato: nivel === "comprobado-con-fuerza"
        ? `Pasa las pruebas, llega al listón del ${porcentaje(e.liston)} fuera de muestra y el lector no dejó objeciones sin contestar${e.veredicto.titulo.endsWith("misma casa") ? " (aunque el lector es de la misma casa que el autor)" : ""}. El cambio queda también en cambio.diff.`
        : nivel === "comprobado-verde-flojo" ? `Pasa las pruebas, pero ${e.veredicto.razones.filter((r) => r.cumple !== true && r.criterio !== "a").map((r) => r.texto).join(" ")}` : "No se puede aplicar: no pasó.",
      orden: orden("aplicar"),
    },
    { id: "descartar", etiqueta: "Descartar la copia", disponible: e.hayCopia, dato: "Borra la copia de trabajo; tu carpeta no se toca.", orden: orden("descartar") },
    {
      id: "reforzar", etiqueta: "Reforzar otra vuelta", disponible: e.hayCopia && !e.errorDeLaIA && (e.vivasQuedan > 0 || e.sinContestar > 0),
      dato: e.vivasQuedan > 0 || e.sinContestar > 0
        ? `${e.vivasQuedan} ${e.vivasQuedan === 1 ? "rotura sigue viva" : "roturas siguen vivas"} dentro de muestra${e.sinContestar > 0 ? ` y ${e.sinContestar} ${e.sinContestar === 1 ? "objeción" : "objeciones"} sin contestar` : ""}. Las de fuera de muestra no se le enseñan a la IA.`
        : "No queda nada que reforzar dentro de muestra.",
      orden: orden("reforzar"),
    },
    { id: "otra", etiqueta: "Que lo intente otra IA", disponible: e.siguienteIA !== undefined, dato: e.siguienteIA ? `La siguiente de la escalera es ${e.siguienteIA}. Empieza de cero en otra copia; esta se queda como está.` : "No queda otra IA en la escalera.", orden: orden("otra") },
  ];
}
