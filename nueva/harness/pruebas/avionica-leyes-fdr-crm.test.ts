import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { EstadoTriSO } from "../src/aislamiento/tri-so.js";
import { jsonCanonico } from "../src/dirigir/recibo.js";
import {
  CajaNegraVuelo,
  ControladorLeyesVuelo,
  auditarIntegridadCajaNegra,
  ejecutarChequeoPreVuelo,
  evaluarSensoresVuelo,
  evaluarVotacionNVersionCRM,
  normalizarCasaAvionica,
  verificarSelloPreVuelo,
  type SensoresVueloAgentico,
} from "../src/avionica/index.js";
import { GestorMandatosEd25519 } from "../src/organismo/revisor-ciego-y-mandatos.js";

const RAIZ_TMP = "/tmp/esme-swarm-r9-avionica";
const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);

function estadoTriSOSano(): EstadoTriSO {
  return {
    plataforma: "linux",
    backend: "linux-bwrap",
    disponible: true,
    version: "0.11.1",
    tipoLlavero: "secret-service",
  };
}

function sensoresSanos(overrides: Partial<SensoresVueloAgentico> = {}): SensoresVueloAgentico {
  return {
    estadoTriSO: estadoTriSOSano(),
    revisorCiego: { bloqueosConsecutivos: 0, pausaSeguridad: false },
    integridadIntacta: true,
    verificadorPrimarioVerde: true,
    verificadorSecundarioVerde: true,
    proveedorPrimarioSano: true,
    gastoActualUSD: 2.5,
    presupuestoMaxUSD: 20,
    ...overrides,
  };
}

describe("Ronda 9 — Invenciones I01 + I02 (Aeronáutica): Leyes de Vuelo, Caja Negra FDR, Pre-Vuelo y Votación N-Version CRM", () => {
  beforeAll(() => {
    rmSync(RAIZ_TMP, { recursive: true, force: true });
    mkdirSync(RAIZ_TMP, { recursive: true, mode: 0o700 });
  });

  afterAll(() => {
    rmSync(RAIZ_TMP, { recursive: true, force: true });
  });

  it("Leyes de Vuelo Agénticas (Normal → Alternate → Direct): degrada en 0 latencia, bloquea 100 % autonomía en Direct Law y exige pre-vuelo sellado + histéresis para recuperar", () => {
    const dirCopia = path.join(RAIZ_TMP, "copia-limpia");
    mkdirSync(dirCopia, { recursive: true, mode: 0o700 });

    let ahoraMs = Date.parse("2026-11-28T21:10:00.000Z");
    const reloj = () => new Date(ahoraMs);

    const ctrl = new ControladorLeyesVuelo({
      leyInicial: "normal-law",
      ventanaHisteresisLecturasLimpias: 3,
      ventanaHisteresisMs: 30_000,
      ahora: reloj,
    });

    // 1. Normal Law sana -> permite edición aislada, pero irreversible sigue exigiendo mandato
    const evNormal = ctrl.evaluar(sensoresSanos());
    expect(evNormal.leyActiva).toBe("normal-law");
    expect(evNormal.ejecucionAutonomaPermitida).toBe(true);
    expect(
      ctrl.evaluarAccion({ tipo: "edicion-aislada", descripcion: "Refactor local", costeEstimadoUSD: 0.5 }).permitida,
    ).toBe(true);
    expect(
      ctrl.evaluarAccion({ tipo: "irreversible", descripcion: "Pago", costeEstimadoUSD: 1, tieneMandatoValido: false }).permitida,
    ).toBe(false);
    expect(
      ctrl.evaluarAccion({ tipo: "irreversible", descripcion: "Pago con mandato", costeEstimadoUSD: 1, tieneMandatoValido: true }).permitida,
    ).toBe(true);

    // 2. Alternate Law inmediata por 429 del proveedor primario -> bloquea irreversibles y exige revisión cruzada de otra casa
    ahoraMs += 1_000;
    const evAlt = ctrl.evaluar(sensoresSanos({ proveedorPrimarioSano: false }));
    expect(evAlt.leyActiva).toBe("alternate-law");
    expect(evAlt.cambioAplicado).toBe(true);
    expect(evAlt.direccion).toBe("degradacion");
    expect(evAlt.requiereRevisionCruzadaOtraCasa).toBe(true);

    // Irreversible bloqueada en Alternate Law incluso con mandato
    expect(
      ctrl.evaluarAccion({ tipo: "irreversible", descripcion: "Desplegar", costeEstimadoUSD: 0.5, tieneMandatoValido: true }).permitida,
    ).toBe(false);
    // Edición sin revisión cruzada o misma casa (incluyendo alias claude == anthropic) -> bloqueada
    expect(
      ctrl.evaluarAccion({
        tipo: "edicion-aislada",
        descripcion: "Editar auth",
        costeEstimadoUSD: 0.5,
        casaAutora: "anthropic",
        casaRevisoraCruzada: "Claude",
        revisionCruzadaAprobada: true,
      }).permitida,
    ).toBe(false);
    // Edición con revisión cruzada de otra casa -> permitida
    expect(
      ctrl.evaluarAccion({
        tipo: "edicion-aislada",
        descripcion: "Editar auth",
        costeEstimadoUSD: 0.5,
        casaAutora: "anthropic",
        casaRevisoraCruzada: "openai",
        revisionCruzadaAprobada: true,
      }).permitida,
    ).toBe(true);

    // También degradan a Alternate Law: fallo parcial verificador secundario, desvío gasto >=85 %, basic_text con consentimiento explícito
    expect(evaluarSensoresVuelo(sensoresSanos({ verificadorSecundarioVerde: false })).leyObjetivoBruta).toBe("alternate-law");
    expect(evaluarSensoresVuelo(sensoresSanos({ gastoActualUSD: 17.5, presupuestoMaxUSD: 20 })).leyObjetivoBruta).toBe("alternate-law");
    expect(
      evaluarSensoresVuelo(
        sensoresSanos({
          estadoTriSO: { ...estadoTriSOSano(), tipoLlavero: "basic_text" },
          consentimientoBasicTextExplicito: true,
        }),
      ).leyObjetivoBruta,
    ).toBe("alternate-law");

    // 3. Direct Law inmediata por falta de sandbox, basic_text sin consentimiento, 3 bloqueos ciegos o violación de integridad
    expect(
      evaluarSensoresVuelo(sensoresSanos({ estadoTriSO: { ...estadoTriSOSano(), disponible: false, backend: "ninguno" } })).leyObjetivoBruta,
    ).toBe("direct-law");
    expect(
      evaluarSensoresVuelo(sensoresSanos({ estadoTriSO: { ...estadoTriSOSano(), tipoLlavero: "basic_text" } })).leyObjetivoBruta,
    ).toBe("direct-law");
    expect(evaluarSensoresVuelo(sensoresSanos({ integridadIntacta: false })).leyObjetivoBruta).toBe("direct-law");
    expect(evaluarSensoresVuelo(sensoresSanos({ gastoActualUSD: Number.NaN })).leyObjetivoBruta).toBe("direct-law");

    // Pre-vuelo capturado ANTES de la degradación a Direct Law (no debe servir para recuperar después)
    const preVueloViejo = ejecutarChequeoPreVuelo({
      carpetaCopiaAislada: dirCopia,
      copiaLimpia: true,
      sandboxDisponible: true,
      llaveroCifrado: true,
      revisorCiegoSano: true,
      integridadIntacta: true,
      gastoActualUSD: 2,
      presupuestoMaxUSD: 20,
      leyObjetivo: "normal-law",
      rollbackDisponible: true,
      puntoRollbackId: "git-sha-previo",
      ahora: reloj,
    });
    expect(preVueloViejo.aprobado).toBe(true);

    ahoraMs += 2_000;
    const evDirect = ctrl.evaluar(sensoresSanos({ revisorCiego: { bloqueosConsecutivos: 3, pausaSeguridad: true } }));
    expect(evDirect.leyActiva).toBe("direct-law");
    expect(evDirect.ejecucionAutonomaPermitida).toBe(false);
    expect(evDirect.sensoresDegradados.some((d) => d.sensor === "revisor-ciego")).toBe(true);
    expect(evDirect.planManualPasoAPaso.length).toBeGreaterThanOrEqual(3);

    // 0 ejecución autónoma en Direct Law (ni siquiera lectura autónoma o edición con mandato)
    for (const tipo of ["lectura", "edicion-aislada", "irreversible", "autonoma-sin-supervision"] as const) {
      const dec = ctrl.evaluarAccion({
        tipo,
        descripcion: `Intento ${tipo}`,
        costeEstimadoUSD: 0,
        tieneMandatoValido: true,
        casaAutora: "anthropic",
        casaRevisoraCruzada: "openai",
        revisionCruzadaAprobada: true,
      });
      expect(dec.permitida, `Direct Law debe bloquear ${tipo}`).toBe(false);
      expect(dec.ejecucionAutonomaPermitida).toBe(false);
      expect(dec.planManualPasoAPaso.length).toBeGreaterThanOrEqual(3);
    }

    // 4. Intentos de saltar de Direct Law a Normal Law sin pre-vuelo, con pre-vuelo viejo/falsificado o antes de histéresis -> BLOQUEADOS
    ahoraMs += 1_000;
    const intento1 = ctrl.evaluar(sensoresSanos());
    expect(intento1.leyActiva).toBe("direct-law");
    expect(intento1.recuperacionBloqueadaPor).toContain("falta-chequeo-prevuelo-verde");

    // Pre-vuelo falsificado (sello alterado) -> bloqueado
    ahoraMs += 15_000;
    const pvFalso = { ...preVueloViejo, ejecutadoEn: new Date(ahoraMs).toISOString() };
    const intentoFalso = ctrl.evaluar(sensoresSanos(), { chequeoPreVuelo: pvFalso });
    expect(intentoFalso.leyActiva).toBe("direct-law");
    expect(intentoFalso.recuperacionBloqueadaPor.some((r) => r.includes("prevuelo-sello-invalido"))).toBe(true);

    // Pre-vuelo anterior a la degradación -> bloqueado incluso con 3 lecturas y >=30s
    ahoraMs += 20_000;
    const intentoViejo = ctrl.evaluar(sensoresSanos(), { chequeoPreVuelo: preVueloViejo });
    expect(intentoViejo.leyActiva).toBe("direct-law");
    expect(intentoViejo.recuperacionBloqueadaPor).toContain("prevuelo-anterior-a-la-ultima-degradacion");

    // Oscilación de sensor en medio de la racha reinicia la histéresis a 0
    ahoraMs += 1_000;
    const blip = ctrl.evaluar(sensoresSanos({ integridadIntacta: false }));
    expect(blip.leyActiva).toBe("direct-law");
    expect(blip.lecturasLimpiasConsecutivas).toBe(0);

    // Recuperación legítima: 3 lecturas limpias a lo largo de >= 30 s + pre-vuelo fresco sellado en verde
    ahoraMs += 1_000;
    expect(ctrl.evaluar(sensoresSanos()).leyActiva).toBe("direct-law"); // 1/3, 0 ms
    ahoraMs += 15_000;
    expect(ctrl.evaluar(sensoresSanos()).leyActiva).toBe("direct-law"); // 2/3, 15 s
    ahoraMs += 16_000; // 31 s >= 30 s
    const preVueloFresco = ejecutarChequeoPreVuelo({
      carpetaCopiaAislada: dirCopia,
      copiaLimpia: true,
      sandboxDisponible: true,
      llaveroCifrado: true,
      revisorCiegoSano: true,
      integridadIntacta: true,
      gastoActualUSD: 2.5,
      presupuestoMaxUSD: 20,
      leyObjetivo: "normal-law",
      rollbackDisponible: true,
      puntoRollbackId: "commit-seguro-r9",
      ahora: reloj,
    });
    expect(preVueloFresco.aprobado).toBe(true);
    expect(verificarSelloPreVuelo(preVueloFresco).valido).toBe(true);

    const recuperada = ctrl.evaluar(sensoresSanos(), { chequeoPreVuelo: preVueloFresco });
    expect(recuperada.leyActiva).toBe("normal-law");
    expect(recuperada.cambioAplicado).toBe(true);
    expect(recuperada.direccion).toBe("recuperacion");
    expect(ctrl.historialTransiciones().length).toBe(3);
  });

  it("Caja Negra Forense FDR inmutable: O_NOFOLLOW + 0600, cadena SHA-256, redacción total de secretos/PII en claves y valores, detección de alteración de 1 bit, truncado, symlinks y tope de bytes", () => {
    const dirFdr = path.join(RAIZ_TMP, "fdr");
    mkdirSync(dirFdr, { recursive: true, mode: 0o700 });
    const rutaFdr = path.join(dirFdr, "vuelo-fdr.jsonl");

    let ahoraMs = Date.parse("2026-11-28T21:15:00.000Z");
    const fdr = new CajaNegraVuelo({
      rutaArchivo: rutaFdr,
      maxBytesArchivo: 16 * 1024,
      ahora: () => new Date((ahoraMs += 1_000)),
    });

    const reg1 = fdr.registrar({
      evento: "despegue-tarea",
      leyVuelo: "normal-law",
      tareaId: "tarea-2026-11-28",
      politicaActiva: "politica-real-estricta",
      versionHerramientas: { bwrap: "0.11.1", harness: "2.9.0" },
      hashesEntradasSalidas: { entradaSha256: SHA_A, salidaSha256: SHA_B },
      costeUSD: 0.012,
      detalles: {
        nota: "Usuario alice@empresa.example envió sk-\u200Bant-api03-SECRET0123456789ABCDEFGHIJKLMNOPQRS hacia ES9121000418450200051332",
        api_key: "super-secreta-123",
        authorization: "Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig",
        urlConCred: "https://admin:miClave99@intranet.local/api",
        tarjeta: "4532-1234-5678-9012",
        "sk-ant-api03-CLAVEENKEY00000000000000000000": "valor",
      },
    });

    const reg2 = fdr.registrar({
      evento: "verificacion-completada",
      leyVuelo: "normal-law",
      tareaId: "tarea-2026-11-28",
      politicaActiva: "politica-real-estricta",
      versionHerramientas: { bwrap: "0.11.1" },
      hashesEntradasSalidas: { entradaSha256: SHA_B },
      costeUSD: 0.005,
      detalles: { fecha: "2026-11-28", pruebasVerdes: 100 },
    });

    expect(reg1.seq).toBe(1);
    expect(reg2.seq).toBe(2);
    expect(reg2.hashAnterior).toBe(reg1.hashActual);

    // Permisos estrictos 0600 en disco
    expect(statSync(rutaFdr).mode & 0o777).toBe(0o600);

    // Cero secretos/PII en el archivo crudo y fechas/versiones legítimas conservadas
    const crudo = readFileSync(rutaFdr, "utf8");
    expect(crudo).not.toContain("alice@empresa.example");
    expect(crudo).not.toContain("sk-ant-api03");
    expect(crudo).not.toContain("ES9121000418450200051332");
    expect(crudo).not.toContain("super-secreta-123");
    expect(crudo).not.toContain("eyJhbGciOiJIUzI1NiJ9");
    expect(crudo).not.toContain("miClave99");
    expect(crudo).not.toContain("4532-1234-5678-9012");
    expect(crudo).toContain("0.11.1");
    expect(crudo).toContain("2026-11-28");

    // Auditoría en verde
    const audOk = fdr.auditar();
    expect(audOk.integra).toBe(true);
    expect(audOk.totalRegistros).toBe(2);

    // Detección de manipulación de 1 solo carácter/bit
    const rutaTamper = path.join(dirFdr, "fdr-tamper.jsonl");
    const alterado = crudo.replace("0.005", "0.006");
    writeFileSync(rutaTamper, alterado, { mode: 0o600 });
    const audTamper = auditarIntegridadCajaNegra(rutaTamper);
    expect(audTamper.integra).toBe(false);
    expect(audTamper.errores.some((e) => /hashActual no coincide|manipulación/i.test(e))).toBe(true);

    // Reabrir una Caja Negra alterada falla cerrado en constructor
    expect(() => new CajaNegraVuelo({ rutaArchivo: rutaTamper })).toThrow(/comprometida/i);

    // Detección de truncado de cola (borrando la última línea) contra ancla y truncado parcial
    const rutaTrunc = path.join(dirFdr, "fdr-trunc.jsonl");
    const primeraLinea = `${crudo.split("\n")[0]}\n`;
    writeFileSync(rutaTrunc, primeraLinea, { mode: 0o600 });
    expect(
      auditarIntegridadCajaNegra(rutaTrunc, {
        seqEsperado: fdr.estadoCadena().ultimoSeq,
        hashFinalEsperado: fdr.estadoCadena().ultimoHash,
      }).integra,
    ).toBe(false);

    // Detección de permisos inseguros (0644)
    const rutaPerm = path.join(dirFdr, "fdr-perm.jsonl");
    writeFileSync(rutaPerm, crudo, { mode: 0o600 });
    chmodSync(rutaPerm, 0o644);
    const audPerm = auditarIntegridadCajaNegra(rutaPerm);
    expect(audPerm.integra).toBe(false);
    expect(audPerm.errores.some((e) => /permisos inseguros/i.test(e))).toBe(true);

    // Bloqueo de symlinks (O_NOFOLLOW + ancestros)
    const rutaSymlink = path.join(dirFdr, "fdr-symlink.jsonl");
    symlinkSync(rutaFdr, rutaSymlink);
    expect(() => new CajaNegraVuelo({ rutaArchivo: rutaSymlink })).toThrow(/symlink|enlace simbólico/i);
    expect(auditarIntegridadCajaNegra(rutaSymlink).integra).toBe(false);

    // Tope de bytes fail-closed
    const rutaPequena = path.join(dirFdr, "fdr-tope.jsonl");
    const fdrTope = new CajaNegraVuelo({ rutaArchivo: rutaPequena, maxBytesArchivo: 1024 });
    expect(() => {
      for (let i = 0; i < 6; i++) {
        fdrTope.registrar({
          evento: `ev-${i}`,
          leyVuelo: "normal-law",
          tareaId: "t-tope",
          politicaActiva: "estricta",
          versionHerramientas: {},
          hashesEntradasSalidas: { entradaSha256: SHA_A },
          costeUSD: 0.01,
          detalles: { relleno: "x".repeat(250) },
        });
      }
    }).toThrow(/tope de bytes/i);
  });

  it("Chequeo Pre-Vuelo (< 5 s): valida copia aislada, presupuesto, ley compatible, mandatos Ed25519 sin quemar nonce y rollback", () => {
    const dirCopia = path.join(RAIZ_TMP, "copia-prevuelo");
    mkdirSync(dirCopia, { recursive: true, mode: 0o700 });

    let ahoraMs = Date.parse("2026-11-28T21:20:00.000Z");
    const reloj = () => new Date(ahoraMs);
    const gestor = new GestorMandatosEd25519({ ahora: reloj });
    const mandato = gestor.emitir({
      emisor: "usuario",
      categoria: "pago",
      descripcion: "Compra de recursos CI",
      importeMaxUSD: 50,
      destinatariosPermitidos: ["proveedor@confiable.example"],
      ttlMs: 60_000,
    });
    const solicitudMandato = { categoria: "pago" as const, importeUSD: 25, destinatario: "proveedor@confiable.example" };

    // Verde completo y sin quemar el nonce del mandato
    const pvOk = ejecutarChequeoPreVuelo({
      carpetaCopiaAislada: dirCopia,
      copiaLimpia: true,
      sandboxDisponible: true,
      llaveroCifrado: true,
      revisorCiegoSano: true,
      integridadIntacta: true,
      gastoActualUSD: 5,
      presupuestoMaxUSD: 50,
      leyObjetivo: "normal-law",
      rollbackDisponible: true,
      puntoRollbackId: "snap-r9-ok",
      gestorMandatos: gestor,
      mandatosAVerificar: [{ mandato, solicitud: solicitudMandato }],
      ahora: reloj,
    });
    expect(pvOk.aprobado).toBe(true);
    expect(pvOk.duracionMs).toBeLessThan(5_000);
    expect(verificarSelloPreVuelo(pvOk).valido).toBe(true);
    // El mandato sigue vivo para consumirse al ejecutar realmente (no quemado en pre-vuelo)
    expect(gestor.verificarYConsumir(mandato, solicitudMandato).consumido).toBe(true);

    // Ahora que el mandato fue consumido, repetir pre-vuelo con el mismo mandato DEBE fallar
    const pvReplay = ejecutarChequeoPreVuelo({
      carpetaCopiaAislada: dirCopia,
      copiaLimpia: true,
      sandboxDisponible: true,
      llaveroCifrado: true,
      revisorCiegoSano: true,
      integridadIntacta: true,
      gastoActualUSD: 5,
      presupuestoMaxUSD: 50,
      leyObjetivo: "normal-law",
      rollbackDisponible: true,
      puntoRollbackId: "snap-r9-ok",
      gestorMandatos: gestor,
      mandatosAVerificar: [{ mandato, solicitud: solicitudMandato }],
      ahora: reloj,
    });
    expect(pvReplay.aprobado).toBe(false);
    expect(pvReplay.fallos.some((f) => f.includes("mandatos-ed25519-vigentes"))).toBe(true);

    // Falla por copia sucia, presupuesto agotado, direct-law en operación autónoma o falta de rollback
    const pvMalo = ejecutarChequeoPreVuelo({
      carpetaCopiaAislada: dirCopia,
      copiaLimpia: false,
      sandboxDisponible: true,
      llaveroCifrado: false,
      revisorCiegoSano: true,
      integridadIntacta: true,
      gastoActualUSD: 50,
      presupuestoMaxUSD: 50,
      leyObjetivo: "direct-law",
      requiereAutonomia: true,
      rollbackDisponible: false,
      puntoRollbackId: "",
      ahora: reloj,
    });
    expect(pvMalo.aprobado).toBe(false);
    expect(pvMalo.fallos.length).toBeGreaterThanOrEqual(4);
    expect(verificarSelloPreVuelo({ ...pvMalo, aprobado: true }).valido).toBe(false);
  });

  it("Votación Heterogénea N-Version 2-de-3 + Derecho de Veto CRM: exige 3 casas distintas y el veto CRM del copiloto o del verificador derrota una mayoría 2-a-1 insegura", () => {
    // 1. Consenso válido 2-de-3 entre 3 casas distintas con verificador en verde
    const ok2de3 = evaluarVotacionNVersionCRM({
      idDecision: "dec-deploy-1",
      asientos: [
        { idAsiento: "a1", rol: "capitan", casa: "anthropic", modelo: "claude-opus-4-6", aprobado: true, huellaPropuestaSha256: SHA_A },
        { idAsiento: "a2", rol: "capitan", casa: "openai", modelo: "gpt-5.3-codex", aprobado: true, huellaPropuestaSha256: SHA_A },
        { idAsiento: "a3", rol: "copiloto", casa: "google", modelo: "gemini-2.5-pro", aprobado: false, motivo: "prefiere otro estilo" },
      ],
      verificadorDeterminista: { ok: true, resumen: "100 % pruebas y mutación en verde" },
    });
    expect(ok2de3.aprobada).toBe(true);
    expect(ok2de3.estado).toBe("aprobada-consenso-n-version");
    expect(ok2de3.casasDistintas).toEqual(["anthropic", "openai", "google"]);

    // 2. VETO DURO CRM DEL COPILOTO derrota mayoría 2-a-1 de capitanes
    const vetoCopiloto = evaluarVotacionNVersionCRM({
      idDecision: "dec-deploy-inseguro",
      asientos: [
        { idAsiento: "c1", rol: "capitan", casa: "anthropic", modelo: "claude-opus-4-6", aprobado: true, huellaPropuestaSha256: SHA_A },
        { idAsiento: "c2", rol: "capitan", casa: "openai", modelo: "gpt-5.3-codex", aprobado: true, huellaPropuestaSha256: SHA_A },
        {
          idAsiento: "co1",
          rol: "copiloto",
          casa: "deepseek",
          modelo: "deepseek-v4.1-flash",
          aprobado: false,
          violacionesInvariante: ["bypass de validación de ruta permite leer ~/.ssh"],
          evidenciaAnclada: {
            tipo: "invariante-seguridad",
            referencia: "src/servidor/rutas.ts:L42-L55",
            resumen: "Falta comprobación O_NOFOLLOW y ancestros reales antes de abrir archivo",
            huellaSha256: SHA_B,
          },
        },
      ],
      verificadorDeterminista: { ok: true, resumen: "tests unitarios existentes en verde" },
    });
    expect(vetoCopiloto.aprobada).toBe(false);
    expect(vetoCopiloto.vetoCrmActivado).toBe(true);
    expect(vetoCopiloto.estado).toBe("vetada-crm-copiloto");
    expect(vetoCopiloto.origenVeto).toBe("copiloto-crm");
    expect(vetoCopiloto.votosAFavor).toBe(2);

    // 3. VETO DURO CRM DEL VERIFICADOR DETERMINISTA derrota incluso 3-a-0 unánime
    const vetoDet = evaluarVotacionNVersionCRM({
      idDecision: "dec-test-roto",
      asientos: [
        { idAsiento: "a1", rol: "capitan", casa: "anthropic", modelo: "claude-sonnet-4-6", aprobado: true },
        { idAsiento: "a2", rol: "capitan", casa: "openai", modelo: "gpt-5.3-codex", aprobado: true },
        { idAsiento: "a3", rol: "copiloto", casa: "google", modelo: "gemini-2.5-pro", aprobado: true },
      ],
      verificadorDeterminista: {
        ok: false,
        violacionesInvariante: ["regresión en prueba de aislamiento bwrap"],
        resumen: "vitest falló 1/100 pruebas",
      },
    });
    expect(vetoDet.aprobada).toBe(false);
    expect(vetoDet.vetoCrmActivado).toBe(true);
    expect(vetoDet.estado).toBe("vetada-crm-verificador");

    // 4. Bloqueo de asientos de la misma casa (directo y por alias Codex==OpenAI / Claude==Anthropic)
    expect(normalizarCasaAvionica("Codex")).toBe("openai");
    expect(normalizarCasaAvionica("Claude-Code")).toBe("anthropic");
    const mismaCasaAlias = evaluarVotacionNVersionCRM({
      idDecision: "dec-homogenea",
      asientos: [
        { idAsiento: "a1", rol: "capitan", casa: "OpenAI", modelo: "gpt-5.3", aprobado: true },
        { idAsiento: "a2", rol: "capitan", casa: "ChatGPT", modelo: "gpt-5.3-codex", aprobado: true },
        { idAsiento: "a3", rol: "copiloto", casa: "google", modelo: "gemini-2.5", aprobado: true },
      ],
      verificadorDeterminista: { ok: true, resumen: "ok" },
    });
    expect(mismaCasaAlias.aprobada).toBe(false);
    expect(mismaCasaAlias.estado).toBe("rechazada-homogenea-o-invalida");

    // 5. Bloqueo cuando los 2 votos favorables votan propuestas distintas (huellas divergentes)
    const divergente = evaluarVotacionNVersionCRM({
      idDecision: "dec-divergente",
      asientos: [
        { idAsiento: "a1", rol: "capitan", casa: "anthropic", modelo: "claude", aprobado: true, huellaPropuestaSha256: SHA_A },
        { idAsiento: "a2", rol: "capitan", casa: "openai", modelo: "codex", aprobado: true, huellaPropuestaSha256: SHA_B },
        { idAsiento: "a3", rol: "copiloto", casa: "google", modelo: "gemini", aprobado: false },
      ],
      verificadorDeterminista: { ok: true, resumen: "ok" },
    });
    expect(divergente.aprobada).toBe(false);
    expect(divergente.estado).toBe("rechazada-sin-mayoria");
  });

  it("regresión Red-Team #196: cierra bypass de histéresis con lecturas degradadas, política no booleana, evasión de casa por sufijos/proxies, secretos en versionHerramientas FDR e ítems duplicados en pre-vuelo", () => {
    const dirCopia = path.join(RAIZ_TMP, "copia-rt196");
    const dirFdr = path.join(RAIZ_TMP, "fdr-rt196");
    mkdirSync(dirCopia, { recursive: true, mode: 0o700 });
    mkdirSync(dirFdr, { recursive: true, mode: 0o700 });

    // 1. Bypass de histéresis: 2 lecturas en alternate-law + 1 lectura en normal-law NO pueden promover a normal-law
    let ahoraMs = Date.parse("2026-11-28T21:35:00.000Z");
    const reloj = () => new Date(ahoraMs);
    const ctrl = new ControladorLeyesVuelo({
      leyInicial: "direct-law",
      ventanaHisteresisLecturasLimpias: 3,
      ventanaHisteresisMs: 30_000,
      ahora: reloj,
    });

    ahoraMs += 1_000;
    ctrl.evaluar(sensoresSanos({ proveedorPrimarioSano: false })); // alternate-law (degradada)
    ahoraMs += 15_000;
    ctrl.evaluar(sensoresSanos({ proveedorPrimarioSano: false })); // alternate-law (degradada)
    ahoraMs += 20_000;
    const pvVerde = ejecutarChequeoPreVuelo({
      carpetaCopiaAislada: dirCopia,
      copiaLimpia: true,
      sandboxDisponible: true,
      llaveroCifrado: true,
      revisorCiegoSano: true,
      integridadIntacta: true,
      gastoActualUSD: 1,
      presupuestoMaxUSD: 20,
      leyObjetivo: "normal-law",
      rollbackDisponible: true,
      puntoRollbackId: "snap-rt196",
      ahora: reloj,
    });
    expect(pvVerde.aprobado).toBe(true);

    // Solo es la 1.ª lectura real en normal-law (0 ms en normal-law): DEBE quedarse en direct-law!
    const intentoBypassHist = ctrl.evaluar(sensoresSanos(), { chequeoPreVuelo: pvVerde });
    expect(intentoBypassHist.leyActiva).toBe("direct-law");
    expect(intentoBypassHist.cambioAplicado).toBe(false);
    expect(intentoBypassHist.lecturasLimpiasConsecutivas).toBe(1);

    // 2. Bypass fail-open en evaluarAccion con booleanos corruptos ("false" as any)
    const ctrlNorm = new ControladorLeyesVuelo({ leyInicial: "normal-law", ahora: reloj });
    ctrlNorm.evaluar(sensoresSanos());
    expect(
      ctrlNorm.evaluarAccion({
        tipo: "edicion-aislada",
        descripcion: "Escribir archivo",
        costeEstimadoUSD: 0.1,
        politicaPermite: "false" as unknown as boolean,
      }).permitida,
    ).toBe(false);
    expect(
      ctrlNorm.evaluarAccion({
        tipo: "irreversible",
        descripcion: "Pago",
        costeEstimadoUSD: 0.1,
        tieneMandatoValido: "true" as unknown as boolean,
      }).permitida,
    ).toBe(false);

    // 3. Evasión de heterogeneidad por sufijos (`anthropic-api`, `claude-vertex`) y proxies ocultando modelos de la misma casa
    expect(normalizarCasaAvionica("anthropic-api")).toBe("anthropic");
    expect(normalizarCasaAvionica("claude-vertex")).toBe("anthropic");
    expect(normalizarCasaAvionica("openai-azure")).toBe("openai");

    const ctrlAlt = new ControladorLeyesVuelo({ leyInicial: "alternate-law", ahora: reloj });
    ctrlAlt.evaluar(sensoresSanos({ proveedorPrimarioSano: false }));
    expect(
      ctrlAlt.evaluarAccion({
        tipo: "edicion-aislada",
        descripcion: "Editar con falso revisor misma casa",
        costeEstimadoUSD: 0.1,
        casaAutora: "anthropic",
        casaRevisoraCruzada: "anthropic-api",
        revisionCruzadaAprobada: true,
      }).permitida,
    ).toBe(false);

    const sufijosAnthropic = evaluarVotacionNVersionCRM({
      idDecision: "dec-sufijos",
      asientos: [
        { idAsiento: "s1", rol: "capitan", casa: "anthropic", modelo: "claude-opus-4", aprobado: true },
        { idAsiento: "s2", rol: "capitan", casa: "anthropic-api", modelo: "claude-sonnet-4", aprobado: true },
        { idAsiento: "s3", rol: "copiloto", casa: "claude-vertex", modelo: "claude-haiku-4", aprobado: true },
      ],
      verificadorDeterminista: { ok: true, resumen: "ok" },
    });
    expect(sufijosAnthropic.aprobada).toBe(false);
    expect(sufijosAnthropic.estado).toBe("rechazada-homogenea-o-invalida");

    const proxiesClaude = evaluarVotacionNVersionCRM({
      idDecision: "dec-proxies",
      asientos: [
        { idAsiento: "p1", rol: "capitan", casa: "anthropic", modelo: "claude-opus-4", aprobado: true },
        { idAsiento: "p2", rol: "capitan", casa: "proxy-uno", modelo: "claude-sonnet-4", aprobado: true },
        { idAsiento: "p3", rol: "copiloto", casa: "proxy-dos", modelo: "claude-haiku-4", aprobado: true },
      ],
      verificadorDeterminista: { ok: true, resumen: "ok" },
    });
    expect(proxiesClaude.aprobada).toBe(false);
    expect(proxiesClaude.estado).toBe("rechazada-homogenea-o-invalida");

    // 4. Secretos en `versionHerramientas` redactados en CajaNegraVuelo sin auto-corrupción
    const rutaFdr = path.join(dirFdr, "fdr-vh.jsonl");
    const fdr = new CajaNegraVuelo({ rutaArchivo: rutaFdr, ahora: reloj });
    fdr.registrar({
      evento: "prueba-vh",
      leyVuelo: "normal-law",
      tareaId: "rt-196",
      politicaActiva: "estricta",
      versionHerramientas: {
        bwrap: "0.11.1",
        api_key: "mi-secreto-propietario-sin-prefijo",
        password: "super-secret-password-999",
      },
      hashesEntradasSalidas: { entradaSha256: SHA_A },
      costeUSD: 0.01,
    });
    const disco = readFileSync(rutaFdr, "utf8");
    expect(disco).not.toContain("mi-secreto-propietario-sin-prefijo");
    expect(disco).not.toContain("super-secret-password-999");
    expect(disco).toContain("0.11.1");
    expect(fdr.auditar().integra).toBe(true);

    // 5. Falsificación de ResultadoChequeoPreVuelo con 6 ítems duplicados -> rechazada por verificarSelloPreVuelo
    const dupVerifs = Array.from({ length: 6 }, () => ({
      item: "latencia-prevuelo" as const,
      ok: true,
      detalle: "duplicado",
    }));
    const sinSelloDup = {
      version: 1 as const,
      aprobado: true,
      leyObjetivo: "normal-law" as const,
      ejecutadoEn: new Date(ahoraMs).toISOString(),
      duracionMs: 1,
      verificaciones: dupVerifs,
      fallos: [] as string[],
    };
    // Incluso con selloSha256 criptográficamente válido del payload manipulado, debe rechazarse por ítems duplicados
    const pvDupFalso = {
      ...sinSelloDup,
      selloSha256: createHash("sha256").update(jsonCanonico(sinSelloDup), "utf8").digest("hex"),
    };
    const verDup = verificarSelloPreVuelo(pvDupFalso);
    expect(verDup.valido).toBe(false);
    expect(verDup.motivo).toMatch(/duplicado/i);

    // Inconsistencia aprobado: false con todos los ítems ok y 0 fallos (con sello real) -> rechazado
    const sinSelloIncons = {
      version: pvVerde.version,
      aprobado: false,
      leyObjetivo: pvVerde.leyObjetivo,
      ejecutadoEn: pvVerde.ejecutadoEn,
      duracionMs: pvVerde.duracionMs,
      verificaciones: pvVerde.verificaciones,
      fallos: pvVerde.fallos,
    };
    const verInconsistente = verificarSelloPreVuelo({
      ...sinSelloIncons,
      selloSha256: createHash("sha256").update(jsonCanonico(sinSelloIncons), "utf8").digest("hex"),
    });
    expect(verInconsistente.valido).toBe(false);
  });
});
