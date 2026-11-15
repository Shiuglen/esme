// Lanza un proceso con plazo, tope de salida y muerte del árbol entero. Sin dependencias.
// Garantiza: al vencer el plazo, abortar o pasar el tope se mata el grupo de procesos (SIGKILL); tras salir el
// proceso principal se mata también el grupo, de modo que no queden hijos sueltos; el entorno es exactamente `env`.
import { spawn } from "node:child_process";

export type OpcionesProceso = {
  readonly cmd: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly cwd?: string;
  readonly plazoMs: number;
  readonly topeSalida: number;
  readonly senal?: AbortSignal;
  readonly alDato?: (trozo: Buffer) => void;
  /** Texto que se escribe en la entrada estándar del proceso (y se cierra). Sin él, la entrada está cerrada. */
  readonly entrada?: string;
};

export type ResultadoProceso = {
  readonly codigo: number | null;
  readonly senal: string | null;
  readonly salida: string;
  readonly vencio: boolean;
  readonly abortado: boolean;
  readonly truncada: boolean;
  readonly ms: number;
  /** Fallo al lanzar (no existe el binario…). */
  readonly errorAlLanzar?: string;
};

export function correr(o: OpcionesProceso): Promise<ResultadoProceso> {
  const inicio = Date.now();
  const vacio = (extra: Partial<ResultadoProceso>): ResultadoProceso => ({ codigo: null, senal: null, salida: "", vencio: false, abortado: false, truncada: false, ms: Date.now() - inicio, ...extra });
  if (o.senal?.aborted) return Promise.resolve(vacio({ abortado: true }));

  return new Promise((resolve) => {
    let hijo: ReturnType<typeof spawn>;
    try {
      hijo = spawn(o.cmd, [...o.args], { env: o.env as NodeJS.ProcessEnv, cwd: o.cwd, stdio: [o.entrada !== undefined ? "pipe" : "ignore", "pipe", "pipe"], detached: true });
      if (o.entrada !== undefined) { hijo.stdin?.on("error", () => undefined); hijo.stdin?.end(o.entrada); }
    } catch (e) { resolve(vacio({ errorAlLanzar: (e as Error).message })); return; }

    let motivo: "plazo" | "abortado" | "tope" | null = null;
    const trozos: Buffer[] = [];
    let total = 0;
    let terminado = false;
    let errorLanzar: string | undefined;

    const matar = () => {
      const pid = hijo.pid;
      if (pid === undefined) return;
      try { process.kill(-pid, "SIGKILL"); } catch { try { hijo.kill("SIGKILL"); } catch { /* ya no existe */ } }
    };
    const dato = (b: Buffer) => {
      if (motivo === "tope") return;
      const resto = o.topeSalida - total;
      if (b.length > resto) {
        if (resto > 0) trozos.push(b.subarray(0, resto));
        total = o.topeSalida;
        motivo = "tope";
        matar();
      } else { trozos.push(b); total += b.length; }
      o.alDato?.(b);
    };
    hijo.stdout?.on("data", dato);
    hijo.stderr?.on("data", dato);

    const timer = setTimeout(() => { if (!motivo) { motivo = "plazo"; matar(); } }, o.plazoMs);
    const alAbortar = () => { if (!motivo) { motivo = "abortado"; matar(); } };
    o.senal?.addEventListener("abort", alAbortar, { once: true });

    const terminar = (codigo: number | null, senal: NodeJS.Signals | null) => {
      if (terminado) return;
      terminado = true;
      clearTimeout(timer);
      o.senal?.removeEventListener("abort", alAbortar);
      resolve({
        codigo, senal, salida: Buffer.concat(trozos).toString("utf8"),
        vencio: motivo === "plazo", abortado: motivo === "abortado", truncada: motivo === "tope",
        ms: Date.now() - inicio, ...(errorLanzar ? { errorAlLanzar: errorLanzar } : {}),
      });
    };

    hijo.on("error", (e) => { errorLanzar = e.message; terminar(null, null); });
    // El principal salió: sus descendientes que sigan vivos (y mantengan abiertas las tuberías) se matan tras un instante.
    hijo.on("exit", (codigo, senal) => {
      setTimeout(() => { matar(); hijo.stdout?.destroy(); hijo.stderr?.destroy(); }, 150).unref();
      setTimeout(() => terminar(codigo, senal), 400).unref();
    });
    hijo.on("close", (codigo, senal) => { matar(); terminar(codigo, senal); });
  });
}
