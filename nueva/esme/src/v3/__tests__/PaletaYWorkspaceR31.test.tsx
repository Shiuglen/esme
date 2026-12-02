// Ronda 31 (v3.31.0) — Pruebas de Isla Dinámica, Paleta ⌘K Viva (Raycast/Linear + Esc revert),
// Estudio Multi-Archivo + Compresor AST Rust, DAG Paralelo CPM y Grafo Cognitivo Pan/Drag/Pin.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { crearClienteVivo } from "../cliente-vivo";
import { EstudioMultiArchivoVivo } from "../componentes/EstudioMultiArchivoVivo";
import { GrafoCognitivoVivo } from "../componentes/GrafoCognitivoVivo";
import { IslaDinamicaEsme } from "../componentes/IslaDinamicaEsme";
import { PaletaComandosViva } from "../componentes/PaletaComandosViva";
import { PanelDagParaleloRust } from "../componentes/PanelDagParaleloRust";
import { obtenerPresetAdn } from "../motor-adn-visual";
import { PALETAS_ESTUDIO } from "../paleta-estudio";

describe("Ronda 31 — Isla Dinámica, Paleta ⌘K Viva, Compresor AST, DAG CPM y Grafo Interactivo", () => {
  it("IslaDinamicaEsme despliega telemetría Rust/0-GPU y dispara acciones rápidas", () => {
    const onPaleta = vi.fn();
    const onIr = vi.fn();
    render(
      <IslaDinamicaEsme
        pal={PALETAS_ESTUDIO.atardecer}
        trabajando={false}
        estadoTexto="Listo"
        superficie="estudio"
        modoConexion="vivo"
        leyCorta="Normal"
        estopActivo={false}
        onAbrirPaleta={onPaleta}
        onIrASuperficie={onIr}
      />,
    );

    const isla = screen.getByTestId("isla-dinamica-esme");
    expect(isla.textContent).toContain("Rust 5 µs · 13 cap. · 0 GPU");

    fireEvent.click(screen.getByTestId("isla-dinamica-toggle"));
    expect(screen.getByTestId("isla-dinamica-popover")).toBeTruthy();

    fireEvent.click(screen.getByTestId("isla-accion-paleta"));
    expect(onPaleta).toHaveBeenCalledTimes(1);
  });

  it("PaletaComandosViva ejecuta búsqueda federada Rust, comandos con prefijo > swe y revierte vista previa ADN al cerrar", async () => {
    const cliente = crearClienteVivo();
    const adnInicial = obtenerPresetAdn("atardecer");
    const onVistaPrevia = vi.fn();
    const onEjecutarVivo = vi.fn();
    const onOpenChange = vi.fn();

    render(
      <PaletaComandosViva
        abierta={true}
        onOpenChange={onOpenChange}
        pal={PALETAS_ESTUDIO.atardecer}
        modoInterfaz="cabina"
        adnActual={adnInicial}
        onIrASuperficie={vi.fn()}
        onCambiarModoInterfaz={vi.fn()}
        onAbrirPanelDerecho={vi.fn()}
        onEjecutarSuenio={vi.fn()}
        onActivarEstop={vi.fn()}
        onAbrirEstudioAdn={vi.fn()}
        onAplicarAdn={vi.fn()}
        onVistaPreviaAdn={onVistaPrevia}
        onBuscarFederado={(q) => cliente.buscarFederadoRust!(q)}
        onEjecutarComandoVivo={onEjecutarVivo}
      />,
    );

    // 1. Búsqueda federada Rust
    const input = screen.getByTestId("paleta-cmdk-input");
    fireEvent.change(input, { target: { value: "Rust" } });
    await waitFor(() => {
      expect(screen.getByTestId("paleta-resultados-federados")).toBeTruthy();
    });
    expect(screen.getByTestId("paleta-badge-rust-ms").textContent).toContain("µs");

    // 2. Hover sobre preset dispara vista previa y Escape revierte al ADN original
    fireEvent.change(input, { target: { value: "" } });
    const presetMarfil = await screen.findByTestId("cmdk-preset-marfil");
    fireEvent.mouseEnter(presetMarfil);
    expect(onVistaPrevia).toHaveBeenCalledWith(expect.objectContaining({ id: "marfil" }));

    fireEvent.keyDown(input, { key: "Escape" });
    await waitFor(() => {
      expect(onVistaPrevia).toHaveBeenLastCalledWith(adnInicial);
    });
  });

  it("PaletaComandosViva enruta accionSugerida canónica del servidor (ejecutar-dag -> enjambre)", async () => {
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
        onBuscarFederado={async () => ({
          ok: true,
          consulta: "dag",
          motorBusqueda: "rust-nativo",
          latenciaRustUs: 42,
          totalCandidatos: 1,
          resultados: [
            {
              id: "acc-dag",
              categoria: "accion-rapida",
              titulo: "Orquestador DAG Paralelo",
              subtitulo: "Planificar oleadas Kahn",
              puntajeRrf: 0.99,
              accionSugerida: "ejecutar-dag",
            },
          ],
        })}
      />,
    );

    fireEvent.change(screen.getByTestId("paleta-cmdk-input"), { target: { value: "dag" } });
    const item = await screen.findByText("Orquestador DAG Paralelo");
    fireEvent.click(item);
    expect(onIr).toHaveBeenCalledWith("enjambre");
  });

  it("EstudioMultiArchivoVivo cambia pestañas y comprime contexto AST en Rust ahorrando tokens", async () => {
    const cliente = crearClienteVivo();
    render(
      <EstudioMultiArchivoVivo
        pal={PALETAS_ESTUDIO.atardecer}
        onComprimirAst={(req) => cliente.comprimirContextoAst!(req)}
      />,
    );

    fireEvent.click(screen.getByTestId("tab-archivo-estudio-1"));
    expect((screen.getByTestId("editor-multiarchivo-textarea") as HTMLTextAreaElement).value).toContain(
      "generar_resumen",
    );

    fireEvent.click(screen.getByTestId("btn-comprimir-ast-estudio"));
    const res = await screen.findByTestId("resultado-compresion-ast");
    expect(res.textContent).toContain("Esqueleto AST");
    expect(res.textContent).toContain("tokens");
  });

  it("PanelDagParaleloRust ejecuta oleadas paralelas CPM y bloquea colisiones de escritura fail-closed", async () => {
    const cliente = crearClienteVivo();
    render(
      <PanelDagParaleloRust
        pal={PALETAS_ESTUDIO.atardecer}
        bloqueoLeyDirecta={false}
        onEjecutarDag={(req) => cliente.ejecutarDagParalelo!(req)}
      />,
    );

    fireEvent.click(screen.getByTestId("btn-ejecutar-dag-rust"));
    const cpm = await screen.findByTestId("dag-telemetria-cpm");
    expect(cpm.textContent).toContain("3 oleadas");
    expect(cpm.textContent).toContain("0 conflictos");
    expect(screen.getByTestId("dag-oleadas-grid").textContent).toContain("CRÍTICA");

    fireEvent.click(screen.getByTestId("btn-probar-colision-dag"));
    const bloqueo = await screen.findByTestId("dag-colision-bloqueada");
    expect(bloqueo.textContent).toContain("src/nucleo/compartido.ts");
  });

  it("GrafoCognitivoVivo soporta fijado (Pin) y reinicio interactivo sobre constelación Bézier", async () => {
    const cliente = crearClienteVivo();
    render(
      <GrafoCognitivoVivo
        pal={PALETAS_ESTUDIO.atardecer}
        obtenerGrafoCognitivo={(q) => cliente.obtenerGrafoCognitivoRust!(q)}
      />,
    );

    await screen.findByTestId("svg-grafo-cognitivo-interactivo");
    const btnPin = await screen.findByTestId("btn-pin-nodo-grafo");
    fireEvent.click(btnPin);
    fireEvent.click(screen.getByTestId("btn-reiniciar-vista-grafo"));
    expect(screen.getByTestId("grafo-cognitivo-rust")).toBeTruthy();
  });
});
