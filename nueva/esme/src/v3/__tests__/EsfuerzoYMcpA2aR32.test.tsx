// Ronda 32 (v3.32.0) — Pruebas del Dial «Esfuerzo Total» Pareto Rust #12,
// Enchufe Universal models.dev / BYOK (redacción estricta + fail-closed 0 GPU local),
// Inspector A2A v1.0 + Consola MCP 2025-06-18, Paleta ⌘K (> esfuerzo / > mcp), Isla 12 cap. y Cliente HTTP fail-closed.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { crearClienteVivo, type CatalogoModelosNubeClienteV3, type ClienteVivoV3 } from "../cliente-vivo";
import { validarModeloNubeClienteSinGpu } from "../cliente/datos-demo";
import { IslaDinamicaEsme } from "../componentes/IslaDinamicaEsme";
import { PaletaComandosViva } from "../componentes/PaletaComandosViva";
import { PanelEsfuerzoYMcpA2a } from "../componentes/PanelEsfuerzoYMcpA2a";
import { obtenerPresetAdn } from "../motor-adn-visual";
import { PALETAS_ESTUDIO } from "../paleta-estudio";

describe("Ronda 32 (v3.32.0) — Dial Esfuerzo Total, BYOK Nube, A2A v1.0 / MCP 2025-06-18, Paleta y Isla 12 cap.", () => {
  it("Prueba 1: PanelEsfuerzoYMcpA2a recorre los 4 niveles del Dial Esfuerzo Total (low -> xhigh) con Pareto 3D y 0 GPU local", async () => {
    const cliente = crearClienteVivo({ tokenInicial: null });
    render(<PanelEsfuerzoYMcpA2a cliente={cliente} pal={PALETAS_ESTUDIO.atardecer} />);

    const panel = screen.getByTestId("panel-esfuerzo-mcp-a2a");
    expect(panel.className).toContain("esme-hoja-editorial");
    expect(panel.textContent).toContain("0 GPU local");

    await waitFor(() => {
      expect(screen.getByTestId("pareto-resultado-vivo").textContent).toContain("medium");
    });

    fireEvent.click(screen.getByTestId("dial-esfuerzo-rapido"));
    await waitFor(() => {
      expect(screen.getByTestId("pareto-resultado-vivo").textContent).toContain("low");
    });

    fireEvent.click(screen.getByTestId("dial-esfuerzo-profundo"));
    await waitFor(() => {
      expect(screen.getByTestId("pareto-resultado-vivo").textContent).toContain("high");
    });

    fireEvent.click(screen.getByTestId("dial-esfuerzo-sin_limite"));
    await waitFor(() => {
      const txt = screen.getByTestId("pareto-resultado-vivo").textContent ?? "";
      expect(txt).toContain("xhigh");
      expect(txt).toContain("24");
    });
  });

  it("Prueba 2: Registro BYOK nube redacta la clave ([SECRET_REDACTED] + SHA-256), limpia el input y jamás filtra el secreto al DOM", async () => {
    const cliente = crearClienteVivo({ tokenInicial: null });
    const claveCanario = ["sk", "byok", "r32", "secreto", "ui", "448822"].join("-");

    const { container } = render(
      <PanelEsfuerzoYMcpA2a cliente={cliente} pal={PALETAS_ESTUDIO.atardecer} />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("catalogo-modelos-nube-lista")).toBeTruthy();
    });

    fireEvent.change(screen.getByTestId("byok-id"), { target: { value: "xai/grok-3-nube" } });
    fireEvent.change(screen.getByTestId("byok-nombre"), { target: { value: "Grok 3 Nube" } });
    fireEvent.change(screen.getByTestId("byok-proveedor"), { target: { value: "xai" } });
    fireEvent.change(screen.getByTestId("byok-endpoint"), { target: { value: "https://api.x.ai/v1" } });
    fireEvent.change(screen.getByTestId("byok-apikey"), { target: { value: claveCanario } });
    fireEvent.click(screen.getByTestId("byok-submit"));

    await waitFor(() => {
      expect(screen.getByTestId("byok-resultado-ok").textContent).toContain("[SECRET_REDACTED]");
    });

    expect((screen.getByTestId("byok-apikey") as HTMLInputElement).value).toBe("");
    expect(container.innerHTML).not.toContain(claveCanario);
    expect(screen.getByTestId("byok-resultado-ok").textContent).toContain("SHA-256");
  });

  it("Prueba 3 (Red-Team BYOK): rechaza fail-closed proveedor local ollama y endpoint loopback 127.0.0.1", async () => {
    const cliente = crearClienteVivo({ tokenInicial: null });
    render(<PanelEsfuerzoYMcpA2a cliente={cliente} pal={PALETAS_ESTUDIO.atardecer} />);

    fireEvent.change(screen.getByTestId("byok-id"), { target: { value: "ollama/llama3" } });
    fireEvent.change(screen.getByTestId("byok-proveedor"), { target: { value: "ollama" } });
    fireEvent.change(screen.getByTestId("byok-endpoint"), {
      target: { value: "http://127.0.0.1:11434/v1" },
    });
    fireEvent.click(screen.getByTestId("byok-submit"));

    await waitFor(() => {
      expect(screen.getByTestId("byok-resultado-error").textContent).toMatch(/sinGpuLocal|bloqueado/i);
    });
  });

  it("Prueba 4: Inspector A2A v1.0 y Consola MCP 2025-06-18 muestran Agent Card (12 cap. Rust), tools/list y resources/list", async () => {
    const cliente = crearClienteVivo({ tokenInicial: null });
    render(<PanelEsfuerzoYMcpA2a cliente={cliente} pal={PALETAS_ESTUDIO.atardecer} />);

    fireEvent.click(screen.getByTestId("a2a-cargar-btn"));
    await waitFor(() => {
      const cardTxt = screen.getByTestId("a2a-card-resumen").textContent ?? "";
      expect(cardTxt).toContain("3.32.0");
      expect(cardTxt).toContain("protocolVersion 1.0");
      expect(cardTxt).toContain("12 cap. Rust");
    });

    fireEvent.click(screen.getByTestId("mcp-btn-tools"));
    await waitFor(() => {
      const salida = screen.getByTestId("mcp-consola-salida").textContent ?? "";
      expect(salida).toContain("esme_rust_esfuerzo_pareto");
      expect(salida).toContain("esme_estado_organismo");
    });

    fireEvent.click(screen.getByTestId("mcp-btn-resources"));
    await waitFor(() => {
      const salida = screen.getByTestId("mcp-consola-salida").textContent ?? "";
      expect(salida).toContain("esme://agent-card");
      expect(salida).toContain("esme://modelos/catalogo");
    });
  });

  it("Prueba 5: PaletaComandosViva reconoce prefijos > esfuerzo, > modelos, > a2a, > mcp y enruta resultados a mesa", async () => {
    const onEjecutarVivo = vi.fn();
    const onIr = vi.fn();
    render(
      <PaletaComandosViva
        abierta={true}
        onOpenChange={vi.fn()}
        pal={PALETAS_ESTUDIO.atardecer}
        modoInterfaz="cabina"
        adnActual={obtenerPresetAdn("atardecer")}
        onIrASuperficie={onIr}
        onCambiarModoInterfaz={vi.fn()}
        onAbrirPanelDerecho={vi.fn()}
        onEjecutarSuenio={vi.fn()}
        onActivarEstop={vi.fn()}
        onAbrirEstudioAdn={vi.fn()}
        onAplicarAdn={vi.fn()}
        onEjecutarComandoVivo={onEjecutarVivo}
      />,
    );

    const input = screen.getByTestId("paleta-cmdk-input");
    fireEvent.change(input, { target: { value: "> esfuerzo profundo" } });
    fireEvent.click(await screen.findByTestId("paleta-ejecutar-prefijo"));
    expect(onEjecutarVivo).toHaveBeenCalledWith({ tipo: "esfuerzo", argumento: "profundo" });

    fireEvent.change(input, { target: { value: "> mcp tools/list" } });
    fireEvent.click(await screen.findByTestId("paleta-ejecutar-prefijo"));
    expect(onEjecutarVivo).toHaveBeenCalledWith({ tipo: "mcp", argumento: "tools/list" });
  });

  it("Prueba 6: IslaDinamicaEsme muestra 13 cap. Rust por defecto y cliente R32 falla cerrado ante HTTP 403", async () => {
    render(
      <IslaDinamicaEsme
        pal={PALETAS_ESTUDIO.atardecer}
        trabajando={false}
        estadoTexto="Listo"
        superficie="estudio"
        modoConexion="vivo"
        leyCorta="Normal"
        estopActivo={false}
        onAbrirPaleta={vi.fn()}
        onIrASuperficie={vi.fn()}
      />,
    );
    expect(screen.getByTestId("isla-dinamica-esme").textContent).toContain("Rust 5 µs · 13 cap. · 0 GPU");

    const fetch403: typeof fetch = async () =>
      new Response(JSON.stringify({ ok: false, error: "Prohibido en Ley Directa" }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      });
    const clienteVivo = crearClienteVivo({
      tokenInicial: ["ficha", "r32", "test"].join("-"),
      baseUrl: "http://127.0.0.1:8787",
      fetchImpl: fetch403,
    });

    const rEsf = await clienteVivo.evaluarEsfuerzoPareto!({ nivelEsfuerzo: "profundo" });
    expect(rEsf.ok).toBe(false);
    expect(rEsf.error).toContain("Ley Directa");

    const rByok = await clienteVivo.registrarModeloByokNube!({
      id: "xai/grok-3",
      nombre: "Grok 3",
      proveedor: "xai",
      endpointBase: "https://api.x.ai/v1",
    });
    expect(rByok.ok).toBe(false);
    expect(rByok.error).toContain("Ley Directa");

    const rMcp = await clienteVivo.invocarMcpEsme!({ method: "tools/list" });
    expect(rMcp.ok).toBe(false);
    expect(rMcp.error?.message).toContain("Ley Directa");
  });

  it("Prueba 7 (Regresión Hallazgo #1): acepta IDs con 's' (claude-sonnet-4, deepseek-chat), rechaza espacios/bidi y sella SSRF/IPv6/puertos sin falsos positivos", async () => {
    const cliente = crearClienteVivo({ tokenInicial: null });

    // IDs válidos que antes eran rechazados por la regex corrompida sin backslash (`\s` -> `s`)
    for (const caso of [
      { id: "anthropic/claude-sonnet-4", proveedor: "anthropic", endpointBase: "https://api.anthropic.com/v1" },
      { id: "deepseek/deepseek-chat", proveedor: "deepseek", endpointBase: "https://api.deepseek.com/v1" },
    ]) {
      const okRes = await cliente.registrarModeloByokNube!({
        id: caso.id,
        nombre: caso.id,
        proveedor: caso.proveedor,
        endpointBase: caso.endpointBase,
      });
      expect(okRes.ok, `Debe aceptar ${caso.id}`).toBe(true);
      expect(okRes.modelo?.id).toBe(caso.id);
    }

    // IDs inválidos con espacios, control o caracteres bidi/ZWSP
    for (const idMalo of ["xai/grok 3", "xai/grok\u202E3", "xai/grok\u200B3", "xai/grok\x073"]) {
      const badRes = await cliente.registrarModeloByokNube!({
        id: idMalo,
        nombre: "Malo",
        proveedor: "xai",
        endpointBase: "https://api.x.ai/v1",
      });
      expect(badRes.ok, `Debe rechazar ID ${JSON.stringify(idMalo)}`).toBe(false);
    }

    // Endpoints SSRF / IPv6 / IPv4 privado / puertos / userinfo / query / trailing dot / DNS locales bloqueados
    const bloqueados = [
      "https://172.20.0.1/v1",
      "https://[fd00::1]/v1",
      "https://[fe80::1]/v1",
      "https://[::ffff:127.0.0.1]/v1",
      "https://0.0.0.0/v1",
      "https://localhost./v1",
      "https://api.openai.com:11434/v1",
      "https://user:pass@api.openai.com/v1",
      "https://api.openai.com/v1?k=1",
      "https://gpu.lan/v1",
      "https://ollama.mi-nube.com/v1",
      "https://vllm.mi-nube.com/v1",
      "https://169.254.169.254/latest",
    ];
    for (const url of bloqueados) {
      const val = validarModeloNubeClienteSinGpu("xai", url);
      expect(val.permitido, `Debe bloquear ${url}`).toBe(false);
    }

    // Proveedores locales prohibidos (incl. localai)
    expect(validarModeloNubeClienteSinGpu("localai", "https://api.x.ai/v1").permitido).toBe(false);

    // SIN falsos positivos en dominios públicos que empiezan por 10 o fd
    expect(validarModeloNubeClienteSinGpu("xai", "https://10x.example.com/v1").permitido).toBe(true);
    expect(validarModeloNubeClienteSinGpu("xai", "https://fd-cloud.example.com/v1").permitido).toBe(true);
  });

  it("Prueba 8 (Contrato wire + Pulido Chrome 158): prioriza 'byok-sesion' tras 12 modelos, formatea latencia en s, limpia inputs BYOK, envuelve MCP y expone nucleoRustCapacidades: 12", async () => {
    const clienteDemo = crearClienteVivo({ tokenInicial: null });
    const cardDemo = await clienteDemo.obtenerAgentCardA2a!();
    expect(cardDemo.capabilities.nucleoRustCapacidades).toBe(12);

    // Simular respuesta real del backend: 12 modelos curados + 1 modelo con origen: "byok-sesion" al final
    const curados12 = Array.from({ length: 12 }, (_, i) => ({
      id: `nube/modelo-${i + 1}`,
      nombre: `Modelo Curado ${i + 1}`,
      proveedor: "openai",
      endpointBase: "https://api.openai.com/v1",
      costoEntradaPor1M: 1,
      costoSalidaPor1M: 4,
      costoPensamientoPor1M: 4,
      contextoMax: 128_000,
      salidaMax: 16_384,
      calidadBase: 0.9,
      latenciaBaseMs: 900,
      soportaRazonamiento: true,
      soportaHerramientas: true,
      soportaCodigo: true,
      origen: "catalogo-models-dev" as const,
    }));
    const catalogoWire: CatalogoModelosNubeClienteV3 = {
      ok: true,
      version: "3.32.0",
      sinGpuLocal: true,
      totalModelos: 13,
      totalByok: 1,
      modelos: [
        ...curados12,
        {
          ...curados12[0]!,
          id: "xai/grok-3-sesion",
          nombre: "Grok 3 Sesión",
          proveedor: "xai",
          endpointBase: "https://api.x.ai/v1",
          origen: "byok-sesion",
          tieneClaveConfigurada: true,
          etiquetaClaveRedactada: "[SECRET_REDACTED]",
        },
      ],
    };

    const clienteMock: ClienteVivoV3 = {
      ...clienteDemo,
      obtenerCatalogoModelosNube: async () => catalogoWire,
      evaluarEsfuerzoPareto: async () => {
        const base = await clienteDemo.evaluarEsfuerzoPareto!({ nivelEsfuerzo: "profundo" });
        return {
          ...base,
          ganador: base.ganador
            ? { ...base.ganador, latenciaEstimadaMs: 4850 }
            : null,
          fronteraPareto: base.fronteraPareto.map((m, idx) =>
            idx === 0 ? { ...m, latenciaEstimadaMs: 4850 } : m,
          ),
        };
      },
    };

    render(<PanelEsfuerzoYMcpA2a cliente={clienteMock} pal={PALETAS_ESTUDIO.atardecer} />);

    // Inputs proveedor/endpoint inician vacíos con placeholders limpios
    const provInput = screen.getByTestId("byok-proveedor") as HTMLInputElement;
    const epInput = screen.getByTestId("byok-endpoint") as HTMLInputElement;
    expect(provInput.value).toBe("");
    expect(provInput.placeholder).toBe("xai");
    expect(epInput.value).toBe("");
    expect(epInput.placeholder).toBe("https://api.x.ai/v1");

    // Modelo `byok-sesion` aparece visible en la parte superior con su badge BYOK aunque haya 12 curados delante
    await waitFor(() => {
      expect(screen.getByTestId("badge-byok-xai/grok-3-sesion").textContent).toContain("BYOK");
      expect(screen.getByTestId("catalogo-modelos-nube-lista").textContent).toContain("Grok 3 Sesión");
    });

    // Latencia >= 1000 ms se formatea en segundos (4.85 s)
    await waitFor(() => {
      expect(screen.getByTestId("pareto-resultado-vivo").textContent).toContain("4.85 s");
    });

    // Consola MCP envuelve texto sin desbordar
    fireEvent.click(screen.getByTestId("mcp-btn-tools"));
    await waitFor(() => {
      const pre = screen.getByTestId("mcp-consola-salida");
      expect(pre.className).toContain("whitespace-pre-wrap");
      expect(pre.className).toContain("break-words");
    });
  });

  it("Prueba 9 (Pulido Chrome 158): IslaDinamicaEsme muestra Bench 18/18 y PaletaComandosViva incluye > esfuerzo y > mcp en pie", () => {
    render(
      <IslaDinamicaEsme
        pal={PALETAS_ESTUDIO.atardecer}
        trabajando={false}
        estadoTexto="Listo"
        superficie="estudio"
        modoConexion="vivo"
        leyCorta="Normal"
        estopActivo={false}
        onAbrirPaleta={vi.fn()}
        onIrASuperficie={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByTestId("isla-dinamica-esme").querySelector("button")!);
    expect(screen.getByTestId("isla-accion-mesa").textContent).toContain("Bench 22/22");

    render(
      <PaletaComandosViva
        abierta={true}
        onOpenChange={vi.fn()}
        pal={PALETAS_ESTUDIO.atardecer}
        modoInterfaz="cabina"
        adnActual={obtenerPresetAdn("atardecer")}
        onIrASuperficie={vi.fn()}
        onCambiarModoInterfaz={vi.fn()}
        onAbrirPanelDerecho={vi.fn()}
        onEjecutarSuenio={vi.fn()}
        onActivarEstop={vi.fn()}
        onAbrirEstudioAdn={vi.fn()}
        onAplicarAdn={vi.fn()}
      />,
    );
    expect(document.body.textContent).toContain("> esfuerzo");
    expect(document.body.textContent).toContain("> mcp");
  });
});
