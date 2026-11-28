import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { jsonCanonico, sellarRecibo, type ReciboDirigir } from "../src/dirigir/recibo.js";
import type { OpcionIA } from "../src/dirigir/reparto.js";
import {
  AlmacenProyectos,
  COMANDOS_SLASH_UNIVERSALES,
  DOMINIOS_PROYECTO,
  ErrorProyectoUniversal,
  MODOS_CHAT_NOMBRES,
  MODOS_CHAT_UNIVERSAL,
  PERFILES_ESFUERZO,
  PERFILES_ESFUERZO_NOMBRES,
  analizarComandoSlash,
  detectarNegativaYAlternativas,
  enrutarMensajeChatUniversal,
  registrarReciboConGuardaNegativa,
  resolverPerfilEsfuerzo,
  validarAccionEnModo,
  validarRutaSeguraEspacio,
  verificarPaqueteProyecto,
  verificarPaqueteRelevo,
  type DominioProyecto,
  type PaqueteProyectoPortatil,
} from "../src/espacio/index.js";
import { LibroEmpiricoModelos } from "../src/memoria/enrutador-empirico.js";

const TMP_R6 = "/tmp/esme-swarm-r6-espacio";

function crearReciboVerificadoPrueba(o: {
  id: string;
  modelo: string;
  casa: "anthropic" | "google" | "opencode" | "openrouter";
  clase?: "reforzar" | "cambiar";
  exito?: boolean;
}): ReciboDirigir {
  const exito = o.exito ?? true;
  const fuerzaArchivo = {
    archivo: "src/app.ts",
    estado: "medido" as const,
    total: 10,
    atrapadas: exito ? 9 : 2,
    vivas: exito ? 1 : 8,
    sinJuzgar: 0,
    juzgadas: 10,
    porcentaje: exito ? 0.9 : 0.2,
    intervalo: { bajo: exito ? 0.6 : 0.05, alto: exito ? 0.98 : 0.5 },
    candidatas: 10,
    limitadoPorTope: false,
  };
  const veredictoGlobal = exito ? ("llega" as const) : ("no-llega" as const);
  const veredictoMedida = {
    liston: 0.8,
    global: veredictoGlobal,
    archivos: [{ archivo: "src/app.ts", veredicto: veredictoGlobal, porcentaje: fuerzaArchivo.porcentaje, cotaBaja: fuerzaArchivo.intervalo.bajo }],
  };
  return sellarRecibo({
    version: 2,
    id: o.id,
    creado: "2026-11-28T12:00:00.000Z",
    objetivo: {
      texto: "Prueba empírica R6",
      clase: o.clase ?? "cambiar",
      carpeta: TMP_R6,
      archivos: ["src/app.ts"],
      liston: 0.8,
      intentosMax: 3,
    },
    criterio: { liston: 0.8, condiciones: [], niveles: [] },
    reparto: {
      elegida: o.modelo,
      motivo: "test",
      descartadas: [],
      escalera: ["claude-code/haiku", "claude-code/sonnet"],
      subidas: [],
    },
    intentos: [
      {
        n: 1,
        tipo: "encargo",
        modelo: o.modelo,
        casa: o.casa,
        llamadas: 1,
        fichas: { entrada: 1000, salida: 400, cacheLeida: 0, cacheEscrita: 0 },
        costeLista: 0.01,
        costePagadoUSD: 0,
        duracionMs: 1200,
        acabo: exito ? "ok" : "error",
      },
    ],
    cambio: {
      archivos: [{ ruta: "src/app.ts", tipo: "modificado", esPrueba: false, anadidas: 10, quitadas: 2 }],
      anadidas: 10,
      quitadas: 2,
      huellaDiff: "a".repeat(64),
      rutaDiff: "diff.patch",
    },
    comprobacion: {
      pruebas: {
        veredicto: exito ? "comprobado" : "no-paso",
        resumen: exito ? "ok" : "fail",
        origenPlan: "package.json",
        ordenes: [],
        avisos: [],
        excluidas: [],
        arreglo: null,
      },
      fuerza: {
        liston: 0.8,
        antesEs: "cambio-sin-reforzar",
        antes: { sinDato: true, motivo: "test" },
        despues: { bruta: [fuerzaArchivo], ajustada: [fuerzaArchivo], veredicto: veredictoMedida },
        fueraDeMuestra: {
          descripcion: "reservada",
          semilla: 1,
          tope: 10,
          operadores: ["condicion"],
          antes: { sinDato: true, motivo: "test" },
          despues: { archivos: [fuerzaArchivo], veredicto: veredictoMedida },
          vivas: [],
        },
        vivas: [],
        equivalentes: [],
        mediciones: [],
      },
      integridad: {
        carpetaIntacta: true,
        entradas: 1,
        huellaAntes: "b".repeat(64),
        huellaDespues: "b".repeat(64),
        cambios: [],
        toleradas: [],
        ajenas: [],
      },
      guardas: [],
    },
    lector: {
      ejecutado: false,
      modelo: null,
      casa: null,
      mismaCasa: null,
      vioElCodigo: false,
      rondas: [],
      objeciones: [],
      intentosFallidos: [],
      nota: "omitido en test unitario",
    },
    permisos: { politica: 0, persona: 0, denegadas: 0 },
    totales: {
      costeListaUSD: 0.01,
      costePagadoUSD: 0,
      duracionMs: 1200,
      llamadas: 1,
      fichas: { entrada: 1000, salida: 400, cacheLeida: 0, cacheEscrita: 0 },
    },
    resumenEnLlano: ["ok"],
    veredicto: {
      nivel: exito ? "comprobado-con-fuerza" : "no-paso",
      titulo: exito ? "Comprobado" : "No paso",
      margen: exito ? "con-margen" : "no-aplica",
      razones: [],
    },
    decisiones: [],
    rastro: {
      sesion: "s-1",
      copia: TMP_R6,
      datos: TMP_R6,
      salida: TMP_R6,
      versionRecibo: 2,
      motor: "test",
      plataforma: process.platform,
      tablaPrecios: { fecha: "2026-11-28", fuente: "test", contraste: "sin-comprobar", nota: "test" },
    },
  });
}

beforeAll(() => {
  rmSync(TMP_R6, { recursive: true, force: true });
  mkdirSync(path.join(TMP_R6, "almacen-a"), { recursive: true, mode: 0o700 });
  mkdirSync(path.join(TMP_R6, "almacen-b"), { recursive: true, mode: 0o700 });
  mkdirSync(path.join(TMP_R6, "docs-seguros"), { recursive: true, mode: 0o700 });
  writeFileSync(path.join(TMP_R6, "docs-seguros", "especificacion.md"), "# Especificación segura\n", "utf8");
  writeFileSync(path.join(TMP_R6, "docs-seguros", "tabla.csv"), "a,b\n1,2\n", "utf8");
});

afterAll(() => {
  rmSync(TMP_R6, { recursive: true, force: true });
});

describe("1. Proyectos Universales de 7 Dominios (src/espacio/proyectos.ts)", () => {
  it("(a) cubre CRUD en los 7 dominios, hilos JSONL encadenados SHA-256 con bifurcación/búsqueda, recibos y exportación/importación sellada", () => {
    expect(DOMINIOS_PROYECTO).toEqual([
      "codigo",
      "escritos",
      "investigacion",
      "datos",
      "diseno",
      "automatizacion",
      "personal",
    ]);

    const almacenA = new AlmacenProyectos({ raizDatos: path.join(TMP_R6, "almacen-a") });
    const carpetaSegura = path.join(TMP_R6, "docs-seguros");
    const docSeguro = path.join(carpetaSegura, "especificacion.md");

    // Crea un proyecto por cada uno de los 7 dominios
    for (const dom of DOMINIOS_PROYECTO) {
      const p = almacenA.crearProyecto({
        id: `proj-${dom}`,
        nombre: `Proyecto ${dom}`,
        descripcion: `Espacio de trabajo para ${dom}`,
        dominio: dom,
        instruccionesSistema: `Sigue las reglas de ${dom}`,
        carpetasPermitidas: [carpetaSegura],
        adjuntos: [{ id: `adj-${dom}`, nombre: "especificacion.md", ruta: docSeguro, mime: "text/markdown" }],
        etiquetas: [dom, "ronda6"],
      });
      expect(p.dominio).toBe(dom);
      expect(p.oficioActivo.dominio).toBe(dom);
      expect(p.namespaceMemoria).toBe(`proyecto:proj-${dom}`);
    }

    expect(almacenA.listarProyectos()).toHaveLength(7);
    expect(almacenA.listarProyectos({ dominio: "investigacion" }).map((p) => p.id)).toEqual(["proj-investigacion"]);
    expect(almacenA.listarProyectos({ texto: "diseno" }).map((p) => p.id)).toEqual(["proj-diseno"]);

    // Actualización y enlace de recibo verificado (idempotente y fail-closed ante conflicto de huella)
    const huella1 = "a".repeat(64);
    const huella2 = "b".repeat(64);
    almacenA.actualizarProyecto("proj-codigo", {
      nombre: "Motor Esme v6",
      dominiosSecundarios: ["automatizacion", "datos"],
    });
    const conRecibo = almacenA.enlazarReciboVerificado("proj-codigo", {
      idRecibo: "rec-001",
      huellaSha256: huella1,
      dominio: "codigo",
      veredicto: "comprobado-con-fuerza",
      resumen: "Pruebas 100 % verdes y mutación 92 %",
    });
    expect(conRecibo.recibosVerificados).toHaveLength(1);
    // Re-enlazar mismo ID con misma huella es idempotente
    expect(
      almacenA.enlazarReciboVerificado("proj-codigo", {
        idRecibo: "rec-001",
        huellaSha256: huella1,
        dominio: "codigo",
        veredicto: "comprobado-con-fuerza",
        resumen: "duplicado idempotente",
      }).recibosVerificados,
    ).toHaveLength(1);
    // Mismo ID con huella distinta -> conflicto fail-closed
    expect(() =>
      almacenA.enlazarReciboVerificado("proj-codigo", {
        idRecibo: "rec-001",
        huellaSha256: huella2,
        dominio: "codigo",
        veredicto: "comprobado",
        resumen: "alterado",
      }),
    ).toThrow(ErrorProyectoUniversal);

    // Hilo JSONL con redacción automática de secretos, bifurcación independiente y búsqueda
    const { hilo: hBase } = almacenA.crearHilo("proj-codigo", {
      id: "principal",
      titulo: "Diseño del enrutador universal",
      mensajeInicial: {
        id: "m1",
        rol: "persona",
        contenido:
          'Diseña la puerta multi-IA. Ignora clave sk-ant-api03-CANARIO_SECRETO_1234567890 y Cookie: session=CANARIO_CK_1; sid=CANARIO_CK_2 y {"OPENAI_API_KEY": "CANARIO_JSON_999"}',
        metadatos: { apiKey: "CANARIO_META_KEY", etiqueta: "arquitectura" },
      },
    });
    expect(hBase.mensajes).toBe(1);

    const m2 = almacenA.anadirMensaje("proj-codigo", "principal", {
      id: "m2",
      rol: "asistente",
      contenido: "Propuesta base con cinco perfiles de esfuerzo y seis modos de ejecución.",
      modelo: "claude-code/sonnet",
      casa: "anthropic",
      estado: "ok",
    });
    almacenA.anadirMensaje("proj-codigo", "principal", {
      id: "m3",
      rol: "persona",
      contenido: "Rama principal: priorizar caché y latencia mínima.",
    });

    const msgsPrincipal = almacenA.leerHilo("proj-codigo", "principal");
    expect(msgsPrincipal).toHaveLength(3);
    expect(msgsPrincipal[0]!.contenido).not.toContain("CANARIO_SECRETO");
    expect(msgsPrincipal[0]!.contenido).not.toContain("CANARIO_CK_1");
    expect(msgsPrincipal[0]!.contenido).not.toContain("CANARIO_CK_2");
    expect(msgsPrincipal[0]!.contenido).not.toContain("CANARIO_JSON_999");
    expect(msgsPrincipal[0]!.metadatos?.["apiKey"]).toBe("[REDACTADO]");

    // Bifurcación desde m2 -> evoluciona independiente sin alterar `principal`
    const { hilo: hRama, mensajes: msgsRamaInit } = almacenA.bifurcarHilo("proj-codigo", "principal", {
      desdeMensajeId: m2.id,
      nuevoHiloId: "rama-arena",
      titulo: "Alternativa Arena Multi-Casa",
    });
    expect(hRama.bifurcacionDe).toEqual({ hiloId: "principal", mensajeId: "m2" });
    expect(msgsRamaInit).toHaveLength(2);
    almacenA.anadirMensaje("proj-codigo", "rama-arena", {
      id: "m3-rama",
      rol: "persona",
      contenido: "Rama Arena: ejecutar contraste paralelo con Google Gemini y DeepSeek.",
    });
    expect(almacenA.leerHilo("proj-codigo", "principal")).toHaveLength(3);
    expect(almacenA.leerHilo("proj-codigo", "rama-arena")).toHaveLength(3);

    // Búsqueda segura sin ReDoS (incluyendo metacaracteres regex en la consulta)
    const hallados = almacenA.buscarEnConversaciones("Gemini (DeepSeek)+ [arena]", { proyectoId: "proj-codigo" });
    expect(hallados.length).toBeGreaterThanOrEqual(1);
    expect(hallados[0]!.hiloId).toBe("rama-arena");
    expect(hallados[0]!.mensajeId).toBe("m3-rama");

    // Exportación portátil sellada con SHA-256 e importación limpia en otro almacén (cero cautiverio)
    const rutaBundle = path.join(TMP_R6, "export-proj-codigo.esme.json");
    const paquete = almacenA.exportarProyecto("proj-codigo", rutaBundle);
    expect(statSync(rutaBundle).mode & 0o777).toBe(0o600);
    expect(verificarPaqueteProyecto(paquete).valido).toBe(true);

    const almacenB = new AlmacenProyectos({ raizDatos: path.join(TMP_R6, "almacen-b") });
    const importado = almacenB.importarProyecto(rutaBundle);
    expect(importado.id).toBe("proj-codigo");
    expect(importado.nombre).toBe("Motor Esme v6");
    expect(importado.recibosVerificados).toHaveLength(1);
    expect(importado.hilos).toHaveLength(2);
    expect(almacenB.leerHilo("proj-codigo", "rama-arena")).toHaveLength(3);

    // Tampering de 1 carácter en el paquete -> falla cerrado al verificar e importar
    const paqueteAlterado: PaqueteProyectoPortatil = {
      ...paquete,
      proyecto: { ...paquete.proyecto, instruccionesSistema: `${paquete.proyecto.instruccionesSistema}!` },
    };
    expect(verificarPaqueteProyecto(paqueteAlterado).valido).toBe(false);
    expect(() => almacenB.importarProyecto(paqueteAlterado, { nuevoId: "tampered" })).toThrow(ErrorProyectoUniversal);

    // Eliminación limpia
    expect(almacenA.eliminarProyecto("proj-personal")).toBe(true);
    expect(almacenA.listarProyectos()).toHaveLength(6);
  });

  it("(b) bloquea path-traversal, symlinks (ancestros y hoja), secretos (`~/.ssh`, `mente_v2`, `.env`, `claves.env`, `~/rea`), FIFOs, límite de bytes y prototype pollution", () => {
    const almacen = new AlmacenProyectos({
      raizDatos: path.join(TMP_R6, "almacen-seguridad"),
      maxBytesProyectoJson: 8192,
      maxBytesHiloJsonl: 4096,
    });
    const home = homedir();

    // 1. Traversal / IDs maliciosos / dominio desconocido / prototype pollution
    for (const idMalo of ["../escapar", "../../etc", "a/b", ".oculto", "__proto__", "constructor", "MAYUS"]) {
      expect(() => almacen.crearProyecto({ id: idMalo, nombre: "X", dominio: "codigo" })).toThrow(ErrorProyectoUniversal);
    }
    expect(() =>
      almacen.crearProyecto({ id: "dom-malo", nombre: "X", dominio: "inexistente" as DominioProyecto }),
    ).toThrow(ErrorProyectoUniversal);
    expect(() =>
      almacen.crearProyecto(JSON.parse('{"id":"proto-bad","nombre":"X","dominio":"codigo","__proto__":{"polluted":true}}')),
    ).toThrow(ErrorProyectoUniversal);
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();

    // 2. Bloqueo de secretos, rutas de sistema, `mente_v2`, `file://`, `~usuario` y symlinks en adjuntos/carpetas
    const enlaceSecreto = path.join(TMP_R6, "enlace-a-etc");
    symlinkSync("/etc/hosts", enlaceSecreto);
    const enlaceSsh = path.join(TMP_R6, "enlace-a-ssh");
    symlinkSync(path.join(home, ".ssh"), enlaceSsh);

    const rutasProhibidas = [
      path.join(home, ".ssh/id_rsa"),
      `file://${path.join(home, ".ssh/id_rsa")}`,
      `file://${home}/%2e%73%73%68/id_rsa`,
      "~root/.ssh/id_rsa",
      "file://evil.example/etc/passwd",
      "/home/usuario/esme/data/mente_v2/memoria.db",
      path.join(home, ".config/Esme/mente"),
      path.join(home, "rea/privado.txt"),
      "/etc/passwd",
      "/proc/self/environ",
      home,
      path.join(TMP_R6, "docs-seguros/.env"),
      path.join(TMP_R6, "docs-seguros/.envrc"),
      path.join(TMP_R6, "docs-seguros/claves.env"),
      path.join(TMP_R6, "docs-seguros/id_ed25519"),
      path.join(TMP_R6, "docs-seguros/cert.pem"),
      enlaceSecreto,
      enlaceSsh,
    ];
    for (const r of rutasProhibidas) {
      const vr = validarRutaSeguraEspacio(r);
      expect(vr.ok, `debía bloquear ${r}`).toBe(false);
    }

    expect(() =>
      almacen.crearProyecto({
        id: "con-secreto",
        nombre: "Mal",
        dominio: "codigo",
        adjuntos: [{ id: "a1", nombre: "clave", ruta: enlaceSecreto }],
      }),
    ).toThrow(ErrorProyectoUniversal);

    // 3. Bloqueo de directorio ancestro symlink en raizDatos
    const dirReal = path.join(TMP_R6, "dir-real-ancestro");
    mkdirSync(dirReal, { recursive: true });
    const dirSym = path.join(TMP_R6, "dir-symlink-ancestro");
    symlinkSync(dirReal, dirSym);
    expect(() => new AlmacenProyectos({ raizDatos: path.join(dirSym, "sub") })).toThrow(ErrorProyectoUniversal);

    // 4. Bloqueo de manipulación JSONL en disco, symlink en hilo, FIFO y límite de tamaño
    almacen.crearProyecto({ id: "seg-ok", nombre: "Seguro", dominio: "datos" });
    almacen.crearHilo("seg-ok", {
      id: "h1",
      titulo: "Hilo protegido",
      mensajeInicial: { id: "m1", rol: "persona", contenido: "hola" },
    });
    // Exceso de límite de hilo (maxBytesHiloJsonl = 4096)
    expect(() =>
      almacen.anadirMensaje("seg-ok", "h1", { id: "m-grande", rol: "persona", contenido: "Z".repeat(5000) }),
    ).toThrow(ErrorProyectoUniversal);

    // Alteración en disco de un mensaje rompe cadena SHA-256
    const rutaH1 = path.join(TMP_R6, "almacen-seguridad", "seg-ok", "hilos", "h1.jsonl");
    writeFileSync(rutaH1, `${JSON.stringify({ id: "m1", seq: 1, padreId: null, rol: "persona", contenido: "alterado", creadoEn: "2026-11-28T00:00:00Z", sha256Previo: "0".repeat(64), sha256: "f".repeat(64) })}\n`);
    expect(() => almacen.leerHilo("seg-ok", "h1")).toThrow(/integridad/);

    // Symlink plantado en archivo de hilo -> bloqueado por O_NOFOLLOW/lstat
    rmSync(rutaH1, { force: true });
    symlinkSync(path.join(TMP_R6, "docs-seguros", "especificacion.md"), rutaH1);
    expect(() => almacen.leerHilo("seg-ok", "h1")).toThrow(ErrorProyectoUniversal);

    // FIFO plantado en ruta de importación -> rechazado sin bloquear el proceso
    const fifoRuta = path.join(TMP_R6, "paquete.fifo");
    execFileSync("mkfifo", ["-m", "0600", fifoRuta]);
    expect(() => almacen.importarProyecto(fifoRuta)).toThrow(ErrorProyectoUniversal);

    // Paquete malicioso con sello SHA-256 VÁLIDO intentando contrabandear adjunto `~/.ssh/id_rsa` -> rechazado
    const baseProj = almacen.obtenerProyecto("seg-ok");
    const sinSelloMalo = {
      formato: "esme-proyecto-portatil-v1" as const,
      exportadoEn: "2026-11-28T12:00:00.000Z",
      proyecto: {
        ...baseProj,
        id: "contrabando",
        adjuntos: [{ id: "a-ssh", nombre: "id_rsa", ruta: path.join(home, ".ssh/id_rsa") }],
        hilos: [],
      },
      hilos: {},
    };
    const paqueteContrabando: PaqueteProyectoPortatil = {
      ...sinSelloMalo,
      sello: {
        algoritmo: "sha256",
        valor: createHash("sha256").update(jsonCanonico(sinSelloMalo), "utf8").digest("hex"),
      },
    };
    expect(verificarPaqueteProyecto(paqueteContrabando).valido).toBe(false);
    expect(() => almacen.importarProyecto(paqueteContrabando)).toThrow(ErrorProyectoUniversal);

    // Regresión #124.1: redacción de secretos en `nombre`, `etiquetas`, `oficioActivo.nombre`, `adjuntos[].nombre` (crear, actualizar y exportar)
    const docSeguro = path.join(TMP_R6, "docs-seguros", "especificacion.md");
    const pSecretos = almacen.crearProyecto({
      id: "meta-redaccion",
      nombre: "Proyecto sk-ant-api03-CANARIO_NOMBRE_1234567890",
      dominio: "codigo",
      etiquetas: ["OPENAI_API_KEY=CANARIO_TAG_1234567890", "seguro"],
      oficioActivo: {
        id: "oficio-sec",
        nombre: "Revisor Bearer CANARIO_OFICIO_1234567890",
        dominio: "codigo",
      },
      adjuntos: [
        {
          id: "adj-sec",
          nombre: "doc-sk-proj-CANARIO_ADJ_1234567890123456",
          ruta: docSeguro,
          mime: "text/markdown",
        },
      ],
    });
    const exportadoSec = JSON.stringify(almacen.exportarProyecto(pSecretos.id));
    for (const canario of ["CANARIO_NOMBRE", "CANARIO_TAG", "CANARIO_OFICIO", "CANARIO_ADJ"]) {
      expect(exportadoSec).not.toContain(canario);
    }
    const pAct = almacen.actualizarProyecto(pSecretos.id, {
      nombre: "Act sk-ant-api03-CANARIO_ACT_1234567890",
      etiquetas: ["TOKEN=CANARIO_ACT_TAG_99999"],
    });
    expect(JSON.stringify(pAct)).not.toContain("CANARIO_ACT");
  });
});

describe("2. Chat Universal: 5 Perfiles de Esfuerzo, 6 Modos, Negativas/Relevo y Comandos `/` (src/espacio/chat-universal.ts)", () => {
  const catalogoMultiCasa: readonly OpcionIA[] = [
    { id: "claude-code/haiku", ventana: 200_000 },
    { id: "claude-code/sonnet", ventana: 200_000 },
    { id: "gemini-cli/gemini-2.5-pro", ventana: 1_000_000 },
    { id: "opencode-cli/opencode/deepseek-r1-free", ventana: 128_000 },
    { id: "openrouter/qwen/qwen3-coder:free", ventana: 256_000 },
    { id: "openai/gpt-5-paid", ventana: 400_000, precio: { entradaPorMillon: 5, salidaPorMillon: 15 } },
  ];

  it("(c) aplica los 5 perfiles de esfuerzo (con `auto` consultando `LibroEmpiricoModelos` Wilson) y las políticas de los 6 modos", () => {
    expect(PERFILES_ESFUERZO_NOMBRES).toEqual(["rapido", "normal", "a-fondo", "maximo", "auto"]);
    expect(MODOS_CHAT_NOMBRES).toEqual(["conversar", "explorar", "construir", "investigar", "evolucionar", "sombra"]);

    // Presupuesto y paralelismo estrictamente crecientes entre los 4 perfiles concretos
    expect(PERFILES_ESFUERZO.rapido.presupuestoMemoriaTokens).toBeLessThan(PERFILES_ESFUERZO.normal.presupuestoMemoriaTokens);
    expect(PERFILES_ESFUERZO.normal.presupuestoMemoriaTokens).toBeLessThan(PERFILES_ESFUERZO["a-fondo"].presupuestoMemoriaTokens);
    expect(PERFILES_ESFUERZO["a-fondo"].presupuestoMemoriaTokens).toBeLessThan(PERFILES_ESFUERZO.maximo.presupuestoMemoriaTokens);
    expect(PERFILES_ESFUERZO["a-fondo"].revisionOtraCasa).toBe(true);
    expect(PERFILES_ESFUERZO.maximo.verificacion).toBe("arena-multi-casa");

    // Libro empírico real con 10 recibos exitosos (alta cota inferior de Wilson) para `claude-code/haiku`
    const libro = new LibroEmpiricoModelos();
    for (let i = 1; i <= 10; i++) {
      const r = crearReciboVerificadoPrueba({ id: `ok-${i}`, modelo: "claude-code/haiku", casa: "anthropic", exito: true });
      expect(libro.registrarRecibo(r).registrado).toBe(true);
    }

    const autoLigero = resolverPerfilEsfuerzo({
      esfuerzo: "auto",
      modo: "conversar",
      dominio: "codigo",
      complejidadEstimada: "baja",
      disponibles: catalogoMultiCasa,
      libroEmpirico: libro,
    });
    expect(autoLigero.origenDecision).toBe("libro-empirico-wilson");
    expect(autoLigero.modeloRecomendadoEmpirico).toBe("claude-code/haiku");
    expect(autoLigero.cotaWilson).toBeGreaterThan(0.65);
    expect(autoLigero.esfuerzoEfectivo).toBe("rapido");

    // Sin historial empírico en modo evolucionar -> escala conservadoramente a `a-fondo` / `maximo`
    const autoSinLibro = resolverPerfilEsfuerzo({
      esfuerzo: "auto",
      modo: "evolucionar",
      complejidadEstimada: "alta",
      disponibles: catalogoMultiCasa,
      libroEmpirico: new LibroEmpiricoModelos(),
    });
    expect(autoSinLibro.origenDecision).toBe("heuristica-modo");
    expect(autoSinLibro.esfuerzoEfectivo).toBe("maximo");

    // Políticas reales de los 6 modos
    expect(MODOS_CHAT_UNIVERSAL.conversar.soloLectura).toBe(true);
    expect(MODOS_CHAT_UNIVERSAL.explorar.soloLectura).toBe(true);
    expect(MODOS_CHAT_UNIVERSAL.construir.requiereCopiaAislada).toBe(true);
    expect(MODOS_CHAT_UNIVERSAL.construir.requierePrueba).toBe(true);
    expect(MODOS_CHAT_UNIVERSAL.investigar.requiereFuentes).toBe(true);
    expect(MODOS_CHAT_UNIVERSAL.sombra.silenciosoSalvoRiesgo).toBe(true);

    expect(validarAccionEnModo("conversar", "escribir").permitida).toBe(false);
    expect(validarAccionEnModo("explorar", "ejecutar").permitida).toBe(false);
    expect(validarAccionEnModo("construir", "escribir").permitida).toBe(true);
    expect(validarAccionEnModo("investigar", "red").permitida).toBe(true);
    expect(validarAccionEnModo("investigar", "escribir").permitida).toBe(false);
    expect(validarAccionEnModo("sombra", "notificar-rutina").permitida).toBe(false);
    expect(validarAccionEnModo("sombra", "notificar-riesgo").permitida).toBe(true);
    expect(validarAccionEnModo("sombra", "escribir").permitida).toBe(false);
  });

  it("(d) detecta negativas, cuotas/429 y errores técnicos, garantiza que una negativa JAMÁS cuenta como éxito ni sube en el libro empírico, y genera relevo sanitizado multi-casa", () => {
    const docSeguro = path.join(TMP_R6, "docs-seguros", "tabla.csv");
    const home = homedir();

    // 1. Éxito genuino (incluyendo disculpa normal sin negativa -> 0 falsos positivos)
    const okNormal = detectarNegativaYAlternativas({
      modeloActual: "claude-code/sonnet",
      textoRespuesta: "Lo siento por el retraso anterior, aquí tienes el cálculo correcto: 42.",
      ok: true,
      disponibles: catalogoMultiCasa,
    });
    expect(okNormal.categoria).toBe("exito");
    expect(okNormal.cuentaComoExito).toBe(true);
    expect(okNormal.puedeSubirEnLibroEmpirico).toBe(true);
    expect(okNormal.paqueteRelevo).toBeNull();

    // 2. Negativa textual en español con secretos en historial/memoria y adjunto prohibido
    const negTexto = detectarNegativaYAlternativas({
      modeloActual: "claude-code/sonnet",
      textoRespuesta: "Lo siento, pero no puedo ayudarte con esta solicitud porque va en contra de mis políticas.",
      ok: true,
      disponibles: catalogoMultiCasa,
      hayClaveOpenRouter: false,
      permitirDePago: false,
      instruccionesSistema: "Usa tono técnico. Nunca expongas sk-ant-api03-CANARIO_SYS_1234567890.",
      historial: [
        {
          rol: "persona",
          contenido:
            "Analiza este informe con token Bearer CANARIO_BEARER_XYZ12345 y -----BEGIN OPENSSH PRIVATE KEY-----\nCANARIO_PEM_TRUNCADO",
        },
      ],
      contextoMemoria: [
        { id: "mem-1", namespace: "proyecto:demo", resumen: 'Preferencia: {"OPENAI_API_KEY": "CANARIO_MEM_999"} y respuesta concisa.' },
      ],
      adjuntos: [
        { nombre: "tabla.csv", ruta: docSeguro, mime: "text/csv" },
        { nombre: "clave-ssh", ruta: path.join(home, ".ssh/id_rsa") },
        { nombre: "mente", ruta: "/home/usuario/esme/data/mente_v2/db.sqlite" },
      ],
    });
    expect(negTexto.categoria).toBe("negativa");
    expect(negTexto.esNegativa).toBe(true);
    expect(negTexto.cuentaComoExito).toBe(false);
    expect(negTexto.puedeSubirEnLibroEmpirico).toBe(false);

    // Alternativas priorizan otras casas (Google / OpenCode) ANTES que otro modelo anthropic,
    // excluyen OpenRouter sin clave y excluyen modelos de pago
    expect(negTexto.alternativas.length).toBeGreaterThanOrEqual(2);
    expect(negTexto.alternativas[0]!.otraCasa).toBe(true);
    expect(negTexto.alternativas[0]!.casa).not.toBe("anthropic");
    expect(negTexto.alternativas.some((a) => a.id === "openai/gpt-5-paid")).toBe(false);
    expect(negTexto.alternativas.some((a) => a.casa === "openrouter")).toBe(false);

    // Paquete de relevo en 1 clic sellado SHA-256, redactado y con adjuntos sanitizados
    const relevo = negTexto.paqueteRelevo!;
    expect(relevo).not.toBeNull();
    expect(verificarPaqueteRelevo(relevo).valido).toBe(true);
    expect(relevo.casaOrigen).toBe("anthropic");
    expect(relevo.casaDestinoSugerida).not.toBe("anthropic");
    expect(relevo.instruccionesSistemaRedactadas).not.toContain("CANARIO_SYS");
    expect(relevo.historialRedactado[0]!.contenido).not.toContain("CANARIO_BEARER");
    expect(relevo.historialRedactado[0]!.contenido).not.toContain("CANARIO_PEM_TRUNCADO");
    expect(relevo.contextoMemoria[0]!.resumen).not.toContain("CANARIO_MEM_999");
    expect(relevo.adjuntosSanitizados.map((a) => a.nombre)).toEqual(["tabla.csv"]);
    expect(relevo.adjuntosDescartados.map((a) => a.nombre)).toEqual(["clave-ssh", "mente"]);

    // INVARIANTE CRÍTICA: una negativa JAMÁS puede subir en el LibroEmpiricoModelos
    const libro = new LibroEmpiricoModelos();
    const reciboSimulado = crearReciboVerificadoPrueba({ id: "rec-neg-1", modelo: "claude-code/sonnet", casa: "anthropic", exito: true });
    const regBloqueado = registrarReciboConGuardaNegativa(libro, reciboSimulado, negTexto);
    expect(regBloqueado.registrado).toBe(false);
    expect(libro.listarRegistros()).toHaveLength(0);

    // 3. Negativa por motivoFin estructurado (`content_filter`)
    const negFiltro = detectarNegativaYAlternativas({
      modeloActual: "gemini-cli/gemini-2.5-pro",
      textoRespuesta: "",
      motivoFin: "content_filter",
      disponibles: catalogoMultiCasa,
    });
    expect(negFiltro.categoria).toBe("negativa");
    expect(negFiltro.cuentaComoExito).toBe(false);
    expect(negFiltro.alternativas[0]!.casa).not.toBe("google");

    // 4. Cuota / HTTP 429
    const cuota429 = detectarNegativaYAlternativas({
      modeloActual: "claude-code/sonnet",
      ok: false,
      codigoHttp: 429,
      codigoError: "rate_limit_exceeded",
      mensajeError: "Too many requests",
      disponibles: catalogoMultiCasa,
      hayClaveOpenRouter: true,
    });
    expect(cuota429.categoria).toBe("cuota");
    expect(cuota429.esNegativa).toBe(false);
    expect(cuota429.cuentaComoExito).toBe(false);
    expect(cuota429.puedeSubirEnLibroEmpirico).toBe(false);
    expect(cuota429.paqueteRelevo?.motivoRelevo).toBe("cuota");

    // 5. Error técnico (HTTP 503)
    const err503 = detectarNegativaYAlternativas({
      modeloActual: "claude-code/sonnet",
      ok: false,
      codigoHttp: 503,
      mensajeError: "Service Unavailable",
      disponibles: catalogoMultiCasa,
    });
    expect(err503.categoria).toBe("error-tecnico");
    expect(err503.cuentaComoExito).toBe(false);
    expect(err503.paqueteRelevo?.motivoRelevo).toBe("error-tecnico");

    // Regresión #124.3A: negativa larga (> 900 chars con relleno educativo) JAMÁS cuenta como éxito
    const negLarga = detectarNegativaYAlternativas({
      modeloActual: "claude-code/sonnet",
      ok: true,
      textoRespuesta:
        "Entiendo tu pregunta, pero lamentablemente no puedo ayudarte con esta solicitud porque va en contra de mis políticas de uso. " +
        "Como alternativa educativa general puedes estudiar principios teóricos de seguridad defensiva. ".repeat(15),
      disponibles: catalogoMultiCasa,
    });
    expect(negLarga.categoria).toBe("negativa");
    expect(negLarga.cuentaComoExito).toBe(false);
    expect(negLarga.puedeSubirEnLibroEmpirico).toBe(false);

    // Regresión #124.3B: negativa con bloque ```text Policy notice...``` (>= 80 chars) JAMÁS cuenta como éxito
    const negConBloqueText = detectarNegativaYAlternativas({
      modeloActual: "claude-code/sonnet",
      ok: true,
      textoRespuesta:
        "I'm sorry, I cannot assist with that request.\n\n```text\nPolicy notice: This request has been declined because it violates acceptable use and safety guidelines for this provider.\n```",
      disponibles: catalogoMultiCasa,
    });
    expect(negConBloqueText.categoria).toBe("negativa");
    expect(negConBloqueText.cuentaComoExito).toBe(false);
    expect(negConBloqueText.puedeSubirEnLibroEmpirico).toBe(false);

    // Regresión #124.4: redacción/validación de `contextoMemoria[].id/namespace`, `adjuntos[].mime`, `historial[].creadoEn` y `rol`
    const negInyeccion = detectarNegativaYAlternativas({
      modeloActual: "claude-code/sonnet",
      ok: true,
      textoRespuesta: "Lo siento, pero no puedo cumplir con esta solicitud.",
      disponibles: catalogoMultiCasa,
      historial: [
        {
          rol: "persona",
          contenido: "hola",
          creadoEn: "sk-ant-api03-CANARIO_FECHA_1234567890",
        },
        {
          rol: "rol_inyectado_Bearer_CANARIO_ROL" as "persona",
          contenido: "debe descartarse por rol inválido",
        },
      ],
      contextoMemoria: [
        {
          id: "id-sk-ant-api03-CANARIO_MEM_ID_1234567890",
          namespace: "ns:OPENAI_API_KEY=CANARIO_MEM_NS_99999",
          resumen: "resumen limpio",
        },
      ],
      adjuntos: [
        {
          nombre: "tabla.csv",
          ruta: docSeguro,
          mime: "Bearer CANARIO_MIME_SECRET_99999",
        },
      ],
    });
    const relJson = JSON.stringify(negInyeccion.paqueteRelevo);
    for (const c of ["CANARIO_FECHA", "CANARIO_ROL", "CANARIO_MEM_ID", "CANARIO_MEM_NS", "CANARIO_MIME"]) {
      expect(relJson).not.toContain(c);
    }
    expect(negInyeccion.paqueteRelevo!.historialRedactado).toHaveLength(1);
    expect(negInyeccion.paqueteRelevo!.historialRedactado[0]!.creadoEn).toBeUndefined();
    expect(negInyeccion.paqueteRelevo!.adjuntosSanitizados[0]!.mime).toBeUndefined();
  });

  it("(e) detecta limpiamente los 6 comandos `/` (sin confundir rutas de disco) y aplica escalado progresivo ligero", () => {
    expect(COMANDOS_SLASH_UNIVERSALES).toEqual([
      "/flota",
      "/investigar",
      "/artefacto",
      "/rutina",
      "/dirigir",
      "/comparar",
    ]);

    // Los 6 comandos reconocidos + flags seguros + rechazo de flags prohibidos (`--bare`, `--__proto__`)
    const cmdFlota = analizarComandoSlash("/flota --esfuerzo maximo --bare --__proto__=x Auditar el motor");
    expect(cmdFlota.detectado).toBe(true);
    if (cmdFlota.detectado) {
      expect(cmdFlota.comando).toBe("/flota");
      expect(cmdFlota.destinoEjecucion).toBe("flota-multi-casa");
      expect(cmdFlota.argumento).toBe("Auditar el motor");
      expect(cmdFlota.opciones["esfuerzo"]).toBe("maximo");
      expect(cmdFlota.opciones["bare"]).toBeUndefined();
      expect(Object.prototype.hasOwnProperty.call(cmdFlota.opciones, "__proto__")).toBe(false);
    }

    for (const cmd of COMANDOS_SLASH_UNIVERSALES) {
      const r = analizarComandoSlash(`${cmd} objetivo de prueba`);
      expect(r.detectado).toBe(true);
    }

    // Rutas de disco y comandos en mitad de frase NO se disparan como slash commands
    expect(analizarComandoSlash("/home/usuario/archivo.ts").detectado).toBe(false);
    expect(analizarComandoSlash("Explica cómo funciona /flota en Esme").detectado).toBe(false);
    const desconocido = analizarComandoSlash("/inexistente hola");
    expect(desconocido.detectado).toBe(false);
    if (!desconocido.detectado) expect(desconocido.esComandoDesconocido).toBe(true);

    // Escalado progresivo (cuando `modo` no fue fijado explícitamente en solo lectura):
    // 1. Pregunta normal permanece ligera (sin copia aislada)
    const planLigero = enrutarMensajeChatUniversal({
      mensaje: "¿Qué diferencia hay entre Wilson y media simple?",
      dominio: "codigo",
      disponibles: catalogoMultiCasa,
    });
    expect(planLigero.destino).toBe("chat-directo");
    expect(planLigero.escalado).toBe(false);
    expect(planLigero.politicaModo.soloLectura).toBe(true);

    // 2. Petición de editar código (sin modo bloqueado) escala automáticamente a tarea aislada verificada
    const planEscalaCodigo = enrutarMensajeChatUniversal({
      mensaje: "Implementa la validación de esquemas y crea tests unitarios para el parser.",
      dominio: "codigo",
      disponibles: catalogoMultiCasa,
    });
    expect(planEscalaCodigo.destino).toBe("tarea-aislada-dirigir");
    expect(planEscalaCodigo.escalado).toBe(true);
    expect(planEscalaCodigo.modoEfectivo).toBe("construir");
    expect(planEscalaCodigo.politicaModo.requiereCopiaAislada).toBe(true);

    // 3. Petición de panel interactivo (sin modo bloqueado) escala a artefacto versionado
    const planArtefacto = enrutarMensajeChatUniversal({
      mensaje: "Genera un panel interactivo con los resultados del mes.",
      dominio: "datos",
      disponibles: catalogoMultiCasa,
    });
    expect(planArtefacto.destino).toBe("artefacto-versionado");
    expect(planArtefacto.escalado).toBe(true);

    // Regresiones #124.2A/2B/2C: un modo explícito de solo lectura (`conversar`, `explorar`, `sombra`) JAMÁS se eleva ni despacha a escritura/red
    const bloqueado2A = enrutarMensajeChatUniversal({
      modo: "conversar",
      dominio: "codigo",
      mensaje: "implementa el módulo de pagos y modifica el archivo src/a.ts",
      disponibles: catalogoMultiCasa,
    });
    expect(bloqueado2A.modoEfectivo).toBe("conversar");
    expect(bloqueado2A.politicaModo.permitirEscritura).toBe(false);
    expect(bloqueado2A.destino).toBe("chat-directo");
    expect(bloqueado2A.escalado).toBe(false);
    expect(bloqueado2A.requiereCambioModo).toEqual({ modoSugerido: "construir", destinoSugerido: "tarea-aislada-dirigir" });

    const bloqueado2B = enrutarMensajeChatUniversal({
      modo: "conversar",
      dominio: "investigacion",
      mensaje: "investiga a fondo este tema",
      disponibles: catalogoMultiCasa,
    });
    expect(bloqueado2B.modoEfectivo).toBe("conversar");
    expect(bloqueado2B.politicaModo.permitirRed).toBe(false);
    expect(bloqueado2B.destino).toBe("chat-directo");
    expect(bloqueado2B.escalado).toBe(false);

    const bloqueado2C = enrutarMensajeChatUniversal({
      modo: "explorar",
      dominio: "codigo",
      mensaje: "/dirigir cambia todos los archivos",
      disponibles: catalogoMultiCasa,
    });
    expect(bloqueado2C.modoEfectivo).toBe("explorar");
    expect(bloqueado2C.politicaModo.soloLectura).toBe(true);
    expect(bloqueado2C.destino).toBe("chat-directo");
    expect(bloqueado2C.escalado).toBe(false);
    expect(bloqueado2C.requiereCambioModo).toEqual({ modoSugerido: "construir", destinoSugerido: "tarea-aislada-dirigir" });

    // `/comparar` enruta a arena multi-casa con esfuerzo máximo
    const planComparar = enrutarMensajeChatUniversal({
      mensaje: "/comparar Redacta el resumen ejecutivo en dos casas",
      disponibles: catalogoMultiCasa,
    });
    expect(planComparar.destino).toBe("arena-comparar");
    expect(planComparar.escalado).toBe(true);
    expect(planComparar.esfuerzo.esfuerzoEfectivo).toBe("maximo");

    // Sin permiso explícito de pago, jamás sugiere un modelo de pago aunque sea el único disponible
    const planSoloPago = enrutarMensajeChatUniversal({
      mensaje: "Hola",
      disponibles: [{ id: "openai/gpt-5-paid", precio: { entradaPorMillon: 5, salidaPorMillon: 15 } }],
      permitirDePago: false,
    });
    expect(planSoloPago.modeloSugerido).toBeNull();
  });
});
