// Ronda 25 (v3.25.0) — Pruebas de Lujo Silencioso Obsidiana + Motor de Razonamiento Profundo Verificable.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PALETAS_MUNDOS } from "../AtmosferaDither";
import { EsmeEstudioV3 } from "../EsmeEstudioV3";
import { PALETAS_ESTUDIO } from "../paleta-estudio";
import { TarjetaRazonamientoProfundo, esUrlHttpsSeguraCita } from "../componentes/TarjetaRazonamientoProfundo";

describe("Ronda 25 (v3.25.0) — Obsidiana Silenciosa y Razonamiento Profundo con Ejecución Real", () => {
  it("usa la paleta Obsidiana neutra (#09090B) por defecto y mantiene la Orquesta limpia dentro del compositor", () => {
    expect(PALETAS_MUNDOS.nyx.suelo).toBe("#09090B");
    expect(PALETAS_MUNDOS.nyx.superficie).toBe("#121216");

    render(<EsmeEstudioV3 />);
    expect(screen.getByTestId("estudio-v3-raiz").dataset.mundo).toBe("nyx");
    expect(screen.getByTestId("composer-orquesta")).toBeInTheDocument();
  });

  it("ejecuta Razonamiento Profundo, muestra línea de pensamiento colapsable + tabla Markdown y abre el código en Laboratorio Split-Pane", async () => {
    render(<EsmeEstudioV3 />);

    fireEvent.click(screen.getByTestId("toggle-razonamiento-profundo"));
    fireEvent.change(screen.getByLabelText("Escribe una instrucción para Esme"), {
      target: { value: "Calcula el margen neto sobre 170000 de ingresos y 106400 de costos" },
    });
    fireEvent.click(screen.getByTestId("enviar-mensaje"));

    expect(await screen.findByTestId("tarjeta-razonamiento-profundo")).toBeInTheDocument();
    expect(screen.getByTestId("pensamiento-colapsable-r25")).toBeInTheDocument();
    expect(screen.getByTestId("razonamiento-markdown-cuerpo")).toHaveTextContent(/37\.41/);

    fireEvent.click(screen.getByTestId("btn-razonamiento-abrir-lab"));
    await waitFor(() => {
      expect(screen.getByTestId("laboratorio-codigo-vivo")).toBeInTheDocument();
    });
  });

  it("Red-Team XSS R25: bloquea href javascript:, data:, http: y credenciales en citasWeb y enlaces Markdown de TarjetaRazonamientoProfundo", () => {
    expect(esUrlHttpsSeguraCita("https://es.wikipedia.org/wiki/WebAssembly")).toBe("https://es.wikipedia.org/wiki/WebAssembly");
    expect(esUrlHttpsSeguraCita("javascript:alert(1)")).toBeNull();
    expect(esUrlHttpsSeguraCita("  JaVaScRiPt:alert(1)")).toBeNull();
    expect(esUrlHttpsSeguraCita("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(esUrlHttpsSeguraCita("http://es.wikipedia.org/wiki/Test")).toBeNull();
    expect(esUrlHttpsSeguraCita("https://user:pass@es.wikipedia.org/wiki/Test")).toBeNull();

    const { container } = render(
      <TarjetaRazonamientoProfundo
        pal={PALETAS_ESTUDIO.nyx}
        resultado={{
          ok: true,
          version: "3.25.0",
          razonamientoId: "raz-rt-xss",
          pregunta: "Prueba enlaces",
          origenInteligencia: "local-verificado",
          declaracionOrigen: "Prueba local",
          pasosPensamiento: [],
          respuestaMarkdown:
            "Enlace seguro [Wikipedia](https://es.wikipedia.org/wiki/Rust) y trampa [XSS](javascript:alert(1)) y [Data](data:text/html,x).",
          citasWeb: [
            {
              id: "c-ok",
              indice: 1,
              titulo: "Fuente HTTPS válida",
              url: "https://es.wikipedia.org/wiki/WebAssembly",
              extracto: "Contenido limpio",
              dominio: "es.wikipedia.org",
              fechaIso: "2026-12-01T00:00:00Z",
            },
            {
              id: "c-js",
              indice: 2,
              titulo: "Trampa JS",
              url: "javascript:alert(1)",
              extracto: "No debe ser clicable",
              dominio: "mal.test",
              fechaIso: "2026-12-01T00:00:00Z",
            },
            {
              id: "c-data",
              indice: 3,
              titulo: "Trampa Data",
              url: "data:text/html,<b>x</b>",
              extracto: "No debe ser clicable",
              dominio: "mal2.test",
              fechaIso: "2026-12-01T00:00:00Z",
            },
          ],
          estadoWeb: "web-vivo",
          advertenciasWeb: [],
          evidenciaEjecutable: null,
          recuerdosUsados: [],
          casasUsadas: [],
          duracionTotalMs: 12,
          reciboSha256: "a1b2c3d4e5f6",
        }}
      />,
    );

    const enlaces = Array.from(container.querySelectorAll("a"));
    expect(enlaces.length).toBe(2);
    for (const a of enlaces) {
      expect(a.getAttribute("href")).toMatch(/^https:\/\//);
      expect(a.getAttribute("rel")).toBe("noopener noreferrer");
    }
    expect(screen.getAllByTestId("cita-url-bloqueada").length).toBe(2);
  });
});
