// Ronda 24 (v3.24.0) — Pruebas del Copo de Nieve Prismático, Orquesta Multi-IA Interactiva,
// Laboratorio Políglota en Split-Pane (Python 3 · JS WASM · SQL + Red-Team) y BloqueRespuestaGenerativa.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EsmeEstudioV3 } from "../EsmeEstudioV3";

describe("Ronda 24 (v3.24.0) — Copo Prismático, Orquesta Interactiva, Laboratorio Políglota y Bloque Generativo", () => {
  it("muestra el Copo de Nieve Prismático y permite activar/desactivar proveedores en la Orquesta de portada", () => {
    render(<EsmeEstudioV3 />);

    const emblemas = screen.getAllByTestId("emblema-vivo-esme");
    expect(emblemas.some((el) => el.getAttribute("data-variante") === "copo-cristal-v24")).toBe(true);

    // ChatGPT arranca apagado; clic lo enciende en la orquesta
    const btnOpenAi = screen.getByTestId("insignia-proveedor-openai");
    expect(btnOpenAi).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(btnOpenAi);
    expect(btnOpenAi).toHaveAttribute("aria-pressed", "true");

    // Claude arranca encendido; clic lo pausa
    const btnClaude = screen.getByTestId("insignia-proveedor-anthropic");
    expect(btnClaude).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(btnClaude);
    expect(btnClaude).toHaveAttribute("aria-pressed", "false");
  });

  it("abre el Laboratorio Políglota en Split-Pane desde portada, ejecuta Python 3, SQL (tabla) y verifica bloqueo Red-Team", async () => {
    render(<EsmeEstudioV3 />);

    // Abrir vía botón Laboratorio del compositor
    fireEvent.click(screen.getByTestId("btn-abrir-laboratorio-composer"));
    expect(await screen.findByTestId("laboratorio-codigo-vivo")).toBeInTheDocument();

    // 1. Ejecutar Python 3
    fireEvent.click(screen.getByTestId("btn-ejecutar-laboratorio"));
    await waitFor(() => {
      expect(screen.getByTestId("lab-resultado-vivo")).toHaveTextContent(/Verificado/);
    });

    // 2. Cambiar a SQL y ejecutar -> muestra filas analíticas
    fireEvent.click(screen.getByTestId("lab-motor-sql"));
    fireEvent.click(screen.getByTestId("btn-ejecutar-laboratorio"));
    await waitFor(() => {
      expect(screen.getByTestId("lab-resultado-vivo")).toHaveTextContent(/sqlite-memoria/);
    });

    // 3. Probar plantilla Red-Team -> bloqueo seguro
    fireEvent.click(screen.getByTestId("lab-plantilla-py-redteam"));
    fireEvent.click(screen.getByTestId("btn-ejecutar-laboratorio"));
    await waitFor(() => {
      expect(screen.getByTestId("lab-resultado-vivo")).toHaveTextContent(/bloqueada de forma segura/i);
    });
  });

  it("renderiza BloqueRespuestaGenerativa con pestañas Síntesis, Debate entre Mentes y Radar tras una Superación", async () => {
    render(<EsmeEstudioV3 />);

    fireEvent.click(screen.getByTestId("toggle-superacion-viva"));
    fireEvent.change(screen.getByLabelText("Escribe una instrucción para Esme"), {
      target: { value: "Audita la arquitectura de permisos y propone un plan verificable" },
    });
    fireEvent.click(screen.getByTestId("enviar-mensaje"));

    expect(
      await screen.findByTestId("bloque-respuesta-generativa-r24", undefined, { timeout: 4000 }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("panel-generativa-sintesis")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("tab-generativa-debate"));
    expect(screen.getByTestId("panel-generativa-debate")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("tab-generativa-radar"));
    expect(screen.getByTestId("panel-generativa-radar")).toBeInTheDocument();
  });
});
