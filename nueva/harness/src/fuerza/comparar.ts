// Antes y después sobre las MISMAS roturas: qué pasó de viva a atrapada (lo que el refuerzo ganó) y qué empeoró.
// Una rotura es «la misma» si tiene el mismo `id` (archivo, operador y contenido de la línea, no su número).
// Solo se comparan las que se juzgaron (atrapada o viva) en las dos medidas: lo que quedó sin juzgar no prueba nada.
import type { MedidaArchivo, ResultadoRotura, Rotura } from "./tipos.js";

export type ComparacionArchivo = {
  readonly archivo: string;
  readonly comunes: number;
  readonly atrapadasAntes: number;
  readonly atrapadasDespues: number;
  readonly porcentajeAntes: number | null;
  readonly porcentajeDespues: number | null;
};

export type ComparacionMedidas = {
  /** Roturas juzgadas en las dos medidas. */
  readonly comunes: number;
  readonly pasaronAAtrapadas: readonly Rotura[];
  readonly siguenVivas: readonly Rotura[];
  /** Estaban atrapadas y ahora están vivas: el cambio debilitó las pruebas o el código. */
  readonly seRompieron: readonly Rotura[];
  readonly siguenAtrapadas: number;
  readonly soloEnAntes: readonly Rotura[];
  readonly soloEnDespues: readonly Rotura[];
  readonly porcentajeAntes: number | null;
  readonly porcentajeDespues: number | null;
  /** porcentajeDespues − porcentajeAntes sobre las comunes; `null` si no hay ninguna. */
  readonly mejora: number | null;
  readonly porArchivo: readonly ComparacionArchivo[];
};

type Medida = { readonly archivos: readonly Pick<MedidaArchivo, "archivo" | "resultados">[] };

const indexar = (m: Medida): Map<string, ResultadoRotura> => {
  const r = new Map<string, ResultadoRotura>();
  for (const a of m.archivos) for (const x of a.resultados) r.set(x.rotura.id, x);
  return r;
};
const juzgada = (r: ResultadoRotura | undefined): r is ResultadoRotura => r !== undefined && r.estado !== "sin-juzgar";

export function compararMedidas(antes: Medida, despues: Medida): ComparacionMedidas {
  const A = indexar(antes), D = indexar(despues);
  const pasaron: Rotura[] = [], vivas: Rotura[] = [], rotas: Rotura[] = [], soloA: Rotura[] = [], soloD: Rotura[] = [];
  let siguenAtrapadas = 0, comunes = 0, atrapAntes = 0, atrapDespues = 0;
  const porArchivo = new Map<string, { comunes: number; a: number; d: number }>();

  for (const [id, a] of A) {
    const d = D.get(id);
    if (!d) { soloA.push(a.rotura); continue; }
    if (!juzgada(a) || !juzgada(d)) continue;
    comunes++;
    const f = porArchivo.get(a.rotura.archivo) ?? { comunes: 0, a: 0, d: 0 };
    f.comunes++;
    if (a.estado === "atrapada") { atrapAntes++; f.a++; }
    if (d.estado === "atrapada") { atrapDespues++; f.d++; }
    porArchivo.set(a.rotura.archivo, f);
    if (a.estado === "viva" && d.estado === "atrapada") pasaron.push(a.rotura);
    else if (a.estado === "viva") vivas.push(a.rotura);
    else if (d.estado === "viva") rotas.push(a.rotura);
    else siguenAtrapadas++;
  }
  for (const [id, d] of D) if (!A.has(id)) soloD.push(d.rotura);

  const pa = comunes === 0 ? null : atrapAntes / comunes;
  const pd = comunes === 0 ? null : atrapDespues / comunes;
  return {
    comunes,
    pasaronAAtrapadas: pasaron,
    siguenVivas: vivas,
    seRompieron: rotas,
    siguenAtrapadas,
    soloEnAntes: soloA,
    soloEnDespues: soloD,
    porcentajeAntes: pa,
    porcentajeDespues: pd,
    mejora: pa === null || pd === null ? null : pd - pa,
    porArchivo: [...porArchivo].map(([archivo, f]) => ({
      archivo, comunes: f.comunes, atrapadasAntes: f.a, atrapadasDespues: f.d,
      porcentajeAntes: f.comunes === 0 ? null : f.a / f.comunes, porcentajeDespues: f.comunes === 0 ? null : f.d / f.comunes,
    })),
  };
}
