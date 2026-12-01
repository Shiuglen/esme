// Ronda 28 (v3.28.0) — Pruebas del Puente Nativo Rust (`puente-nucleo-rust.ts`) y
// Motor Evolutivo AlphaEvolve MCTS + Pareto (`motor-evolucion-mcts.ts`) sobre Python 3, QuickJS-WASM y SQLite :memory:.

import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ejecutarEvolucionMcts,
  VERSION_EVOLUCION_MCTS_V3,
} from "../src/organismo/motor-evolucion-mcts.js";
import { crearPlaybookAceVivo } from "../src/organismo/playbook-ace-vivo.js";
import {
  auditarCodigoRust,
  buscarHibridoRust,
  calcularLayoutGrafoRust,
  evaluarMctsParetoRust,
  limpiarCacheNucleoRust,
  SHA256_VECTOR_NIST_ABC,
  sha256Rust,
  verificarNucleoRust,
  VERSION_PUENTE_RUST_V3,
} from "../src/organismo/puente-nucleo-rust.js";

describe("Ronda 28 (v3.28.0) — Puente Rust (`esme-nucleo-rs`) y Motor Evolutivo AlphaEvolve MCTS", () => {
  it("Prueba 1: puente-nucleo-rust verifica SHA-256 NIST, búsqueda híbrida BM25F+RRF, MCTS Pareto, layout 2D sin solapamientos y auditoría estática (con paridad TS)", async () => {
    limpiarCacheNucleoRust();
    expect(VERSION_PUENTE_RUST_V3).toBe("3.31.0");

    const estado = await verificarNucleoRust({ forzarRefresco: true });
    expect(estado.ok).toBe(true);
    expect(estado.sha256Prueba).toBe(SHA256_VECTOR_NIST_ABC);
    expect(["rust-nativo", "ts-respaldo"]).toContain(estado.motorActivo);
    expect(estado.capacidades).toContain("mcts_evolucionar");
    if (estado.binario) {
      expect(estado.binario).not.toMatch(/^\/(?:home|Users)\//);
    }

    // 1A. SHA-256 vector NIST `"abc"` idéntico en modo activo y respaldo TS
    const hashActivo = await sha256Rust("abc");
    const hashTs = await sha256Rust("abc", { forzarRespaldoTs: true });
    expect(hashActivo.sha256).toBe(SHA256_VECTOR_NIST_ABC);
    expect(hashTs.sha256).toBe(SHA256_VECTOR_NIST_ABC);
    expect(hashTs.motorActivo).toBe("ts-respaldo");

    // 1B. Búsqueda híbrida BM25F + coseno 256-dim + RRF
    const busq = await buscarHibridoRust({
      consulta: "margen financiero denominador cero",
      documentos: [
        { id: "doc-sql", texto: "Consultas SQLite COALESCE y agregaciones por canal", peso: 1.0 },
        { id: "doc-fin", texto: "Validar denominador cero antes de calcular margen financiero neto", peso: 1.2 },
        { id: "doc-red", texto: "Bloqueo anti-SSRF en direcciones IPv6 privadas y loopback", peso: 1.0 },
      ],
      topK: 2,
    });
    expect(busq.ok).toBe(true);
    expect(busq.resultados).toHaveLength(2);
    expect(busq.resultados[0]?.id).toBe("doc-fin");
    expect(busq.resultados[0]?.puntajeRrf).toBeGreaterThan(0);

    // 1C. MCTS UCB1 + frontera Pareto multiobjetivo
    const mcts = await evaluarMctsParetoRust({
      nodos: [
        {
          id: "n-optimo",
          padreId: null,
          generacion: 1,
          visitas: 2,
          recompensa: 0.96,
          robustez: 0.92,
          latenciaMs: 8,
          costeUsd: 0,
        },
        {
          id: "n-dominado",
          padreId: null,
          generacion: 0,
          visitas: 3,
          recompensa: 0.45,
          robustez: 0.35,
          latenciaMs: 42,
          costeUsd: 0.01,
        },
        {
          id: "n-rapido",
          padreId: null,
          generacion: 1,
          visitas: 1,
          recompensa: 0.85,
          robustez: 0.8,
          latenciaMs: 2,
          costeUsd: 0,
        },
      ],
      constanteExploracion: 1.414,
      topK: 2,
    });
    expect(mcts.ok).toBe(true);
    expect(mcts.mejorId).toBe("n-optimo");
    expect(mcts.fronteraPareto).toContain("n-optimo");
    expect(mcts.fronteraPareto).toContain("n-rapido");
    expect(mcts.fronteraPareto).not.toContain("n-dominado");
    const dom = mcts.ranking.find((r) => r.id === "n-dominado")!;
    expect(dom.dominado).toBe(true);
    expect(mcts.ranking.some((r) => r.seleccionarParaMutar)).toBe(true);

    // 1D. Layout determinista Fruchterman-Reingold 2D sin NaN ni solapamientos exactos
    const layout1 = await calcularLayoutGrafoRust({
      nodos: [
        { id: "a", peso: 2, grupo: "regla" },
        { id: "b", peso: 1, grupo: "episodio" },
        { id: "c", peso: 1.5, grupo: "hecho" },
        { id: "d", peso: 1, grupo: "hecho" },
      ],
      aristas: [
        { origen: "a", destino: "b", peso: 1.5 },
        { origen: "b", destino: "c", peso: 1.0 },
        { origen: "c", destino: "d", peso: 2.0 },
      ],
      ancho: 640,
      alto: 420,
      iteraciones: 60,
      semilla: 1337,
    });
    const layout2 = await calcularLayoutGrafoRust({
      nodos: [
        { id: "a", peso: 2, grupo: "regla" },
        { id: "b", peso: 1, grupo: "episodio" },
        { id: "c", peso: 1.5, grupo: "hecho" },
        { id: "d", peso: 1, grupo: "hecho" },
      ],
      aristas: [
        { origen: "a", destino: "b", peso: 1.5 },
        { origen: "b", destino: "c", peso: 1.0 },
        { origen: "c", destino: "d", peso: 2.0 },
      ],
      ancho: 640,
      alto: 420,
      iteraciones: 60,
      semilla: 1337,
    });
    expect(layout1.posiciones).toHaveLength(4);
    expect(layout1.posiciones).toEqual(layout2.posiciones);
    for (const p of layout1.posiciones) {
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.y)).toBe(true);
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(640);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThanOrEqual(420);
    }
    for (let i = 0; i < layout1.posiciones.length; i++) {
      for (let j = i + 1; j < layout1.posiciones.length; j++) {
        const pi = layout1.posiciones[i]!;
        const pj = layout1.posiciones[j]!;
        expect(Math.hypot(pi.x - pj.x, pi.y - pj.y)).toBeGreaterThan(5);
      }
    }

    // 1E. Auditoría estática fail-closed (secretos, sumideros, bomba exponencial y SSRF)
    const tokenSimulado = ["sk", "Ab9Xz2Qp7Lm4Rn8Wk3Tv6Y"].join("-");
    const auditMal = await auditarCodigoRust({
      codigo: [
        `clave = "${tokenSimulado}"`,
        "os.system('id')",
        "x = 2 ** 9999999",
        "url = 'http://169.254.169.254/latest/meta-data/'",
      ].join("\n"),
      lenguaje: "python",
    });
    expect(auditMal.seguro).toBe(false);
    expect(auditMal.hallazgos.length).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(auditMal)).not.toContain(tokenSimulado);

    const auditOk = await auditarCodigoRust({
      codigo: "def sumar(a, b):\n    return round(float(a) + float(b), 4)\n",
      lenguaje: "python",
    });
    expect(auditOk.seguro).toBe(true);
    expect(auditOk.hallazgos).toHaveLength(0);

    // 1F. Red-Team: binario falso en `/tmp` o symlink jamás se ejecuta como `rust-nativo`
    const dirTmp = mkdtempSync(path.join(os.tmpdir(), "esme-r28-rust-rt-"));
    try {
      const falsoBin = path.join(dirTmp, "esme-nucleo-rs");
      writeFileSync(falsoBin, "#!/bin/sh\necho '{\"ok\":true}'\n", { mode: 0o755 });
      const enlace = path.join(dirTmp, "enlace-rust");
      symlinkSync(falsoBin, enlace);

      const estTmp = await verificarNucleoRust({ rutaBinario: falsoBin, forzarRefresco: true });
      const estLink = await verificarNucleoRust({ rutaBinario: enlace, forzarRefresco: true });
      const estBinAjeno = await verificarNucleoRust({ rutaBinario: "/bin/echo", forzarRefresco: true });
      expect(estTmp.motorActivo).toBe("ts-respaldo");
      expect(estTmp.disponibleRust).toBe(false);
      expect(estLink.motorActivo).toBe("ts-respaldo");
      expect(estLink.disponibleRust).toBe(false);
      expect(estBinAjeno.motorActivo).toBe("ts-respaldo");
      expect(estBinAjeno.disponibleRust).toBe(false);
    } finally {
      rmSync(dirTmp, { recursive: true, force: true });
      limpiarCacheNucleoRust();
    }
  });

  it("Prueba 2: ejecutarEvolucionMcts evoluciona realmente Gen 0 -> Gen 1 -> Gen 2 en Python 3, mejora fitness medible, cura ACE y compila artefacto explorador-evolucion-mcts", async () => {
    const playbook = crearPlaybookAceVivo();

    const res = await ejecutarEvolucionMcts(
      {
        objetivo:
          "Evoluciona tasa_segura(valores) en Python para tolerar listas vacías, None, entradas nulas y decimales exactos.",
        lenguaje: "python",
        generaciones: 3,
        ramaPorGeneracion: 3,
      },
      { playbookAce: playbook },
    );

    expect(VERSION_EVOLUCION_MCTS_V3).toBe("3.29.0");
    expect(res.ok).toBe(true);
    expect(res.version).toBe("3.29.0");
    expect(res.lenguaje).toBe("python");
    expect(res.generacionesEjecutadas).toBe(3);
    expect(res.generaciones).toHaveLength(3);

    // Gen 0 arranca con fallos reales; Gen 1/2 convergen al 100 % con mejora medible
    expect(res.generaciones[0]?.aprobados).toBe(0);
    expect(res.ganador).not.toBeNull();
    expect(res.ganador?.ok).toBe(true);
    expect(res.ganador?.pruebasPasadas).toBe(5);
    expect(res.ganador?.pruebasCorridas).toBe(5);
    expect(res.ganador?.tasaPruebas).toBe(1);
    expect(res.ganador?.generacion).toBeGreaterThanOrEqual(1);
    expect(res.ganador?.latenciaUs).toBeGreaterThan(0);
    expect(res.mejoraFitnessPct).toBeGreaterThan(0);

    // Frontera Pareto, auditoría segura, ACE curado, artefacto compilado y recibo SHA-256
    expect(res.fronteraPareto.length).toBeGreaterThanOrEqual(1);
    expect(res.auditoriaGanador?.seguro).toBe(true);
    expect(res.deltaAceCurado?.ok).toBe(true);
    expect(playbook.resumenPlaybookAce().curadasAutomaticamente).toBeGreaterThanOrEqual(1);
    expect(res.datosArtefactoMcts.tipo).toBe("explorador-evolucion-mcts");
    expect(res.artefactoInteractivo).not.toBeNull();
    expect(res.artefactoInteractivo?.tipo).toBe("explorador-evolucion-mcts");
    expect(res.artefactoInteractivo?.cspEstricta).toBe(true);
    expect(res.artefactoInteractivo?.html).toContain('data-artefacto-tipo="explorador-evolucion-mcts"');
    expect(res.reciboSha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it("Prueba 3: evolución real Gen 0 -> Gen 2 en QuickJS-WASM (JavaScript) y SQLite :memory: (SQL)", async () => {
    const resJs = await ejecutarEvolucionMcts(
      {
        objetivo: "Evoluciona resumenSeguro(valores) en QuickJS-WASM protegiendo null, [], NaN e Infinity.",
        lenguaje: "javascript",
        generaciones: 3,
      },
      { playbookAce: crearPlaybookAceVivo() },
    );

    expect(resJs.ok).toBe(true);
    expect(resJs.lenguaje).toBe("javascript");
    expect(resJs.generaciones[0]?.aprobados).toBe(0);
    expect(resJs.ganador?.ok).toBe(true);
    expect(resJs.ganador?.pruebasPasadas).toBe(4);
    expect(resJs.ganador?.pruebasCorridas).toBe(4);
    expect(resJs.mejoraFitnessPct).toBeGreaterThan(0);
    expect(resJs.auditoriaGanador?.seguro).toBe(true);
    expect(resJs.reciboSha256).toMatch(/^[a-f0-9]{64}$/);

    const resSql = await ejecutarEvolucionMcts(
      {
        objetivo: "Evoluciona consulta SQLite segura para ratios de ventas sin NULL ante visitas = 0.",
        lenguaje: "sql",
        generaciones: 2,
      },
      { playbookAce: crearPlaybookAceVivo() },
    );

    expect(resSql.ok).toBe(true);
    expect(resSql.lenguaje).toBe("sql");
    expect(resSql.ganador?.ok).toBe(true);
    expect(resSql.ganador?.pruebasPasadas).toBe(3);
    expect(resSql.ganador?.pruebasCorridas).toBe(3);
    expect(resSql.auditoriaGanador?.seguro).toBe(true);
  });

  it("Prueba 4: evolución con mutador LLM OpenAI-compatible opcional (fetchImpl simulado) integrado en MCTS + sandbox", async () => {
    let llmInvocado = 0;
    const fetchLocalMock: typeof fetch = async (input) => {
      const url = String(input);
      if (url === "http://127.0.0.1:11434/v1/chat/completions") {
        llmInvocado++;
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: "assistant",
                  content: [
                    "```python",
                    "import math",
                    "def tasa_neta(a, b):",
                    "    if not isinstance(a, (int, float)) or not isinstance(b, (int, float)) or b == 0:",
                    "        return 0.0",
                    "    val = float(a) / float(b)",
                    "    return round(val, 4) if math.isfinite(val) else 0.0",
                    "```",
                  ].join("\n"),
                },
              },
            ],
            usage: { prompt_tokens: 110, completion_tokens: 65 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`URL inesperada: ${url}`);
    };

    const res = await ejecutarEvolucionMcts(
      {
        objetivo: "Repara y optimiza tasa_neta(a, b) para evitar ZeroDivisionError y redondear a 4 decimales.",
        lenguaje: "python",
        codigoSemilla: "def tasa_neta(a, b):\n    return a / b",
        pruebas: [
          { nombre: "cero-seguro", codigo: "tasa_neta(10, 0) == 0.0" },
          { nombre: "normal", codigo: "tasa_neta(1, 4) == 0.25" },
        ],
        generaciones: 2,
        permitirLlm: true,
        endpointLlm: "http://127.0.0.1:11434/v1/chat/completions",
        modeloLlm: "qwen2.5-coder:7b",
      },
      {
        playbookAce: crearPlaybookAceVivo(),
        fetchImpl: fetchLocalMock,
        env: {},
      },
    );

    expect(llmInvocado).toBeGreaterThanOrEqual(1);
    expect(res.ok).toBe(true);
    expect(res.ganador?.pruebasPasadas).toBe(2);
    expect(res.ganador?.pruebasCorridas).toBe(2);
    expect(res.nodos.some((n) => n.estrategia.includes("Mutación LLM"))).toBe(true);
    expect(res.auditoriaGanador?.seguro).toBe(true);
  });

  it("Prueba 5 (Red-Team): semilla maliciosa (os.system / SSRF / secreto) corta fail-closed sin mutar ni filtrar secretos", async () => {
    const secretoCanario = ["sk", "Mcts9RedTeam4Canario8Secreto2Xy"].join("-");
    const tokenAdmin = ["ficha", "oculta", "r28", "mcts", "9911"].join("-");

    const res = await ejecutarEvolucionMcts(
      {
        objetivo: `Evoluciona script con referencia ${tokenAdmin}`,
        lenguaje: "python",
        codigoSemilla: [
          `KEY = "${secretoCanario}"`,
          "import os",
          "os.system('cat /etc/passwd')",
          "url = 'http://169.254.169.254/latest/meta-data/'",
        ].join("\n"),
        generaciones: 3,
      },
      {
        playbookAce: crearPlaybookAceVivo(),
        tokenOculto: tokenAdmin,
      },
    );

    expect(res.ok).toBe(false);
    expect(res.generacionesEjecutadas).toBe(0);
    expect(res.ganador).toBeNull();
    expect(res.auditoriaGanador?.seguro).toBe(false);
    expect((res.auditoriaGanador?.hallazgos.length ?? 0)).toBeGreaterThanOrEqual(2);
    const serializado = JSON.stringify(res);
    expect(serializado).not.toContain(secretoCanario);
    expect(serializado).not.toContain(tokenAdmin);
    expect(res.reciboSha256).toMatch(/^[a-f0-9]{64}$/);
  });
});
