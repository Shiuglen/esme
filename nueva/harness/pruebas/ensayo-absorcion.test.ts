// Pruebas de Ronda 3 (Blindaje de Puntos Ciegos):
// 1. Economizador de fichas: aprendizaje «solo en verde» + detector en tiempo real de bucles estériles + redirección ColaRumbo.
// 2. Huella reproducible UTF-8 NFC `Hushrun` + `RegistroCertificacionesArbol` (salto en 0 ms) + resistencia a symlinks externos.
// 3. Filtro de líneas áridas (`esLineaArida`) + clave de mutante por ámbito inmune al desplazamiento de líneas (`claveMutantePorAmbito`).
import { chmod, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Evento } from "../src/contratos/evento.js";
import type { ColaRumbo } from "../src/contratos/rumbo.js";
import {
  AprendizCadenciaVerde,
  RegistroCertificacionesArbol,
  VigilanteEconomizador,
  calcularHuellaHushrun,
  claveMutantePorAmbito,
  esLineaArida,
  filtrarRoturasNoAridas,
  normalizarCodigoSinComentarios,
  redactarSecretosTexto,
} from "../src/ensayo/index.js";
import { candidatasRotura } from "../src/fuerza/roturas.js";
import { reciboDeEjemplo } from "./ayudas/recibo-ejemplo.js";

const RAIZ_TMP = "/tmp/esme-swarm-ensayo-r3";

beforeAll(async () => {
  await rm(RAIZ_TMP, { recursive: true, force: true });
  await mkdir(RAIZ_TMP, { recursive: true });
});

afterAll(async () => {
  await rm(RAIZ_TMP, { recursive: true, force: true });
});

function baseEvento(n: number): { n: number; sesion: string; turno: number; en: number } {
  return { n, sesion: "s-eco", turno: 1, en: 1_700_000_000_000 + n * 100 };
}

// =====================================================================================================================
// 1. Economizador de fichas y aprendizaje solo en verde (`src/ensayo/economizador.ts`)
// =====================================================================================================================

describe("1. Economizador de fichas: aprendizaje solo en verde y detector de bucles estériles", () => {
  it("aprende cadencia exclusivamente de corridas con veredicto final verde y rechaza fallidas o manipuladas", async () => {
    const aprendiz = new AprendizCadenciaVerde();

    const rVerde1 = reciboDeEjemplo({ id: "dir-verde-1" });
    const rVerde2 = reciboDeEjemplo({
      id: "dir-verde-2",
      totales: {
        ...rVerde1.totales,
        llamadas: 14,
        fichas: { entrada: 2000, salida: 1500, cacheLeida: 90_000, cacheEscrita: 4000 },
      },
    });
    const rFallo = reciboDeEjemplo({
      id: "dir-fallo-1",
      veredicto: { ...rVerde1.veredicto, nivel: "no-paso", titulo: "No pasó" },
      totales: {
        ...rVerde1.totales,
        llamadas: 999,
        fichas: { entrada: 1000, salida: 500, cacheLeida: 9_999_999, cacheEscrita: 0 },
      },
    });
    const rFlojo = reciboDeEjemplo({
      id: "dir-flojo-1",
      veredicto: { ...rVerde1.veredicto, nivel: "comprobado-verde-flojo", titulo: "Verde flojo" },
    });
    const rTrucado = JSON.parse(JSON.stringify(rVerde1));
    rTrucado.totales.llamadas = 500; // huella inválida

    expect(aprendiz.registrarRecibo(rVerde1, { lecturas: 4, ediciones: 2 }).aceptada).toBe(true);
    expect(aprendiz.registrarRecibo(rVerde2, { lecturas: 6, ediciones: 2 }).aceptada).toBe(true);
    // Corridas no verdes o manipuladas JAMÁS contaminan el modelo
    expect(aprendiz.registrarRecibo(rFallo).aceptada).toBe(false);
    expect(aprendiz.registrarRecibo(rFlojo).aceptada).toBe(false);
    expect(aprendiz.registrarRecibo(rTrucado).aceptada).toBe(false);
    expect(
      aprendiz.registrarCorrida({
        repositorio: "/tmp/proyecto",
        veredictoVerde: false,
        turnos: 99,
        llamadasHerramientas: 500,
        fichasCacheReleida: 5_000_000,
      }).aceptada,
    ).toBe(false);

    // Duplicado del mismo recibo verde se ignora
    expect(aprendiz.registrarRecibo(rVerde1).aceptada).toBe(false);

    const perfil = aprendiz.perfilDe("/tmp/proyecto");
    expect(perfil.corridasVerdes).toBe(2);
    expect(perfil.llamadasHerramientas.mediana).toBeCloseTo(12.5, 6);
    expect(perfil.ratioLecturaEdicion.mediana).toBeCloseTo(2.5, 6);
    // Ningún valor de rFallo (999 llamadas / 9.9M cache) contaminó las métricas
    expect(perfil.llamadasHerramientas.maximo).toBe(14);
    expect(perfil.fichasCacheReleida.maximo).toBe(90_000);

    // Persistencia atómica + recarga mantiene el perfil intacto
    const rutaPerfil = path.join(RAIZ_TMP, "perfil-eco.json");
    await aprendiz.guardar(rutaPerfil);
    const recargado = await AprendizCadenciaVerde.cargar(rutaPerfil);
    expect(recargado.perfilDe("/tmp/proyecto")).toEqual(perfil);
  });

  it("detecta bucle de misma herramienta+objetivo fallando N veces, redacta secretos e inyecta redirección en ColaRumbo", () => {
    const vigilante = new VigilanteEconomizador({
      umbrales: { maxFallosMismoObjetivo: 3, enfriamientoEventos: 2 },
    });
    const colaPersona: ColaRumbo = { tomar: () => [{ id: "u1", texto: "prioriza borde vacío" }] };
    const colaCombinada = vigilante.comoColaRumbo(colaPersona);

    let ultimaIntervencion = null;
    for (let i = 1; i <= 3; i++) {
      const llamada: Evento = {
        ...baseEvento(i * 2 - 1),
        tipo: "herramienta.llamada",
        idLlamada: `call-${i}`,
        herramienta: "Bash",
        parametros: { command: "npm test -- cerrojo" },
      };
      const resultado: Evento = {
        ...baseEvento(i * 2),
        tipo: "herramienta.resultado",
        idLlamada: `call-${i}`,
        ok: false,
        salida: "Error: fallo al autenticar con sk-ant-api03-SECRETTOKEN1234567890",
      };
      expect(vigilante.observarEvento(llamada)).toBeNull();
      ultimaIntervencion = vigilante.observarEvento(resultado);
    }

    expect(ultimaIntervencion).not.toBeNull();
    expect(ultimaIntervencion!.motivo).toBe("bucle-herramienta-fallida");
    expect(ultimaIntervencion!.fallosConsecutivos).toBe(3);
    expect(ultimaIntervencion!.rumbo.texto).toContain("Bash");
    expect(ultimaIntervencion!.rumbo.texto).toContain("npm test -- cerrojo");
    // Secretos redactados antes de inyectar en ColaRumbo
    expect(ultimaIntervencion!.rumbo.texto).not.toContain("SECRETTOKEN1234567890");
    expect(ultimaIntervencion!.rumbo.texto).toContain("[REDACTADO]");

    const rumbos = colaCombinada.tomar();
    expect(rumbos).toHaveLength(2);
    expect(rumbos[0]!.id).toBe("u1");
    expect(rumbos[1]!.id).toBe(ultimaIntervencion!.id);
    // Drenada: segunda llamada ya no repite la intervención
    expect(vigilante.comoColaRumbo().tomar()).toEqual([]);
  });

  it("detecta explosión de caché releída sin avance en diff y se reinicia al avanzar el diff", () => {
    const aprendiz = new AprendizCadenciaVerde();
    aprendiz.registrarCorrida({ repositorio: "/repo", veredictoVerde: true, turnos: 2, llamadasHerramientas: 8, fichasCacheReleida: 20_000 });
    aprendiz.registrarCorrida({ repositorio: "/repo", veredictoVerde: true, turnos: 2, llamadasHerramientas: 10, fichasCacheReleida: 30_000 });

    // Umbral adaptado desde p90 verde (~29k * 1.5 = ~43.5k)
    const vigilante = new VigilanteEconomizador({
      repositorio: "/repo",
      aprendiz,
      umbrales: { minLlamadasSinAvance: 3 },
    });
    expect(vigilante.umbrales.maxFichasCacheSinAvance).toBeLessThan(60_000);

    vigilante.registrarHuellaDiff("h-inicial");
    for (let i = 1; i <= 3; i++) {
      vigilante.observarEvento({
        ...baseEvento(i),
        tipo: "herramienta.llamada",
        idLlamada: `r-${i}`,
        herramienta: "Read",
        parametros: { file_path: `src/f${i}.ts` },
      });
    }

    const interv = vigilante.observarEvento({
      ...baseEvento(10),
      tipo: "coste.turno",
      coste: { moneda: "USD", total: 0.05 },
      uso: { entrada: 500, salida: 200, cacheLeida: 55_000, cacheEscrita: 0 },
      llamadasAlModelo: 3,
    });

    expect(interv).not.toBeNull();
    expect(interv!.motivo).toBe("explosion-cache-sin-avance");
    expect(interv!.fichasCacheSinAvance).toBe(55_000);

    // Un avance real en diff reinicia el contador de estancamiento
    expect(vigilante.registrarHuellaDiff("h-cambio-1")).toBe(true);
    expect(vigilante.telemetria().fichasCacheSinAvance).toBe(0);
    expect(vigilante.telemetria().cambiosDiffObservados).toBe(1);
    expect(redactarSecretosTexto("Authorization: Bearer tok_1234567890abcdef")).toBe("Authorization: Bearer [REDACTADO]");
  });

  it("detecta espiral de lecturas consecutivas sin ninguna edición", () => {
    const vigilante = new VigilanteEconomizador({ umbrales: { maxLecturasSinEdicion: 4 } });
    let interv = null;
    for (let i = 1; i <= 4; i++) {
      vigilante.observarEvento({ ...baseEvento(i * 2 - 1), tipo: "herramienta.llamada", idLlamada: `l-${i}`, herramienta: "Read", parametros: { path: `src/a${i}.ts` } });
      interv = vigilante.observarEvento({ ...baseEvento(i * 2), tipo: "herramienta.resultado", idLlamada: `l-${i}`, ok: true, salida: "ok" });
    }
    expect(interv).not.toBeNull();
    expect(interv!.motivo).toBe("espiral-lectura-sin-edicion");
  });

  it("regresiones #51: enfriamiento en registrarUsoCache, ediciones solo si ok, redactado completo, carpetaIntacta y persistencia endurecida", async () => {
    // (4a) 6 llamadas seguidas a registrarUsoCache sin tool results disparan SOLO 1 alerta (enfriamiento respetado)
    const vig = new VigilanteEconomizador({
      umbrales: { maxFichasCacheSinAvance: 500, minLlamadasSinAvance: 1, enfriamientoEventos: 3 },
    });
    vig.observarEvento({ ...baseEvento(1), tipo: "herramienta.llamada", idLlamada: "c1", herramienta: "Read", parametros: { path: "a.ts" } });
    let alertas = 0;
    for (let i = 0; i < 6; i++) {
      if (vig.registrarUsoCache(1000) !== null) alertas++;
    }
    expect(alertas).toBe(1);

    // (4b) Edit fallido (ok: false) NO incrementa telemetria().ediciones
    vig.observarEvento({ ...baseEvento(2), tipo: "herramienta.llamada", idLlamada: "e1", herramienta: "Edit", parametros: { path: "a.ts" } });
    vig.observarEvento({ ...baseEvento(3), tipo: "herramienta.resultado", idLlamada: "e1", ok: false, salida: "no encontrado" });
    expect(vig.telemetria().ediciones).toBe(0);
    vig.observarEvento({ ...baseEvento(4), tipo: "herramienta.llamada", idLlamada: "e2", herramienta: "Edit", parametros: { path: "a.ts" } });
    vig.observarEvento({ ...baseEvento(5), tipo: "herramienta.resultado", idLlamada: "e2", ok: true, salida: "ok" });
    expect(vig.telemetria().ediciones).toBe(1);

    // (5) Redactado de KEY/TOKEN/SECRET/PASSWORD=, URL con credenciales, Basic y bloques PEM/OPENSSH
    expect(redactarSecretosTexto("OPENAI_API_KEY=CANARIO_SECRETO_9999")).toBe("OPENAI_API_KEY=[REDACTADO]");
    expect(redactarSecretosTexto("postgres://admin:supersecret123@db.local:5432/prod")).toBe("postgres://admin:[REDACTADO]@db.local:5432/prod");
    expect(redactarSecretosTexto("Authorization: Basic dXNlcjpwYXNzMTIz")).toBe("Authorization: Basic [REDACTADO]");
    const pem = "error:\n-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjE=\n-----END OPENSSH PRIVATE KEY-----\nfin";
    const pemRed = redactarSecretosTexto(pem);
    expect(pemRed).not.toContain("b3BlbnNzaC1rZXktdjE=");
    expect(pemRed).toContain("[REDACTADO]");

    // (6) AprendizCadenciaVerde: rechaza recibo con carpetaIntacta !== true y archivos 0666 / symlink / manipulados
    const aprendiz = new AprendizCadenciaVerde();
    const rBase = reciboDeEjemplo({ id: "dir-intacta-no" });
    const rSucio = reciboDeEjemplo({
      id: "dir-intacta-false",
      comprobacion: {
        ...rBase.comprobacion,
        integridad: { ...rBase.comprobacion.integridad, carpetaIntacta: false, cambios: ["README.md"] },
      },
    });
    expect(aprendiz.registrarRecibo(rSucio).aceptada).toBe(false);

    aprendiz.registrarRecibo(rBase);
    const rutaOk = path.join(RAIZ_TMP, "eco-perm.json");
    await aprendiz.guardar(rutaOk);

    // Permisos 0666 rechazados al cargar
    await chmod(rutaOk, 0o666);
    await expect(AprendizCadenciaVerde.cargar(rutaOk)).rejects.toThrow(/permisos inseguros/);
    await chmod(rutaOk, 0o600);

    // Archivo manipulado (huella SHA-256 inválida) rechazado al cargar
    const crudo = JSON.parse(await (await import("node:fs/promises")).readFile(rutaOk, "utf8"));
    crudo.muestras[0].turnos = 999;
    await writeFile(rutaOk, JSON.stringify(crudo), { mode: 0o600 });
    await expect(AprendizCadenciaVerde.cargar(rutaOk)).rejects.toThrow(/huella SHA-256 inválida/);

    // Symlink en ruta destino rechazado al guardar
    const enlaceDestino = path.join(RAIZ_TMP, "eco-enlace.json");
    await symlink(rutaOk, enlaceDestino);
    await expect(aprendiz.guardar(enlaceDestino)).rejects.toThrow(/enlace simbólico/);
  });
});

// =====================================================================================================================
// 2. Huella reproducible UTF-8 NFC `Hushrun` y `RegistroCertificacionesArbol` (`src/ensayo/huella-hushrun.ts`)
// =====================================================================================================================

describe("2. Huella reproducible NFC Hushrun y RegistroCertificacionesArbol", () => {
  it("produce la misma huella SHA-256 para rutas equivalentes en NFD y NFC, excluye .git/node_modules y detecta cambios de contenido o modo", async () => {
    const dirNfc = path.join(RAIZ_TMP, "hush-nfc");
    const dirNfd = path.join(RAIZ_TMP, "hush-nfd");
    await mkdir(path.join(dirNfc, "src"), { recursive: true });
    await mkdir(path.join(dirNfc, ".git"), { recursive: true });
    await mkdir(path.join(dirNfc, "node_modules/pkg"), { recursive: true });
    await mkdir(path.join(dirNfd, "src"), { recursive: true });

    const nombreNfc = "caf\u00e9.ts";      // NFC (é precompuesta)
    const nombreNfd = "cafe\u0301.ts";    // NFD (e + acento combinante)
    expect(nombreNfc).not.toBe(nombreNfd);
    expect(nombreNfc.normalize("NFC")).toBe(nombreNfd.normalize("NFC"));

    await writeFile(path.join(dirNfc, "src", nombreNfc), "export const x = 1;\n");
    await writeFile(path.join(dirNfc, ".git/HEAD"), "ref: refs/heads/main\n");
    await writeFile(path.join(dirNfc, "node_modules/pkg/index.js"), "module.exports = 1;\n");
    await writeFile(path.join(dirNfd, "src", nombreNfd), "export const x = 1;\n");

    const hNfc = await calcularHuellaHushrun(dirNfc);
    const hNfd = await calcularHuellaHushrun(dirNfd);

    expect(hNfc.normalizacion).toBe("NFC");
    expect(hNfc.totalEntradas).toBe(1);
    expect(hNfc.entradas[0]!.ruta).toBe(`src/${nombreNfc}`);
    expect(hNfd.entradas[0]!.ruta).toBe(`src/${nombreNfc}`);
    // Identidad exacta NFC↔NFD ignorando .git y node_modules
    expect(hNfc.huella).toBe(hNfd.huella);

    // Cambiar permiso ejecutable cambia la huella
    await chmod(path.join(dirNfc, "src", nombreNfc), 0o755);
    const hExec = await calcularHuellaHushrun(dirNfc);
    expect(hExec.huella).not.toBe(hNfc.huella);
    expect(hExec.entradas[0]!.modo).toBe("x");
  });

  it("bloquea symlinks fuera de raíz (o los omite sin leerlos si se pide) y resiste ciclos internos de symlink", async () => {
    const dir = path.join(RAIZ_TMP, "hush-symlinks");
    const afuera = path.join(RAIZ_TMP, "secreto-afuera.txt");
    await mkdir(path.join(dir, "src"), { recursive: true });
    await writeFile(afuera, "SECRETO_EXTERNO_NO_LEER\n");
    await writeFile(path.join(dir, "src/ok.ts"), "export const ok = true;\n");
    // Ciclo interno (directorio apuntando a la propia raíz): jamás debe colgarse
    await symlink("..", path.join(dir, "src/ciclo"));
    // Symlink escapando fuera de raíz
    await symlink(afuera, path.join(dir, "fuga.txt"));

    // Por defecto rechaza fail-closed el symlink externo
    await expect(calcularHuellaHushrun(dir)).rejects.toThrow(/symlink fuera de raíz/);

    // Con politicaSymlinksExternos: "omitir", no lee el archivo externo y lo reporta aparte sin colgarse en el ciclo
    const res = await calcularHuellaHushrun(dir, { politicaSymlinksExternos: "omitir" });
    expect(res.symlinksOmitidos).toEqual(["fuga.txt"]);
    expect(res.entradas.map((e) => e.ruta)).toEqual(["src/ciclo", "src/ok.ts"]);
    expect(res.entradas[0]!.tipo).toBe("enlace");

    // (3) Escape por cadena de symlink colgante (dangling) vía otro symlink externo (`extdir -> /etc`)
    const dirDangling = path.join(RAIZ_TMP, "hush-dangling");
    await mkdir(dirDangling, { recursive: true });
    await writeFile(path.join(dirDangling, "ok.ts"), "export const a = 1;\n");
    await symlink("/etc", path.join(dirDangling, "extdir"));
    await symlink("extdir/no-existe-12345", path.join(dirDangling, "dangling-escape"));

    await expect(calcularHuellaHushrun(dirDangling)).rejects.toThrow(/symlink fuera de raíz/);
    const resDangling = await calcularHuellaHushrun(dirDangling, { politicaSymlinksExternos: "omitir" });
    expect(resDangling.symlinksOmitidos).toEqual(["dangling-escape", "extdir"]);
    expect(resDangling.entradas.map((e) => e.ruta)).toEqual(["ok.ts"]);

    // (3b) Colisión NFC de directorios (`caf\u00e9` vs `cafe\u0301`) detectada y rechazada
    const dirCol = path.join(RAIZ_TMP, "hush-colision-dir");
    await mkdir(path.join(dirCol, "caf\u00e9"), { recursive: true });
    await mkdir(path.join(dirCol, "cafe\u0301"), { recursive: true });
    await expect(calcularHuellaHushrun(dirCol)).rejects.toThrow(/colisión de directorio/);
  });

  it("RegistroCertificacionesArbol salta en 0 ms árboles ya certificados con recibo verde y rechaza recibos no verdes o manipulados", async () => {
    const dir = path.join(RAIZ_TMP, "hush-cert");
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "app.ts"), "export const suma = (a: number, b: number) => a + b;\n");

    const manifiesto = await calcularHuellaHushrun(dir);
    const reg = new RegistroCertificacionesArbol();
    const reciboVerde = reciboDeEjemplo({ id: "dir-cert-ok" });
    const reciboRojo = reciboDeEjemplo({
      id: "dir-cert-rojo",
      veredicto: { ...reciboVerde.veredicto, nivel: "no-paso", titulo: "No pasó" },
    });
    const reciboTrucado = JSON.parse(JSON.stringify(reciboVerde));
    reciboTrucado.veredicto.titulo = "Alterado";

    expect(() => reg.registrar(manifiesto.huella, reciboRojo)).toThrow(/verde/);
    expect(() => reg.registrar(manifiesto.huella, reciboTrucado)).toThrow(/inválido|alterado/);

    const contexto = { ordenVerificacion: "vitest run", liston: 0.8 };
    const cert = reg.registrar(manifiesto.huella, reciboVerde, contexto);
    expect(cert.reciboId).toBe("dir-cert-ok");

    // Consulta en memoria: hit instantáneo (< 5 ms)
    const t0 = performance.now();
    const hit = reg.consultar(manifiesto.huella, contexto);
    const ms = performance.now() - t0;
    expect(hit.hit).toBe(true);
    expect(ms).toBeLessThan(10);

    // Cambiar contexto (otra orden o listón) invalida el hit
    expect(reg.consultar(manifiesto.huella, { ordenVerificacion: "vitest run", liston: 0.9 }).hit).toBe(false);

    // Persistencia y recarga
    const rutaReg = path.join(RAIZ_TMP, "certificaciones.json");
    await reg.guardar(rutaReg);
    const reg2 = await RegistroCertificacionesArbol.cargar(rutaReg);
    const hitCarpeta = await reg2.consultarCarpeta(dir, contexto);
    expect(hitCarpeta.hit).toBe(true);

    // Editar 1 byte en app.ts invalida inmediatamente el salto
    await writeFile(path.join(dir, "app.ts"), "export const suma = (a: number, b: number) => a - b;\n");
    const missCarpeta = await reg2.consultarCarpeta(dir, contexto);
    expect(missCarpeta.hit).toBe(false);

    // (6) Persistencia endurecida de RegistroCertificacionesArbol: 0666, huella alterada y symlink destino rechazados
    await chmod(rutaReg, 0o666);
    await expect(RegistroCertificacionesArbol.cargar(rutaReg)).rejects.toThrow(/permisos inseguros/);
    await chmod(rutaReg, 0o600);

    const parsedReg = JSON.parse(await (await import("node:fs/promises")).readFile(rutaReg, "utf8"));
    parsedReg.certificaciones[0].reciboId = "falsificado";
    await writeFile(rutaReg, JSON.stringify(parsedReg), { mode: 0o600 });
    await expect(RegistroCertificacionesArbol.cargar(rutaReg)).rejects.toThrow(/huella SHA-256 inválida/);

    const enlaceReg = path.join(RAIZ_TMP, "cert-enlace.json");
    await symlink(rutaReg, enlaceReg);
    await expect(reg.guardar(enlaceReg)).rejects.toThrow(/enlace simbólico/);
  });
});

// =====================================================================================================================
// 3. Filtro de líneas áridas y clave de mutante inmune a desplazamiento (`src/ensayo/huella-hushrun.ts`)
// =====================================================================================================================

describe("3. Filtro de líneas áridas y clave de mutante inmune a líneas", () => {
  it("descarta líneas áridas (console.*, logger.*, telemetría, comentarios) sin tocar lógica real ni Math.log", () => {
    expect(esLineaArida("  // comentario explicativo")).toBe(true);
    expect(esLineaArida("  /* bloque */")).toBe(true);
    expect(esLineaArida("  console.log('valor:', x + 1);")).toBe(true);
    expect(esLineaArida("  console.warn('lento', ms > 100);")).toBe(true);
    expect(esLineaArida("  logger.debug('estado', { n: 2 });")).toBe(true);
    expect(esLineaArida("  this.logger.info('hecho');")).toBe(true);
    expect(esLineaArida("  telemetry.record('latencia', ms);")).toBe(true);
    expect(esLineaArida("  span.setAttribute('ok', true);")).toBe(true);
    expect(esLineaArida("  performance.mark('inicio');")).toBe(true);
    expect(esLineaArida("  debugger;")).toBe(true);

    // Lógica real NO es árida (incluyendo /* */ con código, * aritmética/generadores, side-effects en log, Math.log, console.assert)
    expect(esLineaArida("  if (x < 10) return x + 1;")).toBe(false);
    expect(esLineaArida("  const y = Math.log(x + 1);")).toBe(false);
    expect(esLineaArida("  return calcular(a, b);")).toBe(false);
    expect(esLineaArida("  throw new Error('fallo');")).toBe(false);
    expect(esLineaArida("  console.assert(x > 0, 'positivo');")).toBe(false);
    expect(esLineaArida("  total = total + 1;")).toBe(false);
    expect(esLineaArida("  console.log('x'); borrarDatos();")).toBe(false);
    expect(esLineaArida("/* nota */ borrarBaseDeDatos(x + 1);")).toBe(false);
    expect(esLineaArida("* factorDescuento + 1;")).toBe(false);
    expect(esLineaArida("*generar(n: number) {")).toBe(false);
    expect(esLineaArida("console.log('n:', contador++)")).toBe(false);
    expect(esLineaArida("console.log('x:', x = calcular())")).toBe(false);
    expect(esLineaArida("console.log('x:', x += 1)")).toBe(false);

    const fuente = [
      "export function demo(x: number) {",
      "  console.log('entra', x > 0);",
      "  logger.debug('n', x + 1);",
      "  if (x < 10) return x + 1;",
      "  return Math.log(x + 2);",
      "}",
    ].join("\n");
    const roturas = candidatasRotura(fuente, "src/demo.ts");
    const { conservadas, descartadasAridas } = filtrarRoturasNoAridas(roturas);
    expect(descartadasAridas.length).toBeGreaterThanOrEqual(2);
    expect(descartadasAridas.every((r) => r.antes.includes("console.log") || r.antes.includes("logger.debug"))).toBe(true);
    expect(conservadas.some((r) => r.antes.includes("if (x < 10)"))).toBe(true);
    expect(conservadas.some((r) => r.antes.includes("Math.log"))).toBe(true);
  });

  it("claveMutantePorAmbito es inmune a insertar 20 líneas arriba y editar otra función, pero invalida si cambia la función propia", () => {
    const codigoBase = [
      "export function primera(a: number) {",
      "  return a + 1;",
      "}",
      "",
      "export function objetivo(x: number) {",
      "  if (x < 10) {",
      "    return x * 2;",
      "  }",
      "  return x - 1;",
      "}",
    ].join("\n");

    // Insertar 20 líneas (comentarios + función auxiliar nueva) arriba de `objetivo`
    const relleno20 = [
      ...Array.from({ length: 15 }, (_, i) => `// comentario nuevo ${i + 1}`),
      "export function auxiliarNueva(k: number) {",
      "  const s = 'llave { falsa } en cadena';",
      "  return k > 0 ? s.length : 0;",
      "}",
      "",
    ];
    const codigoDesplazado = [...relleno20, ...codigoBase.split("\n")].join("\n");

    const rotBase = candidatasRotura(codigoBase, "src/calc.ts").find((r) => r.operador === "< por <=")!;
    const rotDesp = candidatasRotura(codigoDesplazado, "src/calc.ts").find((r) => r.operador === "< por <=")!;

    expect(rotBase.linea).toBe(6);
    expect(rotDesp.linea).toBe(26); // desplazada +20 líneas

    const kBase = claveMutantePorAmbito(codigoBase, rotBase);
    const kDesp = claveMutantePorAmbito(codigoDesplazado, rotDesp);
    expect(kBase.nombreAmbito).toBe("fn:objetivo");
    expect(kDesp.nombreAmbito).toBe("fn:objetivo");
    // Inmunidad exacta a desplazamiento de líneas y cambios en otras funciones
    expect(kDesp.clave).toBe(kBase.clave);
    expect(kDesp.huellaAmbito).toBe(kBase.huellaAmbito);

    // Modificar la propia función `objetivo` SÍ invalida la clave
    const codigoMutado = codigoBase.replace("return x - 1;", "return x - 2;");
    const rotMutado = candidatasRotura(codigoMutado, "src/calc.ts").find((r) => r.operador === "< por <=")!;
    const kMutado = claveMutantePorAmbito(codigoMutado, rotMutado);
    expect(kMutado.clave).not.toBe(kBase.clave);

    // Cambiar una cadena literal dentro de la función también invalida (literales preservados)
    expect(normalizarCodigoSinComentarios('const s = "hola  mundo"; // c')).toBe('const s = "hola  mundo";');
    expect(normalizarCodigoSinComentarios('const s = "hola mundo";')).not.toBe(
      normalizarCodigoSinComentarios('const s = "hola  mundo";'),
    );

    // Una función de una línea justo encima de un `if` no sangra su nombre al bloque `if`
    const codigoSeguido = [
      "function previa() { return 1; }",
      "if (x < 5) {",
      "  hacerAlgo(x);",
      "}",
    ].join("\n");
    const rotIf = candidatasRotura(codigoSeguido, "src/if.ts").find((r) => r.operador === "< por <=")!;
    expect(claveMutantePorAmbito(codigoSeguido, rotIf).nombreAmbito).toBe("bloque");

    // (2) Métodos TS con tipos objeto inline en parámetros y retorno: editar otro método de la clase NO invalida `procesar`
    const claseV1 = [
      "export class Motor {",
      "  procesar(opts: { readonly limite: number }): { ok: boolean } {",
      "    if (opts.limite < 10) return { ok: true };",
      "    return { ok: false };",
      "  }",
      "  otra(a: number) {",
      "    return a + 1;",
      "  }",
      "}",
    ].join("\n");
    const claseV2 = claseV1.replace("return a + 1;", "return a + 99;");
    const rotProc1 = candidatasRotura(claseV1, "src/motor.ts").find((r) => r.operador === "< por <=")!;
    const rotProc2 = candidatasRotura(claseV2, "src/motor.ts").find((r) => r.operador === "< por <=")!;
    const kProc1 = claveMutantePorAmbito(claseV1, rotProc1);
    const kProc2 = claveMutantePorAmbito(claseV2, rotProc2);
    expect(kProc1.nombreAmbito).toBe("metodo:procesar");
    expect(kProc2.nombreAmbito).toBe("metodo:procesar");
    expect(kProc2.clave).toBe(kProc1.clave);
  });
});
