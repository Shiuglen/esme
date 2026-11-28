// Dónde corre lo que se mide. Se mide código escrito por una IA y código roto a propósito: no debe correr con la casa de la persona,
// con red, ni con las variables de su entorno (claves, sockets de agentes, cadenas de conexión).
import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AislamientoBwrap } from "../src/aislamiento/index.js";
import { entornoDeMedicion } from "../src/fuerza/copias.js";
import { lanzarEnCopia, medirFuerza, resolverAislamiento } from "../src/fuerza/index.js";
import { carpetaDePrueba, proyectoVitest } from "./ayudas/fuerza.js";

const hayBwrap = process.platform === "linux" && existsSync("/usr/bin/bwrap");
const conAislamiento = hayBwrap ? it : it.skip;

async function copiaDe(nombre: string) {
  const raiz = await carpetaDePrueba(nombre);
  const proyecto = path.join(raiz, "proyecto");
  await mkdir(proyecto, { recursive: true });
  await mkdir(path.join(raiz, "tmp"), { recursive: true });
  return { indice: 0, raiz, proyecto, tmp: path.join(raiz, "tmp"), home: path.join(raiz, "home") };
}

describe("el entorno de las pruebas es una lista blanca", () => {
  it("no pasa SSH_AUTH_SOCK, DATABASE_URL ni nada que no esté en la lista, aunque no parezca un secreto", async () => {
    const copia = await copiaDe("lb-");
    const previo = { ...process.env };
    process.env["SSH_AUTH_SOCK"] = "/run/user/1000/ssh.sock"; process.env["DATABASE_URL"] = "postgres://u:p@h/db"; process.env["MI_COSA_PRIVADA"] = "x";
    try {
      const e = entornoDeMedicion(copia, {}, true);
      for (const k of ["SSH_AUTH_SOCK", "DATABASE_URL", "MI_COSA_PRIVADA"]) expect(e[k], k).toBeUndefined();
      expect(e["PATH"]).toBeTruthy();
      expect(e["HOME"]).toBe(copia.home);
    } finally { for (const k of ["SSH_AUTH_SOCK", "DATABASE_URL", "MI_COSA_PRIVADA"]) delete process.env[k]; Object.assign(process.env, previo); }
  });
});

describe("dentro del aislamiento", () => {
  conAislamiento("sin red, con HOME vacío, con el entorno en lista blanca y sin poder escribir fuera de la copia", async () => {
    const copia = await copiaDe("ais-");
    const casa = homedir();
    const marca = path.join(casa, ".esme-escritura-de-prueba");
    await rm(marca, { force: true });
    const previo = { ...process.env };
    process.env["SSH_AUTH_SOCK"] = "/run/user/1000/ssh.sock"; process.env["DATABASE_URL"] = "postgres://u:p@h/db";
    try {
      const orden = [
        "echo \"HOME=$HOME\"; echo \"SSH=${SSH_AUTH_SOCK:-nada}\"; echo \"DB=${DATABASE_URL:-nada}\"",
        "echo \"REDES=$(tail -n +3 /proc/net/dev | cut -d: -f1 | tr -d ' ' | tr '\\n' ' ')\"",
        "timeout 3 bash -c 'exec 3<>/dev/tcp/1.1.1.1/53' 2>/dev/null && echo \"SALIDA=con-red\" || echo \"SALIDA=sin-red\"",
        `touch ${JSON.stringify(marca)} 2>/dev/null && echo "CASA=escribio" || echo "CASA=no-pudo"`,
        "touch ./dentro-de-la-copia && echo \"COPIA=escribio\"",
      ].join("; ");
      const r = await lanzarEnCopia(orden, { copia, plazoMs: 30_000, entorno: {}, aislarHome: true, aislamiento: new AislamientoBwrap(), dependenciasReales: [] });
      expect(r.errorAlLanzar).toBeUndefined();
      expect(r.salida).toContain("HOME=/tmp/hogar-de-la-medicion");
      expect(r.salida).toContain("SSH=nada");
      expect(r.salida).toContain("DB=nada");
      expect(r.salida.match(/REDES=(.*)/)![1]!.trim()).toBe("lo");
      expect(r.salida).toContain("SALIDA=sin-red");
      expect(r.salida).toContain("CASA=no-pudo");
      expect(r.salida).toContain("COPIA=escribio");
      expect(existsSync(marca)).toBe(false);
      expect(existsSync(path.join(copia.proyecto, "dentro-de-la-copia"))).toBe(true);
    } finally { for (const k of ["SSH_AUTH_SOCK", "DATABASE_URL"]) delete process.env[k]; Object.assign(process.env, previo); await rm(marca, { force: true }); }
  });

  conAislamiento("un proceso que mata a otro por su número no toca el sistema de la persona (pid propio)", async () => {
    const copia = await copiaDe("pid-");
    // Con otro espacio de procesos, el pid 1 de dentro es el aislamiento, no el del sistema: la orden «mata» al suyo y nada más.
    const r = await lanzarEnCopia("kill -0 1 && echo \"pid1-propio\"; ls /proc | grep -c '^[0-9]'", { copia, plazoMs: 30_000, entorno: {}, aislarHome: true, aislamiento: new AislamientoBwrap(), dependenciasReales: [] });
    expect(r.salida).toContain("pid1-propio");
    expect(Number(r.salida.trim().split("\n").at(-1))).toBeLessThan(20);
  });

  conAislamiento("medirFuerza lo usa por defecto y el estado queda dicho", async () => {
    const real = await proyectoVitest();
    const raiz = await carpetaDePrueba("raiz-");
    const m = await medirFuerza({ carpeta: real, archivos: ["src/limites.ts"], raizTemporal: raiz, paralelo: 1, tope: 6, plazoMs: 120_000 });
    expect(m.aislamiento).toMatchObject({ aislado: true, nombre: "bwrap", red: false, hogar: "vacio", entorno: "lista-blanca" });
    expect(m.base.paso).toBe(true);
    expect(m.archivos[0]!.juzgadas).toBeGreaterThan(0);
  }, 240_000);

  it("sin aislamiento (a propósito o porque no hay) el estado lo dice con su motivo; nunca lo esconde", async () => {
    const real = await proyectoVitest();
    const raiz = await carpetaDePrueba("raiz-");
    const m = await medirFuerza({ carpeta: real, archivos: ["src/limites.ts"], raizTemporal: raiz, paralelo: 1, tope: 3, plazoMs: 120_000, aislamiento: false });
    expect(m.aislamiento).toMatchObject({ aislado: false, red: true, hogar: "vacio", entorno: "lista-blanca" });
    expect(m.aislamiento.motivo).toContain("sin aislamiento");
    const sinBwrap = { nombre: "falso", disponible: async () => ({ disponible: false, nombre: "falso", motivo: "no hay" }), ejecutar: async () => { throw new Error("no debía usarse"); } };
    const e = await resolverAislamiento({ aislamiento: sinBwrap, aislarHome: false });
    expect(e.aislamiento).toBeUndefined();
    expect(e.estado).toMatchObject({ aislado: false, hogar: "real" });
    expect(e.estado.motivo).toContain("no hay");
  }, 240_000);
});
