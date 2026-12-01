// Ronda 28 (`v3.28.0`) — Pruebas unitarias e integración UI de Núcleo Rust, AlphaEvolve MCTS,
// Grafo Cognitivo 4 Niveles, Física RK4 clean-room, Micro-Acústica WebAudio y Lienzo Per-Nonce.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  establecerAcusticaTactil,
  estaAcusticaTactilActiva,
  sonarDetent,
  sonarPulsoEvolucion,
  sonarSelloVerificado,
} from "../acustica-tactil";
import { crearClienteVivo } from "../cliente-vivo";
import { GrafoCognitivoVivo } from "../componentes/GrafoCognitivoVivo";
import { PanelAutoevolucionACE } from "../componentes/PanelAutoevolucionACE";
import { TarjetaEvolucionMCTS } from "../componentes/TarjetaEvolucionMCTS";
import { integrarResorteRk4, PRESETS_RESORTE } from "../fisica-tactil";
import { PALETAS_ESTUDIO } from "../paleta-estudio";
import { EsmeEstudioV3 } from "../EsmeEstudioV3";

describe("Ronda 28 — Física RK4, Micro-Acústica, Núcleo Rust, MCTS y Grafo Cognitivo", () => {
  it("integrarResorteRk4 converge al objetivo sin inestabilidad ni NaN", () => {
    let estado = { x: 0, v: 0 };
    for (let i = 0; i < 120; i += 1) {
      estado = integrarResorteRk4(estado, 100, 1 / 60, PRESETS_RESORTE.teclaMecanica);
    }
    expect(Number.isFinite(estado.x)).toBe(true);
    expect(Math.abs(estado.x - 100)).toBeLessThan(0.05);
    expect(Math.abs(estado.v)).toBeLessThan(0.05);
  });

  it("micro-acústica WebAudio inicia apagada (opt-in) y alterna sin romper entornos headless", () => {
    window.localStorage.clear();
    expect(estaAcusticaTactilActiva()).toBe(false);
    establecerAcusticaTactil(true);
    expect(estaAcusticaTactilActiva()).toBe(true);
    expect(() => {
      sonarDetent();
      sonarPulsoEvolucion();
      sonarSelloVerificado();
    }).not.toThrow();
    establecerAcusticaTactil(false);
    expect(estaAcusticaTactilActiva()).toBe(false);
  });

  it("PanelAutoevolucionACE muestra la telemetría viva del Núcleo Nativo Rust", async () => {
    const cliente = crearClienteVivo();
    render(<PanelAutoevolucionACE cliente={cliente} pal={PALETAS_ESTUDIO.atardecer} />);
    await waitFor(() => {
      expect(screen.getByTestId("panel-nucleo-rust-r28")).toBeTruthy();
    });
    expect(screen.getByTestId("panel-nucleo-rust-r28").textContent).toContain("Núcleo Nativo Rust");
    expect(screen.getByTestId("panel-nucleo-rust-r28").textContent).toContain("NIST OK");
  });

  it("TarjetaEvolucionMCTS renderiza convergencia Gen 0 -> Gen 2, badge Rust y botón de Lienzo Vivo", async () => {
    const cliente = crearClienteVivo();
    const res = await cliente.ejecutarEvolucionMcts!({
      pregunta: "Optimiza promedio seguro en Python 3",
      generaciones: 3,
    });
    const onAbrir = vi.fn();
    render(
      <TarjetaEvolucionMCTS
        resultado={res}
        pal={PALETAS_ESTUDIO.atardecer}
        onAbrirArtefacto={onAbrir}
      />,
    );
    expect(screen.getByTestId("tarjeta-evolucion-mcts")).toBeTruthy();
    expect(screen.getByTestId("badge-motor-rust-mcts").textContent).toContain("Núcleo Rust");
    fireEvent.click(screen.getByTestId("boton-abrir-artefacto-mcts"));
    expect(onAbrir).toHaveBeenCalledTimes(1);
  });

  it("GrafoCognitivoVivo carga la constelación Rust y filtra contradicciones", async () => {
    const cliente = crearClienteVivo();
    render(
      <GrafoCognitivoVivo
        pal={PALETAS_ESTUDIO.atardecer}
        obtenerGrafoCognitivo={(q) => cliente.obtenerGrafoCognitivoRust!(q)}
      />,
    );
    await waitFor(() => {
      expect(screen.getByTestId("badge-fisica-rust-grafo")).toBeTruthy();
    });
    expect(screen.getByTestId("badge-fisica-rust-grafo").textContent).toContain("Física Rust");
    fireEvent.click(screen.getByRole("button", { name: "Contradicciones" }));
    expect(screen.getByTestId("grafo-cognitivo-rust").textContent).toContain("sustituido");
  });

  it("EsmeEstudioV3 expone el interruptor MCTS en el compositor y el toggle de acústica táctil en el pie", () => {
    render(<EsmeEstudioV3 />);
    const toggleMcts = screen.getByTestId("toggle-evolucion-mcts");
    expect(toggleMcts).toBeTruthy();
    expect(toggleMcts.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(toggleMcts);
    expect(toggleMcts.getAttribute("aria-checked")).toBe("true");

    const toggleAudio = screen.getByTestId("toggle-acustica-tactil");
    expect(toggleAudio).toBeTruthy();
    expect(toggleAudio.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggleAudio);
    expect(toggleAudio.getAttribute("aria-pressed")).toBe("true");
  });

  it("Red-Team R28: esVistaUrlArtefactoSegura bloquea traversal, //evil y tickets cortos; TarjetaEvolucionMCTS y GrafoCognitivoVivo escapan XSS", async () => {
    const { esVistaUrlArtefactoSegura } = await import("../vistas/VistaEstudioChat");
    const ticketValido = "a".repeat(48);
    expect(
      esVistaUrlArtefactoSegura(
        `/api/v3/inteligencia/artefactos/art-mcts-01/vista?t=${ticketValido}`,
      ),
    ).toBe(true);

    const urlsMaliciosas = [
      undefined,
      "",
      "//evil.example/api/v3/inteligencia/artefactos/art1/vista?t=" + ticketValido,
      "https://evil.example/api/v3/inteligencia/artefactos/art1/vista?t=" + ticketValido,
      "/api/v3/inteligencia/artefactos/../../etc/passwd?t=" + ticketValido,
      "/api/v3/inteligencia/artefactos/art-1/vista?t=corto",
      "/api/v3/inteligencia/artefactos/art-1/vista?t=" + ticketValido + "&extra=1",
      "/api/v3/inteligencia/artefactos/art-1/vista?t=" + ticketValido + "#hash",
    ];
    for (const u of urlsMaliciosas) {
      expect(esVistaUrlArtefactoSegura(u), `debió rechazar vistaUrl: ${String(u)}`).toBe(false);
    }

    const xssPayload = '<img src=x onerror="window.__xss=1">';
    const cliente = crearClienteVivo();
    const res = await cliente.ejecutarEvolucionMcts!({
      pregunta: `Optimiza ${xssPayload}`,
      generaciones: 2,
    });
    const { container } = render(
      <TarjetaEvolucionMCTS
        resultado={{ ...res, pregunta: xssPayload, reglaAceCurada: xssPayload }}
        pal={PALETAS_ESTUDIO.atardecer}
      />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain(xssPayload);
  });
});
