// Lanzar una orden de pruebas con plazo, en su propio grupo de procesos: si se pasa de tiempo o se cancela, muere TODO el árbol.
import { spawn } from "node:child_process";

export type OpcionesProceso = {
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  readonly plazoMs: number;
  readonly senal?: AbortSignal;
  /** Bytes de salida que se guardan (los últimos). */
  readonly topeSalida?: number;
};

export type ResultadoProceso = {
  readonly codigo: number | null;
  readonly senal: NodeJS.Signals | null;
  readonly vencio: boolean;
  readonly abortado: boolean;
  readonly salida: string;
  readonly ms: number;
  /** No se pudo lanzar. */
  readonly errorAlLanzar?: string;
};

/** `orden` como texto se ejecuta con `sh -c`; como lista, directamente (sin shell). */
export function correrProceso(orden: string | readonly string[], o: OpcionesProceso): Promise<ResultadoProceso> {
  const [cmd, ...args] = typeof orden === "string" ? ["sh", "-c", orden] : orden;
  const tope = o.topeSalida ?? 256 * 1024;
  const inicio = Date.now();
  return new Promise((resolver) => {
    if (o.senal?.aborted) return resolver({ codigo: null, senal: null, vencio: false, abortado: true, salida: "", ms: 0 });
    let hijo;
    try { hijo = spawn(cmd!, args, { cwd: o.cwd, env: o.env, detached: true, stdio: ["ignore", "pipe", "pipe"] }); }
    catch (e) { return resolver({ codigo: null, senal: null, vencio: false, abortado: false, salida: "", ms: 0, errorAlLanzar: (e as Error).message }); }

    let salida = "";
    let vencio = false, abortado = false, resuelto = false;
    const acumular = (c: Buffer) => { salida += c.toString("utf8"); if (salida.length > tope * 2) salida = salida.slice(-tope); };
    hijo.stdout!.on("data", acumular);
    hijo.stderr!.on("data", acumular);
    const matarGrupo = () => { try { if (hijo.pid) process.kill(-hijo.pid, "SIGKILL"); } catch { /* ya no existe */ } };
    const plazo = setTimeout(() => { vencio = true; matarGrupo(); }, o.plazoMs);
    const alAbortar = () => { abortado = true; matarGrupo(); };
    o.senal?.addEventListener("abort", alAbortar, { once: true });

    const terminar = (codigo: number | null, senal: NodeJS.Signals | null, errorAlLanzar?: string) => {
      if (resuelto) return;
      resuelto = true;
      clearTimeout(plazo);
      o.senal?.removeEventListener("abort", alAbortar);
      matarGrupo(); // lo que haya dejado el árbol (procesos sueltos) muere con él
      hijo.stdout!.destroy();
      hijo.stderr!.destroy();
      resolver({ codigo, senal, vencio, abortado, salida: salida.slice(-tope), ms: Date.now() - inicio, ...(errorAlLanzar ? { errorAlLanzar } : {}) });
    };
    hijo.on("error", (e) => terminar(null, null, e.message));
    // Con «exit» hay que dar un momento a que se vacíen las tuberías; si un nieto las mantiene abiertas, «close» no llegaría nunca.
    hijo.on("exit", (codigo, senal) => { setTimeout(() => terminar(codigo, senal), 250); });
    hijo.on("close", (codigo, senal) => terminar(codigo, senal));
  });
}
