// Números honrados: cuántas roturas se atraparon, con el intervalo de Wilson al 95 % para que nadie lea «4 de 9» como una nota exacta,
// y el veredicto frente al listón. Nada de esto se escribe a mano: sale de los resultados de cada rotura.
import {
  type Intervalo, type MedidaArchivo, type MotivoNoMedido, type ResultadoRotura, type Rotura,
  type VeredictoArchivo, type VeredictoListon, type VeredictoListonMedida, LISTON_POR_DEFECTO,
} from "./tipos.js";

const Z95 = 1.959963984540054;

/** Intervalo de Wilson para `exitos` de `n`. Con n = 0 no dice nada: de 0 a 1. */
export function intervaloWilson(exitos: number, n: number, z: number = Z95): Intervalo {
  if (!Number.isInteger(exitos) || !Number.isInteger(n) || exitos < 0 || n < 0 || exitos > n) throw new RangeError(`intervaloWilson: ${exitos} de ${n} no tiene sentido`);
  if (n === 0) return { bajo: 0, alto: 1 };
  const p = exitos / n;
  const z2 = z * z;
  const denominador = 1 + z2 / n;
  const centro = (p + z2 / (2 * n)) / denominador;
  const mitad = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denominador;
  // con todos los casos a favor (o ninguno) el extremo es exacto: sin esto, el redondeo deja 0,9999999999999999
  return { bajo: exitos === 0 ? 0 : Math.max(0, centro - mitad), alto: exitos === n ? 1 : Math.min(1, centro + mitad) };
}

export type ExtraArchivo = {
  readonly candidatas?: number;
  readonly limitadoPorTope?: boolean;
  readonly estado?: "medido" | "no-medido";
  readonly motivo?: MotivoNoMedido;
  readonly detalleMotivo?: string;
};

/** Resume los resultados de un archivo: cuántas atrapadas, vivas y sin juzgar; el porcentaje sobre las juzgadas; su intervalo; las vivas. */
export function resumirArchivo(archivo: string, resultados: readonly ResultadoRotura[], extra: ExtraArchivo = {}): MedidaArchivo {
  const atrapadas = resultados.filter((r) => r.estado === "atrapada").length;
  const vivas = resultados.filter((r) => r.estado === "viva");
  const sinJuzgar = resultados.filter((r) => r.estado === "sin-juzgar");
  const juzgadas = atrapadas + vivas.length;
  const sinJuzgarPorMotivo: Record<string, number> = {};
  for (const r of sinJuzgar) sinJuzgarPorMotivo[r.motivo ?? "error"] = (sinJuzgarPorMotivo[r.motivo ?? "error"] ?? 0) + 1;
  return {
    archivo,
    estado: extra.estado ?? "medido",
    ...(extra.motivo ? { motivo: extra.motivo } : {}),
    ...(extra.detalleMotivo ? { detalleMotivo: extra.detalleMotivo } : {}),
    total: resultados.length,
    atrapadas,
    vivas: vivas.length,
    sinJuzgar: sinJuzgar.length,
    juzgadas,
    porcentaje: juzgadas === 0 ? null : atrapadas / juzgadas,
    intervalo: intervaloWilson(atrapadas, juzgadas),
    listaVivas: vivas.map((r): Rotura => r.rotura),
    sinJuzgarPorMotivo,
    resultados,
    candidatas: extra.candidatas ?? resultados.length,
    limitadoPorTope: extra.limitadoPorTope ?? false,
  };
}

const PESO: Record<VeredictoListon, number> = { llega: 0, "llega-sin-margen": 1, "no-llega": 2, "sin-medir": 3 };

/**
 * Frente al listón (de 0 a 1):
 *  - «llega»: el porcentaje y también el extremo bajo del intervalo pasan el listón (hay margen).
 *  - «llega-sin-margen»: el porcentaje lo pasa pero el intervalo no lo asegura (pocas roturas, o justo en el borde).
 *  - «no-llega»: el porcentaje no lo pasa.
 *  - «sin-medir»: no se juzgó ninguna rotura.
 * El global es el peor de los archivos.
 */
export function evaluarListon(medida: { readonly archivos: readonly MedidaArchivo[] }, liston: number = LISTON_POR_DEFECTO): VeredictoListonMedida {
  const archivos: VeredictoArchivo[] = medida.archivos.map((a) => {
    let veredicto: VeredictoListon;
    if (a.porcentaje === null) veredicto = "sin-medir";
    else if (a.porcentaje < liston) veredicto = "no-llega";
    else if (a.intervalo.bajo >= liston) veredicto = "llega";
    else veredicto = "llega-sin-margen";
    return { archivo: a.archivo, veredicto, porcentaje: a.porcentaje, cotaBaja: a.intervalo.bajo };
  });
  let global: VeredictoListon = "llega";
  if (archivos.length === 0) global = "sin-medir";
  for (const a of archivos) if (PESO[a.veredicto] > PESO[global]) global = a.veredicto;
  return { liston, archivos, global };
}
