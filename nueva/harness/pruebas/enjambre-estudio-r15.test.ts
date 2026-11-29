import { describe, expect, it } from "vitest";
import {
  OrquestadorEnjambreEstudio,
  validarHeterogeneidadMultiCasa,
  verificarDisjuncionPropiedad,
  verificarReciboMisionEnjambre,
  type EventoEnjambreEstudio,
} from "../src/flota/enjambre-estudio.js";

describe("Ronda 15 — Enjambre Nativo Multi-Casa (`OrquestadorEnjambreEstudio`)", () => {
  it("ejecuta 4 agentes heterogéneos en paralelo, exige `casaVerificador !== casaAutor`, emite eventos SSE y sella `reciboSha256` verificable", async () => {
    const eventos: EventoEnjambreEstudio[] = [];
    const activosSimultaneos: number[] = [];
    let enVuelo = 0;

    const orq = new OrquestadorEnjambreEstudio({
      onEvento: (ev) => eventos.push(ev),
      ejecutorAgente: async (ctx) => {
        if (ctx.agente.rol !== "verificador") {
          enVuelo += 1;
          activosSimultaneos.push(enVuelo);
          await new Promise<void>((r) => setTimeout(r, 25));
          enVuelo -= 1;
          return {
            ok: true,
            resumen: `Entrega ${ctx.agente.id} (${ctx.agente.casa}) con token filtrado ${"sk_live_"}51H8xABCdefGHIjklMNOpqrSTUvwx123456`,
            tokens: 150,
          };
        }
        return {
          ok: true,
          aprobada: true,
          hallazgos: [],
          resumen: `Auditoría cruzada (${ctx.agente.casa}) aprobó ${ctx.entregasPrevias.length} entregas`,
          tokens: 110,
        };
      },
    });

    const mision = await orq.lanzarMision({
      objetivo: "Construir módulo de facturación y auditar seguridad",
      propietarioId: "usr-ana",
      numAgentes: 4,
    });

    expect(mision.estado).toBe("completada");
    expect(mision.agentes.length).toBe(4);
    // Ejecución realmente paralela de los 3 constructores
    expect(Math.max(...activosSimultaneos)).toBeGreaterThanOrEqual(2);
    // Invariante duro multi-casa: verificador jamás comparte casa con ningún autor
    const ver = mision.agentes.find((a) => a.rol === "verificador")!;
    for (const autor of mision.agentes.filter((a) => a.rol !== "verificador")) {
      expect(ver.casa).not.toBe(autor.casa);
    }
    expect(mision.verificacionCruzada?.aprobada).toBe(true);
    expect(mision.verificacionCruzada?.casaVerificador).toBe(ver.casa);

    // Recibo SHA-256 íntegro (y falla si se altera)
    expect(mision.reciboSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(verificarReciboMisionEnjambre(mision).valido).toBe(true);
    expect(verificarReciboMisionEnjambre({ ...mision, objetivo: "alterado" }).valido).toBe(false);

    // Secretos redactados en el tablero, agentes y eventos
    expect(JSON.stringify(mision)).not.toContain("sk_live_" + "51H8xABCdefGHIjklMNOpqrSTUvwx123456");
    expect(JSON.stringify(eventos)).not.toContain("sk_live_" + "51H8xABCdefGHIjklMNOpqrSTUvwx123456");
    expect(eventos.some((e) => e.tipo === "enjambre-inicio")).toBe(true);
    expect(eventos.some((e) => e.tipo === "enjambre-verificacion")).toBe(true);
    expect(eventos.some((e) => e.tipo === "enjambre-fin")).toBe(true);
  });

  it("rechaza fail-closed colisiones de `ownershipExclusivo` (iguales, prefijos y rutas sensibles) y violación multi-casa (`casaVerificador === casaAutor`)", async () => {
    // 1. Colisión directa y por prefijo de directorio
    const colExacta = verificarDisjuncionPropiedad([
      { id: "ag1", rol: "constructor", propiedadExclusiva: ["src/flota/a.ts"] },
      { id: "ag2", rol: "arquitecto", propiedadExclusiva: ["./src/flota/a.ts"] },
    ]);
    expect(colExacta.valido).toBe(false);

    const colPrefijo = verificarDisjuncionPropiedad([
      { id: "ag1", rol: "constructor", propiedadExclusiva: ["src/flota"] },
      { id: "ag2", rol: "arquitecto", propiedadExclusiva: ["src/flota/enjambre.ts"] },
    ]);
    expect(colPrefijo.valido).toBe(false);

    // Ruta sensible o path traversal bloqueada
    const colSensible = verificarDisjuncionPropiedad([
      { id: "ag1", rol: "constructor", propiedadExclusiva: ["../etc/passwd"] },
      { id: "ver", rol: "verificador", propiedadExclusiva: ["auditoria/verificacion"] },
    ]);
    expect(colSensible.valido).toBe(false);

    // Ruta con `./` interno colisionando con ruta limpia y agente `constructor` bloqueado
    expect(
      verificarDisjuncionPropiedad([
        { id: "ag1", rol: "constructor", propiedadExclusiva: ["src/flota/./a.ts"] },
        { id: "ag2", rol: "arquitecto", propiedadExclusiva: ["src/flota/a.ts"] },
      ]).valido,
    ).toBe(false);
    expect(
      verificarDisjuncionPropiedad([
        { id: "constructor", rol: "constructor", propiedadExclusiva: ["src/a"] },
        { id: "ver", rol: "verificador", propiedadExclusiva: ["auditoria"] },
      ]).valido,
    ).toBe(false);

    // 2. Violación multi-casa rechazada
    const mismaCasa = validarHeterogeneidadMultiCasa([
      { id: "autor-codigo", rol: "constructor", casa: "anthropic" },
      { id: "verificador", rol: "verificador", casa: "anthropic" },
    ]);
    expect(mismaCasa.valido).toBe(false);

    const orq = new OrquestadorEnjambreEstudio();
    await expect(
      orq.lanzarMision({
        objetivo: "Intento con colisión de rutas",
        propietarioId: "usr-ana",
        asignacionPersonalizada: [
          { id: "a1", rol: "constructor", casa: "anthropic", propiedadExclusiva: ["src/mod"] },
          { id: "a2", rol: "arquitecto", casa: "deepseek", propiedadExclusiva: ["src/mod/sub.ts"] },
          { id: "ver", rol: "verificador", casa: "google", propiedadExclusiva: ["auditoria"] },
        ],
      }),
    ).rejects.toThrow(/colisión de propiedad/i);

    await expect(
      orq.lanzarMision({
        objetivo: "Intento de auto-aprobación misma casa",
        propietarioId: "usr-ana",
        asignacionPersonalizada: [
          { id: "a1", rol: "constructor", casa: "google", propiedadExclusiva: ["src/mod"] },
          { id: "ver", rol: "verificador", casa: "google", propiedadExclusiva: ["auditoria"] },
        ],
      }),
    ).rejects.toThrow(/invariante multi-casa/i);
  });

  it("ejecuta ciclo `[fix] -> reintento acotado (máx 1 ronda) -> [approved]` y falla honestamente si persiste el rechazo", async () => {
    const hallazgosRecibidos: string[][] = [];
    const orqOk = new OrquestadorEnjambreEstudio({
      ejecutorAgente: async (ctx) => {
        if (ctx.agente.rol !== "verificador") {
          hallazgosRecibidos.push([...ctx.hallazgosFix]);
          return { ok: true, resumen: `Ronda ${ctx.ronda} lista`, tokens: 100 };
        }
        if (ctx.ronda === 1) {
          return {
            ok: true,
            aprobada: false,
            hallazgos: ["Falta validación de límites en entrada"],
            resumen: "[fix] Falta validación de límites en entrada",
            tokens: 80,
          };
        }
        return {
          ok: true,
          aprobada: true,
          hallazgos: [],
          resumen: "[approved] Validación de límites verificada en ronda 2",
          tokens: 80,
        };
      },
    });

    const mOk = await orqOk.lanzarMision({
      objetivo: "Corregir módulo tras auditoría cruzada",
      propietarioId: "usr-ana",
      numAgentes: 2,
    });
    expect(mOk.estado).toBe("completada");
    expect(mOk.rondasCorreccion).toBe(1);
    expect(mOk.verificacionCruzada?.aprobada).toBe(true);
    expect(mOk.verificacionCruzada?.ronda).toBe(2);
    expect(hallazgosRecibidos[0]).toEqual([]);
    expect(hallazgosRecibidos[1]).toEqual(["Falta validación de límites en entrada"]);
    expect(mOk.mensajes.some((m) => m.tipo === "fix")).toBe(true);
    expect(mOk.mensajes.some((m) => m.tipo === "aprobado")).toBe(true);
    expect(verificarReciboMisionEnjambre(mOk).valido).toBe(true);

    // Si el verificador sigue rechazando en ronda 2 -> NO entra en bucle infinito; falla honestamente
    let rondasVer = 0;
    const orqFallo = new OrquestadorEnjambreEstudio({
      ejecutorAgente: async (ctx) => {
        if (ctx.agente.rol === "verificador") {
          rondasVer += 1;
          return { ok: true, aprobada: false, hallazgos: ["Persiste fallo"], resumen: "[fix] Persiste fallo", tokens: 60 };
        }
        return { ok: true, resumen: "Intento", tokens: 60 };
      },
    });
    const mFallo = await orqFallo.lanzarMision({
      objetivo: "Misión que no supera auditoría",
      propietarioId: "usr-ana",
      numAgentes: 2,
    });
    expect(mFallo.estado).toBe("fallida");
    expect(rondasVer).toBe(2); // 1 inicial + máximo 1 ronda de corrección
    expect(mFallo.rondasCorreccion).toBe(1);
    expect(verificarReciboMisionEnjambre(mFallo).valido).toBe(true);
  });

  it("cancela realmente subagentes en vuelo vía `AbortSignal`, aísla misiones por `propietarioId` y bloquea bajo `Direct Law`", async () => {
    let directLaw = false;
    let senalesAbortadas = 0;

    const orq = new OrquestadorEnjambreEstudio({
      estaDirectLawActiva: () => directLaw,
      ejecutorAgente: async (ctx) => {
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, 2000);
          ctx.signal.addEventListener(
            "abort",
            () => {
              senalesAbortadas += 1;
              clearTimeout(t);
              resolve();
            },
            { once: true },
          );
        });
        return { ok: true, resumen: "terminado", tokens: 50 };
      },
    });

    // 1. Lanzar misión en vuelo de usr-ana y cancelar vía `cancelarMision`
    const { misionId, completada } = orq.iniciarMisionAsync({
      objetivo: "Misión larga cancelable en vuelo",
      propietarioId: "usr-ana",
      numAgentes: 3,
    });

    // Otro miembro o invitado NO puede cancelar ni leer la misión de usr-ana
    expect(orq.cancelarMision(misionId, { id: "usr-bruno", rol: "miembro" }).ok).toBe(false);
    expect(orq.cancelarMision(misionId, { id: "usr-inv", rol: "invitado" }).ok).toBe(false);
    expect(orq.obtenerMisionPara(misionId, { id: "usr-bruno", rol: "miembro" })).toBeNull();
    expect(orq.listarMisionesPara({ id: "usr-bruno", rol: "miembro" }).length).toBe(0);
    expect(orq.listarMisionesPara({ id: "usr-ana", rol: "miembro" }).length).toBe(1);
    expect(orq.listarMisionesPara({ id: "admin-1", rol: "admin" }).length).toBe(1);

    // Esperar un tick para que los 2 autores entren en vuelo y cancelar como propietario
    await new Promise<void>((r) => setTimeout(r, 20));
    const resCancel = orq.cancelarMision(misionId, { id: "usr-ana", rol: "miembro" });
    expect(resCancel.ok).toBe(true);

    const mCancelada = await completada;
    expect(mCancelada.estado).toBe("cancelada");
    expect(senalesAbortadas).toBeGreaterThanOrEqual(2);
    expect(verificarReciboMisionEnjambre(mCancelada).valido).toBe(true);

    // 2. Bajo Direct Law, lanzar misión queda bloqueado fail-closed
    directLaw = true;
    await expect(
      orq.lanzarMision({
        objetivo: "Bloqueada en Direct Law",
        propietarioId: "usr-ana",
        numAgentes: 2,
      }),
    ).rejects.toThrow(/Direct Law/i);
  });

  it("regresión Red-Team #341: presupuesto tokens en verificador (#1), rechazo si hay hallazgos abiertos (#2), autores no aprobados en misión fallida (#3) y bloqueo rutas sensibles (#4)", async () => {
    // #341-1: verificador que excede presupuestoTokens NO puede aprobar ni completar la misión
    const orqPres = new OrquestadorEnjambreEstudio({
      ejecutorAgente: async (ctx) =>
        ctx.agente.rol === "verificador"
          ? { ok: true, aprobada: true, hallazgos: [], resumen: "ok", tokens: 5000 }
          : { ok: true, resumen: "ok", tokens: 50 },
    });
    const mPres = await orqPres.lanzarMision({
      objetivo: "Prueba presupuesto verificador",
      propietarioId: "usr-ana",
      numAgentes: 2,
      presupuestoTokens: 256,
    });
    expect(mPres.estado).toBe("fallida");
    expect(mPres.agentes.every((a) => a.estado !== "aprobado")).toBe(true);
    expect(verificarReciboMisionEnjambre(mPres).valido).toBe(true);

    // #341-2: verificador con `aprobada: true` pero `hallazgos` no vacíos DEBE tratarse como no aprobada
    const orqHall = new OrquestadorEnjambreEstudio({
      ejecutorAgente: async (ctx) =>
        ctx.agente.rol === "verificador"
          ? { ok: true, aprobada: true, hallazgos: ["CRITICO: inyección SQL sin parchear"], resumen: "aprobada con hallazgo", tokens: 40 }
          : { ok: true, resumen: "entrega", tokens: 40 },
    });
    const mHall = await orqHall.lanzarMision({
      objetivo: "Prueba contradicción aprobada + hallazgos",
      propietarioId: "usr-ana",
      numAgentes: 2,
      maxRondasCorreccion: 0,
    });
    expect(mHall.estado).toBe("fallida");
    expect(mHall.verificacionCruzada?.aprobada).toBe(false);
    // #341-3: en misión fallida por rechazo del verificador, los autores JAMÁS quedan en estado `aprobado`
    expect(mHall.agentes.find((a) => a.rol === "constructor")?.estado).toBe("requiere-fix");
    expect(verificarReciboMisionEnjambre(mHall).valido).toBe(true);

    // #341-4: rutas de secretos y memoria protegida rechazadas en `verificarDisjuncionPropiedad`
    for (const rutaSensible of [
      ".env.production",
      "certs/server.key",
      "backup/clave.pem",
      ".config/esme/mente",
      "certs/keystore.p12",
      "vault/token.secret",
      "rea/personal.md",
    ]) {
      const r = verificarDisjuncionPropiedad([
        { id: "autor-1", rol: "constructor", propiedadExclusiva: [rutaSensible] },
        { id: "ver", rol: "verificador", propiedadExclusiva: ["auditoria/verificacion"] },
      ]);
      expect(r.valido, `debía bloquear ruta sensible ${rutaSensible}`).toBe(false);
    }
  });
});
