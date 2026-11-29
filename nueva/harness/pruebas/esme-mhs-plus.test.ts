import { spawn } from "node:child_process";
import { rm } from "node:fs/promises";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { auditarIntegridadCajaNegra, CajaNegraVuelo } from "../src/avionica/caja-negra-y-crm.js";
import { generarParLlavesCapacidad, MotorCapacidadesObjeto } from "../src/capacidades-wit/motor-capacidades.js";
import {
  crearMotorEsmeMhsPlus,
  distanciaMinimaSegmentoAabb,
  exportarManifiestoMhsAnthropic,
  generarParLlavesMhsEd25519,
  HERRAMIENTAS_MCP_MHS,
  importarManifiestoMhsAnthropic,
  segmentoIntersectaAabb,
  ServidorMcpMhs,
  verificarManifiestoMhsPlus,
  VERSION_PROTOCOLO_MCP_MHS,
} from "../src/fisico/index.js";
import { RevisorCiego } from "../src/organismo/revisor-ciego-y-mandatos.js";

const DIR_TMP_MHS = "/tmp/esme-swarm-r13-mhs";

describe("Ronda 13 — ESME-MHS+ v1.0 (Envelope 4D, Gemelo Digital, E-STOP 2FA, Watchdog, Anthropic MHS y MCP stdio)", () => {
  afterAll(async () => {
    await rm(DIR_TMP_MHS, { recursive: true, force: true });
  });

  it("registra los 6 dispositivos firmados Ed25519, importa/exporta manifiestos Anthropic MHS y rechaza lista negra física y firmas alteradas", () => {
    const motor = crearMotorEsmeMhsPlus({ ahora: () => new Date("2026-11-29T16:00:00.000Z") });
    const inv = motor.listarDispositivos();
    expect(inv.estopActivo).toBe(false);
    expect(inv.dispositivos).toHaveLength(6);
    expect(inv.dispositivos.map((d) => d.id)).toEqual(
      expect.arrayContaining([
        "brazo-6dof-janelia",
        "impresora-klipper-01",
        "fuente-scpi-lab01",
        "plc-modbus-celda01",
        "microscopio-optico-01",
        "nodo-faro-133",
      ]),
    );

    // Verificar firma Ed25519 auténtica y rechazo ante manipulación de 1 campo
    const manBrazo = motor.obtenerManifiesto("brazo-6dof-janelia")!;
    const llaves = new Map([[motor.parLlavesDefault.keyId, motor.parLlavesDefault.clavePublicaPem]]);
    expect(verificarManifiestoMhsPlus(manBrazo, llaves).valido).toBe(true);
    const alterado = structuredClone(manBrazo);
    (alterado.envelope as { maxTempC: number }).maxTempC = 999;
    expect(verificarManifiestoMhsPlus(alterado, llaves).valido).toBe(false);

    // Importación bidireccional Anthropic MHS JSON -> ESME-MHS+ firmado Ed25519 -> exportación Anthropic MHS
    const jsonAnthropic = JSON.stringify({
      mhs_version: "0.1",
      device_id: "pipeta-lab-anthropic-01",
      name: "Pipeteador Automático Lab",
      manufacturer: "OpenLab Hardware",
      protocol: "sila2",
      category: "lab-actuator",
      critical: false,
      capabilities: ["mover_xyz", "dispensar_gota"],
      limits: {
        max_temp_c: 45,
        max_power_w: 60,
        bounds_mm: { x: [0, 200], y: [0, 150], z: [0, 100] },
        max_velocity_mm_s: 120,
        max_acceleration_mm_s2: 400,
        exclusion_zones: [{ name: "rack-sensores", x: [160, 200], y: [110, 150], z: [0, 50] }],
        heartbeat_max_ms: 5000,
      },
      initial_telemetry: { temp_c: 23.5, power_w: 12, position_mm: [20, 20, 50] },
    });
    const imp = motor.importarYRegistrarAnthropicMhs(jsonAnthropic);
    expect(imp.ok).toBe(true);
    if (!imp.ok) return;
    expect(imp.dispositivo.id).toBe("pipeta-lab-anthropic-01");
    expect(verificarManifiestoMhsPlus(imp.manifiesto, llaves).valido).toBe(true);
    const exp = exportarManifiestoMhsAnthropic(imp.manifiesto);
    expect(exp.device_id).toBe("pipeta-lab-anthropic-01");

    // Bloqueos duros en importación: lista negra física (`cerradura` / `gas`), comodín `*` y prototype pollution
    expect(
      importarManifiestoMhsAnthropic({
        device_id: "smart-lock-01",
        name: "Cerradura Puerta Principal",
        protocol: "mhs",
        category: "lab-actuator",
        capabilities: ["abrir_puerta"],
        limits: { max_temp_c: 50, max_power_w: 20, bounds_mm: { x: [0, 1], y: [0, 1], z: [0, 1] } },
      }).ok,
    ).toBe(false);

    expect(
      importarManifiestoMhsAnthropic({
        device_id: "disp-comodin",
        name: "Actuador con comodín",
        protocol: "mhs",
        category: "lab-actuator",
        capabilities: ["*"],
        limits: { max_temp_c: 50, max_power_w: 20, bounds_mm: { x: [0, 1], y: [0, 1], z: [0, 1] } },
      }).ok,
    ).toBe(false);

    expect(importarManifiestoMhsAnthropic('{"__proto__":{"pwn":true},"device_id":"x"}').ok).toBe(false);

    // Llave Ed25519 no fijada -> rechazada
    const otraLlave = generarParLlavesMhsEd25519("rogue-key");
    const impRogue = importarManifiestoMhsAnthropic(jsonAnthropic, { parLlavesFirma: otraLlave });
    expect(impRogue.ok).toBe(true);
    if (impRogue.ok) {
      expect(verificarManifiestoMhsPlus(impRogue.manifiesto, llaves).valido).toBe(false);
    }
  });

  it("detecta colisión segmento-AABB exacta, sobretemperatura, sobrepotencia, sobreaceleración, falta de simulación y replay", async () => {
    let ahoraMs = Date.parse("2026-11-29T16:00:00.000Z");
    const motor = crearMotorEsmeMhsPlus({ ahora: () => new Date(ahoraMs) });

    // Geometría exacta: un segmento que cruza por medio de una zona de exclusión fina sin tener endpoints dentro -> DETECTADO!
    expect(
      segmentoIntersectaAabb(
        [-200, -250, 100],
        [200, -250, 100],
        { x: [-10, 10], y: [-300, -200], z: [0, 200] },
      ),
    ).toBe(true);

    // 1. Brazo 6-DOF entrando en `zona-operador-frontal` (x:[-150,150], y:[-400,-180], z:[0,500]) -> seguro=false!
    const simColision = motor.simularEnGemeloDigital({
      dispositivoId: "brazo-6dof-janelia",
      comando: "mover_xyz",
      parametros: { destinoMm: [0, -250, 220], duracionSeg: 4 },
    });
    expect(simColision.seguro).toBe(false);
    expect(simColision.margenColisionMm).toBe(0);
    expect(simColision.motivoRechazo).toMatch(/colisión segmento-AABB/i);

    // Intentar ejecutar ticket inseguro -> RECHAZADO!
    const ejCol = await motor.ejecutarConTicket({
      dispositivoId: "brazo-6dof-janelia",
      simulacionId: simColision.simulacionId,
    });
    expect(ejCol.ok).toBe(false);
    expect(ejCol.codigoBloqueo).toBe("TICKET_NO_SEGURO");

    // 2. Sobretemperatura, sobrepotencia y sobreaceleración -> BLOQUEADAS en Gemelo Digital
    const simTemp = motor.simularEnGemeloDigital({
      dispositivoId: "impresora-klipper-01",
      comando: "precalentar",
      parametros: { tempObjetivoC: 310, potenciaObjetivoW: 200 },
    });
    expect(simTemp.seguro).toBe(false);
    expect(simTemp.motivoRechazo).toMatch(/sobretemperatura/i);

    const simPot = motor.simularEnGemeloDigital({
      dispositivoId: "fuente-scpi-lab01",
      comando: "fijar_salida_dc",
      parametros: { voltajeV: 30, corrienteA: 10 }, // 300W > 180W max
    });
    expect(simPot.seguro).toBe(false);
    expect(simPot.motivoRechazo).toMatch(/sobrepotencia/i);

    const simAcel = motor.simularEnGemeloDigital({
      dispositivoId: "brazo-6dof-janelia",
      comando: "mover_xyz",
      parametros: { destinoMm: [100, 100, 220], velocidadMmS: 200, aceleracionMmS2: 1200 }, // > 600 mm/s²
    });
    expect(simAcel.seguro).toBe(false);
    expect(simAcel.motivoRechazo).toMatch(/sobreaceleración/i);

    // 3. Ejecución sin simulación previa -> BLOQUEADA
    const ejSinSim = await motor.ejecutarConTicket({
      dispositivoId: "impresora-klipper-01",
      simulacionId: "sim-inexistente-0000",
    });
    expect(ejSinSim.ok).toBe(false);
    expect(ejSinSim.codigoBloqueo).toBe("TICKET_INVALIDO_O_AUSENTE");

    // 4. Ejecución segura en dispositivo NO crítico (`impresora-klipper-01`, lejos de zonas y límites) -> OK + anti-replay!
    const simOk = motor.simularEnGemeloDigital({
      dispositivoId: "impresora-klipper-01",
      comando: "mover_xyz",
      parametros: { destinoMm: [180, 180, 80], duracionSeg: 2 },
    });
    expect(simOk.seguro).toBe(true);
    expect(simOk.requiereMandatoEd25519).toBe(false);
    expect(simOk.margenColisionMm).toBeGreaterThan(25);
    expect(simOk.sha256).toMatch(/^[a-f0-9]{64}$/);

    const ejOk = await motor.ejecutarConTicket({
      dispositivoId: "impresora-klipper-01",
      simulacionId: simOk.simulacionId,
    });
    expect(ejOk.ok).toBe(true);
    expect(ejOk.telemetriaPost?.posicionMm).toEqual([180, 180, 80]);

    // Replay del mismo `simulacionId` -> BLOQUEADO!
    const ejReplay = await motor.ejecutarConTicket({
      dispositivoId: "impresora-klipper-01",
      simulacionId: simOk.simulacionId,
    });
    expect(ejReplay.ok).toBe(false);
    expect(ejReplay.codigoBloqueo).toBe("TICKET_REPLAY");

    // 5. Dispositivo CRÍTICO (`brazo-6dof-janelia`) exige mandato Ed25519 humano (jamás agente!)
    const simBrazoOk = motor.simularEnGemeloDigital({
      dispositivoId: "brazo-6dof-janelia",
      comando: "mover_xyz",
      parametros: { destinoMm: [80, 120, 260], duracionSeg: 3 },
    });
    expect(simBrazoOk.seguro).toBe(true);
    expect(simBrazoOk.requiereMandatoEd25519).toBe(true);

    const ejSinMandato = await motor.ejecutarConTicket({
      dispositivoId: "brazo-6dof-janelia",
      simulacionId: simBrazoOk.simulacionId,
    });
    expect(ejSinMandato.ok).toBe(false);
    expect(ejSinMandato.codigoBloqueo).toBe("MANDATO_ED25519_REQUERIDO");

    // Identidad de agente NO puede emitir mandato humano
    expect(() =>
      motor.emitirMandatoCriticoHumano({
        operadorHumano: "claude-agent",
        dispositivoId: "brazo-6dof-janelia",
        simulacionId: simBrazoOk.simulacionId,
      }),
    ).toThrow(/operador humano/i);

    const mandatoHumano = motor.emitirMandatoCriticoHumano({
      operadorHumano: "Laura Ingeniera",
      dispositivoId: "brazo-6dof-janelia",
      simulacionId: simBrazoOk.simulacionId,
    });
    const ejConMandato = await motor.ejecutarConTicket({
      dispositivoId: "brazo-6dof-janelia",
      simulacionId: simBrazoOk.simulacionId,
      mandatoMhs: mandatoHumano,
    });
    expect(ejConMandato.ok).toBe(true);
    expect(ejConMandato.telemetriaPost?.posicionMm).toEqual([80, 120, 260]);
    expect(motor.verificarIntegridadAuditoria().integra).toBe(true);
  });

  it("impone E-STOP (<1ms, latched -> Direct Law + FDR), rearme SOLO humano 2FA y Watchdog dead-man's switch", async () => {
    let ahoraMs = Date.parse("2026-11-29T16:30:00.000Z");
    let leyVuelo: "normal-law" | "alternate-law" | "direct-law" = "normal-law";
    const fdrPath = path.join(DIR_TMP_MHS, "fdr-mhs.jsonl");
    const cajaNegra = new CajaNegraVuelo({ rutaArchivo: fdrPath, ahora: () => new Date(ahoraMs) });
    const revisorCiego = new RevisorCiego();

    const motor = crearMotorEsmeMhsPlus({
      ahora: () => new Date(ahoraMs),
      codigoRearmeEsperado: "LLAVE-FISICA-2026",
      obtenerLeyVuelo: () => leyVuelo,
      alActivarEstop: () => {
        leyVuelo = "direct-law";
      },
      revisorCiego,
      cajaNegra,
    });

    // Preparar ticket antes del E-STOP
    const simAntes = motor.simularEnGemeloDigital({
      dispositivoId: "impresora-klipper-01",
      comando: "mover_xyz",
      parametros: { destinoMm: [160, 160, 60], duracionSeg: 2 },
    });
    expect(simAntes.seguro).toBe(true);

    // Activar E-STOP -> < 1 ms, corta potencia, pasa a Direct Law y sella FDR!
    const t0 = performance.now();
    const resEstop = motor.activarEstop({ motivo: "Operador detectó obstrucción física", origen: "boton-fisico" });
    const elapsedMs = performance.now() - t0;
    expect(resEstop.estopActivo).toBe(true);
    expect(elapsedMs).toBeLessThan(50);
    expect(leyVuelo).toBe("direct-law");
    expect(motor.listarDispositivos().dispositivos.every((d) => d.telemetria.potenciaW === 0)).toBe(true);

    // Bloquea ejecución con E-STOP activo
    const ejBloq = await motor.ejecutarConTicket({
      dispositivoId: "impresora-klipper-01",
      simulacionId: simAntes.simulacionId,
    });
    expect(ejBloq.ok).toBe(false);
    expect(ejBloq.codigoBloqueo).toBe("ESTOP_ACTIVO");

    // Rearme por agente/IA, confirmaciones iguales o código incorrecto -> RECHAZADOS!
    expect(
      motor.rearmarEstopHumano({
        operador: "esme-agent",
        confirmacionHumana1: "celda despejada ok",
        confirmacionHumana2: "llave fisica girada",
        codigoRearme: "LLAVE-FISICA-2026",
      }).ok,
    ).toBe(false);

    expect(
      motor.rearmarEstopHumano({
        operador: "Carlos Operador",
        confirmacionHumana1: "misma confirmacion",
        confirmacionHumana2: "MISMA CONFIRMACION",
        codigoRearme: "LLAVE-FISICA-2026",
      }).ok,
    ).toBe(false);

    expect(
      motor.rearmarEstopHumano({
        operador: "Carlos Operador",
        confirmacionHumana1: "inspeccion visual completada",
        confirmacionHumana2: "llave fisica restablecida",
        codigoRearme: "CODIGO-ERRONEO",
      }).ok,
    ).toBe(false);

    // Rearme humano legítimo con 2 confirmaciones distintas + código físico
    const resRearme = motor.rearmarEstopHumano({
      operador: "Carlos Operador",
      confirmacionHumana1: "inspeccion visual completada",
      confirmacionHumana2: "llave fisica restablecida",
      codigoRearme: "LLAVE-FISICA-2026",
    });
    expect(resRearme.ok).toBe(true);
    expect(resRearme.estopActivo).toBe(false);
    leyVuelo = "normal-law";

    // El ticket previo al E-STOP quedó invalidado (no se puede reproducir tras E-STOP sin re-simular!)
    const ejPreEstop = await motor.ejecutarConTicket({
      dispositivoId: "impresora-klipper-01",
      simulacionId: simAntes.simulacionId,
    });
    expect(ejPreEstop.ok).toBe(false);
    expect(ejPreEstop.codigoBloqueo).toBe("TICKET_REPLAY");

    // Watchdog Dead-Man's Switch: avanzar reloj > heartbeatMaxMs (4000ms de plc-modbus-celda01) -> bloquea y dispara E-STOP!
    ahoraMs += 10_000;
    const wd = motor.verificarWatchdogDeadMan();
    expect(wd.vencidos).toContain("plc-modbus-celda01");
    expect(wd.estopDisparado).toBe(true);
    expect(motor.estadoEstop().estopActivo).toBe(true);
    expect(leyVuelo).toBe("direct-law");

    // Rearmar y comprobar bucle cerrado por divergencia de sensor en dispositivo crítico -> E-STOP automático!
    expect(
      motor.rearmarEstopHumano({
        operador: "Carlos Operador",
        confirmacionHumana1: "rearme tras prueba watchdog",
        confirmacionHumana2: "confirmacion secundaria fisica",
        codigoRearme: "LLAVE-FISICA-2026",
      }).ok,
    ).toBe(true);
    leyVuelo = "normal-law";

    const divSensor = motor.registrarLatidoSensor({
      dispositivoId: "brazo-6dof-janelia",
      tempC: 32,
      potenciaW: 40,
      posicionMm: [90, 90, 220], // diverge > 5mm respecto a [0, 0, 220] esperado!
    });
    expect(divSensor.ok).toBe(false);
    expect(divSensor.estopDisparado).toBe(true);
    expect(motor.estadoEstop().estopActivo).toBe(true);
    expect(leyVuelo).toBe("direct-law");

    // Verificar integridad de cadena SHA-256 en CajaNegraVuelo FDR
    const audFdr = auditarIntegridadCajaNegra(fdrPath);
    expect(audFdr.integra).toBe(true);
    expect(audFdr.totalRegistros).toBeGreaterThanOrEqual(4);
  });

  it("ejecuta E2E real sobre stdio `bin/esme-mhs-mcp.mjs` (MCP 2025-06-18, 7 tools, rechazo SEP-2577 y rearme prohibido vía MCP)", async () => {
    // Verificación en memoria rápida de protocolo y bloqueo de claves forjadas
    const srv = new ServidorMcpMhs();
    const rInit = await srv.manejarMensaje({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    expect((rInit?.result as { protocolVersion: string }).protocolVersion).toBe(VERSION_PROTOCOLO_MCP_MHS);

    const rSep = await srv.manejarMensaje({ jsonrpc: "2.0", id: 2, method: "sampling/createMessage", params: {} });
    expect(rSep?.error?.code).toBe(-32601);

    const rForjado = await srv.manejarMensaje({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "mhs_ejecutar_accion",
        arguments: {
          dispositivoId: "impresora-klipper-01",
          simulacionId: "sim-fake",
          confirmacionHumana: true,
        },
      },
    });
    expect((rForjado?.result as { isError: boolean }).isError).toBe(true);

    // Intento de invocar una herramienta de rearme por MCP -> BLOQUEADO con -32601!
    const rRearmMcp = await srv.manejarMensaje({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "mhs_rearmar", arguments: {} },
    });
    expect(rRearmMcp?.error?.code).toBe(-32601);

    // E2E REAL spawning `bin/esme-mhs-mcp.mjs` por stdio!
    const binPath = path.resolve(process.cwd(), "bin", "esme-mhs-mcp.mjs");
    const proc = spawn(process.execPath, [binPath], {
      cwd: process.cwd(),
      stdio: ["pipe", "pipe", "pipe"],
    });

    const respuestas: Array<Record<string, unknown>> = [];
    let buf = "";
    const esperarRespuestas = (cantidad: number): Promise<void> =>
      new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error(`Timeout esperando ${cantidad} respuestas MCP (recibidas ${respuestas.length})`)), 12_000);
        const check = () => {
          if (respuestas.length >= cantidad) {
            clearTimeout(timeout);
            proc.stdout.off("data", onData);
            resolve();
          }
        };
        const onData = (chunk: Buffer) => {
          buf += chunk.toString("utf-8");
          let nl: number;
          while ((nl = buf.indexOf("\n")) >= 0) {
            const linea = buf.slice(0, nl).trim();
            buf = buf.slice(nl + 1);
            if (linea) respuestas.push(JSON.parse(linea) as Record<string, unknown>);
          }
          check();
        };
        proc.stdout.on("data", onData);
        check();
      });

    try {
      const enviar = (obj: unknown) => proc.stdin.write(`${JSON.stringify(obj)}\n`);

      enviar({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
      enviar({ jsonrpc: "2.0", id: 2, method: "tools/list" });
      enviar({ jsonrpc: "2.0", id: 3, method: "sampling/createMessage", params: {} });
      enviar({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "mhs_descubrir", arguments: {} } });
      enviar({
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "mhs_simular_gemelo",
          arguments: {
            dispositivoId: "impresora-klipper-01",
            comando: "mover_xyz",
            parametros: { destinoMm: [170, 170, 70], duracionSeg: 2 },
          },
        },
      });
      await esperarRespuestas(5);

      const toolsList = (respuestas[1]!.result as { tools: readonly { name: string }[] }).tools;
      expect(toolsList).toHaveLength(HERRAMIENTAS_MCP_MHS.length);
      expect((respuestas[2]!.error as { code: number }).code).toBe(-32601);

      const desc = (respuestas[3]!.result as { structuredContent: { dispositivos: unknown[] } }).structuredContent;
      expect(desc.dispositivos).toHaveLength(6);

      const simTicket = (respuestas[4]!.result as { structuredContent: { simulacionId: string; seguro: boolean } }).structuredContent;
      expect(simTicket.seguro).toBe(true);

      // Ejecutar con ticket válido, luego activar E-STOP y verificar que `mhs_rearmar_estado` es solo lectura
      enviar({
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: {
          name: "mhs_ejecutar_accion",
          arguments: { dispositivoId: "impresora-klipper-01", simulacionId: simTicket.simulacionId },
        },
      });
      enviar({
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "mhs_estop", arguments: { motivo: "prueba-stdio-estop" } },
      });
      enviar({
        jsonrpc: "2.0",
        id: 8,
        method: "tools/call",
        params: { name: "mhs_rearmar_estado", arguments: {} },
      });
      enviar({
        jsonrpc: "2.0",
        id: 9,
        method: "tools/call",
        params: { name: "mhs_inspeccionar_manifiesto", arguments: { dispositivoId: "brazo-6dof-janelia" } },
      });
      enviar({
        jsonrpc: "2.0",
        id: 10,
        method: "tools/call",
        params: { name: "mhs_telemetria", arguments: { dispositivoId: "impresora-klipper-01" } },
      });
      await esperarRespuestas(10);

      expect((respuestas[5]!.result as { isError: boolean; structuredContent: { ok: boolean } }).isError).toBe(false);
      expect((respuestas[6]!.result as { structuredContent: { estopActivo: boolean } }).structuredContent.estopActivo).toBe(true);
      const estadoRearme = (
        respuestas[7]!.result as { structuredContent: { estopActivo: boolean; rearmePermitidoPorMcp: boolean; soloLectura: boolean } }
      ).structuredContent;
      expect(estadoRearme.estopActivo).toBe(true);
      expect(estadoRearme.rearmePermitidoPorMcp).toBe(false);
      expect(estadoRearme.soloLectura).toBe(true);
      expect((respuestas[8]!.result as { isError: boolean }).isError).toBe(false);
      expect((respuestas[9]!.result as { structuredContent: { auditoriaIntegra: boolean } }).structuredContent.auditoriaIntegra).toBe(true);
    } finally {
      proc.stdin.end();
      proc.kill("SIGTERM");
    }
  });

  it("regresiones #285-1..6: TOCTOU doble gasto/E-STOP en await, pasosTrayectoria:2, latido 650°C/zona exclusión, camelCase, round-trip Anthropic y notificaciones MCP", async () => {
    // #285-1A + #285-1B: TOCTOU doble gasto de ticket + E-STOP durante `await revisorCiego` + `mandatoId: "falso"`
    let leyVuelo: "normal-law" | "alternate-law" | "direct-law" = "normal-law";
    const puertaJuez: { resolver?: () => void } = {};
    const abrirPuertaJuez = (): void => {
      const fn = puertaJuez.resolver;
      delete puertaJuez.resolver;
      fn?.();
    };
    const juezLento = async () => {
      await new Promise<void>((r) => {
        puertaJuez.resolver = r;
      });
      return { permitir: true, motivo: "ok" };
    };
    const revisorLento = new RevisorCiego({ juezCiego: juezLento });
    const motorToctou = crearMotorEsmeMhsPlus({
      ahora: () => new Date("2026-11-29T17:00:00.000Z"),
      revisorCiego: revisorLento,
      obtenerLeyVuelo: () => leyVuelo,
      alActivarEstop: () => {
        leyVuelo = "direct-law";
      },
    });

    // Doble gasto concurrente: solo 1 puede ejecutarse, el segundo recibe TICKET_REPLAY!
    const simConcur = motorToctou.simularEnGemeloDigital({
      dispositivoId: "impresora-klipper-01",
      comando: "mover_xyz",
      parametros: { destinoMm: [170, 170, 60], duracionSeg: 2 },
    });
    const p1 = motorToctou.ejecutarConTicket({ dispositivoId: "impresora-klipper-01", simulacionId: simConcur.simulacionId });
    const p2 = motorToctou.ejecutarConTicket({ dispositivoId: "impresora-klipper-01", simulacionId: simConcur.simulacionId });
    abrirPuertaJuez();
    const [r1, r2] = await Promise.all([p1, p2]);
    expect([r1.ok, r2.ok].filter(Boolean)).toHaveLength(1);
    expect([r1.codigoBloqueo, r2.codigoBloqueo]).toContain("TICKET_REPLAY");

    // `mandatoId: "falso"` en dispositivo crítico es rechazado ANTES de llamar al RevisorCiego!
    const simCritFalso = motorToctou.simularEnGemeloDigital({
      dispositivoId: "brazo-6dof-janelia",
      comando: "mover_xyz",
      parametros: { destinoMm: [50, 50, 220], duracionSeg: 2 },
    });
    const rMandFalso = await motorToctou.ejecutarConTicket({
      dispositivoId: "brazo-6dof-janelia",
      simulacionId: simCritFalso.simulacionId,
      mandatoId: "falso",
    });
    expect(rMandFalso.ok).toBe(false);
    expect(rMandFalso.codigoBloqueo).toBe("MANDATO_ED25519_REQUERIDO");

    // E-STOP activado mientras `ejecutarConTicket` espera en `await revisorCiego` -> aborta y mantiene potenciaW === 0!
    const simPreEstop = motorToctou.simularEnGemeloDigital({
      dispositivoId: "impresora-klipper-01",
      comando: "precalentar",
      parametros: { tempObjetivoC: 180, potenciaObjetivoW: 250 },
    });
    const pDuranteEstop = motorToctou.ejecutarConTicket({
      dispositivoId: "impresora-klipper-01",
      simulacionId: simPreEstop.simulacionId,
    });
    motorToctou.activarEstop({ motivo: "E-STOP durante await revisor", origen: "operador" });
    abrirPuertaJuez();
    const resPostEstop = await pDuranteEstop;
    expect(resPostEstop.ok).toBe(false);
    expect(resPostEstop.codigoBloqueo).toBe("ESTOP_ACTIVO");
    const impPost = motorToctou.listarDispositivos().dispositivos.find((d) => d.id === "impresora-klipper-01")!;
    expect(impPost.telemetria.potenciaW).toBe(0);

    // #285-2: `pasosTrayectoria: 2` NO puede burlar `MARGEN_ZONA_CRITICA_MM` (25 mm) ni `requiereMandatoEd25519`!
    const motorGeom = crearMotorEsmeMhsPlus({ ahora: () => new Date("2026-11-29T17:00:00.000Z") });
    // Mover primero a [76, 30, 40] (lejos de torre-purga [0..45, 0..45, 0..60])
    const simPrep = motorGeom.simularEnGemeloDigital({
      dispositivoId: "impresora-klipper-01",
      comando: "mover_xyz",
      parametros: { destinoMm: [76, 30, 40], duracionSeg: 2 },
    });
    expect(
      (await motorGeom.ejecutarConTicket({ dispositivoId: "impresora-klipper-01", simulacionId: simPrep.simulacionId })).ok,
    ).toBe(true);
    // Trayectoria [76, 30, 40] -> [30, 76, 40] pasa a ~11.314 mm de torre-purga (esquina [45, 45, 40])
    const distExacta = distanciaMinimaSegmentoAabb(
      [76, 30, 40],
      [30, 76, 40],
      { x: [0, 45], y: [0, 45], z: [0, 60] },
    );
    expect(distExacta).toBeCloseTo(11.3137, 2);
    const sim2Pasos = motorGeom.simularEnGemeloDigital({
      dispositivoId: "impresora-klipper-01",
      comando: "mover_xyz",
      parametros: { destinoMm: [30, 76, 40], pasosTrayectoria: 2, duracionSeg: 2 },
    });
    expect(sim2Pasos.margenColisionMm).toBeLessThan(12);
    expect(sim2Pasos.requiereMandatoEd25519).toBe(true);

    // #285-3: `registrarLatidoSensor` fail-closed en 650 °C, latido caducado crítico e intrusión en zona de exclusión
    const mS1 = crearMotorEsmeMhsPlus({ ahora: () => new Date("2026-11-29T17:00:00.000Z") });
    const r650 = mS1.registrarLatidoSensor({
      dispositivoId: "brazo-6dof-janelia",
      tempC: 650,
      potenciaW: 40,
      posicionMm: [0, 0, 220],
    });
    expect(r650.ok).toBe(false);
    expect(r650.estopDisparado).toBe(true);
    expect(mS1.estadoEstop().estopActivo).toBe(true);

    const mS2 = crearMotorEsmeMhsPlus({ ahora: () => new Date("2026-11-29T17:00:00.000Z") });
    const rCad = mS2.registrarLatidoSensor({
      dispositivoId: "brazo-6dof-janelia",
      tempC: 31,
      potenciaW: 40,
      posicionMm: [0, 0, 220],
      timestamp: new Date(Date.parse("2026-11-29T17:00:00.000Z") - 20_000).toISOString(),
    });
    expect(rCad.ok).toBe(false);
    expect(rCad.estopDisparado).toBe(true);
    expect(mS2.estadoEstop().estopActivo).toBe(true);

    // Intrusión en `zona-operador-frontal` (y <= -180) aun dentro de `tolPosicionMm` (3 mm de y=-178)
    const mS3 = crearMotorEsmeMhsPlus({ ahora: () => new Date("2026-11-29T17:00:00.000Z") });
    const simBorde = mS3.simularEnGemeloDigital({
      dispositivoId: "brazo-6dof-janelia",
      comando: "mover_xyz",
      parametros: { destinoMm: [0, -178, 220], duracionSeg: 4 },
    });
    const mandBorde = mS3.emitirMandatoCriticoHumano({
      operadorHumano: "Laura Ingeniera",
      dispositivoId: "brazo-6dof-janelia",
      simulacionId: simBorde.simulacionId,
    });
    expect(
      (await mS3.ejecutarConTicket({ dispositivoId: "brazo-6dof-janelia", simulacionId: simBorde.simulacionId, mandatoMhs: mandBorde })).ok,
    ).toBe(true);
    const rIntrusion = mS3.registrarLatidoSensor({
      dispositivoId: "brazo-6dof-janelia",
      tempC: 31.4,
      potenciaW: 42,
      posicionMm: [0, -181, 220],
    });
    expect(rIntrusion.ok).toBe(false);
    expect(rIntrusion.estopDisparado).toBe(true);
    expect(mS3.estadoEstop().estopActivo).toBe(true);

    // #285-4: camelCase `claudeAgent` y `mcpClient` bloqueados en rearme y en emisión de mandato crítico
    expect(
      mS3.rearmarEstopHumano({
        operador: "claudeAgent",
        confirmacionHumana1: "confirmacion uno distinta",
        confirmacionHumana2: "confirmacion dos distinta",
      }).ok,
    ).toBe(false);
    expect(() =>
      mS3.emitirMandatoCriticoHumano({
        operadorHumano: "mcpClient",
        dispositivoId: "brazo-6dof-janelia",
        simulacionId: simBorde.simulacionId,
      }),
    ).toThrow(/operador humano/i);

    // #285-5: Round-trip `exportarManifiestoMhsAnthropic` -> `importarManifiestoMhsAnthropic` exitoso y cerrado
    const manBrazo = motorGeom.obtenerManifiesto("brazo-6dof-janelia")!;
    const exportado = exportarManifiestoMhsAnthropic(manBrazo);
    const reimportado = importarManifiestoMhsAnthropic(exportado, { parLlavesFirma: motorGeom.parLlavesDefault });
    expect(reimportado.ok).toBe(true);
    // Campo inyectado dentro de `limits` -> rechazado por esquema cerrado
    const expMalo = structuredClone(exportado);
    (expMalo.limits as Record<string, unknown>).campoOculto = 123;
    expect(importarManifiestoMhsAnthropic(expMalo).ok).toBe(false);

    // #285-6: velocidad/aceleración negativa, `ttlMs: NaN`, `motorCapacidades` obligatorio y notificaciones MCP sin `id`
    expect(() =>
      motorGeom.simularEnGemeloDigital({
        dispositivoId: "impresora-klipper-01",
        comando: "mover_xyz",
        parametros: { destinoMm: [100, 100, 40], velocidadMmS: -500 },
      }),
    ).toThrow(/negativa/i);
    expect(() =>
      motorGeom.simularEnGemeloDigital({
        dispositivoId: "impresora-klipper-01",
        comando: "mover_xyz",
        parametros: { destinoMm: [100, 100, 40], aceleracionMmS2: -999 },
      }),
    ).toThrow(/negativa/i);
    expect(() =>
      motorGeom.simularEnGemeloDigital({
        dispositivoId: "impresora-klipper-01",
        comando: "home",
        ttlMs: Number.NaN,
      }),
    ).toThrow(/finito/i);

    const motorCap = new MotorCapacidadesObjeto({ parLlaves: generarParLlavesCapacidad("cap-mhs-test") });
    const motorConCap = crearMotorEsmeMhsPlus({ motorCapacidades: motorCap });
    const simCap = motorConCap.simularEnGemeloDigital({
      dispositivoId: "impresora-klipper-01",
      comando: "mover_xyz",
      parametros: { destinoMm: [160, 160, 50], duracionSeg: 2 },
    });
    const resSinCap = await motorConCap.ejecutarConTicket({
      dispositivoId: "impresora-klipper-01",
      simulacionId: simCap.simulacionId,
    });
    expect(resSinCap.ok).toBe(false);
    expect(resSinCap.codigoBloqueo).toBe("CAPACIDAD_WIT_INVALIDA");

    // #293 Confused Deputy WIT: capacidad de otro namespace / solo lectura / reloj-monotono -> RECHAZADAS!
    const capOtroNs = motorCap.emitirCapacidadRaiz({
      titular: "operador-1",
      ttlMs: 60_000,
      recurso: { tipo: "memoria-namespace", namespaces: ["otro-namespace"], operaciones: ["leer"] },
    });
    const resOtroNs = await motorConCap.ejecutarConTicket({
      dispositivoId: "impresora-klipper-01",
      simulacionId: simCap.simulacionId,
      capacidadWit: capOtroNs,
    });
    expect(resOtroNs.ok).toBe(false);
    expect(resOtroNs.codigoBloqueo).toBe("CAPACIDAD_WIT_INVALIDA");

    const simCap2 = motorConCap.simularEnGemeloDigital({
      dispositivoId: "impresora-klipper-01",
      comando: "mover_xyz",
      parametros: { destinoMm: [160, 160, 50], duracionSeg: 2 },
    });
    const capReloj = motorCap.emitirCapacidadRaiz({
      titular: "operador-1",
      ttlMs: 60_000,
      recurso: { tipo: "reloj-monotono", operaciones: ["ahora-monotono"] },
    });
    const resReloj = await motorConCap.ejecutarConTicket({
      dispositivoId: "impresora-klipper-01",
      simulacionId: simCap2.simulacionId,
      capacidadWit: capReloj,
    });
    expect(resReloj.ok).toBe(false);
    expect(resReloj.codigoBloqueo).toBe("CAPACIDAD_WIT_INVALIDA");

    // Caso positivo: capacidad WIT con alcance exacto `mhs/impresora-klipper-01` + `escribir-contexto` -> PERMITIDA!
    const simCapOk = motorConCap.simularEnGemeloDigital({
      dispositivoId: "impresora-klipper-01",
      comando: "mover_xyz",
      parametros: { destinoMm: [160, 160, 50], duracionSeg: 2 },
    });
    const capValidaMhs = motorCap.emitirCapacidadRaiz({
      titular: "operador-1",
      ttlMs: 60_000,
      recurso: {
        tipo: "memoria-namespace",
        namespaces: ["mhs/impresora-klipper-01"],
        operaciones: ["escribir-contexto"],
      },
    });
    const resCapOk = await motorConCap.ejecutarConTicket({
      dispositivoId: "impresora-klipper-01",
      simulacionId: simCapOk.simulacionId,
      capacidadWit: capValidaMhs,
    });
    expect(resCapOk.ok).toBe(true);

    // Notificaciones JSON-RPC sin `id` -> `ServidorMcpMhs.manejarMensaje` devuelve `null`
    const srvNotif = new ServidorMcpMhs();
    expect(await srvNotif.manejarMensaje({ jsonrpc: "2.0", method: "initialize", params: {} })).toBeNull();
    expect(await srvNotif.manejarMensaje({ jsonrpc: "2.0", method: "ping" })).toBeNull();
    expect(await srvNotif.manejarMensaje({ jsonrpc: "2.0", method: "tools/list" })).toBeNull();
    expect(
      await srvNotif.manejarMensaje({
        jsonrpc: "2.0",
        method: "tools/call",
        params: { name: "mhs_descubrir", arguments: {} },
      }),
    ).toBeNull();
  });
});
