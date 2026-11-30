import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  crearClienteVivo,
  TIENDA_DEMO_INICIAL,
  type ArticuloTiendaVivoV3,
} from "../cliente-vivo";
import {
  calcularContrasteWcag,
  obtenerPresetAdn,
  pielTiendaAAdn,
  type AdnVisualPersonalizado,
} from "../motor-adn-visual";
import { adnAPaletaEstudio } from "../paleta-estudio";
import {
  esUrlHttpsSegura,
  REGISTRO_OFICIAL_EMBEBIDO_R18,
  VistaTienda,
  type RegistroOficialTiendaV3,
} from "../vistas/VistaTienda";

function montarTienda(opciones: {
  registroOficial?: RegistroOficialTiendaV3 | null;
  onAplicarAdn?: (adn: AdnVisualPersonalizado) => void;
  onIrAChatConPrompt?: (p: string) => void;
  onCambiarMundo?: (m: "atardecer" | "instrumento" | "papel" | "nyx" | "jade" | "prisma" | "marfil") => void;
  onActualizarArticulos?: (lista: readonly ArticuloTiendaVivoV3[]) => void;
} = {}) {
  const pal = adnAPaletaEstudio(obtenerPresetAdn("nyx"));
  const cliente = crearClienteVivo({ baseUrl: "http://127.0.0.1:1" });
  const onCambiarMundo = opciones.onCambiarMundo ?? vi.fn();
  const onActualizarArticulos = opciones.onActualizarArticulos ?? vi.fn();
  const onAplicarAdn = opciones.onAplicarAdn ?? vi.fn();
  const onIrAChatConPrompt = opciones.onIrAChatConPrompt ?? vi.fn();

  const renderizado = render(
    <VistaTienda
      pal={pal}
      mundo="nyx"
      onCambiarMundo={onCambiarMundo}
      articulos={TIENDA_DEMO_INICIAL}
      onActualizarArticulos={onActualizarArticulos}
      cliente={cliente}
      registroOficial={opciones.registroOficial}
      onAplicarAdn={onAplicarAdn}
      onIrAChatConPrompt={onIrAChatConPrompt}
    />,
  );

  return {
    ...renderizado,
    onCambiarMundo,
    onActualizarArticulos,
    onAplicarAdn,
    onIrAChatConPrompt,
  };
}

describe("Ronda 18 — Tienda Oficial Ed25519 (90 activos) + pielTiendaAAdn WCAG AA+", () => {
  it("pielTiendaAAdn convierte las 15 pieles oficiales (noche y día) garantizando WCAG AA+ y sanea colores maliciosos/bajo contraste", () => {
    expect(REGISTRO_OFICIAL_EMBEBIDO_R18.pieles.length).toBe(15);

    for (const piel of REGISTRO_OFICIAL_EMBEBIDO_R18.pieles) {
      for (const modoDia of [false, true]) {
        const adn = pielTiendaAAdn(piel, modoDia);
        expect(adn.wcagAA, `${piel.id} dia=${modoDia}`).toBe(true);
        expect(adn.esClaro, `${piel.id} dia=${modoDia}`).toBe(modoDia);
        expect(adn.contrasteTinta, `${piel.id} dia=${modoDia}`).toBeGreaterThanOrEqual(4.5);
        expect(adn.contrasteAcento, `${piel.id} dia=${modoDia}`).toBeGreaterThanOrEqual(4.5);
        expect(calcularContrasteWcag(adn.tinta, adn.suelo)).toBeGreaterThanOrEqual(4.5);
        expect(calcularContrasteWcag(adn.acento, adn.tintaSobreAcento)).toBeGreaterThanOrEqual(4.5);
        expect(adn.radioPx).toBeGreaterThanOrEqual(2);
        expect(adn.radioPx).toBeLessThanOrEqual(28);
      }
    }

    // Prueba adversaria: contraste pésimo (#777 sobre #7a7a7a), acento gris medio (#808080) e intento de inyección CSS
    const adnEndurecido = pielTiendaAAdn(
      {
        id: "adversaria",
        nombre: "Adversaria",
        descripcion: "Entrada hostil de prueba",
        coloresNoche: {
          fondo: "#7a7a7a",
          superficie: "javascript:alert(1)",
          texto: "#777777",
          acento: "#808080",
        },
        coloresDia: {
          fondo: "#fefefe",
          superficie: "url(javascript:evil)",
          texto: "#efefef",
          acento: "#888888",
        },
        radio: 999,
      },
      false,
    );
    expect(adnEndurecido.wcagAA).toBe(true);
    expect(adnEndurecido.contrasteTinta).toBeGreaterThanOrEqual(4.5);
    expect(adnEndurecido.contrasteAcento).toBeGreaterThanOrEqual(4.5);
    expect(adnEndurecido.superficie).toMatch(/^#[0-9a-f]{6}$/);
    expect(adnEndurecido.radioPx).toBe(28);
  });

  it("mantiene 0 regresiones en Extensiones y Mundos por defecto y muestra la barra Ed25519 (4 claves, 90 activos)", () => {
    const { onCambiarMundo, onActualizarArticulos } = montarTienda();

    // Presencia de todos los data-testid heredados en pestaña inicial
    expect(screen.getByTestId("panel-tienda")).toBeInTheDocument();
    expect(screen.getByTestId("tienda-barra-confianza")).toBeInTheDocument();
    expect(screen.getByTestId("tienda-total-activos")).toHaveTextContent("90 activos oficiales");
    expect(screen.getByTestId("tienda-barra-confianza")).toHaveTextContent("4 claves fijadas");
    expect(screen.getByTestId("tienda-barra-confianza")).toHaveTextContent("62304bfd");
    expect(screen.getByTestId("tienda-barra-confianza")).toHaveTextContent("76b0d215");

    // Flujo canario existente + selector 3 mundos
    fireEvent.click(screen.getByTestId("tienda-probar-ext-pdf"));
    expect(onActualizarArticulos).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("tienda-mundo-papel"));
    expect(onCambiarMundo).toHaveBeenCalledWith("papel");

    // Contadores exactos en las pestañas (15 + 3 + 55 + 6 + 11 = 90)
    expect(screen.getByTestId("pestana-tienda-pieles")).toHaveTextContent("15");
    expect(screen.getByTestId("pestana-tienda-modulos")).toHaveTextContent("3");
    expect(screen.getByTestId("pestana-tienda-skills")).toHaveTextContent("55");
    expect(screen.getByTestId("pestana-tienda-agentes")).toHaveTextContent("6");
    expect(screen.getByTestId("pestana-tienda-recursos")).toHaveTextContent("11");
  });

  it("permite aplicar cualquiera de las 15 pieles en 1 clic (noche y día) llamando a onAplicarAdn", () => {
    const onAplicarAdn = vi.fn();
    montarTienda({ onAplicarAdn });

    fireEvent.click(screen.getByTestId("pestana-tienda-pieles"));
    expect(screen.getByTestId("seccion-pieles-adn")).toBeInTheDocument();
    expect(screen.getByTestId("tarjeta-piel-neon-tokio")).toBeInTheDocument();
    expect(screen.getByTestId("tarjeta-piel-fosforo")).toBeInTheDocument();
    expect(screen.getByTestId("tarjeta-piel-risograma")).toBeInTheDocument();

    // Aplicar en modo noche
    fireEvent.click(screen.getByTestId("aplicar-piel-neon-tokio"));
    expect(onAplicarAdn).toHaveBeenCalledTimes(1);
    const adnNoche = onAplicarAdn.mock.calls[0]![0] as AdnVisualPersonalizado;
    expect(adnNoche.esClaro).toBe(false);
    expect(adnNoche.wcagAA).toBe(true);
    expect(adnNoche.nombre).toBe("Neón Tokio");

    // Cambiar vista previa a Día y aplicar Ventanal
    fireEvent.click(screen.getByTestId("toggle-modo-dia-pieles"));
    fireEvent.click(screen.getByTestId("aplicar-piel-ventanal"));
    expect(onAplicarAdn).toHaveBeenCalledTimes(2);
    const adnDia = onAplicarAdn.mock.calls[1]![0] as AdnVisualPersonalizado;
    expect(adnDia.esClaro).toBe(true);
    expect(adnDia.wcagAA).toBe(true);
    expect(adnDia.nombre).toContain("Ventanal");
  });

  it("muestra benchmarks reales (recall 25%→100%), permisos declarados vs usados y SHA-256 en Módulos Núcleo (3)", () => {
    montarTienda();
    fireEvent.click(screen.getByTestId("pestana-tienda-modulos"));

    const troceo = screen.getByTestId("tarjeta-modulo-esme.nucleo.troceo-pro");
    expect(troceo).toHaveTextContent("Recall real: 25% → 100%");
    expect(troceo).toHaveTextContent("+75 pts (12 casos)");
    expect(troceo).toHaveTextContent("1 declarados · 0 usados en bench");
    expect(troceo).toHaveTextContent("c13e12ba40306a03");

    const puerta = screen.getByTestId("tarjeta-modulo-esme.nucleo.puerta");
    expect(puerta).toHaveTextContent("Recall real: 20% → 80%");
    expect(puerta).toHaveTextContent("5 declarados · 3 usados en bench");
    expect(puerta).toHaveTextContent("fs:project");

    expect(screen.getByTestId("tarjeta-modulo-esme.nucleo.hola-mundo")).toHaveTextContent(
      "Ciclo recall-inject: OK (3 casos)",
    );
  });

  it("filtra las 55 Skills Auditadas por licencia, ejecutables, autor y buscador instantáneo, y conecta Agentes CLI (6) y Recursos (11)", () => {
    const onIrAChatConPrompt = vi.fn();
    montarTienda({ onIrAChatConPrompt });

    // Skills Auditadas (55)
    fireEvent.click(screen.getByTestId("pestana-tienda-skills"));
    expect(screen.getByTestId("tarjeta-skill-addy/api-and-interface-design")).toHaveTextContent("MIT");
    expect(screen.getByTestId("tarjeta-skill-addy/api-and-interface-design")).toHaveTextContent("5da66d70c80bba");

    // Filtrar por Apache-2.0 (11 skills reales: 6 anthropics + 5 openai)
    fireEvent.click(screen.getByTestId("filtro-skill-Apache-2.0"));
    expect(screen.getByTestId("pestana-tienda-skills")).toHaveTextContent("11");
    expect(screen.getByTestId("tarjeta-skill-openai/security-best-practices")).toBeInTheDocument();

    // Filtrar por aviso / ejecutables
    fireEvent.click(screen.getByTestId("filtro-skill-aviso"));
    expect(screen.getByTestId("tarjeta-skill-addy/idea-refine")).toHaveTextContent(
      "Contiene scripts ejecutables",
    );

    // Restaurar todas y usar skill en Estudio
    fireEvent.click(screen.getByTestId("filtro-skill-todas"));
    fireEvent.click(screen.getByTestId("usar-skill-vercel/web-design-guidelines"));
    expect(onIrAChatConPrompt).toHaveBeenLastCalledWith(
      expect.stringContaining("vercel/web-design-guidelines"),
    );

    // Agentes CLI (6)
    fireEvent.click(screen.getByTestId("pestana-tienda-agentes"));
    expect(screen.getByTestId("tarjeta-agente-claude-acp")).toHaveTextContent('claude -p "{tarea}"');
    expect(screen.getByTestId("tarjeta-agente-opencode")).toHaveTextContent('opencode -p "{tarea}"');
    fireEvent.click(screen.getByTestId("probar-agente-claude-acp"));
    expect(onIrAChatConPrompt).toHaveBeenLastCalledWith(expect.stringContaining("claude -p"));

    // Recursos (11)
    fireEvent.click(screen.getByTestId("pestana-tienda-recursos"));
    expect(screen.getByTestId("tarjeta-recurso-langgraph")).toHaveTextContent("probado");
    expect(screen.getByTestId("recurso-enlace-langgraph")).toHaveAttribute(
      "href",
      "https://github.com/langchain-ai/langgraph",
    );

    // Buscador instantáneo global
    const buscador = screen.getByTestId("tienda-buscador");
    fireEvent.change(buscador, { target: { value: "troceo" } });
    expect(screen.getByTestId("pestana-tienda-modulos")).toHaveTextContent("1");
    fireEvent.click(screen.getByTestId("tienda-buscador-limpiar"));
    expect(screen.getByTestId("pestana-tienda-modulos")).toHaveTextContent("3");
  });

  it("refleja verificación Ed25519 en vivo, alerta fail-closed si firmaVerificada=false y bloquea URLs javascript: en Recursos", () => {
    expect(esUrlHttpsSegura("https://github.com/langchain-ai/langgraph")).toBe(true);
    expect(esUrlHttpsSegura("javascript:alert(1)")).toBe(false);
    expect(esUrlHttpsSegura("http://insecure.local")).toBe(false);

    const registroAlterado: RegistroOficialTiendaV3 = {
      ...REGISTRO_OFICIAL_EMBEBIDO_R18,
      origen: "ed25519-verificado",
      verificacion: {
        ...REGISTRO_OFICIAL_EMBEBIDO_R18.verificacion,
        firmaVerificada: false,
      },
      recursos: [
        {
          id: "rec-hostil",
          nombre: "Recurso Hostil XSS",
          url: "javascript:alert(document.cookie)",
          tipo: "repo",
          paraQue: "Debe omitir el enlace inseguro",
          etiquetas: ["seguridad"],
          licencia: "MIT",
          veredicto: "sin-mirar",
        },
      ],
    };

    montarTienda({ registroOficial: registroAlterado });
    expect(screen.getByTestId("tienda-estado-firma")).toHaveTextContent(
      "Firma Ed25519 inválida — fail-closed",
    );

    fireEvent.click(screen.getByTestId("pestana-tienda-recursos"));
    expect(screen.getByTestId("tarjeta-recurso-rec-hostil")).toBeInTheDocument();
    expect(screen.queryByTestId("recurso-enlace-rec-hostil")).not.toBeInTheDocument();
  });
});
