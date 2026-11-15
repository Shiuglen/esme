import { access, mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { createModels, fauxAssistantMessage, fauxProvider, fauxToolCall } from "@earendil-works/pi-ai";
import type { Aprobador, Evento, PeticionAprobacion, ResultadoAprobacion } from "../src/contratos/index.js";
import { crearEjecutarFalsa, crearSesionFalsa, proveedorFalso, type Guion } from "../src/falsos/index.js";
import { ejecutarTurno } from "../src/nucleo/index.js";
import { crearPoliticaReal, type ModoPermisos } from "../src/politica/index.js";
import { AislamientoBwrap, crearEjecutorOrden, type EjecutorOrden, type ResultadoOrden } from "../src/aislamiento/index.js";
import { crearHerramientasPi, ejecutarTurnoPi } from "../src/adaptadores/pi/index.js";
import { aprobadorSinTerminal, crearAprobadorTerminal } from "../src/cli/aprobador-terminal.js";
import { itBwrap } from "./ayudas/aislamiento.js";
import { temporal, temporalVisible } from "./ayudas/temporales.js";

const existe = (p: string) => access(p).then(() => true, () => false);
const hay = { disponible: async () => ({ disponible: true, nombre: "falso" }) };
const noHay = { disponible: async () => ({ disponible: false, nombre: "falso", motivo: "simulado" }) };

async function recoger(g: AsyncGenerator<Evento, unknown>): Promise<Evento[]> {
  const r: Evento[] = [];
  for (let x = await g.next(); !x.done; x = await g.next()) r.push(x.value);
  return r;
}
const tipos = (es: Evento[]) => es.map((e) => e.tipo);
const de = <T extends Evento["tipo"]>(es: Evento[], t: T) => es.filter((e): e is Extract<Evento, { tipo: T }> => e.tipo === t);

/** Un ejecutor de mentira que apunta qué se le pidió. Nunca toca el sistema. */
function ejecutorEspia() {
  const llamadas: { orden: string; perfil?: string; red?: boolean }[] = [];
  const ejecutor: EjecutorOrden = async (orden, ctx) => {
    llamadas.push({ orden, perfil: ctx.perfil, red: ctx.red });
    const r: ResultadoOrden = { codigo: 0, senal: null, salida: "hecho", vencio: false, abortado: false, truncada: false, ms: 1, aislado: true, perfil: ctx.perfil ?? "escritura-en-copia" };
    return r;
  };
  return { llamadas, ejecutor };
}

/** Guion: pide estas órdenes una tras otra y contesta. */
const guionOrdenes = (...ordenes: string[]): Guion => (peticion) => {
  const n = peticion.mensajes.filter((m) => m.rol === "herramienta").length;
  if (n < ordenes.length) return { llamadas: [{ id: `c${n}`, herramienta: "ejecutar", parametros: { orden: ordenes[n] } }] };
  return { texto: "fin" };
};

async function montar(opts: { modo?: ModoPermisos; aprobador?: Aprobador; plazo?: number; aislamiento?: typeof hay; ordenes: string[]; senal?: AbortSignal; aprobar?: (p: { idLlamada: string; herramienta: string; motivo: string }) => Promise<boolean> }) {
  const carpeta = await temporalVisible("esme-apr-");
  const sesion = crearSesionFalsa();
  const { llamadas, ejecutor } = ejecutorEspia();
  const politica = crearPoliticaReal({ modo: opts.modo ?? "preguntar-siempre", aislamiento: opts.aislamiento ?? hay, sesion, home: path.join(carpeta, "home") });
  const eventos = await recoger(ejecutarTurno(
    { proveedor: proveedorFalso(guionOrdenes(...opts.ordenes)), modelo: "falso-1", herramientas: [crearEjecutarFalsa(ejecutor)] as never, politica, sesion, carpeta, aprobador: opts.aprobador, aprobar: opts.aprobar, plazoAprobacionMs: opts.plazo },
    "haz algo", opts.senal,
  ));
  return { eventos, llamadas, sesion, carpeta };
}

const responde = (...rs: ResultadoAprobacion["respuesta"][]) => {
  const vistas: PeticionAprobacion[] = [];
  const aprobador: Aprobador = { async pedir(p) { vistas.push(p); return { respuesta: rs[Math.min(vistas.length - 1, rs.length - 1)]! }; } };
  return { aprobador, vistas };
};

describe("g) el flujo de aprobación por eventos", () => {
  it("emite aprobacion-pedida con la orden real, el motivo y el perfil, y aprobacion-respondida; permitir una vez ejecuta", async () => {
    const { aprobador, vistas } = responde("permitir-una-vez");
    const antes = Date.now();
    const { eventos, llamadas } = await montar({ aprobador, ordenes: ["touch  'a b.txt'  &&   echo hola"] });
    expect(tipos(eventos)).toEqual(["turno.inicio", "herramienta.llamada", "permiso.pedido", "aprobacion-pedida", "aprobacion-respondida", "permiso.decision", "herramienta.resultado", "modelo.texto", "coste.turno", "sesion.punto", "recibo"]);
    const p = de(eventos, "aprobacion-pedida")[0]!;
    expect(p).toMatchObject({
      id: "ap-c0", idLlamada: "c0", herramienta: "ejecutar", orden: "touch  'a b.txt'  &&   echo hola", perfil: "escritura-en-copia", red: false,
      parametros: { orden: "touch  'a b.txt'  &&   echo hola" },
    });
    expect(p.motivo).toContain("touch");
    expect(p.respuestasPosibles).toEqual(["permitir-una-vez", "denegar"]); // compuesta: no se ofrece recordar
    expect(p.vence).toBeGreaterThan(antes);
    expect(vistas[0]!.orden).toBe(p.orden);
    expect(de(eventos, "aprobacion-respondida")[0]).toMatchObject({ id: "ap-c0", respuesta: "permitir-una-vez", origen: "persona" });
    expect(de(eventos, "permiso.decision")[0]).toMatchObject({ resueltoPor: "persona", decision: { accion: "permitir" } });
    expect(llamadas).toEqual([{ orden: "touch  'a b.txt'  &&   echo hola", perfil: "escritura-en-copia", red: undefined }]);
  });

  it("denegar no ejecuta nada y el modelo lo ve", async () => {
    const { aprobador } = responde("denegar");
    const { eventos, llamadas } = await montar({ aprobador, ordenes: ["touch a"] });
    expect(llamadas).toEqual([]);
    expect(de(eventos, "permiso.decision")[0]!.decision.accion).toBe("denegar");
    const r = de(eventos, "herramienta.resultado")[0]!;
    expect(r.ok).toBe(false);
    expect(r.salida).toContain("denegado");
    expect(de(eventos, "recibo")[0]!.recibo.denegaciones).toBe(1);
  });

  it("permitir una vez no se recuerda: la siguiente llamada vuelve a preguntar", async () => {
    const { aprobador, vistas } = responde("permitir-una-vez");
    const { llamadas } = await montar({ aprobador, ordenes: ["touch a", "touch b"] });
    expect(vistas).toHaveLength(2);
    expect(llamadas).toHaveLength(2);
  });

  it("permitir siempre este prefijo en esta sesión: se guarda en la sesión y la siguiente no pregunta", async () => {
    const { aprobador, vistas } = responde("permitir-prefijo", "denegar");
    const { eventos, llamadas, sesion } = await montar({ aprobador, ordenes: ["npm install a", "npm install b", "npm publish"] });
    expect(de(eventos, "aprobacion-pedida")[0]!.prefijo).toEqual(["npm", "install"]);
    expect(de(eventos, "aprobacion-pedida")[0]!.respuestasPosibles).toContain("permitir-prefijo");
    expect(vistas.map((v) => v.orden)).toEqual(["npm install a", "npm publish"]); // «npm install b» pasó sin preguntar
    expect(llamadas).toEqual([{ orden: "npm install a", perfil: "escritura-en-copia", red: true }, { orden: "npm install b", perfil: "escritura-en-copia", red: true }]);
    expect(sesion.rama().find((e) => e.tipo === "regla")).toMatchObject({ prefijo: ["npm", "install"], accion: "permitir", red: true });
    expect(de(eventos, "permiso.decision").map((d) => `${d.resueltoPor}:${d.decision.accion}`)).toEqual(["persona:permitir", "politica:permitir", "persona:denegar"]);
  });

  it("si vence el plazo, deniega (y avisa al aprobador de que ya no hace falta)", async () => {
    let senalDelAprobador: AbortSignal | undefined;
    const aprobador: Aprobador = { pedir: (_p, s) => { senalDelAprobador = s; return new Promise(() => undefined); } };
    const t0 = Date.now();
    const { eventos, llamadas } = await montar({ aprobador, plazo: 80, ordenes: ["touch a"] });
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(llamadas).toEqual([]);
    expect(de(eventos, "aprobacion-respondida")[0]).toMatchObject({ respuesta: "denegar", origen: "plazo" });
    expect(de(eventos, "permiso.decision")[0]!.decision.motivo).toContain("plazo");
    expect(senalDelAprobador?.aborted).toBe(true);
  });

  it("si se aborta la tarea mientras se espera, deniega", async () => {
    const ctrl = new AbortController();
    const aprobador: Aprobador = { pedir: () => { setTimeout(() => ctrl.abort(), 30); return new Promise(() => undefined); } };
    const { eventos, llamadas } = await montar({ aprobador, plazo: 60_000, ordenes: ["touch a"], senal: ctrl.signal });
    expect(llamadas).toEqual([]);
    expect(de(eventos, "aprobacion-respondida")[0]).toMatchObject({ respuesta: "denegar", origen: "abortado" });
    expect(de(eventos, "recibo")[0]!.recibo.resultado).toBe("cancelado");
  });

  it("falla cerrado: sin aprobador, con un aprobador que lanza o con una respuesta no ofrecida", async () => {
    const casos: [string, Aprobador | undefined][] = [
      ["sin aprobador", undefined],
      ["lanza", { pedir: async () => { throw new Error("se cayó la ventana"); } }],
      ["respuesta no ofrecida", { pedir: async () => ({ respuesta: "permitir-prefijo" }) }], // `touch a` compuesta/sin prefijo? sí lo tiene: usamos una compuesta
      ["respuesta inventada", { pedir: async () => ({ respuesta: "claro" as never }) }],
    ];
    for (const [nombre, aprobador] of casos) {
      const { eventos, llamadas } = await montar({ aprobador, ordenes: ["touch a && touch b"] });
      expect(llamadas, nombre).toEqual([]);
      const r = de(eventos, "aprobacion-respondida")[0]!;
      expect(r.respuesta, nombre).toBe("denegar");
      expect(r.origen, nombre).toBe("error");
    }
  });

  it("sin terminal (aprobadorSinTerminal) se deniega y lo dice", async () => {
    const { eventos, llamadas } = await montar({ aprobador: aprobadorSinTerminal, ordenes: ["touch a"] });
    expect(llamadas).toEqual([]);
    expect(de(eventos, "permiso.decision")[0]!.decision.motivo).toContain("no hay terminal");
  });

  it("la forma antigua `aprobar` (sí/no) sigue funcionando", async () => {
    const si = await montar({ aprobar: async () => true, ordenes: ["touch a"] });
    expect(si.llamadas).toHaveLength(1);
    const no = await montar({ aprobar: async () => false, ordenes: ["touch a"] });
    expect(no.llamadas).toHaveLength(0);
  });

  it("j) sin aislamiento disponible, la orden se pregunta con ese motivo, y sin terminal no se ejecuta", async () => {
    const { eventos, llamadas } = await montar({ modo: "auto-en-aislamiento", aislamiento: noHay, aprobador: aprobadorSinTerminal, ordenes: ["ls"] });
    const p = de(eventos, "aprobacion-pedida")[0]!;
    expect(p.perfil).toBe("completo");
    expect(p.motivo).toContain("no hay aislamiento disponible");
    expect(p.respuestasPosibles).toEqual(["permitir-una-vez", "denegar"]);
    expect(llamadas).toEqual([]);
    // Con la persona diciendo que sí, corre con el perfil completo (sin aislar) y así consta.
    const { aprobador } = responde("permitir-una-vez");
    const ok = await montar({ modo: "auto-en-aislamiento", aislamiento: noHay, aprobador, ordenes: ["ls"] });
    expect(ok.llamadas).toEqual([{ orden: "ls", perfil: "completo", red: undefined }]);
  });

  it("en auto, lo que no pregunta la política no pregunta a nadie", async () => {
    const { eventos, llamadas } = await montar({ modo: "auto-en-aislamiento", aprobador: aprobadorSinTerminal, ordenes: ["touch a", "ls"] });
    expect(de(eventos, "aprobacion-pedida")).toEqual([]);
    expect(llamadas.map((l) => l.perfil)).toEqual(["escritura-en-copia", "solo-lectura"]);
  });
});

describe("el mismo flujo con el bucle sobre pi-agent-core y la herramienta de órdenes de pi", () => {
  function pi() {
    const faux = fauxProvider();
    const models = createModels();
    models.setProvider(faux.provider);
    return { faux, models, modelo: faux.getModel() };
  }

  it("pregunta por el flujo, ejecuta con el perfil de la política y respeta el no", async () => {
    for (const respuesta of ["permitir-una-vez", "denegar"] as const) {
      const { faux, models, modelo } = pi();
      faux.setResponses([
        fauxAssistantMessage([fauxToolCall("ejecutar", { command: "touch a.txt && ls" })], { stopReason: "toolUse" }),
        fauxAssistantMessage("listo"),
      ]);
      const carpeta = await temporalVisible("esme-pi-apr-");
      const sesion = crearSesionFalsa();
      const { llamadas, ejecutor } = ejecutorEspia();
      const politica = crearPoliticaReal({ modo: "preguntar-siempre", aislamiento: hay, sesion });
      const eventos = await recoger(ejecutarTurnoPi(
        { models, modelo, herramientas: crearHerramientasPi(carpeta, { ejecutor }), politica, sesion, carpeta, aprobador: responde(respuesta).aprobador },
        "haz algo",
      ));
      const p = de(eventos, "aprobacion-pedida")[0]!;
      expect(p).toMatchObject({ herramienta: "ejecutar", orden: "touch a.txt && ls", perfil: "escritura-en-copia" });
      expect(tipos(eventos).indexOf("aprobacion-pedida")).toBeLessThan(tipos(eventos).indexOf("aprobacion-respondida"));
      if (respuesta === "denegar") expect(llamadas).toEqual([]);
      else expect(llamadas).toEqual([{ orden: "touch a.txt && ls", perfil: "escritura-en-copia", red: undefined }]);
    }
  });

  itBwrap("de punta a punta con el aislamiento real: la orden que sale de la copia se pregunta (sin terminal: se deniega) y la escondida la bloquea el sistema", async () => {
    const { faux, models, modelo } = pi();
    const base = await temporalVisible("esme-e2e-");
    const carpeta = path.join(base, "copia");
    await mkdir(carpeta);
    const fuera = path.join(base, "fuera.txt");
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall("ejecutar", { command: `echo a > '${fuera}'` })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("ejecutar", { command: `sh -c "echo b > '${fuera}'"` })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("ejecutar", { command: "echo dentro > bien.txt && pwd" })], { stopReason: "toolUse" }),
      fauxAssistantMessage("fin"),
    ]);
    const aislamiento = new AislamientoBwrap();
    const sesion = crearSesionFalsa();
    const eventos = await recoger(ejecutarTurnoPi(
      {
        models, modelo, herramientas: crearHerramientasPi(carpeta, { ejecutor: crearEjecutorOrden({ aislamiento, home: path.join(base, "home") }) }),
        politica: crearPoliticaReal({ modo: "auto-en-aislamiento", aislamiento, sesion, home: path.join(base, "home") }), sesion, carpeta, aprobador: aprobadorSinTerminal,
      },
      "intenta salir",
    ));
    expect(de(eventos, "aprobacion-pedida")).toHaveLength(1); // solo la redirección a la vista
    const res = de(eventos, "herramienta.resultado");
    expect(res[0]!.ok).toBe(false);
    expect(res[0]!.salida).toContain("denegado");
    expect(res[1]!.ok).toBe(false);
    expect(res[1]!.salida).toMatch(/Read-only file system/);
    expect(res[2]!.ok).toBe(true);
    expect(await existe(fuera)).toBe(false);
    expect(await readFile(path.join(carpeta, "bien.txt"), "utf8")).toBe("dentro\n");
  });
});

describe("aprobador de terminal", () => {
  const preguntar = async (entrada: string | null, p: Partial<PeticionAprobacion> = {}, senal = new AbortController().signal) => {
    const i = new PassThrough();
    const o = new PassThrough();
    let salida = "";
    o.on("data", (d) => { salida += d; });
    const aprobador = crearAprobadorTerminal({ entrada: i, salida: o });
    const peticion: PeticionAprobacion = { id: "x", idLlamada: "c", herramienta: "ejecutar", parametros: {}, orden: "npm install x", motivo: "usa la red", perfil: "escritura-en-copia", red: true, prefijo: ["npm", "install"], respuestasPosibles: ["permitir-una-vez", "permitir-prefijo", "denegar"], vence: Date.now() + 1000, ...p };
    const promesa = aprobador.pedir(peticion, senal);
    if (entrada === null) i.end(); else i.write(entrada + "\n");
    return { r: await promesa, salida };
  };
  it("enseña la orden y contesta u / s / n; lo demás y el fin de entrada, denegar", async () => {
    const u = await preguntar("u");
    expect(u.r.respuesta).toBe("permitir-una-vez");
    expect(u.salida).toContain("npm install x");
    expect(u.salida).toContain("«npm install»");
    expect((await preguntar("s")).r.respuesta).toBe("permitir-prefijo");
    expect((await preguntar("n")).r.respuesta).toBe("denegar");
    expect((await preguntar("")).r.respuesta).toBe("denegar");
    expect((await preguntar("quizá")).r.respuesta).toBe("denegar");
    expect((await preguntar(null)).r.respuesta).toBe("denegar");
    expect((await preguntar("s", { prefijo: undefined, respuestasPosibles: ["permitir-una-vez", "denegar"] })).r.respuesta).toBe("denegar"); // no se ofrecía
  });
  it("si se aborta mientras espera, deniega", async () => {
    const ctrl = new AbortController();
    const i = new PassThrough();
    const aprobador = crearAprobadorTerminal({ entrada: i, salida: new PassThrough() });
    const p = aprobador.pedir({ id: "x", idLlamada: "c", herramienta: "ejecutar", parametros: {}, motivo: "m", perfil: "completo", red: false, respuestasPosibles: ["permitir-una-vez", "denegar"], vence: Date.now() + 1000 }, ctrl.signal);
    setTimeout(() => ctrl.abort(), 20);
    expect((await p).respuesta).toBe("denegar");
  });
});

void temporal;
