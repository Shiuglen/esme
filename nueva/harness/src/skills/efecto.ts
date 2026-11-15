// El efecto de una skill: ¿ayuda de verdad? Se compara la MISMA lista de tareas guardadas con ella y sin ella, con un juez
// DETERMINISTA (pasa o no pasa la comprobación; fichas gastadas), no con un modelo que opine. Cada comparación queda en un registro
// (JSONL que solo crece) y de ahí sale el estado: sin-medir, activa o para-retirar con su motivo.
// Regla (fijada antes de medir, no ajustada después): la skill se queda si sube la tasa de aciertos, o si iguala la tasa y baja las
// fichas al menos un `margenFichas` (10 %). Si no, se marca para retirar. Una skill con aciertos peores se retira aunque ahorre fichas.
// Idea: Library Drift (arXiv 2605.22148) midió +0,0 puntos para las skills escritas por un modelo frente a +16,2 de las humanas, y que
// un juez blando estropea la retirada; Ratchet/Memento-Skills. El registro y la regla son propios.
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

export type TareaGuardada = { readonly id: string; readonly tarea: string };
export type ResultadoTarea = { readonly paso: boolean; readonly fichas: number };
/** Corre UNA tarea con o sin la skill y dice si pasó su comprobación y cuántas fichas gastó (el modelo falso en las pruebas). */
export type EjecutorTarea = (t: TareaGuardada, conSkill: boolean) => Promise<ResultadoTarea>;

export type Comparacion = {
  readonly skill: string;
  readonly en: number;
  readonly tareas: number;
  readonly con: { readonly aciertos: number; readonly fichas: number };
  readonly sin: { readonly aciertos: number; readonly fichas: number };
  readonly veredicto: "mantener" | "retirar";
  readonly motivo: string;
};

export type EstadoSkill = { readonly estado: "sin-medir" | "activa" | "para-retirar"; readonly motivo?: string; readonly ultima?: Comparacion };

export async function compararSkill(skill: string, tareas: readonly TareaGuardada[], ejecutar: EjecutorTarea, o: { margenFichas?: number; ahora?: () => number } = {}): Promise<Comparacion> {
  if (tareas.length === 0) throw new Error("hacen falta tareas guardadas para comparar");
  const margen = o.margenFichas ?? 0.1;
  const acum = { con: { aciertos: 0, fichas: 0 }, sin: { aciertos: 0, fichas: 0 } };
  for (const t of tareas) {
    for (const conSkill of [false, true]) {
      const r = await ejecutar(t, conSkill);
      const x = conSkill ? acum.con : acum.sin;
      if (r.paso) x.aciertos++;
      x.fichas += r.fichas;
    }
  }
  const n = tareas.length;
  let veredicto: Comparacion["veredicto"];
  let motivo: string;
  const pct = (x: number) => `${Math.round((x / n) * 100)} %`;
  if (acum.con.aciertos > acum.sin.aciertos) { veredicto = "mantener"; motivo = `con ella pasan ${pct(acum.con.aciertos)} de las tareas y sin ella ${pct(acum.sin.aciertos)}`; }
  else if (acum.con.aciertos === acum.sin.aciertos && acum.sin.fichas > 0 && acum.con.fichas <= acum.sin.fichas * (1 - margen)) { veredicto = "mantener"; motivo = `mismos aciertos (${pct(acum.con.aciertos)}) y ${Math.round((1 - acum.con.fichas / acum.sin.fichas) * 100)} % menos fichas`; }
  else if (acum.con.aciertos < acum.sin.aciertos) { veredicto = "retirar"; motivo = `empeora: con ella pasan ${pct(acum.con.aciertos)} y sin ella ${pct(acum.sin.aciertos)}`; }
  else { veredicto = "retirar"; motivo = `no aporta: aciertos ${pct(acum.con.aciertos)} con y ${pct(acum.sin.aciertos)} sin ella, fichas ${acum.con.fichas} con y ${acum.sin.fichas} sin ella (no baja el ${Math.round(margen * 100)} % exigido)`; }
  return { skill, en: (o.ahora ?? Date.now)(), tareas: n, con: acum.con, sin: acum.sin, veredicto, motivo };
}

export class RegistroEfecto {
  constructor(private readonly fichero: string) {}

  anotar(c: Comparacion): void {
    mkdirSync(path.dirname(this.fichero), { recursive: true });
    appendFileSync(this.fichero, JSON.stringify(c) + "\n");
  }

  todas(): Comparacion[] {
    try { return readFileSync(this.fichero, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Comparacion); } catch { return []; }
  }

  estado(skill: string): EstadoSkill {
    const u = this.todas().filter((c) => c.skill === skill).at(-1);
    if (!u) return { estado: "sin-medir" };
    return u.veredicto === "mantener" ? { estado: "activa", motivo: u.motivo, ultima: u } : { estado: "para-retirar", motivo: u.motivo, ultima: u };
  }

  /** Las que hay que sacar del contexto: su último veredicto fue «retirar». */
  paraRetirar(): Map<string, string> {
    const r = new Map<string, string>();
    const vistas = new Set(this.todas().map((c) => c.skill));
    for (const s of vistas) { const e = this.estado(s); if (e.estado === "para-retirar") r.set(s, e.motivo ?? ""); }
    return r;
  }
}
