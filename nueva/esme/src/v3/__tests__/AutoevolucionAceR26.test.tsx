// Ronda 26 (v3.26.0) — Pruebas de Autoevolución ACE, Bucle Autorreparable por Defecto,
// Recibo Coste-Prueba, Gráfico Generativo y Barra Lateral Universal de 4 Puertas.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { crearClienteVivo, type EventoStreamInteligenciaClienteV3 } from "../cliente-vivo";
import { TarjetaRazonamientoProfundo } from "../componentes/TarjetaRazonamientoProfundo";
import { EsmeEstudioV3 } from "../EsmeEstudioV3";
import { PALETAS_ESTUDIO } from "../paleta-estudio";

describe("Ronda 26 (v3.26.0) — Autoevolución ACE, Autorreparación por Defecto y 4 Puertas", () => {
  it("presenta la barra lateral universal de 4 puertas y abre Laboratorio en 1 clic", async () => {
    render(<EsmeEstudioV3 />);

    const grupoPrincipal = screen.getByTestId("rail-grupo-principal");
    expect(grupoPrincipal.querySelectorAll("button").length).toBe(4);
    expect(screen.getByTestId("rail-laboratorio")).toHaveTextContent("Laboratorio");

    fireEvent.click(screen.getByTestId("rail-laboratorio"));
    expect(await screen.findByTestId("laboratorio-codigo-vivo")).toBeInTheDocument();
  });

  it("ejecuta razonamiento verificable + autorreparación por defecto (sin toggles ocultos) mostrando traza, gráfico y recibo coste-prueba", async () => {
    render(<EsmeEstudioV3 />);

    fireEvent.change(screen.getByLabelText("Escribe una instrucción para Esme"), {
      target: { value: "Autorrepara este bug de division por cero en Python y grafica el resultado" },
    });
    fireEvent.click(screen.getByTestId("enviar-mensaje"));

    expect(await screen.findByTestId("tarjeta-razonamiento-profundo")).toBeInTheDocument();
    expect(screen.getByTestId("traza-autorreparacion")).toHaveTextContent(/Intento 1/);
    expect(screen.getByTestId("traza-autorreparacion")).toHaveTextContent(/Intento 2/);
    expect(screen.getByTestId("grafico-generativo-razonamiento")).toBeInTheDocument();
    expect(screen.getByTestId("recibo-coste-prueba")).toHaveTextContent(/Resultado comprobado/);
    expect(screen.getByTestId("recibo-coste-prueba")).toHaveTextContent(/vs sesión larga/);
    expect(screen.getByTestId("recibo-coste-prueba")).toHaveTextContent(/regla\(s\) ACE/);
  });

  it("corre Autoevolución ACE en Mesa Viva (6 pruebas), muestra Playbook vivo y motores descubiertos", async () => {
    render(<EsmeEstudioV3 />);

    fireEvent.click(screen.getByTestId("rail-mesa"));
    expect(await screen.findByTestId("panel-autoevolucion-ace")).toBeInTheDocument();
    expect(await screen.findByTestId("lista-playbook-ace")).toHaveTextContent(/Playbook ACE vivo/);
    expect(await screen.findByTestId("lista-motores-reales")).toHaveTextContent(/Motores reales en esta computadora/);

    fireEvent.click(screen.getByTestId("btn-ejecutar-autoevolucion"));
    await waitFor(() => {
      expect(screen.getByTestId("resultado-autoevolucion-vivo")).toHaveTextContent(/6\/6 · 100%/);
      expect(screen.getByTestId("resultado-autoevolucion-vivo")).toHaveTextContent(/autorreparada/);
    });
  });

  it("Red-Team UI R26: escapa XSS en gráficos/parches/citas y propaga HTTP 403 en SSE sin falsos eventos", async () => {
    const payloadXss = '<img src=x onerror="window.__xss=1">';
    const { container } = render(
      <TarjetaRazonamientoProfundo
        pal={PALETAS_ESTUDIO.marfil}
        resultado={{
          ok: true,
          version: "3.26.0",
          razonamientoId: "raz-xss",
          pregunta: payloadXss,
          origenInteligencia: "local-verificado",
          declaracionOrigen: "Prueba segura",
          pasosPensamiento: [],
          respuestaMarkdown: `Resultado con etiqueta ${payloadXss}`,
          citasWeb: [
            {
              id: "c-1",
              indice: 1,
              url: "javascript:alert(1)",
              dominio: "ejemplo.test",
              titulo: payloadXss,
              extracto: payloadXss,
            },
          ],
          estadoWeb: "web-vivo",
          advertenciasWeb: [],
          evidenciaEjecutable: null,
          intentosAutorreparacion: [
            {
              intento: 1,
              lenguaje: "python",
              ok: false,
              error: payloadXss,
              diagnostico: payloadXss,
              parcheAplicado: `- ${payloadXss}\n+ seguro`,
              duracionMs: 12,
              pruebasPasadas: 0,
              pruebasCorridas: 1,
            },
          ],
          datosGrafico: {
            titulo: payloadXss,
            unidad: "USD",
            barras: [{ etiqueta: payloadXss, valor: 100 }],
          },
          recuerdosUsados: [],
          casasUsadas: [],
          duracionTotalMs: 20,
          reciboSha256: "a".repeat(64),
        }}
      />,
    );

    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector('a[href^="javascript:"]')).toBeNull();

    // Cliente SSE ante 403 fail-closed: no emite eventos locales falsos y propaga error honesto
    const eventosRecibidos: string[] = [];
    const cliente403 = crearClienteVivo({
      baseUrl: "http://127.0.0.1:1",
      tokenInicial: ["ficha", "prueba", "403"].join("-"),
      fetchImpl: async () =>
        new Response(JSON.stringify({ ok: false, error: "bloqueado en Ley Directa" }), {
          status: 403,
          headers: { "Content-Type": "application/json" },
        }),
    });
    const res403 = await cliente403.razonarProfundoStream!(
      { pregunta: "Calcula 2 + 2" },
      (ev: EventoStreamInteligenciaClienteV3) => eventosRecibidos.push(ev.tipo),
    );
    expect(res403.ok).toBe(false);
    expect(res403.error).toContain("Ley Directa");
    expect(eventosRecibidos).toEqual([]);
  });
});
