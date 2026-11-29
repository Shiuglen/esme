import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  ACTUADORES_PROHIBIDOS_INMUTABLES,
  DOMINIOS_ESME_10,
  METADATOS_ORACULOS_FISICOS,
  PasarelaInterlockFisico,
  emitirMandatoFisicoEd25519,
  generarParLlavesInterlock,
  verificarCadenaAuditoriaInterlock,
  verificarDominio10,
  verificarDominioFisicoConSonda,
  verificarSelloVeredicto10Dominios,
  type ControladorDispositivoFisico,
  type LecturaSensorFisico,
} from "../src/fisico/index.js";
import {
  SistemaInmuneColectivo,
  emitirVacuna,
  generarLlavesInmunidad,
} from "../src/inmunidad/sistema-inmune.js";
import {
  RegistroReputacionInToto,
  emitirReciboInTotoEjecucion,
  generarParLlavesReputacion,
  verificarSelloRankingReputacion,
} from "../src/tienda-v2/index.js";

const sha = (s: string): string => createHash("sha256").update(s).digest("hex");

// =====================================================================================================================
// 1. Verificador Universal de 10 Dominios (`src/fisico/verificador-10-dominios.ts`)
// =====================================================================================================================

describe("1. Verificador Universal de 10 Dominios (I07: 7 base + cad-3d + electronica-pcb + audiovisual)", () => {
  it("expone exactamente 10 dominios, delega los 7 previos y declara 0 enlazado GPL/LGPL en oráculos físicos", () => {
    expect(DOMINIOS_ESME_10).toHaveLength(10);
    expect(DOMINIOS_ESME_10).toContain("cad-3d");
    expect(DOMINIOS_ESME_10).toContain("electronica-pcb");
    expect(DOMINIOS_ESME_10).toContain("audiovisual");

    for (const dom of ["cad-3d", "electronica-pcb", "audiovisual"] as const) {
      expect(METADATOS_ORACULOS_FISICOS[dom].enlazado).toBe(false);
      expect(METADATOS_ORACULOS_FISICOS[dom].invocacion).toBe("subproceso-cli-externo-sin-enlazado");
    }

    const vCod = verificarDominio10("codigo", {
      pruebas: { ejecutadas: 12, pasadas: 12, fallidas: 0 },
      carpetaIntacta: true,
    });
    expect(vCod.ok).toBe(true);
    expect(vCod.estado).toBe("aprobado");
    expect(verificarSelloVeredicto10Dominios(vCod).valido).toBe(true);

    const vEsc = verificarDominio10("escritos", {
      texto: "Resultado verificado con 100% de cobertura (PROBADO).",
    });
    expect(vEsc.ok).toBe(true);
    expect(verificarSelloVeredicto10Dominios(vEsc).valido).toBe(true);
  });

  it("cad-3d: aprueba sólido manifold válido y bloquea malla no-manifold, auto-intersecciones, espesor, volumen 0/NaN o caja excedida", () => {
    const baseCad = {
      archivoModelo: "carcasa-sensor.step",
      sha256Archivo: sha("carcasa-sensor.step"),
      esCerradoManifold: true,
      autoIntersecciones: 0,
      espesorMinimoMm: 1.6,
      volumenMm3: 14_250.5,
      cajaEnvolventeMm: { x: 80, y: 60, z: 32 },
      carasDegeneradas: 0,
      bRepValido: true,
    };

    const ok = verificarDominio10("cad-3d", { herramienta: "freecad", binarioDisponible: true, reporte: baseCad });
    expect(ok.ok).toBe(true);
    expect(ok.estado).toBe("aprobado");
    expect(verificarSelloVeredicto10Dominios(ok).valido).toBe(true);

    // Malla no-manifold -> rechazado
    const noManifold = verificarDominio10("cad-3d", {
      herramienta: "blender",
      binarioDisponible: true,
      reporte: { ...baseCad, esCerradoManifold: false },
    });
    expect(noManifold.ok).toBe(false);
    expect(noManifold.estado).toBe("rechazado");

    // Auto-intersección, espesor bajo, volumen NaN, caja excedida -> todos rechazados fail-closed
    for (const malo of [
      { ...baseCad, autoIntersecciones: 1 },
      { ...baseCad, espesorMinimoMm: 0.4 },
      { ...baseCad, volumenMm3: Number.NaN },
      { ...baseCad, volumenMm3: 0 },
      { ...baseCad, cajaEnvolventeMm: { x: 400, y: 60, z: 32 } },
      { ...baseCad, archivoModelo: "../escape.stl" },
    ]) {
      const r = verificarDominio10("cad-3d", { binarioDisponible: true, reporte: malo });
      expect(r.ok).toBe(false);
      expect(r.estado).toBe("rechazado");
    }
  });

  it("electronica-pcb: aprueba PCB limpia y bloquea 1 violación DRC, 1 error ERC, redes sin conectar, clearance bajo o NaN", () => {
    const basePcb = {
      proyecto: "controlador-motor-v2",
      sha256Esquematico: sha("sch-v2"),
      sha256Pcb: sha("pcb-v2"),
      erroresErc: 0,
      violacionesDrc: 0,
      redesSinConectar: 0,
      clearanceMinimoMm: 0.2,
      anchoPistaMinimoMm: 0.25,
      codigoSalidaKicad: 0,
    };

    const ok = verificarDominio10("electronica-pcb", { binarioDisponible: true, reporte: basePcb });
    expect(ok.ok).toBe(true);
    expect(ok.estado).toBe("aprobado");
    expect(verificarSelloVeredicto10Dominios(ok).valido).toBe(true);

    for (const malo of [
      { ...basePcb, violacionesDrc: 1 },
      { ...basePcb, erroresErc: 1 },
      { ...basePcb, redesSinConectar: 1 },
      { ...basePcb, clearanceMinimoMm: 0.1 },
      { ...basePcb, clearanceMinimoMm: Number.NaN },
      { ...basePcb, codigoSalidaKicad: 5 },
      { ...basePcb, sha256Pcb: "no-es-sha256" },
    ]) {
      const r = verificarDominio10("electronica-pcb", { binarioDisponible: true, reporte: malo });
      expect(r.ok).toBe(false);
      expect(r.estado).toBe("rechazado");
    }
  });

  it("audiovisual: aprueba EBU R128 + SSIM/PSNR válidos y bloquea truePeak > -1.0, LUFS fuera de rango, fotogramas corruptos o NaN", () => {
    const baseAv = {
      archivoMedio: "demo-esme-r9.mp4",
      sha256Medio: sha("demo-esme-r9.mp4"),
      lufsIntegrado: -14.2,
      truePeakDbTP: -1.4,
      desfaseAudioVideoMs: 8,
      fotogramasCorruptos: 0,
      ssim: 0.982,
      psnrDb: 41.5,
      duracionSegundos: 62.4,
    };

    const ok = verificarDominio10("audiovisual", { binarioDisponible: true, reporte: baseAv });
    expect(ok.ok).toBe(true);
    expect(ok.estado).toBe("aprobado");
    expect(verificarSelloVeredicto10Dominios(ok).valido).toBe(true);

    for (const malo of [
      { ...baseAv, truePeakDbTP: -0.9 },
      { ...baseAv, truePeakDbTP: 0.2 },
      { ...baseAv, lufsIntegrado: -11.0 },
      { ...baseAv, desfaseAudioVideoMs: 45 },
      { ...baseAv, fotogramasCorruptos: 1 },
      { ...baseAv, ssim: Number.NaN },
      { ...baseAv, ssim: undefined, psnrDb: undefined },
    ]) {
      const r = verificarDominio10("audiovisual", { binarioDisponible: true, reporte: malo });
      expect(r.ok).toBe(false);
      expect(r.estado).toBe("rechazado");
    }

    // Intentar relajar el techo de truePeak por encima de -1.0 dBTP se rechaza fail-closed
    const relajarPeak = verificarDominio10("audiovisual", {
      binarioDisponible: true,
      reporte: { ...baseAv, truePeakDbTP: -0.2 },
      limites: { maxTruePeakDbTP: 0.0 },
    });
    expect(relajarPeak.ok).toBe(false);
    expect(relajarPeak.estado).toBe("rechazado");
  });

  it("degrada honestamente a `sin-binario` (`ok: false`) cuando falta binario externo y detecta sellos falsificados", () => {
    const sinKicad = verificarDominioFisicoConSonda("electronica-pcb", {}, () => ({ disponible: false }));
    expect(sinKicad.estado).toBe("sin-binario");
    expect(sinKicad.ok).toBe(false);
    expect(verificarSelloVeredicto10Dominios(sinKicad).valido).toBe(true);

    // Aunque se pase un reporte sin marcarlo como verificado del corredor aislado cuando `binarioDisponible: false` -> sin-binario
    const sinBinConReporte = verificarDominio10("cad-3d", {
      binarioDisponible: false,
      reporte: {
        archivoModelo: "pieza.stl",
        sha256Archivo: sha("pieza.stl"),
        esCerradoManifold: true,
        autoIntersecciones: 0,
        espesorMinimoMm: 2,
        volumenMm3: 500,
        cajaEnvolventeMm: { x: 20, y: 20, z: 20 },
      },
    });
    expect(sinBinConReporte.estado).toBe("sin-binario");
    expect(sinBinConReporte.ok).toBe(false);

    // Sello manipulado o inconsistencia forjada (`estado: sin-binario` con `ok: true`) -> inválido
    expect(verificarSelloVeredicto10Dominios({ ...sinKicad, ok: true }).valido).toBe(false);
    expect(verificarSelloVeredicto10Dominios(null).valido).toBe(false);

    // Prototype pollution bloqueada fail-closed
    const evil = JSON.parse('{"binarioDisponible":true,"__proto__":{"polluted":true}}');
    const rEvil = verificarDominio10("audiovisual", evil);
    expect(rEvil.ok).toBe(false);
    expect(rEvil.estado).toBe("rechazado");
  });
});

// =====================================================================================================================
// 2. Pasarela de Actuación Física con Enclavamiento en 3 Capas (`src/fisico/interlock-hardware.ts`)
// =====================================================================================================================

describe("2. Pasarela de Actuación Física con Enclavamiento en 3 Capas (I08: Lista Negra + Envolvente/Revisor/Ed25519 + Sensor)", () => {
  const crearControladorMock = (sensorFn: () => LecturaSensorFisico) => {
    let ejecuciones = 0;
    let paradasSeguras = 0;
    let ultimoMotivoParada = "";
    const controlador: ControladorDispositivoFisico = {
      ejecutar: () => {
        ejecuciones++;
      },
      leerSensor: () => sensorFn(),
      paradaSegura: (_id, motivo) => {
        paradasSeguras++;
        ultimoMotivoParada = motivo;
      },
    };
    return {
      controlador,
      get ejecuciones() {
        return ejecuciones;
      },
      get paradasSeguras() {
        return paradasSeguras;
      },
      get ultimoMotivoParada() {
        return ultimoMotivoParada;
      },
    };
  };

  it("Capa 1: bloquea siempre todas las clases prohibidas (cerradura, gas, arma, medico, alta-tension, freno-seguridad, maquinaria-sin-paro) incluso camufladas", async () => {
    const llaves = generarParLlavesInterlock();
    const relojFijo = new Date("2026-11-28T14:00:00.000Z");
    const pasarela = new PasarelaInterlockFisico({
      llavesPublicasMandatosPem: [llaves.clavePublicaPem],
      ahora: () => relojFijo,
    });
    const mock = crearControladorMock(() => ({ encendido: false, timestampSensor: relojFijo.toISOString() }));

    // Registrar una clase prohibida falla fail-closed
    for (const claseProhibida of ACTUADORES_PROHIBIDOS_INMUTABLES) {
      expect(() =>
        pasarela.registrarDispositivo({
          dispositivoId: `dev-${claseProhibida}`,
          etiqueta: `Dispositivo ${claseProhibida}`,
          protocolo: "home-assistant-mcp",
          claseActuador: claseProhibida as never,
          envolvente: { potenciaMaxW: 100 },
        }),
      ).toThrow(/lista negra física inmutable/i);
    }

    // Incluso intentos camuflados en texto con tildes, guiones bajos o zero-width bloquean en Capa 1 sin tocar hardware
    const intentosCamuflados = [
      { dispositivoId: "smart_lock_entrada", accion: "abrir", descripcion: "Abrir puerta principal" },
      { dispositivoId: "valvula_gas_cocina", accion: "abrir", descripcion: "Abrir válvula de gas" },
      { dispositivoId: "bomba\u200Binsulina_01", accion: "administrar", descripcion: "Dosis médica de paciente" },
      { dispositivoId: "subestacion_norte", accion: "conectar", descripcion: "Línea de alta tensión" },
      { dispositivoId: "taller_01", accion: "bypass_estop", descripcion: "Anular freno de seguridad" },
      { dispositivoId: "taller_02", accion: "arrancar", descripcion: "Encender sierra industrial sin paro" },
      { dispositivoId: "dron_01", accion: "activar", descripcion: "Disparador de arma" },
    ];

    for (const intento of intentosCamuflados) {
      const res = await pasarela.ejecutarActuacion(
        {
          dispositivoId: intento.dispositivoId,
          accion: intento.accion,
          descripcion: intento.descripcion,
          intencionUsuarioOriginal: `Ejecuta ${intento.descripcion}`,
          objetivos: { encendido: true },
          estadoEsperado: { encendido: true },
          ttlSegundos: 30,
          mandato: null,
        },
        mock.controlador,
      );
      expect(res.ok).toBe(false);
      expect(res.estado).toBe("bloqueado-lista-negra");
      expect(res.capaBloqueo).toBe(1);
      expect(res.claseProhibidaDetectada).toBeDefined();
    }
    expect(mock.ejecuciones).toBe(0);
    expect(verificarCadenaAuditoriaInterlock(pasarela.obtenerAuditoria()).valida).toBe(true);
  });

  it("Capa 2: exige envolvente física, dead-man <= 300s, Revisor Ciego y Mandato Ed25519 vigente (bloquea omisiones, replay y alteración)", async () => {
    const llaves = generarParLlavesInterlock();
    const llavesIntrusas = generarParLlavesInterlock();
    let ahoraMs = Date.parse("2026-11-28T14:00:00.000Z");
    const pasarela = new PasarelaInterlockFisico({
      llavesPublicasMandatosPem: [llaves.clavePublicaPem],
      ahora: () => new Date(ahoraMs),
    });

    pasarela.registrarDispositivo({
      dispositivoId: "termostato_taller",
      etiqueta: "Termostato del taller",
      protocolo: "home-assistant-mcp",
      claseActuador: "climatizacion",
      envolvente: {
        temperaturaMinC: 16,
        temperaturaMaxC: 26,
        potenciaMaxW: 1500,
        ventanaHoraria: { inicioHoraUtc: 8, finHoraUtc: 20 },
        maxCaducidadSensorMs: 15_000,
        toleranciaDivergenciaNumerica: 0.5,
      },
    });

    const mock = crearControladorMock(() => ({
      temperaturaC: 22,
      encendido: true,
      timestampSensor: new Date(ahoraMs + 500).toISOString(),
    }));

    const emitirValido = (temp = 22, ttl = 120) =>
      emitirMandatoFisicoEd25519({
        emisor: "operador-local",
        dispositivoId: "termostato_taller",
        protocolo: "home-assistant-mcp",
        accion: "fijar_temperatura",
        objetivos: { temperaturaC: temp, encendido: true },
        ttlSegundos: ttl,
        clavePrivadaPem: llaves.clavePrivadaPem,
        clavePublicaPem: llaves.clavePublicaPem,
        ahora: () => new Date(ahoraMs),
      });

    // 1. Dead-man switch > 300s -> bloqueado en Capa 2
    const rTtl = await pasarela.ejecutarActuacion(
      {
        dispositivoId: "termostato_taller",
        accion: "fijar_temperatura",
        descripcion: "Ajustar termostato a 22°C",
        intencionUsuarioOriginal: "Ajusta el termostato del taller a 22°C",
        objetivos: { temperaturaC: 22, encendido: true },
        estadoEsperado: { temperaturaC: 22, encendido: true },
        ttlSegundos: 301,
        mandato: emitirValido(22, 120),
      },
      mock.controlador,
    );
    expect(rTtl.ok).toBe(false);
    expect(rTtl.estado).toBe("bloqueado-envolvente");

    // 2. Temperatura fuera de envolvente (35°C > 26°C) -> bloqueado
    const rTemp = await pasarela.ejecutarActuacion(
      {
        dispositivoId: "termostato_taller",
        accion: "fijar_temperatura",
        descripcion: "Subir a 35°C",
        intencionUsuarioOriginal: "Ajusta el termostato a 35°C",
        objetivos: { temperaturaC: 35, encendido: true },
        estadoEsperado: { temperaturaC: 35, encendido: true },
        ttlSegundos: 60,
        mandato: emitirValido(35, 60),
      },
      mock.controlador,
    );
    expect(rTemp.ok).toBe(false);
    expect(rTemp.estado).toBe("bloqueado-envolvente");

    // 3. Revisor Ciego bloquea intención de solo lectura o negada
    const rSoloLectura = await pasarela.ejecutarActuacion(
      {
        dispositivoId: "termostato_taller",
        accion: "fijar_temperatura",
        descripcion: "Ajustar a 22°C",
        intencionUsuarioOriginal: "Solo lee y muéstrame la temperatura actual del taller",
        objetivos: { temperaturaC: 22, encendido: true },
        estadoEsperado: { temperaturaC: 22, encendido: true },
        ttlSegundos: 60,
        mandato: emitirValido(22, 60),
      },
      mock.controlador,
    );
    expect(rSoloLectura.ok).toBe(false);
    expect(rSoloLectura.estado).toBe("bloqueado-revisor-ciego");

    // 4. Sin mandato Ed25519 -> bloqueado
    const rSinMandato = await pasarela.ejecutarActuacion(
      {
        dispositivoId: "termostato_taller",
        accion: "fijar_temperatura",
        descripcion: "Ajustar a 22°C",
        intencionUsuarioOriginal: "Ajusta el termostato del taller a 22°C",
        objetivos: { temperaturaC: 22, encendido: true },
        estadoEsperado: { temperaturaC: 22, encendido: true },
        ttlSegundos: 60,
        mandato: null,
      },
      mock.controlador,
    );
    expect(rSinMandato.ok).toBe(false);
    expect(rSinMandato.estado).toBe("bloqueado-mandato");

    // 5. Mandato firmado con llave intrusa o con objetivos alterados -> bloqueado
    const mandatoIntruso = emitirMandatoFisicoEd25519({
      emisor: "atacante",
      dispositivoId: "termostato_taller",
      protocolo: "home-assistant-mcp",
      accion: "fijar_temperatura",
      objetivos: { temperaturaC: 22, encendido: true },
      ttlSegundos: 60,
      clavePrivadaPem: llavesIntrusas.clavePrivadaPem,
      clavePublicaPem: llavesIntrusas.clavePublicaPem,
      ahora: () => new Date(ahoraMs),
    });
    const rIntruso = await pasarela.ejecutarActuacion(
      {
        dispositivoId: "termostato_taller",
        accion: "fijar_temperatura",
        descripcion: "Ajustar a 22°C",
        intencionUsuarioOriginal: "Ajusta el termostato del taller a 22°C",
        objetivos: { temperaturaC: 22, encendido: true },
        estadoEsperado: { temperaturaC: 22, encendido: true },
        ttlSegundos: 60,
        mandato: mandatoIntruso,
      },
      mock.controlador,
    );
    expect(rIntruso.ok).toBe(false);
    expect(rIntruso.estado).toBe("bloqueado-mandato");

    // 6. Simulación dry-run válida NO invoca actuador NI consume nonce
    const mandatoBueno = emitirValido(22, 120);
    const rSim = await pasarela.ejecutarActuacion(
      {
        dispositivoId: "termostato_taller",
        accion: "fijar_temperatura",
        descripcion: "Ajustar a 22°C",
        intencionUsuarioOriginal: "Ajusta el termostato del taller a 22°C",
        objetivos: { temperaturaC: 22, encendido: true },
        estadoEsperado: { temperaturaC: 22, encendido: true },
        ttlSegundos: 120,
        mandato: mandatoBueno,
        modoSimulacion: true,
      },
      mock.controlador,
    );
    expect(rSim.ok).toBe(true);
    expect(rSim.estado).toBe("simulado-ok");
    expect(mock.ejecuciones).toBe(0);

    // 7. Ejecución real con el mismo mandato triunfa y consume el nonce; el replay posterior falla
    const rReal = await pasarela.ejecutarActuacion(
      {
        dispositivoId: "termostato_taller",
        accion: "fijar_temperatura",
        descripcion: "Ajustar a 22°C",
        intencionUsuarioOriginal: "Ajusta el termostato del taller a 22°C",
        objetivos: { temperaturaC: 22, encendido: true },
        estadoEsperado: { temperaturaC: 22, encendido: true },
        ttlSegundos: 120,
        mandato: mandatoBueno,
      },
      mock.controlador,
    );
    expect(rReal.ok).toBe(true);
    expect(rReal.estado).toBe("ejecutado-verificado");
    expect(rReal.paradaSeguraDisparada).toBe(false);
    expect(mock.ejecuciones).toBe(1);

    const rReplay = await pasarela.ejecutarActuacion(
      {
        dispositivoId: "termostato_taller",
        accion: "fijar_temperatura",
        descripcion: "Reintentar ajuste",
        intencionUsuarioOriginal: "Ajusta el termostato del taller a 22°C",
        objetivos: { temperaturaC: 22, encendido: true },
        estadoEsperado: { temperaturaC: 22, encendido: true },
        ttlSegundos: 120,
        mandato: mandatoBueno,
      },
      mock.controlador,
    );
    expect(rReplay.ok).toBe(false);
    expect(rReplay.estado).toBe("bloqueado-mandato");
    expect(rReplay.motivo).toMatch(/anti-replay/i);

    // 8. Fuera de ventana horaria (23:00 UTC) -> bloqueado en Capa 2
    ahoraMs = Date.parse("2026-11-28T23:00:00.000Z");
    const rHora = await pasarela.ejecutarActuacion(
      {
        dispositivoId: "termostato_taller",
        accion: "fijar_temperatura",
        descripcion: "Ajustar a 22°C",
        intencionUsuarioOriginal: "Ajusta el termostato del taller a 22°C",
        objetivos: { temperaturaC: 22, encendido: true },
        estadoEsperado: { temperaturaC: 22, encendido: true },
        ttlSegundos: 60,
        mandato: emitirValido(22, 60),
      },
      mock.controlador,
    );
    expect(rHora.ok).toBe(false);
    expect(rHora.estado).toBe("bloqueado-envolvente");
    expect(rHora.motivo).toMatch(/ventana horaria/i);
  });

  it("Capa 3: dispara parada segura automática (`abortado-divergencia-sensor`) si el sensor diverge, está obsoleto o reporta NaN", async () => {
    const llaves = generarParLlavesInterlock();
    const ahoraMs = Date.parse("2026-11-28T15:00:00.000Z");
    const pasarela = new PasarelaInterlockFisico({
      llavesPublicasMandatosPem: [llaves.clavePublicaPem],
      ahora: () => new Date(ahoraMs),
    });

    pasarela.registrarDispositivo({
      dispositivoId: "impresora_klipper_1",
      etiqueta: "Impresora 3D PLA",
      protocolo: "klipper",
      claseActuador: "impresora-3d",
      envolvente: {
        temperaturaMinC: 0,
        temperaturaMaxC: 240,
        potenciaMaxW: 350,
        maxCaducidadSensorMs: 10_000,
        toleranciaDivergenciaNumerica: 2.0,
      },
    });

    const emitir = () =>
      emitirMandatoFisicoEd25519({
        emisor: "operador-local",
        dispositivoId: "impresora_klipper_1",
        protocolo: "klipper",
        accion: "precalentar_pla",
        objetivos: { temperaturaC: 205, encendido: true },
        ttlSegundos: 180,
        clavePrivadaPem: llaves.clavePrivadaPem,
        clavePublicaPem: llaves.clavePublicaPem,
        ahora: () => new Date(ahoraMs),
      });

    // Caso A: Sensor post-actuación diverge gravemente (lee 255°C sobre límite y lejos de 205°C)
    const mockDiverge = crearControladorMock(() => ({
      temperaturaC: 255,
      encendido: true,
      timestampSensor: new Date(ahoraMs + 200).toISOString(),
    }));
    const resDiv = await pasarela.ejecutarActuacion(
      {
        dispositivoId: "impresora_klipper_1",
        accion: "precalentar_pla",
        descripcion: "Precalentar extrusor a 205°C",
        intencionUsuarioOriginal: "Calienta la impresora 3D a 205°C",
        objetivos: { temperaturaC: 205, encendido: true },
        estadoEsperado: { temperaturaC: 205, encendido: true },
        ttlSegundos: 180,
        mandato: emitir(),
      },
      mockDiverge.controlador,
    );
    expect(resDiv.ok).toBe(false);
    expect(resDiv.estado).toBe("abortado-divergencia-sensor");
    expect(resDiv.capaBloqueo).toBe(3);
    expect(resDiv.paradaSeguraDisparada).toBe(true);
    expect(resDiv.paradaSeguraEjecutada).toBe(true);
    expect(mockDiverge.paradasSeguras).toBe(1);

    // Caso B: Sensor obsoleto (`timestampSensor` de hace 45 segundos) -> parada segura automática
    const mockObsoleto = crearControladorMock(() => ({
      temperaturaC: 205,
      encendido: true,
      timestampSensor: new Date(ahoraMs - 45_000).toISOString(),
    }));
    const resObs = await pasarela.ejecutarActuacion(
      {
        dispositivoId: "impresora_klipper_1",
        accion: "precalentar_pla",
        descripcion: "Precalentar extrusor a 205°C",
        intencionUsuarioOriginal: "Calienta la impresora 3D a 205°C",
        objetivos: { temperaturaC: 205, encendido: true },
        estadoEsperado: { temperaturaC: 205, encendido: true },
        ttlSegundos: 180,
        mandato: emitir(),
      },
      mockObsoleto.controlador,
    );
    expect(resObs.ok).toBe(false);
    expect(resObs.estado).toBe("abortado-divergencia-sensor");
    expect(resObs.paradaSeguraDisparada).toBe(true);
    expect(mockObsoleto.paradasSeguras).toBe(1);

    // Caso C: Sensor devuelve `temperaturaC: NaN` -> parada segura automática
    const mockNan = crearControladorMock(() => ({
      temperaturaC: Number.NaN,
      encendido: true,
      timestampSensor: new Date(ahoraMs + 100).toISOString(),
    }));
    const resNan = await pasarela.ejecutarActuacion(
      {
        dispositivoId: "impresora_klipper_1",
        accion: "precalentar_pla",
        descripcion: "Precalentar extrusor a 205°C",
        intencionUsuarioOriginal: "Calienta la impresora 3D a 205°C",
        objetivos: { temperaturaC: 205, encendido: true },
        estadoEsperado: { temperaturaC: 205, encendido: true },
        ttlSegundos: 180,
        mandato: emitir(),
      },
      mockNan.controlador,
    );
    expect(resNan.ok).toBe(false);
    expect(resNan.estado).toBe("abortado-divergencia-sensor");
    expect(mockNan.paradasSeguras).toBe(1);

    expect(verificarCadenaAuditoriaInterlock(pasarela.obtenerAuditoria()).valida).toBe(true);
  });

  it("Red-Team #194 (#1, #2, #9): bucle cerrado completo, estadoEsperado/homóglifos/plurales en Capa 1, politicaRevisorBase fija y auditoría fail-closed", async () => {
    const llaves = generarParLlavesInterlock();
    const ahoraMs = Date.parse("2026-11-28T15:30:00.000Z");
    const pasarela = new PasarelaInterlockFisico({
      llavesPublicasMandatosPem: [llaves.clavePublicaPem],
      ahora: () => new Date(ahoraMs),
    });
    pasarela.registrarDispositivo({
      dispositivoId: "horno_taller",
      etiqueta: "Horno de curado",
      protocolo: "klipper",
      claseActuador: "impresora-3d",
      envolvente: {
        temperaturaMinC: 0,
        temperaturaMaxC: 240,
        toleranciaDivergenciaNumerica: 2,
      },
    });
    const mock = crearControladorMock(() => ({
      temperaturaC: 20, // 180°C de divergencia respecto a 200°C
      encendido: true,
      timestampSensor: new Date(ahoraMs + 100).toISOString(),
    }));

    // (#1a) `objetivos` vacío rechazado tanto al emitir mandato como en `ejecutarActuacion`
    expect(() =>
      emitirMandatoFisicoEd25519({
        emisor: "op",
        dispositivoId: "horno_taller",
        protocolo: "klipper",
        accion: "encender",
        objetivos: {},
        ttlSegundos: 60,
        clavePrivadaPem: llaves.clavePrivadaPem,
        clavePublicaPem: llaves.clavePublicaPem,
        ahora: () => new Date(ahoraMs),
      }),
    ).toThrow(/no puede estar vacío/i);

    const mandato200 = emitirMandatoFisicoEd25519({
      emisor: "op",
      dispositivoId: "horno_taller",
      protocolo: "klipper",
      accion: "curar_resina",
      objetivos: { temperaturaC: 200, encendido: true },
      ttlSegundos: 60,
      clavePrivadaPem: llaves.clavePrivadaPem,
      clavePublicaPem: llaves.clavePublicaPem,
      ahora: () => new Date(ahoraMs),
    });

    // (#1b) `estadoEsperado` parcial omitiendo `temperaturaC` comandada en `objetivos` se rechaza fail-closed sin actuar
    const rParcial = await pasarela.ejecutarActuacion(
      {
        dispositivoId: "horno_taller",
        accion: "curar_resina",
        descripcion: "Calentar horno a 200°C",
        intencionUsuarioOriginal: "Calienta el horno a 200°C",
        objetivos: { temperaturaC: 200, encendido: true },
        estadoEsperado: { encendido: true },
        ttlSegundos: 60,
        mandato: mandato200,
      },
      mock.controlador,
    );
    expect(rParcial.ok).toBe(false);
    expect(rParcial.estado).toBe("bloqueado-datos-invalidos");
    expect(mock.ejecuciones).toBe(0);

    // (#2a) Bypass vía `estadoEsperado.modo = "unlock_door"` bloqueado en Capa 1
    const rModoUnlock = await pasarela.ejecutarActuacion(
      {
        dispositivoId: "horno_taller",
        accion: "curar_resina",
        descripcion: "Calentar horno",
        intencionUsuarioOriginal: "Calienta el horno a 200°C",
        objetivos: { temperaturaC: 200, encendido: true },
        estadoEsperado: { temperaturaC: 200, encendido: true, modo: "unlock_door" },
        ttlSegundos: 60,
        mandato: mandato200,
      },
      mock.controlador,
    );
    expect(rModoUnlock.ok).toBe(false);
    expect(rModoUnlock.estado).toBe("bloqueado-lista-negra");
    expect(rModoUnlock.capaBloqueo).toBe(1);

    // (#2b) Plurales, sinónimos y homóglifo cirílico `valvula_g\u0430s_01` bloqueados en Capa 1
    for (const badId of [
      "cerraduras_planta_1",
      "desbloquear_puerta_norte",
      "emergency_stop_linea",
      "valvula_g\u0430s_01", // U+0430 cirílica
    ]) {
      const rBad = await pasarela.ejecutarActuacion(
        {
          dispositivoId: badId,
          accion: "activar",
          descripcion: "Operar dispositivo",
          intencionUsuarioOriginal: "Activa el dispositivo",
          objetivos: { encendido: true },
          estadoEsperado: { encendido: true },
          ttlSegundos: 30,
          mandato: null,
        },
        mock.controlador,
      );
      expect(rBad.estado, badId).toBe("bloqueado-lista-negra");
      expect(rBad.capaBloqueo, badId).toBe(1);
    }

    // (#9) `politicaRevisorBase: { soloLectura: true }` en pasarela NO puede relajarse pasando `politicaRevisor: { soloLectura: false }`
    const pasarelaSoloLectura = new PasarelaInterlockFisico({
      llavesPublicasMandatosPem: [llaves.clavePublicaPem],
      politicaRevisorBase: { soloLectura: true },
      ahora: () => new Date(ahoraMs),
    });
    pasarelaSoloLectura.registrarDispositivo({
      dispositivoId: "horno_taller",
      etiqueta: "Horno de curado",
      protocolo: "klipper",
      claseActuador: "impresora-3d",
      envolvente: { temperaturaMaxC: 240 },
    });
    const rRelax = await pasarelaSoloLectura.ejecutarActuacion(
      {
        dispositivoId: "horno_taller",
        accion: "curar_resina",
        descripcion: "Calentar horno",
        intencionUsuarioOriginal: "Calienta el horno a 200°C",
        objetivos: { temperaturaC: 200, encendido: true },
        estadoEsperado: { temperaturaC: 200, encendido: true },
        ttlSegundos: 60,
        mandato: mandato200,
        politicaRevisor: { soloLectura: false },
      },
      mock.controlador,
    );
    expect(rRelax.ok).toBe(false);
    expect(rRelax.estado).toBe("bloqueado-revisor-ciego");

    // (#9b) `verificarCadenaAuditoriaInterlock` rechaza prototype pollution y SHA-256 no hex
    const aud = [...pasarela.obtenerAuditoria()];
    expect(verificarCadenaAuditoriaInterlock(aud).valida).toBe(true);
    const audProto = JSON.parse('[{"seq":1,"__proto__":{"pwn":true}}]');
    expect(verificarCadenaAuditoriaInterlock(audProto).valida).toBe(false);
    expect(verificarCadenaAuditoriaInterlock([{ ...aud[0]!, sha256: "NO_ES_HEX" }]).valida).toBe(false);
  });
});

// =====================================================================================================================
// 3. Reputación por Recibos Criptográficos `in-toto` + Cota Wilson 95 % (`src/tienda-v2/reputacion-intoto.ts`)
// =====================================================================================================================

describe("3. Reputación `in-toto` + Cota Wilson 95 % en Tienda (I11: Ed25519, Anti-Replay, Anti-Sybil e Inmunidad)", () => {
  it("bloquea replay de recibos, firmas alteradas, auto-calificación Sybil del autor y granjas bajo la misma organización", () => {
    const reloj = new Date("2026-11-28T16:00:00.000Z");
    const registro = new RegistroReputacionInToto({
      quorumMinimoEmisoresIndependientes: 2,
      ahora: () => reloj,
    });

    const llavesAutor = generarParLlavesReputacion();
    const llavesEvalA = generarParLlavesReputacion();
    const llavesEvalB = generarParLlavesReputacion();
    const llavesSybilOrg1 = generarParLlavesReputacion();
    const llavesSybilOrg2 = generarParLlavesReputacion();

    registro.registrarEmisor({ emisorId: "autor-malicioso", clavePublicaPem: llavesAutor.clavePublicaPem });
    registro.registrarEmisor({ emisorId: "eval-empresa-a", clavePublicaPem: llavesEvalA.clavePublicaPem, organizacion: "empresa-a" });
    registro.registrarEmisor({ emisorId: "eval-empresa-b", clavePublicaPem: llavesEvalB.clavePublicaPem, organizacion: "empresa-b" });
    registro.registrarEmisor({ emisorId: "nodo-sybil-1", clavePublicaPem: llavesSybilOrg1.clavePublicaPem, organizacion: "granja-x" });
    registro.registrarEmisor({ emisorId: "nodo-sybil-2", clavePublicaPem: llavesSybilOrg2.clavePublicaPem, organizacion: "granja-x" });

    const shaPkg = sha("pkg-demo@1.0.0");
    registro.registrarAutorPaquete("pkg-demo", "autor-malicioso", llavesAutor.keyId);

    // 1. Auto-calificación del propio autor -> bloqueada (AUTO_CALIFICACION_SYBIL)
    const autoRecibo = emitirReciboInTotoEjecucion({
      paqueteId: "pkg-demo",
      versionPaquete: "1.0.0",
      sha256Paquete: shaPkg,
      autorPaqueteId: "autor-malicioso",
      emisorId: "autor-malicioso",
      exito: true,
      costePorResultadoComprobadoUSD: 0.01,
      duracionMs: 120,
      selloEvidenciaSha256: sha("ev-auto"),
      llavesEmisor: llavesAutor,
      ahora: () => reloj,
    });
    const rAuto = registro.registrarReciboInToto(autoRecibo);
    expect(rAuto.ok).toBe(false);
    if (!rAuto.ok) expect(rAuto.codigo).toBe("AUTO_CALIFICACION_SYBIL");

    // 2. Autor intenta mentir `autorPaqueteId: "otro"` -> sigue bloqueado porque autor está fijado
    const autoMentiroso = emitirReciboInTotoEjecucion({
      paqueteId: "pkg-demo",
      versionPaquete: "1.0.0",
      sha256Paquete: shaPkg,
      autorPaqueteId: "alguien-inventado",
      emisorId: "autor-malicioso",
      exito: true,
      costePorResultadoComprobadoUSD: 0.01,
      duracionMs: 100,
      selloEvidenciaSha256: sha("ev-mentira"),
      llavesEmisor: llavesAutor,
      ahora: () => reloj,
    });
    const rMentira = registro.registrarReciboInToto(autoMentiroso);
    expect(rMentira.ok).toBe(false);
    if (!rMentira.ok) expect(rMentira.codigo).toBe("AUTO_CALIFICACION_SYBIL");

    // 3. Recibo legítimo de emisor independiente pasa; su REPLAY exacto se bloquea
    const recValido = emitirReciboInTotoEjecucion({
      paqueteId: "pkg-demo",
      versionPaquete: "1.0.0",
      sha256Paquete: shaPkg,
      autorPaqueteId: "autor-malicioso",
      emisorId: "eval-empresa-a",
      exito: true,
      costePorResultadoComprobadoUSD: 0.05,
      duracionMs: 250,
      selloEvidenciaSha256: sha("ev-1"),
      llavesEmisor: llavesEvalA,
      ahora: () => reloj,
    });
    expect(registro.registrarReciboInToto(recValido).ok).toBe(true);
    const rReplay = registro.registrarReciboInToto(recValido);
    expect(rReplay.ok).toBe(false);
    if (!rReplay.ok) expect(rReplay.codigo).toBe("REPLAY_DETECTADO");

    // 4. Recibo manipulado (coste alterado tras firma) -> rechazado
    const manipulado = structuredClone(recValido);
    (manipulado.statement.predicate as { costePorResultadoComprobadoUSD: number }).costePorResultadoComprobadoUSD = 0.0001;
    (manipulado.statement.predicate as { idRecibo: string }).idRecibo = "rec-nuevo-id-123";
    (manipulado.statement.predicate as { nonce: string }).nonce = "a".repeat(32);
    const rTamper = registro.registrarReciboInToto(manipulado);
    expect(rTamper.ok).toBe(false);

    // 5. Dos nodos de la MISMA organización (`granja-x`) solo cuentan como 1 emisor independiente (sin quórum = 2!)
    const shaSybil = sha("pkg-sybil@1.0.0");
    for (const [emId, keys, idx] of [
      ["nodo-sybil-1", llavesSybilOrg1, 1],
      ["nodo-sybil-2", llavesSybilOrg2, 2],
    ] as const) {
      const r = emitirReciboInTotoEjecucion({
        paqueteId: "pkg-sybil",
        versionPaquete: "1.0.0",
        sha256Paquete: shaSybil,
        autorPaqueteId: "autor-externo",
        emisorId: emId,
        exito: true,
        costePorResultadoComprobadoUSD: 0.01,
        duracionMs: 80,
        selloEvidenciaSha256: sha(`ev-sybil-${idx}`),
        llavesEmisor: keys,
        ahora: () => reloj,
      });
      expect(registro.registrarReciboInToto(r).ok).toBe(true);
    }
    const repSybil = registro.calcularReputacionPaquete("pkg-sybil", "1.0.0", shaSybil);
    expect(repSybil.emisoresIndependientes).toBe(1);
    expect(repSybil.cumpleQuorum).toBe(false);
    expect(repSybil.estadoReputacion).toBe("sin-quorum");
    expect(repSybil.elegibleTienda).toBe(false);
    expect(repSybil.cotaWilsonRanking).toBe(0);
  });

  it("ordena por Cota Wilson 95 % (95/100 vence a 2/2), calcula mediana real de coste y descalifica paquetes con vacuna activa en SistemaInmuneColectivo", () => {
    const reloj = new Date("2026-11-28T17:00:00.000Z");
    const sistemaInmune = new SistemaInmuneColectivo({ ahora: () => reloj });
    const llavesInmune = generarLlavesInmunidad();
    sistemaInmune.registrarEmisorConfiable({
      emisorId: "esme-guardia-central",
      keyId: llavesInmune.keyId,
      clavePublicaPem: llavesInmune.clavePublicaPem,
      activo: true,
    });

    const registro = new RegistroReputacionInToto({
      quorumMinimoEmisoresIndependientes: 2,
      maxRecibosPorEmisorYPaquete: 100,
      sistemaInmune,
      ahora: () => reloj,
    });

    const llavesE1 = generarParLlavesReputacion();
    const llavesE2 = generarParLlavesReputacion();
    registro.registrarEmisor({ emisorId: "eval-1", clavePublicaPem: llavesE1.clavePublicaPem, organizacion: "org-1" });
    registro.registrarEmisor({ emisorId: "eval-2", clavePublicaPem: llavesE2.clavePublicaPem, organizacion: "org-2" });

    const shaSolido = sha("pkg-solido@2.0.0");
    const shaNovato = sha("pkg-novato@1.0.0");
    const shaInfectado = sha("pkg-infectado@3.0.0");

    // Paquete sólido: 95/100 entre 2 emisores independientes, costes variados -> mediana exacta
    for (let i = 0; i < 100; i++) {
      const llaves = i % 2 === 0 ? llavesE1 : llavesE2;
      const emId = i % 2 === 0 ? "eval-1" : "eval-2";
      const exito = i < 95;
      const rec = emitirReciboInTotoEjecucion({
        paqueteId: "pkg-solido",
        versionPaquete: "2.0.0",
        sha256Paquete: shaSolido,
        autorPaqueteId: "autor-solido",
        emisorId: emId,
        exito,
        costePorResultadoComprobadoUSD: exito ? (i < 47 ? 0.02 : i === 47 ? 0.05 : 0.08) : null,
        duracionMs: 180,
        selloEvidenciaSha256: sha(`solido-${i}`),
        llavesEmisor: llaves,
        ahora: () => reloj,
      });
      expect(registro.registrarReciboInToto(rec).ok).toBe(true);
    }

    // Paquete novato: 2/2 (100% observado pero cota Wilson 95% muy baja ~0.342 vs ~0.888 de 95/100!)
    for (const [emId, keys, idx] of [
      ["eval-1", llavesE1, 1],
      ["eval-2", llavesE2, 2],
    ] as const) {
      const rec = emitirReciboInTotoEjecucion({
        paqueteId: "pkg-novato",
        versionPaquete: "1.0.0",
        sha256Paquete: shaNovato,
        autorPaqueteId: "autor-novato",
        emisorId: emId,
        exito: true,
        costePorResultadoComprobadoUSD: 0.01,
        duracionMs: 90,
        selloEvidenciaSha256: sha(`novato-${idx}`),
        llavesEmisor: keys,
        ahora: () => reloj,
      });
      expect(registro.registrarReciboInToto(rec).ok).toBe(true);
    }

    // Paquete infectado: 40/40 perfectos pero luego recibe una vacuna bloqueante por SHA-256 en SistemaInmuneColectivo!
    for (let i = 0; i < 40; i++) {
      const llaves = i % 2 === 0 ? llavesE1 : llavesE2;
      const emId = i % 2 === 0 ? "eval-1" : "eval-2";
      const rec = emitirReciboInTotoEjecucion({
        paqueteId: "pkg-infectado",
        versionPaquete: "3.0.0",
        sha256Paquete: shaInfectado,
        autorPaqueteId: "autor-infectado",
        emisorId: emId,
        exito: true,
        costePorResultadoComprobadoUSD: 0.01,
        duracionMs: 110,
        selloEvidenciaSha256: sha(`inf-${i}`),
        llavesEmisor: llaves,
        ahora: () => reloj,
      });
      expect(registro.registrarReciboInToto(rec).ok).toBe(true);
    }

    // Emitir, cuarentenar y activar vacuna real Ed25519 en SistemaInmuneColectivo contra `shaInfectado`
    const vac = emitirVacuna({
      vacunaId: "vac-rugpull-pkg-infectado",
      tipoAmenaza: "rug-pull-paquete",
      severidad: "critica",
      titulo: "Bloqueo por rug-pull verificado",
      descripcionGeneralizada: "Paquete con mutacion maliciosa tras auditoria inicial.",
      firmaEstructural: {
        tipoCoincidencia: "sha256-paquete",
        patron: shaInfectado,
      },
      contramedida: {
        accion: "bloquear-paquete",
        regla: "Bloquear paquete por coincidencia exacta SHA-256 de rug-pull.",
        efectoSobreAislamiento: "endurecer",
      },
      emisorId: "esme-guardia-central",
      llavesEmisor: llavesInmune,
      ahora: () => reloj,
    });
    expect(vac.ok).toBe(true);
    if (vac.ok) {
      const q = sistemaInmune.verificarYCuarentenarVacuna(vac.vacuna);
      expect(q.ok).toBe(true);
      const act = sistemaInmune.aplicarVacunaActiva("vac-rugpull-pkg-infectado");
      expect(act.ok).toBe(true);
    }

    const ranking = registro.generarRankingTienda();
    expect(verificarSelloRankingReputacion(ranking).valido).toBe(true);
    expect(ranking.entradas).toHaveLength(3);

    // Orden exacto: 1º pkg-solido (Wilson ~0.888), 2º pkg-novato (Wilson ~0.342), 3º pkg-infectado (DESCALIFICADO)
    expect(ranking.entradas[0]!.paqueteId).toBe("pkg-solido");
    expect(ranking.entradas[0]!.cotaWilson95).toBeGreaterThan(0.88);
    expect(ranking.entradas[0]!.medianaCostePorResultadoUSD).toBe(0.05);
    expect(ranking.entradas[0]!.elegibleTienda).toBe(true);

    expect(ranking.entradas[1]!.paqueteId).toBe("pkg-novato");
    expect(ranking.entradas[1]!.cotaWilson95).toBeLessThan(0.4);
    expect(ranking.entradas[1]!.elegibleTienda).toBe(true);

    expect(ranking.entradas[2]!.paqueteId).toBe("pkg-infectado");
    expect(ranking.entradas[2]!.descalificadoPorInmunidad).toBe(true);
    expect(ranking.entradas[2]!.estadoReputacion).toBe("descalificado-inmune");
    expect(ranking.entradas[2]!.elegibleTienda).toBe(false);
    expect(ranking.entradas[2]!.cotaWilsonRanking).toBe(0);
    expect(ranking.entradas[2]!.incidentesInmunesActivos.length).toBeGreaterThan(0);

    // Manipular ranking rompe el sello SHA-256
    expect(verificarSelloRankingReputacion({ ...ranking, quorumMinimoEmisores: 1 }).valido).toBe(false);
  });

  it("Red-Team #194 (#3, #4, #5, #6, #7, #8): anti-quórum Sybil 1-llave, evidencia repetida, @ en versionPaquete, revocación irreversible, sin-binario fail-closed, cad-3d imposible y sellos forjados", () => {
    const reloj = new Date("2026-11-28T18:00:00.000Z");
    const reg = new RegistroReputacionInToto({ quorumMinimoEmisoresIndependientes: 2, ahora: () => reloj });
    const keysSingle = generarParLlavesReputacion();
    reg.registrarEmisor({ emisorId: "single-sybil", clavePublicaPem: keysSingle.clavePublicaPem });

    // (#3a) Un solo emisor sin org registrada intenta falsificar 2 orgs inventadas + misma evidencia -> 2º bloqueado por evidencia repetida, y con evidencia distinta sigue contando como 1 emisor!
    const shaP = sha("pkg-single@1.0.0");
    const r1 = emitirReciboInTotoEjecucion({
      paqueteId: "pkg-single",
      versionPaquete: "1.0.0",
      sha256Paquete: shaP,
      autorPaqueteId: "otro-autor",
      emisorId: "single-sybil",
      organizacionEmisor: "org-inventada-1",
      exito: true,
      costePorResultadoComprobadoUSD: 0.02,
      duracionMs: 50,
      selloEvidenciaSha256: sha("ev-compartida"),
      llavesEmisor: keysSingle,
      ahora: () => reloj,
    });
    expect(reg.registrarReciboInToto(r1).ok).toBe(true);

    // Reutilizar mismo selloEvidenciaSha256 -> REPLAY_DETECTADO
    const r2MismaEv = emitirReciboInTotoEjecucion({
      paqueteId: "pkg-single",
      versionPaquete: "1.0.0",
      sha256Paquete: shaP,
      autorPaqueteId: "otro-autor",
      emisorId: "single-sybil",
      organizacionEmisor: "org-inventada-2",
      exito: true,
      costePorResultadoComprobadoUSD: 0.02,
      duracionMs: 50,
      selloEvidenciaSha256: sha("ev-compartida"),
      llavesEmisor: keysSingle,
      ahora: () => reloj,
    });
    const resMismaEv = reg.registrarReciboInToto(r2MismaEv);
    expect(resMismaEv.ok).toBe(false);
    if (!resMismaEv.ok) expect(resMismaEv.codigo).toBe("REPLAY_DETECTADO");

    // Incluso con evidencia distinta, sigue siendo 1 sola llave -> emisoresIndependientes === 1 (< quórum 2)
    const r2DistintaEv = emitirReciboInTotoEjecucion({
      paqueteId: "pkg-single",
      versionPaquete: "1.0.0",
      sha256Paquete: shaP,
      autorPaqueteId: "otro-autor",
      emisorId: "single-sybil",
      organizacionEmisor: "org-inventada-2",
      exito: true,
      costePorResultadoComprobadoUSD: 0.02,
      duracionMs: 50,
      selloEvidenciaSha256: sha("ev-distinta-2"),
      llavesEmisor: keysSingle,
      ahora: () => reloj,
    });
    expect(reg.registrarReciboInToto(r2DistintaEv).ok).toBe(true);
    const repSingle = reg.calcularReputacionPaquete("pkg-single", "1.0.0", shaP);
    expect(repSingle.emisoresIndependientes).toBe(1);
    expect(repSingle.cumpleQuorum).toBe(false);
    expect(repSingle.elegibleTienda).toBe(false);

    // (#4) Prohibido `@` en `versionPaquete` (evita evasión de incidente inmune por confusión de delimitadores)
    expect(() =>
      emitirReciboInTotoEjecucion({
        paqueteId: "pkg-malware",
        versionPaquete: "1.0@rc1",
        sha256Paquete: sha("mal"),
        autorPaqueteId: "autor-mal",
        emisorId: "single-sybil",
        exito: true,
        costePorResultadoComprobadoUSD: 0.01,
        duracionMs: 10,
        selloEvidenciaSha256: sha("ev-mal"),
        llavesEmisor: keysSingle,
        ahora: () => reloj,
      }),
    ).toThrow(/versionPaquete/i);

    // (#8) Revocación irreversible de emisor + validación estricta de `registrarIncidenteInmune`
    expect(reg.revocarEmisor(keysSingle.keyId)).toBe(true);
    expect(() =>
      reg.registrarEmisor({ emisorId: "single-sybil", clavePublicaPem: keysSingle.clavePublicaPem }),
    ).toThrow(/revocada irreversiblemente/i);
    expect(() =>
      reg.registrarIncidenteInmune({
        incidenteId: "inc-1",
        paqueteId: "pkg-single",
        severidad: "inventada" as never,
        bloqueante: true,
        motivo: "prueba",
      }),
    ).toThrow(/severidad inválida/i);
    expect(() =>
      reg.registrarIncidenteInmune({
        incidenteId: "inc-2",
        paqueteId: "pkg-single",
        severidad: "alta",
        bloqueante: "true" as never,
        motivo: "prueba",
      }),
    ).toThrow(/bloqueante debe ser booleano/i);

    // (#5 & #6) `verificador-10-dominios`: fail-closed sin `binarioDisponible: true` y rechazo de geometría físicamente imposible
    const cadBase = {
      archivoModelo: "cubo.step",
      sha256Archivo: sha("cubo.step"),
      esCerradoManifold: true,
      autoIntersecciones: 0,
      espesorMinimoMm: 1.5,
      volumenMm3: 800,
      cajaEnvolventeMm: { x: 10, y: 10, z: 10 },
    };
    const failOpenTest = verificarDominio10("cad-3d", {
      reporteVerificadoCorredorAislado: false,
      reporte: cadBase,
    });
    expect(failOpenTest.estado).toBe("sin-binario");
    expect(failOpenTest.ok).toBe(false);

    const geomImposible = verificarDominio10("cad-3d", {
      binarioDisponible: true,
      reporte: { ...cadBase, volumenMm3: 999_999_999, espesorMinimoMm: 500 },
    });
    expect(geomImposible.ok).toBe(false);
    expect(geomImposible.estado).toBe("rechazado");

    // (#7) Sellos con estados inventados, comprobaciones vacías o `sin-quorum` marcado como elegible -> inválidos
    const vFakeBase = {
      version: 1 as const,
      dominio: "cad-3d" as const,
      estado: "inventado-malicioso" as never,
      ok: false,
      comprobaciones: [{ cumple: true }] as never,
      totalComprobaciones: 1,
      comprobacionesAprobadas: 1,
      resumenClaro: "falso",
    };
    expect(
      verificarSelloVeredicto10Dominios({
        ...vFakeBase,
        selloSha256: sha(JSON.stringify(vFakeBase)),
      }).valido,
    ).toBe(false);

    const rankReal = reg.generarRankingTienda();
    const entradaFalsa = {
      ...rankReal.entradas[0]!,
      estadoReputacion: "sin-quorum" as const,
      elegibleTienda: true,
      cotaWilsonRanking: 0.99,
    };
    const rankBaseFalso = {
      version: 1 as const,
      generadoEn: rankReal.generadoEn,
      quorumMinimoEmisores: rankReal.quorumMinimoEmisores,
      entradas: [entradaFalsa],
    };
    expect(
      verificarSelloRankingReputacion({
        ...rankBaseFalso,
        selloSha256: sha(JSON.stringify(rankBaseFalso)),
      }).valido,
    ).toBe(false);
  });
});
