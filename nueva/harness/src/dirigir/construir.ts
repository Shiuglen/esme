// Piezas del recibo que se arman igual en «dirigir» y al rehacer un recibo con medidas nuevas: una medición, un archivo medido y la fuerza fuera de muestra.
import { OPERADORES_RESERVADOS, type MedidaFuerza } from "../fuerza/index.js";
import type { FuerzaRecibo } from "./recibo.js";
import { sinDato } from "./tipos.js";

type Archivo = { archivo: string; estado: "medido" | "no-medido"; motivo?: string | undefined; total: number; atrapadas: number; vivas: number; sinJuzgar: number; juzgadas: number; porcentaje: number | null; intervalo: { bajo: number; alto: number }; candidatas?: number; limitadoPorTope?: boolean; equivalentes?: number };

export type Medicion = FuerzaRecibo["mediciones"][number];
export type ArchivoRecibo = FuerzaRecibo["despues"]["bruta"][number];

/** Lo que el recibo dice de UNA medición. */
export function medicionRecibo(etiqueta: string, m: MedidaFuerza, conjunto: "visible" | "reservada"): Medicion {
  return {
    etiqueta, conjunto, aislamiento: { ...m.aislamiento }, duracionMs: m.duracionMs, estrategia: m.estrategia, ...(m.orden ? { orden: m.orden } : {}),
    roturasJuzgadas: m.archivos.reduce((n, a) => n + a.juzgadas, 0), roturasSinJuzgar: m.archivos.reduce((n, a) => n + a.sinJuzgar, 0),
    ejecuciones: { ...m.ejecuciones }, baseApartadas: [...m.base.apartadas], baseAvisos: [...m.base.avisos], carpetaIntacta: m.huella.intacta, semilla: m.semilla, tope: m.tope,
  };
}

/** Un archivo medido, con cuántas roturas posibles había y si lo medido es solo una muestra (`cand` lo da quien las eligió; si no, lo que dice la medida). */
export function archivoRecibo(a: Archivo, cand?: { readonly candidatas: number; readonly limitadoPorTope?: boolean }): ArchivoRecibo {
  const candidatas = cand?.candidatas ?? a.candidatas ?? a.total;
  return {
    archivo: a.archivo, estado: a.estado, ...(a.motivo ? { motivo: a.motivo } : {}), total: a.total, atrapadas: a.atrapadas, vivas: a.vivas, sinJuzgar: a.sinJuzgar, juzgadas: a.juzgadas, porcentaje: a.porcentaje,
    intervalo: { bajo: a.intervalo.bajo, alto: a.intervalo.alto }, candidatas, limitadoPorTope: cand?.limitadoPorTope ?? a.limitadoPorTope ?? candidatas > a.total,
    ...(a.equivalentes !== undefined ? { equivalentes: a.equivalentes } : {}),
  };
}

type FueraDeMuestra = Extract<FuerzaRecibo["fueraDeMuestra"], { descripcion: string }>;

/** La fuerza fuera de muestra: lo que valían las pruebas antes (si se midió) y lo que valen después, con las roturas reservadas. */
export function fueraDeMuestraRecibo(o: {
  readonly antes?: MedidaFuerza | undefined; readonly despues: MedidaFuerza; readonly info: ReadonlyMap<string, { candidatas: number; elegidas: number }>;
  readonly liston: number; readonly semilla: number; readonly tope: number; readonly motivoSinAntes: string;
}): FueraDeMuestra {
  const archivo = (a: Archivo) => archivoRecibo(a, o.info.has(a.archivo) ? { candidatas: o.info.get(a.archivo)!.candidatas, limitadoPorTope: o.info.get(a.archivo)!.candidatas > a.total } : undefined);
  return {
    descripcion: "Roturas reservadas: las posibles que la lista visible dejó fuera por el tope y las de operadores que la lista no usa. La IA que escribió las pruebas nunca las vio.",
    semilla: o.semilla, tope: o.tope, operadores: [...OPERADORES_RESERVADOS],
    antes: o.antes ? { archivos: o.antes.archivos.map(archivo), veredicto: o.antes.veredicto.global } : sinDato(o.motivoSinAntes),
    despues: { archivos: o.despues.archivos.map(archivo), veredicto: { liston: o.liston, global: o.despues.veredicto.global, archivos: o.despues.veredicto.archivos.map((a) => ({ ...a })) } },
    vivas: o.despues.archivos.flatMap((a) => a.listaVivas).map((r) => ({ rotura: { ...r } })),
  };
}
