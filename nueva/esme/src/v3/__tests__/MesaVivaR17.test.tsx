import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EsmeEstudioV3 } from "../EsmeEstudioV3";
import { crearClienteVivo, type ClienteVivoV3 } from "../cliente-vivo";
import { PALETAS_ESTUDIO } from "../paleta-estudio";
import { VistaMesaViva } from "../vistas/VistaMesaViva";

describe("Ronda 18 — La Mesa Viva Operativa Real (Salud Espacio + Checkpoints SHA-256 + Radar Mente Viva + Folding)", () => {
  it("navega a Mesa Viva desde el rail sin sliders falsos MRR ni tarjetas de venta y opera las 4 tarjetas reales", async () => {
    render(<EsmeEstudioV3 />);

    fireEvent.click(screen.getByTestId("rail-mesa"));

    expect(await screen.findByTestId("vista-mesa-viva")).toBeTruthy();
    expect(screen.getByText(/Mesa Viva de Operaciones/i)).toBeTruthy();
    expect(screen.getByTestId("omnibarra-system-one")).toBeTruthy();

    // Cero demos de venta, cero sliders MRR, cero subproductos ficticios
    expect(screen.queryByTestId("tarjeta-widget-generativo")).toBeNull();
    expect(screen.queryByTestId("tarjeta-subproductos-negocio")).toBeNull();
    expect(screen.queryByText(/MRR B2B/i)).toBeNull();
    expect(screen.queryByText(/Subproductos Rentables/i)).toBeNull();
    expect(document.querySelectorAll('input[type="range"]').length).toBe(0);

    // 1. Radar Multimodal con toggle «Guardar en Mente Viva»
    const tarjetaRadar = screen.getByTestId("tarjeta-radar-videos");
    const checkGuardarMente = within(tarjetaRadar).getByTestId("check-guardar-mente") as HTMLInputElement;
    expect(checkGuardarMente.checked).toBe(true);
    fireEvent.click(checkGuardarMente);
    expect(checkGuardarMente.checked).toBe(false);
    fireEvent.click(checkGuardarMente);
    expect(checkGuardarMente.checked).toBe(true);

    // 2. Auditor Empírico de Folding (ejecuta auditoría y cambia escenario)
    fireEvent.click(screen.getByTestId("btn-ejecutar-folding"));
    await waitFor(() => {
      expect(screen.getByText(/Verificador Independiente/i)).toBeTruthy();
    });

    // 3. Pulso Real del Espacio y Motores IA
    const tarjetaSalud = screen.getByTestId("tarjeta-salud-espacio");
    expect(within(tarjetaSalud).getByTestId("salud-git-rama").textContent).toMatch(/esme-project-scaling/i);
    expect(within(tarjetaSalud).getByTestId("salud-git-head").textContent).toMatch(/HEAD/i);
    expect(within(tarjetaSalud).getByTestId("salud-git-pendientes").textContent).toMatch(/0 \(limpio\)/i);
    const listaClis = within(tarjetaSalud).getByTestId("salud-clis-lista");
    expect(within(listaClis).getByText("claude")).toBeTruthy();
    expect(within(listaClis).getByText("gemini")).toBeTruthy();
    expect(within(listaClis).getByText("qwen")).toBeTruthy();
    expect(within(listaClis).getByText("opencode")).toBeTruthy();
    expect(within(tarjetaSalud).getByTestId("salud-mente-nodos").textContent).toMatch(/nodos activos/i);
    expect(within(tarjetaSalud).getByTestId("salud-sistema-ram").textContent).toMatch(/MB/i);

    fireEvent.click(within(tarjetaSalud).getByTestId("btn-refrescar-diagnostico"));

    // 4. Checkpoints Reversibles SHA-256 + acceso directo Tienda Ed25519
    const tarjetaCheckpoints = screen.getByTestId("tarjeta-checkpoints");
    const inputEtiqueta = within(tarjetaCheckpoints).getByTestId("input-etiqueta-checkpoint");
    fireEvent.change(inputEtiqueta, { target: { value: "Pre-refactor módulo ADN" } });
    fireEvent.click(within(tarjetaCheckpoints).getByTestId("btn-crear-checkpoint"));

    await waitFor(() => {
      expect(within(tarjetaCheckpoints).getByText("Pre-refactor módulo ADN")).toBeTruthy();
      expect(within(tarjetaCheckpoints).getByTestId("estado-checkpoint").textContent).toMatch(/sha256:[0-9a-f]{8}/i);
    });

    const btnsRestaurar = within(tarjetaCheckpoints).getAllByTestId("btn-restaurar-checkpoint");
    expect(btnsRestaurar.length).toBeGreaterThan(0);
    fireEvent.click(btnsRestaurar[0]!);
    await waitFor(() => {
      expect(within(tarjetaCheckpoints).getByTestId("estado-checkpoint").textContent).toMatch(/Restaurado/i);
    });

    const btnTienda = within(tarjetaCheckpoints).getByTestId("btn-abrir-tienda");
    expect(btnTienda.textContent).toMatch(/Abrir Tienda Ed25519 \(90 activos\)/i);
  });

  it("hidrata y opera en vivo obtenerSaludEspacio, crearCheckpoint, restaurarCheckpoint, absorberVideoYoutube(guardarEnMente) y onAbrirTienda", async () => {
    const clienteBase = crearClienteVivo();
    const obtenerSaludEspacio = vi.fn().mockResolvedValue({
      ok: true,
      git: {
        rama: "main-empresa",
        head: "f91a2bc",
        limpio: false,
        cambiosPendientes: 3,
        esWorktree: false,
      },
      clis: [
        { nombre: "claude", instalado: true, version: "2.1.4" },
        { nombre: "gemini", instalado: true, version: "1.9.0" },
        { nombre: "qwen", instalado: true, version: "0.4.2" },
        { nombre: "opencode", instalado: false, version: "no detectado" },
      ],
      menteViva: { nodosActivos: 42, estado: "sano", almacenamientoMb: 12.4 },
      sistema: { ramUsadaMb: 256, ramTotalMb: 8192, uptimeSegundos: 7260 },
      totalActivosTienda: 90,
      version: "3.18.0",
    });

    const listarCheckpoints = vi.fn().mockResolvedValue({
      ok: true,
      checkpoints: [
        {
          id: "chk-real-01",
          etiqueta: "Despliegue Faro 133",
          fechaIso: "2026-11-29T20:00:00.000Z",
          sha256: "abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890",
        },
      ],
    });

    const crearCheckpoint = vi.fn().mockResolvedValue({
      ok: true,
      checkpoint: {
        id: "chk-real-02",
        etiqueta: "Antes de piloto",
        fechaIso: "2026-11-29T20:35:00.000Z",
        sha256: "99887766554433221100ffeeddccbbaa99887766554433221100ffeeddccbbaa",
      },
    });

    const restaurarCheckpoint = vi.fn().mockResolvedValue({
      ok: true,
      verificadoSha256: true,
      snapshot: { urlVideo: "https://youtu.be/pZWPq_ZAmM4", guardarEnMente: true },
    });

    const absorberVideoYoutube = vi.fn().mockResolvedValue({
      ok: true,
      videoId: "Xyb1Bn_L2U4",
      url: "https://youtu.be/Xyb1Bn_L2U4",
      titulo: "Video verificado piloto",
      canal: "AI Engineer",
      duracionSeg: 615,
      idioma: "en",
      totalSegmentos: 180,
      puntosClave: ["[01:10] Regla operativa validada"],
      sha256: "1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef",
      guardadoEnMente: true,
    });

    const clienteMock = {
      ...clienteBase,
      absorberVideoYoutube,
      obtenerSaludEspacio,
      listarCheckpoints,
      crearCheckpoint,
      restaurarCheckpoint,
    } as unknown as ClienteVivoV3;

    const onAbrirTienda = vi.fn();

    render(
      <VistaMesaViva
        pal={PALETAS_ESTUDIO.nyx}
        cliente={clienteMock}
        nombreAdn="Nyx"
        onAbrirEstudioAdn={vi.fn()}
        onIrAChatConPrompt={vi.fn()}
        onAbrirEnjambre={vi.fn()}
        onAbrirDocumentos={vi.fn()}
        onAbrirTienda={onAbrirTienda}
      />,
    );

    // Hidratación inicial de salud y checkpoints
    await waitFor(() => {
      expect(obtenerSaludEspacio).toHaveBeenCalledTimes(1);
      expect(listarCheckpoints).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("salud-git-rama").textContent).toBe("main-empresa");
      expect(screen.getByTestId("salud-git-head").textContent).toContain("f91a2bc");
      expect(screen.getByTestId("salud-git-pendientes").textContent).toContain("3 cambios");
      expect(screen.getByTestId("salud-mente-nodos").textContent).toContain("42 nodos activos");
      expect(screen.getByText("Despliegue Faro 133")).toBeTruthy();
      expect(screen.getByText("sha256:abcdef12")).toBeTruthy();
    });

    // Refrescar diagnóstico llama de nuevo al backend
    fireEvent.click(screen.getByTestId("btn-refrescar-diagnostico"));
    await waitFor(() => {
      expect(obtenerSaludEspacio).toHaveBeenCalledTimes(2);
    });

    // Crear checkpoint envía etiqueta y snapshot real
    fireEvent.change(screen.getByTestId("input-etiqueta-checkpoint"), { target: { value: "Antes de piloto" } });
    fireEvent.click(screen.getByTestId("btn-crear-checkpoint"));
    await waitFor(() => {
      expect(crearCheckpoint).toHaveBeenCalledWith(
        expect.objectContaining({
          etiqueta: "Antes de piloto",
          snapshot: expect.objectContaining({ ramaGit: "main-empresa", commitCorto: "f91a2bc" }),
        }),
      );
      expect(screen.getByText("Antes de piloto")).toBeTruthy();
      expect(screen.getByText("sha256:99887766")).toBeTruthy();
    });

    // Restaurar checkpoint pasa el ID exacto y marca estado verificado
    const btnsRestaurar = screen.getAllByTestId("btn-restaurar-checkpoint");
    fireEvent.click(btnsRestaurar[0]!);
    await waitFor(() => {
      expect(restaurarCheckpoint).toHaveBeenCalledWith("chk-real-02");
      expect(screen.getByTestId("estado-checkpoint").textContent).toContain("99887766");
    });

    // Radar Multimodal pasa guardarEnMente: true y luego false al alternar el checkbox
    fireEvent.change(screen.getByTestId("input-url-video-mesa"), { target: { value: "https://youtu.be/Xyb1Bn_L2U4" } });
    fireEvent.click(screen.getByTestId("btn-absorber-video-mesa"));
    await waitFor(() => {
      expect(absorberVideoYoutube).toHaveBeenCalledWith({
        urlOId: "https://youtu.be/Xyb1Bn_L2U4",
        guardarEnMente: true,
      });
      expect(screen.getByTestId("video-sello-mente").textContent).toContain("en Mente Viva");
    });

    fireEvent.click(screen.getByTestId("check-guardar-mente"));
    fireEvent.click(screen.getByTestId("btn-absorber-video-mesa"));
    await waitFor(() => {
      expect(absorberVideoYoutube).toHaveBeenLastCalledWith({
        urlOId: "https://youtu.be/Xyb1Bn_L2U4",
        guardarEnMente: false,
      });
    });

    // Acceso directo a La Tienda Ed25519
    fireEvent.click(screen.getByTestId("btn-abrir-tienda"));
    expect(onAbrirTienda).toHaveBeenCalledTimes(1);
  });

  it("falla cerrado ante esquemas URL hostiles y ante errores reales del backend de checkpoints/salud", async () => {
    const clienteBase = crearClienteVivo();
    const absorberVideoYoutube = vi.fn();
    const obtenerSaludEspacio = vi.fn().mockResolvedValue({
      ok: false,
      error: "Faro en modo Direct Law",
    });
    const restaurarCheckpoint = vi.fn().mockResolvedValue({
      ok: false,
      error: "SHA-256 corrupto en disco",
    });

    const clienteMock = {
      ...clienteBase,
      absorberVideoYoutube,
      obtenerSaludEspacio,
      restaurarCheckpoint,
    } as unknown as ClienteVivoV3;

    render(
      <VistaMesaViva
        pal={PALETAS_ESTUDIO.marfil}
        cliente={clienteMock}
        nombreAdn="Marfil"
        onAbrirEstudioAdn={vi.fn()}
        onIrAChatConPrompt={vi.fn()}
        onAbrirEnjambre={vi.fn()}
        onAbrirDocumentos={vi.fn()}
      />,
    );

    // Error real del backend de salud visible en alert
    await waitFor(() => {
      expect(screen.getByTestId("error-salud-espacio").textContent).toContain("Direct Law");
    });

    // Bloqueo fail-closed de javascript: en Radar Multimodal (sin invocar backend)
    fireEvent.change(screen.getByTestId("input-url-video-mesa"), { target: { value: "javascript:alert(1)" } });
    fireEvent.click(screen.getByTestId("btn-absorber-video-mesa"));
    expect(screen.getByTestId("error-video-mesa").textContent).toMatch(/bloqueado/i);
    expect(absorberVideoYoutube).not.toHaveBeenCalled();

    // Error real fail-closed al restaurar un checkpoint corrupto
    const btnRestaurar = screen.getAllByTestId("btn-restaurar-checkpoint")[0]!;
    fireEvent.click(btnRestaurar);
    await waitFor(() => {
      expect(screen.getByTestId("estado-checkpoint").textContent).toContain("SHA-256 corrupto");
    });
  });

  it("Ronda 22 — muestra Autocrítica y Frontera Real con medidas en frío, brechas honestas atacables en 1 clic, Oráculo y artefacto A2UI seguro", async () => {
    // 1. Verificar oraculoEjecucion + artefactoA2ui con CSP estricta y escape anti-XSS en cliente-vivo
    const clienteLocal = crearClienteVivo({ tokenInicial: null });
    const resSup = await clienteLocal.ejecutarSuperacion({
      mensaje: "Valida tabla financiera <script>alert(1)</script> con 12 filas",
    });
    expect(resSup.ok).toBe(true);
    expect(resSup.oraculoEjecucion?.ejecutado).toBe(true);
    expect(resSup.oraculoEjecucion?.pruebasPasadas).toBe(3);
    expect(resSup.artefactoA2ui?.html).toContain("default-src 'none'");
    expect(resSup.artefactoA2ui?.html).not.toContain("<script>alert(1)</script>");
    expect(resSup.artefactoA2ui?.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");

    // 2. Verificar fail-closed de obtenerAutodiagnosticoFrontera ante 403
    const fetch403 = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      json: async () => ({ error: "Solo miembros y administradores" }),
    });
    const cliente403 = crearClienteVivo({
      tokenInicial: "tok-r22",
      fetchImpl: fetch403 as unknown as typeof fetch,
    });
    const diag403 = await cliente403.obtenerAutodiagnosticoFrontera();
    expect(diag403.ok).toBe(false);
    expect(diag403.error).toContain("miembros");

    // 3. Hidratación viva de panel-autodiagnostico-frontera en VistaMesaViva + botón Atacar en Superación
    const obtenerAutodiagnosticoFrontera = vi.fn().mockResolvedValue({
      ok: true,
      origen: "vivo",
      version: "3.22.0",
      medidoEnIso: "2026-11-29T22:32:00.000Z",
      medidas: {
        memoriaRssMb: 88,
        pesoInterfazKb: 630,
        activosVerificados: 90,
        casasActivas: 4,
        oraculoActivo: true,
      },
      fortalezasMedidas: ["Oráculo determinista activo en caja aislada."],
      autocriticaAbierta: [
        {
          id: "brecha-monolito-api",
          titulo: "Particionar servidor monolítico en módulos",
          realidadActual: "El servidor principal supera 6.000 líneas en un solo archivo.",
          referenteFrontera: "Arquitectura modular por dominio",
          siguienteAccion: "Extraer enrutadores por superficie manteniendo 100 % pruebas verdes.",
          promptAtaque: "Propone un plan incremental seguro para dividir el servidor en módulos pequeños.",
        },
      ],
    });
    const clienteMock = {
      ...clienteLocal,
      obtenerAutodiagnosticoFrontera,
    } as ClienteVivoV3;
    const onIrAChatConPrompt = vi.fn();

    render(
      <VistaMesaViva
        pal={PALETAS_ESTUDIO.marfil}
        cliente={clienteMock}
        nombreAdn="Marfil"
        onAbrirEstudioAdn={vi.fn()}
        onIrAChatConPrompt={onIrAChatConPrompt}
        onAbrirEnjambre={vi.fn()}
        onAbrirDocumentos={vi.fn()}
      />,
    );

    const panel = screen.getByTestId("panel-autodiagnostico-frontera");
    await waitFor(() => {
      expect(obtenerAutodiagnosticoFrontera).toHaveBeenCalledTimes(1);
      expect(within(panel).getByTestId("autocritica-medidas-frias")).toHaveTextContent("88 MB");
      expect(within(panel).getByTestId("autocritica-medidas-frias")).toHaveTextContent("630 KB");
      expect(within(panel).getByTestId("brecha-frontera-brecha-monolito-api")).toHaveTextContent(
        "Particionar servidor monolítico",
      );
    });

    fireEvent.click(within(panel).getByTestId("btn-atacar-brecha-brecha-monolito-api"));
    expect(onIrAChatConPrompt).toHaveBeenCalledWith(
      "Propone un plan incremental seguro para dividir el servidor en módulos pequeños.",
    );
  });
});
