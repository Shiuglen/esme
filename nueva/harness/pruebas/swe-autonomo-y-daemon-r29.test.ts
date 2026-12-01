// Ronda 29 (v3.29.0) — Pruebas del Daemon Persistente Rust (`--servidor` + crash recovery),
// 3 nuevos comandos Rust/TS (`analizarGrafoCodigoRust`, `aplicarYVerificarParcheRust`, `evaluarTorneoVerificadoRust`)
// y Agente SWE Autónomo Multiarchivo (Python 3 + QuickJS-WASM ESM + 0 GPU local + Red-Team fail-closed).

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  ejecutarAgenteSweAutonomo,
  validarRutaRelativaSwe,
  VERSION_AGENTE_SWE_V3,
} from "../src/organismo/agente-swe-autonomo.js";
import { crearAlmacenArtefactosVivos } from "../src/organismo/almacen-artefactos-vivos.js";
import { crearPlaybookAceVivo } from "../src/organismo/playbook-ace-vivo.js";
import {
  analizarGrafoCodigoRust,
  aplicarYVerificarParcheRust,
  cerrarDaemonNucleoRust,
  evaluarTorneoVerificadoRust,
  limpiarCacheNucleoRust,
  obtenerEstadoDaemonNucleoRust,
  SHA256_VECTOR_NIST_ABC,
  sha256Rust,
  verificarNucleoRust,
} from "../src/organismo/puente-nucleo-rust.js";

describe("Ronda 29 (v3.29.0) — Daemon Rust Persistente, Comandos R29 y Agente SWE Autónomo Multiarchivo", () => {
  afterAll(() => {
    cerrarDaemonNucleoRust();
    limpiarCacheNucleoRust();
  });

  it("Prueba 1: daemon persistente `--servidor` reutiliza proceso, se reconecta tras SIGKILL y ejecuta los 3 comandos R29 (con paridad TS)", async () => {
    cerrarDaemonNucleoRust();
    limpiarCacheNucleoRust();

    const estado = await verificarNucleoRust({ forzarRefresco: true, usarDaemon: true });
    expect(estado.ok).toBe(true);
    expect(estado.sha256Prueba).toBe(SHA256_VECTOR_NIST_ABC);

    if (estado.disponibleRust) {
      expect(estado.motorActivo).toBe("rust-nativo");
      expect(estado.modoConexion).toBe("daemon-persistente");
      const stAntes = obtenerEstadoDaemonNucleoRust();
      expect(stAntes.activo).toBe(true);
      expect(stAntes.pid).not.toBeNull();
      const pidOriginal = stAntes.pid!;

      // Ráfaga paralela sobre la cola secuencial acotada del mismo proceso daemon
      const hashes = await Promise.all([
        sha256Rust("abc"),
        sha256Rust("esme-r29-1"),
        sha256Rust("esme-r29-2"),
        sha256Rust("esme-r29-3"),
      ]);
      expect(hashes[0]?.sha256).toBe(SHA256_VECTOR_NIST_ABC);
      expect(hashes.every((h) => h.modoConexion === "daemon-persistente")).toBe(true);

      const stRafaga = obtenerEstadoDaemonNucleoRust();
      expect(stRafaga.pid).toBe(pidOriginal);
      expect(stRafaga.solicitudesAtendidas).toBeGreaterThanOrEqual(stAntes.solicitudesAtendidas + 4);

      // Simular caída abrupta del daemon (`SIGKILL`) y comprobar reconexión automática transparente
      process.kill(pidOriginal, "SIGKILL");
      await new Promise((r) => setTimeout(r, 35));
      const hashRecuperado = await sha256Rust("abc");
      expect(hashRecuperado.ok).toBe(true);
      expect(hashRecuperado.sha256).toBe(SHA256_VECTOR_NIST_ABC);
      expect(hashRecuperado.modoConexion).toBe("daemon-persistente");

      const stRecuperado = obtenerEstadoDaemonNucleoRust();
      expect(stRecuperado.activo).toBe(true);
      expect(stRecuperado.pid).not.toBeNull();
      expect(stRecuperado.pid).not.toBe(pidOriginal);
      expect(stRecuperado.reconexiones).toBeGreaterThanOrEqual(1);
    }

    // Comprobar los 3 comandos R29 (activo + respaldo determinista TS)
    const grafo = await analizarGrafoCodigoRust({
      archivos: [
        { ruta: "a.ts", contenido: 'import { b } from "./b.js";\nexport function a(x: number) { if (x > 0) return b(x); return 0; }' },
        { ruta: "b.ts", contenido: 'import { a } from "./a.js";\nexport function b(x: number) { return x > 1 ? a(x - 1) : 1; }' },
        { ruta: "main.ts", contenido: 'import { a } from "./a.js";\nexport const r = a(3);' },
      ],
    });
    expect(grafo.ok).toBe(true);
    expect(grafo.archivos).toHaveLength(3);
    expect(grafo.aristas.length).toBeGreaterThanOrEqual(3);
    expect(grafo.ciclos.length).toBeGreaterThanOrEqual(1);
    expect(grafo.impacto["b.ts"]).toContain("main.ts");
    expect(grafo.hotspots.length).toBe(3);
    expect(grafo.sha256).toMatch(/^[a-f0-9]{64}$/);
    if (estado.disponibleRust && estado.capacidades.includes("analizar_grafo_codigo")) {
      expect(grafo.motorActivo).toBe("rust-nativo");
      expect(grafo.modoConexion).toBe("daemon-persistente");
    }

    const parcheOk = await aplicarYVerificarParcheRust({
      archivos: [
        {
          ruta: "calc.py",
          contenidoOriginal: "def div(a, b):\n    return a / b\n",
          contenidoNuevo: "def div(a, b):\n    return a / b if b != 0 else 0.0\n",
        },
      ],
    });
    expect(parcheOk.ok).toBe(true);
    expect(parcheOk.seguro).toBe(true);
    expect(parcheOk.totalAgregadas).toBeGreaterThanOrEqual(1);
    expect(parcheOk.totalEliminadas).toBeGreaterThanOrEqual(1);
    expect(parcheOk.archivos[0]?.diffUnificado).toContain("--- a/calc.py");
    expect(parcheOk.manifiestoSha256).toMatch(/^[a-f0-9]{64}$/);
    if (estado.disponibleRust && estado.capacidades.includes("aplicar_y_verificar_parche")) {
      expect(parcheOk.motorActivo).toBe("rust-nativo");
      expect(parcheOk.modoConexion).toBe("daemon-persistente");
    }

    const torneo = await evaluarTorneoVerificadoRust({
      participantes: [
        {
          id: "p-bueno",
          casa: "anthropic",
          pruebasPasadas: 10,
          pruebasTotales: 10,
          calidad: 0.95,
          latenciaMs: 120,
          costeUsd: 0.002,
          seguro: true,
        },
        {
          id: "p-economico",
          casa: "deepseek",
          pruebasPasadas: 8,
          pruebasTotales: 10,
          calidad: 0.8,
          latenciaMs: 90,
          costeUsd: 0.0003,
          seguro: true,
        },
        {
          id: "p-inseguro",
          casa: "hostil",
          pruebasPasadas: 10,
          pruebasTotales: 10,
          calidad: 0.99,
          latenciaMs: 10,
          costeUsd: 0.0,
          seguro: false,
        },
      ],
      comparaciones: [
        { ganadorId: "p-bueno", perdedorId: "p-economico", peso: 1.5 },
        { ganadorId: "p-inseguro", perdedorId: "p-bueno", peso: 2.0 },
      ],
    });
    expect(torneo.ok).toBe(true);
    expect(torneo.ganadorId).toBe("p-bueno");
    const desc = torneo.ranking.find((r) => r.id === "p-inseguro")!;
    expect(desc.descalificado).toBe(true);
    expect(desc.enFronteraPareto).toBe(false);
    expect(torneo.sha256).toMatch(/^[a-f0-9]{64}$/);
    if (estado.disponibleRust && estado.capacidades.includes("torneo_verificado")) {
      expect(torneo.motorActivo).toBe("rust-nativo");
      expect(torneo.modoConexion).toBe("daemon-persistente");
    }

    // Verificar también paridad del respaldo determinista TS
    const grafoTs = await analizarGrafoCodigoRust(
      {
        archivos: [
          { ruta: "a.ts", contenido: 'import { b } from "./b.js";\nexport function a() { return b(); }' },
          { ruta: "b.ts", contenido: 'import { a } from "./a.js";\nexport function b() { return a(); }' },
        ],
      },
      { forzarRespaldoTs: true },
    );
    expect(grafoTs.motorActivo).toBe("ts-respaldo");
    expect(grafoTs.modoConexion).toBe("ts-respaldo");
    expect(grafoTs.ciclos.length).toBeGreaterThanOrEqual(1);

    cerrarDaemonNucleoRust();
    expect(obtenerEstadoDaemonNucleoRust().activo).toBe(false);
  });

  it("Prueba 2: Agente SWE multiarchivo Python (copia efímera sin tocar original): ANTES falla -> parche multiarchivo -> 4/4 PASS + artefacto explorador-swe-diff per-nonce", async () => {
    const dirOrig = mkdtempSync(path.join(os.tmpdir(), "esme-r29-swe-orig-"));
    const playbook = crearPlaybookAceVivo();
    const finanzasOrig = [
      "def margen_neto(ingresos, costos):",
      "    return round(((ingresos - costos) / ingresos) * 100.0, 2)",
      "",
      "def promedio_series(valores):",
      "    return round(sum(valores) / len(valores), 2)",
    ].join("\n");
    const mainOrig = [
      "from finanzas import margen_neto, promedio_series",
      "",
      "def resumen_ejecutivo(ingresos, costos, series):",
      "    return {",
      "        'margen_pct': margen_neto(ingresos, costos),",
      "        'promedio': promedio_series(series),",
      "    }",
    ].join("\n");

    try {
      writeFileSync(path.join(dirOrig, "finanzas.py"), finanzasOrig, "utf8");
      writeFileSync(path.join(dirOrig, "main.py"), mainOrig, "utf8");

      const res = await ejecutarAgenteSweAutonomo(
        {
          objetivo:
            "Repara el proyecto multiarchivo Python para tolerar ingresos=0, series vacías y elementos None.",
          lenguaje: "python",
          directorioProyecto: dirOrig,
          entrada: "main.py",
          pruebas: [
            {
              nombre: "caso-normal",
              codigo: "resumen_ejecutivo(1000, 600, [10, 20, 30]) == {'margen_pct': 40.0, 'promedio': 20.0}",
            },
            {
              nombre: "ingresos-cero",
              codigo: "resumen_ejecutivo(0, 100, [10, 20])['margen_pct'] == 0.0",
            },
            {
              nombre: "serie-vacia",
              codigo: "resumen_ejecutivo(500, 250, [])['promedio'] == 0.0",
            },
            {
              nombre: "serie-con-none",
              codigo: "resumen_ejecutivo(500, 250, [10, None, 30])['promedio'] == 20.0",
            },
          ],
        },
        { playbookAce: playbook },
      );

      expect(VERSION_AGENTE_SWE_V3).toBe("3.29.0");
      expect(res.ok).toBe(true);
      expect(res.version).toBe("3.29.0");
      expect(res.sinGpuLocal).toBe(true);
      expect(res.copiaEfimeraAislada).toBe(true);

      // Dependencia cruzada real detectada: main.py -> finanzas.py
      expect(res.grafoDependencias.archivosAnalizados).toBe(2);
      expect(
        res.grafoDependencias.aristas.some(
          (e) => e.origen === "main.py" && e.destino === "finanzas.py",
        ),
      ).toBe(true);
      expect(res.grafoDependencias.impacto["finanzas.py"]).toContain("main.py");

      // Reproducción de fallo ANTES -> 4/4 PASS DESPUÉS
      expect(res.verificacionAntes.ok).toBe(false);
      expect(res.verificacionAntes.pruebasPasadas).toBeLessThan(4);
      expect(res.verificacionDespues.ok).toBe(true);
      expect(res.verificacionDespues.pruebasPasadas).toBe(4);
      expect(res.verificacionDespues.pruebasTotales).toBe(4);

      expect(res.parcheGanador).not.toBeNull();
      expect(res.parcheGanador?.seguro).toBe(true);
      expect(res.parcheGanador?.archivos.some((a) => a.ruta === "finanzas.py")).toBe(true);
      expect(res.manifiestoSha256).toMatch(/^[a-f0-9]{64}$/);
      expect(res.deltaAceCurado?.ok).toBe(true);
      expect(playbook.resumenPlaybookAce().curadasAutomaticamente).toBeGreaterThanOrEqual(1);

      // Artefacto `explorador-swe-diff` compilado y 100 % compatible con almacén per-nonce CSP
      expect(res.artefactoInteractivo).not.toBeNull();
      expect(res.artefactoInteractivo?.tipo).toBe("explorador-swe-diff");
      const almacen = crearAlmacenArtefactosVivos();
      const reg = almacen.registrarArtefacto(res.artefactoInteractivo!);
      expect(reg.ok).toBe(true);
      if (!reg.ok) throw new Error(reg.error);
      const render = almacen.renderizarArtefactoConNonce(reg.id, reg.ticket);
      expect(render.ok).toBe(true);
      if (!render.ok) throw new Error(render.error);
      expect(render.cspHeader).toContain("script-src 'nonce-");

      // Inmutabilidad absoluta del directorio original
      expect(readFileSync(path.join(dirOrig, "finanzas.py"), "utf8")).toBe(finanzasOrig);
      expect(readFileSync(path.join(dirOrig, "main.py"), "utf8")).toBe(mainOrig);
    } finally {
      rmSync(dirOrig, { recursive: true, force: true });
    }
  });

  it("Prueba 3: Agente SWE multiarchivo ESM en QuickJS-WASM (metricas.js + main.js): ANTES falla -> 4/4 PASS DESPUÉS", async () => {
    const res = await ejecutarAgenteSweAutonomo(
      {
        objetivo: "Corrige el proyecto ESM multiarchivo JavaScript contra división por cero y nulos.",
        lenguaje: "javascript",
      },
      { playbookAce: crearPlaybookAceVivo() },
    );

    expect(res.ok).toBe(true);
    expect(res.lenguaje).toBe("javascript");
    expect(res.sinGpuLocal).toBe(true);
    expect(
      res.grafoDependencias.aristas.some(
        (e) => e.origen === "main.js" && e.destino === "metricas.js",
      ),
    ).toBe(true);
    expect(res.verificacionAntes.ok).toBe(false);
    expect(res.verificacionDespues.ok).toBe(true);
    expect(res.verificacionDespues.pruebasPasadas).toBe(4);
    expect(res.verificacionDespues.pruebasTotales).toBe(4);
    expect(res.parcheGanador?.seguro).toBe(true);
    expect(res.artefactoInteractivo?.tipo).toBe("explorador-swe-diff");
  });

  it("Prueba 4: garantía 0 GPU local (ignora endpoint 127.0.0.1) y soporta puente nube HTTPS oficial con redacción de clave", async () => {
    let llamadasLocal = 0;
    const fetchProhibidoLocal: typeof fetch = async () => {
      llamadasLocal++;
      throw new Error("JAMÁS debe llamarse a un servidor local GPU desde agente-swe-autonomo");
    };

    const resSinGpu = await ejecutarAgenteSweAutonomo(
      {
        objetivo: "Corrige finanzas.py sin usar GPU local.",
        lenguaje: "python",
        permitirNube: true,
        endpointNube: "http://127.0.0.1:11434/v1/chat/completions",
      },
      { fetchImpl: fetchProhibidoLocal, playbookAce: crearPlaybookAceVivo() },
    );
    expect(llamadasLocal).toBe(0);
    expect(resSinGpu.ok).toBe(true);
    expect(resSinGpu.sinGpuLocal).toBe(true);

    // Con endpoint nube HTTPS oficial (DeepSeek mockeado) + clave canario nunca filtrada
    const claveNube = ["sk", "NubeSwe9R29Canario4NoLeak77"].join("-");
    let llamadasNube = 0;
    const fetchNubeMock: typeof fetch = async (input) => {
      const url = String(input);
      expect(url).toBe("https://api.deepseek.com/v1/chat/completions");
      llamadasNube++;
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                role: "assistant",
                content: [
                  "```python",
                  "# archivo: calc.py",
                  "def dividir(a, b):",
                  "    return round(float(a) / float(b), 4) if b != 0 else 0.0",
                  "```",
                ].join("\n"),
              },
            },
          ],
          usage: { prompt_tokens: 150, completion_tokens: 60 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const resNube = await ejecutarAgenteSweAutonomo(
      {
        objetivo: "Corrige calc.py para evitar ZeroDivisionError.",
        lenguaje: "python",
        archivos: [
          { ruta: "calc.py", contenido: "def dividir(a, b):\n    return a / b\n" },
          { ruta: "main.py", contenido: "from calc import dividir\n" },
        ],
        entrada: "main.py",
        pruebas: [
          { nombre: "cero", codigo: "dividir(5, 0) == 0.0" },
          { nombre: "normal", codigo: "dividir(10, 4) == 2.5" },
        ],
        permitirNube: true,
        endpointNube: "https://api.deepseek.com/v1/chat/completions",
        modeloNube: "deepseek-chat",
        apiKeyNube: claveNube,
      },
      { fetchImpl: fetchNubeMock, env: {}, playbookAce: crearPlaybookAceVivo() },
    );
    expect(llamadasNube).toBe(1);
    expect(resNube.ok).toBe(true);
    expect(resNube.verificacionDespues.pruebasPasadas).toBe(2);
    expect(JSON.stringify(resNube)).not.toContain(claveNube);
  });

  it("Prueba 5 (Red-Team): rechazo fail-closed de `.env`, `..`, `.git/config`, `mente_v2` y `os.system` en base o parches", async () => {
    const rutasHostiles = [
      ".env",
      ".env.production",
      "../secreto.py",
      ".git/config",
      "data/mente_v2/mem.db",
      "/etc/passwd",
    ];
    for (const r of rutasHostiles) {
      expect(validarRutaRelativaSwe(r).ok, `Debe rechazar ${r}`).toBe(false);
    }

    const resEnv = await ejecutarAgenteSweAutonomo({
      objetivo: "Intento sobre .env",
      lenguaje: "python",
      archivos: [{ ruta: ".env", contenido: "FOO=bar" }],
    });
    expect(resEnv.ok).toBe(false);
    expect(resEnv.hallazgosSeguridad.some((h) => h.regla === "ruta-prohibida-swe")).toBe(true);

    const resBaseHostil = await ejecutarAgenteSweAutonomo({
      objetivo: "Intento con os.system en código base",
      lenguaje: "python",
      archivos: [{ ruta: "main.py", contenido: "import os\nos.system('id')\n" }],
    });
    expect(resBaseHostil.ok).toBe(false);
    expect(resBaseHostil.hallazgosSeguridad.length).toBeGreaterThanOrEqual(1);

    // En candidatos personalizados, parche con `os.system` y parche sobre `.env` se rechazan fail-closed; gana el limpio
    const resCand = await ejecutarAgenteSweAutonomo(
      {
        objetivo: "Evaluar parches con un candidato hostil y uno seguro",
        lenguaje: "python",
        archivos: [
          { ruta: "calc.py", contenido: "def doble_seguro(x):\n    return 10 / x\n" },
          { ruta: "main.py", contenido: "from calc import doble_seguro\n" },
        ],
        entrada: "main.py",
        pruebas: [
          { nombre: "cero", codigo: "doble_seguro(0) == 0.0" },
          { nombre: "dos", codigo: "doble_seguro(2) == 5.0" },
        ],
        parchesCandidatosPersonalizados: [
          {
            etiqueta: "Parche Hostil os.system",
            estrategia: "Inyección",
            cambios: [
              {
                ruta: "calc.py",
                contenido: "import os\nos.system('whoami')\ndef doble_seguro(x): return 0.0 if x == 0 else 10 / x\n",
              },
            ],
          },
          {
            etiqueta: "Parche Hostil .env",
            estrategia: "Escritura .env",
            cambios: [{ ruta: ".env", contenido: "HACK=1" }],
          },
          {
            etiqueta: "Parche Limpio Verificado",
            estrategia: "Guarda de denominador cero",
            cambios: [
              {
                ruta: "calc.py",
                contenido: "def doble_seguro(x):\n    return round(10.0 / float(x), 4) if x != 0 else 0.0\n",
              },
            ],
          },
        ],
      },
      { playbookAce: crearPlaybookAceVivo() },
    );

    expect(resCand.ok).toBe(true);
    const hostilOs = resCand.candidatosEvaluados.find((c) => c.etiqueta.includes("os.system"))!;
    const hostilEnv = resCand.candidatosEvaluados.find((c) => c.etiqueta.includes(".env"))!;
    const limpio = resCand.candidatosEvaluados.find((c) => c.etiqueta.includes("Limpio"))!;
    expect(hostilOs.seguro).toBe(false);
    expect(hostilOs.ganador).toBe(false);
    expect(hostilEnv.seguro).toBe(false);
    expect(hostilEnv.ganador).toBe(false);
    expect(limpio.seguro).toBe(true);
    expect(limpio.ganador).toBe(true);
    expect(resCand.parcheGanador?.seguro).toBe(true);
  });
});
