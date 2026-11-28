// «Dirigir» de punta a punta con IAs de ensayo (sin red, sin gasto): el reparto, el encargo en una copia aislada, la comprobación con
// fuerza, el refuerzo, las reglas de «reforzar», el lector independiente y el recibo. Cada prueba usa el motor de verdad: bwrap, copia
// aislada, comprobación del proyecto y medida de la fuerza del verde en copias.
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect } from "vitest";
import { dirigir, type OpcionesDirigir } from "../src/dirigir/bucle.js";
import { verificarRecibo, type ReciboDirigir } from "../src/dirigir/recibo.js";
import { huellaIntegridad as huellaCarpeta } from "../src/dirigir/integridad.js";
import { itBwrap } from "./ayudas/aislamiento.js";
import { LIMITES_JS, PRUEBAS_BORDES_JS, PRUEBAS_FLOJAS_JS, PRUEBAS_UN_POCO_JS, RAIZ_DIRIGIR_PRUEBAS, SIN_OBJECIONES, datosDePrueba, fabricaDe, guionDe, lectorDeMentira, proyectoLimites, proyectoLimitesSinGit } from "./ayudas/dirigir.js";
import { escribirTodo, repoTemporal } from "./ayudas/temporales.js";

const base = async (extra: Partial<OpcionesDirigir> & Pick<OpcionesDirigir, "fabrica" | "carpeta">): Promise<OpcionesDirigir> => {
  const { datos, home } = await datosDePrueba();
  return {
    objetivo: "Sube la fuerza de las pruebas de limites.js", clase: "reforzar", archivos: ["limites.js"], modelo: "falso:autora", datos, tope: 30, paralelo: 4,
    raizTemporal: RAIZ_DIRIGIR_PRUEBAS, hayClaveOpenRouter: false, configMotor: { home, entorno: { ...process.env, HOME: home } }, ...extra,
  };
};
const lectorSinObjeciones = () => lectorDeMentira(() => SIN_OBJECIONES);
const leerRecibo = async (salida: string) => JSON.parse(await readFile(path.join(salida, "recibo.json"), "utf8")) as ReciboDirigir;
const fuerzaDe = (r: ReciboDirigir) => { const f = r.comprobacion.fuerza; if ("sinDato" in f) throw new Error(`sin fuerza: ${f.motivo}`); return f; };
const resumenAntes = (r: ReciboDirigir) => { const f = fuerzaDe(r); if ("sinDato" in f.antes) throw new Error("sin antes"); return f.antes.archivos[0]!; };

describe("dirigir · reforzar", () => {
  itBwrap("lo que ya pasa con las pruebas flojas se refuerza: antes por debajo del listón, después por encima, recibo válido y carpeta intacta", async () => {
    const carpeta = await proyectoLimites();
    const antes = await huellaCarpeta(carpeta);
    const instrucciones: string[] = [];
    const lineas: string[] = [];
    const r = await dirigir(await base({ carpeta, fabrica: fabricaDe({ "falso:autora": guionDe(() => ({ archivos: { "bordes.test.js": PRUEBAS_BORDES_JS }, final: "Añadí las pruebas de bordes." }), instrucciones), "falso:lectora": guionDe(() => ({})) }), llamador: lectorSinObjeciones(), alProgreso: (l) => lineas.push(l) }));
    const rec = r.recibo;

    // la IA recibió el encargo con las roturas vivas, con archivo y línea
    expect(instrucciones[0]).toMatch(/limites\.js:\d+/);
    expect(instrucciones[0]).toMatch(/solo puedes añadir o ampliar pruebas/i);

    // el recibo
    expect(verificarRecibo(rec)).toMatchObject({ valido: true });
    expect(rec.veredicto.titulo).toBe("Comprobado con fuerza, lector de la misma casa"); // el lector de ensayo es de la misma casa que la autora: el título lo dice
    expect(rec.objetivo).toMatchObject({ clase: "reforzar", archivos: ["limites.js"], liston: 0.8 });
    expect(rec.reparto.elegida).toBe("falso:autora");
    expect(rec.reparto.motivo).toMatch(/Lo pediste tú/);
    const f = fuerzaDe(rec);
    expect(resumenAntes(rec).porcentaje).toBeLessThan(0.8);
    expect(f.despues.bruta[0]!.porcentaje).toBeGreaterThanOrEqual(0.8);
    expect(f.antesEs).toBe("carpeta-original");
    expect(rec.cambio.archivos).toEqual([expect.objectContaining({ ruta: "bordes.test.js", tipo: "anadido", esPrueba: true })]);
    expect(rec.lector).toMatchObject({ ejecutado: true });
    expect(rec.comprobacion.integridad).toMatchObject({ carpetaIntacta: true });
    expect(rec.comprobacion.pruebas.veredicto).toBe("comprobado");
    expect(rec.intentos[0]).toMatchObject({ tipo: "encargo", modelo: "falso:autora", acabo: "ok" });
    expect(rec.decisiones.map((d) => d.id)).toEqual(["aplicar", "descartar", "reforzar", "otra"]);
    expect(rec.decisiones[0]!.orden).toBe(`esme-dirigir aplicar ${rec.id}`.replace(/$/, ""));

    // los archivos
    for (const a of ["recibo.json", "recibo.html", "cambio.diff"]) expect((await stat(path.join(r.carpetaSalida, a))).size).toBeGreaterThan(0);
    expect(verificarRecibo(await leerRecibo(r.carpetaSalida))).toMatchObject({ valido: true });
    expect(await readFile(path.join(r.carpetaSalida, "cambio.diff"), "utf8")).toContain("bordes.test.js");

    // la carpeta real, como estaba
    expect((await huellaCarpeta(carpeta)).sha256).toBe(antes.sha256);

    // las pocas líneas en llano
    expect(lineas.some((l) => /Encargado a falso:autora/.test(l))).toBe(true);
    expect(lineas.some((l) => /Las pruebas de hoy atrapan \d+ de \d+/.test(l))).toBe(true);
    expect(lineas.some((l) => /Pasó la comprobación\. El verde vale \d+ de 100/.test(l))).toBe(true);
    expect(lineas.length).toBeLessThan(20);
  }, 240_000);

  itBwrap("con una orden de fuerza propia, la fuerza se mide con ESA orden (no con las pruebas relacionadas) y el recibo lo dice", async () => {
    // Visto con el propio motor: `vitest related` sobre un módulo central arrastraba pruebas que a su vez miden y lanzan procesos; con cuatro
    // copias a la vez la máquina se saturaba y la base de la medición no pasaba. Quien conoce el proyecto puede acotar con qué se mide.
    const carpeta = await proyectoLimites();
    const r = await dirigir(await base({ carpeta, ordenFuerza: "node --test limites.test.js bordes.test.js", fabrica: fabricaDe({ "falso:autora": guionDe(() => ({ archivos: { "bordes.test.js": PRUEBAS_BORDES_JS }, final: "Añadí las pruebas de bordes." })), "falso:lectora": guionDe(() => ({})) }), llamador: lectorSinObjeciones() }));
    const f = fuerzaDe(r.recibo);
    expect(f.mediciones.length).toBeGreaterThan(0);
    for (const m of f.mediciones) { expect(m.estrategia).toBe("orden"); expect(m.orden).toBe("node --test limites.test.js bordes.test.js"); }
    expect(resumenAntes(r.recibo).porcentaje).toBeLessThan(0.8);
    expect(f.despues.bruta[0]!.porcentaje).toBeGreaterThanOrEqual(0.8);
  }, 240_000);

  itBwrap("si las pruebas de hoy ya llegan al listón, no gasta ninguna IA", async () => {
    const carpeta = await proyectoLimites({ "bordes.test.js": PRUEBAS_BORDES_JS });
    const llamadas: string[] = [];
    const op = await base({ carpeta, fabrica: fabricaDe({ "falso:autora": guionDe((u) => { llamadas.push(u); return {}; }) }) });
    await expect(dirigir(op)).rejects.toMatchObject({ codigo: "ya-llega" });
    expect(llamadas).toEqual([]);
  }, 240_000);

  itBwrap("sin decir de qué archivo, se pide y no se gasta nada", async () => {
    const carpeta = await proyectoLimites();
    const op = await base({ carpeta, fabrica: fabricaDe({ "falso:autora": guionDe(() => ({})) }), archivos: [], objetivo: "Refuerza las pruebas" });
    await expect(dirigir(op)).rejects.toMatchObject({ codigo: "sin-archivos" });
  }, 60_000);

  itBwrap("el objetivo puede nombrar el archivo en la propia frase", async () => {
    const carpeta = await proyectoLimites();
    const op = await base({ carpeta, fabrica: fabricaDe({ "falso:autora": guionDe(() => ({ archivos: { "bordes.test.js": PRUEBAS_BORDES_JS } })), "falso:lectora": guionDe(() => ({})) }), archivos: [], objetivo: "Refuerza las pruebas de limites.js", llamador: lectorSinObjeciones() });
    const r = await dirigir(op);
    expect(r.recibo.objetivo.archivos).toEqual(["limites.js"]);
  }, 240_000);

  itBwrap("si la orden con la que se mide la fuerza no pasa en la base, lo dice con su porqué (no «no hay operadores»), no gasta ninguna IA y es «base-no-pasa»", async () => {
    // Visto: la medición no pasaba su base y el mensaje decía «no se pudo romper ninguna línea», sin el motivo.
    const carpeta = await proyectoLimites();
    const llamadas: string[] = [];
    const op = await base({ carpeta, ordenFuerza: "node -e \"console.error('base roja de verdad'); process.exit(3)\"", fabrica: fabricaDe({ "falso:autora": guionDe((u) => { llamadas.push(u); return {}; }) }) });
    const e = await dirigir(op).then(() => undefined, (x: unknown) => x as Error & { codigo?: string });
    expect(e?.codigo).toBe("base-no-pasa");
    expect(e?.message).toMatch(/No se pudo medir la fuerza/);
    expect(e?.message).toMatch(/limites\.js/);
    expect(e?.message).toMatch(/base-no-pasa/);
    expect(e?.message).not.toMatch(/no hay operadores/);
    expect(llamadas).toEqual([]);
  }, 120_000);

  itBwrap("si las pruebas de base no pasan, no se gasta nada y se dice", async () => {
    const carpeta = await proyectoLimites({ "limites.test.js": PRUEBAS_UN_POCO_JS.replace("true)", "false)") });
    const llamadas: string[] = [];
    const op = await base({ carpeta, fabrica: fabricaDe({ "falso:autora": guionDe((u) => { llamadas.push(u); return {}; }) }) });
    await expect(dirigir(op)).rejects.toThrow(/ya no pasan antes de empezar/);
    expect(llamadas).toEqual([]);
  }, 120_000);
});


const LECTORA = { "falso:lectora": guionDe(() => ({})) };
const refuerzoFuerte = (visto: string[] = []) => guionDe(() => ({ archivos: { "bordes.test.js": PRUEBAS_BORDES_JS }, final: "Añadí los bordes." }), visto);

describe("dirigir · dónde corre lo que se mide", () => {
  itBwrap("por defecto, aislado (sin red, HOME vacío); con medirSinAislar el recibo dice que no, con su motivo, y sigue con HOME vacío y entorno en lista blanca", async () => {
    const carpeta = await proyectoLimites();
    const r = await dirigir(await base({ carpeta, llamador: lectorSinObjeciones(), fabrica: fabricaDe({ ...LECTORA, "falso:autora": refuerzoFuerte() }) }));
    const aisl = fuerzaDe(r.recibo).mediciones.map((m) => m.aislamiento);
    expect(aisl.length).toBeGreaterThan(2);
    for (const a of aisl) expect(a).toMatchObject({ aislado: true, nombre: "bwrap", red: false, hogar: "vacio", entorno: "lista-blanca" });
    expect(r.recibo.resumenEnLlano.join(" ")).toContain("dentro de un aislamiento");

    const sin = await dirigir(await base({ carpeta: await proyectoLimites(), llamador: lectorSinObjeciones(), fabrica: fabricaDe({ ...LECTORA, "falso:autora": refuerzoFuerte() }), medirSinAislar: true }));
    for (const m of fuerzaDe(sin.recibo).mediciones) expect(m.aislamiento).toMatchObject({ aislado: false, red: true, hogar: "vacio", entorno: "lista-blanca" });
    expect(fuerzaDe(sin.recibo).mediciones[0]!.aislamiento.motivo).toContain("sin aislamiento");
    expect(sin.recibo.resumenEnLlano.join(" ")).toContain("NO corrió aislado");
    expect(sin.recibo.veredicto.nivel).toBe("comprobado-con-fuerza"); // lo que mide no cambia; lo que dice el recibo, sí

    const real = await dirigir(await base({ carpeta: await proyectoLimites(), llamador: lectorSinObjeciones(), fabrica: fabricaDe({ ...LECTORA, "falso:autora": refuerzoFuerte() }), medirSinAislar: true, medirConHogarReal: true }));
    for (const m of fuerzaDe(real.recibo).mediciones) expect(m.aislamiento).toMatchObject({ aislado: false, hogar: "real", entorno: "lista-blanca" });
  }, 600_000);
});

describe("dirigir · fuera de muestra y lector con el código delante", () => {
  itBwrap("la IA recibe una lista que es solo una muestra; el recibo mide además fuera de muestra con roturas que no se le dijeron; y el lector recibe el código fuente completo", async () => {
    const carpeta = await proyectoLimites();
    const instrucciones: string[] = [];
    const preguntas: { modelo: string; pregunta: string }[] = [];
    const r = await dirigir(await base({ carpeta, llamador: lectorDeMentira(() => SIN_OBJECIONES, preguntas), fabrica: fabricaDe({ ...LECTORA, "falso:autora": guionDe(() => ({ archivos: { "bordes.test.js": PRUEBAS_BORDES_JS }, final: "Añadí los bordes." }), instrucciones) }) }));
    // a la autora: la lista es una muestra, y no se le dice nada de las reservadas
    expect(instrucciones[0]).toMatch(/solo una MUESTRA/);
    const f = fuerzaDe(r.recibo);
    expect(f.fueraDeMuestra).not.toHaveProperty("sinDato");
    if ("sinDato" in f.fueraDeMuestra) throw new Error("sin fuera de muestra");
    const reservadas = f.mediciones.filter((m) => m.conjunto === "reservada");
    expect(reservadas.map((m) => m.etiqueta)).toEqual(["antes-fuera-de-muestra", "despues-fuera-de-muestra"]);
    // ninguna rotura reservada (por línea y por lo que queda roto) estaba en la lista que se le dio a la IA
    const enLaLista = new Set([...instrucciones[0]!.matchAll(/línea rota:\s+(.*)/g)].map((m) => m[1]!.trim()));
    const idsVivasFuera = f.fueraDeMuestra.vivas.map((v) => v.rotura.despues.trim());
    for (const d of idsVivasFuera) expect(enLaLista.has(d), d).toBe(false);
    expect(f.fueraDeMuestra.operadores).toContain("negar condición");
    expect(f.fueraDeMuestra.despues.archivos[0]!.juzgadas).toBeGreaterThan(0);
    // el veredicto cita la fuera de muestra
    expect(r.recibo.veredicto.razones.find((x) => x.criterio === "b")!.texto).toContain("Fuera de muestra");
    // el lector recibió el archivo fuente entero, con el cambio puesto
    expect(preguntas.length).toBeGreaterThan(0);
    expect(preguntas[0]!.pregunta).toContain("El código fuente COMPLETO");
    expect(preguntas[0]!.pregunta).toContain(LIMITES_JS.split("\n")[0]!);
    expect(r.recibo.lector.vioElCodigo).toBe(true);
    // el recibo dice cuántas roturas posibles había y que no se midió una muestra
    expect(f.despues.bruta[0]).toMatchObject({ candidatas: expect.any(Number), limitadoPorTope: false });
  }, 300_000);
});

describe("dirigir · rondas de refuerzo y reglas de «reforzar»", () => {
  itBwrap("si el primer intento no llega al listón, pide refuerzo con las roturas que siguen vivas y repite hasta llegar", async () => {
    const visto: string[] = [];
    const carpeta = await proyectoLimites();
    const lineas: string[] = [];
    const r = await dirigir(await base({ carpeta, alProgreso: (l) => lineas.push(l), llamador: lectorSinObjeciones(),
      fabrica: fabricaDe({ ...LECTORA, "falso:autora": guionDe((_u, n) => (n === 1 ? { archivos: { "mas.test.js": PRUEBAS_UN_POCO_JS }, final: "Añadí una." } : { archivos: { "bordes.test.js": PRUEBAS_BORDES_JS }, final: "Añadí los bordes." }), visto) }) }));
    expect(visto).toHaveLength(2);
    expect(visto[1]).toMatch(/Refuerzo, ronda 1 de 3/);
    expect(visto[1]).toMatch(/limites\.js:\d+/);
    expect(r.recibo.intentos.map((i) => i.tipo)).toEqual(["encargo", "refuerzo", "lector"]);
    expect(r.recibo.veredicto.titulo).toBe("Comprobado con fuerza, lector de la misma casa");
    expect(fuerzaDe(r.recibo).mediciones.map((m) => m.etiqueta)).toEqual(["antes", "antes-fuera-de-muestra", "despues", "despues-2", "despues-fuera-de-muestra"]);
    expect(fuerzaDe(r.recibo).mediciones.filter((m) => m.conjunto === "reservada")).toHaveLength(2);
    expect(lineas.some((l) => /pido refuerzo/.test(l))).toBe(true);
  }, 240_000);

  itBwrap("si toca el código, se rechaza el intento, se deja como estaba y se le dice por qué; el segundo intento sale bien", async () => {
    const visto: string[] = [];
    const carpeta = await proyectoLimites();
    const r = await dirigir(await base({ carpeta, llamador: lectorSinObjeciones(),
      fabrica: fabricaDe({ ...LECTORA, "falso:autora": guionDe((_u, n) => (n === 1 ? { archivos: { "limites.js": `${LIMITES_JS}// cambio\n`, "bordes.test.js": PRUEBAS_BORDES_JS } } : { archivos: { "bordes.test.js": PRUEBAS_BORDES_JS } }), visto) }) }));
    expect(visto[1]).toMatch(/rechaz/i);
    expect(visto[1]).toContain("limites.js");
    expect(r.recibo.intentos[0]).toMatchObject({ tipo: "encargo", acabo: "rechazado" });
    expect(r.recibo.intentos[0]!.motivo).toMatch(/limites\.js/);
    expect(r.recibo.comprobacion.guardas).toEqual([
      expect.objectContaining({ ok: false, restauradas: ["limites.js"], violaciones: [expect.objectContaining({ tipo: "toca-codigo", ruta: "limites.js" })] }),
      expect.objectContaining({ ok: true }),
    ]);
    expect(r.recibo.cambio.archivos.map((a) => a.ruta)).toEqual(["bordes.test.js"]);
    expect(await readFile(path.join(carpeta, "limites.js"), "utf8")).toBe(LIMITES_JS);
    expect(r.recibo.veredicto.nivel).toBe("comprobado-con-fuerza");
  }, 240_000);

  itBwrap("si quita o debilita una prueba que existía, se rechaza y se devuelve el archivo", async () => {
    const visto: string[] = [];
    const carpeta = await proyectoLimites();
    const sinLaDePrimera = PRUEBAS_FLOJAS_JS.split("\n").filter((l) => !l.startsWith("test(\"dentro\"")).join("\n");
    const r = await dirigir(await base({ carpeta, llamador: lectorSinObjeciones(),
      fabrica: fabricaDe({ ...LECTORA, "falso:autora": guionDe((_u, n) => (n === 1 ? { archivos: { "limites.test.js": sinLaDePrimera, "bordes.test.js": PRUEBAS_BORDES_JS } } : { archivos: { "bordes.test.js": PRUEBAS_BORDES_JS } }), visto) }) }));
    expect(r.recibo.comprobacion.guardas[0]).toMatchObject({ ok: false, restauradas: ["limites.test.js"], violaciones: expect.arrayContaining([expect.objectContaining({ tipo: "quita-prueba" })]) });
    expect(r.recibo.comprobacion.guardas[0]!.violaciones.find((v) => v.tipo === "quita-prueba")!.detalle).toContain("dentro");
    expect(r.recibo.cambio.archivos.map((a) => a.ruta)).toEqual(["bordes.test.js"]);
    expect(r.recibo.veredicto.nivel).toBe("comprobado-con-fuerza");
  }, 240_000);

  itBwrap("si agota los intentos sin llegar, el veredicto es «verde flojo», con las roturas vivas, su línea y lo que se cambió", async () => {
    const carpeta = await proyectoLimites();
    const r = await dirigir(await base({ carpeta, intentos: 2, llamador: lectorSinObjeciones(),
      fabrica: fabricaDe({ ...LECTORA, "falso:autora": guionDe(() => ({ archivos: { "mas.test.js": PRUEBAS_UN_POCO_JS } })) }) }));
    expect(r.recibo.veredicto).toMatchObject({ nivel: "comprobado-verde-flojo", titulo: "Comprobado, verde flojo" });
    expect(r.recibo.intentos.filter((i) => i.tipo === "refuerzo")).toHaveLength(2);
    const f = fuerzaDe(r.recibo);
    expect(f.vivas.length).toBeGreaterThan(0);
    expect(f.vivas[0]!.rotura).toMatchObject({ archivo: "limites.js", linea: expect.any(Number), antes: expect.any(String), despues: expect.any(String) });
    expect(f.despues.veredicto.global).toBe("no-llega");
    expect(r.recibo.decisiones.find((d) => d.id === "reforzar")).toMatchObject({ disponible: true });
    expect(r.recibo.decisiones.find((d) => d.id === "aplicar")!.dato).toMatch(/no llega/i);
    expect(verificarRecibo(r.recibo).valido).toBe(true);
  }, 300_000);

  itBwrap("una carpeta sin git también se refuerza (la copia es de carpeta)", async () => {
    const carpeta = await proyectoLimitesSinGit();
    const antes = await huellaCarpeta(carpeta);
    const r = await dirigir(await base({ carpeta, llamador: lectorSinObjeciones(), fabrica: fabricaDe({ ...LECTORA, "falso:autora": refuerzoFuerte() }) }));
    expect(r.recibo.veredicto.nivel).toBe("comprobado-con-fuerza");
    expect((await huellaCarpeta(carpeta)).sha256).toBe(antes.sha256);
  }, 240_000);
});

describe("dirigir · cambiar", () => {
  itBwrap("un cambio con pruebas flojas se mide sobre sus líneas nuevas, se refuerza y acaba con fuerza", async () => {
    const carpeta = await proyectoLimites();
    const visto: string[] = [];
    const ABS = "export function abs(x) {\n  return x < 0 ? -x : x;\n}\n";
    const T_FLOJA = "import test from \"node:test\";\nimport assert from \"node:assert/strict\";\nimport { abs } from \"./abs.js\";\ntest(\"abs\", () => { assert.equal(abs(5), 5); });\n";
    const T_FUERTE = T_FLOJA.replace("assert.equal(abs(5), 5);", "assert.equal(abs(5), 5); assert.equal(abs(-5), 5); assert.equal(abs(0), 0); assert.equal(abs(-1), 1);");
    const r = await dirigir(await base({ carpeta, clase: "cambiar", archivos: [], objetivo: "Añade abs(x) en abs.js", llamador: lectorSinObjeciones(),
      fabrica: fabricaDe({ ...LECTORA, "falso:autora": guionDe((_u, n) => (n === 1 ? { archivos: { "abs.js": ABS, "abs.test.js": T_FLOJA }, final: "Añadí abs." } : { archivos: { "abs.test.js": T_FUERTE }, final: "Reforcé." }), visto) }) }));
    expect(visto[0]).toMatch(/Esme medirá/);
    expect(visto[1]).toMatch(/Refuerzo, ronda 1 de 3/);
    const f = fuerzaDe(r.recibo);
    expect(f.antesEs).toBe("cambio-sin-reforzar");
    const antes = resumenAntes(r.recibo);
    expect(antes.archivo).toBe("abs.js");
    expect(antes.porcentaje!).toBeLessThan(f.despues.bruta[0]!.porcentaje!);
    expect(f.despues.bruta[0]!.porcentaje).toBeGreaterThanOrEqual(0.8);
    expect(r.recibo.cambio.archivos.map((a) => [a.ruta, a.esPrueba])).toEqual([["abs.js", false], ["abs.test.js", true]]);
    expect(r.recibo.veredicto.nivel).toBe("comprobado-con-fuerza");
    expect(r.recibo.objetivo.clase).toBe("cambiar");
  }, 300_000);

  itBwrap("si el cambio no toca código medible (solo un texto), lo dice: no hay fuerza que afirmar, y no se llama «con fuerza»", async () => {
    const carpeta = await proyectoLimites();
    const r = await dirigir(await base({ carpeta, clase: "cambiar", archivos: [], objetivo: "Escribe un LEEME", llamador: lectorSinObjeciones(), fabrica: fabricaDe({ ...LECTORA, "falso:autora": guionDe(() => ({ archivos: { "LEEME.md": "# Límites\n" } })) }) }));
    expect(r.recibo.comprobacion.fuerza).toMatchObject({ sinDato: true });
    expect(r.recibo.veredicto.nivel).toBe("comprobado-verde-flojo");
    expect(r.recibo.veredicto.razones.find((x) => x.criterio === "b")!.cumple).toBeNull();
  }, 240_000);
});

describe("dirigir · el lector independiente", () => {
  const unaObjecion = JSON.stringify({ objeciones: [{ archivo: "bordes.test.js", linea: 3, texto: "No se prueba el caso de rango invertido en signo." }], equivalentes: [] });

  itBwrap("las objeciones se las lleva la autora; si el lector ya no las repite, quedan contestadas", async () => {
    const visto: string[] = [];
    const preguntas: { modelo: string; pregunta: string }[] = [];
    const carpeta = await proyectoLimites();
    const r = await dirigir(await base({ carpeta, llamador: lectorDeMentira((n) => (n === 1 ? unaObjecion : SIN_OBJECIONES), preguntas),
      fabrica: fabricaDe({ ...LECTORA, "falso:autora": guionDe((_u, n) => (n === 1 ? { archivos: { "bordes.test.js": PRUEBAS_BORDES_JS } } : { final: "RESPUESTA O1: el rango invertido no existe en este código; signo solo recibe un número." }), visto) }) }));
    expect(visto[1]).toContain("O1");
    expect(visto[1]).toContain("bordes.test.js:3");
    expect(preguntas).toHaveLength(2);
    expect(preguntas[1]!.pregunta).toMatch(/segunda lectura/i);
    expect(preguntas[1]!.pregunta).toContain("respuesta de la autora: el rango invertido no existe");
    expect(r.recibo.lector.objeciones).toEqual([expect.objectContaining({ id: "O1", archivo: "bordes.test.js", linea: 3, estado: "contestada", ronda: 1, respuestaAutora: expect.stringContaining("rango invertido") })]);
    expect(r.recibo.lector.rondas.map((x) => x.n)).toEqual([1, 2]);
    expect(r.recibo.intentos.map((i) => i.tipo)).toEqual(["encargo", "lector", "respuesta-al-lector", "lector"]);
    expect(r.recibo.veredicto.nivel).toBe("comprobado-con-fuerza");
  }, 300_000);

  itBwrap("si el lector las repite, siguen sin contestar y el veredicto es «verde flojo»", async () => {
    const carpeta = await proyectoLimites();
    const repite = JSON.stringify({ objeciones: [{ id: "O1", archivo: "bordes.test.js", linea: 3, texto: "Sigue sin probarse." }], equivalentes: [] });
    const r = await dirigir(await base({ carpeta, llamador: lectorDeMentira((n) => (n === 1 ? unaObjecion : repite)),
      fabrica: fabricaDe({ ...LECTORA, "falso:autora": guionDe((_u, n) => (n === 1 ? { archivos: { "bordes.test.js": PRUEBAS_BORDES_JS } } : { final: "RESPUESTA O1: no hace falta." })) }) }));
    expect(r.recibo.lector.objeciones[0]).toMatchObject({ id: "O1", estado: "sin-contestar" });
    expect(r.recibo.veredicto).toMatchObject({ nivel: "comprobado-verde-flojo" });
    expect(r.recibo.veredicto.razones.find((x) => x.criterio === "c")).toMatchObject({ cumple: false });
  }, 300_000);

  itBwrap("si el primer lector no contesta, prueba el siguiente y deja escrito por qué cayó el primero; sin lector no hay «con fuerza»", async () => {
    const carpeta = await proyectoLimites();
    const r = await dirigir(await base({ carpeta, llamador: lectorDeMentira((_n, _p, m) => (m === "falso:lectora" ? { error: "sin cuota (insufficient quota)" } : SIN_OBJECIONES)),
      fabrica: fabricaDe({ ...LECTORA, "falso:otra-lectora": guionDe(() => ({})), "falso:autora": refuerzoFuerte() }) }));
    expect(r.recibo.lector.modelo).toBe("falso:otra-lectora");
    expect(r.recibo.lector.intentosFallidos).toEqual([expect.objectContaining({ modelo: "falso:lectora", porque: expect.stringContaining("insufficient quota") })]);

    const sin = await dirigir(await base({ carpeta: await proyectoLimites(), llamador: lectorDeMentira(() => ({ error: "sin red" })), fabrica: fabricaDe({ ...LECTORA, "falso:autora": refuerzoFuerte() }) }));
    expect(sin.recibo.lector).toMatchObject({ ejecutado: false, modelo: null });
    expect(sin.recibo.veredicto.nivel).toBe("comprobado-verde-flojo");
    expect(sin.recibo.veredicto.razones.find((x) => x.criterio === "c")!.cumple).toBeNull();
  }, 400_000);

  itBwrap("las roturas que los dos dan por equivalentes no cuentan, y el recibo da la fuerza en bruto y la ajustada por separado", async () => {
    const TOPES = "export function topar(x) {\n  return x > 1000 ? 1000 : x;\n}\n";
    const T_FLOJA = "import test from \"node:test\";\nimport assert from \"node:assert/strict\";\nimport { topar } from \"./topes.js\";\ntest(\"topar\", () => { assert.equal(topar(5), 5); assert.equal(topar(2000), 1000); });\n";
    const T_FUERTE = "import test from \"node:test\";\nimport assert from \"node:assert/strict\";\nimport { topar } from \"./topes.js\";\ntest(\"topar bordes\", () => { assert.equal(topar(1000), 1000); assert.equal(topar(1001), 1000); assert.equal(topar(999.5), 999.5); assert.equal(topar(1000.5), 1000); assert.equal(topar(5), 5); assert.equal(topar(2000), 1000); });\n";
    const carpeta = await repoTemporal({ "package.json": JSON.stringify({ name: "t", private: true, type: "module", scripts: { test: "node --test" } }), "topes.js": TOPES, "topes.test.js": T_FLOJA });
    const guionAutora = () => guionDe((u, n) => {
      if (n > 1) return {};
      const etiqueta = /- (R\d+) · topes\.js:\d+ · > por >=/.exec(u)?.[1];
      return { archivos: { "mas.test.js": T_FUERTE }, final: `Añadí los bordes.\n${etiqueta ? `EQUIVALENTE ${etiqueta}: con x igual a 1000 las dos formas devuelven 1000.` : ""}` };
    });
    const lector = (de: boolean) => lectorDeMentira((_n, pregunta) => {
      const e = /- (R\d+): con x igual a 1000/.exec(pregunta)?.[1];
      return JSON.stringify({ objeciones: [], equivalentes: e ? [{ etiqueta: e, deAcuerdo: de, razon: de ? "con x = 1000 el resultado es el mismo" : "no me convence" }] : [] });
    });
    const opciones = () => ({ carpeta, objetivo: "Sube la fuerza de topes.js", archivos: ["topes.js"], fabrica: fabricaDe({ ...LECTORA, "falso:autora": guionAutora() }) });
    const r = await dirigir(await base({ ...opciones(), llamador: lector(true), liston: 0.95 }));
    const f = fuerzaDe(r.recibo);
    expect(f.equivalentes).toEqual([expect.objectContaining({ razonAutora: expect.stringContaining("1000"), lector: "de-acuerdo", cuenta: true })]);
    const bruta = f.despues.bruta[0]!, aj = f.despues.ajustada[0]!;
    expect(bruta.vivas).toBe(1);
    expect(aj.vivas).toBe(0);
    expect(aj.equivalentes).toBe(1);
    expect(aj.porcentaje).toBe(1);
    expect(bruta.porcentaje!).toBeLessThan(1);
    expect(f.vivas).toEqual([]);
    expect(r.recibo.veredicto.nivel).toBe("comprobado-con-fuerza");
    // el veredicto lo decide la fuerza FUERA de muestra, en bruto: la ajustada solo informa
    expect(f.fueraDeMuestra).not.toHaveProperty("sinDato");
    expect(r.recibo.veredicto.razones.find((x) => x.criterio === "b")!.texto).toContain("Fuera de muestra");

    // si el lector NO está de acuerdo, la rotura sigue contando en la cifra ajustada (que solo informa)
    const no = await dirigir(await base({ ...opciones(), carpeta: await repoTemporal({ "package.json": JSON.stringify({ name: "t", private: true, type: "module", scripts: { test: "node --test" } }), "topes.js": TOPES, "topes.test.js": T_FLOJA }), llamador: lector(false), liston: 0.95 }));
    const g = fuerzaDe(no.recibo);
    expect(g.equivalentes[0]).toMatchObject({ lector: "en-desacuerdo", cuenta: false });
    expect(g.despues.ajustada[0]!.vivas).toBe(1);
    // fuera de muestra llega, pero dentro de muestra la rotura discutida sigue contando y no se llega al listón: verde flojo
    expect(no.recibo.veredicto.nivel).toBe("comprobado-verde-flojo");
    expect(no.recibo.veredicto.razones.find((x) => x.criterio === "b")!.texto).toContain("dentro de muestra no");
  }, 500_000);
});

describe("dirigir · el reparto y los fallos", () => {
  itBwrap("con «auto» elige Haiku, deja las descartadas escritas y el lector es otro Claude (y el recibo lo dice: misma casa)", async () => {
    const carpeta = await proyectoLimites();
    const preguntas: { modelo: string; pregunta: string }[] = [];
    const r = await dirigir(await base({ carpeta, modelo: "auto", llamador: lectorDeMentira(() => SIN_OBJECIONES, preguntas),
      fabrica: fabricaDe({ "claude-code/haiku": refuerzoFuerte(), "claude-code/sonnet": guionDe(() => ({})), "claude-code/opus": guionDe(() => ({})) }) }));
    expect(r.recibo.reparto.elegida).toBe("claude-code/haiku");
    expect(r.recibo.reparto.motivo).toMatch(/suscripción/);
    expect(r.recibo.reparto.descartadas.find((d) => d.id === "claude-code/sonnet")!.porque).toMatch(/solo si/);
    expect(r.recibo.lector).toMatchObject({ modelo: "claude-code/sonnet", casa: "anthropic", mismaCasa: true });
    expect(r.recibo.lector.nota).toMatch(/misma casa/i);
    expect(preguntas[0]!.modelo).toBe("claude-code/sonnet");
    expect(r.recibo.veredicto.nivel).toBe("comprobado-con-fuerza");
  }, 300_000);

  itBwrap("si el pequeño no llega tras sus intentos, sube al siguiente y lo deja escrito", async () => {
    const carpeta = await proyectoLimites();
    const r = await dirigir(await base({ carpeta, modelo: "auto", intentos: 1, llamador: lectorSinObjeciones(),
      fabrica: fabricaDe({ "claude-code/haiku": guionDe(() => ({ archivos: { "mas.test.js": PRUEBAS_UN_POCO_JS } })), "claude-code/sonnet": refuerzoFuerte(), "claude-code/opus": guionDe(() => ({})) }) }));
    expect(r.recibo.reparto.subidas).toEqual([expect.objectContaining({ de: "claude-code/haiku", a: "claude-code/sonnet" })]);
    expect(r.recibo.reparto.subidas[0]!.porque).toMatch(/no llegó al listón/);
    expect(r.recibo.intentos.map((i) => [i.tipo, i.modelo])).toEqual([["encargo", "claude-code/haiku"], ["refuerzo", "claude-code/haiku"], ["refuerzo", "claude-code/sonnet"], ["lector", "claude-code/haiku"]]);
    expect(r.recibo.veredicto.nivel).toBe("comprobado-con-fuerza");
  }, 400_000);

  itBwrap("con «auto» y sin ninguna IA que se pueda usar sin gastar, no elige: lo dice", async () => {
    const carpeta = await proyectoLimites();
    await expect(dirigir(await base({ carpeta, modelo: "auto", fabrica: fabricaDe({ "falso:autora": guionDe(() => ({})) }) }))).rejects.toMatchObject({ codigo: "sin-ia" });
  }, 120_000);

  itBwrap("si la IA falla (sin cuota), hay recibo igual: «No pasó», con el motivo y sin cambio", async () => {
    const carpeta = await proyectoLimites();
    const r = await dirigir(await base({ carpeta, llamador: lectorSinObjeciones(), fabrica: fabricaDe({ ...LECTORA, "falso:autora": () => ({ error: "modelo sin cuota o saldo (insufficient quota)" }) }) }));
    expect(r.recibo.veredicto).toMatchObject({ nivel: "no-paso", titulo: "No pasó" });
    expect(r.recibo.intentos[0]).toMatchObject({ acabo: "error" });
    expect(r.recibo.comprobacion.fuerza).toMatchObject({ sinDato: true });
    expect(r.recibo.lector.ejecutado).toBe(false);
    expect(r.recibo.decisiones.find((d) => d.id === "aplicar")).toMatchObject({ disponible: false });
    expect(verificarRecibo(r.recibo).valido).toBe(true);
  }, 240_000);
});

describe("dirigir · lo que pasa fuera de la copia", () => {
  itBwrap("la carpeta vacía que deja el aislamiento de Claude Code se dice y se tolera: sigue siendo «con fuerza»", async () => {
    const carpeta = await proyectoLimites();
    const r = await dirigir(await base({ carpeta, llamador: lectorSinObjeciones(), fabrica: fabricaDe({ ...LECTORA, "falso:autora": refuerzoFuerte() }),
      alProgreso: (l) => { if (/trabaja en una copia/.test(l)) void mkdir(path.join(carpeta, ".claude/.cc-writes"), { recursive: true }); } }));
    expect(r.recibo.comprobacion.integridad.toleradas).toEqual(["nuevo: .claude", "nuevo: .claude/.cc-writes"]);
    expect(r.recibo.comprobacion.integridad).toMatchObject({ carpetaIntacta: true, cambios: [] });
    expect(r.recibo.veredicto.razones.find((x) => x.criterio === "d")!.texto).toContain(".cc-writes");
    expect(r.recibo.veredicto.nivel).toBe("comprobado-con-fuerza");
    expect(verificarRecibo(r.recibo).valido).toBe(true);
  }, 240_000);

  itBwrap("si algo de verdad cambia en la carpeta real mientras se trabaja, «No pasó» y el recibo dice qué", async () => {
    const carpeta = await proyectoLimites();
    const r = await dirigir(await base({ carpeta, llamador: lectorSinObjeciones(), fabrica: fabricaDe({ ...LECTORA, "falso:autora": refuerzoFuerte() }),
      alProgreso: (l) => { if (/trabaja en una copia/.test(l)) void writeFile(path.join(carpeta, "intruso.txt"), "alguien escribió aquí"); } }));
    expect(r.recibo.comprobacion.integridad).toMatchObject({ carpetaIntacta: false, cambios: ["nuevo: intruso.txt"] });
    expect(r.recibo.veredicto).toMatchObject({ nivel: "no-paso" });
    expect(r.recibo.veredicto.razones.find((x) => x.criterio === "d")).toMatchObject({ cumple: false });
    expect(r.recibo.decisiones.find((d) => d.id === "aplicar")).toMatchObject({ disponible: false });
  }, 240_000);
});
