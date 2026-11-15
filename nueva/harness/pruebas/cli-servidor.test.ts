// De punta a punta con las órdenes de verdad: `esme-servidor` (WebSocket y stdio) y `esme-cliente`; `esme-run` sigue funcionando;
// y un servidor al que se mata (SIGKILL) a mitad de tarea no deja procesos y la tarea se retoma.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { conectar } from "../src/cliente/index.js";
import { ServidorEsme, fabricaPorDefecto } from "../src/servidor/index.js";
import { itBwrap, procesosConMarca } from "./ayudas/aislamiento.js";
import { RAIZ_HARNESS, esEstado, esperar, lanzarServidor, leerLog } from "./ayudas/servidor.js";
import { repoTemporal, temporal, temporalVisible } from "./ayudas/temporales.js";

const ejecutar = (args: string[], env: NodeJS.ProcessEnv = {}) =>
  new Promise<{ codigo: number | null; salida: string }>((resolve) => {
    const p = spawn(process.execPath, ["--import", "tsx", ...args], { cwd: RAIZ_HARNESS, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    let s = "";
    p.stdout.on("data", (b: Buffer) => { s += b.toString(); });
    p.stderr.on("data", (b: Buffer) => { s += b.toString(); });
    p.on("close", (codigo) => resolve({ codigo, salida: s }));
  });
const CLIENTE = path.join(RAIZ_HARNESS, "src/cli/esme-cliente.ts");
const RUN = path.join(RAIZ_HARNESS, "src/cli/esme-run.ts");

describe("esme-servidor --ws y esme-cliente", () => {
  itBwrap("el cliente lanza una tarea del modelo falso de punta a punta: eventos en vivo, diferencia, verificación; luego aplica", async () => {
    const srv = await lanzarServidor(["--ws", "--falso"]);
    const real = await repoTemporal({ "package.json": JSON.stringify({ scripts: { test: "node -e 0" } }), "LEEME.md": "# hola\n" });
    const r = await ejecutar([CLIENTE, "--datos", srv.datos, "--carpeta", real, "--modelo", "falso", "escribe una nota"]);
    expect(r.salida).toContain("[turno 1] inicio");
    expect(r.salida).toContain("[recibo] completado");
    expect(r.salida).toContain("[tarea] terminada");
    expect(r.salida).toContain("+ NOTA-ESME.md");
    expect(r.salida).toMatch(/VERIFICACIÓN: COMPROBADO/);
    expect(r.salida).not.toContain(srv.ficha());
    expect(r.codigo).toBe(0);

    const lista = await ejecutar([CLIENTE, "--datos", srv.datos, "--lista"]);
    expect(lista.salida).toMatch(/terminada/);
    const id = /Sesión ([a-f0-9]{8})\./.exec(r.salida)![1]!;
    const dif = await ejecutar([CLIENTE, "--datos", srv.datos, "--diferencia", id]);
    expect(dif.salida).toContain("+Tarea: escribe una nota");
    const ap = await ejecutar([CLIENTE, "--datos", srv.datos, "--aplicar", id]);
    expect(ap.codigo).toBe(0);
    expect(readFileSync(path.join(real, "NOTA-ESME.md"), "utf8")).toBe("Tarea: escribe una nota\n");
    // Sin servidor o con ficha mala: error claro, no cuelgue.
    const info = await ejecutar([CLIENTE, "--datos", srv.datos, "--info"]);
    expect(JSON.parse(info.salida).aislamiento.disponible).toBe(true);
    const sin = await ejecutar([CLIENTE, "--datos", path.join(srv.datos, "no-hay")]);
    expect(sin.codigo).toBe(2);
    expect(sin.salida).toMatch(/no hay servidor/);
    expect(await srv.terminar()).toBe(0);
  }, 90_000);

  itBwrap("con una tarea que pide permiso, el cliente sin terminal deniega (falla cerrado); con --permitir-ejecutar, contesta una vez", async () => {
    const srv = await lanzarServidor(["--ws", "--falso"]);
    const real = await repoTemporal({ "LEEME.md": "# hola\n" });
    const sinTerminal = await ejecutar([CLIENTE, "--datos", srv.datos, "--carpeta", real, "--modelo", "falso:fuera", "sal"]);
    expect(sinTerminal.salida).toContain("APROBACIÓN PEDIDA");
    expect(sinTerminal.salida).toMatch(/aprobación \[ap-f1\]: denegar/);
    expect(sinTerminal.salida).toContain("[tarea] terminada");
    const permitido = await ejecutar([CLIENTE, "--datos", srv.datos, "--carpeta", real, "--modelo", "falso:fuera", "--permitir-ejecutar", "sal"]);
    expect(permitido.salida).toMatch(/aprobación \[ap-f1\]: permitir-una-vez \(persona\)/);
    for (const f of [`/var/tmp/esme-FUERA-DE-LA-COPIA-${srv.proc.pid}.txt`]) expect(existsSync(f)).toBe(true);
    spawnSync("rm", ["-f", `/var/tmp/esme-FUERA-DE-LA-COPIA-${srv.proc.pid}.txt`]);
    await srv.terminar();
  }, 90_000);
});

describe("esme-servidor --stdio", () => {
  it("atiende por stdin/stdout y termina solo al cerrarse la entrada", async () => {
    const srv = await lanzarServidor(["--stdio", "--falso"]);
    const c = await conectar({ stdio: srv.proc, capacidades: ["aprobaciones"] });
    const real = await repoTemporal({ "LEEME.md": "# hola\n" });
    const r = await c.crearSesion({ carpeta: real, tarea: "nota", modelo: "falso", verificar: false });
    await c.esperarEvento(r.sesion, esEstado("terminada"), 60_000);
    expect((await c.diferencia(r.sesion)).archivos.map((d) => d.ruta)).toEqual(["NOTA-ESME.md"]);
    const fin = new Promise<number | null>((res) => srv.proc.once("close", (x) => res(x)));
    await c.cerrar();
    expect(await fin).toBe(0);
    expect(srv.salida()).toContain("atendiendo por stdio");
  }, 90_000);
});

describe("esme-run sigue funcionando", () => {
  it("una tarea del modelo falso en una carpeta temporal, con el cerrojo de sesión", async () => {
    const datos = await temporalVisible("esme-run-");
    const real = await repoTemporal({ "LEEME.md": "# hola\n" });
    const r = await ejecutar([RUN, "--falso", "--carpeta", real, "--datos", datos, "escribe una nota"], { HOME: await temporal("esme-home-") });
    expect(r.codigo).toBe(0);
    expect(r.salida).toContain("[recibo] completado");
    expect(r.salida).toContain("+ NOTA-ESME.md");
    const id = /Sesión ([a-f0-9]{8}) guardada/.exec(r.salida)![1]!;
    expect(existsSync(path.join(datos, "sesiones", `${id}.cerrojo`))).toBe(false); // soltó el cerrojo al acabar
    const ap = await ejecutar([RUN, "--falso", "--datos", datos, "--aplicar", id], { HOME: await temporal("esme-home-") });
    expect(ap.codigo).toBe(0);
  }, 60_000);
});

describe("un servidor al que se mata a mitad de tarea", () => {
  itBwrap("SIGKILL: no queda ningún proceso, la tarea pasa a «cortada» al volver y se retoma", async () => {
    const srv = await lanzarServidor(["--ws", "--falso"]);
    const marca = `ESME-LENTO-${srv.proc.pid}`;
    const c = await conectar({ ws: srv.url(), ficha: srv.ficha(), capacidades: ["aprobaciones"], reconectar: false });
    const real = await repoTemporal({ "x.txt": "x\n" });
    const r = await c.crearSesion({ carpeta: real, tarea: "espera", modelo: "falso:lento", verificar: false });
    await esperar(() => procesosConMarca(marca).length > 0, 30_000, "la orden lenta viva");
    srv.proc.kill("SIGKILL");
    await new Promise((x) => srv.proc.once("close", x));
    await esperar(() => procesosConMarca(marca).length === 0, 10_000, "que no quede ningún proceso tras matar al servidor");
    await c.cerrar();
    // El estado en disco dice «en marcha» (nadie pudo cambiarlo); el servidor nuevo lo reconcilia: cortada.
    expect(leerLog(srv.datos, r.sesion).at(-1)?.evento).not.toMatchObject({ estado: "cortada" });
    const nuevo = await ServidorEsme.crear({ datos: srv.datos, fabrica: fabricaPorDefecto({ falso: true }), verificarAlFinal: false });
    try {
      expect(leerLog(srv.datos, r.sesion).at(-1)?.evento).toMatchObject({ tipo: "tarea.estado", estado: "cortada" });
      const seqs = leerLog(srv.datos, r.sesion).map((x) => x.seq);
      expect(seqs.every((x, i) => x === i + 1)).toBe(true);
      const { escucharWs } = await import("../src/servidor/index.js");
      const ws = await escucharWs(nuevo, { puerto: 0 });
      const c2 = await conectar({ ws: ws.url, ficha: ws.ficha, capacidades: ["aprobaciones"] });
      try {
        expect((await c2.lista()).sesiones.find((x) => x.id === r.sesion)?.estado).toBe("cortada");
        await c2.suscribir(r.sesion);
        await c2.seguir({ sesion: r.sesion, texto: "sigue", verificar: false });
        await c2.esperarEvento(r.sesion, esEstado("terminada"), 60_000);
      } finally { await c2.cerrar(); }
    } finally { await nuevo.cerrar(); }
  }, 120_000);
});
