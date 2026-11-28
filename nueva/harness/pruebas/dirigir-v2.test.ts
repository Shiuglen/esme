// Pruebas de las mejoras v2 de «dirigir»:
//  1) Corredor vitest en dos niveles (encontrarPruebasDirectas) para matar mutantes ~20x más rápido sin perder cobertura.
//  2) Lector cruzado de otra casa por OpenCode gratis (sin clave externa, coste 0, aislamiento estricto de modelos de ensayo).
//  3) Verificación determinista de citas (patrón BriefCheck, 0 tokens): filtra archivos inexistentes, líneas fuera de rango y path traversal.
//  4) Exportación a estándares abiertos: SARIF 2.1.0 e in-toto Statement v1.
import path from "node:path";
import { describe, expect, it } from "vitest";
import { archivosEnDiff, verificarCitasObjeciones } from "../src/dirigir/citas.js";
import { reciboAInToto, reciboASarif } from "../src/dirigir/estandares.js";
import { costeALista } from "../src/dirigir/precios.js";
import { repartirIA, repartirLector, type OpcionIA } from "../src/dirigir/reparto.js";
import { casaDe } from "../src/dirigir/tipos.js";
import { encargoReforzar } from "../src/dirigir/mensajes.js";
import { HERRAMIENTAS_DE_TRABAJO } from "../src/motores/claude-code/argumentos.js";
import { encontrarPruebasDirectas } from "../src/fuerza/corredores.js";
import { carpetaDePrueba } from "./ayudas/fuerza.js";
import { reciboDeEjemplo } from "./ayudas/recibo-ejemplo.js";
import { escribirTodo } from "./ayudas/temporales.js";

describe("v2: descubrimiento de pruebas directas (dos niveles)", () => {
  it("encuentra solo las pruebas que importan directamente el módulo objetivo, ignorando transitivas y node_modules", async () => {
    const dir = await carpetaDePrueba("directas-");
    await escribirTodo(dir, {
      "src/core/calc.ts": "export const doble = (x: number) => x * 2;\n",
      "src/core/wrap.ts": "import { doble } from './calc.js';\nexport const cuadruple = (x: number) => doble(doble(x));\n",
      "pruebas/calc.test.ts": "import { doble } from '../src/core/calc.js';\nexport const x = doble(2);\n",
      "pruebas/calc-extra.spec.ts": "const mod = await import('../src/core/calc.ts');\nexport const y = mod;\n",
      "pruebas/wrap.test.ts": "import { cuadruple } from '../src/core/wrap.js';\nexport const z = cuadruple(2);\n",
      "node_modules/pkg/fake.test.ts": "import { doble } from '../../src/core/calc.js';\n",
    });
    const directas = await encontrarPruebasDirectas(dir, "src/core/calc.ts");
    expect(directas).toEqual(["pruebas/calc-extra.spec.ts", "pruebas/calc.test.ts"]);
  });

  it("resuelve importaciones a index de carpeta y devuelve vacío si no hay importadores directos", async () => {
    const dir = await carpetaDePrueba("directas-idx-");
    await escribirTodo(dir, {
      "src/mod/index.ts": "export const a = 1;\n",
      "src/solo.ts": "export const b = 2;\n",
      "pruebas/mod.test.ts": "import { a } from '../src/mod';\nexport const x = a;\n",
    });
    expect(await encontrarPruebasDirectas(dir, "src/mod/index.ts")).toEqual(["pruebas/mod.test.ts"]);
    expect(await encontrarPruebasDirectas(dir, "src/solo.ts")).toEqual([]);
  });
});

describe("v2: lector cruzado de otra casa por OpenCode gratis", () => {
  const claude: OpcionIA[] = ["haiku", "sonnet", "opus"].map((m) => ({ id: `claude-code/${m}` }));
  const opencodeGratis: OpcionIA[] = [
    { id: "opencode-cli/opencode/mimo-v2.6-flash-free" },
    { id: "opencode-cli/opencode/deepseek-v4.1-flash-free" },
    { id: "opencode-cli/opencode/nemotron-3.5-super-vl-free" },
    { id: "opencode-cli/opencode/beam-free" },
  ];

  it("casaDe y precios reconocen opencode-cli como casa propia y gratis (coste 0)", () => {
    expect(casaDe("opencode-cli/opencode/deepseek-v4.1-flash-free")).toBe("opencode");
    expect(costeALista("opencode-cli/opencode/deepseek-v4.1-flash-free", { entrada: 1000, salida: 500, cacheLeida: 0, cacheEscrita: 0 })).toBe(0);
  });

  it("repartirLector pone a OpenCode gratis (DeepSeek primero) como lector de OTRA casa antes que Claude, sin requerir clave de OpenRouter", () => {
    const r = repartirLector({ autor: "claude-code/haiku", disponibles: [...claude, ...opencodeGratis], hayClaveOpenRouter: false });
    expect(r.candidatos[0]).toMatchObject({ id: "opencode-cli/opencode/deepseek-v4.1-flash-free", casa: "opencode", mismaCasa: false });
    expect(r.candidatos.filter((c) => c.casa === "opencode").map((c) => c.id)).toEqual([
      "opencode-cli/opencode/deepseek-v4.1-flash-free",
      "opencode-cli/opencode/beam-free",
      "opencode-cli/opencode/mimo-v2.6-flash-free",
    ]);
    expect(r.descartados.some((d) => d.id === "opencode-cli/opencode/nemotron-3.5-super-vl-free")).toBe(true);
    // Claude sigue al final como respaldo de misma casa
    expect(r.candidatos.at(-1)).toMatchObject({ id: "claude-code/opus", casa: "anthropic", mismaCasa: true });
  });

  it("repartirIA agrupa OpenCode gratis aparte y nunca los mete en Modelos de pago", () => {
    const r = repartirIA({ clase: "reforzar", disponibles: [...claude, ...opencodeGratis], modelo: "auto" });
    expect(r.elegida).toBe("claude-code/haiku");
    const oc = r.descartadas.find((d) => d.id.startsWith("OpenCode gratis"));
    expect(oc?.ids).toHaveLength(4);
    expect(r.descartadas.some((d) => d.id.startsWith("Modelos de pago"))).toBe(false);
  });

  it("un autor de ensayo (falso) solo acepta lectores de ensayo, nunca dispara OpenCode ni Claude", () => {
    const r = repartirLector({ autor: "falso:nota", disponibles: [{ id: "falso:nota" }, { id: "falso:lector" }, ...claude, ...opencodeGratis], hayClaveOpenRouter: true });
    expect(r.candidatos).toEqual([{ id: "falso:lector", casa: "falso", mismaCasa: true, motivo: "modelo de ensayo" }]);
  });
});

describe("v2: verificación determinista de citas (patrón BriefCheck)", () => {
  it("conserva citas válidas (marcando si están en el diff) y descarta archivos inventados, líneas fuera de rango y path traversal", async () => {
    const dir = await carpetaDePrueba("citas-");
    await escribirTodo(dir, {
      "src/a.ts": "line1\nline2\nline3\n",
      "pruebas/a.test.ts": "test1\ntest2\n",
    });
    const diff = [
      "diff --git a/pruebas/a.test.ts b/pruebas/a.test.ts",
      "--- a/pruebas/a.test.ts",
      "+++ b/pruebas/a.test.ts",
      "@@ -1 +1,2 @@",
      "+test2",
    ].join("\n");
    expect([...archivosEnDiff(diff)]).toEqual(["pruebas/a.test.ts"]);

    const r = await verificarCitasObjeciones({
      carpeta: dir,
      diff,
      objeciones: [
        { archivo: "pruebas/a.test.ts", linea: 2, texto: "cita real en diff" },
        { archivo: "src/a.ts", linea: 3, texto: "cita real en carpeta" },
        { archivo: "src/a.ts", linea: 99, texto: "línea alucinada" },
        { archivo: "src/fantasma.ts", linea: 1, texto: "archivo inventado" },
        { archivo: "../etc/passwd", linea: 1, texto: "traversal" },
      ],
    });
    expect(r.validas.map((x) => x.texto)).toEqual(["cita real en diff", "cita real en carpeta"]);
    expect(r.descartadas.map((x) => x.estado)).toEqual(["linea-fuera-de-rango", "archivo-inexistente", "archivo-inexistente"]);
    expect(r.detalle[0]?.estado).toBe("verificada-en-diff");
    expect(r.detalle[1]?.estado).toBe("verificada-en-carpeta");
  });
});

describe("v2: exportación a estándares abiertos (SARIF 2.1.0 e in-toto Statement v1)", () => {
  it("genera SARIF 2.1.0 válido con objeciones, roturas fuera de muestra vivas y guardas", () => {
    const rec = reciboDeEjemplo();
    const sarif = reciboASarif(rec);
    expect(sarif.version).toBe("2.1.0");
    expect(sarif.$schema).toContain("sarif-2.1.0");
    const run = sarif.runs[0];
    expect(run.tool.driver.name).toBe("Esme Dirigir");
    expect(run.properties["reciboSha256"]).toBe(rec.huella.valor);
    expect(run.properties["diffSha256"]).toBe(rec.cambio.huellaDiff);
    const rules = run.results.map((r) => r.ruleId);
    expect(rules).toContain("esme/lector/objecion");
    expect(rules).toContain("esme/fuerza/rotura-viva-fuera-de-muestra");
    expect(rules).toContain("esme/guardas/violacion");
    expect(run.results.every((r) => r.locations[0]!.physicalLocation.region.startLine >= 1)).toBe(true);
  });

  it("genera in-toto Statement v1 ligando sha256 de cambio.diff con reparto, fuerza fuera de muestra y veredicto", () => {
    const rec = reciboDeEjemplo();
    const stmt = reciboAInToto(rec);
    expect(stmt._type).toBe("https://in-toto.io/Statement/v1");
    expect(stmt.subject).toEqual([{ name: "cambio.diff", digest: { sha256: rec.cambio.huellaDiff } }]);
    expect(stmt.predicateType).toBe("https://esme.dev/attestations/dirigir/v2");
    expect(stmt.predicate.reciboSha256).toBe(rec.huella.valor);
    expect(stmt.predicate.reparto.elegida).toBe("claude-code/haiku");
    expect(stmt.predicate.reparto.descartadas.length).toBeGreaterThan(0);
    expect(stmt.predicate.veredicto.nivel).toBe(rec.veredicto.nivel);
  });
});

describe("v2: anti-sobreajuste y herramientas nativas de lectura (Glob/Grep)", () => {
  it("HERRAMIENTAS_DE_TRABAJO incluye Glob y Grep para que Claude no dependa de Bash para buscar código", () => {
    expect(HERRAMIENTAS_DE_TRABAJO).toContain("Glob");
    expect(HERRAMIENTAS_DE_TRABAJO).toContain("Grep");
  });

  it("encargoReforzar pide contratos completos del módulo ANTES de cerrar las roturas de la muestra", () => {
    const t = encargoReforzar({ objetivo: "Sube la fuerza", archivos: ["src/a.ts"], vivas: [], liston: 0.8, porcentaje: 0.5 });
    expect(t).toMatch(/Contratos completos del módulo/);
    expect(t).toMatch(/Cierre de huecos/);
    expect(t.indexOf("Contratos completos")).toBeLessThan(t.indexOf("Cierre de huecos"));
  });
});
void path;
