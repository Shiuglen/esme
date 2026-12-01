// Ronda 27 (v3.27.0) — Pruebas de Identidad Visual Atardecer Bayer-Dithered + Orbe Halftone +
// Investigación Co-STORM (4 perspectivas + contradicciones + artefacto vivo) + Escalera Best-of-N + Memoria Cognitiva SQLite.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TarjetaEscaleraBestOfN } from "../componentes/TarjetaEscaleraBestOfN";
import { TarjetaInvestigacionStorm } from "../componentes/TarjetaInvestigacionStorm";
import { EsmeEstudioV3 } from "../EsmeEstudioV3";
import { PALETAS_ESTUDIO } from "../paleta-estudio";

describe("Ronda 27 (v3.27.0) — Atardecer Dithered, Co-STORM, Escalera Best-of-N y Memoria Cognitiva 4 Niveles", () => {
  it("arranca en Atardecer con AtmosferaDither Bayer 8x8, Orbe halftone y conmutador rápido de 3 mundos en el rail", () => {
    render(<EsmeEstudioV3 />);

    const raiz = screen.getByTestId("estudio-v3-raiz");
    expect(raiz.dataset.mundo).toBe("atardecer");
    expect(screen.getByTestId("atmosfera-dither")).toHaveAttribute("data-mundo", "atardecer");
    expect(screen.getByTestId("rail-selector-mundos-rapido")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("mundo-rapido-nyx"));
    expect(raiz.dataset.mundo).toBe("nyx");
    fireEvent.click(screen.getByTestId("mundo-rapido-marfil"));
    expect(raiz.dataset.mundo).toBe("marfil");
    fireEvent.click(screen.getByTestId("mundo-rapido-atardecer"));
    expect(raiz.dataset.mundo).toBe("atardecer");
  });

  it("ejecuta Investigación Co-STORM (4 perspectivas + contradicciones) y abre el Explorador Interactivo en Lienzo Split-Pane", async () => {
    render(<EsmeEstudioV3 />);

    fireEvent.click(screen.getByTestId("toggle-investigar-storm"));
    fireEvent.change(screen.getByLabelText("Escribe una instrucción para Esme"), {
      target: { value: "Escalera de modelos locales vs nube para reducir coste por resultado" },
    });
    fireEvent.click(screen.getByTestId("enviar-mensaje"));

    expect(await screen.findByTestId("tarjeta-investigacion-storm")).toBeInTheDocument();
    expect(screen.getByTestId("storm-contradicciones")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("storm-tab-economica"));
    expect(screen.getByTestId("storm-panel-perspectiva")).toHaveTextContent(/coste por resultado/i);

    fireEvent.click(screen.getByTestId("btn-storm-abrir-artefacto"));
    await waitFor(() => {
      expect(screen.getByTestId("panel-lienzo")).toBeInTheDocument();
    });
  });

  it("ejecuta Escalera Verificada + Arena Best-of-N y muestra los 4 peldaños, candidatos y ahorro real", async () => {
    render(<EsmeEstudioV3 />);

    fireEvent.click(screen.getByTestId("toggle-escalera-best-of-n"));
    fireEvent.change(screen.getByLabelText("Escribe una instrucción para Esme"), {
      target: { value: "Optimiza un algoritmo financiero con validación de bordes en Python" },
    });
    fireEvent.click(screen.getByTestId("enviar-mensaje"));

    expect(await screen.findByTestId("tarjeta-escalera-best-of-n")).toBeInTheDocument();
    expect(screen.getByTestId("escalera-peldano-0")).toBeInTheDocument();
    expect(screen.getByTestId("escalera-peldano-3")).toBeInTheDocument();
    expect(screen.getByTestId("escalera-arena-best-of-n")).toHaveTextContent(/Defensivo \+ Bordes/);
  });

  it("muestra Memoria Cognitiva 4 Niveles (SQLite WAL) en Mesa Viva dentro de Autoevolución ACE", async () => {
    render(<EsmeEstudioV3 />);

    fireEvent.click(screen.getByTestId("rail-mesa"));
    const mem = await screen.findByTestId("panel-memoria-cognitiva-r27");
    expect(mem).toHaveTextContent(/sqlite-wal/i);
    expect(mem).toHaveTextContent(/Memoria Episódica/i);
    expect(mem).toHaveTextContent(/Memoria Semántica/i);
  });

  it("Red-Team UI R27: neutraliza XSS (<img onerror>, javascript: URI) en TarjetaInvestigacionStorm y TarjetaEscaleraBestOfN", () => {
    const xss = '<img src=x onerror="window.__xss_r27=1">';
    const { container: cStorm } = render(
      <TarjetaInvestigacionStorm
        pal={PALETAS_ESTUDIO.atardecer}
        resultado={{
          ok: true,
          version: "3.27.0",
          investigacionId: "storm-xss",
          tema: xss,
          estadoWeb: "web-vivo",
          perspectivas: [
            {
              id: "p-1",
              rol: xss,
              enfoque: "tecnica",
              preguntasClave: [xss],
              hallazgos: [xss],
              citasIndices: [1],
            },
          ],
          contradiccionesDetectadas: [
            {
              id: "contr-1",
              tema: xss,
              posturaA: xss,
              fuenteA: xss,
              posturaB: xss,
              fuenteB: xss,
              severidad: "alta",
              criterioResolucion: xss,
            },
          ],
          citasWeb: [
            {
              id: "c-1",
              indice: 1,
              titulo: xss,
              url: "javascript:alert(1)",
              extracto: xss,
              dominio: "malicioso.test",
            },
            {
              id: "c-2",
              indice: 2,
              titulo: xss,
              url: "data:text/html,<script>alert(1)</script>",
              extracto: xss,
              dominio: "data.test",
            },
          ],
          respuestaMarkdown: xss,
          artefactoInteractivo: null,
          duracionTotalMs: 12,
          reciboSha256: "b".repeat(64),
        }}
      />,
    );
    expect(cStorm.querySelector("img")).toBeNull();
    expect(cStorm.querySelector('a[href^="javascript:"]')).toBeNull();
    expect(cStorm.querySelector('a[href^="data:"]')).toBeNull();
    expect(cStorm.querySelectorAll('[data-testid="cita-url-bloqueada"]').length).toBe(2);

    const { container: cEsc } = render(
      <TarjetaEscaleraBestOfN
        pal={PALETAS_ESTUDIO.atardecer}
        resultado={{
          ok: true,
          version: "3.27.0",
          pregunta: xss,
          peldanoGanador: 3,
          nombrePeldanoGanador: "frontera-best-of-n",
          respuestaMarkdown: xss,
          codigoGanador: xss,
          lenguajeGanador: "python",
          trazaEscalera: [
            {
              peldano: 0,
              nombre: xss,
              motor: xss,
              estado: "aprobado",
              motivo: xss,
              verificadoPorSandbox: true,
              pruebasPasadas: 1,
              pruebasCorridas: 1,
              costeUsd: 0,
              duracionMs: 10,
            },
          ],
          candidatosBestOfN: [
            {
              id: "cand-xss",
              etiqueta: xss,
              casa: xss,
              estrategia: xss,
              respuestaResumen: xss,
              pruebasPasadas: 1,
              pruebasCorridas: 1,
              puntajeVerificado: 95,
              ganador: true,
              duracionMs: 10,
            },
          ],
          economia: {
            costeRealUsd: 0,
            costeBaseFronteraUsd: 0.02,
            ahorroPct: 100,
            peldanosAhorrados: 3,
          },
          duracionTotalMs: 15,
          reciboSha256: "c".repeat(64),
        }}
      />,
    );
    expect(cEsc.querySelector("img")).toBeNull();
    expect(cEsc.querySelector("script")).toBeNull();
  });
});
