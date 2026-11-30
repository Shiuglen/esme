import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EsmeEstudioV3 } from "../EsmeEstudioV3";

describe("Ronda 17 — La Mesa Viva Post-Chat (System-One + Radar YouTube + Auditor Folding + UI Generativa)", () => {
  it("navega a Mesa Viva desde el rail, ejecuta Auditor Folding y alterna micro-apps interactivas", async () => {
    render(<EsmeEstudioV3 />);

    const botonMesa = screen.getByTestId("rail-mesa");
    fireEvent.click(botonMesa);

    expect(screen.getByTestId("vista-mesa-viva")).toBeTruthy();
    expect(screen.getByText(/Mesa Viva de Operaciones/i)).toBeTruthy();
    expect(screen.getByTestId("omnibarra-system-one")).toBeTruthy();

    // Ejecutar auditoría de folding en vivo (fallback determinista)
    const btnFold = screen.getByTestId("btn-ejecutar-folding");
    fireEvent.click(btnFold);
    await waitFor(() => {
      expect(screen.getByText(/Verificador Independiente/i)).toBeTruthy();
    });

    // Verificar Micro-App interactiva de MRR y cambio a comparativa multi-casa
    expect(screen.getByTestId("tarjeta-widget-generativo")).toBeTruthy();
    const btnAhorro = screen.getByRole("button", { name: /^Multi-Casa$/i });
    fireEvent.click(btnAhorro);
    expect(screen.getByText(/Enrutamiento híbrido System-One \+ Multi-Casa/i)).toBeTruthy();

    // Verificar mapa de los 4 subproductos de alto margen
    expect(screen.getByText(/Esme Fold/i)).toBeTruthy();
    expect(screen.getByText(/Esme Watch/i)).toBeTruthy();
  });
});
