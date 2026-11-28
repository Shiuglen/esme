// Cómo se lanza un motor externo: como proceso hijo que habla por stdio, DENTRO de la copia aislada y, por defecto, dentro de bwrap.
// Qué ve el motor dentro de la caja (perfil del motor, distinto del de las órdenes y del de los procesos MCP):
//  - el sistema mínimo en solo lectura (/usr, /bin, /lib*, /etc) y su propia instalación (solo lectura): nada más del disco existe;
//  - la COPIA con escritura (su directorio de trabajo) y las carpetas de git de la copia en solo lectura (git status funciona,
//    escribir ganchos o configuración en el .git real no);
//  - el HOME de la persona TAPADO (tmpfs vacío) salvo SUS carpetas de estado (p. ej. `~/.gemini`), con escritura: ahí está la
//    sesión que la persona ya inició y su historial (sin ellas no hay sesión que usar ni conversación que retomar);
//  - /tmp privado, procesos, IPC y nombre de máquina propios, sin capacidades; los zócalos que sacan de la caja (bus de sesión,
//    agentes de ssh y gpg, docker…) tapados;
//  - RED SÍ: el motor tiene que llegar a su proveedor. Consecuencia: lo que el motor ejecute también tiene red (ver riesgos).
//  - solo las variables de entorno de `entornoDeMotor` (lista de permitidos + lista negra).
// Garantiza: con el lanzador aislado, si no hay bwrap el motor NO se lanza (nunca corre sin aislar en silencio); el lanzador
// directo existe para pruebas y para quien lo pida a sabiendas, y lo dice en `aislado: false`.
import { spawn, type ChildProcess } from "node:child_process";
import { accessSync, constants, existsSync, lstatSync, readlinkSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import type { Readable, Writable } from "node:stream";
import { argsBase } from "../aislamiento/bwrap.js";
import type { AislamientoBwrap } from "../aislamiento/bwrap.js";
import { zocalosPorDefecto } from "../aislamiento/secretos.js";

export type ProcesoMotor = {
  readonly stdin: Writable;
  readonly stdout: Readable;
  readonly pid: number | undefined;
  readonly aislado: boolean;
  /** Últimos bytes de stderr (como mucho 20 KB): para explicar un fallo. Puede llevar rutas; nunca se registra entero. */
  stderr(): string;
  /** Promesa que se cumple cuando el proceso acaba. */
  readonly fin: Promise<{ readonly codigo: number | null; readonly senal: string | null }>;
  /** Cierra stdin, espera `graciaMs` y mata el grupo de procesos entero. */
  terminar(graciaMs?: number): Promise<void>;
};

export type PeticionLanzamiento = {
  /** Ejecutable (ruta absoluta) y argumentos. */
  readonly argv: readonly string[];
  /** Carpeta de trabajo: la copia aislada. */
  readonly copia: string;
  /** Entorno YA filtrado (`entornoDeMotor`). */
  readonly entorno: Readonly<Record<string, string>>;
  /** Carpetas de estado del motor (absolutas) que se montan con escritura. Solo las que existen. */
  readonly estado?: readonly string[];
  /** Rutas que se montan en solo lectura (la instalación del motor, el node que lo corre…). Solo las que existen. */
  readonly lectura?: readonly string[];
  /** Carpetas de git de la copia (solo lectura). */
  readonly rutasGit?: readonly string[];
  /** HOME de la persona que se tapa (por defecto, el del entorno y el del sistema). */
  readonly home?: string;
};

export interface Lanzador {
  readonly aislado: boolean;
  lanzar(p: PeticionLanzamiento): Promise<ProcesoMotor>;
}

const RAICES_SISTEMA = ["/usr", "/bin", "/sbin", "/lib", "/lib32", "/lib64", "/etc"];

const real = (p: string): string | undefined => { try { return realpathSync(p); } catch { return undefined; } };
const esCarpeta = (p: string): boolean => { try { return statSync(p).isDirectory(); } catch { return false; } };

/** Argumentos de bwrap para un motor (exportado para probarlos sin lanzar nada). */
export function argsMotorAislado(base: { disableUserns: boolean }, p: PeticionLanzamiento, o: { zocalos?: readonly string[] } = {}): string[] {
  const copia = real(p.copia);
  if (!copia || !esCarpeta(copia)) throw new Error(`la copia no existe o no es una carpeta: ${p.copia}`);
  const [prog, ...resto] = p.argv;
  if (!prog || !path.isAbsolute(prog)) throw new Error(`el ejecutable del motor tiene que ser una ruta absoluta: ${String(prog)}`);
  const a: string[] = [...argsBase(true, base.disableUserns)];
  // 1. Sistema mínimo en solo lectura (en un sistema con «/bin → usr/bin» se recrea el enlace).
  for (const r of RAICES_SISTEMA) {
    try {
      const s = lstatSync(r);
      if (s.isSymbolicLink()) a.push("--symlink", readlinkSync(r), r);
      else if (s.isDirectory()) a.push("--ro-bind", r, r);
    } catch { /* no existe en este sistema */ }
  }
  // Con red, /etc/resolv.conf suele apuntar a algo bajo /run (systemd-resolved, NetworkManager): solo esa carpeta se asoma.
  const resolv = real("/etc/resolv.conf");
  if (resolv) { const d = path.dirname(resolv); if (d.startsWith("/run/") && !RAICES_SISTEMA.some((x) => d === x || d.startsWith(x + path.sep))) a.push("--ro-bind", d, d); }
  a.push("--dev", "/dev", "--proc", "/proc", "--tmpfs", "/tmp");
  // 2. HOME tapado (el que se pida, el del entorno y el del sistema).
  const homes = new Set<string>();
  for (const h of [p.home, p.entorno.HOME, homedir()]) { const r = h ? real(h) : undefined; if (r) homes.add(r); }
  for (const h of homes) a.push("--tmpfs", h);
  // 3. Zócalos que sacan de la caja: tapados (carpeta: tmpfs; fichero: /dev/null encima). Solo se mira si existen.
  for (const z of o.zocalos ?? zocalosPorDefecto()) {
    const r = real(z); if (!r) continue;
    if ([...homes, "/tmp"].some((h) => r === h || r.startsWith(h + path.sep))) continue;
    if (esCarpeta(r)) a.push("--tmpfs", r); else a.push("--ro-bind", "/dev/null", r);
  }
  // 4. Instalación del motor y demás lecturas (solo lectura). Lo que ya se ve por el sistema no se vuelve a montar.
  const yaSeVe = (r: string) => RAICES_SISTEMA.some((x) => r === x || r.startsWith(x + path.sep));
  for (const l of p.lectura ?? []) { const r = real(l); if (r && !yaSeVe(r)) a.push("--ro-bind", r, r); }
  // 5. Carpetas de estado del motor (su sesión): con escritura. Nunca la copia ni algo que la contenga.
  for (const e of p.estado ?? []) {
    const r = real(e); if (!r || !esCarpeta(r)) continue;
    if (copia === r || copia.startsWith(r + path.sep)) throw new Error(`una carpeta de estado del motor contiene la copia: ${e}`);
    a.push("--bind", r, r);
  }
  // 6. La copia con escritura y su git en solo lectura (después, para que quede por encima).
  a.push("--bind", copia, copia);
  for (const g of p.rutasGit ?? []) { const r = real(g); if (r) a.push("--ro-bind", r, r); }
  // 7. La raíz (un tmpfs que crea bwrap) se cierra a solo lectura: escribir fuera de lo montado falla.
  a.push("--remount-ro", "/");
  a.push("--clearenv");
  for (const [k, v] of Object.entries(p.entorno)) a.push("--setenv", k, v);
  a.push("--chdir", copia, "--", prog, ...resto);
  return a;
}

function envolver(hijo: ChildProcess, aislado: boolean): ProcesoMotor {
  let err = "";
  hijo.stderr?.on("data", (b: Buffer) => { err += b.toString("utf8"); if (err.length > 20_000) err = err.slice(-20_000); });
  hijo.on("error", () => undefined);
  const fin = new Promise<{ codigo: number | null; senal: string | null }>((res) => {
    if (hijo.exitCode !== null || hijo.signalCode !== null) res({ codigo: hijo.exitCode, senal: hijo.signalCode });
    hijo.once("close", (codigo, senal) => res({ codigo, senal }));
    hijo.once("error", () => res({ codigo: null, senal: null }));
  });
  const matar = () => { try { if (hijo.pid) process.kill(-hijo.pid, "SIGKILL"); } catch { try { hijo.kill("SIGKILL"); } catch { /* ya no existe */ } } };
  let terminando: Promise<void> | undefined;
  return {
    stdin: hijo.stdin!, stdout: hijo.stdout!, pid: hijo.pid, aislado, fin,
    stderr: () => err,
    terminar(graciaMs = 2000) {
      terminando ??= (async () => {
        try { hijo.stdin?.end(); } catch { /* cerrado */ }
        const vencido = new Promise<"plazo">((r) => setTimeout(() => r("plazo"), graciaMs).unref());
        await Promise.race([fin, vencido]);
        matar(); // el grupo entero: un motor que dejó hijos (servidor privado, órdenes) no deja huérfanos
        await Promise.race([fin, new Promise((r) => setTimeout(r, 2000).unref())]);
      })();
      return terminando;
    },
  };
}

/** Lanzador SIN aislamiento del sistema (pruebas, o la persona lo pidió a sabiendas). Mismo entorno filtrado y misma carpeta. */
export const lanzadorDirecto: Lanzador = {
  aislado: false,
  async lanzar(p) {
    const [prog, ...resto] = p.argv;
    if (!prog) throw new Error("falta el ejecutable del motor");
    const hijo = spawn(prog, resto, { cwd: p.copia, env: { ...p.entorno }, stdio: ["pipe", "pipe", "pipe"], detached: true });
    return envolver(hijo, false);
  },
};

/** Lanzador dentro de bwrap. Si no hay aislamiento disponible, falla sin lanzar. */
export function lanzadorAislado(aislamiento: AislamientoBwrap, o: { zocalos?: readonly string[] } = {}): Lanzador {
  return {
    aislado: true,
    async lanzar(p) {
      const listo = await aislamiento.preparado();
      if (!listo) throw new Error(`no hay aislamiento disponible para el motor: ${(await aislamiento.disponible()).motivo ?? "desconocido"}`);
      const hijo = spawn(listo.ruta, argsMotorAislado(listo, p, o), { env: {}, stdio: ["pipe", "pipe", "pipe"], detached: true });
      return envolver(hijo, true);
    },
  };
}

/** Busca un ejecutable en el PATH dado (sin ejecutarlo). Devuelve la ruta absoluta o undefined. */
export function buscarEjecutable(nombre: string, ruta: string = process.env.PATH ?? ""): string | undefined {
  if (path.isAbsolute(nombre)) return existsSync(nombre) ? nombre : undefined;
  for (const d of ruta.split(path.delimiter)) {
    if (!d) continue;
    const c = path.join(d, nombre);
    try { accessSync(c, constants.X_OK); if (!statSync(c).isDirectory()) return c; } catch { /* sigue */ }
  }
  return undefined;
}

/** Lo que un motor necesita ver en solo lectura para arrancar: su instalación y, si es un guion de node, el node que lo corre.
 *  `lib/node_modules/…` → el prefijo de node entero (trae `bin/node`); un binario suelto → su carpeta padre de `bin/`. */
export function instalacionDe(ejecutable: string): { readonly lectura: readonly string[]; readonly binarios: readonly string[] } {
  const r = real(ejecutable) ?? ejecutable;
  const i = r.indexOf(`${path.sep}lib${path.sep}node_modules${path.sep}`);
  if (i >= 0) { const prefijo = r.slice(0, i); return { lectura: [prefijo], binarios: [path.join(prefijo, "bin")] }; }
  const dir = path.dirname(r);
  const raiz = path.basename(dir) === "bin" ? path.dirname(dir) : dir;
  return { lectura: [raiz], binarios: [dir] };
}
