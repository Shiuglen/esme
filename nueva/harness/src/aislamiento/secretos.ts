// Qué se tapa dentro del aislamiento. De estas rutas SOLO se mira si existen (lstat): nunca su contenido.
import { lstat, readdir, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { contenida, resolverReal } from "../falsos/politica-falsa.js";

/** Rutas bajo HOME que dentro del aislamiento no se ven (carpeta: tmpfs vacío; fichero: /dev/null encima). */
export const SECRETOS_POR_DEFECTO: readonly string[] = [
  ".ssh", ".gnupg", ".aws", ".config/gcloud", ".netrc", ".npmrc", ".docker/config.json", ".kube",
  ".local/share/keyrings", ".password-store", ".claude", ".claude.json", ".dsh", "rea", ".mozilla",
  ".config/google-chrome", ".config/chromium", ".config/Esme",
  // Credenciales en claro de otras herramientas (la lista cerrada no basta: ver también PATRON_SECRETO).
  ".git-credentials", ".config/git/credentials", ".config/gh", ".config/hub", ".config/glab-cli", ".config/github-copilot",
  ".config/op", ".config/rclone", ".config/doctl", ".config/heroku", ".config/netlify", ".config/stripe", ".config/sops",
  ".config/configstore", ".config/ngrok", ".config/Bitwarden", ".config/1Password", ".config/Signal", ".config/Slack",
  ".config/discord", ".config/pip", ".config/pypoetry", ".local/share/com.vercel.cli", ".azure", ".oci", ".terraform.d",
  ".pypirc", ".yarnrc", ".yarnrc.yml", ".pgpass", ".my.cnf", ".s3cfg", ".boto", ".dockercfg", ".gem/credentials",
  ".cargo/credentials", ".cargo/credentials.toml", ".m2/settings-security.xml", ".vault-token", ".Xauthority", ".ICEauthority",
  ".bash_history", ".zsh_history", ".python_history", ".psql_history", ".mysql_history", ".node_repl_history", ".lesshst",
  ".local/share/fish/fish_history",
];

/** Nombres que delatan un secreto aunque no estén en la lista: historiales del shell, credenciales, tokens… */
export const PATRON_SECRETO = /(^|[._-])(history|credentials?|tokens?|secrets?|pgpass|netrc|pypirc|htpasswd|vault-token|authinfo)([._-]|$)/i;
/** Carpetas cuyos hijos directos también se examinan con PATRON_SECRETO (además de los hijos directos de HOME). */
const CARPETAS_A_EXAMINAR = [".config", ".cargo", ".gem", ".docker", ".local/share", ".local/state", ".cache"];

/** Rutas de HOME (existentes) cuyo nombre casa con PATRON_SECRETO: hijos directos de HOME y de unas pocas carpetas conocidas.
 *  Se mira cada vez (un secreto que aparece después también queda cubierto). Solo nombres, nunca contenido. */
export async function descubrirSecretos(base: string): Promise<string[]> {
  const r: string[] = [];
  for (const sub of ["", ...CARPETAS_A_EXAMINAR]) {
    const dir = sub ? path.join(base, sub) : base;
    let nombres: string[];
    try { nombres = await readdir(dir); } catch { continue; }
    for (const n of nombres) if (PATRON_SECRETO.test(n) && (sub !== "" || n.startsWith("."))) r.push(path.join(dir, n));
  }
  return r;
}

/** La lista efectiva: la dada (relativa a HOME o absoluta) más lo descubierto por nombre. */
export async function secretosEfectivos(home: string | undefined, secretos: readonly string[]): Promise<string[]> {
  let base: string | undefined;
  if (home) { try { base = await realpath(home); } catch { base = undefined; } }
  const dados = base ? secretos.map((s) => (path.isAbsolute(s) ? s : path.join(base!, s))) : secretos.filter((s) => path.isAbsolute(s));
  return base ? [...dados, ...(await descubrirSecretos(base))] : dados;
}

/** ¿Esta ruta (real) cae dentro de un secreto o un zócalo? Devuelve la ruta protegida que la contiene. */
export function crearGuardaSecretos(o: { home?: string; secretos?: readonly string[]; zocalos?: readonly string[] } = {}): (ruta: string) => Promise<string | undefined> {
  const home = o.home ?? homedir();
  const secretos = o.secretos ?? SECRETOS_POR_DEFECTO;
  const zocalos = o.zocalos ?? zocalosPorDefecto();
  return async (ruta) => {
    const real = await resolverReal(ruta).catch(() => ruta);
    const candidatos = [...(await secretosEfectivos(home, secretos)), ...zocalos];
    for (const c of candidatos) {
      const p = await resolverReal(c).catch(() => c);
      if (contenida(p, real)) return p;
    }
    return undefined;
  };
}

/** Zócalos y ficheros que permiten salir del aislamiento: bus de sesión y del sistema, agentes de ssh y gpg
 *  (viven bajo /run/user/<uid>), docker, podman, containerd, snapd. */
export function zocalosPorDefecto(uid: number = process.getuid?.() ?? 1000): readonly string[] {
  return [
    `/run/user/${uid}`, "/run/dbus", "/run/docker.sock", "/run/docker", "/run/podman", "/run/containerd",
    "/run/snapd.socket", "/run/snapd-snap.socket", "/run/libvirt",
  ];
}

export type Mascaras = { readonly carpetas: readonly string[]; readonly ficheros: readonly string[] };

/** Rutas absolutas y reales de lo que existe. Las que no existen se omiten; un enlace se tapa por su destino. */
export async function resolverMascaras(home: string | undefined, secretos: readonly string[], zocalos: readonly string[]): Promise<Mascaras> {
  const carpetas = new Set<string>();
  const ficheros = new Set<string>();
  const candidatos = [...(await secretosEfectivos(home, secretos)), ...zocalos];
  for (const c of candidatos) {
    try {
      await lstat(c);
      const real = await realpath(c);
      const s = await lstat(real);
      (s.isDirectory() ? carpetas : ficheros).add(real);
    } catch { /* no existe: nada que tapar */ }
  }
  return { carpetas: [...carpetas], ficheros: [...ficheros] };
}
