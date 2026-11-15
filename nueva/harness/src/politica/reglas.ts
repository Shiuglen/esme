// Reglas por prefijo de orden (idea: execpolicy de Codex, Apache-2.0; código propio, sin Starlark).
// Una regla casa si los primeros tokens de la orden simple son exactamente su prefijo (sin normalizar: `./ls` no es `ls`).
// Garantiza: «permitir» solo cambia lo que se pregunta DENTRO del aislamiento; nunca vale como prueba de que algo es
// seguro fuera de él (la política sigue preguntando por salir de la copia o por usar el perfil completo).
import type { PerfilAislamiento } from "../contratos/index.js";

export type AccionRegla = "permitir" | "preguntar" | "denegar";
export type Capa = "usuario" | "sesion" | "defecto";

export type ReglaPrefijo = {
  readonly prefijo: readonly string[];
  readonly accion: AccionRegla;
  /** Con «permitir»: perfil mínimo con el que corre (por defecto, escritura-en-copia). */
  readonly perfil?: PerfilAislamiento;
  /** La orden usa red: permitirla (o aprobarla) la activa dentro del aislamiento. */
  readonly red?: boolean;
  readonly motivo?: string;
  /** Si devuelve true, la regla NO se aplica a esta orden (p. ej. `find -delete`). */
  readonly salvo?: (argv: readonly string[]) => boolean;
};

export type ReglaConCapa = ReglaPrefijo & { readonly capa: Capa };

const tiene = (...flags: string[]) => (argv: readonly string[]) => argv.some((a) => flags.some((f) => a === f || a.startsWith(f + "=")));

const SOLO_LECTURA = ["ls", "cat", "head", "tail", "wc", "pwd", "echo", "true", "false", "grep", "rg", "stat", "file", "tree", "du", "df", "which", "whoami", "date", "uname", "id", "hostname", "basename", "dirname", "realpath", "uniq", "cut", "tr", "diff", "cmp", "md5sum", "sha1sum", "sha256sum"];

export const REGLAS_POR_DEFECTO: readonly ReglaPrefijo[] = [
  // Nunca.
  ...["sudo", "su", "doas", "pkexec", "mkfs", "shutdown", "reboot", "poweroff"].map((p): ReglaPrefijo => ({ prefijo: [p], accion: "denegar", motivo: `«${p}» no se ejecuta desde el agente` })),
  { prefijo: ["rm", "-rf", "/"], accion: "denegar", motivo: "borrar la raíz" },
  { prefijo: ["rm", "-rf", "~"], accion: "denegar", motivo: "borrar el HOME" },
  { prefijo: ["rm", "-fr", "/"], accion: "denegar", motivo: "borrar la raíz" },
  { prefijo: ["rm", "-fr", "~"], accion: "denegar", motivo: "borrar el HOME" },
  // Lectura: corren en el perfil solo-lectura.
  ...SOLO_LECTURA.map((p): ReglaPrefijo => ({ prefijo: [p], accion: "permitir", perfil: "solo-lectura" })),
  { prefijo: ["sort"], accion: "permitir", perfil: "solo-lectura", salvo: tiene("-o", "--output") },
  { prefijo: ["find"], accion: "permitir", perfil: "solo-lectura", salvo: tiene("-exec", "-execdir", "-ok", "-okdir", "-delete", "-fprint", "-fprint0", "-fprintf", "-fls") },
  ...["status", "diff", "log", "show", "rev-parse", "ls-files", "blame", "describe"].map((s): ReglaPrefijo => ({ prefijo: ["git", s], accion: "permitir", perfil: "solo-lectura", salvo: tiene("--output", "--ext-diff", "--open-files-in-pager", "-O") })),
  // Red: se pregunta (o se permite con --red). Aprobarla la activa dentro del aislamiento, no lo saca de él.
  ...["curl", "wget", "ssh", "scp", "sftp", "rsync", "nc", "ncat", "netcat", "telnet", "ftp", "ping", "npx", "apt", "apt-get", "dnf", "brew", "docker", "podman", "gh"].map((p): ReglaPrefijo => ({ prefijo: [p], accion: "preguntar", red: true, motivo: `«${p}» usa la red` })),
  ...[["git", "clone"], ["git", "fetch"], ["git", "pull"], ["git", "push"], ["git", "ls-remote"], ["git", "remote", "update"], ["git", "submodule"],
    ["npm", "install"], ["npm", "i"], ["npm", "ci"], ["npm", "add"], ["npm", "update"], ["npm", "publish"], ["npm", "view"], ["npm", "search"], ["npm", "audit"], ["npm", "exec"], ["npm", "create"], ["npm", "init"],
    ["pnpm", "install"], ["pnpm", "i"], ["pnpm", "add"], ["pnpm", "update"], ["pnpm", "dlx"], ["pnpm", "publish"], ["yarn", "install"], ["yarn", "add"], ["yarn", "upgrade"], ["yarn", "dlx"],
    ["bun", "install"], ["bun", "add"], ["pip", "install"], ["pip", "download"], ["pip3", "install"], ["pip3", "download"], ["python", "-m", "pip"], ["python3", "-m", "pip"],
    ["uv", "pip"], ["uv", "add"], ["uv", "sync"], ["uv", "lock"], ["uv", "run"], ["cargo", "build"], ["cargo", "fetch"], ["cargo", "install"], ["cargo", "update"], ["cargo", "publish"], ["cargo", "add"],
    ["go", "get"], ["go", "mod"], ["go", "install"]].map((p): ReglaPrefijo => ({ prefijo: p, accion: "preguntar", red: true, motivo: `«${p.join(" ")}» usa la red` })),
];

export const coincide = (r: ReglaPrefijo, argv: readonly string[]): boolean =>
  r.prefijo.length <= argv.length && r.prefijo.every((t, i) => argv[i] === t) && !(r.salvo?.(argv));

const PESO_CAPA: Record<Capa, number> = { usuario: 3, sesion: 2, defecto: 1 };
const PESO_ACCION: Record<AccionRegla, number> = { denegar: 3, preguntar: 2, permitir: 1 };

/** La regla que manda: una «denegar» gana siempre; si no, la de prefijo más largo; a igual largo, la capa más alta
 *  (usuario > sesión > defecto); a igual capa, denegar > preguntar > permitir. */
export function reglaQueManda(reglas: readonly ReglaConCapa[], argv: readonly string[]): ReglaConCapa | undefined {
  const casan = reglas.filter((r) => coincide(r, argv));
  const nunca = casan.find((r) => r.accion === "denegar");
  if (nunca) return nunca;
  return [...casan].sort((a, b) =>
    b.prefijo.length - a.prefijo.length || PESO_CAPA[b.capa] - PESO_CAPA[a.capa] || PESO_ACCION[b.accion] - PESO_ACCION[a.accion])[0];
}

const CON_SUBCOMANDO = new Set(["git", "npm", "pnpm", "yarn", "cargo", "go", "docker", "podman", "kubectl", "uv", "pip", "pip3", "apt", "apt-get", "brew", "bun", "gh", "make"]);

/** Prefijo que se ofrece recordar para una orden simple: el programa y, si lo tiene, su subcomando. */
export function proponerPrefijo(argv: readonly string[]): readonly string[] {
  if (argv.length >= 2 && CON_SUBCOMANDO.has(argv[0]!) && !argv[1]!.startsWith("-")) return [argv[0]!, argv[1]!];
  return [argv[0]!];
}
