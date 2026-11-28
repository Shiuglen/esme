// Una prueba que MATA a su propio proceso (una señal, un `process.kill`) no atrapa nada ni deja un verde: el informe de vitest dice «sin fallos»
// pero vitest termina mal. Antes se leía como «paso» (rotura viva) o como fallo atrapado; ahora no se puede juzgar, y se dice.
import { describe, expect, it } from "vitest";
import { medirFuerza } from "../src/fuerza/index.js";
import { carpetaDePrueba, proyectoVitest } from "./ayudas/fuerza.js";

describe("el proceso de pruebas que muere", () => {
  it("no es un verde ni una rotura atrapada: la base no se puede medir y el motivo dice que el proceso murió", async () => {
    const mata = [
      "import { expect, it } from \"vitest\";",
      "import { dentro } from \"../src/limites.js\";",
      "it(\"se mata\", () => { expect(dentro(5, 1, 10)).toBe(true); process.kill(process.pid, \"SIGKILL\"); });",
      "",
    ].join("\n");
    const real = await proyectoVitest({ "pruebas/limites.test.ts": mata });
    const raiz = await carpetaDePrueba("raiz-");
    const m = await medirFuerza({ carpeta: real, archivos: ["src/limites.ts"], raizTemporal: raiz, paralelo: 1, tope: 4, plazoMs: 120_000, aislamiento: false });
    expect(m.base.paso).toBe(false);
    expect(m.archivos[0]).toMatchObject({ estado: "no-medido", atrapadas: 0, juzgadas: 0 });
    expect(m.archivos[0]!.detalleMotivo ?? "").toContain("el proceso de pruebas murió");
  }, 240_000);
});
