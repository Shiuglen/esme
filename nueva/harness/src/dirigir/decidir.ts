// Lo que la persona decide después, con el identificador del recibo: aplicar, descartar, reforzar (otra vuelta) u otra (que lo intente
// la siguiente IA). Usa lo que el motor ya tiene para aplicar y descartar. Antes de tocar nada se comprueba que el recibo es de verdad
// el que se selló: forma y huella.
import { createHash } from "node:crypto";
import { appendFile, readFile } from "node:fs/promises";
import path from "node:path";
import { crearCreadorCopias } from "../copias/index.js";
import { dirigir, ErrorDirigir, type OpcionesDirigir, type ResultadoDirigir } from "./bucle.js";
import { abrirMotor } from "./motor.js";
import { verificarRecibo, type ReciboDirigir } from "./recibo.js";
import type { FabricaTurnos } from "../servidor/index.js";

export type RecibosLocalizados = { readonly recibo: ReciboDirigir; readonly salida: string; readonly archivo: string };

/** Busca un recibo por su identificador (en `<datos>/dirigir/<id>`), o por la ruta de su carpeta o de su `recibo.json`. */
export async function localizarRecibo(datos: string, ref: string): Promise<RecibosLocalizados> {
  const candidatos: string[] = [];
  if (ref.includes("/") || ref.endsWith(".json")) candidatos.push(ref.endsWith(".json") ? path.resolve(ref) : path.join(path.resolve(ref), "recibo.json"));
  else {
    const dir = path.join(path.resolve(datos), "dirigir", ref);
    candidatos.push(path.join(dir, "recibo.json"));
    const ub = await readFile(path.join(dir, "ubicacion.json"), "utf8").then((t) => JSON.parse(t) as { salida?: string }, () => undefined);
    if (ub?.salida) candidatos.push(path.join(ub.salida, "recibo.json"));
  }
  for (const c of candidatos) {
    const texto = await readFile(c, "utf8").catch(() => undefined);
    if (texto === undefined) continue;
    let json: unknown;
    try { json = JSON.parse(texto); } catch { throw new ErrorDirigir(`El archivo ${c} no es un JSON válido.`, "uso"); }
    const v = verificarRecibo(json);
    if (!v.esquema) throw new ErrorDirigir(`El archivo ${c} no es un recibo de Esme que se pueda leer (${v.errores.join("; ")}).`, "uso");
    if (!v.huellaCoincide) throw new ErrorDirigir(`El recibo ${c} no coincide con su huella: alguien lo cambió después de sellarlo. No hago nada con él.`, "uso");
    return { recibo: json as ReciboDirigir, salida: path.dirname(c), archivo: c };
  }
  throw new ErrorDirigir(`No encuentro el recibo «${ref}»${ref.includes("/") ? "" : ` en ${path.join(path.resolve(datos), "dirigir")}`}. Usa el identificador que imprimió la orden, o la ruta de recibo.json.`, "uso");
}

async function anotarDecision(salida: string, x: Record<string, unknown>): Promise<void> {
  await appendFile(path.join(salida, "decisiones.jsonl"), `${JSON.stringify({ en: new Date().toISOString(), ...x })}\n`).catch(() => undefined);
}

async function yaDecidido(salida: string): Promise<string | undefined> {
  const t = await readFile(path.join(salida, "decisiones.jsonl"), "utf8").catch(() => "");
  for (const l of t.split("\n").filter(Boolean)) { try { const d = JSON.parse(l) as { decision?: string; ok?: boolean }; if ((d.decision === "aplicar" || d.decision === "descartar") && d.ok) return d.decision; } catch { /* línea rota */ } }
  return undefined;
}

export async function aplicarRecibo(o: { datos: string; ref: string; fabrica: FabricaTurnos }): Promise<{ aplicados: readonly { ruta: string; tipo: string }[]; carpeta: string }> {
  const { recibo, salida } = await localizarRecibo(o.datos, o.ref);
  const previa = await yaDecidido(salida);
  if (previa) throw new ErrorDirigir(previa === "aplicar" ? "Este cambio ya se aplicó." : "Esta copia ya se descartó: no hay nada que aplicar.", "uso");
  if (recibo.veredicto.nivel === "no-paso") throw new ErrorDirigir("Este recibo dice «No pasó»: Esme no aplica un cambio que no pasó. Si aun así lo quieres, aplícalo a mano desde cambio.diff.", "uso");
  // El recibo certifica UN cambio: el de su huellaDiff. Si la copia cambió después (otra vuelta de «reforzar», un cambio a mano), este recibo ya no
  // dice nada de lo que hay ahora, y aplicar lo de ahora sería aplicar algo que el recibo no comprobó.
  const copia = await crearCreadorCopias({ datos: o.datos }).abrir(recibo.rastro.sesion);
  if (!copia) throw new ErrorDirigir("La copia de este recibo ya no existe (se aplicó, se descartó o se perdió): no hay nada que aplicar.", "sin-copia");
  const huellaAhora = createHash("sha256").update(await copia.parche()).digest("hex");
  if (huellaAhora !== recibo.cambio.huellaDiff) {
    throw new ErrorDirigir(`La copia cambió después de este recibo (su cambio ya no es el que certificó): probablemente se siguió con «reforzar» o se tocó la copia a mano. Este recibo no avala lo que hay ahora. Usa el recibo más nuevo${recibo.rastro.anterior ? "" : " (el que dejó «reforzar»)"} o vuelve a comprobar con «esme-dirigir verificar».`, "uso");
  }
  const motor = await abrirMotor({ datos: o.datos, fabrica: o.fabrica });
  try {
    const r = await motor.cliente.aplicar(recibo.rastro.sesion);
    await anotarDecision(salida, { decision: "aplicar", ok: true, recibo: recibo.id, sesion: recibo.rastro.sesion, aplicados: r.aplicados });
    return { aplicados: r.aplicados, carpeta: recibo.objetivo.carpeta };
  } catch (e) {
    await anotarDecision(salida, { decision: "aplicar", ok: false, recibo: recibo.id, error: (e as Error).message });
    throw new ErrorDirigir(`No se aplicó: ${(e as Error).message}`, "sin-copia");
  } finally { await motor.cerrar(); }
}

export async function descartarRecibo(o: { datos: string; ref: string; fabrica: FabricaTurnos }): Promise<{ carpeta: string }> {
  const { recibo, salida } = await localizarRecibo(o.datos, o.ref);
  const previa = await yaDecidido(salida);
  if (previa) throw new ErrorDirigir(previa === "aplicar" ? "Este cambio ya se aplicó: no hay copia que descartar." : "Esta copia ya se descartó.", "uso");
  const motor = await abrirMotor({ datos: o.datos, fabrica: o.fabrica });
  try {
    await motor.cliente.descartar(recibo.rastro.sesion);
    await anotarDecision(salida, { decision: "descartar", ok: true, recibo: recibo.id, sesion: recibo.rastro.sesion });
    return { carpeta: recibo.objetivo.carpeta };
  } catch (e) {
    await anotarDecision(salida, { decision: "descartar", ok: false, recibo: recibo.id, error: (e as Error).message });
    throw new ErrorDirigir(`No se descartó: ${(e as Error).message}`, "sin-copia");
  } finally { await motor.cerrar(); }
}

type Comun = Omit<OpcionesDirigir, "carpeta" | "objetivo" | "clase" | "archivos" | "continuar" | "yaProbadas" | "anterior" | "datos">;

/** Otra vuelta de refuerzo sobre la misma copia: un recibo nuevo que sigue al anterior. */
export async function reforzarRecibo(o: { datos: string; ref: string } & Comun & { datosExplicitos?: boolean }): Promise<ResultadoDirigir> {
  const { recibo, salida } = await localizarRecibo(o.datos, o.ref);
  const previa = await yaDecidido(salida);
  if (previa) throw new ErrorDirigir(previa === "aplicar" ? "Este cambio ya se aplicó: no hay copia que reforzar." : "Esta copia ya se descartó: no hay nada que reforzar.", "uso");
  const { ref: _ref, ...resto } = o;
  void _ref;
  return dirigir({
    ...resto, carpeta: recibo.objetivo.carpeta, objetivo: recibo.objetivo.texto, clase: recibo.objetivo.clase, archivos: recibo.objetivo.archivos, liston: o.liston ?? recibo.objetivo.liston,
    continuar: { sesion: recibo.rastro.sesion, anterior: recibo }, anterior: recibo.id, datos: o.datos,
  });
}

/** Que lo intente la siguiente IA: empieza de cero en otra copia; la del recibo anterior se queda como está. */
export async function otraIA(o: { datos: string; ref: string } & Comun & { datosExplicitos?: boolean }): Promise<ResultadoDirigir> {
  const { recibo } = await localizarRecibo(o.datos, o.ref);
  const modelos = [...new Set(recibo.intentos.filter((i) => i.tipo !== "lector").map((i) => i.modelo))];
  const yaProbadas = modelos.map((id) => ({ id, porque: `ya lo intentó en ${recibo.id} y quedó «${recibo.veredicto.titulo}»` }));
  const { ref: _ref, ...resto } = o;
  void _ref;
  return dirigir({
    ...resto, modelo: "auto", carpeta: recibo.objetivo.carpeta, objetivo: recibo.objetivo.texto, clase: recibo.objetivo.clase, archivos: recibo.objetivo.archivos, liston: o.liston ?? recibo.objetivo.liston,
    yaProbadas, anterior: recibo.id, datos: o.datos,
  });
}
