import { describe, expect, it } from "vitest";
import { cn } from "@/ui/base";
import { nombreModelo, otraIA, proveedorDe } from "../nucleo/proveedores";

describe("la fusión de clases conoce nuestros colores", () => {
  it("un color nuestro y un tamaño de letra conviven (antes se perdía uno y el texto quedaba invisible)", () => {
    expect(cn("text-base", "bg-tinta text-suelo")).toBe("text-base bg-tinta text-suelo");
    expect(cn("text-tinta-2", "text-suelo")).toBe("text-suelo");
    expect(cn("text-sm", "text-base")).toBe("text-base");
  });
});


describe("a quién pasa un encargo «que lo intente otra»", () => {
  const m = (id: string, comprobadas = 0, noPasaron = 0) => ({ id, estadistica: { tareas: comprobadas + noPasaron, comprobadas, noPasaron, acierto: null, costeMedio: null } });
  const lista = [m("falso"), m("falso:nota"), m("openrouter/a:free"), m("openrouter/b:free", 1), m("openrouter/c:free", 3, 9)];
  it("si falló una IA de verdad, nunca pasa a una de ensayo: va a la real que más veces llegó a comprobado", () => {
    expect(otraIA(lista, "openrouter/a:free")).toBe("openrouter/c:free");
    expect(otraIA(lista, "openrouter/c:free")).toBe("openrouter/b:free");
  });
  it("sin historial, la siguiente real de la lista; sin otra real, ninguna", () => {
    expect(otraIA([m("falso"), m("x/a"), m("x/b")], "x/a")).toBe("x/b");
    expect(otraIA([m("falso"), m("x/a")], "x/a")).toBeUndefined();
  });
  it("entre IAs de ensayo, la siguiente de ensayo", () => {
    expect(otraIA(lista, "falso")).toBe("falso:nota");
  });
});

describe("Claude por su programa oficial", () => {
  it("se nombra como lo conoce la gente y lleva el logo de Claude", () => {
    expect(nombreModelo("claude-code/haiku")).toBe("Claude Haiku");
    expect(nombreModelo("claude-code/sonnet")).toBe("Claude Sonnet");
    expect(proveedorDe("claude-code/haiku", "claude-code")?.nombre).toBe("Claude");
  });
});
