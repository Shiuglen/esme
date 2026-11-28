// El veredicto con tres niveles y su regla escrita: «Comprobado con fuerza», «Comprobado, verde flojo» y «No pasó».
// Y la tabla de precios: el coste a precio de lista, o «sin dato» si el modelo no está.
import { describe, expect, it } from "vitest";
import { REGLA_VEREDICTO, decidirVeredicto, type EntradaVeredicto } from "../src/dirigir/veredicto.js";
import { FECHA_TABLA_PRECIOS, costeALista } from "../src/dirigir/precios.js";
import { esSinDato } from "../src/dirigir/tipos.js";

const bueno: EntradaVeredicto = {
  liston: 0.8,
  pruebas: { veredicto: "comprobado", resumen: "pasan 2 de 2" },
  fuerza: [{ archivo: "src/a.ts", veredicto: "llega", porcentaje: 1, juzgadas: 20 }],
  fueraDeMuestra: [{ archivo: "src/a.ts", veredicto: "llega", porcentaje: 0.9, juzgadas: 20 }],
  lector: { ejecutado: true, objecionesSinContestar: 0 },
  carpetaIntacta: true,
};
const con = (c: Partial<EntradaVeredicto>): EntradaVeredicto => ({ ...bueno, ...c });
const cumple = (v: ReturnType<typeof decidirVeredicto>, c: string) => v.razones.find((r) => r.criterio === c)?.cumple;

describe("el veredicto", () => {
  it("cumple las cuatro condiciones: Comprobado con fuerza, con margen", () => {
    const v = decidirVeredicto(bueno);
    expect(v).toMatchObject({ nivel: "comprobado-con-fuerza", titulo: "Comprobado con fuerza", margen: "con-margen" });
    expect(v.razones.map((r) => r.criterio)).toEqual(["a", "b", "c", "d"]);
    expect(v.razones.every((r) => r.cumple === true)).toBe(true);
  });

  it("llegar al listón sin margen estadístico también cumple, pero se dice que es sin margen", () => {
    const v = decidirVeredicto(con({ fueraDeMuestra: [{ archivo: "src/a.ts", veredicto: "llega-sin-margen", porcentaje: 1, juzgadas: 9 }] }));
    expect(v.nivel).toBe("comprobado-con-fuerza");
    expect(v.margen).toBe("sin-margen");
  });

  it("si un solo archivo no llega al listón: verde flojo, y dice cuál", () => {
    const v = decidirVeredicto(con({ fueraDeMuestra: [{ archivo: "src/a.ts", veredicto: "llega", porcentaje: 0.9, juzgadas: 20 }, { archivo: "src/b.ts", veredicto: "no-llega", porcentaje: 0.5, juzgadas: 10 }] }));
    expect(v).toMatchObject({ nivel: "comprobado-verde-flojo", titulo: "Comprobado, verde flojo" });
    expect(cumple(v, "b")).toBe(false);
    expect(v.razones.find((r) => r.criterio === "b")?.texto).toContain("src/b.ts");
    expect(v.razones.find((r) => r.criterio === "b")?.texto).toContain("50");
  });

  it("un archivo sin medir no cumple: verde flojo, no «con fuerza» por omisión", () => {
    const v = decidirVeredicto(con({ fueraDeMuestra: [{ archivo: "src/a.ts", veredicto: "sin-medir", porcentaje: null, juzgadas: 0 }] }));
    expect(v.nivel).toBe("comprobado-verde-flojo");
  });

  it("sin ningún archivo que medir no hay fuerza que afirmar: verde flojo", () => {
    const v = decidirVeredicto(con({ fueraDeMuestra: [] }));
    expect(v.nivel).toBe("comprobado-verde-flojo");
    expect(cumple(v, "b")).toBeNull();
  });

  it("la cifra de dentro de muestra NO decide: 100 % dentro y flojo fuera es verde flojo, y las dos cifras salen en la razón", () => {
    const v = decidirVeredicto(con({
      fuerza: [{ archivo: "src/a.ts", veredicto: "llega", porcentaje: 1, juzgadas: 26 }],
      fueraDeMuestra: [{ archivo: "src/a.ts", veredicto: "no-llega", porcentaje: 0.5, juzgadas: 20 }],
    }));
    expect(v.nivel).toBe("comprobado-verde-flojo");
    const b = v.razones.find((r) => r.criterio === "b")!;
    expect(b.cumple).toBe(false);
    expect(b.texto).toContain("Fuera de muestra");
    expect(b.texto).toContain("50 %");
    expect(b.texto).toContain("100 % dentro de muestra");
  });

  it("y al revés: si fuera de muestra llega pero dentro de muestra no, también es verde flojo (la IA dejó sin atrapar roturas que se le enseñaron)", () => {
    const v = decidirVeredicto(con({ fuerza: [{ archivo: "src/a.ts", veredicto: "no-llega", porcentaje: 0.6, juzgadas: 20 }] }));
    expect(v.nivel).toBe("comprobado-verde-flojo");
    expect(cumple(v, "b")).toBe(false);
    expect(v.razones.find((r) => r.criterio === "b")!.texto).toContain("dentro de muestra no");
  });

  it("si no se pudo medir fuera de muestra, (b) queda sin dato aunque dentro de muestra sea 100 %: no se da por comprobado", () => {
    const v = decidirVeredicto(con({ fueraDeMuestra: null }));
    expect(v.nivel).toBe("comprobado-verde-flojo");
    expect(cumple(v, "b")).toBeNull();
    expect(v.razones.find((r) => r.criterio === "b")!.texto).toContain("no basta");
  });

  it("un lector de la misma casa que el autor rebaja el título (sigue siendo «con fuerza», pero lo dice)", () => {
    const v = decidirVeredicto(con({ lector: { ejecutado: true, objecionesSinContestar: 0, mismaCasa: true } }));
    expect(v).toMatchObject({ nivel: "comprobado-con-fuerza", titulo: "Comprobado con fuerza, lector de la misma casa" });
    expect(v.razones.find((r) => r.criterio === "c")!.texto).toContain("misma casa");
    expect(decidirVeredicto(con({ lector: { ejecutado: true, objecionesSinContestar: 0, mismaCasa: false } })).titulo).toBe("Comprobado con fuerza");
  });

  it("las pruebas que la comprobación deja fuera se dicen en (a)", () => {
    const v = decidirVeredicto(con({ pruebas: { veredicto: "comprobado", resumen: "pasó 1", excluidas: ["pruebas/a.test.ts", "pruebas/b.test.ts"] } }));
    expect(v.razones.find((r) => r.criterio === "a")!.texto).toContain("deja fuera 2 archivos de prueba");
    expect(v.razones.find((r) => r.criterio === "a")!.texto).toContain("pruebas/a.test.ts");
  });

  it("(d) dice «tu carpeta» y, si cambió, que Esme no escribe en ella; las cachés ajenas se dicen aparte y no tumban", () => {
    const mal = decidirVeredicto(con({ carpetaIntacta: false }));
    expect(mal.razones.find((r) => r.criterio === "d")!.texto).toContain("Esme no escribe en ella");
    const cache = decidirVeredicto(con({ cachesAjenas: ["node_modules/.vite-temp/x.mjs"] }));
    expect(cache.nivel).toBe("comprobado-con-fuerza");
    expect(cache.razones.find((r) => r.criterio === "d")!.texto).toContain("node_modules/.vite-temp/x.mjs");
  });

  it("objeciones del lector sin contestar: verde flojo aunque la fuerza llegue", () => {
    const v = decidirVeredicto(con({ lector: { ejecutado: true, objecionesSinContestar: 2 } }));
    expect(v.nivel).toBe("comprobado-verde-flojo");
    expect(cumple(v, "b")).toBe(true);
    expect(cumple(v, "c")).toBe(false);
  });

  it("si no hubo lector, la condición (c) queda sin dato y no se da por cumplida", () => {
    const v = decidirVeredicto(con({ lector: { ejecutado: false, objecionesSinContestar: 0 } }));
    expect(v.nivel).toBe("comprobado-verde-flojo");
    expect(cumple(v, "c")).toBeNull();
  });

  it("las pruebas no pasan: No pasó, sea cual sea lo demás", () => {
    expect(decidirVeredicto(con({ pruebas: { veredicto: "no-paso", resumen: "falla 1" } }))).toMatchObject({ nivel: "no-paso", titulo: "No pasó" });
  });

  it("sin nada con qué comprobar no se dice «comprobado»", () => {
    const v = decidirVeredicto(con({ pruebas: { veredicto: "sin-comprobar", resumen: "no hay órdenes" } }));
    expect(v.nivel).toBe("no-paso");
    expect(v.razones.find((r) => r.criterio === "a")?.cumple).toBeNull();
  });

  it("una marca del motor tolerada se dice en la propia razón, no se esconde, y no impide «con fuerza»", () => {
    const v = decidirVeredicto(con({ marcasDelMotor: [".claude/.cc-writes"] }));
    expect(v.nivel).toBe("comprobado-con-fuerza");
    expect(v.razones.find((r) => r.criterio === "d")!.texto).toContain(".claude/.cc-writes");
    expect(v.razones.find((r) => r.criterio === "d")!.texto).toMatch(/aislamiento de Claude Code/);
  });

  it("si algo de fuera de la copia cambió, No pasó", () => {
    expect(decidirVeredicto(con({ carpetaIntacta: false })).nivel).toBe("no-paso");
  });

  it("la regla está escrita y nombra los tres niveles y las cuatro condiciones", () => {
    for (const x of ["Comprobado con fuerza", "Comprobado, verde flojo", "No pasó"]) expect(REGLA_VEREDICTO.niveles.map((n) => n.titulo)).toContain(x);
    expect(REGLA_VEREDICTO.condiciones.map((c) => c.id)).toEqual(["a", "b", "c", "d"]);
  });
});

describe("el coste a precio de lista", () => {
  const uso = { entrada: 1_000_000, salida: 100_000, cacheLeida: 2_000_000, cacheEscrita: 0 };
  it("suma entrada, salida y caché con su precio por millón", () => {
    const c = costeALista("claude-code/haiku", uso);
    expect(c).toBeCloseTo(1 + 0.5 + 0.2, 10);
  });
  it("los gratis y los de ensayo valen cero de verdad", () => {
    expect(costeALista("openrouter/google/gemma-4-31b-it:free", uso)).toBe(0);
    expect(costeALista("falso:aprende", uso)).toBe(0);
  });
  it("un modelo que no está en la tabla da «sin dato» con el motivo y la fecha de la tabla, no cero", () => {
    const c = costeALista("deepseek/deepseek-chat", uso);
    expect(esSinDato(c)).toBe(true);
    expect(JSON.stringify(c)).toContain(FECHA_TABLA_PRECIOS);
  });
});
