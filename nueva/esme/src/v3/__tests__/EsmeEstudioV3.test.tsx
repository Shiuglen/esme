import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AtmosferaDither } from "../AtmosferaDither";
import {
  crearClienteVivo,
  extraerYLimpiarTokenDeHash,
  type ClienteVivoV3,
  type EventoSseV3,
} from "../cliente-vivo";
import { EsmeEstudioV3 } from "../EsmeEstudioV3";
import { envolverHtmlSandboxSeguro } from "../vistas/VistaEstudioChat";
import { proyectarIso } from "../vistas/VistaMhsHardware";
import { normalizarCapturaPngSegura } from "../vistas/VistaNavegadorIA";

afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

describe("Ronda 12 — EsmeEstudioV3: 7 Superficies Vivas + Split-Pane + Lienzo + Arena + Grafo + Aviónica + Cliente Vivo", () => {
  it("cliente-vivo.ts: lee #ficha= solo de location.hash, lo limpia con history.replaceState, jamás usa localStorage y envía Bearer token", async () => {
    const lsGetSpy = vi.spyOn(Storage.prototype, "getItem");
    const lsSetSpy = vi.spyOn(Storage.prototype, "setItem");

    window.history.replaceState(null, "", "/estudio?mundo=instrumento#ficha=tok-efimero-r12&otra=1");
    const ficha = extraerYLimpiarTokenDeHash();
    expect(ficha).toBe("tok-efimero-r12");
    expect(window.location.hash).not.toContain("ficha");
    expect(window.location.hash).toBe("#otra=1");
    expect(lsGetSpy).not.toHaveBeenCalled();
    expect(lsSetSpy).not.toHaveBeenCalled();

    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      expect(headers.Authorization).toBe("Bearer tok-efimero-r12");
      expect(String(url)).toContain("/api/v3/estado");
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          version: "Esme v3.12 vivo",
          leyVuelo: "normal-law",
          saludSha256: "abc123",
          modoMotor: "vivo",
          casasDisponibles: ["anthropic", "google"],
          metricas: {
            pruebasVerdes: 1300,
            compresionCodemode: 60.4,
            ahorroCachePct: 94.2,
            rssNativoMb: 2.45,
            arranqueNativoMs: 0.102,
            pendientesNecesita: 1,
          },
          navegador: { motoresDetectados: ["CDP"], sesionActiva: true, peldanoActivo: 2 },
        }),
      } as unknown as Response;
    });

    const cliente = crearClienteVivo({
      tokenInicial: ficha,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(cliente.obtenerModo()).toBe("vivo");
    const estado = await cliente.obtenerEstado();
    expect(estado.version).toBe("Esme v3.12 vivo");
    expect(estado.metricas.pruebasVerdes).toBe(1300);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(lsGetSpy).not.toHaveBeenCalled();
    expect(lsSetSpy).not.toHaveBeenCalled();
  });

  it("Superficie 1 (Estudio & Chat): portada limpia, Split-Pane real, Lienzo Vivo (iframe sandbox estricto + react-diff-view + instalar App) y Arena Multi-Casa (Wilson 95 %)", async () => {
    render(<EsmeEstudioV3 />);

    expect(screen.getByRole("heading", { name: "¿En qué trabajamos hoy?" })).toBeInTheDocument();
    expect(screen.getByTestId("estado-conexion-v3")).toHaveTextContent("Modo demostración");

    // 1. Abrir Lienzo Vivo -> monta Split-Pane real + iframe sandbox="allow-scripts" SIN allow-same-origin
    fireEvent.click(screen.getByTestId("abrir-lienzo-portada"));
    expect(screen.getByTestId("panel-lienzo")).toBeInTheDocument();
    expect(screen.getByTestId("separador-split-pane")).toBeInTheDocument();

    const iframe = screen.getByTestId("lienzo-iframe");
    expect(iframe).toHaveAttribute("sandbox", "allow-scripts");
    expect(iframe.getAttribute("sandbox")).not.toContain("allow-same-origin");

    // Cambiar a pestaña Código y Diff verificado (react-diff-view)
    fireEvent.click(screen.getByTestId("lienzo-tab-codigo"));
    expect(screen.getByTestId("lienzo-codigo")).toHaveTextContent("verificarPresupuesto");

    fireEvent.click(screen.getByTestId("lienzo-tab-diff"));
    expect(screen.getByTestId("lienzo-diff")).toHaveTextContent("arbol-refs.ts");

    // Instalar como App en Esme
    fireEvent.click(screen.getByTestId("instalar-app-esme"));
    await waitFor(() => {
      expect(screen.getByText(/Instalada como App en Esme/)).toBeInTheDocument();
    });

    // 2. Cambiar a Arena Multi-Casa en Vivo -> 2 casas lado a lado + voto actualiza Wilson 95 %
    fireEvent.click(screen.getByTestId("tab-split-arena"));
    expect(screen.getByTestId("panel-arena")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("lanzar-arena"));

    await waitFor(() => {
      expect(screen.getByTestId("arena-entrada-anthropic")).toBeInTheDocument();
      expect(screen.getByTestId("arena-entrada-google")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("votar-google"));
    await waitFor(() => {
      expect(screen.getByText(/Ganadora registrada \(Wilson 95 %\)/)).toBeInTheDocument();
    });
  });

  it("Superficie 2 (Navegador IA 4 Peldaños): peldaños 0–3, @e1/@e5 2FA, traspaso humano en login/pago y citas vídeo [MM:SS]", async () => {
    render(<EsmeEstudioV3 />);

    fireEvent.click(screen.getByTestId("rail-nav"));
    expect(screen.getByTestId("panel-navegador")).toBeInTheDocument();

    // Seleccionar Peldaño 2 (CDP) y navegar a URL de pago -> banner Traspaso a Control Humano
    fireEvent.click(screen.getByTestId("peldano-2"));
    fireEvent.change(screen.getByTestId("nav-url-input"), { target: { value: "https://banco.ejemplo/checkout-pay" } });
    fireEvent.click(screen.getByTestId("nav-ir-boton"));

    await waitFor(() => {
      expect(screen.getByTestId("banner-traspaso-humano")).toBeInTheDocument();
    });

    // Ejecutar @e1 (seguro) y @e5 (irreversible -> 2FA)
    fireEvent.click(screen.getByTestId("ref-e1"));
    await waitFor(() => {
      expect(screen.getByTestId("nav-aviso")).toHaveTextContent(/Ejecutado @e1/);
    });
    fireEvent.click(screen.getByTestId("ref-e5"));
    await waitFor(() => {
      expect(screen.getByTestId("nav-aviso")).toHaveTextContent(/requiere confirmación humana 2FA/);
    });

    // Extractor citable [MM:SS] de vídeo
    fireEvent.click(screen.getByTestId("video-extraer-boton"));
    await waitFor(() => {
      expect(screen.getByTestId("video-citas-resultado")).toHaveTextContent("[00:14]");
    });
  });

  it("Superficies 3 y 4 (Mente Viva + La Forja): grafo SVG clicable, Recordar ahora, Auto-Dream 4 fases, lista virtualizada y contrato WIT sellado", async () => {
    render(<EsmeEstudioV3 />);

    // 3. Mente Viva
    fireEvent.click(screen.getByTestId("rail-mente"));
    expect(screen.getByTestId("vista-mente-viva")).toBeInTheDocument();
    expect(screen.getByTestId("grafo-mente-svg")).toBeInTheDocument();
    expect(screen.getByTestId("mente-lista-virtual")).toBeInTheDocument();

    // Recordar ahora
    fireEvent.change(screen.getByTestId("mente-recordar-input"), {
      target: { value: "Nunca degradar el mandato Ed25519 en compras automáticas" },
    });
    fireEvent.click(screen.getByTestId("mente-recordar-boton"));
    await waitFor(() => {
      expect(screen.getAllByText(/Nunca degradar el mandato Ed25519/).length).toBeGreaterThanOrEqual(1);
    });

    // Auto-Dream 4 fases
    fireEvent.click(screen.getByTestId("boton-auto-dream"));
    await waitFor(() => {
      expect(screen.getByTestId("informe-auto-dream")).toHaveTextContent(/Auto-Dream 4 fases completado/);
    });

    // 4. La Forja
    fireEvent.click(screen.getByTestId("rail-forja"));
    expect(screen.getByTestId("panel-forja")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("forja-crear-boton"));
    await waitFor(() => {
      expect(screen.getByTestId("forja-resultado")).toHaveTextContent(/Canario 9\/9 · 0 fugas/);
      expect(screen.getByTestId("forja-resultado")).toHaveTextContent(/package esme:/);
    });
  });

  it("Superficies 5, 6 y 7 (Tienda, Automatizaciones/Te necesita, Aviónica/VOPR/FDR/Faro 133) + Ctrl+K y atajos Alt+1..7", async () => {
    render(<EsmeEstudioV3 />);

    // 5. Tienda Verificada: Install != Authorize + selector 3 Mundos
    fireEvent.click(screen.getByTestId("rail-tienda"));
    expect(screen.getByTestId("panel-tienda")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("tienda-probar-ext-pdf"));
    await waitFor(() => {
      expect(screen.getByTestId("tienda-autorizar-ext-pdf")).toHaveTextContent("Autorizar");
    });
    fireEvent.click(screen.getByTestId("tienda-autorizar-ext-pdf"));
    await waitFor(() => {
      expect(screen.getByTestId("tienda-autorizar-ext-pdf")).toHaveTextContent("Revocar");
    });
    fireEvent.click(screen.getByTestId("tienda-mundo-papel"));
    expect(screen.getByTestId("estudio-v3-raiz").dataset.mundo).toBe("papel");

    // 6. Automatizaciones + Te necesita
    fireEvent.click(screen.getByTestId("rail-auto"));
    expect(screen.getByTestId("panel-necesita")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("ejecutar-rutina-rut-radar-x"));
    await waitFor(() => {
      expect(screen.getByText(/Ejecutada en silencio ahora/)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("permitir-dec-1"));
    expect(screen.getByText("Aprobada por ti")).toBeInTheDocument();

    // 7. Cabina de Aviónica + FDR virtualizado + VOPR Caos + Faro 133 (vía atajo Alt+7)
    fireEvent.keyDown(window, { key: "7", altKey: true });
    expect(screen.getByTestId("vista-avionica")).toBeInTheDocument();
    expect(screen.getByTestId("fdr-integridad")).toHaveTextContent("Cadena SHA-256 íntegra");
    expect(screen.getByTestId("fdr-lista-virtual")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("lanzar-vopr-boton"));
    await waitFor(() => {
      expect(screen.getByTestId("resultado-vopr")).toHaveTextContent(/100 % bit-a-bit/);
    });

    fireEvent.click(screen.getByTestId("faro-emitir-invitacion"));
    expect(screen.getByTestId("faro-invitacion-emitida")).toHaveTextContent(/esme-faro133:\/\/inv\//);

    // Paleta Ctrl+K (`cmdk`)
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(screen.getByTestId("paleta-cmdk-input")).toBeInTheDocument();
  });

  it("AtmosferaDither WebGL2 opcional: compila shader fragment Bayer 8×8 pintando 1 solo frame en reposo (0 rAF) y libera recursos al desmontar", () => {
    const deleteProgram = vi.fn();
    const deleteBuffer = vi.fn();
    const drawArrays = vi.fn();
    const mockGl = {
      VERTEX_SHADER: 35633,
      FRAGMENT_SHADER: 35632,
      COMPILE_STATUS: 35713,
      LINK_STATUS: 35714,
      ARRAY_BUFFER: 34962,
      STATIC_DRAW: 35044,
      FLOAT: 5126,
      TRIANGLE_STRIP: 5,
      createShader: vi.fn(() => ({})),
      shaderSource: vi.fn(),
      compileShader: vi.fn(),
      getShaderParameter: vi.fn(() => true),
      deleteShader: vi.fn(),
      createProgram: vi.fn(() => ({})),
      attachShader: vi.fn(),
      linkProgram: vi.fn(),
      getProgramParameter: vi.fn(() => true),
      deleteProgram,
      createBuffer: vi.fn(() => ({})),
      bindBuffer: vi.fn(),
      bufferData: vi.fn(),
      deleteBuffer,
      getAttribLocation: vi.fn(() => 0),
      getUniformLocation: vi.fn(() => ({})),
      viewport: vi.fn(),
      useProgram: vi.fn(),
      enableVertexAttribArray: vi.fn(),
      vertexAttribPointer: vi.fn(),
      uniform2f: vi.fn(),
      uniform1f: vi.fn(),
      drawArrays,
    };

    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((tipo: string) =>
      tipo === "webgl2" ? (mockGl as unknown as WebGL2RenderingContext) : null,
    );
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 707);

    const { unmount } = render(<AtmosferaDither mundo="atardecer" trabajando={false} preferirWebGL={true} />);
    const canvas = screen.getByTestId("atmosfera-dither");
    expect(canvas.dataset.motor).toBe("webgl2");
    expect(drawArrays).toHaveBeenCalledTimes(1);
    expect(rafSpy).not.toHaveBeenCalled();

    unmount();
    expect(deleteBuffer).toHaveBeenCalledTimes(1);
    expect(deleteProgram).toHaveBeenCalledTimes(1);
  });

  it("Regresión #263-1: en modo vivo, HTTP 400/403/500 del servidor JAMÁS hace fallback a demo ok:true (fail-closed)", async () => {
    const fetchRechazo = vi.fn(async () => ({
      ok: false,
      status: 400,
      json: async () => ({ ok: false, error: "URL bloqueada por anti-SSRF" }),
    }));
    const cliente = crearClienteVivo({
      tokenInicial: "tok-vivo-real",
      fetchImpl: fetchRechazo as unknown as typeof fetch,
    });

    const nav = await cliente.navegar({ url: "http://169.254.169.254/latest/meta-data" });
    expect(nav.ok).toBe(false);
    expect(nav.error).toContain("URL bloqueada por anti-SSRF");
    expect(nav.refs).toEqual([]);

    const acc = await cliente.ejecutarAccionNavegador({ ref: "@e1", accion: "click" });
    expect(acc.ok).toBe(false);
    expect(acc.mensaje).toContain("URL bloqueada por anti-SSRF");

    const inst = await cliente.instalarTienda("ext-pdf");
    expect(inst.ok).toBe(false);
    expect(inst.error).toContain("URL bloqueada por anti-SSRF");
  });

  it("Regresión #263-2 y #263-3: iframe srcDoc inyecta CSP anti-red + referrerPolicy=no-referrer; capturaBase64 valida PNG; roles CDP textbox/searchbox muestran Escribir (oculto si sensible) y modo vivo no marca ejecutada si servidor rechaza", async () => {
    // #263-2: CSP anti-red dentro de srcDoc + eliminación de meta CSP/base hostiles
    const htmlEnvuelto = envolverHtmlSandboxSeguro(
      '<html><head><meta http-equiv="Content-Security-Policy" content="default-src *"><base href="https://evil.invalid"></head><body><img src="https://evil.invalid/p.png"></body></html>',
    );
    expect(htmlEnvuelto).toContain("default-src 'none'");
    expect(htmlEnvuelto).toContain("connect-src 'none'");
    expect(htmlEnvuelto).not.toContain("default-src *");
    expect(htmlEnvuelto).not.toContain("<base");

    // #263-3a: normalización estricta PNG base64 vs rechazo de URL externa / SVG
    const b64Png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    expect(normalizarCapturaPngSegura(b64Png)).toBe(`data:image/png;base64,${b64Png}`);
    expect(normalizarCapturaPngSegura(`data:image/png;base64,${b64Png}`)).toBe(`data:image/png;base64,${b64Png}`);
    expect(normalizarCapturaPngSegura("https://evil.invalid/track.png")).toBeNull();
    expect(normalizarCapturaPngSegura("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=")).toBeNull();

    // #263-3b y #263-3c: roles CDP reales + sensible=true oculta Escribir + fallo del servidor no marca ejecutada
    const base = crearClienteVivo({ tokenInicial: null });
    const accionSpy = vi.fn(async () => ({ ok: false, error: "Bloqueado por RevisorCiego", mensaje: "Bloqueado por RevisorCiego" }));
    const clienteVivoMock: ClienteVivoV3 = {
      ...base,
      tieneToken: () => true,
      obtenerModo: () => "vivo",
      navegar: async () => ({
        ok: true,
        urlFinal: "https://app.ejemplo.com",
        titulo: "Página CDP",
        peldanoUsado: 2,
        webmcpTools: [],
        ocultosBloqueados: 1,
        capturaBase64: b64Png,
        refs: [
          { ref: "@e1", rol: "textbox", nombre: "Campo búsqueda" },
          { ref: "@e2", rol: "searchbox", nombre: "Contraseña", sensible: true },
        ],
      }),
      ejecutarAccionNavegador: accionSpy,
    };

    render(<EsmeEstudioV3 superficieInicial="navegador" cliente={clienteVivoMock} />);
    fireEvent.click(screen.getByTestId("nav-ir-boton"));

    await waitFor(() => {
      expect(screen.getByTestId("escribir-e1")).toBeInTheDocument();
      expect(screen.queryByTestId("escribir-e2")).not.toBeInTheDocument();
      expect(screen.getByTestId("nav-captura-img")).toHaveAttribute("src", `data:image/png;base64,${b64Png}`);
    });

    fireEvent.click(screen.getByTestId("ref-e1"));
    await waitFor(() => {
      expect(accionSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("nav-aviso")).toHaveTextContent("Bloqueado por RevisorCiego");
    });

    // Verificar atributo referrerPolicy en el iframe del Lienzo Vivo
    fireEvent.keyDown(window, { key: "1", altKey: true });
    fireEvent.click(screen.getByTestId("abrir-lienzo-portada"));
    const iframe = screen.getByTestId("lienzo-iframe");
    expect(iframe).toHaveAttribute("referrerpolicy", "no-referrer");
    expect(iframe.getAttribute("srcdoc")).toContain("connect-src 'none'");
  });

  it("Regresión #263-4: SSE cablea fdr/necesita/navegador en vivo, Tienda modo vivo espera res.ok, y Mente Viva soporta nivel desconocido y arista relaciona", async () => {
    let emitirSse: ((ev: EventoSseV3) => void) | null = null;
    const base = crearClienteVivo({ tokenInicial: null });
    const clienteMock: ClienteVivoV3 = {
      ...base,
      tieneToken: () => true,
      obtenerModo: () => "vivo",
      conectarStream: (cb) => {
        emitirSse = cb;
        return () => undefined;
      },
      instalarTienda: async () => ({ ok: false, id: "ext-pdf", error: "Canario fallido en servidor" }),
      obtenerGrafoMente: async () => ({
        ok: true,
        ultimoSuenio: "Vivo",
        nodos: [
          {
            id: "n-1",
            texto: "Nodo con nivel legado",
            nivel: "desconocido" as never,
            validoDesde: "2026-11-29",
            confianza: 0.9,
            dominio: "test",
            sha256: "1234567890abcdef",
          },
        ],
        aristas: [{ origen: "n-1", destino: "n-1", tipo: "relaciona" }],
      }),
    };

    render(<EsmeEstudioV3 cliente={clienteMock} />);
    await waitFor(() => {
      expect(emitirSse).not.toBeNull();
    });

    // SSE 'necesita' añade nueva solicitud en vivo y SSE 'fdr' añade registro en vivo
    emitirSse!({
      tipo: "necesita",
      datos: { id: "dec-sse-99", titulo: "Aprobación SSE en vivo", motivo: "Mandato remoto", irreversible: true },
    });
    emitirSse!({
      tipo: "fdr",
      datos: { seq: 999, subsistema: "sse", evento: "Evento FDR recibido por SSE", sha256: "deadbeef12345678" },
    });

    fireEvent.click(screen.getByTestId("rail-auto"));
    await waitFor(() => {
      expect(screen.getByText("Aprobación SSE en vivo")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("rail-avionica"));
    await waitFor(() => {
      expect(screen.getByText(/13 registros encadenados/)).toBeInTheDocument();
    });

    // Mente Viva no rompe con nivel desconocido ni arista 'relaciona'
    fireEvent.click(screen.getByTestId("rail-mente"));
    await waitFor(() => {
      expect(screen.getAllByText("Nodo con nivel legado").length).toBeGreaterThanOrEqual(1);
    });

    // Tienda en modo vivo no muta estado si instalarTienda devuelve ok: false
    fireEvent.click(screen.getByTestId("rail-tienda"));
    fireEvent.click(screen.getByTestId("tienda-probar-ext-pdf"));
    await waitFor(() => {
      expect(screen.getByTestId("tienda-estado")).toHaveTextContent("Canario fallido en servidor");
      expect(screen.queryByTestId("tienda-autorizar-ext-pdf")).not.toBeInTheDocument();
    });
  });

  it("Ronda 13 — Superficie 8 (ESME MHS+ Hardware): 6 dispositivos, Envelope 4D, Simular -> Ejecutar con Ticket SHA-256, E-STOP -> Direct Law y Rearme 2 pasos", async () => {
    render(<EsmeEstudioV3 />);

    // Atajo Alt+8 abre MHS+ Hardware
    fireEvent.keyDown(window, { key: "8", altKey: true });
    expect(screen.getByTestId("vista-mhs-hardware")).toBeInTheDocument();
    expect(screen.getByTestId("mhs-envelope-svg")).toBeInTheDocument();

    // Están los 6 dispositivos MHS+
    for (const id of [
      "mhs-brazo-6dof",
      "mhs-klipper",
      "mhs-scpi",
      "mhs-modbus",
      "mhs-microscopio",
      "mhs-faro-133",
    ]) {
      expect(screen.getByTestId(`mhs-disp-${id}`)).toBeInTheDocument();
    }

    // Ejecutar deshabilitado sin simulación previa
    const btnEjecutar = screen.getByTestId("mhs-ejecutar-boton") as HTMLButtonElement;
    expect(btnEjecutar.disabled).toBe(true);

    // Simular en Gemelo Digital habilita Ejecutar con Ticket SHA-256
    fireEvent.click(screen.getByTestId("mhs-simular-boton"));
    await waitFor(() => {
      expect(screen.getByTestId("mhs-simulacion-resumen")).toHaveTextContent(/Seguro · margen colisión/);
      expect(screen.getByTestId("mhs-trayectoria-svg")).toBeInTheDocument();
      expect((screen.getByTestId("mhs-ejecutar-boton") as HTMLButtonElement).disabled).toBe(false);
    });

    fireEvent.click(screen.getByTestId("mhs-ejecutar-boton"));
    await waitFor(() => {
      expect(screen.getByTestId("mhs-aviso")).toHaveTextContent(/ticket single-use SHA-256/);
      // Ticket consumido -> botón vuelve a deshabilitarse
      expect((screen.getByTestId("mhs-ejecutar-boton") as HTMLButtonElement).disabled).toBe(true);
    });

    // Activar PARADA DE EMERGENCIA E-STOP -> Direct Law + panel Rearme 2 pasos
    fireEvent.click(screen.getByTestId("mhs-estop-boton"));
    expect(screen.getByTestId("mhs-panel-rearme")).toBeInTheDocument();
    expect(screen.getByTestId("pie-ley-estado")).toHaveTextContent("E-STOP · Directa");

    // Rearme con 2 factores iguales debe rechazarse
    fireEvent.change(screen.getByTestId("mhs-rearme-conf1"), { target: { value: "IGUAL" } });
    fireEvent.change(screen.getByTestId("mhs-rearme-conf2"), { target: { value: "IGUAL" } });
    fireEvent.click(screen.getByTestId("mhs-rearmar-boton"));
    await waitFor(() => {
      expect(screen.getByTestId("mhs-aviso")).toHaveTextContent(/Rearme rechazado/);
      expect(screen.getByTestId("mhs-panel-rearme")).toBeInTheDocument();
    });

    // Rearme humano con 2 factores distintos desbloquea el sistema
    fireEvent.change(screen.getByTestId("mhs-rearme-conf1"), { target: { value: "AREA-DESPEJADA" } });
    fireEvent.change(screen.getByTestId("mhs-rearme-conf2"), { target: { value: "LLAVE-FISICA-OK" } });
    fireEvent.click(screen.getByTestId("mhs-rearmar-boton"));
    await waitFor(() => {
      expect(screen.queryByTestId("mhs-panel-rearme")).not.toBeInTheDocument();
      expect(screen.getByTestId("pie-ley-estado")).toHaveTextContent("Ley: Normal");
    });
  });

  it("Ronda 13 — Navegador IA SOTA (Set-of-Mark, Diff AXTree, Skills 0-tok, Pool), Mente Viva Constelación, Chat Timeline/Arena y Aviónica Sparklines/Topología", async () => {
    render(<EsmeEstudioV3 />);

    // 1. Chat v2: selector Motores reales/Local + Timeline plegable + Arena barras comparativas
    const btnMotor = screen.getByTestId("selector-motor-ejecucion");
    expect(btnMotor).toHaveTextContent("Local");
    fireEvent.click(btnMotor);
    expect(btnMotor).toHaveTextContent("Motores reales");

    fireEvent.click(screen.getByTestId("sesion-ses-navegador"));
    fireEvent.click(screen.getByTestId("timeline-toggle-m-2"));
    expect(screen.getByTestId("timeline-pasos-m-2")).toHaveTextContent("WebMCP");
    expect(screen.getByTestId("timeline-pasos-m-2")).toHaveTextContent("Oráculo 10-D");

    fireEvent.click(screen.getByRole("button", { name: "Arena" }));
    fireEvent.click(screen.getByTestId("lanzar-arena"));
    await waitFor(() => {
      expect(screen.getByTestId("arena-barras-comparativas")).toBeInTheDocument();
    });

    // 2. Navegador IA SOTA: Set-of-Mark clicable, Diff AXTree, Skills 0-tok y Pool Paralelo
    fireEvent.click(screen.getByTestId("rail-nav"));
    expect(screen.getByTestId("nav-viewport-som")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("som-badge-e1"));
    expect(screen.getByTestId("nav-aviso")).toHaveTextContent(/Ejecutado @e1/);

    fireEvent.click(screen.getByTestId("nav-diff-calcular"));
    await waitFor(() => {
      expect(screen.getByTestId("nav-diff-barra")).toHaveTextContent(/-96 % tokens/);
    });

    fireEvent.click(screen.getByTestId("nav-subtab-skills"));
    fireEvent.click(screen.getByTestId("ejecutar-skill-skill-ci-github"));
    await waitFor(() => {
      expect(screen.getByTestId("nav-skill-aviso")).toHaveTextContent(/0 tokens/);
    });

    fireEvent.click(screen.getByTestId("nav-pool-boton"));
    await waitFor(() => {
      expect(screen.getByTestId("nav-pool-panel")).toHaveTextContent(/3 contextos/);
    });

    // 3. Mente Viva Constelación: zoom + filtro dominio + aristas curvas Bézier
    fireEvent.click(screen.getByTestId("rail-mente"));
    const svgGrafo = screen.getByTestId("grafo-mente-svg");
    expect(svgGrafo.querySelectorAll("path").length).toBeGreaterThanOrEqual(4);
    fireEvent.click(screen.getByTestId("mente-zoom-mas"));
    expect(screen.getByTestId("mente-zoom-reset")).toHaveTextContent("115 %");
    fireEvent.click(screen.getByTestId("mente-dominio-seguridad"));
    expect(screen.getByTestId("mente-lista-virtual")).toHaveTextContent(/Ed25519/);

    // 4. Aviónica v2: Sparklines por casa + Topología Faro 133 + botón SSH copiable
    fireEvent.click(screen.getByTestId("rail-avionica"));
    expect(screen.getByTestId("avionica-sparklines")).toBeInTheDocument();
    expect(screen.getByTestId("sparkline-anthropic")).toBeInTheDocument();
    expect(screen.getByTestId("sparkline-google")).toBeInTheDocument();
    expect(screen.getByTestId("avionica-topologia")).toHaveTextContent("10.0.0.20");
    fireEvent.click(screen.getByTestId("copiar-ssh-faro"));
    await waitFor(() => {
      expect(screen.getByTestId("copiar-ssh-faro")).toHaveTextContent("ssh-copy-id ops@10.0.0.20");
    });
  });

  it("Ronda 13 — cliente-vivo.ts v2 fail-closed: HTTP 403/400 en MHS+ y Navegador SOTA nunca cae a demo ok:true", async () => {
    const fetchRechazo = vi.fn(async () => ({
      ok: false,
      status: 403,
      json: async () => ({ ok: false, error: "Bloqueado por Envelope 4D / anti-SSRF" }),
    }));
    const cliente = crearClienteVivo({
      tokenInicial: "tok-vivo-r13",
      fetchImpl: fetchRechazo as unknown as typeof fetch,
    });

    const sim = await cliente.simularMhs({ dispositivoId: "mhs-brazo-6dof", comando: "mover", parametros: { x: 999 } });
    expect(sim.ok).toBe(false);
    expect(sim.seguro).toBe(false);

    const exec = await cliente.ejecutarMhs({ dispositivoId: "mhs-brazo-6dof", simulacionId: "sim-falsa" });
    expect(exec.ok).toBe(false);
    expect(exec.ejecutado).toBe(false);

    const som = await cliente.navegarSom({ url: "http://169.254.169.254" });
    expect(som.ok).toBe(false);
    expect(som.cajas).toEqual([]);

    const pool = await cliente.ejecutarPoolNavegador({ urls: ["http://169.254.169.254"] });
    expect(pool.ok).toBe(false);
    expect(pool.resultados).toEqual([]);
  });

  it("Regresión #288 (Visual + E-STOP interlock + SSE mhs + proyectarIso negativo + Navegador live)", async () => {
    // #288-4a: proyectarIso respeta limitesMm.min negativos (brazo 6-DOF [-400..400]) sin colapsar zona de exclusión
    const pMin = proyectarIso([0, -400, 0], [-400, -400, 0], [400, 400, 500]);
    const pZona = proyectarIso([0, -180, 0], [-400, -400, 0], [400, 400, 500]);
    expect(pMin.x).not.toBe(pZona.x);
    expect(pMin.y).not.toBe(pZona.y);

    // #288-3 y #288-4b: SSE "mhs" enclava Direct Law y bloquea Normal/Alternate Law en Aviónica;
    // Navegador live hidrata skills reales, no hardcodea @e5 no-destructiva, limpia captura vieja y filtra sensibles al compilar
    let emitirSse: ((ev: EventoSseV3) => void) | null = null;
    const base = crearClienteVivo({ tokenInicial: null });
    const accionSpy = vi.fn(async () => ({ ok: true, mensaje: "Click vivo en @e5 no destructiva" }));
    const compilarSpy = vi.fn(async (req: { nombre: string; dominio: string; pasos: readonly string[] }) => ({
      ok: true,
      skill: {
        id: "sk-live-1",
        nombre: req.nombre,
        dominio: req.dominio,
        pasosCount: req.pasos.length,
        sha256: "abcdef1234567890",
        ejecucionesCeroTokens: 0,
        autocuraciones: 0,
      },
    }));
    const estopSpy = vi.fn(async () => ({
      ok: false,
      estopActivo: true,
      motivo: "test",
      error: "Fallo enlace serie",
    }));

    const clienteMock: ClienteVivoV3 = {
      ...base,
      tieneToken: () => true,
      obtenerModo: () => "vivo",
      conectarStream: (cb) => {
        emitirSse = cb;
        return () => undefined;
      },
      activarEstopMhs: estopSpy,
      listarSkillsNavegador: async () => ({
        ok: true,
        skills: [
          {
            id: "sk-backend-real",
            nombre: "Skill real hidratada desde backend",
            dominio: "real.ejemplo.com",
            pasosCount: 2,
            sha256: "9988776655443322",
            ejecucionesCeroTokens: 5,
            autocuraciones: 0,
          },
        ],
      }),
      navegarSom: async () => ({
        ok: true,
        url: "https://portal.ejemplo.com:8443/panel",
        titulo: "Panel vivo",
        anchoViewport: 1280,
        altoViewport: 720,
        ocultosBloqueados: 0,
        compresionPct: 95,
        capturaBase64: undefined,
        cajas: [
          { ref: "@e1", rol: "textbox", nombre: "Campo seguro", x: 50, y: 50, width: 200, height: 32 },
          { ref: "@e2", rol: "textbox", nombre: "Clave", x: 50, y: 100, width: 200, height: 32, sensible: true },
          { ref: "@e5", rol: "button", nombre: "Ver informe", x: 50, y: 150, width: 200, height: 32, destructiva: false },
        ],
      }),
      ejecutarAccionNavegador: accionSpy,
      compilarSkillNavegador: compilarSpy,
    };

    render(<EsmeEstudioV3 superficieInicial="navegador" cliente={clienteMock} />);

    // #288-2: sin texto placeholder dentro del viewport SoM (solo badges y svg rejilla)
    const viewportSom = screen.getByTestId("nav-viewport-som");
    expect(viewportSom.textContent).not.toContain("Overlay geométrico calibrado");

    // #288-4: hidratación real de skills, @e5 no destructiva ejecuta en vivo y compilar usa hostname sin puerto + sin sensible
    fireEvent.click(screen.getByTestId("nav-som-boton"));
    await waitFor(() => {
      expect(screen.getByTestId("ref-e5")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("ref-e5"));
    await waitFor(() => {
      expect(accionSpy).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByTestId("nav-subtab-skills"));
    await waitFor(() => {
      expect(screen.getByText("Skill real hidratada desde backend")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("nav-compilar-skill"));
    await waitFor(() => {
      expect(compilarSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          dominio: "portal.ejemplo.com",
          pasos: ["click:@e1", "click:@e5"],
        }),
      );
    });

    // #288-3: SSE "mhs" con estopActivo: true bloquea Normal/Alternate Law en Aviónica y muestra alerta assertive
    emitirSse!({ tipo: "mhs", datos: { estopActivo: true, motivoEstop: "E-STOP remoto SSE" } });
    fireEvent.click(screen.getByTestId("rail-avionica"));
    await waitFor(() => {
      expect(screen.getByTestId("avionica-alerta-estop")).toHaveAttribute("aria-live", "assertive");
      expect((screen.getByTestId("avionica-ley-normal") as HTMLButtonElement).disabled).toBe(true);
      expect((screen.getByTestId("avionica-ley-alterna") as HTMLButtonElement).disabled).toBe(true);
    });

    // #288-1: Topología SVG tiene clipPaths y cajas amplias
    const topo = screen.getByTestId("avionica-topologia");
    expect(topo.querySelectorAll("clipPath").length).toBe(3);

    // #288-3: aviso al operador cuando activarEstopMhs devuelve error de servidor
    fireEvent.click(screen.getByTestId("rail-mhs"));
    fireEvent.click(screen.getByTestId("mhs-estop-boton"));
    await waitFor(() => {
      expect(screen.getByTestId("mhs-aviso")).toHaveTextContent(/Fallo enlace serie/);
    });
  });
});
