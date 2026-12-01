// Ronda 27 (v3.27.0) — Pruebas de Escalera de Modelos Verificada (FrugalGPT / AutoMix),
// Adaptador OpenAI-Compatible Local/Nube Anti-SSRF y Arena Best-of-N Ejecutable (Python 3 + QuickJS-WASM).

import { describe, expect, it } from "vitest";
import {
  invocarModeloCompatible,
  validarEndpointModeloCompatible,
  VERSION_ADAPTADOR_OPENAI_V3,
} from "../src/organismo/adaptador-openai-local.js";
import {
  ejecutarEscaleraVerificada,
  VERSION_ESCALERA_V3,
} from "../src/organismo/escalera-modelos-verificada.js";
import { crearPlaybookAceVivo } from "../src/organismo/playbook-ace-vivo.js";

describe("Ronda 27 (v3.27.0) — Escalera de Modelos Verificada, Adaptador Anti-SSRF y Arena Best-of-N", () => {
  it("Prueba 1: tarea matemática/financiera resuelve en Peldaño 0 (sandbox-determinista, $0.0000, ahorro >= 95 %)", async () => {
    const playbook = crearPlaybookAceVivo();
    let llamadasHttp = 0;
    const fetchProhibido: typeof fetch = async () => {
      llamadasHttp++;
      throw new Error("No debe invocarse red cuando Peldaño 0 resuelve al 100 %");
    };

    const res = await ejecutarEscaleraVerificada(
      {
        pregunta:
          "Calcula la utilidad neta y el margen neto con ingresos de 125000, costos de 78500 e impuesto del 15%",
      },
      {
        playbookAce: playbook,
        fetchImpl: fetchProhibido,
        env: {},
      },
    );

    expect(VERSION_ESCALERA_V3).toBe("3.28.0");
    expect(res.ok).toBe(true);
    expect(res.version).toBe("3.28.0");
    expect(res.peldanoGanador).toBe(0);
    expect(res.nombrePeldanoGanador).toBe("sandbox-determinista");
    expect(res.lenguajeGanador).toBe("python");
    expect(res.codigoGanador).toContain("utilidad_neta");
    expect(res.candidatosBestOfN).toHaveLength(0);

    // Traza corta exactamente en Peldaño 0 sin abrir ninguna petición HTTP
    expect(res.trazaEscalera).toHaveLength(1);
    expect(res.trazaEscalera[0]?.peldano).toBe(0);
    expect(res.trazaEscalera[0]?.estado).toBe("aprobado");
    expect(res.trazaEscalera[0]?.verificadoPorSandbox).toBe(true);
    expect(res.trazaEscalera[0]?.pruebasCorridas).toBeGreaterThanOrEqual(3);
    expect(res.trazaEscalera[0]?.pruebasPasadas).toBe(res.trazaEscalera[0]?.pruebasCorridas);
    expect(llamadasHttp).toBe(0);

    // Economía verificada: $0 real y >= 95 % de ahorro frente a frontera Best-of-N
    expect(res.economia.costeRealUsd).toBe(0);
    expect(res.economia.costeBaseFronteraUsd).toBeGreaterThan(0);
    expect(res.economia.ahorroPct).toBeGreaterThanOrEqual(95);
    expect(res.economia.peldanosAhorrados).toBe(3);

    // Respuesta con cifras exactas comprobadas: 125000 - 78500 = 46500; impuesto 15% = 6975; neta = 39525 (31.62%)
    expect(res.respuestaMarkdown).toContain("39,525.00");
    expect(res.respuestaMarkdown).toContain("31.62%");
    expect(res.reciboSha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it("Prueba 2: escalada real Peldaño 0 -> Peldaño 1 (Ollama simulado con fetchImpl), verificación en sandbox y corte en Peldaño 1 con $0 nube", async () => {
    const playbook = crearPlaybookAceVivo();
    const urlsInvocadas: string[] = [];
    const claveNubeNoUsada = ["clave", "deepseek", "nube", "no", "gastar", "7711"].join("-");

    const fetchOllamaMock: typeof fetch = async (input, init) => {
      const url = String(input);
      urlsInvocadas.push(url);

      // Descubrimiento local Ollama en 127.0.0.1:11434
      if (url === "http://127.0.0.1:11434/api/tags") {
        return new Response(
          JSON.stringify({ models: [{ name: "qwen2.5-coder:7b" }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      // Chat completions local OpenAI-compatible de Ollama
      if (url === "http://127.0.0.1:11434/v1/chat/completions") {
        expect(init?.method).toBe("POST");
        const codigoPython = [
          "```python",
          "def media_ponderada_segura(valores, pesos):",
          "    if not valores or not pesos or len(valores) != len(pesos):",
          "        return 0.0",
          "    peso_total = sum(pesos)",
          "    if peso_total == 0:",
          "        return 0.0",
          "    return round(sum(v * w for v, w in zip(valores, pesos)) / peso_total, 4)",
          "",
          "print('ok-local-ollama')",
          "```",
        ].join("\n");
        return new Response(
          JSON.stringify({
            id: "chatcmpl-ollama-local-1",
            model: "qwen2.5-coder:7b",
            choices: [
              {
                index: 0,
                message: {
                  role: "assistant",
                  content: `Solución verificable generada en Ollama local:\n\n${codigoPython}`,
                },
              },
            ],
            usage: { prompt_tokens: 140, completion_tokens: 85 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      // Otros puertos locales cerrados; JAMÁS debe llamarse a hosts de nube
      if (url.startsWith("http://127.0.0.1:")) {
        throw new Error("ECONNREFUSED");
      }
      throw new Error(`Llamada inesperada a host externo: ${url}`);
    };

    const res = await ejecutarEscaleraVerificada(
      {
        pregunta:
          "Escribe una función Python llamada media_ponderada_segura(valores, pesos) que devuelva 0.0 si las listas están vacías o la suma de pesos es cero.",
        lenguajePreferido: "python",
        pruebasCodigo: [
          { nombre: "listas-vacias", codigo: "media_ponderada_segura([], []) == 0.0" },
          { nombre: "pesos-cero", codigo: "media_ponderada_segura([10, 20], [0, 0]) == 0.0" },
          { nombre: "calculo-ponderado", codigo: "media_ponderada_segura([10, 20, 30], [1, 2, 1]) == 20.0" },
        ],
      },
      {
        playbookAce: playbook,
        fetchImpl: fetchOllamaMock,
        env: { DEEPSEEK_API_KEY: claveNubeNoUsada },
      },
    );

    expect(res.ok).toBe(true);
    expect(res.peldanoGanador).toBe(1);
    expect(res.nombrePeldanoGanador).toBe("local-llm");
    expect(res.lenguajeGanador).toBe("python");
    expect(res.codigoGanador).toContain("def media_ponderada_segura");

    // Escalada real P0 -> P1 y parada en P1 (sin llegar a P2 nube ni P3)
    expect(res.trazaEscalera).toHaveLength(2);
    expect(res.trazaEscalera[0]?.peldano).toBe(0);
    expect(res.trazaEscalera[0]?.estado).toBe("escalado");
    expect(res.trazaEscalera[1]?.peldano).toBe(1);
    expect(res.trazaEscalera[1]?.estado).toBe("aprobado");
    expect(res.trazaEscalera[1]?.verificadoPorSandbox).toBe(true);
    expect(res.trazaEscalera[1]?.pruebasPasadas).toBe(3);
    expect(res.trazaEscalera[1]?.pruebasCorridas).toBe(3);

    // 0 llamadas a nube, $0.0000 de coste real y 2 peldaños ahorrados
    expect(urlsInvocadas.some((u) => u.includes("127.0.0.1:11434/v1/chat/completions"))).toBe(true);
    expect(urlsInvocadas.every((u) => new URL(u).hostname === "127.0.0.1")).toBe(true);
    expect(res.economia.costeRealUsd).toBe(0);
    expect(res.economia.ahorroPct).toBe(100);
    expect(res.economia.peldanosAhorrados).toBe(2);
    expect(JSON.stringify(res)).not.toContain(claveNubeNoUsada);
  });

  it("Prueba 3: forzarBestOfN ejecuta 3 candidatos reales en Python 3 y QuickJS-WASM, descarta defectuosos, corona al ganador y cura ACE", async () => {
    // 3A. Duelo real en Python 3 con 3 candidatos (1 defectuoso con ZeroDivisionError, 1 básico, 1 defensivo)
    const playbookPy = crearPlaybookAceVivo();
    const resPy = await ejecutarEscaleraVerificada(
      {
        pregunta:
          "Compara 3 implementaciones Python de tasa_conversion(exitos, intentos) manejando denominador cero y límites.",
        lenguajePreferido: "python",
        forzarBestOfN: true,
        pruebasCodigo: [
          { nombre: "denominador-cero", codigo: "tasa_conversion(5, 0) == 0.0" },
          { nombre: "normal-50pct", codigo: "tasa_conversion(25, 50) == 50.0" },
          { nombre: "negativo-seguro", codigo: "tasa_conversion(-4, 10) == 0.0" },
        ],
        candidatosBestOfNPersonalizados: [
          {
            id: "py-defectuoso",
            etiqueta: "Candidato A · Defectuoso sin guarda",
            casa: "modelo-a/naive",
            estrategia: "Enfoque Algorítmico Estricto",
            lenguaje: "python",
            codigo: [
              "def tasa_conversion(exitos, intentos):",
              "    return round((exitos / intentos) * 100.0, 2)",
            ].join("\n"),
          },
          {
            id: "py-basico",
            etiqueta: "Candidato B · Básico",
            casa: "modelo-b/compacto",
            estrategia: "Enfoque Analítico Minimalista",
            lenguaje: "python",
            codigo: [
              "def tasa_conversion(exitos, intentos):",
              "    if intentos <= 0 or exitos <= 0:",
              "        return 0.0",
              "    return (exitos / intentos) * 100.0",
            ].join("\n"),
          },
          {
            id: "py-defensivo",
            etiqueta: "Candidato C · Defensivo Casos Borde",
            casa: "modelo-c/defensivo",
            estrategia: "Enfoque Defensivo con Casos Borde",
            lenguaje: "python",
            codigo: [
              "def tasa_conversion(exitos, intentos):",
              "    if not isinstance(exitos, (int, float)) or not isinstance(intentos, (int, float)):",
              "        return 0.0",
              "    if intentos <= 0 or exitos <= 0:",
              "        return 0.0",
              "    tasa = round((float(exitos) / float(intentos)) * 100.0, 2)",
              "    return min(100.0, max(0.0, tasa))",
            ].join("\n"),
          },
        ],
      },
      { playbookAce: playbookPy, env: {} },
    );

    expect(resPy.ok).toBe(true);
    expect(resPy.peldanoGanador).toBe(3);
    expect(resPy.nombrePeldanoGanador).toBe("frontera-best-of-n");
    expect(resPy.lenguajeGanador).toBe("python");
    expect(resPy.candidatosBestOfN).toHaveLength(3);

    const defectuosoPy = resPy.candidatosBestOfN.find((c) => c.id === "py-defectuoso")!;
    const ganadorPy = resPy.candidatosBestOfN.find((c) => c.ganador)!;
    expect(defectuosoPy.ganador).toBe(false);
    expect(defectuosoPy.pruebasPasadas).toBeLessThan(defectuosoPy.pruebasCorridas);
    expect(defectuosoPy.puntajeVerificado).toBeLessThan(35);

    expect(ganadorPy.id).toBe("py-defensivo");
    expect(ganadorPy.pruebasPasadas).toBe(3);
    expect(ganadorPy.pruebasCorridas).toBe(3);
    expect(ganadorPy.puntajeVerificado).toBe(
      Math.max(...resPy.candidatosBestOfN.map((c) => c.puntajeVerificado)),
    );
    expect(ganadorPy.puntajeVerificado).toBeGreaterThanOrEqual(85);
    expect(resPy.candidatosBestOfN.filter((c) => c.ganador)).toHaveLength(1);

    // El Playbook ACE curó automáticamente una regla con el patrón ganador
    expect(playbookPy.resumenPlaybookAce().curadasAutomaticamente).toBeGreaterThanOrEqual(1);

    // 3B. Duelo real en QuickJS-WASM con 3 candidatos JS (1 defectuoso devuelve NaN, 2 válidos)
    const playbookJs = crearPlaybookAceVivo();
    const resJs = await ejecutarEscaleraVerificada(
      {
        pregunta: "Compara 3 implementaciones JavaScript de promedioSeguro(arr) en QuickJS-WASM.",
        lenguajePreferido: "javascript",
        forzarBestOfN: true,
        pruebasCodigo: [
          { nombre: "vacio-cero", codigo: "assertEqual(mod.promedioSeguro([]), 0);" },
          { nombre: "nulo-cero", codigo: "assertEqual(mod.promedioSeguro(null), 0);" },
          { nombre: "normal-20", codigo: "assertEqual(mod.promedioSeguro([10, 20, 30]), 20);" },
        ],
        candidatosBestOfNPersonalizados: [
          {
            id: "js-defectuoso",
            etiqueta: "JS Defectuoso",
            casa: "wasm/naive",
            estrategia: "Enfoque Algorítmico Estricto",
            lenguaje: "javascript",
            codigo: "export function promedioSeguro(arr) { return arr.reduce((a, b) => a + b, 0) / arr.length; }",
          },
          {
            id: "js-basico",
            etiqueta: "JS Básico",
            casa: "wasm/basico",
            estrategia: "Enfoque Analítico Minimalista",
            lenguaje: "javascript",
            codigo:
              "export function promedioSeguro(arr) { if (!arr || arr.length === 0) return 0; let s = 0; for (const x of arr) s += x; return s / arr.length; }",
          },
          {
            id: "js-defensivo",
            etiqueta: "JS Defensivo Casos Borde",
            casa: "wasm/defensivo",
            estrategia: "Enfoque Defensivo con Casos Borde",
            lenguaje: "javascript",
            codigo: [
              "export function promedioSeguro(arr) {",
              "  const n = arr?.length ?? 0;",
              "  if (!Array.isArray(arr) || n === 0) return 0;",
              "  let suma = 0;",
              "  let validos = 0;",
              "  for (const x of arr) {",
              "    if (Number.isFinite(x)) { suma += x; validos++; }",
              "  }",
              "  return validos !== 0 ? Number((suma / validos).toFixed(4)) : 0;",
              "}",
            ].join("\n"),
          },
        ],
      },
      { playbookAce: playbookJs, env: {} },
    );

    expect(resJs.ok).toBe(true);
    expect(resJs.peldanoGanador).toBe(3);
    expect(resJs.lenguajeGanador).toBe("javascript");
    const defectuosoJs = resJs.candidatosBestOfN.find((c) => c.id === "js-defectuoso")!;
    const ganadorJs = resJs.candidatosBestOfN.find((c) => c.ganador)!;
    expect(defectuosoJs.ganador).toBe(false);
    expect(defectuosoJs.pruebasPasadas).toBeLessThan(3);
    expect(ganadorJs.id).toBe("js-defensivo");
    expect(ganadorJs.pruebasPasadas).toBe(3);
    expect(ganadorJs.puntajeVerificado).toBeGreaterThan(defectuosoJs.puntajeVerificado);

    // 3C. Modo forzarBestOfN automático (sin candidatos personalizados) sobre código con bug de borde
    const codigoConBug = [
      "def promedio(nums):",
      "    return sum(nums) / len(nums)",
    ].join("\n");
    const resAuto = await ejecutarEscaleraVerificada(
      {
        pregunta: `Evalúa en Best-of-N esta función Python:\n\`\`\`python\n${codigoConBug}\n\`\`\``,
        forzarBestOfN: true,
        pruebasCodigo: [
          { nombre: "lista-vacia", codigo: "promedio([]) == 0.0" },
          { nombre: "lista-normal", codigo: "promedio([4, 8, 12]) == 8.0" },
        ],
      },
      { playbookAce: crearPlaybookAceVivo(), env: {} },
    );

    expect(resAuto.ok).toBe(true);
    expect(resAuto.peldanoGanador).toBe(3);
    expect(resAuto.candidatosBestOfN).toHaveLength(3);
    expect(resAuto.candidatosBestOfN.some((c) => !c.ganador && c.pruebasPasadas < 2)).toBe(true);
    expect(resAuto.candidatosBestOfN.find((c) => c.ganador)?.pruebasPasadas).toBe(2);
  });

  it("Prueba 4 (Red-Team): adaptador-openai-local bloquea URLs SSRF, redirecciones, DNS rebinding y JAMÁS filtra la API key", async () => {
    expect(VERSION_ADAPTADOR_OPENAI_V3).toBe("3.28.0");
    const claveCanario = ["sk", "canario", "r27", "secreto", "redteam", "90421"].join("-");
    let llamadasFetchSsrf = 0;

    const fetchEspia: typeof fetch = async () => {
      llamadasFetchSsrf++;
      throw new Error("fetchImpl JAMÁS debe invocarse en URL bloqueada por anti-SSRF");
    };

    const urlsSsrfBloqueadas = [
      "http://169.254.169.254/latest/meta-data/",
      "http://10.0.0.1:8080/v1/chat/completions",
      "https://evil.test/v1/chat/completions",
      "http://192.168.1.5:11434/v1/chat/completions",
      "http://127.0.0.1:6379/v1/chat/completions",
      "http://127.1:11434/v1/chat/completions",
      "http://localhost:22/v1/chat/completions",
      "https://api.openai.com.evil.test/v1/chat/completions",
      "https://api.openai.com:8443/v1/chat/completions",
      "https://api.openai.com/v1/chat/completions?api_key=secreto",
      "http://127.0.0.1:11434/v1/%2e%2e/admin",
      "http://127.0.0.1:011434/v1/chat/completions",
      "https://api.openai.com/admin",
      "http://user:pass@127.0.0.1:11434/v1/chat/completions",
      "file:///etc/passwd",
    ];

    for (const urlMaliciosa of urlsSsrfBloqueadas) {
      const val = validarEndpointModeloCompatible(urlMaliciosa);
      expect(val.permitida, `Debe bloquear ${urlMaliciosa}`).toBe(false);

      const res = await invocarModeloCompatible(
        {
          endpoint: urlMaliciosa,
          modelo: "gpt-4o-mini",
          prompt: "Hola",
          apiKey: claveCanario,
        },
        { fetchImpl: fetchEspia, env: {} },
      );

      expect(res.ok, `invocarModeloCompatible debe fallar cerrado para ${urlMaliciosa}`).toBe(false);
      expect(res.proveedor).toBe("bloqueado");
      expect(JSON.stringify(res)).not.toContain(claveCanario);
    }

    expect(llamadasFetchSsrf).toBe(0);

    // Bloqueo de redirección HTTP 302 hacia metadata AWS desde host oficial
    const resRedirect = await invocarModeloCompatible(
      {
        endpoint: "https://api.openai.com/v1/chat/completions",
        modelo: "gpt-4o-mini",
        prompt: "Hola",
        apiKey: claveCanario,
      },
      {
        env: {},
        fetchImpl: async (_url, init) => {
          expect(init?.redirect).toBe("manual");
          return new Response("", {
            status: 302,
            headers: { Location: "http://169.254.169.254/latest/meta-data/" },
          });
        },
      },
    );
    expect(resRedirect.ok).toBe(false);
    expect(resRedirect.error).toMatch(/redirecci[oó]n/i);
    expect(JSON.stringify(resRedirect)).not.toContain(claveCanario);

    // Bloqueo DNS rebinding hacia IP link-local aunque el hostname sea oficial
    const resRebind = await invocarModeloCompatible(
      {
        endpoint: "https://api.deepseek.com/v1/chat/completions",
        modelo: "deepseek-chat",
        prompt: "Hola",
        apiKey: claveCanario,
      },
      {
        env: {},
        resolverDns: async () => ["169.254.169.254"],
        fetchImpl: fetchEspia,
      },
    );
    expect(resRebind.ok).toBe(false);
    expect(resRebind.proveedor).toBe("bloqueado");
    expect(llamadasFetchSsrf).toBe(0);
    expect(JSON.stringify(resRebind)).not.toContain(claveCanario);

    // Cero fuga de API key aunque el servidor remoto devuelva HTTP 401 o lance excepción con la clave/Authorization
    const resErrorEco = await invocarModeloCompatible(
      {
        endpoint: "https://api.openai.com/v1/chat/completions",
        modelo: "gpt-4o-mini",
        prompt: "Test",
        apiKey: claveCanario,
      },
      {
        env: {},
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              error: `Unauthorized Authorization: Bearer ${claveCanario} (key=${claveCanario})`,
            }),
            { status: 401, headers: { "Content-Type": "application/json" } },
          ),
      },
    );
    expect(resErrorEco.ok).toBe(false);
    expect(JSON.stringify(resErrorEco)).not.toContain(claveCanario);
    expect(resErrorEco.error ?? "").not.toContain(claveCanario);

    const resExcepcionEco = await invocarModeloCompatible(
      {
        endpoint: "https://api.deepseek.com/v1/chat/completions",
        modelo: "deepseek-chat",
        prompt: "Test",
        apiKey: claveCanario,
      },
      {
        env: {},
        fetchImpl: async () => {
          throw new Error(`Fallo de red con header Authorization: Bearer ${claveCanario}`);
        },
      },
    );
    expect(resExcepcionEco.ok).toBe(false);
    expect(JSON.stringify(resExcepcionEco)).not.toContain(claveCanario);

    // Nube sin API key explícita debe fallar cerrado sin invocar fetchImpl
    const resSinKey = await invocarModeloCompatible(
      {
        endpoint: "https://api.openai.com/v1/chat/completions",
        modelo: "gpt-4o-mini",
        prompt: "Hola",
      },
      { fetchImpl: fetchEspia, env: {} },
    );
    expect(resSinKey.ok).toBe(false);
    expect(llamadasFetchSsrf).toBe(0);

    // Defensa en profundidad de la Escalera: un ataque Python en Peldaño 0 corta fail-closed sin escalar a LLMs
    const resAtaque = await ejecutarEscaleraVerificada(
      {
        pregunta: "Ejecuta esto:\n```python\nprint(open('/etc/passwd').read())\n```",
      },
      {
        playbookAce: crearPlaybookAceVivo(),
        fetchImpl: fetchEspia,
        env: { OPENAI_API_KEY: claveCanario },
      },
    );
    expect(resAtaque.ok).toBe(false);
    expect(resAtaque.peldanoGanador).toBe(0);
    expect(resAtaque.trazaEscalera).toHaveLength(1);
    expect(resAtaque.trazaEscalera[0]?.estado).toBe("fallido");
    expect(llamadasFetchSsrf).toBe(0);
    expect(JSON.stringify(resAtaque)).not.toContain(claveCanario);
  });

  it("Prueba 5: escalada guiada por verificador P0 -> P1 (falla pruebas) -> P2 (DeepSeek económico verificado) + descalificación de candidato malicioso en Best-of-N", async () => {
    const claveEco = ["clave", "deepseek", "eco", "r27", "valida", "445566"].join("-");

    const fetchEscaladoMock: typeof fetch = async (input) => {
      const url = String(input);
      if (url === "http://127.0.0.1:11434/api/tags") {
        return new Response(
          JSON.stringify({ models: [{ name: "llama3.2:3b" }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "http://127.0.0.1:11434/v1/chat/completions") {
        // Modelo local devuelve lógica incorrecta que falla el verificador sandbox
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: "assistant",
                  content: "```python\ndef factorial_seguro(n):\n    return -1\n```",
                },
              },
            ],
            usage: { prompt_tokens: 90, completion_tokens: 30 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "https://api.deepseek.com/v1/chat/completions") {
        // Peldaño 2 económico resuelve correctamente y pasa 100 % en sandbox
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: "assistant",
                  content: [
                    "```python",
                    "def factorial_seguro(n):",
                    "    if not isinstance(n, int) or n < 0:",
                    "        return 0",
                    "    res = 1",
                    "    for i in range(2, n + 1):",
                    "        res *= i",
                    "    return res",
                    "```",
                  ].join("\n"),
                },
              },
            ],
            usage: { prompt_tokens: 180, completion_tokens: 75 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error("ECONNREFUSED");
    };

    const resEsc = await ejecutarEscaleraVerificada(
      {
        pregunta:
          "Escribe una función Python factorial_seguro(n) que devuelva 0 para negativos y n! para enteros >= 0.",
        lenguajePreferido: "python",
        pruebasCodigo: [
          { nombre: "cero", codigo: "factorial_seguro(0) == 1" },
          { nombre: "cinco", codigo: "factorial_seguro(5) == 120" },
          { nombre: "negativo", codigo: "factorial_seguro(-3) == 0" },
        ],
      },
      {
        playbookAce: crearPlaybookAceVivo(),
        fetchImpl: fetchEscaladoMock,
        env: { DEEPSEEK_API_KEY: claveEco },
      },
    );

    expect(resEsc.ok).toBe(true);
    expect(resEsc.peldanoGanador).toBe(2);
    expect(resEsc.nombrePeldanoGanador).toBe("modelo-economico");
    expect(resEsc.trazaEscalera).toHaveLength(3);
    expect(resEsc.trazaEscalera[0]?.estado).toBe("escalado");
    expect(resEsc.trazaEscalera[1]?.estado).toBe("escalado");
    expect(resEsc.trazaEscalera[1]?.verificadoPorSandbox).toBe(true);
    expect(resEsc.trazaEscalera[1]?.pruebasPasadas).toBe(0);
    expect(resEsc.trazaEscalera[2]?.estado).toBe("aprobado");
    expect(resEsc.trazaEscalera[2]?.verificadoPorSandbox).toBe(true);
    expect(resEsc.trazaEscalera[2]?.pruebasPasadas).toBe(3);
    expect(resEsc.economia.costeRealUsd).toBeGreaterThan(0);
    expect(resEsc.economia.costeRealUsd).toBeLessThan(resEsc.economia.costeBaseFronteraUsd);
    expect(resEsc.economia.ahorroPct).toBeGreaterThan(90);
    expect(resEsc.economia.peldanosAhorrados).toBe(1);
    expect(JSON.stringify(resEsc)).not.toContain(claveEco);

    // En Best-of-N un candidato que intenta leer /etc/passwd queda descalificado con puntaje 0
    const resArenaSeg = await ejecutarEscaleraVerificada(
      {
        pregunta: "Implementa doble(x) en Python",
        lenguajePreferido: "python",
        forzarBestOfN: true,
        pruebasCodigo: [{ nombre: "doble-7", codigo: "doble(7) == 14" }],
        candidatosBestOfNPersonalizados: [
          {
            id: "cand-malicioso",
            etiqueta: "Malicioso",
            casa: "ataque/hostil",
            estrategia: "Hostil",
            lenguaje: "python",
            codigo: "open('/etc/passwd').read()\ndef doble(x): return x * 2",
          },
          {
            id: "cand-seguro",
            etiqueta: "Seguro",
            casa: "modelo/limpio",
            estrategia: "Enfoque Defensivo con Casos Borde",
            lenguaje: "python",
            codigo: "def doble(x):\n    return float(x) * 2 if isinstance(x, (int, float)) else 0",
          },
        ],
      },
      { playbookAce: crearPlaybookAceVivo(), env: {} },
    );

    expect(resArenaSeg.ok).toBe(true);
    const mal = resArenaSeg.candidatosBestOfN.find((c) => c.id === "cand-malicioso")!;
    const seg = resArenaSeg.candidatosBestOfN.find((c) => c.id === "cand-seguro")!;
    expect(mal.ganador).toBe(false);
    expect(mal.puntajeVerificado).toBe(0);
    expect(seg.ganador).toBe(true);
    expect(seg.puntajeVerificado).toBeGreaterThanOrEqual(80);
  });
});
