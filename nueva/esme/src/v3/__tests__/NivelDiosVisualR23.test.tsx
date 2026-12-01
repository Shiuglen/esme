import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PALETAS_ESTUDIO } from "../paleta-estudio";
import { crearClienteVivo } from "../cliente-vivo";
import { EsmeEstudioV3 } from "../EsmeEstudioV3";
import { CampoLuzEsme } from "../componentes/CampoLuzEsme";
import { EmblemaVivoEsme } from "../componentes/EmblemaVivoEsme";
import GrafoTopologiaVivaDefault, { GrafoTopologiaViva } from "../componentes/GrafoTopologiaViva";
import { InsigniaProveedorReal } from "../componentes/InsigniaProveedorReal";

describe("Ronda 23 — Sistema Visual «Nivel Dios» (CampoLuzEsme + Marca v2 + Proveedores Reales + Grafo @xyflow/react)", () => {
  it("renderiza CampoLuzEsme con póster instantáneo obsidiana en Nyx y papel mineral en Marfil sin romper entornos sin WebGL2", () => {
    const { rerender } = render(<CampoLuzEsme mundo="nyx" />);
    const campo = screen.getByTestId("campo-luz-esme");
    expect(campo.getAttribute("data-mundo")).toBe("nyx");
    expect(campo.style.backgroundImage).toContain("radial-gradient");

    rerender(<CampoLuzEsme mundo="marfil" />);
    expect(screen.getByTestId("campo-luz-esme").getAttribute("data-mundo")).toBe("marfil");
  });

  it("renderiza EmblemaVivoEsme fiel a nueva/marca/v2 (huella + palabra) e InsigniaProveedorReal con SVG auténticos", () => {
    render(
      <div>
        <EmblemaVivoEsme pal={PALETAS_ESTUDIO.nyx} tamano={36} />
        <EmblemaVivoEsme pal={PALETAS_ESTUDIO.marfil} mostrarPalabra tamano={24} />
        <InsigniaProveedorReal casa="anthropic" rol="Autor" pal={PALETAS_ESTUDIO.nyx} />
        <InsigniaProveedorReal casa="google" rol="Juez" estado="juez" pal={PALETAS_ESTUDIO.nyx} />
        <InsigniaProveedorReal casa="deepseek" pal={PALETAS_ESTUDIO.nyx} />
        <InsigniaProveedorReal casa="qwen" pal={PALETAS_ESTUDIO.marfil} />
      </div>,
    );

    const emblemas = screen.getAllByTestId("emblema-vivo-esme");
    expect(emblemas).toHaveLength(2);
    expect(emblemas[0]?.getAttribute("data-variante")).toBe("copo-cristal-v24");
    expect(emblemas[1]?.getAttribute("data-variante")).toBe("copo-palabra-v24");

    expect(screen.getByTestId("insignia-proveedor-anthropic")).toHaveTextContent("Claude");
    expect(screen.getByTestId("insignia-proveedor-google")).toHaveTextContent("Gemini");
    expect(screen.getByTestId("insignia-proveedor-deepseek")).toHaveTextContent("DeepSeek");
    expect(screen.getByTestId("insignia-proveedor-qwen")).toHaveTextContent("Qwen");
    // Verifica que cada insignia usa el SVG real de IconoCasa (@lobehub/icons-static-svg)
    expect(screen.getByTestId("icono-casa-anthropic")).toBeInTheDocument();
    expect(screen.getByTestId("icono-casa-google")).toBeInTheDocument();
    expect(screen.getByTestId("icono-casa-deepseek")).toBeInTheDocument();
    expect(screen.getByTestId("icono-casa-qwen")).toBeInTheDocument();
  });

  it("renderiza GrafoTopologiaViva en modo `superacion` y `constelacion` e inspecciona nodos al hacer clic", async () => {
    const cliente = crearClienteVivo({ tokenInicial: null });
    const resSup = await cliente.ejecutarSuperacion({
      mensaje: "Auditar la arquitectura de permisos del proyecto",
    });

    const { rerender } = render(
      <GrafoTopologiaViva pal={PALETAS_ESTUDIO.nyx} modo="superacion" superacion={resSup} />,
    );

    expect(screen.getByTestId("grafo-topologia-viva")).toHaveAttribute("data-modo-grafo", "superacion");
    fireEvent.click(screen.getByTestId("grafo-chip-sup-oraculo"));
    expect(screen.getByTestId("grafo-inspector-nodo")).toHaveTextContent("Comprobador aislado");

    rerender(<GrafoTopologiaViva pal={PALETAS_ESTUDIO.marfil} modo="constelacion" />);
    expect(screen.getByTestId("grafo-topologia-viva")).toHaveAttribute("data-modo-grafo", "constelacion");
    fireEvent.click(screen.getByTestId("grafo-chip-oraculo-wasm"));
    expect(screen.getByTestId("grafo-inspector-nodo")).toHaveTextContent("Caja determinista");
  });

  it("mantiene póster CSS puro en móvil (< 768 px), estados semánticos marca v2 y export default para React.lazy", () => {
    const anchoOriginal = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { value: 390, configurable: true });
    try {
      render(
        <div>
          <CampoLuzEsme mundo="nyx" acentoHex="#6BADFF" animado />
          <EmblemaVivoEsme pal={PALETAS_ESTUDIO.nyx} estado="veredicto" />
        </div>,
      );
      expect(screen.getByTestId("campo-luz-esme")).toHaveAttribute("data-motor-optico", "poster");
      expect(screen.getByTestId("emblema-vivo-esme")).toHaveAttribute("data-estado", "veredicto");
      expect(GrafoTopologiaVivaDefault).toBe(GrafoTopologiaViva);
    } finally {
      Object.defineProperty(window, "innerWidth", { value: anchoOriginal, configurable: true });
    }
  });

  it("integra familiaridad + Día/Noche 1 clic + comprobador WASM + grafo trabajo + Tienda privada y Constelación en Mesa Viva", async () => {
    render(<EsmeEstudioV3 />);

    const raiz = screen.getByTestId("estudio-v3-raiz");
    expect(raiz.dataset.mundo).toBe("atardecer");

    // 1. Toggle 1 clic Noche (atardecer) -> Día (marfil) -> Noche (atardecer)
    const btnTema = screen.getByTestId("btn-toggle-dia-noche");
    fireEvent.click(btnTema);
    expect(raiz.dataset.mundo).toBe("marfil");
    fireEvent.click(btnTema);
    expect(raiz.dataset.mundo).toBe("atardecer");

    // 2. Superación + comprobador en caja aislada + grafo de trabajo
    fireEvent.click(screen.getByTestId("toggle-superacion-viva"));
    const input = screen.getByLabelText("Escribe una instrucción para Esme");
    fireEvent.change(input, { target: { value: "Diseña una arquitectura resiliente para nuestra API" } });
    fireEvent.click(screen.getByTestId("enviar-mensaje"));

    const btnWasm = await screen.findByTestId("btn-ejecutar-wasm-vivo");
    fireEvent.click(btnWasm);
    await waitFor(() => {
      expect(screen.getByTestId("superacion-wasm-resultado-vivo")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("btn-toggle-grafo-superacion"));
    expect(await screen.findByTestId("grafo-topologia-viva")).toHaveAttribute("data-modo-grafo", "superacion");

    // 3. Tienda privada de empresa + formulario de publicación en vivo
    fireEvent.click(screen.getByTestId("rail-tienda"));
    expect(await screen.findByTestId("panel-tienda")).toBeInTheDocument();
    expect(screen.getByTestId("tienda-badge-visibilidad")).toHaveTextContent(/Catálogo privado/);
    fireEvent.click(screen.getByTestId("btn-abrir-publicador-tienda"));
    expect(screen.getByTestId("formulario-publicar-tienda")).toBeInTheDocument();

    // 4. Mesa Viva con Constelación interactiva del espacio
    fireEvent.click(screen.getByTestId("rail-mesa"));
    expect(await screen.findByTestId("panel-constelacion-mesa")).toBeInTheDocument();
  });
});
