// Aislamiento con bubblewrap (bwrap), sin privilegios (espacios de nombres de usuario).
// Qué se ve dentro de la orden:
//  - todo el sistema de ficheros en solo lectura; la copia con escritura (sin ella en `solo-lectura`);
//  - un /tmp privado (tmpfs), /dev y /proc propios;
//  - sin red salvo que se pida (`red`): entonces solo `lo` deja de ser lo único (ver «Límites» en el LEEME);
//  - procesos, IPC y nombre de máquina separados; sin capacidades; sin poder crear más espacios de usuario si
//    el sistema lo permite; `--die-with-parent` y `--new-session` (sin acceso al terminal de la persona);
//  - rutas con secretos y zócalos de salida tapados (carpeta: tmpfs vacío; fichero: /dev/null encima);
//  - el entorno, solo la lista de permitidos.
// Idea tomada de los sandbox de Codex (Apache-2.0) y del harness de DeepSeek (MIT): reglas de montaje con
// bwrap y secretos tapados. Código propio.
import { execFile } from "node:child_process";
import { access, constants, lstat, readdir, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type { PerfilAislamiento } from "../contratos/index.js";
import { entornoDeOrden } from "./entorno.js";
import { correr } from "./proceso.js";
import { SECRETOS_POR_DEFECTO, resolverMascaras, zocalosPorDefecto } from "./secretos.js";
import {
  PLAZO_MAXIMO_MS, PLAZO_POR_DEFECTO_MS, TOPE_SALIDA_POR_DEFECTO,
  type Aislamiento, type EstadoAislamiento, type OpcionesOrden, type ResultadoOrden,
} from "./tipos.js";

const existe = (p: string) => access(p, constants.X_OK).then(() => true, () => false);
/** Cachés que las herramientas de pruebas escriben dentro de `node_modules` (ver «4b» en `construirArgs`). */
const CACHES_EN_DEPENDENCIAS = [".vite-temp", ".vite"] as const;

async function buscarBwrap(ruta?: string): Promise<string | undefined> {
  if (ruta) return (await existe(ruta)) ? ruta : undefined;
  for (const d of ["/usr/bin", "/bin", "/usr/local/bin"]) if (await existe(path.join(d, "bwrap"))) return path.join(d, "bwrap");
  for (const d of (process.env.PATH ?? "").split(":")) if (d && (await existe(path.join(d, "bwrap")))) return path.join(d, "bwrap");
  return undefined;
}

const salidaDe = (cmd: string, args: string[]): Promise<{ ok: boolean; texto: string }> =>
  new Promise((res) => execFile(cmd, args, { timeout: 8000, encoding: "utf8" }, (e, so, se) => res({ ok: !e, texto: (so + se).trim() })));

type Base = { disableUserns: boolean };

export type OpcionesBwrap = {
  /** Ruta de bwrap; por defecto se busca. */
  readonly ruta?: string;
  /** Sustituye la detección (para pruebas). */
  readonly detector?: () => Promise<EstadoAislamiento>;
};

export class AislamientoBwrap implements Aislamiento {
  readonly nombre = "bwrap";
  private estado: Promise<EstadoAislamiento & { ruta?: string; base?: Base }> | undefined;

  constructor(private readonly opciones: OpcionesBwrap = {}) {}

  private async sondear(): Promise<EstadoAislamiento & { ruta?: string; base?: Base }> {
    if (this.opciones.detector) return this.opciones.detector();
    if (process.platform !== "linux") return { disponible: false, nombre: this.nombre, motivo: `bwrap solo existe en Linux (esto es ${process.platform})` };
    const ruta = await buscarBwrap(this.opciones.ruta);
    if (!ruta) return { disponible: false, nombre: this.nombre, motivo: "no se encontró bwrap (instala bubblewrap)" };
    const v = await salidaDe(ruta, ["--version"]);
    const version = v.ok ? v.texto.replace(/^bubblewrap\s*/i, "") : undefined;
    for (const disableUserns of [true, false]) {
      const args = [...argsBase(true, disableUserns), "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--", "/bin/sh", "-c", "exit 0"].filter((x) => x !== "");
      const r = await salidaDe(ruta, args);
      if (r.ok) return { disponible: true, nombre: this.nombre, version, ruta, base: { disableUserns } };
      if (!disableUserns) return { disponible: false, nombre: this.nombre, version, motivo: `bwrap está pero no puede crear el aislamiento: ${r.texto.slice(0, 300) || "sin mensaje"}` };
    }
    return { disponible: false, nombre: this.nombre, motivo: "desconocido" };
  }

  /** Ruta de bwrap y modo base ya sondeados (para procesos de larga vida, `larga.ts`); undefined si no hay aislamiento. */
  async preparado(): Promise<{ ruta: string; disableUserns: boolean } | undefined> {
    this.estado ??= this.sondear();
    const e = await this.estado;
    return e.disponible && e.ruta && e.base ? { ruta: e.ruta, disableUserns: e.base.disableUserns } : undefined;
  }

  disponible(): Promise<EstadoAislamiento> {
    this.estado ??= this.sondear();
    return this.estado.then(({ disponible, nombre, version, motivo }) => ({ disponible, nombre, ...(version ? { version } : {}), ...(motivo ? { motivo } : {}) }));
  }

  async ejecutar(ordenShell: string, perfil: PerfilAislamiento, o: OpcionesOrden): Promise<ResultadoOrden> {
    const entorno = o.entorno ?? process.env;
    const plazoMs = Math.min(o.plazoMs ?? PLAZO_POR_DEFECTO_MS, PLAZO_MAXIMO_MS);
    const topeSalida = o.topeSalida ?? TOPE_SALIDA_POR_DEFECTO;
    const comun = { perfil, ms: 0, codigo: null, senal: null, salida: "", vencio: false, abortado: false, truncada: false } as const;
    const shell = (await existe("/bin/bash")) ? "/bin/bash" : "/bin/sh";
    const home = o.home ?? entorno.HOME ?? homedir();

    if (perfil === "completo") {
      const r = await correr({
        cmd: shell, args: ["-c", ordenShell], cwd: o.carpeta, env: entornoDeOrden(entorno, home, o.entornoExtra),
        plazoMs, topeSalida, senal: o.senal, alDato: o.alDato, ...(o.entrada !== undefined ? { entrada: o.entrada } : {}),
      });
      return { ...r, aislado: false, perfil, ...(r.errorAlLanzar ? { noEjecutada: r.errorAlLanzar } : {}) };
    }

    this.estado ??= this.sondear();
    const e = await this.estado;
    if (!e.disponible || !e.ruta || !e.base) {
      return { ...comun, aislado: false, noEjecutada: `no hay aislamiento disponible: ${e.motivo ?? "desconocido"}` };
    }
    let args: string[];
    try {
      args = await construirArgs({ orden: ordenShell, perfil, shell, home, red: o.red === true, base: e.base, opciones: o, entorno });
    } catch (err) {
      return { ...comun, aislado: false, noEjecutada: `no se pudo preparar el aislamiento: ${(err as Error).message}` };
    }
    const r = await correr({
      cmd: e.ruta, args, env: entornoDeOrden(entorno, home), plazoMs, topeSalida, senal: o.senal, alDato: o.alDato, ...(o.entrada !== undefined ? { entrada: o.entrada } : {}),
    });
    return { ...r, aislado: true, perfil, ...(r.errorAlLanzar ? { noEjecutada: r.errorAlLanzar } : {}) };
  }
}


export function argsBase(red: boolean, disableUserns: boolean): string[] {
  return [
    "--unshare-user", ...(disableUserns ? ["--disable-userns"] : []),
    "--unshare-pid", "--unshare-ipc", "--unshare-uts", "--unshare-cgroup-try", ...(red ? [] : ["--unshare-net"]),
    "--hostname", "esme-aislado", "--die-with-parent", "--new-session", "--cap-drop", "ALL",
  ];
}

/** Los argumentos de bwrap para una orden. Exportado para poder probarlos sin lanzar nada. */
export async function construirArgs(p: {
  orden: string; perfil: PerfilAislamiento; shell: string; home: string; red: boolean; base: Base; opciones: OpcionesOrden; entorno: NodeJS.ProcessEnv;
}): Promise<string[]> {
  const { opciones: o } = p;
  const copia = await realpath(o.carpeta);
  const a: string[] = [];
  // 1. Todo el sistema en solo lectura, /dev y /proc propios, /tmp privado.
  a.push("--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--tmpfs", "/tmp");
  // 2. Separaciones.
  a.push(...argsBase(p.red, p.base.disableUserns));
  // 3. Secretos y zócalos tapados (antes que la copia: si la copia estuviera bajo uno de ellos, solo ella se ve).
  const m = await resolverMascas(p.home, o);
  for (const d of m.carpetas) a.push("--tmpfs", d);
  for (const f of m.ficheros) a.push("--ro-bind", "/dev/null", f);
  // 4. La copia: con escritura salvo en solo-lectura. Su .git (fichero o carpeta) siempre en solo lectura, para que la
  //    tarea no pueda redirigirlo ni escribir ganchos o configuración.
  a.push(p.perfil === "solo-lectura" ? "--ro-bind" : "--bind", copia, copia);
  const punto = path.join(copia, ".git");
  const s = await lstat(punto).catch(() => null);
  if (s && (s.isFile() || s.isDirectory())) a.push("--ro-bind", punto, punto);
  // 4b. Carpetas de fuera montadas en SOLO LECTURA dentro de la copia (dependencias de la carpeta real).
  for (const m of o.montajes ?? []) {
    const partes = m.hasta.split(/[\\/]/).filter((x) => x !== "" && x !== ".");
    if (path.isAbsolute(m.hasta) || partes.length === 0 || partes.includes("..")) throw new Error(`el montaje «${m.hasta}» debe ser una ruta relativa dentro de la copia`);
    let acumulada = copia;
    for (const parte of partes) {
      acumulada = path.join(acumulada, parte);
      const sd = await lstat(acumulada).catch(() => null);
      if (sd && !sd.isDirectory()) throw new Error(`«${path.relative(copia, acumulada)}» en la copia no es una carpeta (¿un enlace?): no se monta nada encima`);
    }
    const desde = await realpath(m.desde);
    if (!(await stat(desde)).isDirectory()) throw new Error(`${m.desde} no es una carpeta`);
    // Las herramientas escriben cachés propias dentro de las dependencias (vitest/vite cargan `vitest.config.ts` por `node_modules/.vite-temp`):
    // en solo lectura fallaban con EROFS y la base no pasaba. Si la carpeta real ya tiene esa caché, se cubre con un tmpfs privado. Si no la
    // tiene, no se puede crear el punto de montaje sobre un montaje de solo lectura sin escribir en la real: entonces las dependencias se montan
    // ENTRADA POR ENTRADA (cada una en solo lectura) sobre un tmpfs, y las cachés son carpetas propias de ese tmpfs. En los dos casos se puede
    // escribir en la caché, lo escrito se pierde al acabar la orden y la carpeta real no se toca.
    const faltan: string[] = [];
    for (const cache of CACHES_EN_DEPENDENCIAS) if (!(await stat(path.join(desde, cache)).catch(() => null))?.isDirectory()) faltan.push(cache);
    if (faltan.length === 0) {
      a.push("--ro-bind", desde, acumulada);
      for (const cache of CACHES_EN_DEPENDENCIAS) a.push("--tmpfs", path.join(acumulada, cache));
    } else {
      a.push("--tmpfs", acumulada);
      for (const entrada of await readdir(desde)) {
        if ((CACHES_EN_DEPENDENCIAS as readonly string[]).includes(entrada)) continue;
        const origen = path.join(desde, entrada);
        if (!(await stat(origen).catch(() => null))) continue; // un enlace roto no se monta
        a.push("--ro-bind", origen, path.join(acumulada, entrada));
      }
      for (const cache of CACHES_EN_DEPENDENCIAS) a.push("--tmpfs", path.join(acumulada, cache));
      a.push("--remount-ro", acumulada); // el tmpfs de arriba queda en solo lectura (las entradas y las cachés, que son otros montajes, no)
    }
  }
  // 5. Lo que debe verse aunque esté bajo el /tmp privado (el .git real de un worktree), en solo lectura.
  for (const r of o.soloLectura ?? []) {
    const real = await realpath(r).catch(() => null);
    if (real) a.push("--ro-bind", real, real);
  }
  // 6. Entorno, solo la lista de permitidos; TMPDIR apunta al /tmp privado.
  const env = entornoDeOrden(p.entorno, p.home, { TMPDIR: "/tmp", ...(o.entornoExtra ?? {}) });
  a.push("--clearenv");
  for (const [k, v] of Object.entries(env)) a.push("--setenv", k, v);
  a.push("--chdir", copia, "--", p.shell, "-c", p.orden);
  return a;
}

const resolverMascas = (home: string, o: OpcionesOrden) =>
  resolverMascaras(home, o.secretos ?? SECRETOS_POR_DEFECTO, o.zocalos ?? zocalosPorDefecto());
