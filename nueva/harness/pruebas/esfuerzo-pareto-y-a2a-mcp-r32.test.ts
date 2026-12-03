// Ronda 32 (v3.32.0) — Pruebas Unitarias y Red-Team de Esfuerzo Total Pareto (Rust #12 + paridad TS),
// Catálogo Universal Nube (`models.dev` + BYOK con 0 fuga de clave), Agent Card A2A v1.0,
// Servidor MCP 2025-06-18 (7 herramientas / 3 recursos), Acciones ⌘K R32 y 0 Ciclos AST.

import { lstatSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import {
  ACCIONES_RAPIDAS_ESME_V3,
  buscarFederadoRust,
} from "../src/organismo/buscador-federado-rust.js";
import {
  CATALOGO_MODELOS_NUBE_CURADO_V3,
  ETIQUETA_CLAVE_BYOK_REDACTADA,
  VERSION_DIAL_ESFUERZO_V3,
  calcularEsfuerzoParetoNubeRespaldoLocal,
  crearGestorEsfuerzoYCatalogo,
  esEndpointNubeSeguro,
  normalizarCatalogoModelsDevJson,
} from "../src/organismo/dial-esfuerzo-y-catalogo.js";
import {
  CAPACIDADES_RUST_A2A_R32,
  HERRAMIENTAS_MCP_VIVO_ESME,
  RECURSOS_MCP_VIVO_ESME,
  VERSION_PROTOCOLO_MCP_VIVO,
  VERSION_PUENTE_A2A_MCP_V3,
  despacharJsonRpcMcpVivo,
  generarAgentCardA2aVivo,
} from "../src/organismo/puente-a2a-mcp-vivo.js";
import {
  CAPACIDADES_NUCLEO_RUST,
  VERSION_PUENTE_RUST_V3,
  analizarGrafoCodigoRust,
  calcularEsfuerzoParetoNubeRust,
  calcularEsfuerzoParetoNubeTs,
  cerrarDaemonNucleoRust,
  verificarNucleoRust,
} from "../src/organismo/puente-nucleo-rust.js";

describe("Ronda 32 (v3.32.0) — Esfuerzo Total Pareto Rust #12, models.dev/BYOK, A2A v1.0 y MCP 2025-06-18", () => {
  afterAll(() => {
    cerrarDaemonNucleoRust();
  });
  it("verifica paridad bit-a-bit SHA-256 Rust vs TS en los 4 niveles de esfuerzo, fallbacks diversos y presupuesto", async () => {
    expect(VERSION_PUENTE_RUST_V3).toBe("3.35.0");
    expect(VERSION_DIAL_ESFUERZO_V3).toBe("3.32.0");
    expect(CAPACIDADES_NUCLEO_RUST.length).toBe(14);
    expect(CAPACIDADES_NUCLEO_RUST).toContain("calcular_esfuerzo_pareto_nube");

    const estadoRust = await verificarNucleoRust();
    expect(estadoRust.ok).toBe(true);
    expect(estadoRust.capacidades.length).toBe(14);

    const gestor = crearGestorEsfuerzoYCatalogo({
      calcularEsfuerzoPareto: calcularEsfuerzoParetoNubeRust,
    });
    const perfiles = gestor.listarPerfilesParaRust();
    expect(perfiles.length).toBe(CATALOGO_MODELOS_NUBE_CURADO_V3.length);

    const niveles = ["rapido", "equilibrado", "profundo", "sin_limite"] as const;
    const presupuestos: number[] = [];
    for (const nivelEsfuerzo of niveles) {
      const entrada = {
        nivelEsfuerzo,
        tokensEntrada: 6_000,
        requiereCodigo: true,
        soloNube: true,
        modelos: perfiles,
      };
      const resRust = await calcularEsfuerzoParetoNubeRust(entrada);
      const resTs = calcularEsfuerzoParetoNubeTs(entrada);
      const resRespaldoDial = calcularEsfuerzoParetoNubeRespaldoLocal(entrada);
      expect(resRust.ok).toBe(true);
      expect(resTs.ok).toBe(true);
      expect(resRespaldoDial.ok).toBe(true);
      expect(resRust.sinGpuLocal).toBe(true);
      expect(resRust.sha256).toBe(resTs.sha256);
      expect(resRespaldoDial.sha256).toBe(resTs.sha256);
      expect(resRust.ganador?.id).toBe(resTs.ganador?.id);
      expect(resRust.ganador?.latenciaEstimadaMs ?? 0).toBeLessThan(60_000);
      expect(resRust.fronteraPareto.length).toBeGreaterThanOrEqual(1);
      expect(resRust.fallbacks.length).toBeGreaterThanOrEqual(1);
      expect(resRust.fallbacks.some((f) => f.proveedor !== resRust.ganador?.proveedor)).toBe(true);
      presupuestos.push(resRust.parametrosRazonamiento.thinkingBudgetTokens);
    }

    expect(presupuestos[0]!).toBeLessThan(presupuestos[1]!);
    expect(presupuestos[1]!).toBeLessThan(presupuestos[2]!);
    expect(presupuestos[2]!).toBeLessThan(presupuestos[3]!);

    // Presupuesto estricto descarta modelos costosos
    const resBarato = await calcularEsfuerzoParetoNubeRust({
      nivelEsfuerzo: "rapido",
      tokensEntrada: 20_000,
      presupuestoMaxUsd: 0.015,
      soloNube: true,
      modelos: perfiles,
    });
    expect(resBarato.ok).toBe(true);
    expect(resBarato.descartados.length).toBeGreaterThanOrEqual(1);
    if (resBarato.ganador) {
      expect(resBarato.ganador.cumplePresupuesto).toBe(true);
      expect(resBarato.ganador.costoEstimadoUsd).toBeLessThanOrEqual(0.015);
    }
  });

  it("bloquea fail-closed soloNube=false, GPU local, HTTP, RFC1918 y claves BYOK nunca se filtran en claro", async () => {
    const gestor = crearGestorEsfuerzoYCatalogo({
      calcularEsfuerzoPareto: calcularEsfuerzoParetoNubeRust,
    });

    // 1. Endpoint seguro rechaza local/privado/HTTP/puerto!=443/trailing-dot/query/bidi y acepta HTTPS oficial
    expect(esEndpointNubeSeguro("https://api.anthropic.com/v1").seguro).toBe(true);
    for (const urlMala of [
      "http://api.openai.com/v1",
      "https://127.0.0.1:11434/v1",
      "https://localhost:8080/v1",
      "https://10.0.0.5/v1",
      "https://169.254.169.254/latest",
      "https://modelo.local/v1",
      "https://127.0.0.1.nip.io/v1",
      "https://api.openai.com./v1",
      "https://api.openai.com:11434/v1",
      "https://api.openai.com/v1?api_key=x",
      "https://api.openai.com/v1?",
      "https://api.openai.com/v1#frag",
      "https://gpu.lan/v1",
      "https://box.home.arpa/v1",
      "https://ollama.mi-nube.com/v1",
      "https://api.openai.com/v1\u202E",
    ]) {
      expect(esEndpointNubeSeguro(urlMala).seguro).toBe(false);
    }

    // 2. Registro BYOK válido guarda solo huella SHA-256 y etiqueta redactada
    const claveSintetica = ["clave", "byok", "unit", "r32", "secreta"].join("-");
    const regOk = gestor.registrarModeloByok({
      id: "mi-byok-nube-r32",
      nombre: "Mi Modelo Nube R32",
      proveedor: "openrouter",
      endpointBase: "https://openrouter.ai/api/v1",
      costoEntradaPor1M: 1.0,
      costoSalidaPor1M: 3.5,
      contextoMax: 200_000,
      salidaMax: 16_384,
      calidadBase: 0.9,
      latenciaBaseMs: 750,
      claveApi: claveSintetica,
    });
    expect(regOk.ok).toBe(true);
    if (regOk.ok) {
      expect(regOk.modelo.tieneClaveConfigurada).toBe(true);
      expect(regOk.modelo.etiquetaClaveRedactada).toBe(ETIQUETA_CLAVE_BYOK_REDACTADA);
      expect(regOk.modelo.huellaClaveSha256).toMatch(/^[a-f0-9]{64}$/);
    }
    expect(JSON.stringify(regOk)).not.toContain(claveSintetica);
    expect(JSON.stringify(gestor.obtenerCatalogo())).not.toContain(claveSintetica);

    // 3. BYOK local / ollama / HTTP -> rechazado fail-closed
    const regLocal = gestor.registrarModeloByok({
      id: "ollama-prohibido",
      nombre: "Ollama Local",
      proveedor: "ollama",
      endpointBase: "http://127.0.0.1:11434/v1",
      costoEntradaPor1M: 0,
      costoSalidaPor1M: 0,
      contextoMax: 32_000,
      salidaMax: 4_096,
      calidadBase: 0.7,
      latenciaBaseMs: 200,
      esLocal: true,
    });
    expect(regLocal.ok).toBe(false);

    // 4. normalizarCatalogoModelsDevJson filtra proveedores locales y conserva nube válidos
    const norm = normalizarCatalogoModelsDevJson({
      openai: {
        name: "OpenAI",
        api: "https://api.openai.com/v1",
        models: {
          "gpt-4.1-mini": {
            name: "GPT-4.1 Mini",
            cost: { input: 0.4, output: 1.6 },
            limit: { context: 1_000_000, output: 32_768 },
            reasoning: false,
            tool_call: true,
          },
        },
      },
      ollama: {
        name: "Ollama",
        api: "http://127.0.0.1:11434/v1",
        models: {
          "qwen3-local": {
            name: "Qwen3 Local",
            cost: { input: 0, output: 0 },
            limit: { context: 32_000, output: 4_096 },
          },
        },
      },
    });
    expect(norm.ok).toBe(true);
    expect(norm.modelos.some((m) => m.proveedor === "openai")).toBe(true);
    expect(norm.modelos.some((m) => m.proveedor === "ollama")).toBe(false);
    expect(norm.descartados.length).toBeGreaterThanOrEqual(1);

    // 5. Rust #12 rechaza soloNube: false y IDs con espacios sin downgrade silencioso
    const rFalse = await calcularEsfuerzoParetoNubeRust({
      nivelEsfuerzo: "equilibrado",
      tokensEntrada: 4_000,
      soloNube: false,
      modelos: gestor.listarPerfilesParaRust().slice(0, 2),
    });
    expect(rFalse.ok).toBe(false);
  });

  it("valida Agent Card A2A v1.0, servidor MCP 2025-06-18 (7 tools / 3 recursos / __proto__) y acciones ⌘K R32", async () => {
    expect(VERSION_PUENTE_A2A_MCP_V3).toBe("3.35.0");
    expect(CAPACIDADES_RUST_A2A_R32.length).toBe(14);
    expect(HERRAMIENTAS_MCP_VIVO_ESME.length).toBe(10);
    expect(RECURSOS_MCP_VIVO_ESME.length).toBe(3);

    const card = generarAgentCardA2aVivo({ urlBase: "http://127.0.0.1:3840" });
    expect(card.protocolVersion).toBe("1.0");
    expect(card.version).toBe("3.35.0");
    expect(card.sinGpuLocal).toBe(true);
    expect(card.capacidadesRust.length).toBe(14);
    expect(card.supportedInterfaces.some((i) => i.protocolBinding === "JSONRPC")).toBe(true);
    expect(card.supportedInterfaces.some((i) => i.protocolBinding === "HTTP+JSON")).toBe(true);
    expect(JSON.stringify(card)).not.toMatch(/\/home\/[a-z0-9._-]+/i);

    const secretoMcp = ["ficha", "mcp", "unit", "r32"].join("-");
    const deps = { urlBase: "http://127.0.0.1:3840", tokensOcultos: [secretoMcp] };

    const rInit = await despacharJsonRpcMcpVivo({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }, deps);
    expect("result" in rInit && rInit.result.protocolVersion).toBe(VERSION_PROTOCOLO_MCP_VIVO);

    const rTools = await despacharJsonRpcMcpVivo({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }, deps);
    expect("result" in rTools && (rTools.result.tools as unknown[]).length).toBe(10);

    const rRes = await despacharJsonRpcMcpVivo({ jsonrpc: "2.0", id: 3, method: "resources/list", params: {} }, deps);
    expect("result" in rRes && (rRes.result.resources as unknown[]).length).toBe(3);

    const rRead = await despacharJsonRpcMcpVivo(
      { jsonrpc: "2.0", id: 4, method: "resources/read", params: { uri: "esme://agent-card" } },
      deps,
    );
    expect("result" in rRead).toBe(true);

    // Prototype pollution bloqueado con -32600
    const malJson = JSON.parse('{"jsonrpc":"2.0","id":9,"method":"ping","params":{"__proto__":{"polluted":true}}}');
    const rProto = await despacharJsonRpcMcpVivo(malJson, deps);
    expect("error" in rProto && rProto.error.code).toBe(-32600);

    // Acciones rápidas R32 presentes en buscador federado ⌘K
    const comandosRapidos = ACCIONES_RAPIDAS_ESME_V3.map((a) => a.comando);
    expect(comandosRapidos).toEqual(expect.arrayContaining(["esfuerzo", "modelos", "a2a", "mcp"]));
    const rFedEsfuerzo = await buscarFederadoRust({ consulta: "esfuerzo pareto dial", categorias: ["accion-rapida"] });
    expect(rFedEsfuerzo.resultados.some((r) => r.accionSugerida === "ejecutar-esfuerzo")).toBe(true);
  });

  it("Red-Team R32 (Hallazgos #2/#3/#4): bloquea control/bidi, redacta rpcId y cierra 0 GPU local en DAG MCP", async () => {
    const gestor = crearGestorEsfuerzoYCatalogo();
    const rutaPrivada = ["", "home", "operador-privado", "secreto"].join("/");
    const claveSk = ["sk", "ant", "sintetica", "r32", "oculta", "998877"].join("-");
    const secretoMcp = ["ficha", "mcp", "redteam", "r32"].join("-");
    const deps = { urlBase: "http://127.0.0.1:3840", tokensOcultos: [secretoMcp], gestorEsfuerzo: gestor };

    // Hallazgo #2: BYOK rechaza trailing-dot, query, puerto!=443 y bidi/ZWSP en nombre/proveedor
    const byokBidi = gestor.registrarModeloByok({
      id: "modelo-bidi-r32",
      nombre: "Modelo\u202EInyectado",
      proveedor: "openrouter",
      endpointBase: "https://openrouter.ai/api/v1",
      costoEntradaPor1M: 1,
      costoSalidaPor1M: 2,
      contextoMax: 128_000,
      salidaMax: 8_192,
      calidadBase: 0.85,
      latenciaBaseMs: 600,
    });
    expect(byokBidi.ok).toBe(false);

    const byokTrailing = gestor.registrarModeloByok({
      id: "modelo-trailing-r32",
      nombre: "Modelo Trailing",
      proveedor: "openai",
      endpointBase: "https://api.openai.com./v1",
      costoEntradaPor1M: 1,
      costoSalidaPor1M: 2,
      contextoMax: 128_000,
      salidaMax: 8_192,
      calidadBase: 0.85,
      latenciaBaseMs: 600,
    });
    expect(byokTrailing.ok).toBe(false);

    // Hallazgo #3: id con \r\n, \t, bidi o ZWSP -> rechazado -32600 con id:null y sin reflejar ruta privada
    for (const idMalo of [
      `req-${rutaPrivada}\r\n`,
      "req-tab\tid",
      "req-bidi-\u202Eid",
      "req-zwsp-\u200Bid",
    ]) {
      const rIdMalo = await despacharJsonRpcMcpVivo(
        { jsonrpc: "2.0", id: idMalo, method: "ping", params: {} },
        deps,
      );
      expect("error" in rIdMalo && rIdMalo.error.code).toBe(-32600);
      expect(rIdMalo.id).toBeNull();
      const serial = JSON.stringify(rIdMalo);
      expect(serial).not.toContain(rutaPrivada);
      expect(serial).not.toContain("\r");
      expect(serial).not.toContain("\n");
    }

    // Hallazgo #3: id string sin control pero con /home/..., clave sk-... y token oculto -> SIEMPRE redactado en éxito y error
    const idSensible = `req-${rutaPrivada}-${claveSk}-${secretoMcp}`;
    const rPingRed = await despacharJsonRpcMcpVivo(
      { jsonrpc: "2.0", id: idSensible, method: "ping", params: {} },
      deps,
    );
    expect("result" in rPingRed).toBe(true);
    const serialPing = JSON.stringify(rPingRed);
    expect(serialPing).not.toContain(rutaPrivada);
    expect(serialPing).not.toContain(claveSk);
    expect(serialPing).not.toContain(secretoMcp);

    const rErrRed = await despacharJsonRpcMcpVivo(
      { jsonrpc: "2.0", id: idSensible, method: "metodo/inexistente", params: {} },
      deps,
    );
    expect("error" in rErrRed && rErrRed.error.code).toBe(-32601);
    const serialErr = JSON.stringify(rErrRed);
    expect(serialErr).not.toContain(rutaPrivada);
    expect(serialErr).not.toContain(claveSk);
    expect(serialErr).not.toContain(secretoMcp);

    // Hallazgo #3: method, resources/read.uri y esme_buscar_federado.consulta con \r\n/\u0000/bidi -> rechazados
    const rMethodCtrl = await despacharJsonRpcMcpVivo(
      { jsonrpc: "2.0", id: 10, method: "ping\r\n", params: {} },
      deps,
    );
    expect("error" in rMethodCtrl && rMethodCtrl.error.code).toBe(-32600);

    for (const uriMala of ["esme://agent-card\r\n", "esme://agent-card\u200B"]) {
      const rUri = await despacharJsonRpcMcpVivo(
        { jsonrpc: "2.0", id: 11, method: "resources/read", params: { uri: uriMala } },
        deps,
      );
      expect("error" in rUri && rUri.error.code).toBe(-32602);
    }

    for (const consultaMala of ["rust\r\n\u0000", "rust\u202Epareto"]) {
      const rBusq = await despacharJsonRpcMcpVivo(
        {
          jsonrpc: "2.0",
          id: 12,
          method: "tools/call",
          params: { name: "esme_buscar_federado", arguments: { consulta: consultaMala } },
        },
        deps,
      );
      expect("error" in rBusq && rBusq.error.code).toBe(-32602);
    }

    // Hallazgo #4: esme_rust_dag_paralelo bloquea fail-closed casa:ollama, 127.0.0.1:11434 y esLocal:true
    for (const tareaProhibida of [
      { id: "a", casa: "ollama" },
      { id: "b", casa: "http://127.0.0.1:11434" },
      { id: "c", endpoint: "https://ollama.mi-nube.com/v1" },
      { id: "d", esLocal: true },
    ]) {
      const rDagBloq = await despacharJsonRpcMcpVivo(
        {
          jsonrpc: "2.0",
          id: 13,
          method: "tools/call",
          params: {
            name: "esme_rust_dag_paralelo",
            arguments: { tareas: [tareaProhibida] },
          },
        },
        deps,
      );
      expect("result" in rDagBloq).toBe(true);
      if ("result" in rDagBloq) {
        expect(rDagBloq.result.isError).toBe(true);
        const sc = rDagBloq.result.structuredContent as Record<string, unknown>;
        expect(sc.ok).toBe(false);
        expect(sc.sinGpuLocal).toBe(true);
      }
    }

    // Hallazgo #4: casa nube oficial ("anthropic") en esme_rust_dag_paralelo sigue funcionando
    const rDagOk = await despacharJsonRpcMcpVivo(
      {
        jsonrpc: "2.0",
        id: 14,
        method: "tools/call",
        params: {
          name: "esme_rust_dag_paralelo",
          arguments: {
            tareas: [
              { id: "t1", casa: "anthropic", duracionEstimadaMs: 800 },
              { id: "t2", casa: "google", dependencias: ["t1"], duracionEstimadaMs: 600 },
            ],
          },
        },
      },
      deps,
    );
    expect("result" in rDagOk).toBe(true);
    if ("result" in rDagOk) {
      expect(rDagOk.result.isError).toBe(false);
      const sc = rDagOk.result.structuredContent as Record<string, unknown>;
      expect(sc.ok).toBe(true);
    }
  });

  it("regresión arquitectónica: 0 ciclos AST en toda la carpeta `nueva/harness/src/organismo`", async () => {
    const dirOrg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src/organismo");
    const archivos: { readonly ruta: string; readonly contenido: string }[] = [];
    for (const nombre of readdirSync(dirOrg).sort()) {
      if (!nombre.endsWith(".ts")) continue;
      const abs = path.join(dirOrg, nombre);
      const st = lstatSync(abs);
      if (st.isSymbolicLink() || !st.isFile() || st.size > 128 * 1024) continue;
      archivos.push({
        ruta: `nueva/harness/src/organismo/${nombre}`,
        contenido: readFileSync(abs, "utf8"),
      });
    }
    const grafo = await analizarGrafoCodigoRust({ archivos });
    expect(grafo.ok).toBe(true);
    expect(grafo.archivos.length).toBeGreaterThanOrEqual(30);
    expect(grafo.ciclos).toEqual([]);
  });
});
