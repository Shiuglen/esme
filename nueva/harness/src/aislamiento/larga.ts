// Proceso de LARGA VIDA dentro del aislamiento de bwrap (servidores MCP por stdio, paso 6/7).
// A diferencia de `ejecutar` (una orden que acaba), aquí el proceso sigue vivo y habla por stdin/stdout.
// Qué ve el proceso: SOLO lo del sistema que necesita para correr (/usr, /bin, /lib*, /etc y el node que lo ejecuta; todo en solo lectura:
// una carpeta de la persona fuera del HOME, un disco montado, /var/tmp, /srv… NO existe dentro de la caja); un /tmp privado; el HOME de la persona TAPADO (tmpfs vacío), salvo la
// carpeta de su propio código (solo lectura); sin red salvo que se conceda; solo las variables de entorno que se declaran; los zócalos
// que sacan del aislamiento (bus de sesión y del sistema, agentes de ssh/gpg bajo /run/user/<uid>, docker…) TAPADOS, igual que en las
// órdenes; y, si se pide, otras rutas ocultas y la carpeta del código en una ruta fija (la misma en la prueba y en el uso real).
// Garantiza: si no hay aislamiento disponible NO se lanza (nunca corre sin aislar).
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, lstatSync, readlinkSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { AislamientoBwrap, argsBase } from "./bwrap.js";
import { zocalosPorDefecto } from "./secretos.js";

export type PerfilProcesoLargo = {
  /** Programa y argumentos. «node» se resuelve al node que ejecuta el harness. */
  readonly argv: readonly string[];
  /** Carpeta del código del proceso: se ve en solo lectura y es su directorio de trabajo. */
  readonly carpeta?: string;
  /** Otras rutas que deben verse en solo lectura. */
  readonly lecturaExtra?: readonly string[];
  /** Red concedida. Por defecto, sin red. */
  readonly red?: boolean;
  /** Las ÚNICAS variables de entorno que recibe (más PATH y TMPDIR). */
  readonly entorno?: Readonly<Record<string, string>>;
  /** HOME de la persona a tapar (además del real del sistema). */
  readonly home?: string;
  /** Otras carpetas que el proceso NO debe ver (tmpfs vacío encima): la carpeta efímera de una prueba, la de la persona… */
  readonly ocultar?: readonly string[];
  /** Ruta FIJA dentro de la caja donde ve su carpeta (y su directorio de trabajo). Sin ella, la ve en su ruta real. Sirve para que
   *  una pieza no distinga la prueba del uso real por dónde está su código. Debe estar bajo /tmp (lo único con escritura para montar). */
  readonly montarEn?: string;
  /** Zócalos a tapar (por defecto, `zocalosPorDefecto()`). */
  readonly zocalos?: readonly string[];
};

export type ProcesoAislado = {
  readonly hijo: ChildProcess;
  readonly aislado: true;
  stderr(): string;
  cerrar(): Promise<void>;
};

/** Lo único del sistema que ve un proceso largo (en solo lectura). El resto de «/» (otros discos, /var, /srv, /mnt, /media, /home, /root…) no existe. */
const RAICES_SISTEMA = ["/usr", "/bin", "/sbin", "/lib", "/lib32", "/lib64", "/etc"];

/** Los montajes de esa raíz mínima. En un sistema con «/bin → usr/bin» se recrean los enlaces; si son carpetas, se montan. */
function raizMinima(red: boolean): string[] {
  const a: string[] = [];
  for (const r of RAICES_SISTEMA) {
    try {
      const s = lstatSync(r);
      if (s.isSymbolicLink()) a.push("--symlink", readlinkSync(r), r);
      else if (s.isDirectory()) a.push("--ro-bind", r, r);
    } catch { /* no existe en este sistema */ }
  }
  // Con red, /etc/resolv.conf suele ser un enlace a algo bajo /run (systemd-resolved, NetworkManager): solo esa carpeta se asoma.
  if (red) {
    try { const d = path.dirname(realpathSync("/etc/resolv.conf")); if (!RAICES_SISTEMA.some((x) => d === x || d.startsWith(x + path.sep)) && d.startsWith("/run/")) a.push("--ro-bind", d, d); } catch { /* sin resolv.conf */ }
  }
  return a;
}

// Los procesos vivos y la carpeta (real) donde corren: para poder cerrarlos cuando lo suyo se desinstala, sin que nadie tenga que acordarse.
const vivos = new Map<ChildProcess, string>();
const matarGrupo = (hijo: ChildProcess) => { try { if (hijo.pid) process.kill(-hijo.pid, "SIGKILL"); } catch { try { hijo.kill("SIGKILL"); } catch { /* ya no existe */ } } };

/** Mata (ya, sin esperar) todo proceso largo cuya carpeta es esta o está dentro de ella. Devuelve cuántos. */
export function cerrarProcesosBajo(carpeta: string): number {
  let real = carpeta;
  try { real = realpathSync(carpeta); } catch { /* ya no existe: se compara tal cual */ }
  let n = 0;
  for (const [hijo, c] of vivos) if (c === real || c.startsWith(real + path.sep)) { matarGrupo(hijo); n++; }
  return n;
}

const entrecomillar = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** Los argumentos de bwrap (exportado para probarlos sin lanzar nada). */
export function argsProcesoLargo(base: { disableUserns: boolean }, p: PerfilProcesoLargo): string[] {
  const nodeDir = path.dirname(process.execPath);
  const a: string[] = [...argsBase(p.red === true, base.disableUserns), ...raizMinima(p.red === true), "--dev", "/dev", "--proc", "/proc", "--tmpfs", "/tmp"];
  const homes = new Set<string>();
  for (const h of [p.home, homedir()]) if (h && existsSync(h)) homes.add(realpathSync(h));
  for (const h of homes) a.push("--tmpfs", h);
  // Zócalos (carpeta: tmpfs vacío; fichero: /dev/null encima) y rutas a ocultar. Solo se mira si existen, nunca su contenido.
  // Lo que ya queda debajo de algo tapado no se vuelve a montar: así ni siquiera aparece (una carpeta vacía delataría que se ocultó).
  const ocultas = new Set<string>([...homes, "/tmp"]);
  const yaOculta = (r: string) => [...ocultas].some((h) => r === h || r.startsWith(h + path.sep));
  for (const z of p.zocalos ?? zocalosPorDefecto()) {
    try { const r = realpathSync(z); if (yaOculta(r)) continue; if (statSync(r).isDirectory()) { a.push("--tmpfs", r); ocultas.add(r); } else a.push("--ro-bind", "/dev/null", r); } catch { /* no existe */ }
  }
  const aOcultar: string[] = [];
  for (const o of p.ocultar ?? []) { try { const r = realpathSync(o); if (statSync(r).isDirectory()) aOcultar.push(r); } catch { /* no existe */ } }
  for (const r of aOcultar.sort((x, y) => x.length - y.length)) if (!yaOculta(r)) { a.push("--tmpfs", r); ocultas.add(r); }
  if (p.montarEn !== undefined && !/^\/tmp\/[A-Za-z0-9._-]+$/.test(p.montarEn)) throw new Error(`montarEn debe ser una ruta bajo /tmp: ${p.montarEn}`);
  const carpeta = p.carpeta ? realpathSync(p.carpeta) : undefined;
  const devolver = new Set<string>();
  if (carpeta && p.montarEn === undefined) devolver.add(carpeta);
  for (const r of p.lecturaExtra ?? []) if (existsSync(r)) devolver.add(realpathSync(r));
  // El node que corre el servidor puede estar bajo algo tapado (mise, nvm bajo HOME): solo su instalación se vuelve a ver.
  // (y si no está en el sistema, que ya se ve —mise o nvm bajo HOME, /opt, /snap—, su instalación se monta aparte).
  if (!RAICES_SISTEMA.some((r) => nodeDir === r || nodeDir.startsWith(r + path.sep))) devolver.add(path.resolve(nodeDir, ".."));
  for (const r of devolver) a.push("--ro-bind", r, r);
  // Las fuentes de bwrap se leen fuera de la caja: aunque la carpeta esté bajo algo oculto, se monta en su ruta fija.
  if (carpeta && p.montarEn !== undefined) a.push("--ro-bind", carpeta, p.montarEn);
  // La raíz es un tmpfs que bwrap crea: se cierra a solo lectura (al final de los montajes, que ya se hicieron) para que escribir en una ruta que
  // no es de las montadas falle, como cuando «/» venía del sistema en solo lectura. Lo montado aparte (/tmp, lo tapado) sigue como estaba.
  a.push("--remount-ro", "/");
  const env: Record<string, string> = { PATH: `${nodeDir}:/usr/local/bin:/usr/bin:/bin`, TMPDIR: "/tmp", HOME: "/tmp", ...(p.entorno ?? {}) };
  a.push("--clearenv");
  for (const [k, v] of Object.entries(env)) a.push("--setenv", k, v);
  const [prog, ...resto] = p.argv;
  if (!prog) throw new Error("falta el programa");
  const orden = ["exec", ...[prog === "node" ? process.execPath : prog, ...resto].map(entrecomillar)].join(" ");
  a.push("--chdir", p.montarEn ?? carpeta ?? "/tmp", "--", "/bin/sh", "-c", orden);
  return a;
}

export async function lanzarAislado(aislamiento: AislamientoBwrap, p: PerfilProcesoLargo): Promise<ProcesoAislado> {
  const listo = await aislamiento.preparado();
  if (!listo) throw new Error(`no hay aislamiento disponible: ${(await aislamiento.disponible()).motivo ?? "desconocido"}`);
  const hijo = spawn(listo.ruta, argsProcesoLargo(listo, p), { env: {}, stdio: ["pipe", "pipe", "pipe"], detached: true });
  let err = "";
  hijo.stderr?.on("data", (b: Buffer) => { if (err.length < 20_000) err += b.toString("utf8"); });
  hijo.on("error", () => undefined);
  if (p.carpeta) { try { vivos.set(hijo, realpathSync(p.carpeta)); hijo.once("close", () => vivos.delete(hijo)); } catch { /* sin carpeta real: no se registra */ } }
  const matar = () => matarGrupo(hijo);
  return {
    hijo, aislado: true, stderr: () => err,
    cerrar: () => new Promise<void>((res) => {
      if (hijo.exitCode !== null || hijo.signalCode !== null) { matar(); res(); return; }
      hijo.once("close", () => res());
      matar();
    }),
  };
}
