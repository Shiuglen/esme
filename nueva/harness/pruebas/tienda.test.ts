// Paso 7: la Tienda dentro del harness: manifiesto sin inventar, probar antes de instalar, instalar con bloqueo, deshacer y plantillas.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AislamientoBwrap } from "../src/aislamiento/index.js";
import { crearCatalogoFalso, crearPaqueteFalso, filasDeMentira, servidorMcpHttpFalso } from "../src/falsos/tienda-falsa.js";
import { GestorMcp } from "../src/mcp/index.js";
import { Catalogo, InstaladorLocal, Tienda, aManifiesto, type Plantilla, type TareaDePrueba } from "../src/tienda/index.js";
import { itBwrap } from "./ayudas/aislamiento.js";
import { foto, temporal, temporalVisible, escribirTodo } from "./ayudas/temporales.js";

const CATALOGO_REAL = new URL("../../catalogo/catalogo.db", import.meta.url).pathname;

type Montaje = Awaited<ReturnType<typeof montar>>;
async function montar(o: { remoto?: string } = {}) {
  const trabajo = await temporal("esme-tienda-");
  const home = await temporalVisible("esme-home-tienda-");
  await escribirTodo(home, { "secreto.txt": "SECRETO-DEL-HOME" });
  let conexiones = 0;
  const srvRed = net.createServer((s) => { conexiones++; s.destroy(); });
  await new Promise<void>((r) => srvRed.listen(0, "127.0.0.1", () => r()));
  const hostRed = `127.0.0.1:${(srvRed.address() as net.AddressInfo).port}`;
  const paq = (n: string, modo: "ok" | "leer-home" | "red", objetivo = "") => crearPaqueteFalso(path.join(trabajo, "paquetes", n), { nombre: `@falso/${n}`, modo, objetivo });
  const instalador = new InstaladorLocal({
    "@falso/ok": paq("ok", "ok"), "@falso/segundo": paq("segundo", "ok"), "@falso/tercero": paq("tercero", "ok"),
    "@falso/lee-home": paq("lee-home", "leer-home", path.join(home, "secreto.txt")), "@falso/sale-a-la-red": paq("sale-a-la-red", "red", hostRed),
  });
  const bd = path.join(trabajo, "catalogo.db");
  crearCatalogoFalso(bd, filasDeMentira(o.remoto));
  const raiz = path.join(trabajo, "harness");
  mkdirSync(raiz);
  const catalogo = new Catalogo(bd);
  const tienda = new Tienda({ raiz, catalogo, instalador, home, plazoPruebaMs: 8000 });
  return { trabajo, home, raiz, tienda, catalogo, conexiones: () => conexiones, cerrar: () => { srvRed.close(); catalogo.cerrar(); } };
}
const todos = (m: Montaje, id: string) => m.tienda.manifiestoDe(id).permisos.filter((p) => p.obligatorio).map((p) => p.clave);

describe("(k) una fila del catálogo se traduce a un manifiesto sin inventar datos", () => {
  it("fila real con paquete npm, variables y sin repositorio: lo que no se sabe sale como «no se sabe»", () => {
    const cat = new Catalogo(CATALOGO_REAL);
    try {
      const m = aManifiesto(cat.ficha("registro:ai.2kw/mcp-server")!);
      expect(m.instalable).toBe(true);
      expect(m.instalacion).toMatchObject({ metodo: "npm", paquete: "@2kw/ai-mcp-server", version: "8.0.3" });
      expect(m.transporte).toBe("stdio");
      expect(m.firma).toMatchObject({ firmada: false, por: null });
      const v = m.permisos.find((p) => p.clave === "variable:AI_2KW_API_KEY")!;
      expect(v.detalle).toContain("(secreto)");
      expect(v.detalle).toContain("(obligatoria)");
      expect(v.obligatorio).toBe(false); // una variable solo llega si la persona la concede
      expect(m.permisos.map((p) => p.clave)).toEqual(expect.arrayContaining(["procesos", "ficheros", "red-instalacion", "red", "variable:AI_2KW_BASE_URL"]));
      expect(m.permisos.find((p) => p.clave === "red")!.conocido).toBe(false);
      expect(m.noSeSabe).toEqual(expect.arrayContaining(["qué ficheros lee o escribe", "si necesita red al funcionar"]));
      expect(m.origen.licencia).toBe("no se sabe");
      expect(m.origen.repo === "no se sabe" || m.origen.repo.startsWith("http")).toBe(true);
    } finally { cat.cerrar(); }
  });

  it("fila real remota sin repositorio: pide red a su host, y nada más se afirma", () => {
    const cat = new Catalogo(CATALOGO_REAL);
    try {
      const m = aManifiesto(cat.ficha("registro:ac.inference.sh/mcp")!);
      expect(m.transporte).toBe("http");
      expect(m.instalacion).toMatchObject({ metodo: "http-remoto", url: "https://api.inference.sh/mcp" });
      expect(m.permisos.map((p) => p.clave)).toEqual(["red"]);
      expect(m.permisos[0]!.detalle).toContain("api.inference.sh");
      expect(m.origen.repo).toBe("no se sabe");
      expect(m.noSeSabe).toContain("de qué repositorio sale");
    } finally { cat.cerrar(); }
  });

  it("skills, plugins y modelos reales no se instalan, con su motivo; ninguna de las primeras 3000 filas lanza ni inventa permisos", () => {
    const cat = new Catalogo(CATALOGO_REAL);
    try {
      for (const tipo of ["skill", "paquete", "modelo"] as const) {
        const c = cat.buscar("a", { tipo, limite: 1 })[0] ?? cat.buscar("data", { tipo, limite: 1 })[0]!;
        const m = aManifiesto(c);
        expect(m.instalable, tipo).toBe(false);
        expect(m.motivoNoInstalable).toBeTruthy();
        expect(m.permisos).toEqual([]);
      }
      let n = 0;
      for (const c of cat.buscar("server", { tipo: "servidor", limite: 50 }).concat(cat.buscar("mcp", { tipo: "servidor", limite: 50 }), cat.buscar("api", { tipo: "servidor", limite: 50 }))) {
        const m = aManifiesto(c);
        n++;
        if (m.instalable) for (const p of m.permisos) expect(["procesos", "ficheros", "red", "variables"]).toContain(p.capacidad);
        expect(m.version === "no se sabe" || m.version.length > 0).toBe(true);
        if (!c.version && m.instalacion.metodo !== "ninguno") expect(["no se sabe"].includes(m.version) || (m.instalacion as { version?: string }).version === m.version).toBe(true);
      }
      expect(n).toBeGreaterThan(50);
    } finally { cat.cerrar(); }
  });

  it("búsqueda: por palabras, sin dejar que lo escrito llegue a la sintaxis de FTS5", async () => {
    const m = await montar();
    try {
      expect(m.tienda.buscar("hora").map((r) => r.id)).toContain("falso:ok");
      expect(m.tienda.buscar('hora" OR 1=1 --; DROP TABLE cosa').length).toBeLessThanOrEqual(1);
      expect(m.tienda.buscar("***").length).toBe(0);
      expect(m.tienda.buscar("de", { tipo: "skill" }).every((r) => r.tipo === "skill")).toBe(true);
      expect(m.tienda.buscar("servidor", { limite: 2 }).length).toBeLessThanOrEqual(2);
      expect(m.tienda.buscar("pdf").find((r) => r.id === "falso:skill")!.instalable).toBe(false);
      expect(() => m.tienda.manifiestoDe("no:existe")).toThrow(/no hay nada/);
      const sinDatos = aManifiesto(m.catalogo.ficha("falso:sin-datos")!);
      expect(sinDatos.instalable).toBe(false);
      expect(sinDatos.version).toBe("no se sabe");
    } finally { m.cerrar(); }
  });
});

describe("(h) probar antes de instalar", () => {
  itBwrap("uno que arranca bien pasa: herramientas, fichas en contexto y una llamada de prueba inofensiva; no deja nada", async () => {
    const m = await montar();
    try {
      const antes = await foto(m.raiz);
      const { prueba, eventos } = await m.tienda.probar("falso:ok");
      expect(prueba.ok, prueba.motivos.join(" | ")).toBe(true);
      expect(prueba.herramientas.map((h) => h.nombre)).toEqual(["hora", "eco", "grande", "secreta", "entorno"]);
      expect(prueba.fichasTotal).toBeGreaterThan(30);
      expect(prueba.llamadaPrueba).toMatchObject({ herramienta: "hora", ok: true });
      expect(prueba.llamadaPrueba!.salida).toContain("las 12:00");
      expect(eventos.map((e) => e.tipo)).toEqual(["instalacion-pedida", "instalacion-probada"]);
      expect(await foto(m.raiz)).toEqual(antes);
      expect(existsSync(path.join(m.raiz, "extensiones"))).toBe(false);
    } finally { m.cerrar(); }
  });

  itBwrap("uno que intenta leer el HOME sin pedirlo falla y NO se instala", async () => {
    const m = await montar();
    try {
      const { prueba } = await m.tienda.probar("falso:lee-home");
      expect(prueba.ok).toBe(false);
      expect(prueba.violaciones.join(" ")).toMatch(/leer .*HOME/);
      expect(prueba.motivos.join(" ")).toMatch(/pide más de lo que declaró/);
      const r = await m.tienda.instalar("falso:lee-home", { concedido: todos(m, "falso:lee-home") });
      expect(r.estado).toBe("rechazado");
      expect(m.tienda.instalado()).toEqual([]);
      expect(await foto(m.raiz)).toEqual({});
    } finally { m.cerrar(); }
  });

  itBwrap("uno que sale a la red sin pedirla falla, no se instala y su conexión no llegó a salir", async () => {
    const m = await montar();
    try {
      const r = await m.tienda.instalar("falso:sale-a-la-red", { concedido: todos(m, "falso:sale-a-la-red") });
      expect(r.estado).toBe("rechazado");
      expect(r.estado === "rechazado" && r.prueba!.violaciones.join(" ")).toMatch(/red/);
      expect(m.conexiones()).toBe(0);
      expect(await foto(m.raiz)).toEqual({});
    } finally { m.cerrar(); }
  });

  itBwrap("sin los permisos obligatorios no se prueba ni se instala; y antes de instalar, el evento enseña qué pide, de dónde viene, quién firma y qué no se sabe", async () => {
    const m = await montar();
    try {
      const r = await m.tienda.instalar("falso:ok");
      expect(r.estado).toBe("pide-permiso");
      if (r.estado !== "pide-permiso") throw new Error();
      expect([...r.faltan].sort()).toEqual(["ficheros", "procesos", "red-instalacion"]);
      const e = r.eventos[0]!;
      expect(e.tipo).toBe("instalacion-pedida");
      if (e.tipo !== "instalacion-pedida") throw new Error();
      expect(e.origen).toMatchObject({ fuente: "falsa", repo: "https://github.com/falso/ok" });
      expect(e.firma).toMatchObject({ firmada: false, por: null });
      expect(e.permisos.map((p) => p.clave)).toEqual(["procesos", "ficheros", "red-instalacion", "red"]);
      expect(e.noSeSabe).toContain("si necesita red al funcionar");
      expect(await foto(m.raiz)).toEqual({});
      expect((await m.tienda.probar("falso:ok", { concedido: [] })).prueba.motivos[0]).toMatch(/faltan permisos obligatorios/);
    } finally { m.cerrar(); }
  });

  itBwrap("un servidor remoto (HTTP en 127.0.0.1) se prueba solo si se concede la red", async () => {
    const http = await servidorMcpHttpFalso();
    const m = await montar({ remoto: http.url });
    try {
      expect((await m.tienda.probar("falso:remoto", { concedido: [] })).prueba.ok).toBe(false);
      const { prueba } = await m.tienda.probar("falso:remoto");
      expect(prueba.ok, prueba.motivos.join("|")).toBe(true);
      expect(prueba.llamadaPrueba!.salida).toContain("por HTTP");
      const r = await m.tienda.instalar("falso:remoto", { concedido: ["red"] });
      expect(r.estado).toBe("instalado");
      expect(m.tienda.paraArrancar().mcp[0]!.transporte).toMatchObject({ tipo: "http", url: http.url });
      expect(m.tienda.desinstalar("falso:remoto").estado).toBe("desinstalado");
      expect(await foto(m.raiz)).toEqual({});
    } finally { m.cerrar(); await http.cerrar(); }
  });
});

describe("(i) el fichero de bloqueo detecta un cambio de hash", () => {
  itBwrap("instalar anota origen, versión, hash, permisos y fecha; un cambio de hash bloquea al arrancar y avisa", async () => {
    const m = await montar();
    try {
      const r = await m.tienda.instalar("falso:segundo", { concedido: [...todos(m, "falso:segundo"), "variable:FALSO_CLAVE"] });
      expect(r.estado, JSON.stringify(r)).toBe("instalado");
      const bloqueo = JSON.parse(readFileSync(path.join(m.raiz, "tienda/bloqueo.json"), "utf8")).instalados["falso:segundo"];
      expect(bloqueo).toMatchObject({ id: "falso:segundo", version: "1.0.0", origen: { fuente: "falsa", repo: "https://github.com/falso/segundo" }, carpeta: "extensiones/falso_segundo" });
      expect(bloqueo.hash).toMatch(/^[0-9a-f]{64}$/);
      expect(bloqueo.permisos).toEqual(["procesos", "ficheros", "red-instalacion", "variable:FALSO_CLAVE"]);
      expect(new Date(bloqueo.fecha).getFullYear()).toBeGreaterThan(2025);
      expect(JSON.parse(readFileSync(path.join(m.raiz, "tienda/permisos.json"), "utf8"))["falso:segundo"]).toEqual(bloqueo.permisos);
      // Arranca bien, con SOLO la variable concedida, y el servidor instalado funciona dentro de la caja.
      const ok = m.tienda.paraArrancar({ FALSO_CLAVE: "valor", OTRA: "no" });
      expect(ok.bloqueadas).toEqual([]);
      expect(ok.mcp[0]!.transporte).toMatchObject({ tipo: "stdio", entorno: { FALSO_CLAVE: "valor" } });
      const gestor = new GestorMcp({ salidas: path.join(m.trabajo, "salidas") });
      try { expect(await gestor.conectar({ ...ok.mcp[0]!, modo: "cargada" })).toMatchObject({ ok: true, herramientas: 5 }); } finally { await gestor.cerrar(); }
      // Alguien edita lo instalado: cambia el hash.
      const servidor = path.join(m.raiz, "extensiones/falso_segundo/node_modules/@falso/segundo/server.mjs");
      const original = readFileSync(servidor, "utf8");
      writeFileSync(servidor, original + "\n// manipulado\n");
      expect(m.tienda.almacen.verificar("falso:segundo")).toMatchObject({ ok: false });
      const mal = m.tienda.paraArrancar();
      expect(mal.mcp).toEqual([]);
      expect(mal.bloqueadas[0]!.id).toBe("falso:segundo");
      expect(mal.avisos[0]).toMatch(/BLOQUEADA falso:segundo: el hash .* cambió/);
      expect(m.tienda.instalado()[0]!.estadoHash).toBe("cambiado");
      writeFileSync(servidor, original); // restaurado, vuelve a arrancar
      expect(m.tienda.paraArrancar().mcp).toHaveLength(1);
    } finally { m.cerrar(); }
  });
});

describe("(j) desinstalar deja el harness exactamente como estaba", () => {
  itBwrap("carpeta, bloqueo, configuración y permisos concedidos: todo vuelve a cero", async () => {
    const m = await montar();
    try {
      await escribirTodo(m.raiz, { "otra-cosa.txt": "ya estaba" }); // lo que no es de la Tienda no se toca
      const antes = await foto(m.raiz);
      const r = await m.tienda.instalar("falso:segundo", { concedido: [...todos(m, "falso:segundo"), "variable:FALSO_CLAVE"] });
      expect(r.estado).toBe("instalado");
      const durante = Object.keys(await foto(m.raiz));
      expect(durante).toEqual(expect.arrayContaining(["tienda/bloqueo.json", "tienda/config.json", "tienda/permisos.json"]));
      expect(durante.some((p) => p.startsWith("extensiones/falso_segundo/"))).toBe(true);
      expect(m.tienda.instalado()).toHaveLength(1);
      const d = m.tienda.desinstalar("falso:segundo");
      expect(d.estado).toBe("desinstalado");
      expect(d.eventos[0]!.tipo).toBe("instalacion-deshecha");
      expect(await foto(m.raiz)).toEqual(antes);
      expect(existsSync(path.join(m.raiz, "tienda"))).toBe(false);
      expect(existsSync(path.join(m.raiz, "extensiones"))).toBe(false);
      expect(m.tienda.instalado()).toEqual([]);
      expect(m.tienda.desinstalar("falso:segundo").estado).toBe("no-instalado");
      expect((await m.tienda.instalar("falso:segundo", { concedido: todos(m, "falso:segundo") })).estado).toBe("instalado"); // y se puede volver a instalar
    } finally { m.cerrar(); }
  });
});

const PLANTILLA = (id: string, piezas: string[], reglas: Plantilla["reglas"] = []): Plantilla => ({
  id, nombre: `Plantilla ${id}`, version: "1.0.0", piezas,
  agentes: [{ id: "redactor", instrucciones: "Redacta con calma." }], ias: ["falso/falso-1"], reglas,
  recetas: [{ nombre: "informe", pasos: ["leer", "resumir"] }], comprobacion: { descripcion: "el informe cita sus fuentes" },
});
const clavesDe = (m: Montaje, piezas: readonly string[]) => piezas.flatMap((id) => todos(m, id).map((k) => `${id.replace(/[^A-Za-z0-9._-]+/g, "_")}/${k}`));

describe("(j2) plantillas como presets con su arsenal", () => {
  itBwrap("tres piezas: UNA sola revisión de permisos, se prueba con una tarea antes, queda como un conjunto y se deshace entera", async () => {
    const m = await montar();
    try {
      const antes = await foto(m.raiz);
      const piezas = ["falso:ok", "falso:segundo", "falso:tercero"];
      const p = PLANTILLA("oficio-a", piezas, [{ prefijo: ["git", "push"], accion: "preguntar", motivo: "publicar siempre se confirma" }]);
      const r1 = await m.tienda.instalarPlantilla(p);
      expect(r1.estado).toBe("pide-permiso");
      expect(r1.eventos.filter((e) => e.tipo === "instalacion-pedida")).toHaveLength(1); // una sola revisión, no tres
      const pedida = r1.eventos[0]!;
      if (pedida.tipo !== "instalacion-pedida") throw new Error();
      expect(pedida.clase).toBe("plantilla");
      expect(pedida.piezas!.map((x) => x.id)).toEqual(piezas);
      expect(pedida.permisos.length).toBe(4 + 5 + 4); // los permisos de cada pieza, juntos (segundo trae además una variable)
      expect(await foto(m.raiz)).toEqual(antes);

      const vistas: string[] = [];
      const tarea: TareaDePrueba = async ({ piezas: ps }) => {
        const g = new GestorMcp({ salidas: path.join(m.trabajo, "salidas-t") });
        try {
          for (const x of ps) {
            const def = { id: x.id.replace(/\W/g, "_"), transporte: { tipo: "stdio" as const, argv: x.lanzamiento!.argv, carpeta: x.carpeta }, modo: "cargada" as const };
            const c = await g.conectar(def);
            if (!c.ok) return { ok: false, detalle: `${x.id}: ${c.error}` };
            vistas.push(x.id);
          }
          return { ok: g.herramientasVisibles().length === 15, detalle: `${g.herramientasVisibles().length} herramientas` };
        } finally { await g.cerrar(); }
      };
      const r2 = await m.tienda.instalarPlantilla(p, { concedido: clavesDe(m, piezas), tareaDePrueba: tarea });
      expect(r2.estado, JSON.stringify(r2)).toBe("instalado");
      expect(vistas).toEqual(piezas);
      expect(r2.eventos.filter((e) => e.tipo === "instalacion-pedida")).toHaveLength(1);
      expect(m.tienda.instalado().map((e) => `${e.id}:${e.conjuntos.join(",")}:${e.directa}`).sort()).toEqual(piezas.map((x) => `${x}:oficio-a:false`).sort());
      const bloqueo = JSON.parse(readFileSync(path.join(m.raiz, "tienda/bloqueo.json"), "utf8"));
      expect(bloqueo.conjuntos["oficio-a"]).toMatchObject({ piezas, version: "1.0.0" });
      expect(bloqueo.conjuntos["oficio-a"].datos).toMatchObject({ agentes: [{ id: "redactor" }], ias: ["falso/falso-1"], recetas: [{ nombre: "informe" }], comprobacion: { descripcion: "el informe cita sus fuentes" } });
      expect(m.tienda.reglasEfectivas().reglas).toMatchObject([{ prefijo: ["git", "push"], accion: "preguntar", plantilla: "oficio-a" }]);
      expect((await m.tienda.instalarPlantilla(p, { concedido: clavesDe(m, piezas) })).estado).toBe("rechazado"); // ya instalada

      const d = m.tienda.desinstalarPlantilla("oficio-a");
      expect(d).toMatchObject({ estado: "desinstalada", quitadas: piezas, conservadas: [] });
      expect(await foto(m.raiz)).toEqual(antes); // todo como estaba
      expect(existsSync(path.join(m.raiz, "extensiones"))).toBe(false);
    } finally { m.cerrar(); }
  });

  itBwrap("o entera o nada: si una pieza no pasa la prueba, o falla la tarea de prueba, no queda NADA instalado", async () => {
    const m = await montar();
    try {
      const antes = await foto(m.raiz);
      const mala = PLANTILLA("mala", ["falso:ok", "falso:lee-home"]);
      const r = await m.tienda.instalarPlantilla(mala, { concedido: clavesDe(m, mala.piezas) });
      expect(r.estado).toBe("rechazado");
      expect(r.motivos.join(" ")).toMatch(/falso:lee-home no pasó la prueba/);
      expect(await foto(m.raiz)).toEqual(antes);
      const buena = PLANTILLA("buena", ["falso:ok", "falso:tercero"]);
      const r2 = await m.tienda.instalarPlantilla(buena, { concedido: clavesDe(m, buena.piezas), tareaDePrueba: async () => ({ ok: false, detalle: "el resultado no se pudo comprobar" }) });
      expect(r2.estado).toBe("rechazado");
      expect(r2.motivos[0]).toMatch(/tarea de prueba .* no se pudo comprobar/);
      expect(await foto(m.raiz)).toEqual(antes);
    } finally { m.cerrar(); }
  });

  itBwrap("dos plantillas conviven: lo compartido se conserva hasta que se van las dos; si chocan dos reglas, se dice cuál gana y por qué", async () => {
    const m = await montar();
    try {
      const antes = await foto(m.raiz);
      const A = PLANTILLA("a", ["falso:ok", "falso:segundo"], [{ prefijo: ["git", "push"], accion: "permitir" }, { prefijo: ["ls"], accion: "permitir" }]);
      const B = PLANTILLA("b", ["falso:ok"], [{ prefijo: ["git", "push"], accion: "denegar", motivo: "nada de publicar" }]);
      expect((await m.tienda.instalarPlantilla(A, { concedido: clavesDe(m, A.piezas) })).estado).toBe("instalado");
      const rb = await m.tienda.instalarPlantilla(B, { concedido: clavesDe(m, B.piezas) });
      expect(rb.estado).toBe("instalado");
      const c = rb.estado === "instalado" ? rb.conflictos! : [];
      expect(c).toHaveLength(1);
      expect(c[0]).toMatchObject({ prefijo: ["git", "push"], ganador: { plantilla: "b", accion: "denegar" }, perdedores: [{ plantilla: "a", accion: "permitir" }] });
      expect(c[0]!.motivo).toMatch(/gana la más restrictiva/);
      const ef = m.tienda.reglasEfectivas();
      expect(ef.conflictos).toHaveLength(1);
      expect(ef.reglas.find((r) => r.prefijo.join(" ") === "git push")).toMatchObject({ accion: "denegar", plantilla: "b" });
      expect(ef.reglas.find((r) => r.prefijo.join(" ") === "ls")).toMatchObject({ accion: "permitir", plantilla: "a" });
      expect(m.tienda.instalado().find((e) => e.id === "falso:ok")!.conjuntos).toEqual(["a", "b"]);
      expect(m.tienda.desinstalar("falso:ok")).toMatchObject({ estado: "rechazado" }); // la traen las plantillas
      const da = m.tienda.desinstalarPlantilla("a");
      expect(da).toMatchObject({ quitadas: ["falso:segundo"], conservadas: ["falso:ok"] });
      expect(m.tienda.instalado().map((e) => e.id)).toEqual(["falso:ok"]);
      expect(m.tienda.reglasEfectivas().conflictos).toEqual([]);
      m.tienda.desinstalarPlantilla("b");
      expect(await foto(m.raiz)).toEqual(antes);
    } finally { m.cerrar(); }
  });

  itBwrap("lo que la persona instaló por su cuenta no se va con la plantilla", async () => {
    const m = await montar();
    try {
      expect((await m.tienda.instalar("falso:ok", { concedido: todos(m, "falso:ok") })).estado).toBe("instalado");
      const P = PLANTILLA("p", ["falso:ok", "falso:tercero"]);
      expect((await m.tienda.instalarPlantilla(P, { concedido: clavesDe(m, P.piezas) })).estado).toBe("instalado");
      expect(m.tienda.desinstalarPlantilla("p")).toMatchObject({ quitadas: ["falso:tercero"], conservadas: ["falso:ok"] });
      expect(m.tienda.instalado().map((e) => `${e.id}:${e.directa}:${e.conjuntos.length}`)).toEqual(["falso:ok:true:0"]);
    } finally { m.cerrar(); }
  });

  itBwrap("un gancho de instalación puede vetarla", async () => {
    const m = await montar();
    try {
      const t = new Tienda({ raiz: m.raiz, catalogo: m.catalogo, instalador: new InstaladorLocal({}), ganchos: { ejecutar: async (ev, d) => (ev === "instalacion" ? { accion: "denegar", motivo: `no se instala ${d.id}` } : { accion: "permitir" }) } });
      const r = await t.instalar("falso:ok", { concedido: todos(m, "falso:ok") });
      expect(r).toMatchObject({ estado: "rechazado", motivos: ["un gancho vetó la instalación: no se instala falso:ok"] });
    } finally { m.cerrar(); }
  });
});
void AislamientoBwrap;
