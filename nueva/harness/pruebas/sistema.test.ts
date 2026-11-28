// Las instrucciones que recibe la IA con cada turno: dónde trabaja, con qué, y con qué órdenes se la va a comprobar.
// Sin esto, una IA de verdad solo recibía la frase de la persona y cuatro herramientas (visto el 21-nov-2026, antes de la primera tarea real).
import { describe, expect, it } from "vitest";
import { fabricaFalsa, sistemaDeTrabajo } from "../src/servidor/index.js";
import { itBwrap } from "./ayudas/aislamiento.js";
import { levantar } from "./ayudas/servidor.js";
import { repoTemporal } from "./ayudas/temporales.js";

const plan = (ordenes: string[]) => ({ origenPlan: "auto" as const, congelados: [], creado: 0, comprobaciones: ordenes.map((orden, i) => ({ id: `c${i}`, nombre: `c${i}`, orden, origen: "package.json" })) });

describe("las instrucciones de trabajo", () => {
  it("dicen con qué órdenes se va a comprobar, y que no se tocan las pruebas", () => {
    const s = sistemaDeTrabajo({ plan: plan(["npm run test", "npm run lint"]) });
    expect(s).toContain("npm run test");
    expect(s).toContain("npm run lint");
    expect(s).toMatch(/no cambies las pruebas/i);
    expect(s).toMatch(/copia/i);
    expect(s).toMatch(/español/i);
  });
  it("sin comprobación, lo dicen y piden que la IA compruebe lo suyo; nunca inventan una orden", () => {
    for (const s of [sistemaDeTrabajo({}), sistemaDeTrabajo({ plan: plan([]) })]) {
      expect(s).toMatch(/no tiene comprobación/i);
      expect(s).not.toMatch(/npm run/);
    }
  });
  it("nombran las cuatro herramientas con el nombre que ve la IA", () => {
    const s = sistemaDeTrabajo({});
    for (const h of ["leer", "escribir", "editar", "ejecutar"]) expect(s).toContain(`\`${h}\``);
  });
});

describe("el servidor entrega esas instrucciones en cada turno", () => {
  itBwrap("la IA recibe la orden real de comprobación de la carpeta", async () => {
    const vistos: (string | undefined)[] = [];
    const base = fabricaFalsa({ m: (p) => (p.mensajes.at(-1)?.rol === "usuario" ? { texto: "hecho" } : { texto: "hecho" }) });
    const fabrica = { ...base, crear: (a: Parameters<typeof base.crear>[0]) => { vistos.push(a.sistema); return base.crear(a); } };
    const s = await levantar({ config: { fabrica } });
    const c = await s.conectar();
    const carpeta = await repoTemporal({ "package.json": JSON.stringify({ name: "p", scripts: { test: "node -e \"process.exit(0)\"" } }) });
    const r = await c.crearSesion({ carpeta, tarea: "nada", modelo: "m", arreglar: 0 });
    await c.esperarEvento(r.sesion, (e) => e.tipo === "verificacion.recibo", 60_000);
    expect(vistos).toHaveLength(1);
    expect(vistos[0]).toContain("npm run test");
  }, 90_000);
});
