// Cerrojo de fichero con dueño: «un solo proceso escribe esta sesión».
// Garantiza: tomarlo es atómico (el fichero aparece ya con su contenido, vía `link`); si el dueño sigue vivo, falla con
// `CerrojoOcupado`; si murió (el proceso no existe, o el pid lo reutiliza otro proceso: se compara la hora de arranque
// en /proc), se roba bajo una guardia (`mkdir`) para que dos procesos no se lo roben a la vez; soltarlo no borra un
// cerrojo que ya no es nuestro. No es un cerrojo distribuido: vale para procesos del mismo equipo.
import { linkSync, mkdirSync, readFileSync, renameSync, rmdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";

export type DuenoCerrojo = { readonly pid: number; readonly inicio?: string; readonly en: number };

export class CerrojoOcupado extends Error {
  constructor(readonly ruta: string, readonly dueno: DuenoCerrojo | undefined, detalle?: string) {
    super(`la sesión está en uso por otro proceso${dueno ? ` (pid ${dueno.pid})` : ""}${detalle ? `: ${detalle}` : ""}`);
    this.name = "CerrojoOcupado";
  }
}

export type Cerrojo = { readonly ruta: string; liberar(): void };

/** Hora de arranque del proceso (campo 22 de /proc/<pid>/stat), para distinguir un pid reutilizado. Solo Linux. */
export function inicioDeProceso(pid: number): string | undefined {
  try {
    const s = readFileSync(`/proc/${pid}/stat`, "utf8");
    return s.slice(s.lastIndexOf(")") + 2).split(" ")[19];
  } catch { return undefined; }
}

export function duenoVivo(d: DuenoCerrojo): boolean {
  try { process.kill(d.pid, 0); } catch (e) { if ((e as NodeJS.ErrnoException).code === "ESRCH") return false; }
  if (d.inicio !== undefined) {
    const ahora = inicioDeProceso(d.pid);
    if (ahora !== undefined && ahora !== d.inicio) return false; // el pid lo usa ahora otro proceso
  }
  return true;
}

function leerDueno(ruta: string): DuenoCerrojo | undefined {
  try {
    const o = JSON.parse(readFileSync(ruta, "utf8")) as DuenoCerrojo;
    return typeof o.pid === "number" ? o : undefined;
  } catch { return undefined; }
}

const sostenidos = new Set<string>();
let enganchado = false;
function enganchar() {
  if (enganchado) return;
  enganchado = true;
  // Último recurso síncrono: al salir normalmente no queda ningún cerrojo nuestro. Si nos matan con SIGKILL, queda el
  // fichero con un pid muerto, que el siguiente proceso reconoce y roba.
  process.on("exit", () => { for (const r of sostenidos) soltar(r); });
}

function soltar(ruta: string): void {
  const d = leerDueno(ruta);
  if (d && d.pid === process.pid) { try { unlinkSync(ruta); } catch { /* ya no está */ } }
  sostenidos.delete(ruta);
}

function crearAtomico(ruta: string, contenido: string): boolean {
  const temporal = `${ruta}.${process.pid}.${randomBytes(3).toString("hex")}`;
  writeFileSync(temporal, contenido, { flag: "wx", mode: 0o600 });
  try { linkSync(temporal, ruta); return true; }
  catch (e) { if ((e as NodeJS.ErrnoException).code === "EEXIST") return false; throw e; }
  finally { try { unlinkSync(temporal); } catch { /* nada */ } }
}

/** Ganchos para PROBAR las carreras (no los usa nadie más). */
export type GanchosCerrojo = { readonly antesDeQuitarElMuerto?: () => void };

export function tomarCerrojo(ruta: string, ganchos: GanchosCerrojo = {}): Cerrojo {
  const yo: DuenoCerrojo = { pid: process.pid, ...(inicioDeProceso(process.pid) ? { inicio: inicioDeProceso(process.pid)! } : {}), en: Date.now() };
  const contenido = JSON.stringify(yo);
  mkdirSync(path.dirname(ruta), { recursive: true, mode: 0o700 });
  for (let intento = 0; intento < 5; intento++) {
    if (crearAtomico(ruta, contenido)) {
      sostenidos.add(ruta);
      enganchar();
      let suelto = false;
      return { ruta, liberar() { if (!suelto) { suelto = true; soltar(ruta); } } };
    }
    const dueno = leerDueno(ruta);
    if (dueno && duenoVivo(dueno)) throw new CerrojoOcupado(ruta, dueno);
    // Dueño muerto (o fichero ilegible): se roba bajo una guardia, para que dos procesos no se lo roben a la vez.
    const guardia = `${ruta}.robando`;
    try { mkdirSync(guardia); }
    catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      let vieja = false;
      try { vieja = Date.now() - statSync(guardia).mtimeMs > 10_000; } catch { /* desapareció */ }
      if (vieja) { try { rmdirSync(guardia); } catch { /* otro la quitó */ } continue; }
      throw new CerrojoOcupado(ruta, dueno, "otro proceso lo está tomando");
    }
    try {
      const otra = leerDueno(ruta);
      const sigueMuerto = otra === undefined ? dueno === undefined : (dueno !== undefined && otra.pid === dueno.pid && otra.en === dueno.en && !duenoVivo(otra));
      if (sigueMuerto) {
        ganchos.antesDeQuitarElMuerto?.();
        const apartado = `${ruta}.muerto.${process.pid}`;
        try { renameSync(ruta, apartado); unlinkSync(apartado); } catch { /* ya no estaba */ }
      }
    } finally { try { rmdirSync(guardia); } catch { /* nada */ } }
  }
  throw new CerrojoOcupado(ruta, leerDueno(ruta), "no se pudo tomar tras varios intentos");
}
