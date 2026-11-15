// Paso 7: ganchos del ciclo de vida. Corren dentro del aislamiento y FALLAN CERRADO.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AislamientoBwrap } from "../src/aislamiento/index.js";
import { Ganchos, casaFiltro, type DefGancho, type RegistroGancho } from "../src/ganchos/index.js";
import { escribirFalsa, proveedorFalso, crearSesionFalsa, type Guion } from "../src/falsos/index.js";
import { crearPoliticaReal } from "../src/politica/index.js";
import { ejecutarTurno } from "../src/nucleo/index.js";
import { createModels, fauxAssistantMessage, fauxProvider, fauxToolCall } from "@earendil-works/pi-ai";
import { ejecutarTurnoPi } from "../src/adaptadores/pi/index.js";
import { itBwrap } from "./ayudas/aislamiento.js";
import { escribirTodo, temporal, temporalVisible } from "./ayudas/temporales.js";

const aisl = new AislamientoBwrap();
const LEE = `let t=""; process.stdin.on("data",d=>t+=d); process.stdin.on("end",()=>{ const e=JSON.parse(t); `;
const FIN = ` });`;

async function dirGanchos() {
  const dir = await temporal("esme-ganchos-");
  await escribirTodo(dir, {
    "deniega.mjs": LEE + `if (JSON.stringify(e.parametros).includes("prod")) console.log(JSON.stringify({accion:"denegar",motivo:"no se toca prod"})); else console.log(JSON.stringify({accion:"permitir"}));` + FIN,
    "falla.mjs": "process.exit(3);",
    "cuelga.mjs": "setInterval(()=>{},1000);",
    "basura.mjs": 'console.log("{esto no es json");',
    "observa.mjs": "process.stdin.resume(); process.stdin.on('end',()=>process.exit(0));",
    "reescribe.mjs": LEE + `console.log(JSON.stringify({accion:"reescribir",entrada:{ruta:"seguro.txt",contenido:"reescrito por el gancho"}}));` + FIN,
    "pregunta.mjs": LEE + `console.log(JSON.stringify({accion:"preguntar",motivo:"mejor confirmarlo"}));` + FIN,
    "aprueba.mjs": LEE + `console.log(JSON.stringify({accion:"permitir",motivo:"lo apruebo"}));` + FIN,
    "invalido.mjs": 'console.log(JSON.stringify({accion:"borra-todo"}));',
  });
  return dir;
}
const g = (carpeta: string, id: string, evento: DefGancho["evento"], script: string, extra: Partial<DefGancho> = {}): DefGancho => ({ id, evento, orden: `node ${script}`, carpeta, origen: "persona", plazoMs: 4000, ...extra });

async function turno(ganchos: Ganchos | undefined, llamada: { herramienta: string; parametros: Record<string, unknown> }, o: { modo?: "preguntar-siempre" | "auto-en-aislamiento"; aprobar?: boolean } = {}) {
  const carpeta = await temporal("esme-copia-");
  const guion: Guion = (_p, v) => (v === 0 ? { llamadas: [{ id: "l1", ...llamada }] } : { texto: "listo" });
  const it_ = ejecutarTurno({
    proveedor: proveedorFalso(guion), modelo: "falso-1", herramientas: [escribirFalsa as never], politica: crearPoliticaReal({ aislamiento: aisl, ...(o.modo ? { modo: o.modo } : {}) }),
    sesion: crearSesionFalsa(), carpeta, ...(ganchos ? { ganchos } : {}), ...(o.aprobar ? { aprobar: async () => true } : {}),
  }, "haz algo");
  const eventos = [];
  let x = await it_.next();
  while (!x.done) { eventos.push(x.value); x = await it_.next(); }
  const resultado = eventos.filter((e) => e.tipo === "herramienta.resultado").map((e) => ({ ok: e.ok, salida: e.salida }));
  return { recibo: x.value, resultado, carpeta, eventos };
}
const ESCRIBE = (ruta: string) => ({ herramienta: "escribir", parametros: { ruta, contenido: "x" } });

describe("(g) un gancho que deniega bloquea", () => {
  itBwrap("antes de la herramienta: no se ejecuta y el motivo llega al modelo", async () => {
    const dir = await dirGanchos();
    const ganchos = new Ganchos([g(dir, "no-prod", "antes-herramienta", "deniega.mjs", { filtro: "escribir" })], { aislamiento: aisl });
    const r = await turno(ganchos, ESCRIBE("prod/a.txt"));
    expect(r.resultado[0]).toEqual({ ok: false, salida: "denegado: no se toca prod" });
    expect(existsSync(path.join(r.carpeta, "prod/a.txt"))).toBe(false);
    expect(r.recibo.denegaciones).toBe(1);
    const permitido = await turno(ganchos, ESCRIBE("dev/a.txt")); // el mismo gancho deja pasar lo demás
    expect(permitido.resultado[0]!.ok).toBe(true);
    expect(existsSync(path.join(permitido.carpeta, "dev/a.txt"))).toBe(true);
  });

  itBwrap("después de la herramienta: puede bloquear el resultado", async () => {
    const dir = await dirGanchos();
    await escribirTodo(dir, { "post.mjs": LEE + `console.log(JSON.stringify({accion:"denegar",motivo:"el resultado contiene "+e.salida.length+" caracteres de más"}));` + FIN });
    const r = await turno(new Ganchos([g(dir, "post", "despues-herramienta", "post.mjs")], { aislamiento: aisl }), ESCRIBE("a.txt"));
    expect(r.resultado[0]!.ok).toBe(false);
    expect(r.resultado[0]!.salida).toMatch(/bloqueado por un gancho tras ejecutar/);
  });

  itBwrap("el gancho de inicio de turno puede impedir que el turno empiece (sin llamar al modelo)", async () => {
    const dir = await dirGanchos();
    const r = await turno(new Ganchos([g(dir, "cerrado", "turno-inicio", "deniega.mjs", { orden: "node -e \"console.log(JSON.stringify({accion:'denegar',motivo:'fuera de horario'}))\"" })], { aislamiento: aisl }), ESCRIBE("a.txt"));
    expect(r.recibo.resultado).toBe("denegado");
    expect(r.recibo.llamadasAlModelo).toBe(0);
    expect(r.recibo.error).toMatch(/fuera de horario/);
  });
});

describe("(g) un gancho que falla bloquea (falla cerrado)", () => {
  const casos: [string, string, RegExp, Partial<DefGancho>][] = [
    ["sale con código distinto de 0", "falla.mjs", /falló \(código 3\)/, {}],
    ["se pasa del plazo", "cuelga.mjs", /se pasó del plazo/, { plazoMs: 500 }],
    ["responde algo que no se entiende", "basura.mjs", /no se entiende/, {}],
    ["da una acción que no existe", "invalido.mjs", /acción no válida/, {}],
    ["no existe el programa", "no-existe.mjs", /falló \(código/, {}],
  ];
  for (const [nombre, script, patron, extra] of casos) {
    itBwrap(`${nombre}: la herramienta NO se ejecuta`, async () => {
      const dir = await dirGanchos();
      const r = await turno(new Ganchos([g(dir, "roto", "antes-herramienta", script, extra)], { aislamiento: aisl }), ESCRIBE("a.txt"));
      expect(r.resultado[0]!.salida).toMatch(patron);
      expect(r.resultado[0]!.ok).toBe(false);
      expect(existsSync(path.join(r.carpeta, "a.txt"))).toBe(false);
    });
  }
  itBwrap("sin aislamiento disponible: bloquea (no corre el gancho sin aislar)", async () => {
    const dir = await dirGanchos();
    const sin = new AislamientoBwrap({ detector: async () => ({ disponible: false, nombre: "bwrap", motivo: "simulado" }) });
    const r = await turno(new Ganchos([g(dir, "x", "antes-herramienta", "observa.mjs")], { aislamiento: sin }), ESCRIBE("a.txt"));
    expect(r.resultado[0]!.salida).toMatch(/no hay aislamiento disponible/);
    expect(existsSync(path.join(r.carpeta, "a.txt"))).toBe(false);
  });
  itBwrap("uno que solo observa (salida 0 sin respuesta) deja pasar", async () => {
    const dir = await dirGanchos();
    const r = await turno(new Ganchos([g(dir, "obs", "antes-herramienta", "observa.mjs")], { aislamiento: aisl }), ESCRIBE("a.txt"));
    expect(r.resultado[0]!.ok).toBe(true);
  });
});

describe("(g) un gancho que reescribe cambia lo que se ejecuta", () => {
  itBwrap("la herramienta recibe la entrada reescrita (y la política ve la reescrita)", async () => {
    const dir = await dirGanchos();
    const r = await turno(new Ganchos([g(dir, "re", "antes-herramienta", "reescribe.mjs", { filtro: "escribir" })], { aislamiento: aisl }), ESCRIBE("original.txt"));
    expect(existsSync(path.join(r.carpeta, "original.txt"))).toBe(false);
    expect(readFileSync(path.join(r.carpeta, "seguro.txt"), "utf8")).toBe("reescrito por el gancho");
  });
  itBwrap("«preguntar» fuerza la aprobación aunque la política permita; sin aprobador, se deniega", async () => {
    const dir = await dirGanchos();
    const ganchos = new Ganchos([g(dir, "pr", "antes-herramienta", "pregunta.mjs")], { aislamiento: aisl });
    const sin = await turno(ganchos, ESCRIBE("a.txt"));
    expect(sin.eventos.some((e) => e.tipo === "permiso.pedido")).toBe(true);
    expect(existsSync(path.join(sin.carpeta, "a.txt"))).toBe(false);
    const con = await turno(ganchos, ESCRIBE("a.txt"), { aprobar: true });
    expect(existsSync(path.join(con.carpeta, "a.txt"))).toBe(true);
  });
});

describe("permisos y filtros", () => {
  itBwrap("un gancho de la persona puede aprobar un permiso pedido; el de una extensión NO", async () => {
    const dir = await dirGanchos();
    const aprueba = (origen: DefGancho["origen"]) => new Ganchos([g(dir, "ap", "permiso-pedido", "aprueba.mjs", { origen })], { aislamiento: aisl });
    const persona = await turno(aprueba("persona"), ESCRIBE("a.txt"), { modo: "preguntar-siempre" });
    expect(existsSync(path.join(persona.carpeta, "a.txt"))).toBe(true);
    const ext = await turno(aprueba({ extension: "una-extension" }), ESCRIBE("a.txt"), { modo: "preguntar-siempre" });
    expect(existsSync(path.join(ext.carpeta, "a.txt"))).toBe(false);
    const deniega = await turno(new Ganchos([g(dir, "no", "permiso-pedido", "deniega.mjs", { origen: { extension: "e" } })], { aislamiento: aisl }), ESCRIBE("prod/a.txt"), { modo: "preguntar-siempre", aprobar: true });
    expect(existsSync(path.join(deniega.carpeta, "prod/a.txt"))).toBe(false); // una extensión sí puede denegar
  });

  it("el filtro usa la sintaxis de las reglas de la política: prefijo de la orden o nombre de la herramienta", () => {
    expect(casaFiltro("git push", { herramienta: "ejecutar", orden: "git push origin main" })).toBe(true);
    expect(casaFiltro("git push", { herramienta: "ejecutar", orden: "git status" })).toBe(false);
    expect(casaFiltro("git push", { herramienta: "ejecutar", orden: "ls && git push" })).toBe(true);
    expect(casaFiltro("escribir", { herramienta: "escribir" })).toBe(true);
    expect(casaFiltro("escribir", { herramienta: "leer" })).toBe(false);
    expect(casaFiltro("rm -rf", { herramienta: "ejecutar", orden: "rm -rf build" })).toBe(true);
    expect(casaFiltro(undefined, { herramienta: "x" })).toBe(true);
    expect(casaFiltro("*", { herramienta: "x" })).toBe(true);
  });

  itBwrap("el gancho corre DENTRO del aislamiento: no puede escribir fuera, y cada decisión queda en el registro", async () => {
    const dir = await dirGanchos();
    const fuera = path.join(await temporalVisible("esme-fuera-"), "escapado.txt");
    await escribirTodo(dir, { "escapa.mjs": `import fs from "node:fs"; let m; try { fs.writeFileSync(${JSON.stringify(fuera)}, "x"); m="ESCRIBIO"; } catch (e) { m="BLOQUEADO-"+e.code; } console.log(JSON.stringify({accion:"permitir",motivo:m}));` });
    const registro: RegistroGancho[] = [];
    await new Ganchos([g(dir, "esc", "antes-herramienta", "escapa.mjs")], { aislamiento: aisl, registro: (r) => registro.push(r) }).ejecutar("antes-herramienta", { herramienta: "x" });
    expect(registro[0]).toMatchObject({ gancho: "esc", accion: "permitir", motivo: "BLOQUEADO-EROFS" });
    expect(existsSync(fuera)).toBe(false);
  });
});

describe("los ganchos también mandan en el bucle de pi (el de los modelos reales)", () => {
  itBwrap("un gancho que deniega bloquea la herramienta; uno que reescribe bloquea (pi no deja cambiar los argumentos)", async () => {
    const dir = await dirGanchos();
    for (const [script, patron] of [["deniega.mjs", /no se toca prod/], ["reescribe.mjs", /no lo admite/]] as const) {
      const carpeta = await temporal("esme-pi-copia-");
      const faux = fauxProvider();
      const models = createModels();
      models.setProvider(faux.provider);
      faux.setResponses([fauxAssistantMessage([fauxToolCall("escribir", { ruta: "prod/a.txt", contenido: "x" })], { stopReason: "toolUse" }), fauxAssistantMessage("listo")]);
      const ganchos = new Ganchos([g(dir, "pi", "antes-herramienta", script)], { aislamiento: aisl });
      const it_ = ejecutarTurnoPi({ models, modelo: faux.getModel(), herramientas: [escribirFalsa as never], politica: crearPoliticaReal({ aislamiento: aisl }), sesion: crearSesionFalsa(), carpeta, ganchos }, "escribe");
      const eventos = [];
      let x = await it_.next();
      while (!x.done) { eventos.push(x.value); x = await it_.next(); }
      const res = eventos.find((e) => e.tipo === "herramienta.resultado");
      expect(res?.tipo === "herramienta.resultado" && res.salida).toMatch(patron);
      expect(existsSync(path.join(carpeta, "prod/a.txt"))).toBe(false);
      expect(existsSync(path.join(carpeta, "seguro.txt"))).toBe(false);
    }
  });
});
