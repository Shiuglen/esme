import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MODELOS_CENTRO_BASE_R34 } from "../../v3/catalogo-modelos-ui";
import {
  crearClienteV4,
  PROVEEDORES_BASE_V4,
  type ArtefactoV4,
  type HiloResumenV4,
  type MemoriaPortableV4,
  type ProyectoV4,
} from "../cliente-v4";
import { esUrlHttpSegura } from "../componentes/HiloMensajesV4";
import {
  construirSrcDocSeguroV4,
  esVistaUrlSeguraV4,
  PanelArtefactoV4,
  type ArtefactoPanelV4,
} from "../componentes/PanelArtefactoV4";
import { EsmeEstudioV4 } from "../EsmeEstudioV4";
import { aplicarParcheQuirurgicoHtmlV4 } from "../parche-quirurgico-artefacto";
import { crearCanalInspectorV4, validarMensajeInspectorV4 } from "../puente-inspector-artefacto";

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  }
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

function crearSseStream(eventos: readonly { readonly event: string; readonly data: unknown }[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const ev of eventos) {
        controller.enqueue(enc.encode(`event: ${ev.event}\ndata: ${JSON.stringify(ev.data)}\n\n`));
      }
      controller.close();
    },
  });
}

function respuestaJson(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

interface MockServerOpts {
  readonly hilos?: readonly HiloResumenV4[];
  readonly proyectos?: readonly ProyectoV4[];
  readonly artefactos?: readonly ArtefactoV4[];
  readonly memorias?: readonly MemoriaPortableV4[];
  readonly onStreamBody?: (body: Record<string, unknown>) => readonly { readonly event: string; readonly data: unknown }[];
}

function crearMockFetchV4(opts: MockServerOpts = {}) {
  const hilos: HiloResumenV4[] = [...(opts.hilos ?? [])];
  const proyectos: ProyectoV4[] = [...(opts.proyectos ?? [])];
  const artefactos: ArtefactoV4[] = [...(opts.artefactos ?? [])];
  const memorias: MemoriaPortableV4[] = [...(opts.memorias ?? [])];
  const llamadasStream: Record<string, unknown>[] = [];
  const llamadasRegistrar: Record<string, unknown>[] = [];
  const clavesGuardadas: Record<string, string> = {};

  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input.toString();
    const metodo = (init?.method ?? "GET").toUpperCase();
    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};

    if (url.endsWith("/api/v4/estado")) {
      return respuestaJson({
        ok: true,
        version: "4.0.0",
        sinGpuLocal: true,
        proveedores: PROVEEDORES_BASE_V4.map((p) =>
          p.proveedor === "anthropic" || clavesGuardadas[p.proveedor]
            ? { ...p, configurada: true, origen: "boveda", huellaUltimos4: "9999" }
            : p,
        ),
        modelos: MODELOS_CENTRO_BASE_R34,
        totalConectados: 1 + Object.keys(clavesGuardadas).length,
        gasto: { hoyUsd: 0.012, mesUsd: 0.42, limiteDiarioUsd: 5, limiteMensualUsd: 50 },
        conteos: { hilos: hilos.length, proyectos: proyectos.length, artefactos: artefactos.length },
      });
    }
    if (url.includes("/api/v4/hilos") && metodo === "GET") {
      const mId = /\/api\/v4\/hilos\/([^/?]+)/.exec(url);
      if (mId) {
        const hilo = hilos.find((h) => h.id === mId[1]);
        return respuestaJson({
          ok: true,
          hilo,
          mensajes: [
            { id: "m-u1", rol: "usuario", contenido: "Hola Esme" },
            { id: "m-a1", rol: "asistente", contenido: "Respuesta persistida." },
          ],
        });
      }
      return respuestaJson({ ok: true, hilos });
    }
    if (url.endsWith("/api/v4/proyectos") && metodo === "GET") return respuestaJson({ ok: true, proyectos });
    if (url.endsWith("/api/v4/proyectos") && metodo === "POST") {
      const nuevo: ProyectoV4 = {
        id: `proy-${proyectos.length + 1}`,
        nombre: String(body.nombre ?? "Proyecto"),
        descripcion: body.descripcion ? String(body.descripcion) : undefined,
        instrucciones: body.instrucciones ? String(body.instrucciones) : undefined,
        archivos: [],
      };
      proyectos.unshift(nuevo);
      return respuestaJson({ ok: true, proyecto: nuevo }, 201);
    }
    if (url.endsWith("/api/v4/artefactos") && metodo === "GET") return respuestaJson({ ok: true, artefactos });
    if (url.includes("/api/v4/memorias") && metodo === "GET") return respuestaJson({ ok: true, memorias });
    if (url.endsWith("/api/v4/memorias") && metodo === "POST") {
      const nueva: MemoriaPortableV4 = {
        id: `mem-${memorias.length + 1}`,
        categoria: (body.categoria as MemoriaPortableV4["categoria"]) ?? "decision",
        contenido: String(body.contenido ?? ""),
        activa: true,
      };
      memorias.unshift(nueva);
      return respuestaJson({ ok: true, memoria: nueva });
    }
    const mMemPatch = /\/api\/v4\/memorias\/([^/?]+)$/.exec(url);
    if (mMemPatch && metodo === "PATCH") {
      const idx = memorias.findIndex((x) => x.id === mMemPatch[1]);
      if (idx >= 0) {
        memorias[idx] = { ...memorias[idx]!, activa: Boolean(body.activa) };
        return respuestaJson({ ok: true, memoria: memorias[idx] });
      }
      return respuestaJson({ ok: false, error: "No encontrada" }, 404);
    }
    if (mMemPatch && metodo === "DELETE") {
      const idx = memorias.findIndex((x) => x.id === mMemPatch[1]);
      if (idx >= 0) memorias.splice(idx, 1);
      return respuestaJson({ ok: true, id: mMemPatch[1] });
    }
    if (url.endsWith("/api/v4/artefactos/registrar") && metodo === "POST") {
      llamadasRegistrar.push(body);
      return respuestaJson({ ok: true, artefacto: { id: "art-reg", titulo: String(body.titulo ?? "Art"), tipo: "html-interactivo", lenguaje: "html", codigo: String(body.codigo ?? ""), version: Number(body.versionBase ?? 1) + 1 } });
    }
    if (url.endsWith("/api/v4/claves") && metodo === "POST") {
      const prov = String(body.proveedor);
      clavesGuardadas[prov] = String(body.clave ?? "");
      return respuestaJson({ ok: true, proveedor: prov, configurada: true, origen: "boveda", huellaUltimos4: "9999" });
    }
    if (url.endsWith("/api/v4/config") && metodo === "PATCH") {
      return respuestaJson({
        ok: true,
        gasto: { hoyUsd: 0.012, mesUsd: 0.42, limiteDiarioUsd: Number(body.limiteDiarioUsd ?? 5), limiteMensualUsd: Number(body.limiteMensualUsd ?? 50) },
      });
    }
    if (url.endsWith("/api/v3/voz/estructurar") && metodo === "POST") {
      return respuestaJson({
        ok: true,
        idiomaDetectado: "es",
        textoLimpio: "Envía el reporte de ventas a Ana mañana a las 10:00.",
        intencion: "enviar",
        autocorreccionesDetectadas: 2,
        muletillasEliminadas: 3,
        requiereConfirmacionHumana: false,
        motor: "rust-nucleo-14",
        duracionUs: 120,
      });
    }
    if (url.endsWith("/api/v4/chat/stream") && metodo === "POST") {
      llamadasStream.push(body);
      const eventos = opts.onStreamBody?.(body) ?? [
        { event: "inicio", data: { hiloId: "h-1", mensajeUsuarioId: "mu-1", mensajeAsistenteId: "ma-1", proveedor: "anthropic", modeloId: String(body.modeloId ?? "esme/auto"), esfuerzoId: "equilibrado" } },
        { event: "delta", data: { texto: `Respuesta de ${String(body.modeloId ?? "esme/auto")}` } },
        { event: "uso", data: { ttftMs: 145, duracionMs: 420, tokensEntrada: 30, tokensSalida: 24, tokensCache: 0, tokensPorSegundo: 57.1, costoUsd: 0.0012 } },
        { event: "fin", data: { ok: true, hiloId: "h-1", mensajeId: "ma-1" } },
      ];
      return new Response(crearSseStream(eventos), { status: 200, headers: { "Content-Type": "text/event-stream" } });
    }
    return respuestaJson({ ok: true });
  });

  return { fetchImpl: fetchImpl as unknown as typeof fetch, llamadasStream, llamadasRegistrar };
}

describe("EsmeEstudioV4 — Interfaz Maestra limpia + 5 firmas Esme", () => {
  it("1. Renderiza portada silenciosa, 3 puertas, 4 controles de compositor y colapsa barra con Ctrl+B", async () => {
    const { fetchImpl } = crearMockFetchV4();
    const cliente = crearClienteV4({ tokenInicial: ["tok", "v4", "demo"].join("-"), fetchImpl });
    render(<EsmeEstudioV4 cliente={cliente} />);

    expect(screen.getByTestId("esme-v4-raiz")).toHaveAttribute("data-tema-v4", "obsidiana");
    expect(screen.getByTestId("v4-portada-titulo")).toHaveTextContent("¿En qué trabajamos hoy?");
    expect(screen.getByTestId("v4-puerta-chats")).toBeInTheDocument();
    expect(screen.getByTestId("v4-puerta-proyectos")).toBeInTheDocument();
    expect(screen.getByTestId("v4-puerta-artefactos")).toBeInTheDocument();
    expect(screen.getByTestId("v4-abrir-ajustes")).toBeInTheDocument();
    expect(screen.getByTestId("v4-estado-conexion")).toBeInTheDocument();
    expect(screen.getByTestId("v4-btn-adjuntar")).toBeInTheDocument();
    expect(screen.getByTestId("v4-toggle-web")).toBeInTheDocument();
    expect(screen.getByTestId("v4-selector-modelo")).toBeInTheDocument();
    expect(screen.getByTestId("v4-btn-mic")).toBeInTheDocument();
    expect(screen.getByTestId("v4-btn-enviar")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "b", ctrlKey: true });
    expect(screen.queryByTestId("v4-barra-lateral")).not.toBeInTheDocument();
    expect(screen.getByTestId("v4-mostrar-barra")).toBeInTheDocument();
  });

  it("2. Streaming SSE real: pensamiento, herramienta + cita segura/bloqueada, GFM + Prism, artefacto auto-abierto y telemetría", async () => {
    const artefacto: ArtefactoV4 = {
      id: "art-v4-1",
      titulo: "Tarjeta métricas",
      tipo: "html-interactivo",
      lenguaje: "html",
      codigo: "<div><h2>Ingresos</h2><p>$42k</p></div>",
      version: 1,
    };
    const { fetchImpl } = crearMockFetchV4({
      onStreamBody: () => [
        { event: "inicio", data: { hiloId: "h-stream", mensajeUsuarioId: "mu-1", mensajeAsistenteId: "ma-1", proveedor: "anthropic", modeloId: "anthropic/claude-sonnet-4-6", esfuerzoId: "alto" } },
        { event: "pensamiento", data: { texto: "Evaluando métricas trimestrales." } },
        { event: "herramienta_inicio", data: { id: "t-1", nombre: "buscar_web", resumen: "Buscando benchmark" } },
        {
          event: "herramienta_resultado",
          data: {
            id: "t-1",
            nombre: "buscar_web",
            ok: true,
            resumen: "1 fuente válida",
            citas: [
              { titulo: "Fuente Oficial", url: "https://example.org/doc" },
              { titulo: "Cita Maliciosa", url: "javascript:alert(1)" },
            ],
          },
        },
        { event: "delta", data: { texto: "| Métrica | Valor |\n|---|---|\n| ARR | 42k |\n\n```js\nconst ok = true;\n```" } },
        { event: "artefacto", data: { artefacto } },
        { event: "uso", data: { ttftMs: 180, duracionMs: 510, tokensEntrada: 44, tokensSalida: 60, tokensCache: 0, tokensPorSegundo: 117.6, costoUsd: 0.0021 } },
        { event: "fin", data: { ok: true, hiloId: "h-stream", mensajeId: "ma-1" } },
      ],
    });
    const cliente = crearClienteV4({ tokenInicial: ["tok", "v4", "sse"].join("-"), fetchImpl });
    render(<EsmeEstudioV4 cliente={cliente} />);

    fireEvent.change(screen.getByTestId("v4-input-mensaje"), { target: { value: "Resume métricas" } });
    fireEvent.click(screen.getByTestId("v4-btn-enviar"));

    await waitFor(() => expect(screen.getByTestId("v4-telemetria-turno")).toHaveTextContent("180 ms · 117.6 tok/s · $0.0021"));
    expect(screen.getByTestId("v4-pensamiento")).toBeInTheDocument();
    expect(screen.getByTestId("v4-herramienta-buscar_web")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Fuente Oficial" })).toHaveAttribute("href", "https://example.org/doc");
    expect(screen.queryByRole("link", { name: "Cita Maliciosa" })).not.toBeInTheDocument();
    expect(screen.getByTestId("v4-panel-artefacto")).toBeInTheDocument();
    expect(screen.getByTestId("v4-horizonte-contexto")).toBeInTheDocument();
  });

  it("3. Honestidad sin_credenciales: 0 respuestas simuladas y acceso directo a la Bóveda", async () => {
    const cliente = crearClienteV4({ tokenInicial: null });
    render(<EsmeEstudioV4 cliente={cliente} />);

    fireEvent.change(screen.getByTestId("v4-input-mensaje"), { target: { value: "Hola" } });
    fireEvent.click(screen.getByTestId("v4-btn-enviar"));

    await waitFor(() => expect(screen.getByTestId("v4-sin-credenciales")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("v4-btn-conectar-proveedor"));
    expect(screen.getByTestId("v4-modal-ajustes")).toBeInTheDocument();
  });

  it("4. PanelArtefactoV4: diff v1→v2 en Cambios, Iterar, sandbox='allow-scripts' y Red-Team srcDoc punto fijo", () => {
    const malicioso = `<me<meta>ta http-equiv="refresh" content="0;url=https://evil.test"><script>alert(1)</script><svg/onload="alert(2)"><img/src=x/onerror=alert(4)><foreignObject><script>x()</script></foreignObject><a href="javascript:alert(3)">ok</a></svg>`;
    const srcDoc = construirSrcDocSeguroV4({ version: 1, tipo: "html-interactivo", lenguaje: "html", codigo: malicioso }, false);
    expect(srcDoc).toContain("script-src 'none'");
    expect(srcDoc.toLowerCase()).not.toContain("<script");
    expect(srcDoc.toLowerCase()).not.toContain('http-equiv="refresh"');
    expect(srcDoc.toLowerCase()).not.toContain("onload=");
    expect(srcDoc.toLowerCase()).not.toContain("onerror=");
    expect(srcDoc.toLowerCase()).not.toContain("foreignobject");
    expect(srcDoc.toLowerCase()).not.toContain("javascript:");
    expect(esUrlHttpSegura("https://example.org/doc")).toBe(true);
    expect(esUrlHttpSegura("https://user:pass@evil.test/a")).toBe(false);
    expect(esUrlHttpSegura("https://evil.test/\u202Efoo")).toBe(false);
    expect(esUrlHttpSegura("javascript:alert(1)")).toBe(false);
    expect(esVistaUrlSeguraV4(`/api/v4/artefactos/art_demo1/vista?t=${"a".repeat(48)}`)).toBe(true);
    expect(esVistaUrlSeguraV4("https://evil.test/api/v4/artefactos/a/vista")).toBe(false);
    expect(esVistaUrlSeguraV4("/api/v4/artefactos/../secreto/vista")).toBe(false);

    const onIterar = vi.fn();
    let estadoArt: ArtefactoPanelV4 = {
      id: "art-diff",
      titulo: "Panel KPI",
      tipo: "html-interactivo",
      lenguaje: "html",
      versionActiva: 1,
      versiones: [{ version: 1, tipo: "html-interactivo", lenguaje: "html", codigo: "<h1>v1</h1>\n<p>Antes</p>" }],
    };
    const { rerender } = render(
      <PanelArtefactoV4
        artefacto={estadoArt}
        tema="obsidiana"
        onCambiarVersion={(v) => { estadoArt = { ...estadoArt, versionActiva: v }; }}
        onGuardarNuevaVersion={(cod) => {
          estadoArt = { ...estadoArt, versionActiva: 2, versiones: [...estadoArt.versiones, { version: 2, tipo: "html-interactivo", lenguaje: "html", codigo: cod }] };
        }}
        onIterar={onIterar}
        onCerrar={() => {}}
      />,
    );

    const iframe = screen.getByTestId("v4-artefacto-iframe");
    expect(iframe.getAttribute("sandbox")).toBe("allow-scripts");
    expect(iframe.getAttribute("sandbox")).not.toContain("allow-same-origin");

    fireEvent.click(screen.getByTestId("v4-art-tab-codigo"));
    fireEvent.change(screen.getByTestId("v4-art-editor"), { target: { value: "<h1>v1</h1>\n<p>Después</p>" } });
    fireEvent.click(screen.getByTestId("v4-art-guardar-version"));

    rerender(
      <PanelArtefactoV4
        artefacto={estadoArt}
        tema="obsidiana"
        onCambiarVersion={() => {}}
        onGuardarNuevaVersion={() => {}}
        onIterar={onIterar}
        onCerrar={() => {}}
      />,
    );
    fireEvent.click(screen.getByTestId("v4-art-tab-cambios"));
    expect(screen.getByTestId("v4-art-diff")).toHaveTextContent("- <p>Antes</p>");
    expect(screen.getByTestId("v4-art-diff")).toHaveTextContent("+ <p>Después</p>");
    fireEvent.click(screen.getByTestId("v4-art-iterar"));
    expect(onIterar).toHaveBeenCalledTimes(1);
  });

  it("5. Comparación 2-modelos en vivo (soloComparar: true) y selector de ramas tipo Git", async () => {
    const ahora = new Date().toISOString();
    const { fetchImpl, llamadasStream } = crearMockFetchV4({
      hilos: [
        { id: "h-raiz", titulo: "Arquitectura v4", actualizadaEnIso: ahora },
        { id: "h-rama1", titulo: "Arquitectura v4 (rama)", padreHiloId: "h-raiz", actualizadaEnIso: ahora },
      ],
    });
    const cliente = crearClienteV4({ tokenInicial: ["tok", "v4", "cmp"].join("-"), fetchImpl });
    render(<EsmeEstudioV4 cliente={cliente} />);

    fireEvent.click(screen.getByTestId("v4-selector-modelo"));
    fireEvent.click(screen.getByTestId("v4-toggle-comparar"));
    fireEvent.change(screen.getByTestId("v4-input-mensaje"), { target: { value: "Compara dos enfoques" } });
    fireEvent.click(screen.getByTestId("v4-btn-enviar"));

    await waitFor(() => expect(screen.getByTestId("v4-elegir-comparacion-a")).toBeInTheDocument());
    expect(llamadasStream.filter((b) => b.soloComparar === true)).toHaveLength(2);
    fireEvent.click(screen.getByTestId("v4-elegir-comparacion-a"));
    expect(screen.queryByTestId("v4-comparacion-viva")).not.toBeInTheDocument();

    await waitFor(() => expect(screen.getByTestId("v4-hilo-h-raiz")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("v4-hilo-h-raiz"));
    await waitFor(() => expect(screen.getByTestId("v4-selector-ramas")).toBeInTheDocument());
  });

  it("6. Proyectos, Bóveda de Claves (0 eco en DOM), Temas, ?legado=1 y Paleta ⌘K", async () => {
    const { fetchImpl } = crearMockFetchV4();
    const cliente = crearClienteV4({ tokenInicial: ["tok", "v4", "adj"].join("-"), fetchImpl });
    render(<EsmeEstudioV4 cliente={cliente} />);

    fireEvent.click(screen.getByTestId("v4-puerta-proyectos"));
    fireEvent.click(screen.getByTestId("v4-btn-nuevo-proyecto"));
    fireEvent.change(screen.getByTestId("v4-proyecto-nombre"), { target: { value: "Lanzamiento Q4" } });
    fireEvent.click(screen.getByTestId("v4-guardar-proyecto"));
    await waitFor(() => expect(screen.getByText("Lanzamiento Q4")).toBeInTheDocument());

    fireEvent.click(screen.getByTestId("v4-abrir-ajustes"));
    const btnGuardar = screen.getByTestId("v4-guardar-clave-anthropic");
    expect(btnGuardar.getAttribute("style")).toContain("var(--v4-surface-2)");
    const claveCanario = ["canario", "clave", "prueba", "v4", "9999"].join("-");
    fireEvent.change(screen.getByTestId("v4-input-clave-anthropic"), { target: { value: claveCanario } });
    expect(btnGuardar.getAttribute("style")).toContain("var(--v4-accent)");
    fireEvent.click(btnGuardar);
    await waitFor(() => expect(screen.getByTestId("v4-input-clave-anthropic")).toHaveValue(""));
    expect(document.body.textContent ?? "").not.toContain(claveCanario);
    expect(window.localStorage.getItem("esme.v4.tema")).not.toContain(claveCanario);

    fireEvent.click(screen.getByTestId("v4-tab-apariencia"));
    fireEvent.click(screen.getByTestId("v4-tema-papel"));
    expect(screen.getByTestId("esme-v4-raiz")).toHaveAttribute("data-tema-v4", "papel");

    fireEvent.click(screen.getByTestId("v4-tab-gasto"));
    expect(screen.getByText(/sin carga local en tu computadora/)).toBeInTheDocument();
    expect(screen.getByTestId("v4-enlace-legado")).toHaveAttribute("href", "?legado=1");
    fireEvent.keyDown(window, { key: "Escape" });

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(screen.getByTestId("v4-paleta-cmdk")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("v4-paleta-tema-pie"));
    expect(screen.getByTestId("esme-v4-raiz")).toHaveAttribute("data-tema-v4", "piedra");
  });

  it("7. Voz natural Rust #14 purifica dictado y rellena el compositor", async () => {
    const { fetchImpl } = crearMockFetchV4();
    const cliente = crearClienteV4({ tokenInicial: ["tok", "v4", "voz"].join("-"), fetchImpl });
    render(<EsmeEstudioV4 cliente={cliente} />);

    fireEvent.click(screen.getByTestId("v4-btn-mic"));
    expect(screen.getByTestId("v4-capsula-voz")).toBeInTheDocument();
    expect(screen.getByTestId("v4-capsula-voz")).toHaveTextContent("Voz natural");
    expect(screen.getByTestId("v4-capsula-voz")).not.toHaveTextContent("Rust #14");
    fireEvent.click(screen.getByTestId("v4-voz-simular"));
    await waitFor(() =>
      expect(screen.getByTestId("v4-input-mensaje")).toHaveValue("Envía el reporte de ventas a Ana mañana a las 10:00."),
    );
  });

  it("8. Regresiones Red-Team #584 y pulidos: purificarVoz fail-closed 403, versionBase sig-1, omite HTML redundante y limpia -bwrap-rlimit", async () => {
    const fetch403 = vi.fn(async () => respuestaJson({ ok: false, error: "Acceso denegado" }, 403)) as unknown as typeof fetch;
    const cliente403 = crearClienteV4({ tokenInicial: ["tok", "v4", "inv"].join("-"), fetchImpl: fetch403 });
    const resVoz = await cliente403.purificarVoz("eh borra todo");
    expect(resVoz.ok).toBe(false);
    expect(resVoz.error).toBe("Acceso denegado");

    const art: ArtefactoV4 = { id: "art-r1", titulo: "Demo HTML", tipo: "html-interactivo", lenguaje: "html", codigo: "<h1>v1</h1>", version: 1 };
    const { fetchImpl, llamadasRegistrar } = crearMockFetchV4({
      onStreamBody: () => [
        { event: "inicio", data: { hiloId: "h-r", mensajeUsuarioId: "u1", mensajeAsistenteId: "a1", proveedor: "anthropic", modeloId: "esme/auto", esfuerzoId: "alto" } },
        { event: "herramienta_inicio", data: { id: "t1", nombre: "ejecutar_codigo", resumen: "Python-bwrap-rlimit" } },
        { event: "herramienta_resultado", data: { id: "t1", nombre: "ejecutar_codigo", ok: true, resumen: "Python-bwrap-rlimit OK" } },
        { event: "delta", data: { texto: "Aquí tienes:\n\n```html\n<h1>BLOQUE_REDUNDANTE_HTML</h1>\n```\n\n```ts\nconst visibleTs = 1;\n```" } },
        { event: "artefacto", data: { artefacto: art } },
        { event: "fin", data: { ok: true, hiloId: "h-r", mensajeId: "a1" } },
      ],
    });
    const cliente = crearClienteV4({ tokenInicial: ["tok", "v4", "reg"].join("-"), fetchImpl });
    render(<EsmeEstudioV4 cliente={cliente} />);
    await waitFor(() => expect(screen.getByTestId("v4-estado-conexion")).toHaveTextContent(/conectados/));

    fireEvent.change(screen.getByTestId("v4-input-mensaje"), { target: { value: "Genera demo" } });
    fireEvent.click(screen.getByTestId("v4-btn-enviar"));

    await waitFor(() => expect(screen.getByTestId("v4-panel-artefacto")).toBeInTheDocument());
    expect(screen.getByTestId("v4-herramienta-ejecutar_codigo")).not.toHaveTextContent("bwrap-rlimit");
    expect(screen.queryByText(/BLOQUE_REDUNDANTE_HTML/)).not.toBeInTheDocument();
    expect(screen.getByText(/visibleTs/)).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("v4-art-tab-codigo"));
    fireEvent.change(screen.getByTestId("v4-art-editor"), { target: { value: "<h1>v2</h1>" } });
    fireEvent.click(screen.getByTestId("v4-art-guardar-version"));
    await waitFor(() => expect(llamadasRegistrar.length).toBe(1));
    expect(llamadasRegistrar[0]?.versionBase).toBe(1);
  });

  it("9. Esme v4.1+v4.2: Portada Viva, Manipulación Directa + multi-pestaña, Síntesis ×2, Memoria Portable y 0 hex crudos", async () => {
    const ahora = new Date().toISOString();
    const artHtml: ArtefactoV4 = {
      id: "art-roi-1",
      titulo: "Simulador ROI",
      tipo: "html-interactivo",
      lenguaje: "html",
      codigo: "<main><h2>Proyección de Flujo</h2><label>Inversión inicial</label><button>Calcular</button></main>",
      version: 1,
    };
    const { fetchImpl, llamadasStream } = crearMockFetchV4({
      hilos: [{ id: "h-reciente", titulo: "Estrategia Q4", actualizadaEnIso: ahora }],
      memorias: [{ id: "mem-0", categoria: "preferencia", contenido: "Mostrar siempre cifras en USD", activa: true }],
      onStreamBody: (body) => {
        if (body.soloComparar) {
          return [
            { event: "delta", data: { texto: `Enfoque de ${String(body.modeloId)}` } },
            { event: "uso", data: { ttftMs: 90, duracionMs: 220, tokensEntrada: 20, tokensSalida: 30, tokensCache: 0, tokensPorSegundo: 136.4, costoUsd: 0.0005 } },
            { event: "fin", data: { ok: true, hiloId: "cmp", mensajeId: "" } },
          ];
        }
        return [
          { event: "inicio", data: { hiloId: "h-v41", mensajeUsuarioId: "u-v41", mensajeAsistenteId: "a-v41", proveedor: "anthropic", modeloId: "anthropic/claude-sonnet-4", esfuerzoId: "medium" } },
          { event: "memoria_usada", data: { items: [{ id: "mem-0", categoria: "preferencia", contenido: "Mostrar siempre cifras en USD" }] } },
          { event: "delta", data: { texto: "Plan en USD:\n\n```ts\nexport const roi = 180;\n```" } },
          { event: "artefacto", data: { artefacto: artHtml } },
          { event: "uso", data: { ttftMs: 4, duracionMs: 4, tokensEntrada: 20, tokensSalida: 40, tokensCache: 0, tokensPorSegundo: 81_000, costoUsd: 0.001 } },
          { event: "fin", data: { ok: true, hiloId: "h-v41", mensajeId: "a-v41" } },
        ];
      },
    });
    const cliente = crearClienteV4({ tokenInicial: ["tok", "v41", "demo"].join("-"), fetchImpl });
    render(<EsmeEstudioV4 cliente={cliente} />);

    // Portada Viva: continuidad + memoria badge + atajos
    await waitFor(() => expect(screen.getByTestId("v4-portada-retomar")).toBeInTheDocument());
    expect(screen.getByTestId("v4-portada-memoria-badge")).toHaveTextContent("1 nota en memoria");
    expect(screen.getByTestId("v4-atajo-comparar")).toBeInTheDocument();

    // Paleta ⌘K y Ajustes sin códigos hexadecimales crudos (#09090B / #FAF9F6)
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(screen.getByTestId("v4-paleta-cmdk")).not.toHaveTextContent("#09090B");
    expect(screen.getByTestId("v4-paleta-cmdk")).not.toHaveTextContent("#FAF9F6");
    fireEvent.click(screen.getByTestId("v4-paleta-act-memoria"));
    expect(screen.getByTestId("v4-panel-memoria")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("v4-memoria-input"), { target: { value: "Usar horizonte de 24 meses" } });
    fireEvent.click(screen.getByTestId("v4-memoria-guardar"));
    await waitFor(() => expect(screen.getByText("Usar horizonte de 24 meses")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("v4-tab-apariencia"));
    expect(screen.getByTestId("v4-modal-ajustes")).not.toHaveTextContent("#09090B");
    fireEvent.keyDown(window, { key: "Escape" });

    // Turno SSE con memoria_usada, bloque TS con "Abrir en lienzo", telemetría cuerda (no 81000 tok/s) y Artefacto
    fireEvent.change(screen.getByTestId("v4-input-mensaje"), { target: { value: "Proyecta ROI" } });
    fireEvent.click(screen.getByTestId("v4-btn-enviar"));
    await waitFor(() => expect(screen.getByTestId("v4-memoria-usada")).toHaveTextContent("Recordó 1 nota"));
    expect(screen.getByTestId("v4-codigo-vista-previa")).toHaveTextContent("Abrir en lienzo");
    expect(screen.getByTestId("v4-telemetria-turno")).not.toHaveTextContent("81000");

    // Multi-pestaña al abrir el bloque TS en lienzo + volver al simulador y usar Apuntar y editar
    fireEvent.click(screen.getByTestId("v4-codigo-vista-previa"));
    expect(screen.getByTestId("v4-art-pestanas")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("v4-art-pestana-art-roi-1"));
    fireEvent.click(screen.getByTestId("v4-art-modo-apuntar"));
    expect(screen.getByTestId("v4-art-barra-directa")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("v4-art-pieza-0"));
    fireEvent.change(screen.getByTestId("v4-art-instruccion-directa"), { target: { value: "Cambia a 24 meses" } });
    fireEvent.click(screen.getByTestId("v4-art-aplicar-edicion"));
    await waitFor(() => expect(llamadasStream.some((b) => String(b.mensaje ?? "").includes("Cambia a 24 meses"))).toBe(true));

    // Comparar desde mensaje + Síntesis Multi-Modelo
    const btnsComparar = screen.getAllByTestId("v4-btn-comparar-msg");
    fireEvent.click(btnsComparar[0]!);
    await waitFor(() => expect(screen.getByTestId("v4-sintetizar-comparacion")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("v4-sintetizar-comparacion"));
    await waitFor(() => expect(llamadasStream.some((b) => String(b.mensaje ?? "").includes("Sintetiza la mejor respuesta"))).toBe(true));
  });

  it("10. Esme v4.3: Concurrencia multi-hilo + Dock vivo, Inspector postMessage fail-closed, Consejo ×3, Mapa de Ramas, Modo Enfoque y Diff Voz", async () => {
    // 1. Validar puente postMessage fail-closed (rechaza canal falso, bidi y tag inválido; acepta selección válida)
    const canal = crearCanalInspectorV4();
    expect(canal).toMatch(/^[a-f0-9]{32}$/);
    expect(validarMensajeInspectorV4({ tipo: "esme:inspector-seleccion", canal: "deadbeefdeadbeef", tag: "h1", texto: "Hola", selector: "main > h1" }, canal)).toBeNull();
    expect(validarMensajeInspectorV4({ tipo: "esme:inspector-seleccion", canal, tag: "h1", texto: "mal\u202Ebidi", selector: "h1" }, canal)).toBeNull();
    const okSel = validarMensajeInspectorV4({ tipo: "esme:inspector-seleccion", canal, tag: "h1", texto: "Proyección ROI", selector: "main > h1" }, canal);
    expect(okSel?.etiqueta).toContain("Título: Proyección ROI");

    // 2. Concurrencia real: Hilo 1 queda en streaming abierto mientras usuario abre Nuevo chat -> aparece Dock y NO aborta Hilo 1
    const cierreRef: { fn: (() => void) | null } = { fn: null };
    let fueAbortado = false;
    const ahora = new Date().toISOString();
    const { fetchImpl } = crearMockFetchV4({
      hilos: [
        { id: "h-raiz", titulo: "Arquitectura Esme", modeloId: "anthropic/claude-sonnet-4", totalMensajes: 4, actualizadaEnIso: ahora },
        { id: "h-rama-1", titulo: "Arquitectura Esme (rama)", padreHiloId: "h-raiz", modeloId: "openai/gpt-4.1", totalMensajes: 6, actualizadaEnIso: ahora },
      ],
    });
    const fetchConcurrencia = vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = typeof input === "string" ? input : input.toString();
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
      if (url.endsWith("/api/v4/chat/stream") && String(body.mensaje ?? "").includes("Tarea larga")) {
        init?.signal?.addEventListener("abort", () => { fueAbortado = true; });
        const enc = new TextEncoder();
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(enc.encode(`event: inicio\ndata: ${JSON.stringify({ hiloId: "h-largo", mensajeUsuarioId: "u-l", mensajeAsistenteId: "a-l", proveedor: "anthropic", modeloId: "anthropic/claude-sonnet-4", esfuerzoId: "medium" })}\n\n`));
            controller.enqueue(enc.encode(`event: delta\ndata: ${JSON.stringify({ texto: "Avance concurrente en segundo plano" })}\n\n`));
            cierreRef.fn = () => {
              controller.enqueue(enc.encode(`event: fin\ndata: ${JSON.stringify({ ok: true, hiloId: "h-largo", mensajeId: "a-l" })}\n\n`));
              controller.close();
            };
          },
        });
        return new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } });
      }
      return fetchImpl(input, init);
    }) as unknown as typeof fetch;

    const cliente = crearClienteV4({ tokenInicial: ["tok", "v43", "conc"].join("-"), fetchImpl: fetchConcurrencia });
    render(<EsmeEstudioV4 cliente={cliente} />);

    fireEvent.change(screen.getByTestId("v4-input-mensaje"), { target: { value: "Tarea larga paralela" } });
    fireEvent.click(screen.getByTestId("v4-btn-enviar"));
    await waitFor(() => expect(screen.getByText(/Avance concurrente/)).toBeInTheDocument());

    // Abrir Nuevo chat NO aborta la tarea larga -> aparece Dock flotante
    fireEvent.click(screen.getByTestId("v4-nuevo-chat"));
    expect(fueAbortado).toBe(false);
    await waitFor(() => expect(screen.getByTestId("v4-dock-actividad")).toBeInTheDocument());

    // Probar Consejo ×3 (añadir 3.er modelo en vivo)
    fireEvent.click(screen.getByTestId("v4-modo-consejo"));
    fireEvent.change(screen.getByTestId("v4-input-mensaje"), { target: { value: "Compara 3 enfoques" } });
    fireEvent.click(screen.getByTestId("v4-btn-enviar"));
    await waitFor(() => expect(screen.getByTestId("v4-comparacion-col-c")).toBeInTheDocument());

    // Probar Mapa de Ramas + Modo Enfoque + Cápsula Voz Diff
    fireEvent.click(screen.getByTestId("v4-modo-mapa"));
    await waitFor(() => expect(screen.getByTestId("v4-mapa-ramas")).toBeInTheDocument());
    expect(screen.getByTestId("v4-mapa-nodo-h-raiz")).toBeInTheDocument();
    expect(screen.getByTestId("v4-mapa-nodo-h-rama-1")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("v4-modo-enfoque"));
    expect(screen.queryByTestId("v4-barra-lateral")).not.toBeInTheDocument();

    // Cerrar stream lento limpiamente y verificar cero aborto forzado
    cierreRef.fn?.();
    await waitFor(() => expect(screen.queryByTestId("v4-dock-actividad")).not.toBeInTheDocument());
    expect(fueAbortado).toBe(false);
  });

  it("v5.0 Lab: Parche quirúrgico 0 ms (fail-closed), Esme Roam espacial, Esme ID holográfico (frente/reverso) y AZARK Steer", async () => {
    // 1. Parche quirúrgico determinista 0 ms + escape XSS + rechazo bidi
    const htmlBase = '<!doctype html><html><body><h1 id="titulo-roi">Proyección Mensual</h1></body></html>';
    const rOk = aplicarParcheQuirurgicoHtmlV4({
      codigo: htmlBase,
      tag: "h1",
      selector: "body > h1#titulo-roi",
      textoActual: "Proyección Mensual",
      nuevoTexto: "Flujo Q4 <script>alert(1)</script>",
      colorTexto: "#2dd4bf",
      escalaPorcentaje: 120,
    });
    expect(rOk.ok).toBe(true);
    expect(rOk.codigoActualizado).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(rOk.codigoActualizado).not.toContain("<script>");
    expect(rOk.codigoActualizado).toContain("color:#2dd4bf");
    expect(rOk.codigoActualizado).toContain("font-size:120%");
    expect(aplicarParcheQuirurgicoHtmlV4({ codigo: htmlBase, nuevoTexto: "bad\u202Ebidi" }).ok).toBe(false);

    // 2. Mock AZARK con ejecución activa + Steer + Roam YouTube
    let steerRecibido = "";
    const { fetchImpl } = crearMockFetchV4({ hilos: [] });
    const fetchV5 = vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/v4/ejecuciones") && (!init?.method || init.method === "GET")) {
        return new Response(
          JSON.stringify({
            ok: true,
            ejecuciones: [
              {
                id: "run-azark-1",
                hiloId: "h-az",
                titulo: "Auditoría profunda AZARK",
                modeloId: "anthropic/claude-sonnet-4",
                estado: "ejecutando",
                pasoActual: "Ejecutando buscar_web…",
                iniciadoEnIso: new Date().toISOString(),
                actualizadoEnIso: new Date().toISOString(),
                totalEventos: 4,
                steersAplicados: 0,
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/api/v4/ejecuciones/run-azark-1/steer")) {
        const b = JSON.parse(String(init?.body ?? "{}")) as { instruccion?: string };
        steerRecibido = b.instruccion ?? "";
        return new Response(
          JSON.stringify({
            ok: true,
            pendientes: 1,
            ejecucion: {
              id: "run-azark-1",
              hiloId: "h-az",
              titulo: "Auditoría profunda AZARK",
              modeloId: "anthropic/claude-sonnet-4",
              estado: "ejecutando",
              pasoActual: "Redirigido en vivo (Steer)…",
              iniciadoEnIso: new Date().toISOString(),
              actualizadoEnIso: new Date().toISOString(),
              totalEventos: 5,
              steersAplicados: 1,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/api/v4/roam/inspeccionar")) {
        return new Response(
          JSON.stringify({
            ok: true,
            nodo: {
              ok: true,
              tipo: "youtube",
              url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
              dominio: "youtube.com",
              titulo: "Lily Spatial Browser Demo",
              resumen: "Video abierto en el lienzo.",
              youtubeVideoId: "dQw4w9WgXcQ",
              embedSeguroUrl: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
              enlacesSalientes: [{ titulo: "Paper Orca", url: "https://dl.acm.org" }],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return fetchImpl(input, init);
    }) as unknown as typeof fetch;

    const cliente = crearClienteV4({ tokenInicial: ["tok", "v50", "lab"].join("-"), fetchImpl: fetchV5 });
    render(<EsmeEstudioV4 cliente={cliente} temaInicial="halftone" />);
    expect(screen.getByTestId("esme-v4-raiz")).toHaveAttribute("data-tema-v4", "halftone");

    // 3. AZARK Mission Control Dock + Steer en vuelo sin abortar
    await waitFor(() => expect(screen.getByTestId("v4-dock-azark-run-azark-1")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("v4-dock-steer-toggle-run-azark-1"));
    fireEvent.change(screen.getByTestId("v4-dock-steer-input"), { target: { value: "Prioriza métricas en USD" } });
    fireEvent.click(screen.getByTestId("v4-dock-steer-enviar"));
    await waitFor(() => expect(steerRecibido).toBe("Prioriza métricas en USD"));

    // 4. Super-Navegador Espacial Esme Roam (pull link out + omnibar YouTube)
    fireEvent.click(screen.getByTestId("v4-modo-roam"));
    await waitFor(() => expect(screen.getByTestId("v4-lienzo-roam")).toBeInTheDocument());
    fireEvent.change(screen.getByTestId("v4-roam-input"), { target: { value: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" } });
    fireEvent.click(screen.getByTestId("v4-roam-explorar"));
    await waitFor(() => expect(screen.getByText(/Lily Spatial Browser Demo/)).toBeInTheDocument());

    // 5. Credencial Holográfica Esme ID (frente -> girar reverso -> cerrar)
    fireEvent.click(screen.getByTestId("v4-abrir-esme-id"));
    await waitFor(() => expect(screen.getByTestId("v4-esme-id-frente")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("v4-esme-id-voltear"));
    await waitFor(() => expect(screen.getByTestId("v4-esme-id-reverso")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("v4-esme-id-cerrar"));
    await waitFor(() => expect(screen.queryByTestId("v4-modal-esme-id")).not.toBeInTheDocument());
  });
});
