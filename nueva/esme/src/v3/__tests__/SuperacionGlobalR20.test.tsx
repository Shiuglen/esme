import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  crearClienteVivo,
  type ClienteVivoV3,
  type RespuestaSuperacionV3,
} from "../cliente-vivo";
import { EsmeEstudioV3 } from "../EsmeEstudioV3";

function crearRespuestaSuperacionEjemplo(mensaje: string): RespuestaSuperacionV3 {
  return {
    ok: true,
    cicloId: "sup-r20-demo-01",
    objetivoAmpliado: `${mensaje} (verificando bordes, memoria previa y segunda opinión)`,
    recuerdosAplicados: [
      "Decisión del día 19: nunca tocar archivos originales sin copia aislada.",
      "Preferencia de formato: español neutro de América y evidencia medible.",
    ],
    pistas: [
      {
        proveedor: "anthropic",
        rol: "autor",
        inicioMs: 0,
        finMs: 620,
        tipoTramo: "leer",
        postura: "Propone arquitectura por capas con rollback seguro.",
        hallazgoClave: "Separa verificación del borrador inicial.",
      },
      {
        proveedor: "google",
        rol: "contraste",
        inicioMs: 120,
        finMs: 740,
        tipoTramo: "probar",
        postura: "Detecta caso borde de límite de cuota y enlace inseguro.",
        hallazgoClave: "Exige bloqueo fail-closed en Direct Law.",
      },
      {
        proveedor: "deepseek",
        rol: "juez-ajeno",
        inicioMs: 760,
        finMs: 1180,
        tipoTramo: "cambiar",
        postura: "Audita el borrador sin ver el historial y eleva el rigor.",
        hallazgoClave: "Caza 2 debilidades y confirma pruebas en copia.",
      },
    ],
    coincidencias: [
      "Las tres IAs coinciden en ejecutar primero sobre copia aislada.",
      "Acuerdo total en devolver recibo verificable y opción de deshacer.",
    ],
    discrepanciasResueltas: [
      "Se resolvió la discrepancia de tiempo de espera priorizando relevo automático sin perder el hilo.",
    ],
    criticaJuezAjeno: {
      proveedorJuez: "deepseek",
      debilidadesCazadas: [
        "Faltaba cubrir el rechazo explícito cuando falla la autorización.",
      ],
      mejorasAplicadas: [
        "Se añadió validación fail-closed y limpieza de rutas locales antes de entregar.",
      ],
      puntuacionInicial: 7.8,
      puntuacionSuperada: 9.6,
    },
    respuestaSuperada:
      "Propuesta superada lista para aplicar: separación limpia de permisos, copia aislada y recibo comprobable.",
    leccionGuardadaEnMemoria:
      "Pasar siempre revisión de juez ajeno ante cambios de autenticación o permisos.",
    reciboSha256: "a94f3c8e21b7d60411e8f9a0b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1",
    duracionTotalMs: 1180,
    oraculoEjecucion: {
      ejecutado: true,
      modo: "sandbox-aislado",
      pruebasCorridas: 3,
      pruebasPasadas: 3,
      resumen: "3/3 invariantes ejecutadas en caja aislada sin red ni disco.",
    },
    artefactoA2ui: {
      id: "a2ui-sup-r22",
      titulo: "Matriz interactiva de permisos y riesgos",
      html: "<!doctype html><html><body><main><h1>Matriz A2UI verificada</h1><p>0 fugas en caja aislada</p></main></body></html>",
      veredictoDominio: "seguridad",
    },
  } as RespuestaSuperacionV3;
}

describe("Ronda 20 — Superación Global de Esme (Inicio → Varias IAs + Juez Ajeno → Estudio Multipista + Rail Editorial)", () => {
  it("destila la Portada (0 tarjetas de bienvenida, 3 sugerencias que desaparecen al escribir) y pliega Control e Ingeniería / Sesiones / Proyectos en el rail", () => {
    render(<EsmeEstudioV3 />);

    // Portada familiar destilada: 1 titular editorial, 4 chips rápidos sin tarjetas pesadas
    expect(screen.getByTestId("portada-viva-chat")).toHaveTextContent("¿En qué trabajamos hoy?");
    expect(screen.getByTestId("portada-sugerencias").children.length).toBe(4);
    expect(screen.queryByTestId("btn-portada-adn")).not.toBeInTheDocument();
    expect(screen.getByTestId("composer-ajustar")).not.toHaveAttribute("open");

    // Al escribir 1 letra desaparecen las 3 sugerencias
    const textarea = screen.getByLabelText("Escribe una instrucción para Esme");
    fireEvent.change(textarea, { target: { value: "a" } });
    expect(screen.queryByTestId("portada-sugerencias")).not.toBeInTheDocument();

    // Rail sereno universal (R35): 4 puertas humanas visibles + Chats recientes abiertos + Más herramientas plegado
    const grupoPrincipal = screen.getByTestId("rail-grupo-principal");
    const grupoIngenieria = screen.getByTestId("rail-grupo-ingenieria");
    expect(grupoPrincipal).toBeInTheDocument();
    expect(grupoIngenieria).toHaveTextContent("Más herramientas");
    expect(grupoIngenieria).not.toHaveAttribute("open");
    expect(screen.getByTestId("rail-grupo-sesiones")).toHaveAttribute("open");
    expect(screen.getByTestId("rail-grupo-proyectos")).not.toHaveAttribute("open");

    for (const id of ["nueva", "artefactos", "proyectos", "auto"]) {
      expect(grupoPrincipal).toContainElement(screen.getByTestId(`rail-${id}`));
    }
    for (const id of ["laboratorio", "mente", "mesa", "plantilla", "documentos", "nav", "tienda", "forja", "avionica", "mhs", "enjambre"]) {
      expect(grupoIngenieria).toContainElement(screen.getByTestId(`rail-${id}`));
    }
  });

  it("ejecuta Superación · A varias IAs desde Inicio, muestra las 4 fases + salto 7,8 → 9,6 y salta al Estudio Multipista", async () => {
    const baseCliente = crearClienteVivo({ baseUrl: "http://127.0.0.1:1" });
    const spySuperar = vi.fn(async (req: { mensaje: string; usarMotoresReales?: boolean; plantillaId?: string }) =>
      crearRespuestaSuperacionEjemplo(req.mensaje),
    );
    const clientePrueba: ClienteVivoV3 = {
      ...baseCliente,
      ejecutarSuperacion: spySuperar,
    };

    render(<EsmeEstudioV3 cliente={clientePrueba} />);

    // 1. Activar el modo Superación · A varias IAs en el compositor
    const toggle = screen.getByTestId("toggle-superacion-viva");
    expect(toggle).toHaveAttribute("aria-checked", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("portada-aviso-superacion")).toBeInTheDocument();

    // 2. Escribir instrucción y ejecutar ciclo con el botón 1-clic
    const textarea = screen.getByLabelText("Escribe una instrucción para Esme");
    fireEvent.change(textarea, {
      target: { value: "Audita el sistema de permisos y elimina cualquier fuga antes de publicar" },
    });
    fireEvent.click(screen.getByTestId("btn-ejecutar-superacion"));

    await waitFor(() => {
      expect(screen.getByTestId("panel-superacion-resultado")).toBeInTheDocument();
    });

    expect(spySuperar).toHaveBeenCalledWith(
      expect.objectContaining({
        mensaje: "Audita el sistema de permisos y elimina cualquier fuga antes de publicar",
      }),
    );

    // 3. Verificar las 4 fases editoriales (Memoria, Coincidencias/Discrepancias, Salto 7,8 → 9,6, Lección, Detalles técnicos)
    expect(screen.getByTestId("superacion-salto-calidad")).toHaveTextContent("7,8 → 9,6");
    expect(screen.getByTestId("superacion-memoria")).toHaveTextContent("Decisión del día 19");
    expect(screen.getByTestId("superacion-contraste")).toHaveTextContent("copia aislada");
    expect(screen.getByTestId("superacion-contraste")).toHaveTextContent("validación fail-closed");
    expect(screen.getByTestId("superacion-leccion")).toHaveTextContent(
      "revisión de juez ajeno",
    );
    expect(screen.getByTestId("superacion-detalles-tecnicos")).toHaveTextContent("a94f3c8e21b7d604");
    expect(screen.getByTestId("superacion-oraculo-badge")).toHaveTextContent(
      "Comprobado en caja aislada · 3/3 pruebas",
    );

    // 3b. Abrir vista interactiva A2UI en el Lienzo Vivo (Split-Pane lado a lado)
    fireEvent.click(screen.getByTestId("btn-abrir-lienzo-superacion"));
    await waitFor(() => {
      expect(screen.getByTestId("panel-lienzo")).toBeInTheDocument();
      const iframe = screen.getByTestId("lienzo-iframe") as HTMLIFrameElement;
      expect(iframe.srcdoc).toContain("Matriz A2UI verificada");
      expect(iframe.srcdoc).toContain("default-src 'none'");
    });

    // 4. Saltar en 1 clic a Estudio Multipista (VistaPlantillaActiva hidratada en disposicion estudio-multipista)
    fireEvent.click(screen.getByTestId("btn-ver-en-multipista"));
    await waitFor(() => {
      const daw = screen.getByTestId("disposicion-estudio-multipista");
      expect(daw).toBeInTheDocument();
      expect(daw).toHaveTextContent("9,6");
    });
  });

  it("actúa fail-closed mostrando aviso claro si ejecutarSuperacion devuelve ok: false", async () => {
    const baseCliente = crearClienteVivo({ baseUrl: "http://127.0.0.1:1" });
    const clienteBloqueado: ClienteVivoV3 = {
      ...baseCliente,
      ejecutarSuperacion: vi.fn(async () => ({
        ...crearRespuestaSuperacionEjemplo("bloqueado"),
        ok: false,
        error: "Operación bloqueada en Direct Law.",
      })),
    };

    render(<EsmeEstudioV3 cliente={clienteBloqueado} />);
    const textarea = screen.getByLabelText("Escribe una instrucción para Esme");
    fireEvent.change(textarea, { target: { value: "Probar bloqueo fail-closed" } });
    fireEvent.click(screen.getByTestId("btn-ejecutar-superacion"));

    await waitFor(() => {
      expect(screen.getByTestId("superacion-error")).toHaveTextContent(
        "Operación bloqueada en Direct Law.",
      );
    });
    expect(screen.queryByTestId("panel-superacion-resultado")).not.toBeInTheDocument();
  });
});
