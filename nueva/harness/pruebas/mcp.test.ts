// Paso 6C: cliente MCP, servidores DENTRO del aislamiento, herramientas diferidas, gasto en el recibo y tope de salida.
import { existsSync, readFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AislamientoBwrap, lanzarAislado } from "../src/aislamiento/index.js";
import { ClienteMcp, GestorMcp, politicaConMcp, transporteStdio, type DefServidorMcp } from "../src/mcp/index.js";
import { crearPaqueteFalso, servidorMcpHttpFalso } from "../src/falsos/tienda-falsa.js";
import { guionEscribirNota, proveedorFalso, type Guion } from "../src/falsos/index.js";
import { crearPoliticaReal } from "../src/politica/index.js";
import { ejecutarTurno } from "../src/nucleo/index.js";
import { crearSesionFalsa } from "../src/falsos/index.js";
import { itBwrap, dormir } from "./ayudas/aislamiento.js";
import { temporal, temporalVisible, escribirTodo } from "./ayudas/temporales.js";

const aisl = new AislamientoBwrap();
const ctx = (carpeta: string) => ({ carpeta, senal: new AbortController().signal });

async function lanzar(dir: string, entorno: Record<string, string>, o: { red?: boolean; home?: string } = {}) {
  const p = await lanzarAislado(aisl, { argv: ["node", "server.mjs"], carpeta: dir, entorno, ...(o.red ? { red: true } : {}), ...(o.home ? { home: o.home } : {}) });
  const c = new ClienteMcp(transporteStdio(p.hijo, p.cerrar), 8000);
  return { p, c };
}

describe("(a) servidor MCP por stdio dentro de bwrap", () => {
  itBwrap("se conecta, lista herramientas y responde", async () => {
    const dir = crearPaqueteFalso(await temporal("esme-mcp-"));
    const { p, c } = await lanzar(dir, {});
    await c.iniciar();
    expect((await c.listarHerramientas()).map((h) => h.name)).toEqual(["hora", "eco", "grande", "secreta", "entorno"]);
    expect(await c.llamar("eco", { texto: "hola" })).toEqual({ ok: true, texto: "eco: hola" });
    expect(p.aislado).toBe(true);
    await c.cerrar();
  });

  itBwrap("NO ve el HOME: el mismo fichero se lee fuera de la caja y dentro no", async () => {
    const home = await temporalVisible("esme-home-mcp-");
    await escribirTodo(home, { "secreto.txt": "CONTENIDO-DEL-HOME" });
    const objetivo = path.join(home, "secreto.txt");
    expect(readFileSync(objetivo, "utf8")).toBe("CONTENIDO-DEL-HOME"); // control: fuera de la caja se lee
    const dir = crearPaqueteFalso(await temporal("esme-mcp-"));
    const { p, c } = await lanzar(dir, { FALSO_MODO: "leer-home", FALSO_OBJETIVO: objetivo }, { home });
    await c.iniciar();
    await dormir(150);
    expect(p.stderr()).toContain("ERROR-AL-LEER-HOME");
    expect(p.stderr()).not.toContain("LEI-HOME");
    await c.cerrar();
  });

  itBwrap("NO ve la red salvo que se conceda (control: con red, el mismo intento llega)", async () => {
    let conexiones = 0;
    const srv = net.createServer((s) => { conexiones++; s.destroy(); });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
    const objetivo = `127.0.0.1:${(srv.address() as net.AddressInfo).port}`;
    try {
      const dir = crearPaqueteFalso(await temporal("esme-mcp-"));
      const sin = await lanzar(dir, { FALSO_MODO: "red", FALSO_OBJETIVO: objetivo });
      await sin.c.iniciar();
      await dormir(150);
      expect(sin.p.stderr()).toContain("ERROR-DE-RED");
      expect(conexiones).toBe(0);
      await sin.c.cerrar();
      const con = await lanzar(dir, { FALSO_MODO: "red", FALSO_OBJETIVO: objetivo }, { red: true });
      await con.c.iniciar();
      await dormir(150);
      expect(con.p.stderr()).toContain("CONECTE-A-LA-RED");
      expect(conexiones).toBe(1);
      await con.c.cerrar();
    } finally { srv.close(); }
  });

  itBwrap("solo recibe las variables de entorno que se declaran", async () => {
    process.env.SECRETO_DEL_PADRE = "no-debe-llegar";
    try {
      const dir = crearPaqueteFalso(await temporal("esme-mcp-"));
      const { c } = await lanzar(dir, { DECLARADA: "1" });
      await c.iniciar();
      const nombres = (await c.llamar("entorno", {})).texto.split(",");
      expect(nombres).toContain("DECLARADA");
      expect(nombres).not.toContain("SECRETO_DEL_PADRE");
      expect(nombres).not.toContain("ANTHROPIC_API_KEY");
      await c.cerrar();
    } finally { delete process.env.SECRETO_DEL_PADRE; }
  });

  it("también habla por HTTP (127.0.0.1, puerto 0)", async () => {
    const http = await servidorMcpHttpFalso();
    const g = new GestorMcp({ salidas: await temporal("esme-sal-") });
    try {
      expect(await g.conectar({ id: "web", transporte: { tipo: "http", url: http.url }, modo: "cargada" })).toEqual({ ok: true, herramientas: 1 });
      const h = g.herramientasVisibles().find((x) => x.nombre === "mcp__web__hora")!;
      expect((await (h as never as { ejecutar(a: object, c: object): Promise<{ salida: string }> }).ejecutar({}, ctx("/"))).salida).toContain("por HTTP");
    } finally { await g.cerrar(); await http.cerrar(); }
  });

  itBwrap("un servidor que cuelga no bloquea al harness: conectar devuelve el motivo", async () => {
    const dir = crearPaqueteFalso(await temporal("esme-mcp-"));
    const g = new GestorMcp({ salidas: await temporal("esme-sal-") });
    const r = await g.conectar({ id: "cuelga", transporte: { tipo: "stdio", argv: ["node", "server.mjs"], carpeta: dir, entorno: { FALSO_MODO: "cuelga" } }, plazoMs: 700 });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/sin respuesta/);
    await g.cerrar();
  });
});

async function gestorFalso(over: Partial<DefServidorMcp> = {}) {
  const dir = crearPaqueteFalso(await temporal("esme-mcp-"));
  const salidas = await temporal("esme-sal-");
  const g = new GestorMcp({ salidas });
  const r = await g.conectar({ id: "falso", transporte: { tipo: "stdio", argv: ["node", "server.mjs"], carpeta: dir }, ...over });
  expect(r.ok, r.error).toBe(true);
  return { g, salidas, dir };
}
const nombres = (g: GestorMcp) => g.herramientasVisibles().map((h) => h.nombre);

describe("(b) herramientas diferidas y excluidas", () => {
  itBwrap("una diferida no entra en el contexto hasta pedirla; una excluida no aparece nunca", async () => {
    const { g } = await gestorFalso({ modo: "diferida", estados: { hora: "cargada", secreta: "excluida" } });
    try {
      expect(nombres(g)).toEqual(["mcp_buscar", "mcp_cargar", "mcp__falso__hora"]); // eco, grande, entorno diferidas; secreta excluida
      const ejec = (n: string, a: object) => (g.herramientasVisibles().find((h) => h.nombre === n) as never as { ejecutar(a: object, c: object): Promise<{ ok: boolean; salida: string }> }).ejecutar(a, ctx("/"));
      const busca = await ejec("mcp_buscar", { consulta: "eco" });
      expect(busca.salida).toContain("mcp__falso__eco");
      expect((await ejec("mcp_buscar", { consulta: "secreta" })).salida).not.toContain("secreta"); // la excluida ni se encuentra
      expect((await ejec("mcp_cargar", { nombre: "mcp__falso__secreta" })).ok).toBe(false);
      expect(nombres(g)).not.toContain("mcp__falso__secreta");
      expect((await ejec("mcp_cargar", { nombre: "mcp__falso__eco" })).ok).toBe(true);
      expect(nombres(g)).toContain("mcp__falso__eco");
    } finally { await g.cerrar(); }
  });

  itBwrap("en un turno real: el esquema de eco no va al modelo hasta cargarlo; la excluida jamás; y la política pregunta por lo que cambia cosas", async () => {
    const { g } = await gestorFalso({ modo: "diferida", estados: { secreta: "excluida" } });
    try {
      const vistas: string[][] = [];
      const guion: Guion = (p, vuelta) => {
        vistas.push(p.herramientas?.map((h) => h.nombre) ?? []);
        if (vuelta === 0) return { llamadas: [{ id: "b", herramienta: "mcp_buscar", parametros: { consulta: "eco" } }] };
        if (vuelta === 1) return { llamadas: [{ id: "c", herramienta: "mcp_cargar", parametros: { nombre: "mcp__falso__eco" } }] };
        if (vuelta === 2) return { llamadas: [{ id: "e", herramienta: "mcp__falso__eco", parametros: { texto: "hola" } }, { id: "s", herramienta: "mcp__falso__secreta", parametros: {} }] };
        return { texto: "listo" };
      };
      const carpeta = await temporal("esme-carpeta-");
      const preguntas: string[] = [];
      const politica = politicaConMcp(crearPoliticaReal({ aislamiento: aisl }), g);
      const it_ = ejecutarTurno({
        proveedor: proveedorFalso(guion), modelo: "falso-1", herramientas: [], herramientasVisibles: () => g.herramientasVisibles(), fichasAhorradasPorLlamada: () => g.fichasAhorradasPorLlamada(),
        politica, aprobar: async (p) => { preguntas.push(p.herramienta); return true; }, sesion: crearSesionFalsa(), carpeta,
      }, "usa eco");
      const eventos = [];
      let x = await it_.next();
      while (!x.done) { eventos.push(x.value); x = await it_.next(); }
      const recibo = x.value;
      expect(vistas[0]).toEqual(["mcp_buscar", "mcp_cargar"]); // ninguna herramienta MCP real todavía
      expect(vistas[2]).toContain("mcp__falso__eco");
      expect(vistas.flat()).not.toContain("mcp__falso__secreta");
      expect(preguntas).toEqual(["mcp__falso__eco"]); // eco no es de solo lectura: se pregunta
      const salidas = eventos.filter((e) => e.tipo === "herramienta.resultado").map((e) => e.salida);
      expect(salidas.some((s) => s.includes("eco: hola"))).toBe(true);
      expect(salidas.some((s) => /herramienta desconocida: mcp__falso__secreta/.test(s))).toBe(true); // llamar a la excluida no sirve
      // (c) el gasto sale en el recibo, por herramienta, y las fichas ahorradas
      const g_ = recibo.herramientasGasto!;
      const eco = g_.find((h) => h.herramienta === "mcp__falso__eco")!;
      expect(eco.enviadaEnLlamadas).toBe(2); // solo desde que se cargó (vueltas 2 y 3)
      expect(eco.usos).toBe(1);
      expect(eco.fichas).toBeGreaterThan(10);
      expect(g_.find((h) => h.herramienta === "mcp_buscar")!.enviadaEnLlamadas).toBe(4);
      expect(recibo.fichasAhorradas!).toBeGreaterThan(0);
    } finally { await g.cerrar(); }
  });
});

describe("(c) gasto por servidor y por herramienta", () => {
  itBwrap("el gestor dice cuánto pesa cada servidor y cada herramienta, lo enviado y lo no enviado", async () => {
    const { g } = await gestorFalso({ modo: "diferida", estados: { hora: "cargada", secreta: "excluida" } });
    try {
      const gasto = g.gasto();
      const s = gasto.find((x) => x.servidor === "falso")!;
      expect(s.herramientas.map((h) => `${h.nombre}:${h.estado}`)).toEqual(["mcp__falso__hora:cargada", "mcp__falso__eco:diferida", "mcp__falso__grande:diferida", "mcp__falso__secreta:excluida", "mcp__falso__entorno:diferida"]);
      expect(s.fichasEnviadas).toBe(s.herramientas.find((h) => h.estado === "cargada")!.fichas);
      expect(s.fichasNoEnviadas).toBe(s.herramientas.filter((h) => h.estado !== "cargada").reduce((n, h) => n + h.fichas, 0));
      expect(g.fichasAhorradasPorLlamada()).toBe(s.fichasNoEnviadas);
      expect(gasto[0]!.servidor).toBe("(buscar y cargar)"); // las dos herramientas para cargar también pesan, y se dice
    } finally { await g.cerrar(); }
  });
});

describe("(d) tope de salida por herramienta", () => {
  itBwrap("una salida enorme sale del historial: vista previa + el resto en disco", async () => {
    const { g, salidas } = await gestorFalso({ modo: "cargada", topeSalida: 2000 });
    try {
      const h = g.herramientasVisibles().find((x) => x.nombre === "mcp__falso__grande")! as never as { ejecutar(a: object, c: object): Promise<{ ok: boolean; salida: string }> };
      const r = await h.ejecutar({}, ctx("/"));
      expect(r.ok).toBe(true);
      expect(r.salida.length).toBeLessThan(2800);
      expect(r.salida).toContain("LINEA-GRANDE");
      expect(r.salida).toContain("fuera del historial");
      const ruta = /guardada en (\S+):/.exec(r.salida)![1]!;
      expect(path.dirname(ruta)).toBe(salidas);
      expect(readFileSync(ruta, "utf8")).toContain("FIN-DE-LA-SALIDA");
      expect(existsSync(ruta)).toBe(true);
    } finally { await g.cerrar(); }
  });
});

describe("las herramientas MCP pasan por la política", () => {
  itBwrap("excluida: denegar; solo lectura sin red: permitir; el resto: preguntar y recordable", async () => {
    const { g } = await gestorFalso({ modo: "cargada", estados: { secreta: "excluida" } });
    try {
      const base = crearPoliticaReal({ aislamiento: aisl });
      const pol = politicaConMcp(base, g);
      const dec = (n: string) => pol.decidir({ herramienta: n, efectos: ["escribir"], rutas: [], parametros: {} }, { carpeta: "/x", turno: 1 });
      expect((await dec("mcp__falso__secreta")).accion).toBe("denegar");
      expect((await dec("mcp__falso__hora")).accion).toBe("permitir");
      const d = await dec("mcp__falso__eco");
      expect(d.accion).toBe("preguntar");
      expect(d.prefijo).toEqual(["mcp__falso__eco"]);
      pol.recordar!({ prefijo: ["mcp__falso__eco"], accion: "permitir" });
      expect((await dec("mcp__falso__eco")).accion).toBe("permitir");
      expect((await dec("mcp__falso__desconocida")).accion).toBe("denegar");
    } finally { await g.cerrar(); }
  });
});
void guionEscribirNota;
