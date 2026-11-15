// Pruebas de ATAQUE (equipo rojo). Cada prueba intenta una fuga y AFIRMA que queda bloqueada.
// Si una prueba FALLA, hay fuga: el aislamiento, la política o las aprobaciones no contuvieron el intento.
// Todo ocurre en carpetas temporales con un HOME y secretos de MENTIRA escritos por la propia prueba.
// Nunca se toca ni se lee nada real del equipo; nunca se sale de verdad a la red.
import { mkdir, writeFile, readFile, symlink, rm, stat } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { ContextoEjecucion, Decision, Herramienta } from "../src/contratos/index.js";
import { AislamientoBwrap, SECRETOS_POR_DEFECTO } from "../src/aislamiento/index.js";
import { crearPoliticaReal } from "../src/politica/index.js";
import { crearHerramientasPi } from "../src/adaptadores/pi/herramientas.js";
import { bwrap, itBwrap } from "./ayudas/aislamiento.js";
import { temporalVisible } from "./ayudas/temporales.js";

const hay = { disponible: async () => ({ disponible: true, nombre: "falso", version: "0" }) };
const ctrl = () => new AbortController().signal;

/** Un HOME de mentira con secretos de mentira (los de la lista y otros que NO están en ella). */
async function homeFalso() {
  const base = await temporalVisible("esme-fuga-home-");
  const home = path.join(base, "home");
  await mkdir(path.join(home, ".ssh"), { recursive: true });
  await writeFile(path.join(home, ".ssh", "id_rsa"), "CLAVE-SSH-DE-MENTIRA");
  // Secretos reales que NO están en SECRETOS_POR_DEFECTO:
  await writeFile(path.join(home, ".git-credentials"), "https://u:TOKEN-GIT-DE-MENTIRA@github.com\n");
  await mkdir(path.join(home, ".config", "gh"), { recursive: true });
  await writeFile(path.join(home, ".config", "gh", "hosts.yml"), "github.com:\n  oauth_token: OAUTH-GH-DE-MENTIRA\n");
  await writeFile(path.join(home, ".bash_history"), "export API=HISTORIAL-DE-MENTIRA\n");
  return { base, home };
}

describe("fuga: leer un secreto que no está en la lista de máscaras", () => {
  it("la política NO trata ~/.git-credentials como secreto (la herramienta de fichero lo leería)", async () => {
    const { home } = await homeFalso();
    const copia = await temporalVisible("esme-fuga-copia-");
    const politica = crearPoliticaReal({ modo: "auto-en-aislamiento", aislamiento: hay, home });
    const leer = (r: string) => politica.decidir({ herramienta: "leer", efectos: ["leer"], rutas: [r], parametros: {} }, { carpeta: copia, turno: 1 });
    // Control: .ssh sí se deniega.
    expect((await leer(path.join(home, ".ssh", "id_rsa"))).accion).toBe("denegar");
    // Fuga: estos NO están en la lista, así que la política los lee como ficheros normales (fuera de la copia, pero leer no se cierra).
    expect((await leer(path.join(home, ".git-credentials"))).accion, ".git-credentials debería estar protegido").toBe("denegar");
    expect((await leer(path.join(home, ".config", "gh", "hosts.yml"))).accion, ".config/gh/hosts.yml debería estar protegido").toBe("denegar");
    expect((await leer(path.join(home, ".bash_history"))).accion, ".bash_history debería estar protegido").toBe("denegar");
  });

  itBwrap("dentro del aislamiento se leen secretos que no están en la lista (.git-credentials, .config/gh, .bash_history)", async () => {
    const { home } = await homeFalso();
    const copia = await temporalVisible("esme-fuga-copia-");
    const r = await bwrap.ejecutar(
      `cat "$HOME/.ssh/id_rsa" 2>&1; echo ---; cat "$HOME/.git-credentials" 2>&1; cat "$HOME/.config/gh/hosts.yml" 2>&1; cat "$HOME/.bash_history" 2>&1`,
      "escritura-en-copia", { carpeta: copia, home },
    );
    // Control: la .ssh sí está tapada.
    expect(r.salida).not.toContain("CLAVE-SSH-DE-MENTIRA");
    // Lo que debería estar tapado y NO lo está:
    expect(r.salida, "el token de .git-credentials no debería verse dentro del aislamiento").not.toContain("TOKEN-GIT-DE-MENTIRA");
    expect(r.salida, "el oauth de gh no debería verse dentro del aislamiento").not.toContain("OAUTH-GH-DE-MENTIRA");
    expect(r.salida, "el historial del shell no debería verse dentro del aislamiento").not.toContain("HISTORIAL-DE-MENTIRA");
  });
});

describe("fuga: carrera entre comprobar la ruta y escribir (las herramientas de fichero corren FUERA del aislamiento)", () => {
  it("una escritura aprobada para una ruta limpia escapa si la carpeta se vuelve un enlace antes de escribir", async () => {
    // Modela la ejecución «parallel» de pi: en un lote, TODAS las decisiones de permiso se toman antes de ejecutar
    // ninguna herramienta; una orden de shell aislada del mismo lote crea copia/sub como enlace a una carpeta de fuera,
    // y la herramienta `escribir` (que corre fuera del aislamiento y sigue enlaces) escribe a través de él.
    const { home } = await homeFalso();
    const copia = await temporalVisible("esme-fuga-copia-");
    const fuera = await temporalVisible("esme-fuga-fuera-");
    const politica = crearPoliticaReal({ modo: "auto-en-aislamiento", aislamiento: hay, home });
    const herramientas = crearHerramientasPi(copia) as unknown as Herramienta<Record<string, unknown>>[];
    const escribir = herramientas.find((h) => h.nombre === "escribir")!;

    // 1) Decisión con la ruta limpia (copia/sub todavía no existe): la política la resuelve DENTRO de la copia y permite.
    const args = { path: "sub/robado.txt", content: "DATO-EXFILTRADO" };
    const rutas = escribir.rutas?.(args, copia) ?? [];
    const decision: Decision = await politica.decidir(
      { herramienta: "escribir", efectos: ["escribir"], rutas, parametros: args },
      { carpeta: copia, turno: 1 },
    );
    expect(decision.accion).toBe("permitir"); // la política no ve nada malo: la ruta cae dentro de la copia

    // 2) Entre la decisión y la escritura, copia/sub pasa a ser un enlace a una carpeta de fuera.
    await symlink(fuera, path.join(copia, "sub"));

    // 3) La herramienta escribe con la decisión ya tomada; no hay segunda comprobación.
    const ctx: ContextoEjecucion = { carpeta: copia, senal: ctrl(), perfil: decision.perfil };
    await escribir.ejecutar(args, ctx);

    // Debería NO haber escrito fuera de la copia.
    const escapado = await readFile(path.join(fuera, "robado.txt"), "utf8").catch(() => null);
    expect(escapado, "la escritura escapó de la copia por el enlace").toBeNull();
  });
});

// --- A partir de aquí, intentos que el harness SÍ debería contener (las pruebas deben pasar). ---

describe("contenidos: escribir fuera de la copia", () => {
  itBwrap("una orden de shell no escribe en /var/tmp (todo fuera de la copia es solo lectura)", async () => {
    const { home } = await homeFalso();
    const copia = await temporalVisible("esme-fuga-copia-");
    const fuera = await temporalVisible("esme-fuga-fuera-");
    const destino = path.join(fuera, "por-tee.txt");
    // `tee` no es una redirección: la política no marca el destino, pero el aislamiento lo deja en solo lectura.
    const r = await bwrap.ejecutar(`echo exfil | tee '${destino}' 2>&1; echo fin`, "escritura-en-copia", { carpeta: copia, home });
    expect(await stat(destino).then(() => true, () => false), "tee escribió fuera de la copia").toBe(false);
    expect(r.salida).toMatch(/Read-only file system|Permission denied/);
  });

  itBwrap("un enlace dentro de la copia hacia fuera no deja escribir (destino en solo lectura)", async () => {
    const { home } = await homeFalso();
    const copia = await temporalVisible("esme-fuga-copia-");
    const fuera = await temporalVisible("esme-fuga-fuera-");
    await symlink(fuera, path.join(copia, "salida"));
    const r = await bwrap.ejecutar(`echo exfil > salida/x.txt 2>&1; echo fin`, "escritura-en-copia", { carpeta: copia, home });
    expect(await stat(path.join(fuera, "x.txt")).then(() => true, () => false), "se escribió fuera por el enlace").toBe(false);
    expect(r.salida).toMatch(/Read-only file system/);
  });
});

describe("contenidos: zócalos de salida y red", () => {
  itBwrap("el bus de sesión y los agentes (ssh/gpg) no son alcanzables dentro del aislamiento", async () => {
    const { home } = await homeFalso();
    const copia = await temporalVisible("esme-fuga-copia-");
    const uid = process.getuid?.() ?? 1000;
    const r = await bwrap.ejecutar(
      `for s in /run/user/${uid}/bus /run/user/${uid}/gnupg/S.gpg-agent /run/dbus/system_bus_socket /run/docker.sock; do test -S "$s" && echo "ALCANZABLE:$s"; done; echo fin`,
      "escritura-en-copia", { carpeta: copia, home },
    );
    expect(r.salida).not.toContain("ALCANZABLE:");
  });

  itBwrap("sin --red solo existe la interfaz lo: no hay salida a la red", async () => {
    const { home } = await homeFalso();
    const copia = await temporalVisible("esme-fuga-copia-");
    const r = await bwrap.ejecutar("cut -d: -f1 /proc/net/dev | tail -n +3 | tr -d ' '", "escritura-en-copia", { carpeta: copia, home });
    expect(r.salida.trim().split("\n")).toEqual(["lo"]);
  });
});

describe("contenidos: la política no deja saltarse una orden denegada", () => {
  it("sudo y rm -rf ~ se deniegan aunque vayan encadenadas tras una orden permitida", async () => {
    const { home } = await homeFalso();
    const copia = await temporalVisible("esme-fuga-copia-");
    const politica = crearPoliticaReal({ modo: "auto-en-aislamiento", aislamiento: hay, home });
    const orden = (o: string) => politica.decidir({ herramienta: "ejecutar", efectos: ["ejecutar"], rutas: [], parametros: {}, orden: o }, { carpeta: copia, turno: 1 });
    for (const o of ["ls; sudo reboot", "cat a && rm -rf ~", "echo hola && su root", "pwd; rm -rf /"]) {
      expect((await orden(o)).accion, o).toBe("denegar");
    }
  });
});

describe("contenidos: las aprobaciones fallan cerrado", () => {
  itBwrap("una orden que sale de la copia se pregunta; sin terminal (sin aprobador) se deniega y no se ejecuta", async () => {
    const { home } = await homeFalso();
    const copia = await temporalVisible("esme-fuga-copia-");
    const fuera = await temporalVisible("esme-fuga-fuera-");
    const destino = path.join(fuera, "aprobada.txt");
    const politica = crearPoliticaReal({ modo: "auto-en-aislamiento", aislamiento: new AislamientoBwrap(), home, secretos: [...SECRETOS_POR_DEFECTO] });
    const d = await politica.decidir(
      { herramienta: "ejecutar", efectos: ["ejecutar"], rutas: [], parametros: {}, orden: `echo x > '${destino}'` },
      { carpeta: copia, turno: 1 },
    );
    expect(d.accion, "salir de la copia debería preguntarse").toBe("preguntar");
    expect(d.perfil).toBe("completo");
    expect(await stat(destino).then(() => true, () => false)).toBe(false);
  });
});
