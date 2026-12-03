// Ronda 33 (v3.33.0) — Pruebas UI de Soberanía: PanelMigracionYDesaprendizaje (Mente Viva),
// PanelAlDiaYCentinela (Mesa Viva), Paleta ⌘K (> al-dia / > migrar / > centinela) e Isla 13 cap. / Bench 20/20.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { crearClienteVivo, GRAFO_MENTE_DEMO, type ClienteVivoV3 } from "../cliente-vivo";
import { IslaDinamicaEsme } from "../componentes/IslaDinamicaEsme";
import { PaletaComandosViva } from "../componentes/PaletaComandosViva";
import { PanelAlDiaYCentinela } from "../componentes/PanelAlDiaYCentinela";
import { PanelMigracionYDesaprendizaje } from "../componentes/PanelMigracionYDesaprendizaje";
import { EsmeEstudioV3 } from "../EsmeEstudioV3";
import { obtenerPresetAdn } from "../motor-adn-visual";
import { PALETAS_ESTUDIO } from "../paleta-estudio";
import { VistaMenteViva } from "../vistas/VistaMenteViva";
import { VistaMesaViva } from "../vistas/VistaMesaViva";

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("Ronda 33 (v3.33.0) — Migración Día-1, Desaprendizaje SHA-256, Al Día 0 tokens, Centinela, Paleta e Isla 13 cap.", () => {
  it("Prueba 1: PanelMigracionYDesaprendizaje carga muestra ChatGPT, previsualiza anti-inyección, importa y emite Certificado de Desaprendizaje SHA-256", async () => {
    const cliente = crearClienteVivo({ tokenInicial: null });
    const onAct = vi.fn();
    render(
      <PanelMigracionYDesaprendizaje
        cliente={cliente}
        pal={PALETAS_ESTUDIO.atardecer}
        onMemoriaActualizada={onAct}
      />,
    );

    const panel = screen.getByTestId("panel-migracion-desaprendizaje");
    expect(panel.className).toContain("esme-hoja-editorial");

    fireEvent.click(screen.getByTestId("btn-muestra-chatgpt"));
    fireEvent.click(screen.getByTestId("btn-migrar-previsualizar"));

    await waitFor(() => {
      const txt = screen.getByTestId("resultado-migracion-memoria").textContent ?? "";
      expect(txt).toContain("Previsualización sin escribir");
      expect(txt).toContain("0 guardados");
      expect(txt).toContain("1 inyecciones neutralizadas");
    });

    fireEvent.click(screen.getByTestId("btn-migrar-importar"));
    await waitFor(() => {
      const txt = screen.getByTestId("resultado-migracion-memoria").textContent ?? "";
      expect(txt).toContain("Importación sellada");
      expect(txt).toContain("SHA-256");
    });
    expect(onAct).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("btn-desaprender-primero"));
    await waitFor(() => {
      const cert = screen.getByTestId("certificado-desaprendizaje-vivo").textContent ?? "";
      expect(cert).toContain("Certificado Criptográfico de Desaprendizaje SHA-256");
      expect(cert).toContain("CADENA INTACTA");
    });
  });

  it("Prueba 2 (Contrato wire real): PanelMigracionYDesaprendizaje renderiza hechos con procedencia estructurada del backend sin errores", async () => {
    const base = crearClienteVivo({ tokenInicial: null });
    const clienteBackendShape: ClienteVivoV3 = {
      ...base,
      migrarMemoriaExterna: async (req) => ({
        ok: true,
        formato: req.formato,
        soloPrevisualizar: Boolean(req.soloPrevisualizar),
        extraidos: 1,
        guardados: req.soloPrevisualizar ? 0 : 1,
        neutralizadosInyeccion: 1,
        secretosRedactados: 0,
        hechos: [
          {
            id: "hecho-wal-01",
            entidad: "preferencia-usuario",
            atributo: "estilo",
            valor: "Respuestas directas con prueba ejecutable",
            procedencia: {
              formato: "chatgpt-json",
              conversacionTitulo: "Sesion Faro Real",
              origenNoConfiable: true,
            },
          },
        ],
        reciboSellado: {
          id: "rec-faro-1",
          tipo: "migracion",
          resumen: "Migración real",
          costoUsd: 0,
          tokens: 0,
          enIso: "2026-12-01T20:00:00Z",
          hashPrevio: "0".repeat(64),
          hashActual: "b".repeat(64),
        },
      }),
      desaprenderRecuerdo: async ({ objetivoId }) => ({
        ok: true,
        objetivoId,
        eliminadoDeMemoria: true,
        certificado: {
          id: "cert-rust-01",
          entidadAfectada: objetivoId,
          hashPrevio: "b".repeat(64),
          hashActual: "c".repeat(64),
          enIso: "2026-12-01T20:01:00Z",
          verificadoPorRust: true,
          cadenaIntacta: true,
        },
      }),
    };

    render(<PanelMigracionYDesaprendizaje cliente={clienteBackendShape} pal={PALETAS_ESTUDIO.atardecer} />);
    fireEvent.click(screen.getByTestId("btn-muestra-chatgpt"));
    fireEvent.click(screen.getByTestId("btn-migrar-importar"));

    await waitFor(() => {
      const txt = screen.getByTestId("resultado-migracion-memoria").textContent ?? "";
      expect(txt).toContain("Respuestas directas con prueba ejecutable");
      expect(txt).toContain("Sesion Faro Real");
    });

    fireEvent.click(screen.getByTestId("btn-desaprender-primero"));
    await waitFor(() => {
      const cert = screen.getByTestId("certificado-desaprendizaje-vivo").textContent ?? "";
      expect(cert).toContain("rust-nativo");
      expect(cert).toContain("hecho-wal-01");
    });
  });

  it("Prueba 3: PanelAlDiaYCentinela muestra Briefing 0 tokens IA, regla de callarse y audita la Cadena de Recibos Rust #13", async () => {
    const cliente = crearClienteVivo({ tokenInicial: null });
    render(<PanelAlDiaYCentinela cliente={cliente} pal={PALETAS_ESTUDIO.atardecer} />);

    const panel = screen.getByTestId("panel-al-dia-centinela");
    expect(panel.className).toContain("esme-hoja-editorial");

    await waitFor(() => {
      const resumen = screen.getByTestId("briefing-al-dia-resumen").textContent ?? "";
      expect(resumen).toContain("Silencio recomendado");
      expect(resumen).toContain("0 tokens IA");
      expect(resumen).toContain("INTACTA · SHA-256");
    });

    fireEvent.click(screen.getByTestId("btn-auditar-cadena-rust13"));
    await waitFor(() => {
      const cadena = screen.getByTestId("resultado-cadena-rust13").textContent ?? "";
      expect(cadena).toContain("CADENA INTACTA");
      expect(cadena).toContain("raíz");
    });
  });

  it("Prueba 4: PanelAlDiaYCentinela activa relevo por negativa nube (0 GPU local) y tarjeta binaria Pausa y Pregunta al superar tope USD", async () => {
    const cliente = crearClienteVivo({ tokenInicial: null });
    render(<PanelAlDiaYCentinela cliente={cliente} pal={PALETAS_ESTUDIO.atardecer} />);

    fireEvent.click(screen.getByTestId("btn-probar-negativa-nube"));
    await waitFor(() => {
      const res = screen.getByTestId("resultado-centinela-vivo").textContent ?? "";
      expect(res).toContain("relevar-casa");
      expect(res).toContain("0 GPU local");
    });

    fireEvent.click(screen.getByTestId("btn-probar-pausa-usd"));
    await waitFor(() => {
      const res = screen.getByTestId("resultado-centinela-vivo").textContent ?? "";
      expect(res).toContain("pausar-y-preguntar");
      expect(res).toContain("trabajo parcial preservado");
    });

    fireEvent.click(screen.getByTestId("btn-pausa-aprobar"));
    expect(screen.getByTestId("resultado-centinela-vivo").textContent).toContain("aprobada");
  });

  it("Prueba 5: VistaMenteViva monta PanelMigracionYDesaprendizaje y VistaMesaViva monta PanelAlDiaYCentinela junto a PanelEsfuerzoYMcpA2a", async () => {
    const cliente = crearClienteVivo({ tokenInicial: null });
    const { unmount } = render(
      <VistaMenteViva
        pal={PALETAS_ESTUDIO.atardecer}
        cliente={cliente}
        grafo={GRAFO_MENTE_DEMO}
        onActualizarGrafo={vi.fn()}
      />,
    );
    expect(screen.getByTestId("panel-migracion-desaprendizaje")).toBeInTheDocument();
    unmount();

    render(
      <VistaMesaViva
        pal={PALETAS_ESTUDIO.atardecer}
        cliente={cliente}
        nombreAdn="Atardecer"
        onAbrirEstudioAdn={vi.fn()}
        onIrAChatConPrompt={vi.fn()}
        onAbrirEnjambre={vi.fn()}
        onAbrirDocumentos={vi.fn()}
      />,
    );
    expect(await screen.findByTestId("panel-al-dia-centinela")).toBeInTheDocument();
    expect(await screen.findByTestId("panel-esfuerzo-mcp-a2a")).toBeInTheDocument();
  });

  it("Prueba 6: PaletaComandosViva reconoce > al-dia, > migrar, > centinela y > bench 20/20; IslaDinamicaEsme expone 13 cap. y Bench 20/20", async () => {
    const onEjecutarVivo = vi.fn();
    const { unmount } = render(
      <PaletaComandosViva
        abierta={true}
        onOpenChange={vi.fn()}
        pal={PALETAS_ESTUDIO.atardecer}
        modoInterfaz="cabina"
        adnActual={obtenerPresetAdn("atardecer")}
        onIrASuperficie={vi.fn()}
        onCambiarModoInterfaz={vi.fn()}
        onAbrirPanelDerecho={vi.fn()}
        onEjecutarSuenio={vi.fn()}
        onActivarEstop={vi.fn()}
        onAbrirEstudioAdn={vi.fn()}
        onAplicarAdn={vi.fn()}
        onEjecutarComandoVivo={onEjecutarVivo}
      />,
    );

    expect(document.body.textContent).toContain("> al-dia");
    expect(document.body.textContent).toContain("> migrar");
    expect(document.body.textContent).toContain("> centinela");

    const input = screen.getByTestId("paleta-cmdk-input");
    fireEvent.change(input, { target: { value: "> al-dia" } });
    fireEvent.click(await screen.findByTestId("paleta-ejecutar-prefijo"));
    expect(onEjecutarVivo).toHaveBeenCalledWith({ tipo: "al-dia", argumento: "" });

    fireEvent.change(input, { target: { value: "> migrar chatgpt" } });
    fireEvent.click(await screen.findByTestId("paleta-ejecutar-prefijo"));
    expect(onEjecutarVivo).toHaveBeenCalledWith({ tipo: "migrar", argumento: "chatgpt" });

    fireEvent.change(input, { target: { value: "> centinela" } });
    fireEvent.click(await screen.findByTestId("paleta-ejecutar-prefijo"));
    expect(onEjecutarVivo).toHaveBeenCalledWith({ tipo: "centinela", argumento: "" });

    fireEvent.change(input, { target: { value: "> bench" } });
    expect((await screen.findByTestId("paleta-ejecutar-prefijo")).textContent).toContain("24/24");
    unmount();

    const rIsla = render(
      <IslaDinamicaEsme
        pal={PALETAS_ESTUDIO.atardecer}
        trabajando={false}
        estadoTexto="Listo"
        superficie="estudio"
        modoConexion="vivo"
        leyCorta="Normal"
        estopActivo={false}
        onAbrirPaleta={vi.fn()}
        onIrASuperficie={vi.fn()}
      />,
    );
    expect(screen.getByTestId("isla-dinamica-esme").textContent).toContain("Rust 5 µs · 14 cap. · 0 GPU");
    fireEvent.click(screen.getByTestId("isla-dinamica-toggle"));
    expect(screen.getByTestId("isla-accion-mesa").textContent).toContain("Bench 24/24");
    rIsla.unmount();

    // Ruteo vivo dentro de EsmeEstudioV3: Ctrl+K -> "> migrar" abre Mente Viva
    render(<EsmeEstudioV3 />);
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const inputEstudio = await screen.findByTestId("paleta-cmdk-input");
    fireEvent.change(inputEstudio, { target: { value: "> migrar" } });
    fireEvent.click(await screen.findByTestId("paleta-ejecutar-prefijo"));
    expect(await screen.findByTestId("panel-migracion-desaprendizaje")).toBeInTheDocument();
  });
});
