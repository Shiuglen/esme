// Paso 6D: skills (SKILL.md), carga por necesidad y efecto medido con y sin skill.
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AlmacenSkills, RegistroEfecto, compararSkill, leerSkill, type EjecutorTarea, type TareaGuardada } from "../src/skills/index.js";
import { proveedorFalso, crearSesionFalsa, politicaFalsa, type Guion } from "../src/falsos/index.js";
import { ejecutarTurno } from "../src/nucleo/index.js";
import { escribirTodo, temporal } from "./ayudas/temporales.js";

const SKILL = (nombre: string, descripcion: string, cuerpo: string) => `---\nname: ${nombre}\ndescription: ${descripcion}\n---\n${cuerpo}\n`;

async function almacen() {
  const base = await temporal("esme-skills-");
  await escribirTodo(base, {
    "informe/SKILL.md": SKILL("informe", "Redacta informes breves con la estructura de la casa.", "# Informe\nPASO-SECRETO-DEL-CUERPO: empieza por el resumen.\nRESPUESTA: 42"),
    "informe/plantilla.md": "PLANTILLA-DE-APOYO\n",
    "informe/datos/tabla.csv": "a,b\n",
    "plegada/SKILL.md": "---\nname: plegada\ndescription: >\n  Una descripción\n  partida en dos líneas.\n---\ncuerpo",
    "rota/SKILL.md": "sin cabecera",
    "Nombre Malo/SKILL.md": SKILL("Nombre Malo", "x", "y"),
  });
  return { base, alm: new AlmacenSkills([base]) };
}

describe("(e) una skill se carga por necesidad", () => {
  it("lee el formato abierto: nombre, descripción (también en bloque), cuerpo y ficheros de apoyo; las rotas se dicen y no entran", async () => {
    const { alm } = await almacen();
    expect(alm.lista().map((s) => s.nombre).sort()).toEqual(["informe", "plegada"]);
    expect(alm.obtener("plegada")!.descripcion).toBe("Una descripción partida en dos líneas.");
    expect(alm.obtener("informe")!.apoyo).toEqual(["datos/tabla.csv", "plantilla.md"]);
    expect(alm.errores.some((e) => e.startsWith("rota:"))).toBe(true);
    expect(alm.errores.some((e) => e.startsWith("Nombre Malo:"))).toBe(true);
    expect(() => leerSkill("---\nname: a\n---\n", "/")).toThrow(/descripción/);
  });

  it("solo la descripción está siempre en el contexto; el cuerpo entra entero al usarla; el apoyo no sale de su carpeta", async () => {
    const { alm } = await almacen();
    const d = alm.descripciones();
    expect(d).toContain("informe: Redacta informes breves");
    expect(d).not.toContain("PASO-SECRETO-DEL-CUERPO");
    expect(alm.cargar("informe")).toContain("PASO-SECRETO-DEL-CUERPO: empieza por el resumen.");
    expect(alm.cargar("informe")).toContain("plantilla.md");
    expect(alm.leerApoyo("informe", "plantilla.md")).toBe("PLANTILLA-DE-APOYO\n");
    expect(alm.leerApoyo("informe", "../plegada/SKILL.md")).toBeUndefined();
    expect(alm.leerApoyo("informe", "../../etc/passwd")).toBeUndefined();
  });

  it("en un turno: el modelo ve la descripción en el sistema, y el cuerpo solo después de llamar a usar_skill", async () => {
    const { alm } = await almacen();
    const peticiones: { sistema: string; cuerpoEnMensajes: boolean }[] = [];
    const guion: Guion = (p, v) => {
      peticiones.push({ sistema: p.sistema ?? "", cuerpoEnMensajes: JSON.stringify(p.mensajes).includes("PASO-SECRETO-DEL-CUERPO") });
      return v === 0 ? { llamadas: [{ id: "u", herramienta: "usar_skill", parametros: { nombre: "informe" } }] } : { texto: "hecho" };
    };
    const it_ = ejecutarTurno({ proveedor: proveedorFalso(guion), modelo: "falso-1", herramientas: [alm.herramienta() as never], politica: politicaFalsa, sesion: crearSesionFalsa(), carpeta: "/", sistema: alm.descripciones() }, "redacta");
    let x = await it_.next(); while (!x.done) x = await it_.next();
    expect(peticiones[0]).toEqual({ sistema: alm.descripciones(), cuerpoEnMensajes: false });
    expect(peticiones[0]!.sistema).not.toContain("PASO-SECRETO");
    expect(peticiones[1]!.cuerpoEnMensajes).toBe(true);
  });
});

// Modelo de mentira para medir: sin skill contesta bien solo las tareas «fáciles»; con skill, usa lo que la skill dice (RESPUESTA: x).
function ejecutorConModelo(alm: AlmacenSkills, skill: string): EjecutorTarea {
  return async (t, conSkill) => {
    const guion: Guion = (p, v) => {
      if (conSkill && v === 0) return { llamadas: [{ id: "u", herramienta: "usar_skill", parametros: { nombre: skill } }] };
      const lo = [...p.mensajes].reverse().find((m) => m.rol === "herramienta");
      const dice = lo && lo.rol === "herramienta" ? /RESPUESTA: (\S*)/.exec(lo.texto)?.[1] : undefined;
      return { texto: `La respuesta es ${dice || (t.tarea.includes("fácil") ? "42" : "no sé")}` };
    };
    const it_ = ejecutarTurno({ proveedor: proveedorFalso(guion), modelo: "falso-1", herramientas: [alm.herramienta() as never], politica: politicaFalsa, sesion: crearSesionFalsa(), carpeta: "/" }, t.tarea);
    let x = await it_.next(); while (!x.done) x = await it_.next();
    return { paso: x.value.textoFinal.includes("42"), fichas: x.value.uso.entrada + x.value.uso.salida };
  };
}
const TAREAS: TareaGuardada[] = [{ id: "1", tarea: "fácil uno" }, { id: "2", tarea: "difícil dos" }, { id: "3", tarea: "fácil tres" }, { id: "4", tarea: "difícil cuatro" }];

describe("(f) una skill solo se queda si demuestra que ayuda", () => {
  it("compara con y sin skill, anota el efecto y marca para retirar la que no aporta o empeora (con su motivo)", async () => {
    const base = await temporal("esme-skills-");
    await escribirTodo(base, {
      "util/SKILL.md": SKILL("util", "Da la respuesta.", "RESPUESTA: 42"),
      "inutil/SKILL.md": SKILL("inutil", "Texto de relleno.", "Un consejo vago que no cambia nada. RESPUESTA:"),
      "danina/SKILL.md": SKILL("danina", "Da una respuesta equivocada.", "RESPUESTA: 99"),
    });
    const alm = new AlmacenSkills([base]);
    const reg = new RegistroEfecto(path.join(base, "registro", "efecto.jsonl"));
    expect(reg.estado("util").estado).toBe("sin-medir");
    for (const s of ["util", "inutil", "danina"]) reg.anotar(await compararSkill(s, TAREAS, ejecutorConModelo(alm, s)));
    const util = reg.estado("util");
    expect(util.estado).toBe("activa");
    expect(util.ultima).toMatchObject({ con: { aciertos: 4 }, sin: { aciertos: 2 }, veredicto: "mantener" });
    expect(util.motivo).toMatch(/100 % .* 50 %/);
    const inutil = reg.estado("inutil");
    expect(inutil.estado).toBe("para-retirar");
    expect(inutil.motivo).toMatch(/no aporta/);
    const danina = reg.estado("danina");
    expect(danina.estado).toBe("para-retirar");
    expect(danina.motivo).toMatch(/empeora/);
    expect([...reg.paraRetirar().keys()].sort()).toEqual(["danina", "inutil"]);
    // El registro solo crece y las retiradas salen del contexto.
    expect(reg.todas()).toHaveLength(3);
    const sin = new AlmacenSkills([base], new Set(reg.paraRetirar().keys()));
    expect(sin.lista().map((s) => s.nombre)).toEqual(["util"]);
    expect(sin.descripciones()).not.toContain("relleno");
  });

  it("misma tasa de aciertos y menos fichas (al menos el 10 %): se mantiene; con menos del 10 %: se retira", async () => {
    const ej = (fichasCon: number): EjecutorTarea => async (_t, con) => ({ paso: true, fichas: con ? fichasCon : 1000 });
    expect((await compararSkill("x", TAREAS, ej(800))).veredicto).toBe("mantener");
    const casi = await compararSkill("x", TAREAS, ej(950));
    expect(casi.veredicto).toBe("retirar");
    expect(casi.motivo).toMatch(/no baja el 10 %/);
    await expect(compararSkill("x", [], ej(1))).rejects.toThrow(/tareas guardadas/);
  });
});
