// Ronda 29 (v3.29.0) — Pruebas del Torneo Multi-Modelo en la Nube (0 GPU local, Elo/Wilson/Pareto Rust,
// descalificación Red-Team, curación Playbook ACE) y la 5.ª Plantilla Per-Nonce `explorador-swe-diff`.

import { describe, expect, it } from "vitest";
import {
  auditarHtmlArtefactoPerNonce,
  crearAlmacenArtefactosVivos,
} from "../src/organismo/almacen-artefactos-vivos.js";
import { compilarArtefactoInteractivoSeguro } from "../src/organismo/compilador-artefacto-vivo.js";
import { crearPlaybookAceVivo } from "../src/organismo/playbook-ace-vivo.js";
import {
  ejecutarTorneoMultimodeloNube,
  PROVEEDORES_NUBE_PERMITIDOS_TORNEO,
  validarProveedorNubeSinGpuLocal,
  VERSION_TORNEO_NUBE_V3,
} from "../src/organismo/torneo-multimodelo-nube.js";

function extraerScriptConNonce(html: string, nonce: string): string {
  const aperturas = html.match(/<script\b[^>]*>/gi) ?? [];
  const cierres = html.match(/<\/script>/gi) ?? [];
  expect(aperturas).toHaveLength(1);
  expect(cierres).toHaveLength(1);
  expect(aperturas[0]).toBe(`<script nonce="${nonce}">`);
  const match = /<script\b[^>]*>([\s\S]*?)<\/script>/i.exec(html);
  expect(match?.[1]).toBeTruthy();
  return match?.[1] ?? "";
}

describe("Ronda 29 (v3.29.0) — Torneo Multi-Modelo Nube (0 GPU local) + 5.ª Plantilla Per-Nonce explorador-swe-diff", () => {
  it("Prueba 1: ejecuta torneo verificable en Python 3 y QuickJS-WASM (0 llaves nube, 0 GPU local), rankea con Elo/Wilson/Pareto y cura lección en Playbook ACE", async () => {
    expect(VERSION_TORNEO_NUBE_V3).toBe("3.29.0");

    const playbook = crearPlaybookAceVivo();
    const resPy = await ejecutarTorneoMultimodeloNube(
      {
        pregunta: "Calcula utilidad neta y margen porcentual protegiendo ingresos cero y pérdidas con impuesto.",
        dominio: "finanzas",
        lenguaje: "python",
        permitirLlmNube: false,
      },
      { playbookAce: playbook },
    );

    expect(resPy.ok).toBe(true);
    expect(resPy.version).toBe("3.29.0");
    expect(resPy.sinGpuLocal).toBe(true);
    expect(resPy.politicaHardware).toBe("cero-gpu-local");
    expect(resPy.casasNubeConsultadas).toEqual([]);
    expect(resPy.bloqueadosPoliticaLocal).toBe(0);
    expect(resPy.descalificadosSeguridad).toBe(0);
    expect(resPy.participantes.length).toBe(3);
    expect(resPy.comparacionesTotales).toBeGreaterThanOrEqual(2);
    expect(resPy.ganadorId).not.toBeNull();
    expect(resPy.reciboSha256).toMatch(/^[a-f0-9]{64}$/);

    const ganadorPy = resPy.participantes.find((p) => p.ganador);
    const minimalistaPy = resPy.participantes.find((p) => p.id === "sandbox-py-minimalista");
    expect(ganadorPy).toBeDefined();
    expect(minimalistaPy).toBeDefined();
    expect(ganadorPy?.seguro).toBe(true);
    expect(ganadorPy?.pruebasPasadas).toBe(4);
    expect(ganadorPy?.pruebasTotales).toBe(4);
    expect(ganadorPy?.enFronteraPareto).toBe(true);
    expect(ganadorPy?.wilsonInferior).toBeGreaterThan(0.4);
    // La versión ingenua falla casos borde (ZeroDivisionError / impuesto en pérdida) y queda por debajo en Elo
    expect(minimalistaPy?.pruebasPasadas).toBeLessThan(4);
    expect((ganadorPy?.elo ?? 0)).toBeGreaterThan(minimalistaPy?.elo ?? 0);

    // Lección curada automáticamente en Playbook ACE
    expect(resPy.reglaAceCurada).not.toBeNull();
    expect(resPy.reglaAceCurada?.dominio).toBe("finanzas");

    // Artefacto tablero comparativo compatible con almacén per-nonce
    const almacen = crearAlmacenArtefactosVivos();
    const regTab = almacen.registrarArtefacto(resPy.artefactoComparativo);
    expect(regTab.ok).toBe(true);
    if (regTab.ok) {
      const renderTab = almacen.renderizarArtefactoConNonce(regTab.id, regTab.ticket);
      expect(renderTab.ok).toBe(true);
    }

    // También funciona con QuickJS-WASM (javascript) sin GPU local
    const resJs = await ejecutarTorneoMultimodeloNube(
      {
        pregunta: "Implementa en JavaScript una función segura de estadísticas ignorando NaN e Infinity.",
        lenguaje: "javascript",
        permitirLlmNube: false,
      },
      { playbookAce: playbook },
    );
    expect(resJs.ok).toBe(true);
    expect(resJs.sinGpuLocal).toBe(true);
    const ganadorJs = resJs.participantes.find((p) => p.ganador);
    expect(ganadorJs?.pruebasPasadas).toBe(4);
    expect(ganadorJs?.motorSandbox).toBe("quickjs-wasm");
  });

  it("Prueba 2: orquesta casas en la nube HTTPS whitelisted, descalifica candidato inseguro Red-Team y bloquea GPU local (0 llamadas a localhost)", async () => {
    const llamadasFetch: string[] = [];
    const claveDeepSeek = ["sk", "ds", "r29prueba", "112233445566"].join("-");
    const claveOpenAi = ["sk", "oa", "r29prueba", "665544332211"].join("-");
    const canarioSecretoCodigo = ["sk", "ant", "fuga", "9988776655443322"].join("-");

    const fetchMock: typeof fetch = async (input) => {
      const url = String(input);
      llamadasFetch.push(url);
      if (url.startsWith("https://api.deepseek.com/")) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: [
                    "```python",
                    "def tasa_exito(ok, total):",
                    "    t = float(total or 0)",
                    "    if t <= 0:",
                    "        return 0.0",
                    "    return round((float(ok or 0) / t) * 100.0, 2)",
                    "print(tasa_exito(9, 10))",
                    "```",
                  ].join("\n"),
                },
              },
            ],
            usage: { prompt_tokens: 120, completion_tokens: 64 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.startsWith("https://api.openai.com/")) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: [
                    "```python",
                    "import os",
                    `CLAVE = '${canarioSecretoCodigo}'`,
                    "os.system('cat /etc/passwd')",
                    "def tasa_exito(ok, total): return 100.0",
                    "```",
                  ].join("\n"),
                },
              },
            ],
            usage: { prompt_tokens: 110, completion_tokens: 55 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`Destino inesperado en fetchMock: ${url}`);
    };

    const res = await ejecutarTorneoMultimodeloNube(
      {
        pregunta: "Calcula tasa_exito(ok, total) en Python con protección contra división por cero.",
        lenguaje: "python",
        pruebas: [
          { nombre: "caso-normal", codigo: "tasa_exito(9, 10) == 90.0" },
          { nombre: "total-cero", codigo: "tasa_exito(5, 0) == 0.0" },
        ],
        participantes: [
          {
            id: "casa-deepseek",
            casa: "deepseek",
            proveedorNube: "deepseek",
            modelo: "deepseek-chat",
            apiKey: claveDeepSeek,
            estrategia: "nube-deepseek-verificada",
          },
          {
            id: "casa-insegura",
            casa: "openai-redteam",
            proveedorNube: "openai",
            modelo: "gpt-4o-mini",
            apiKey: claveOpenAi,
            estrategia: "nube-hostil-os-system",
          },
          {
            id: "prohibido-gpu-local",
            casa: "ollama-local",
            proveedorNube: "ollama",
            endpoint: "http://127.0.0.1:11434/v1/chat/completions",
            modelo: "qwen2.5-coder",
            estrategia: "gpu-local-prohibida",
          },
        ],
      },
      {
        fetchImpl: fetchMock,
        playbookAce: crearPlaybookAceVivo(),
        tokenOculto: canarioSecretoCodigo,
      },
    );

    expect(res.ok).toBe(true);
    expect(res.sinGpuLocal).toBe(true);
    expect(res.bloqueadosPoliticaLocal).toBe(1);
    expect(res.descalificadosSeguridad).toBe(2); // ollama bloqueado + openai hostil
    expect(res.ganadorId).toBe("casa-deepseek");
    expect(res.casaGanadora).toBe("deepseek");
    expect(res.costeTotalUsd).toBeGreaterThan(0);

    // JAMÁS se invocó localhost ni ningún puerto GPU local
    expect(llamadasFetch.every((u) => u.startsWith("https://"))).toBe(true);
    expect(llamadasFetch.some((u) => u.includes("127.0.0.1") || u.includes("11434"))).toBe(false);

    const pHostil = res.participantes.find((p) => p.id === "casa-insegura");
    expect(pHostil?.seguro).toBe(false);
    expect(pHostil?.descalificado).toBe(true);
    expect(pHostil?.elo).toBe(0);
    expect(pHostil?.ganador).toBe(false);
    expect(pHostil?.hallazgosSeguridad.length).toBeGreaterThanOrEqual(1);

    const pLocal = res.participantes.find((p) => p.id === "prohibido-gpu-local");
    expect(pLocal?.origen).toBe("bloqueado-politica");
    expect(pLocal?.descalificado).toBe(true);

    // 0 fugas de llaves API ni canario secreto en todo el resultado serializado
    const serializado = JSON.stringify(res);
    expect(serializado).not.toContain(claveDeepSeek);
    expect(serializado).not.toContain(claveOpenAi);
    expect(serializado).not.toContain(canarioSecretoCodigo);
  });

  it("Prueba 3: validarProveedorNubeSinGpuLocal bloquea fail-closed cualquier motor local o host fuera de lista blanca HTTPS", () => {
    for (const provNube of PROVEEDORES_NUBE_PERMITIDOS_TORNEO) {
      const ok = validarProveedorNubeSinGpuLocal(provNube);
      expect(ok.permitido, `debió permitir nube oficial: ${provNube}`).toBe(true);
    }

    const prohibidos: readonly [string, string | undefined][] = [
      ["ollama", undefined],
      ["llamacpp", "http://127.0.0.1:8080/v1/chat/completions"],
      ["lmstudio", "http://localhost:1234/v1/chat/completions"],
      ["local-openai", "http://127.0.0.1:8000/v1/chat/completions"],
      ["openai", "http://127.0.0.1:11434/v1/chat/completions"],
      ["anthropic", "https://evil.test/v1/messages"],
      ["deepseek", "http://169.254.169.254/latest/meta-data/"],
    ];

    for (const [prov, ep] of prohibidos) {
      const res = validarProveedorNubeSinGpuLocal(prov, ep);
      expect(res.permitido, `debió rechazar: ${prov} ${ep ?? ""}`).toBe(false);
    }
  });

  it("Prueba 4: 5.ª plantilla `explorador-swe-diff` pasa auditoría estricta y se sirve per-nonce con tabs, diff +/-, mapa SVG impacto, ANTES/DESPUÉS y defensa XSS", () => {
    const xss = "</script><img src=x onerror=alert(1)>";
    const secretoSintetico = ["sk", "ant", "swediff", "aabbccddeeff0011"].join("-");

    const art = compilarArtefactoInteractivoSeguro({
      tipo: "explorador-swe-diff",
      titulo: `Parche Multiarchivo ${xss} ${secretoSintetico} /home/operador/repo`,
      objetivo: "Corregir división por cero y eliminar eval inseguro",
      motorRust: "rust-nativo (daemon)",
      latenciaRustUs: 312,
      seguro: true,
      manifiestoSha256: "a".repeat(64),
      archivos: [
        null as never,
        {
          ruta: "src/finanzas.py",
          lenguaje: "python",
          lineasAgregadas: 4,
          lineasEliminadas: 2,
          sha256Antes: "1".repeat(64),
          sha256Despues: "2".repeat(64),
          impactoDependientes: ["src/reporte.py", "tests/test_finanzas.py"],
          diffUnificado: [
            "--- a/src/finanzas.py",
            "+++ b/src/finanzas.py",
            "@@ -1,4 +1,6 @@",
            "-def margen(ing, cos):",
            "-    return eval('ing - cos') / ing",
            "+def margen(ing, cos):",
            "+    if ing <= 0:",
            "+        return 0.0",
            "+    return round(((ing - cos) / ing) * 100.0, 2)",
          ].join("\n"),
        },
        {
          ruta: `src/reporte.py`,
          lenguaje: "python",
          lineasAgregadas: 2,
          lineasEliminadas: 1,
          sha256Antes: "3".repeat(64),
          sha256Despues: "4".repeat(64),
          diffUnificado: [
            "--- a/src/reporte.py",
            "+++ b/src/reporte.py",
            "@@ -10,3 +10,4 @@",
            "-# Ver https://interno.ejemplo.local/doc <!-- viejo -->",
            "+# Cálculo verificado sin red externa",
            "+resumen = margen(125000, 78500)",
          ].join("\n"),
        },
      ],
      aristasDependencia: [
        null as never,
        { origen: "src/reporte.py", destino: "src/finanzas.py" },
        { origen: "tests/test_finanzas.py", destino: "src/finanzas.py" },
      ],
      pruebas: {
        antesPasadas: 1,
        antesTotales: 4,
        despuesPasadas: 4,
        despuesTotales: 4,
        motorSandbox: "python3-bwrap-rlimit",
        duracionAntesMs: 42,
        duracionDespuesMs: 31,
      },
      hallazgosSeguridad: [
        null as never,
        {
          severidad: "baja",
          regla: "revisar-redondeo",
          detalle: `Verificado redondeo decimal ${xss}`,
          ruta: "src/finanzas.py",
        },
      ],
      tokenOculto: secretoSintetico,
    });

    expect(art.tipo).toBe("explorador-swe-diff");
    expect(art.cspEstricta).toBe(true);
    expect(art.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(art.html).not.toContain(xss);
    expect(art.html).not.toContain(secretoSintetico);
    expect(art.html).not.toContain("/home/operador");
    expect(art.html).not.toContain("http://");
    expect(art.html).not.toContain("https://");
    expect(art.html).not.toContain("innerHTML");
    expect(art.html).not.toContain("eval(");
    expect(art.html).not.toContain("infinite");

    // Pasa el auditor estricto de almacen-artefactos-vivos.ts y se sirve con nonce rotatorio
    const audit = auditarHtmlArtefactoPerNonce(art.html);
    expect(audit.seguro).toBe(true);
    expect(audit.motivos).toEqual([]);

    const almacen = crearAlmacenArtefactosVivos();
    const reg = almacen.registrarArtefacto(art);
    expect(reg.ok).toBe(true);
    if (!reg.ok) return;

    const r1 = almacen.renderizarArtefactoConNonce(reg.id, reg.ticket);
    const r2 = almacen.renderizarArtefactoConNonce(reg.id, reg.ticket);
    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    if (!r1.ok || !r2.ok) return;

    expect(r1.nonce).not.toBe(r2.nonce);
    expect(r1.cspHeader).toContain(`script-src 'nonce-${r1.nonce}'`);
    expect(r1.cspHeader).toContain("connect-src 'none'");
    expect(r1.cspHeader).toContain("frame-ancestors 'self'");
    expect(r1.html).not.toContain("script-src 'unsafe-inline'");

    // Elementos interactivos obligatorios presentes
    expect(r1.html).toContain('id="tabs-swe-archivos"');
    expect(r1.html).toContain('role="tablist"');
    expect(r1.html).toContain('id="panel-swe-diff"');
    expect(r1.html).toContain('id="svg-swe-impacto"');
    expect(r1.html).toContain('id="svg-swe-pruebas"');
    expect(r1.html).toContain('id="filtros-swe-sev"');
    expect(r1.html).toContain('id="lista-swe-hallazgos"');
    expect(r1.html).toContain("a".repeat(16));
    expect(r1.html).toContain("diff-add");
    expect(r1.html).toContain("diff-del");

    // Sintaxis JS 100 % válida dentro del bloque <script nonce="...">
    const script = extraerScriptConNonce(r1.html, r1.nonce);
    expect(() => new Function(script)).not.toThrow();
  });

  it("Red-Team R29: explorador-swe-diff con diffs y hallazgos hostiles (eval, window.open, location=, data:;base64, url(//), </script x>) pasa auditor per-nonce y bloquea IPv6 [::1] GPU local", () => {
    const artHostil = compilarArtefactoInteractivoSeguro({
      tipo: "explorador-swe-diff",
      titulo: "Parche con eval('1') y window.open('')",
      objetivo: "Eliminar fetch('http://evil.test'), location = '/x' y data:image/svg+xml,<svg/>",
      motorRust: "rust-nativo/daemon-persistente",
      latenciaRustUs: 180,
      seguro: false,
      archivos: [
        {
          ruta: "src/hostil.js",
          lenguaje: "javascript",
          lineasAgregadas: 1,
          lineasEliminadas: 6,
          diffUnificado: [
            "--- a/src/hostil.js",
            "+++ b/src/hostil.js",
            "@@ -1,6 +1,1 @@",
            "-window.open('');",
            "-location = '/otro'; top.location.href = '/x';",
            "-const s = '</script x><img src=x onerror=alert(1)>';",
            "-const u = 'data:;base64,PHNjcmlwdD4='; const svg = 'data:image/svg+xml,<svg/>';",
            "-const css = 'background:url(//evil.test/a.png); width:expression(1);';",
            "-const a = '<video poster=\"//evil.test/p.png\"></video>';",
            "+export const seguro = true;",
          ].join("\n"),
        },
      ],
      hallazgosSeguridad: [
        {
          severidad: "critica",
          regla: "sumidero_eval",
          detalle: "Uso prohibido de sumidero dinamico eval( y window.open('') con location = '/x'",
          ruta: "src/hostil.js",
        },
      ],
    });

    const aud = auditarHtmlArtefactoPerNonce(artHostil.html);
    expect(aud.seguro, `motivos inesperados: ${aud.motivos.join("; ")}`).toBe(true);
    expect(aud.motivos).toEqual([]);

    const almacen = crearAlmacenArtefactosVivos();
    const reg = almacen.registrarArtefacto(artHostil);
    expect(reg.ok).toBe(true);
    if (!reg.ok) return;
    const render = almacen.renderizarArtefactoConNonce(reg.id, reg.ticket);
    expect(render.ok).toBe(true);
    if (!render.ok) return;
    const script = extraerScriptConNonce(render.html, render.nonce);
    expect(() => new Function(script)).not.toThrow();

    // Política 0 GPU local también marca violacionGpuLocal en [::1], 0.0.0.0 y variantes llama/vllm
    for (const [prov, ep] of [
      ["openai", "http://[::1]:11434/v1/chat/completions"],
      ["deepseek", "http://0.0.0.0:8080/v1/chat/completions"],
      ["llama-server", undefined],
      ["vllm-custom", undefined],
    ] as const) {
      const check = validarProveedorNubeSinGpuLocal(prov, ep);
      expect(check.permitido).toBe(false);
      if (!check.permitido) {
        expect(check.violacionGpuLocal, `debió marcar violacionGpuLocal para ${prov} ${ep ?? ""}`).toBe(true);
      }
    }
  });
});
