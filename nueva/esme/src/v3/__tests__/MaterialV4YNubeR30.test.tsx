// Ronda 30 (v3.30.0) — Pruebas del Sistema Material v4 + APCA Rust + Router Nube 0-GPU + Hojas Editoriales.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { crearClienteVivo } from "../cliente-vivo";
import { GrafoCognitivoVivo } from "../componentes/GrafoCognitivoVivo";
import { PanelAutoevolucionACE } from "../componentes/PanelAutoevolucionACE";
import { TarjetaEvolucionMCTS } from "../componentes/TarjetaEvolucionMCTS";
import { TarjetaSweAutonomo } from "../componentes/TarjetaSweAutonomo";
import { PALETAS_ESTUDIO } from "../paleta-estudio";

describe("Ronda 30 — Sistema Material v4, APCA Rust y Nube 0-GPU", () => {
  it("renderiza PanelAutoevolucionACE como hoja editorial con telemetría APCA Rust y Router Nube 0-GPU", async () => {
    const cliente = crearClienteVivo();
    render(<PanelAutoevolucionACE cliente={cliente} pal={PALETAS_ESTUDIO.atardecer} />);

    const panel = await screen.findByTestId("panel-autoevolucion-ace");
    expect(panel.className).toContain("esme-hoja-editorial");

    await waitFor(() => {
      expect(screen.getByTestId("panel-apca-y-nube-r30")).toBeTruthy();
    });
    const banda = screen.getByTestId("panel-apca-y-nube-r30");
    expect(banda.textContent).toContain("Contraste APCA Rust");
    expect(banda.textContent).toContain("Lc 98");
    expect(banda.textContent).toContain("Router Nube Multi-Casa");
    expect(banda.textContent).toContain("0 GPU");
    expect(panel.textContent).toContain("16 tareas reales");
  });

  it("renderiza TarjetaSweAutonomo con hoja editorial sin tarjetas anidadas y tabs segmentados", async () => {
    const cliente = crearClienteVivo();
    const resultado = await cliente.ejecutarSweAutonomo!({
      tarea: "Corregir margen_neto con denominador cero",
      lenguaje: "python",
    });
    const onAbrirArtefacto = vi.fn();

    render(
      <TarjetaSweAutonomo
        resultado={resultado}
        pal={PALETAS_ESTUDIO.atardecer}
        onAbrirArtefacto={onAbrirArtefacto}
      />,
    );

    const hoja = screen.getByTestId("tarjeta-swe-autonomo");
    expect(hoja.className).toContain("esme-hoja-editorial");
    expect(hoja.textContent).toContain("Diff verificado");
    expect(hoja.textContent).toContain("Impacto AST");

    fireEvent.click(screen.getByRole("tab", { name: /Impacto AST/i }));
    expect(hoja.textContent).toContain("finanzas/calculo.py");
  });

  it("renderiza TarjetaEvolucionMCTS como hoja editorial con pestañas Ramas MCTS y Código verificado", async () => {
    const cliente = crearClienteVivo();
    const resultado = await cliente.ejecutarEvolucionMcts!({
      pregunta: "Optimizar cálculo de promedios defensivos",
      dominio: "codigo",
    });

    render(<TarjetaEvolucionMCTS resultado={resultado} pal={PALETAS_ESTUDIO.atardecer} />);

    const hoja = screen.getByTestId("tarjeta-evolucion-mcts");
    expect(hoja.className).toContain("esme-hoja-editorial");

    fireEvent.click(screen.getByText("Código verificado"));
    expect(hoja.textContent).toContain("def resolver");
  });

  it("renderiza GrafoCognitivoVivo con hoja editorial y arcos curvos Bézier SVG", async () => {
    const cliente = crearClienteVivo();
    const { container } = render(
      <GrafoCognitivoVivo
        pal={PALETAS_ESTUDIO.atardecer}
        obtenerGrafoCognitivo={(q) => cliente.obtenerGrafoCognitivoRust!(q)}
      />,
    );

    const hoja = await screen.findByTestId("grafo-cognitivo-rust");
    expect(hoja.className).toContain("esme-hoja-editorial");

    await waitFor(() => {
      const caminos = container.querySelectorAll("svg path[d^='M ']");
      expect(caminos.length).toBeGreaterThanOrEqual(3);
    });
  });
});
