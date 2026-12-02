import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cargarModeloPreferido,
  CLAVE_MODELO_PREFERIDO_V3,
  guardarModeloPreferido,
  MODELOS_CENTRO_BASE_R34,
  obtenerEsfuerzosDeModelo,
  resolverEsfuerzoValidoDeModelo,
  SUSCRIPCIONES_DEMO_R34,
} from "../catalogo-modelos-ui";
import { crearClienteVivo, type EstadoActualizacionV3 } from "../cliente-vivo";
import { CronoTurnoVivo, formatearDuracionTurno } from "../componentes/CronoTurnoVivo";
import { ModalSuscripcionesYModelos } from "../componentes/ModalSuscripcionesYModelos";
import { SelectorModeloNyx } from "../componentes/SelectorModeloNyx";
import { WidgetActualizacionBase } from "../componentes/WidgetActualizacionBase";
import { EsmeEstudioV3 } from "../EsmeEstudioV3";
import { IconoCasa } from "../IconosCasa";
import { PALETAS_ESTUDIO } from "../paleta-estudio";
import { cargarSesionesPersistentes, guardarSesionesPersistentes } from "../sesiones-persistentes";

const PAL = PALETAS_ESTUDIO.atardecer;

describe("Ronda 34 (v3.34.0) — Centro de Modelos, Suscripciones, Cronómetro Vivo y Actualización 1-Clic", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("Prueba 1 (IconosCasa + catalogo-modelos-ui): renderiza mistral/groq/openrouter oficiales, valida los 13 modelos con esfuerzos específicos y persiste selección segura", () => {
    const { container } = render(
      <div>
        <IconoCasa casa="mistral" tamano={16} />
        <IconoCasa casa="groq" tamano={16} />
        <IconoCasa casa="openrouter" tamano={16} />
      </div>,
    );
    expect(container.querySelectorAll("svg")).toHaveLength(3);
    expect(container.querySelectorAll("svg path").length).toBeGreaterThanOrEqual(3);

    expect(MODELOS_CENTRO_BASE_R34).toHaveLength(13);
    const opus = MODELOS_CENTRO_BASE_R34.find((m) => m.id === "anthropic/claude-opus-4")!;
    const o3 = MODELOS_CENTRO_BASE_R34.find((m) => m.id === "openai/o3")!;
    const gpt41 = MODELOS_CENTRO_BASE_R34.find((m) => m.id === "openai/gpt-4.1")!;
    const grok3 = MODELOS_CENTRO_BASE_R34.find((m) => m.id === "xai/grok-3")!;
    const auto = MODELOS_CENTRO_BASE_R34.find((m) => m.id === "esme/auto")!;

    expect(obtenerEsfuerzosDeModelo(opus).map((e) => e.id)).toEqual(["minimal", "low", "medium", "high", "max"]);
    expect(obtenerEsfuerzosDeModelo(o3).map((e) => e.id)).toEqual(["low", "medium", "high", "xhigh"]);
    expect(obtenerEsfuerzosDeModelo(gpt41).map((e) => e.id)).toEqual(["directo"]);
    expect(obtenerEsfuerzosDeModelo(grok3).map((e) => e.id)).toEqual(["fast", "expert", "heavy"]);
    expect(obtenerEsfuerzosDeModelo(auto).map((e) => e.id)).toEqual(["rapido", "equilibrado", "profundo", "sin_limite"]);
    expect(resolverEsfuerzoValidoDeModelo(gpt41, "heavy").id).toBe("directo");

    expect(guardarModeloPreferido({ modeloId: "xai/grok-3", esfuerzoId: "heavy" })).toBe(true);
    expect(cargarModeloPreferido()).toEqual({ modeloId: "xai/grok-3", esfuerzoId: "heavy" });
    expect(window.localStorage.getItem(CLAVE_MODELO_PREFERIDO_V3)).not.toContain("token");
    expect(guardarModeloPreferido({ modeloId: "../bad", esfuerzoId: "high" })).toBe(false);
  });

  it("Prueba 2 (SelectorModeloNyx rediseñado): 0 Wilson falsos, abre hacia abajo en portada, cambia esfuerzos por modelo y abre Suscripciones", () => {
    const onSel = vi.fn();
    const onAbrirSus = vi.fn();
    const { rerender } = render(
      <SelectorModeloNyx
        modelosCentro={MODELOS_CENTRO_BASE_R34}
        modeloId="anthropic/claude-opus-4"
        esfuerzoModeloId="high"
        paleta={PAL}
        abrirHaciaAbajo={true}
        onSeleccionarModeloYEsfuerzo={onSel}
        onAbrirSuscripciones={onAbrirSus}
      />,
    );

    fireEvent.click(screen.getByTestId("selector-modelo"));
    const menu = screen.getByTestId("menu-modelos");
    expect(menu.className).toContain("top-full");
    expect(menu.textContent).not.toMatch(/\d+%/);
    expect(screen.getByTestId("selector-esfuerzo-modelo").textContent).toContain("output_config.effort=high");

    // Filtrar por búsqueda y elegir Grok 3
    fireEvent.change(screen.getByTestId("buscar-modelos-input"), { target: { value: "grok" } });
    fireEvent.click(screen.getByTestId("opcion-modelo-xai/grok-3"));
    expect(onSel).toHaveBeenCalledWith("xai/grok-3", "expert");

    // Al cambiar a Grok 3, los esfuerzos cambian dinámicamente a Fast / Expert / Heavy
    rerender(
      <SelectorModeloNyx
        modelosCentro={MODELOS_CENTRO_BASE_R34}
        modeloId="xai/grok-3"
        esfuerzoModeloId="expert"
        paleta={PAL}
        abrirHaciaAbajo={true}
        onSeleccionarModeloYEsfuerzo={onSel}
        onAbrirSuscripciones={onAbrirSus}
      />,
    );
    fireEvent.click(screen.getByTestId("opcion-esfuerzo-heavy"));
    expect(onSel).toHaveBeenCalledWith("xai/grok-3", "heavy");

    // Al cambiar a GPT-4.1 solo existe Directo
    rerender(
      <SelectorModeloNyx
        modelosCentro={MODELOS_CENTRO_BASE_R34}
        modeloId="openai/gpt-4.1"
        esfuerzoModeloId="directo"
        paleta={PAL}
        abrirHaciaAbajo={true}
        onSeleccionarModeloYEsfuerzo={onSel}
        onAbrirSuscripciones={onAbrirSus}
      />,
    );
    expect(screen.getByTestId("selector-esfuerzo-modelo").textContent).toContain("directo=directo");

    // Botón Suscripciones y claves API
    fireEvent.click(screen.getByTestId("btn-abrir-suscripciones"));
    expect(onAbrirSus).toHaveBeenCalledTimes(1);
  });

  it("Prueba 3 (ModalSuscripcionesYModelos): muestra suscripciones oficiales, registra BYOK con [SECRET_REDACTED] sin fugas, rechaza GPU local y cierra con Escape", async () => {
    const cliente = crearClienteVivo({ baseUrl: "" });
    const onRefrescar = vi.fn().mockResolvedValue(undefined);
    const onCerrar = vi.fn();

    render(
      <ModalSuscripcionesYModelos
        abierto={true}
        onCerrar={onCerrar}
        pal={PAL}
        cliente={cliente}
        suscripciones={SUSCRIPCIONES_DEMO_R34}
        onActualizarCentro={onRefrescar}
      />,
    );

    const modal = screen.getByTestId("modal-suscripciones-modelos");
    expect(modal.textContent).toContain("Claude Pro / Max");
    expect(modal.textContent).toContain("claude login");
    expect(modal.textContent).toContain("ChatGPT Plus / Pro");
    expect(modal.textContent).toContain("codex login");
    expect(modal.textContent).toContain("Google AI Pro / Ultra");
    expect(modal.textContent).toContain("gemini auth");

    fireEvent.click(screen.getByTestId("btn-recomprobar-suscripciones"));
    await waitFor(() => expect(onRefrescar).toHaveBeenCalledTimes(1));

    // Pestaña Claves API / BYOK: registrar clave nube sin fuga + bloqueo fail-closed de local
    fireEvent.click(screen.getByTestId("tab-claves-byok"));
    const canario = ["sk", "ant", "api03", "demoTest9876543210abcdef"].join("-");
    fireEvent.change(screen.getByTestId("modal-byok-id"), { target: { value: "xai/grok-3" } });
    fireEvent.change(screen.getByTestId("modal-byok-nombre"), { target: { value: "Grok 3 Nube" } });
    fireEvent.change(screen.getByTestId("modal-byok-proveedor"), { target: { value: "xai" } });
    fireEvent.change(screen.getByTestId("modal-byok-endpoint"), { target: { value: "https://api.x.ai/v1" } });
    fireEvent.change(screen.getByTestId("modal-byok-apikey"), { target: { value: canario } });
    fireEvent.click(screen.getByTestId("modal-byok-submit"));
    await waitFor(() => {
      expect(screen.getByTestId("modal-byok-ok").textContent).toContain("[SECRET_REDACTED]");
    });
    expect(document.body.textContent).not.toContain(canario);

    fireEvent.change(screen.getByTestId("modal-byok-endpoint"), { target: { value: "http://127.0.0.1:11434/v1" } });
    fireEvent.change(screen.getByTestId("modal-byok-apikey"), { target: { value: canario } });
    fireEvent.click(screen.getByTestId("modal-byok-submit"));
    await waitFor(() => {
      expect(screen.getByTestId("modal-byok-error").textContent).toMatch(/sinGpuLocal|prohibido|bloqueado|HTTPS/i);
    });

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCerrar).toHaveBeenCalledTimes(1);
  });

  it("Prueba 4 (CronoTurnoVivo + duración y esfuerzo persistidos): formatea tiempos, detiene cronómetro en reposo y sobrevive al recargar EsmeEstudioV3", async () => {
    expect(formatearDuracionTurno(400)).toBe("0.4 s");
    expect(formatearDuracionTurno(74_000)).toBe("1m 14s");

    const { rerender, unmount } = render(
      <CronoTurnoVivo trabajando={true} inicioMs={performance.now() - 1200} pal={PAL} />,
    );
    expect(screen.getByTestId("crono-turno-vivo").textContent).toMatch(/\d+\.\d s/);
    rerender(<CronoTurnoVivo trabajando={false} inicioMs={null} pal={PAL} />);
    expect(screen.queryByTestId("crono-turno-vivo")).toBeNull();
    unmount();

    const estudio = render(<EsmeEstudioV3 />);
    fireEvent.click(screen.getByTestId("toggle-razonamiento-profundo"));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Verifica duración y esfuerzo del turno R34" } });
    fireEvent.click(screen.getByTestId("enviar-mensaje"));

    await waitFor(() => {
      expect(screen.getByText("Demostración local")).toBeInTheDocument();
    });

    const guardadas = cargarSesionesPersistentes();
    const ultimaAsistente = guardadas
      .flatMap((s) => s.mensajes)
      .find((m) => m.rol === "asistente" && m.duracionMs !== undefined);
    expect(ultimaAsistente).toBeDefined();
    expect(typeof ultimaAsistente!.duracionMs).toBe("number");
    expect(ultimaAsistente!.esfuerzoUsado).toBeTruthy();
    expect(screen.getByTestId(`duracion-turno-${ultimaAsistente!.id}`)).toBeInTheDocument();
    estudio.unmount();
  });

  it("Prueba 5 (WidgetActualizacionBase): muestra versión v3.34, notas + Ed25519/SHA-256, comprueba/aplica/revierte y bloquea en Ley Directa", async () => {
    const cliente = crearClienteVivo({ baseUrl: "" });
    const estadoInicial: EstadoActualizacionV3 = {
      ok: true,
      versionActual: "3.34.0",
      canal: "empresa-estable",
      ultimaComprobacion: "2026-12-01T10:00:00.000Z",
      disponible: {
        version: "3.35.0",
        sha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
        firmaValida: true,
        notas: "Mejoras de rendimiento y centro de modelos.",
      },
      puedeRollback: true,
    };
    const onAct = vi.fn();

    const { rerender } = render(
      <WidgetActualizacionBase
        cliente={cliente}
        pal={PAL}
        actualizacion={estadoInicial}
        onActualizarEstado={onAct}
        leyVuelo="normal"
        estopActivo={false}
        versionEtiqueta="3.34"
      />,
    );

    const btn = screen.getByTestId("widget-actualizacion-base");
    expect(btn.textContent).toContain("Rust · v3.34");
    fireEvent.click(btn);

    const pop = screen.getByTestId("widget-act-popover");
    expect(pop.textContent).toContain("Ed25519 OK");
    expect(pop.textContent).toContain("SHA-256 e3b0c44298fc1c14");
    expect(pop.textContent).toContain("Mejoras de rendimiento");

    fireEvent.click(screen.getByTestId("widget-act-comprobar"));
    await waitFor(() => expect(screen.getByTestId("widget-act-estado")).toBeInTheDocument());

    fireEvent.click(screen.getByTestId("widget-act-aplicar"));
    await waitFor(() => {
      expect(screen.getByTestId("widget-act-estado").textContent).toContain("Actualizado");
    });

    fireEvent.click(screen.getByTestId("widget-act-revertir"));
    await waitFor(() => {
      expect(screen.getByTestId("widget-act-estado").textContent).toContain("Revertido");
    });

    // Bloqueo estricto en Ley Directa / E-STOP
    rerender(
      <WidgetActualizacionBase
        cliente={cliente}
        pal={PAL}
        actualizacion={estadoInicial}
        onActualizarEstado={onAct}
        leyVuelo="directa"
        estopActivo={true}
        versionEtiqueta="3.34"
        abiertoExterno={true}
      />,
    );
    expect(screen.getByTestId("widget-act-bloqueo-direct-law")).toBeInTheDocument();
    expect(screen.getByTestId("widget-act-aplicar")).toBeDisabled();
  });

  it("Prueba 6 (Composer sereno + ⌘K R34): SelectorModeloNyx visible directo, modos agrupados en details cerrado y ⌘K abre suscripciones y actualizador", async () => {
    render(<EsmeEstudioV3 />);

    expect(screen.getByTestId("selector-modelo")).toBeInTheDocument();
    const modoTrabajo = screen.getByTestId("selector-modo-trabajo") as HTMLDetailsElement;
    expect(modoTrabajo.open).toBe(false);

    // Ctrl+K -> "> suscripciones" abre el modal
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const input = await screen.findByTestId("paleta-cmdk-input");
    fireEvent.change(input, { target: { value: "> suscripciones" } });
    fireEvent.click(await screen.findByTestId("paleta-ejecutar-prefijo"));
    expect(await screen.findByTestId("modal-suscripciones-modelos")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });

    // Ctrl+K -> "> actualizar" abre el popover del actualizador
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const input2 = await screen.findByTestId("paleta-cmdk-input");
    fireEvent.change(input2, { target: { value: "> actualizar" } });
    fireEvent.click(await screen.findByTestId("paleta-ejecutar-prefijo"));
    expect(await screen.findByTestId("widget-act-popover")).toBeInTheDocument();
  });

  it("Prueba 7 (Cliente R34 fail-closed + sinGpuLocal): falla cerrado ante HTTP 403 y bloquea ollama, 127.0.0.1 y esfuerzos inválidos", async () => {
    const fetchBloqueado = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      json: async () => ({ error: "Denegado por política Direct Law" }),
    }) as unknown as typeof fetch;

    const clienteVivo = crearClienteVivo({
      baseUrl: "https://esme.local",
      tokenInicial: "tok-r34-test",
      fetchImpl: fetchBloqueado,
    });
    expect(clienteVivo.obtenerCentroModelos).toBeDefined();
    expect(clienteVivo.seleccionarModeloYEsfuerzo).toBeDefined();

    const resCentro = await clienteVivo.obtenerCentroModelos!();
    expect(resCentro.ok).toBe(false);
    expect(resCentro.error).toMatch(/403|Direct Law/i);

    const resSel403 = await clienteVivo.seleccionarModeloYEsfuerzo!({
      modeloId: "anthropic/claude-opus-4",
      esfuerzoId: "high",
    });
    expect(resSel403.ok).toBe(false);
    expect(resSel403.error).toMatch(/403|Direct Law/i);

    const clienteDemo = crearClienteVivo({ baseUrl: "" });
    const resOllama = await clienteDemo.seleccionarModeloYEsfuerzo!({
      modeloId: "ollama/llama3",
      esfuerzoId: "medium",
    });
    expect(resOllama.ok).toBe(false);
    expect(resOllama.error).toMatch(/sinGpuLocal/i);

    const resLoopback = await clienteDemo.seleccionarModeloYEsfuerzo!({
      modeloId: "http://127.0.0.1:11434/model",
      esfuerzoId: "medium",
    });
    expect(resLoopback.ok).toBe(false);

    const resEsfuerzoInvalido = await clienteDemo.seleccionarModeloYEsfuerzo!({
      modeloId: "openai/gpt-4.1",
      esfuerzoId: "heavy",
    });
    expect(resEsfuerzoInvalido.ok).toBe(false);
    expect(resEsfuerzoInvalido.error).toContain("directo");
  });

  it("Prueba 8 (Sellado Red-Team #1, #2, #3 + Visual r34-02): bloquea secretos/GPU/traversal en localStorage y cliente, conserva mistral/groq/openrouter, 1 solo POST y menu-modelos absolute", async () => {
    // #1: bloqueo fail-closed en guardarModeloPreferido y cargarModeloPreferido
    const canarioSecreto = ["sk", "ant", "api03", "FakeSecretValue1234567890ABCD"].join("-");
    const payloadsMalos = [
      canarioSecreto, "ollama/llama3", "localhost/qwen", "127.0.0.1/model", "0.0.0.0/v1",
      "10.0.0.5/v1", "100.64.0.1/v1", "gpu.lan/v1", "[fd00::1]", "a/../etc/passwd",
      "x/home/usuario/key", "__proto__", "constructor",
    ];
    for (const malo of payloadsMalos) {
      expect(guardarModeloPreferido({ modeloId: malo, esfuerzoId: "high" })).toBe(false);
      window.localStorage.setItem(CLAVE_MODELO_PREFERIDO_V3, JSON.stringify({ modeloId: malo, esfuerzoId: "high" }));
      expect(cargarModeloPreferido()).toBeNull();
    }
    expect(guardarModeloPreferido({ modeloId: "esme/auto", esfuerzoId: "__proto__" })).toBe(false);
    expect(guardarModeloPreferido({ modeloId: "esme/auto", esfuerzoId: "ollama" })).toBe(false);

    // #3 alineación catálogo + qwen en SUSCRIPCIONES_DEMO_R34
    expect(SUSCRIPCIONES_DEMO_R34.some((s) => s.casa === "qwen" && s.variableEntorno === "DASHSCOPE_API_KEY")).toBe(true);
    expect(MODELOS_CENTRO_BASE_R34.find((m) => m.id === "esme/auto")?.contextoK).toBe(1000);
    expect(MODELOS_CENTRO_BASE_R34.find((m) => m.id === "google/gemini-2.5-pro")?.esfuerzoPorDefecto).toBe("medium");
    const flash = MODELOS_CENTRO_BASE_R34.find((m) => m.id === "google/gemini-2.5-flash")!;
    expect([flash.esfuerzoPorDefecto, flash.costoEntradaPor1M, flash.costoSalidaPor1M]).toEqual(["low", 0.15, 0.6]);

    // #2a: mistral, groq y openrouter sobreviven en sesiones-persistentes
    guardarSesionesPersistentes([
      {
        id: "ses-r34-casas",
        titulo: "Casas R34",
        proyecto: "Esme v3",
        icono: "mensaje",
        actualizadaEnIso: new Date().toISOString(),
        mensajes: [
          { id: "m1", rol: "asistente", texto: "Mistral OK", casa: "mistral" },
          { id: "m2", rol: "asistente", texto: "Groq OK", casa: "groq" },
          { id: "m3", rol: "asistente", texto: "OpenRouter OK", casa: "openrouter" },
        ],
      },
    ]);
    const rec = cargarSesionesPersistentes();
    expect(rec[0]?.mensajes.map((m) => m.casa)).toEqual(["mistral", "groq", "openrouter"]);

    // #2b + Visual r34-02: 1 solo disparo de selección (sin doble POST) y menu-modelos con position: absolute
    const onSelPar = vi.fn();
    const onLegacy = vi.fn();
    render(
      <SelectorModeloNyx
        modelosCentro={MODELOS_CENTRO_BASE_R34}
        modeloId="esme/auto"
        esfuerzoModeloId="equilibrado"
        paleta={PAL}
        abrirHaciaAbajo={true}
        onSeleccionarModeloYEsfuerzo={onSelPar}
        onCambiarModelo={onLegacy}
      />,
    );
    fireEvent.click(screen.getByTestId("selector-modelo"));
    expect(screen.getByTestId("menu-modelos").style.position).toBe("absolute");
    fireEvent.click(screen.getByTestId("opcion-modelo-openai/o3"));
    expect(onSelPar).toHaveBeenCalledTimes(1);
    expect(onLegacy).not.toHaveBeenCalled();

    // #3 cliente: rechaza espacios/control crudos antes de trim + privados/CGNAT/IPv6/traversal
    const cli = crearClienteVivo({ baseUrl: "" });
    for (const req of [
      { modeloId: "  esme/auto\n  ", esfuerzoId: "equilibrado" },
      { modeloId: "esme/auto", esfuerzoId: "  equilibrado\n" },
      { modeloId: "100.64.0.1/v1", esfuerzoId: "medium" },
      { modeloId: "[fd00::1]", esfuerzoId: "medium" },
      { modeloId: "a/../etc/passwd", esfuerzoId: "medium" },
    ]) {
      expect((await cli.seleccionarModeloYEsfuerzo!(req)).ok).toBe(false);
    }
  });
});
