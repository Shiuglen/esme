import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EsmeEstudioV3 } from "../EsmeEstudioV3";
import {
  calcularContrasteWcag,
  generarAdnDesdePrompt,
  PRESETS_ADN_ESME,
  serializarSkinAdn,
} from "../motor-adn-visual";

describe("Ronda 16 — ADN Visual Vivo (5 Mundos + Prompt WCAG) + Matriz LED + Selector Nyx + Relevo Slider + Mission Control", () => {
  it("todos los 5 mundos curados y los prompts libres cumplen contraste WCAG AA+ (>= 4.5:1) sin naranja único", () => {
    expect(PRESETS_ADN_ESME.length).toBe(5);
    const acentos = new Set(PRESETS_ADN_ESME.map((p) => p.acento));
    expect(acentos.size).toBe(5);

    for (const preset of PRESETS_ADN_ESME) {
      expect(calcularContrasteWcag(preset.tinta, preset.suelo), preset.id).toBeGreaterThanOrEqual(4.5);
      expect(calcularContrasteWcag(preset.acento, preset.tintaSobreAcento), preset.id).toBeGreaterThanOrEqual(4.5);
      expect(preset.wcagAA, preset.id).toBe(true);
    }

    const prompts = [
      "bosque esmeralda con oro y cristal óptico",
      "editorial suizo claro con carmesí",
      "cian glaciar compacto",
      "nyx amatista profundo",
      "obsidiana y oro lujo",
    ];
    for (const p of prompts) {
      const adn = generarAdnDesdePrompt(p);
      expect(adn.wcagAA, p).toBe(true);
      expect(adn.contrasteTinta, p).toBeGreaterThanOrEqual(4.5);
      const json = JSON.parse(serializarSkinAdn(adn)) as { formato: string; wcagAA: boolean };
      expect(json.formato).toBe("esme.adn-visual.v1");
      expect(json.wcagAA).toBe(true);
    }
  });

  it("Estudio de ADN muta colores y mundo en vivo desde prompt, permite Antes/Después y Token Input resalta @entidades", () => {
    render(<EsmeEstudioV3 />);
    const raiz = screen.getByTestId("estudio-v3-raiz");
    expect(raiz.dataset.mundo).toBe("atardecer");
    expect(screen.getByTestId("portada-viva-chat")).toBeInTheDocument();

    // Token Input semántico inline
    const textarea = screen.getByLabelText("Escribe una instrucción para Esme");
    fireEvent.change(textarea, { target: { value: "Audita @motor-cdp-real.ts usando /enjambre con $seguridad" } });
    const tokens = screen.getByTestId("composer-tokens-vivos");
    expect(tokens).toHaveTextContent("@motor-cdp-real.ts");
    expect(tokens).toHaveTextContent("/enjambre");
    expect(tokens).toHaveTextContent("$seguridad");

    // Abrir Estudio de ADN Visual y generar piel nueva por prompt
    fireEvent.click(screen.getByTestId("abrir-estudio-adn"));
    expect(screen.getByTestId("estudio-adn-modal")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("input-prompt-adn"), {
      target: { value: "Editorial suizo claro con carmesí" },
    });
    fireEvent.click(screen.getByTestId("btn-generar-adn"));
    expect(raiz.dataset.mundo).toBe("marfil");

    // Volver al ADN anterior (Antes/Después)
    fireEvent.click(screen.getByTestId("btn-adn-antes"));
    expect(raiz.dataset.mundo).toBe("atardecer");
  });

  it("Mission Control en Enjambre: Treemap compacta tokens, Enrutador muestra afinidad y Slide-to-Approve sella decisión", async () => {
    render(<EsmeEstudioV3 superficieInicial="enjambre" />);
    expect(await screen.findByTestId("mission-control-panel")).toBeInTheDocument();

    // Compactar ventana de contexto
    const btnCompact = screen.getByTestId("btn-compactar-contexto");
    expect(btnCompact).toHaveTextContent("Compactar");
    fireEvent.click(btnCompact);
    expect(btnCompact).toHaveTextContent("Compactado");

    // Deslizar para aprobar opción
    const slider = screen.getByTestId("slider-aprobar-mision");
    fireEvent.change(slider, { target: { value: "100" } });
    expect(screen.getByText(/Opción 1 aprobada con sello SHA-256/)).toBeInTheDocument();
  });
});
