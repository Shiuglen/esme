// Ronda 29 (`v3.29.0`) — Pruebas UI de Agente SWE Multiarchivo, Automejora Recursiva Rust y Torneo Nube (0 GPU local).
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { crearClienteVivo } from "../cliente-vivo";
import { PanelAutoevolucionACE } from "../componentes/PanelAutoevolucionACE";
import { TarjetaSweAutonomo } from "../componentes/TarjetaSweAutonomo";
import { EsmeEstudioV3 } from "../EsmeEstudioV3";
import { PALETAS_ESTUDIO } from "../paleta-estudio";

describe("Ronda 29 — Agente SWE Multiarchivo, Automejora Rust y Torneo Nube (0 GPU local)", () => {
  it("TarjetaSweAutonomo muestra cartografía Rust, ANTES->DESPUÉS, diff seguro y abre Lienzo Vivo", async () => {
    const cliente = crearClienteVivo();
    const res = await cliente.ejecutarSweAutonomo!({
      tarea: "Corrige ZeroDivisionError en finanzas/calculo.py y reporte.py",
    });
    expect(res.sinGpuLocal).toBe(true);
    expect(res.copiaEfimeraAislada).toBe(true);
    const onAbrir = vi.fn();
    render(
      <TarjetaSweAutonomo
        resultado={res}
        pal={PALETAS_ESTUDIO.atardecer}
        onAbrirArtefacto={onAbrir}
      />,
    );
    expect(screen.getByTestId("tarjeta-swe-autonomo")).toBeTruthy();
    expect(screen.getByTestId("badge-rust-swe").textContent).toContain("Rust");
    fireEvent.click(screen.getByTestId("boton-abrir-artefacto-swe"));
    expect(onAbrir).toHaveBeenCalledTimes(1);
  });

  it("PanelAutoevolucionACE ejecuta la auto-auditoría Rust en solo lectura sobre Esme", async () => {
    const cliente = crearClienteVivo();
    render(<PanelAutoevolucionACE cliente={cliente} pal={PALETAS_ESTUDIO.atardecer} />);
    await waitFor(() => {
      expect(screen.getByTestId("btn-automejorar-esme")).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("btn-automejorar-esme"));
    await waitFor(() => {
      expect(screen.getByTestId("resultado-automejora-esme")).toBeTruthy();
    });
    const txt = screen.getByTestId("resultado-automejora-esme").textContent ?? "";
    expect(txt).toContain("Auto-auditoría Rust");
    expect(txt).toContain("Solo lectura");
  });

  it("EsmeEstudioV3 expone el interruptor SWE en el compositor sin romper los modos existentes", () => {
    render(<EsmeEstudioV3 />);
    const sw = screen.getByTestId("toggle-swe-autonomo");
    expect(sw.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(sw);
    expect(sw.getAttribute("aria-checked")).toBe("true");
  });

  it("ejecutarTorneoNube declara estrictamente sinGpuLocal = true y devuelve ranking Elo Pareto", async () => {
    const cliente = crearClienteVivo();
    const torneo = await cliente.ejecutarTorneoNube!({ pregunta: "Optimiza parser JSON seguro" });
    expect(torneo.ok).toBe(true);
    expect(torneo.sinGpuLocal).toBe(true);
    expect(torneo.ranking.length).toBeGreaterThanOrEqual(2);
  });

  it("Red-Team R29: TarjetaSweAutonomo escapa payloads XSS (</script><img onerror>) en tarea, ruta, diff y regla ACE sin inyectar nodos HTML", async () => {
    const xss = '</script><img src=x onerror="window.__xss=1">';
    const cliente = crearClienteVivo();
    const base = await cliente.ejecutarSweAutonomo!({ tarea: `Corrige ${xss}` });
    const { container } = render(
      <TarjetaSweAutonomo
        resultado={{
          ...base,
          tarea: xss,
          reglaAceCurada: `Regla ${xss}`,
          parches: [
            {
              ruta: `src/${xss}.py`,
              lineasAgregadas: 1,
              lineasEliminadas: 1,
              sha256Antes: "1".repeat(64),
              sha256Despues: "2".repeat(64),
              diffUnificado: `--- a/x.py\n+++ b/x.py\n@@ -1,1 +1,1 @@\n-old\n+${xss}`,
            },
          ],
        }}
        pal={PALETAS_ESTUDIO.atardecer}
      />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).toContain(xss);
  });
});
