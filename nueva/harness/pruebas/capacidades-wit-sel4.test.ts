import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  LIMITE_BYTES_WASM_LIGERO,
  MotorCapacidadesObjeto,
  auditarManifiestoComponenteWasi,
  extraerImportsDeBytesWasm,
  generarDefinicionWitDesdeCapacidades,
  generarParLlavesCapacidad,
  parsearContratoWitEstricto,
  verificarComponenteWasiFijado,
  type CapacidadObjeto,
} from "../src/capacidades-wit/index.js";
import { GuardiaSuministro } from "../src/remoto/guardia-suministro.js";

const TMP_DIR = "/tmp/esme-swarm-r9-wit";
const COPIA_DIR = path.join(TMP_DIR, "copia");
const SUB_DIR = path.join(COPIA_DIR, "sub");
const HERMANO_PREFIJO_DIR = path.join(TMP_DIR, "copia-2");
const FUERA_DIR = path.join(TMP_DIR, "externo");

// Cabecera mínima válida de WebAssembly Component Model (`\0asm` + versión 0x0d 0x00 0x01 0x00)
const WASM_COMPONENTE_MINIMO = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x0d, 0x00, 0x01, 0x00, 0x00, 0x01, 0x02, 0x03]);

beforeAll(() => {
  rmSync(TMP_DIR, { recursive: true, force: true });
  mkdirSync(SUB_DIR, { recursive: true });
  mkdirSync(HERMANO_PREFIJO_DIR, { recursive: true });
  mkdirSync(FUERA_DIR, { recursive: true });
  writeFileSync(path.join(SUB_DIR, "datos.txt"), "hola esme\n", "utf-8");
  writeFileSync(path.join(HERMANO_PREFIJO_DIR, "ajeno.txt"), "no tocar\n", "utf-8");
  writeFileSync(path.join(FUERA_DIR, "secreto.txt"), "fuera de copia\n", "utf-8");
  symlinkSync(path.join(FUERA_DIR, "secreto.txt"), path.join(SUB_DIR, "enlace-escape.txt"));
});

afterAll(() => {
  rmSync(TMP_DIR, { recursive: true, force: true });
});

describe("Motor de Seguridad por Capacidades sin Autoridad Ambiental (I05 — seL4 / Capsicum)", () => {
  it("impone cero autoridad ambiental, valida firmas Ed25519 y bloquea rutas sensibles, symlinks y SSRF", async () => {
    const llaves = generarParLlavesCapacidad("esme-root-k1");
    const ahora = Date.parse("2026-11-28T21:00:00Z");
    const motor = new MotorCapacidadesObjeto({ parLlaves: llaves, ahora: () => ahora });

    // 0 autoridad ambiental: sin token -> denegado
    const sinCap = await motor.autorizarOperacion(null, {
      tipo: "fs-lectura",
      ruta: path.join(SUB_DIR, "datos.txt"),
      operacion: "leer",
    });
    expect(sinCap.permitido).toBe(false);

    // Emisión raíz válida sobre copia aislada
    const capFs = motor.emitirCapacidadRaiz({
      titular: "subagente-a",
      recurso: { tipo: "fs-lectura", rutaBase: COPIA_DIR, operaciones: ["leer", "listar"] },
      ttlMs: 60_000,
    });

    // Lectura legítima dentro de subruta permitida
    const okLectura = await motor.autorizarOperacion(capFs, {
      tipo: "fs-lectura",
      ruta: path.join(SUB_DIR, "datos.txt"),
      operacion: "leer",
    });
    expect(okLectura.permitido).toBe(true);

    // Symlink que escapa de la copia bloqueado fail-closed
    const symlinkEscape = await motor.autorizarOperacion(capFs, {
      tipo: "fs-lectura",
      ruta: path.join(SUB_DIR, "enlace-escape.txt"),
      operacion: "leer",
    });
    expect(symlinkEscape.permitido).toBe(false);

    // Ataque de prefijo parcial (`/tmp/.../copia-2` NO está dentro de `/tmp/.../copia`)
    const prefijoFalso = await motor.autorizarOperacion(capFs, {
      tipo: "fs-lectura",
      ruta: path.join(HERMANO_PREFIJO_DIR, "ajeno.txt"),
      operacion: "leer",
    });
    expect(prefijoFalso.permitido).toBe(false);

    // Falsificación de firma Ed25519 (alterar 1 campo o usar otra llave)
    const falsificada: CapacidadObjeto = {
      ...capFs,
      titular: "atacante",
    };
    expect(motor.verificarCapacidad(falsificada).valida).toBe(false);
    const resFalsa = await motor.autorizarOperacion(falsificada, {
      tipo: "fs-lectura",
      ruta: path.join(SUB_DIR, "datos.txt"),
      operacion: "leer",
    });
    expect(resFalsa.permitido).toBe(false);

    // Firma emitida por otro par de llaves no confiable
    const llavesIntrusas = generarParLlavesCapacidad("esme-root-k1");
    const motorIntruso = new MotorCapacidadesObjeto({ parLlaves: llavesIntrusas, ahora: () => ahora });
    const capIntrusa = motorIntruso.emitirCapacidadRaiz({
      titular: "intruso",
      recurso: { tipo: "fs-lectura", rutaBase: COPIA_DIR, operaciones: ["leer"] },
      ttlMs: 60_000,
    });
    expect(motor.verificarCapacidad(capIntrusa).valida).toBe(false);

    // Bloqueo duro al emitir rutas prohibidas (/, ~/.ssh, .env, mente_v2, traversal) y SSRF HTTP
    for (const rutaMala of [
      "/",
      "/etc/passwd",
      "/tmp",
      `${COPIA_DIR}/../externo`,
      path.join(COPIA_DIR, ".env"),
      path.join(COPIA_DIR, ".ssh", "id_ed25519"),
      path.join(COPIA_DIR, "mente_v2", "db.sqlite"),
    ]) {
      expect(() =>
        motor.emitirCapacidadRaiz({
          titular: "bad",
          recurso: { tipo: "fs-lectura", rutaBase: rutaMala, operaciones: ["leer"] },
          ttlMs: 30_000,
        }),
      ).toThrow();
    }

    for (const domMalo of ["*", "*.ejemplo.org", "localhost", "127.0.0.1", "169.254.169.254", "intranet.corp"]) {
      expect(() =>
        motor.emitirCapacidadRaiz({
          titular: "bad-net",
          recurso: { tipo: "http-dominio", dominios: [domMalo], metodos: ["GET"], puertos: [443] },
          ttlMs: 30_000,
        }),
      ).toThrow();
    }
  });

  it("impone atenuación estrictamente monótona al delegar (bloquea escalada de ruta, dominio, operación y TTL)", async () => {
    const llaves = generarParLlavesCapacidad("esme-mon-k1");
    const ahora = Date.parse("2026-11-28T21:00:00Z");
    const motor = new MotorCapacidadesObjeto({ parLlaves: llaves, ahora: () => ahora });

    const capFsPadre = motor.emitirCapacidadRaiz({
      titular: "padre-fs",
      recurso: { tipo: "fs-lectura", rutaBase: COPIA_DIR, operaciones: ["leer", "listar"] },
      ttlMs: 120_000,
      maxDelegaciones: 3,
    });

    const expValida = new Date(ahora + 60_000).toISOString();
    const expMayorQuePadre = new Date(ahora + 180_000).toISOString();

    // Delegación atenuada legítima
    const capHija = motor.delegarCapacidadAtenuada(capFsPadre, {
      titular: "hijo-fs",
      recurso: { tipo: "fs-lectura", rutaBase: SUB_DIR, operaciones: ["leer"] },
      expiraEn: expValida,
    });
    expect(capHija.profundidad).toBe(1);
    expect(capHija.padreId).toBe(capFsPadre.id);

    // 1. Escalada de ruta (escape a padre o hermano `copia-2`)
    expect(() =>
      motor.delegarCapacidadAtenuada(capHija, {
        titular: "nieto-escape",
        recurso: { tipo: "fs-lectura", rutaBase: COPIA_DIR, operaciones: ["leer"] },
        expiraEn: expValida,
      }),
    ).toThrow(/escapa/i);

    expect(() =>
      motor.delegarCapacidadAtenuada(capFsPadre, {
        titular: "hijo-prefijo",
        recurso: { tipo: "fs-lectura", rutaBase: HERMANO_PREFIJO_DIR, operaciones: ["leer"] },
        expiraEn: expValida,
      }),
    ).toThrow(/escapa/i);

    // 2. Escalada de operación o tipo de recurso
    expect(() =>
      motor.delegarCapacidadAtenuada(capHija, {
        titular: "nieto-op",
        recurso: { tipo: "fs-lectura", rutaBase: SUB_DIR, operaciones: ["leer", "listar"] },
        expiraEn: expValida,
      }),
    ).toThrow(/no concedida/i);

    expect(() =>
      motor.delegarCapacidadAtenuada(capFsPadre, {
        titular: "hijo-write",
        recurso: { tipo: "fs-escritura-copia", rutaBase: SUB_DIR, operaciones: ["escribir"] },
        expiraEn: expValida,
      }),
    ).toThrow(/cambiar tipo/i);

    // 3. Escalada de TTL (expiraEn > padre.expiraEn)
    expect(() =>
      motor.delegarCapacidadAtenuada(capFsPadre, {
        titular: "hijo-ttl",
        recurso: { tipo: "fs-lectura", rutaBase: SUB_DIR, operaciones: ["leer"] },
        expiraEn: expMayorQuePadre,
      }),
    ).toThrow(/escalada temporal/i);

    // 4. Escalada de dominio/método HTTP
    const capHttpPadre = motor.emitirCapacidadRaiz({
      titular: "padre-http",
      recurso: { tipo: "http-dominio", dominios: ["docs.ejemplo.org"], metodos: ["GET"], puertos: [443] },
      ttlMs: 120_000,
    });

    // Subdominio estricto SÍ es atenuación válida
    const capHttpHija = motor.delegarCapacidadAtenuada(capHttpPadre, {
      titular: "hijo-http",
      recurso: { tipo: "http-dominio", dominios: ["api.docs.ejemplo.org"], metodos: ["GET"], puertos: [443] },
      expiraEn: expValida,
    });
    expect(
      (
        await motor.autorizarOperacion(capHttpHija, {
          tipo: "http-dominio",
          url: "https://api.docs.ejemplo.org/v1/info",
          metodo: "GET",
        })
      ).permitido,
    ).toBe(true);

    // Ampliar a dominio raíz `ejemplo.org` o dominio distinto o método POST -> bloqueado
    expect(() =>
      motor.delegarCapacidadAtenuada(capHttpPadre, {
        titular: "bad-dom-raiz",
        recurso: { tipo: "http-dominio", dominios: ["ejemplo.org"], metodos: ["GET"], puertos: [443] },
        expiraEn: expValida,
      }),
    ).toThrow(/amplía/i);

    expect(() =>
      motor.delegarCapacidadAtenuada(capHttpPadre, {
        titular: "bad-metodo",
        recurso: { tipo: "http-dominio", dominios: ["docs.ejemplo.org"], metodos: ["POST"], puertos: [443] },
        expiraEn: expValida,
      }),
    ).toThrow(/no concedido/i);
  });

  it("ejecuta revocación en cascada instantánea en 3 niveles (abuelo -> padre -> nieto)", async () => {
    const llaves = generarParLlavesCapacidad("esme-rev-k1");
    const ahora = Date.parse("2026-11-28T21:00:00Z");
    const motor = new MotorCapacidadesObjeto({ parLlaves: llaves, ahora: () => ahora });

    const abuelo = motor.emitirCapacidadRaiz({
      id: "cap-abuelo",
      titular: "abuelo",
      recurso: { tipo: "fs-lectura", rutaBase: COPIA_DIR, operaciones: ["leer", "listar"] },
      ttlMs: 300_000,
      maxDelegaciones: 4,
    });
    const padre = motor.delegarCapacidadAtenuada(abuelo, {
      id: "cap-padre",
      titular: "padre",
      recurso: { tipo: "fs-lectura", rutaBase: SUB_DIR, operaciones: ["leer", "listar"] },
      expiraEn: new Date(ahora + 200_000).toISOString(),
    });
    const nieto = motor.delegarCapacidadAtenuada(padre, {
      id: "cap-nieto",
      titular: "nieto",
      recurso: { tipo: "fs-lectura", rutaBase: SUB_DIR, operaciones: ["leer"] },
      expiraEn: new Date(ahora + 100_000).toISOString(),
    });

    // Antes de revocar, el nieto puede leer
    expect(
      (await motor.autorizarOperacion(nieto, { tipo: "fs-lectura", ruta: path.join(SUB_DIR, "datos.txt"), operacion: "leer" }))
        .permitido,
    ).toBe(true);

    // Revocar abuelo invalida en cascada abuelo, padre y nieto
    const resRev = motor.revocarCapacidadEnCascada(abuelo.id, "compromiso en coordinador");
    expect(resRev.totalRevocadas).toBe(3);
    expect(resRev.revocadas).toContain("cap-abuelo");
    expect(resRev.revocadas).toContain("cap-padre");
    expect(resRev.revocadas).toContain("cap-nieto");

    const resNietoPost = await motor.autorizarOperacion(nieto, {
      tipo: "fs-lectura",
      ruta: path.join(SUB_DIR, "datos.txt"),
      operacion: "leer",
    });
    expect(resNietoPost.permitido).toBe(false);
    expect(resNietoPost.revocadaPor).toBe("cap-abuelo");

    // Imposible delegar desde nodo revocado
    expect(() =>
      motor.delegarCapacidadAtenuada(padre, {
        titular: "bisnieto",
        recurso: { tipo: "fs-lectura", rutaBase: SUB_DIR, operaciones: ["leer"] },
        expiraEn: new Date(ahora + 50_000).toISOString(),
      }),
    ).toThrow(/revocada/i);
  });
});

describe("Contratos WASI Component Model (WIT) y Auditoría de Componentes (I10)", () => {
  it("genera WIT canónico desde capacidades activas, fija en GuardiaSuministro y bloquea rug-pull", async () => {
    const llaves = generarParLlavesCapacidad("esme-wit-k1");
    const ahora = Date.parse("2026-11-28T21:00:00Z");
    const motor = new MotorCapacidadesObjeto({ parLlaves: llaves, ahora: () => ahora });
    const guardia = new GuardiaSuministro();

    const capFs = motor.emitirCapacidadRaiz({
      titular: "comp-csv",
      recurso: { tipo: "fs-lectura", rutaBase: SUB_DIR, operaciones: ["leer"] },
      ttlMs: 120_000,
    });
    const capReloj = motor.emitirCapacidadRaiz({
      titular: "comp-csv",
      recurso: { tipo: "reloj-monotono", operaciones: ["ahora-monotono"] },
      ttlMs: 120_000,
    });

    const gen = generarDefinicionWitDesdeCapacidades({
      nombrePaquete: "validador-csv",
      version: "1.0.0",
      capacidades: [capFs, capReloj],
      motorCapacidades: motor,
    });
    expect(gen.wit).toContain("import esme:capacidad/fs-lectura@0.2.0;");
    expect(gen.wit).toContain("import wasi:clocks/monotonic-clock@0.2.0;");
    expect(gen.wit).not.toContain("wasi:sockets");
    expect(gen.wit).not.toContain("wasi:cli/environment");

    const manifiesto = {
      id: "validador-csv",
      version: "1.0.0",
      perfil: "ligero" as const,
      wit: gen.wit,
      tamanoBytesDeclarado: WASM_COMPONENTE_MINIMO.byteLength,
      bytesWasm: WASM_COMPONENTE_MINIMO,
      capacidadesDeclaradas: [capFs, capReloj],
      importsBinarioDeclarados: gen.importsAutorizados,
    };

    const aud = await auditarManifiestoComponenteWasi(manifiesto, {
      motorCapacidades: motor,
      guardiaSuministro: guardia,
      fijarEnGuardia: true,
    });
    expect(aud.aprobado).toBe(true);
    expect(aud.pinGuardiaSha256).toMatch(/^[0-9a-f]{64}$/);

    // Verificación intacta pasa
    const verOk = await verificarComponenteWasiFijado(manifiesto, {
      motorCapacidades: motor,
      guardiaSuministro: guardia,
    });
    expect(verOk.aprobado).toBe(true);

    // Rug-pull: mutar 1 byte del binario WASM tras fijarlo en GuardiaSuministro -> bloqueado
    const wasmMutado = new Uint8Array(WASM_COMPONENTE_MINIMO);
    wasmMutado[wasmMutado.length - 1] = 0xff;
    const verRugPull = await verificarComponenteWasiFijado(
      { ...manifiesto, bytesWasm: wasmMutado },
      { motorCapacidades: motor, guardiaSuministro: guardia },
    );
    expect(verRugPull.aprobado).toBe(false);
    expect(verRugPull.hallazgos.some((h) => h.codigo === "rug-pull-guardia-suministro")).toBe(true);
  });

  it("rechaza fail-closed imports WASI prohibidos (sockets/env/preopens), contrabando include, tamaño >512 KiB y falta de capacidad", async () => {
    const llaves = generarParLlavesCapacidad("esme-wit-k2");
    const ahora = Date.parse("2026-11-28T21:00:00Z");
    const motor = new MotorCapacidadesObjeto({ parLlaves: llaves, ahora: () => ahora });

    const capFs = motor.emitirCapacidadRaiz({
      titular: "plugin-mal",
      recurso: { tipo: "fs-lectura", rutaBase: SUB_DIR, operaciones: ["leer"] },
      ttlMs: 120_000,
    });

    const witsMaliciosos = [
      `package esme:mal@1.0.0;\nworld h {\n  import wasi:sockets/ip-name-lookup@0.2.0;\n  export ejecutar: func(entrada-json: string) -> result<string, string>;\n}`,
      `package esme:mal@1.0.0;\nworld h {\n  import env: wasi:cli/environment@0.2.0;\n  export ejecutar: func(entrada-json: string) -> result<string, string>;\n}`,
      `package esme:mal@1.0.0;\nworld h {\n  import wasi:filesystem/preopens@0.2.0;\n  export ejecutar: func(entrada-json: string) -> result<string, string>;\n}`,
      `package esme:mal@1.0.0;\nworld h {\n  include wasi:cli/command@0.2.0;\n  export ejecutar: func(entrada-json: string) -> result<string, string>;\n}`,
      `package esme:mal@1.0.0;\nworld h {\n  import esme:capacidad/http-acotado@0.2.0;\n  export ejecutar: func(entrada-json: string) -> result<string, string>;\n}`,
    ];

    for (const witMalo of witsMaliciosos) {
      const res = await auditarManifiestoComponenteWasi(
        {
          id: "plugin-mal",
          version: "1.0.0",
          perfil: "ligero",
          wit: witMalo,
          tamanoBytesDeclarado: WASM_COMPONENTE_MINIMO.byteLength,
          bytesWasm: WASM_COMPONENTE_MINIMO,
          capacidadesDeclaradas: [capFs],
        },
        { motorCapacidades: motor },
      );
      expect(res.aprobado, `debió rechazar:\n${witMalo}`).toBe(false);
    }

    // Binario declara import oculto que no aparece en el WIT
    const witLimpio = generarDefinicionWitDesdeCapacidades({
      nombrePaquete: "limpio",
      version: "1.0.0",
      capacidades: [capFs],
      motorCapacidades: motor,
    }).wit;
    const resOculto = await auditarManifiestoComponenteWasi(
      {
        id: "oculto",
        version: "1.0.0",
        perfil: "ligero",
        wit: witLimpio,
        tamanoBytesDeclarado: WASM_COMPONENTE_MINIMO.byteLength,
        bytesWasm: WASM_COMPONENTE_MINIMO,
        capacidadesDeclaradas: [capFs],
        importsBinarioDeclarados: ["esme:capacidad/fs-lectura@0.2.0", "wasi:sockets/tcp@0.2.0"],
      },
      { motorCapacidades: motor },
    );
    expect(resOculto.aprobado).toBe(false);
    expect(resOculto.hallazgos.some((h) => h.codigo === "import-binario-no-declarado-en-wit")).toBe(true);

    // Exceso de presupuesto >512 KiB en perfil ligero y cabecera WASM falsa
    const resGrande = await auditarManifiestoComponenteWasi(
      {
        id: "grande",
        version: "1.0.0",
        perfil: "ligero",
        wit: witLimpio,
        tamanoBytesDeclarado: LIMITE_BYTES_WASM_LIGERO + 1,
        capacidadesDeclaradas: [capFs],
      },
      { motorCapacidades: motor },
    );
    expect(resGrande.aprobado).toBe(false);
    expect(resGrande.hallazgos.some((h) => h.codigo === "presupuesto-tamano-excedido")).toBe(true);

    // Comentario de bloque sin cerrar en WIT -> fallo cerrado
    const parsedBad = parsearContratoWitEstricto("package esme:a@1.0.0; /* sin cerrar world x {}");
    expect(parsedBad.valido).toBe(false);

    // Cabecera WASM falsa, tamaño NaN, perfil desconocido y prototype-pollution directo en manifiesto -> fail-closed
    const resFakeMagic = await auditarManifiestoComponenteWasi(
      {
        id: "fake-magic",
        version: "1.0.0",
        perfil: "ligero",
        wit: witLimpio,
        tamanoBytesDeclarado: 12,
        bytesWasm: new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0, 0, 0, 0, 0, 0, 0, 0]),
        capacidadesDeclaradas: [capFs],
      },
      { motorCapacidades: motor },
    );
    expect(resFakeMagic.aprobado).toBe(false);
    expect(resFakeMagic.hallazgos.some((h) => h.codigo === "cabecera-wasm-invalida")).toBe(true);

    const resProto = await auditarManifiestoComponenteWasi(
      Object.defineProperty(
        {
          id: "proto-man",
          version: "1.0.0",
          perfil: "ligero" as const,
          wit: witLimpio,
          tamanoBytesDeclarado: WASM_COMPONENTE_MINIMO.byteLength,
          bytesWasm: WASM_COMPONENTE_MINIMO,
          capacidadesDeclaradas: [capFs],
        },
        "constructor",
        { value: "polluted", enumerable: false },
      ),
      { motorCapacidades: motor },
    );
    expect(resProto.aprobado).toBe(false);

    const resNullFijado = await verificarComponenteWasiFijado(null as unknown as never, {
      motorCapacidades: motor,
      guardiaSuministro: new GuardiaSuministro(),
    });
    expect(resNullFijado.aprobado).toBe(false);
  });

  it("regresiones Red-Team #193: import smuggling en bytesWasm, pin ligado a capacidades, fijarEnGuardia sin evidencia binaria, credenciales cloud, DNS rebinding y endurecimiento MotorCapacidadesObjeto", async () => {
    const llaves = generarParLlavesCapacidad("esme-rt193-k1");
    const llavesOtras = generarParLlavesCapacidad("esme-rt193-k2");
    const ahora = Date.parse("2026-11-28T21:30:00Z");
    const home = os.homedir();

    // #193-6a: Constructor rechaza clavePublicaPem que no corresponde criptográficamente a clavePrivadaPem
    expect(
      () =>
        new MotorCapacidadesObjeto({
          parLlaves: {
            keyId: "esme-rt193-mismatch",
            clavePrivadaPem: llaves.clavePrivadaPem,
            clavePublicaPem: llavesOtras.clavePublicaPem,
          },
          ahora: () => ahora,
        }),
    ).toThrow(/corresponde/i);

    const motor = new MotorCapacidadesObjeto({ parLlaves: llaves, ahora: () => ahora });

    // #193-4: Credenciales cloud/contenedores/paquetes bloqueadas en validarRutaCapacidadPosix (en cualquier segmento)
    for (const rutaCloud of [
      path.join(home, ".kube", "config"),
      path.join(home, ".docker", "config.json"),
      path.join(home, ".config", "gcloud", "application_default_credentials.json"),
      path.join(home, ".azure", "accessTokens.json"),
      path.join(COPIA_DIR, ".npmrc"),
      path.join(COPIA_DIR, ".netrc"),
      path.join(COPIA_DIR, ".pypirc"),
      path.join(COPIA_DIR, ".git-credentials"),
      `${COPIA_DIR}/\uFF0E\uFF0E/externo`,
    ]) {
      expect(() =>
        motor.emitirCapacidadRaiz({
          titular: "cloud-bad",
          recurso: { tipo: "fs-lectura", rutaBase: rutaCloud, operaciones: ["leer"] },
          ttlMs: 30_000,
        }),
      ).toThrow();
    }

    // #193-5: Dominios wildcard de DNS rebinding bloqueados en validarDominioCapacidad
    for (const domRebind of [
      "127.0.0.1.nip.io",
      "nip.io",
      "10.0.0.1.sslip.io",
      "127.0.0.1.xip.io",
      "app.localtest.me",
      "api.lvh.me",
      "svc.vcap.me",
      "edge.traefik.me",
    ]) {
      expect(() =>
        motor.emitirCapacidadRaiz({
          titular: "rebind-bad",
          recurso: { tipo: "http-dominio", dominios: [domRebind], metodos: ["GET"], puertos: [443] },
          ttlMs: 30_000,
        }),
      ).toThrow(/rebinding|anti-ssrf/i);
    }

    // #193-6b: verificarCapacidad rechaza claves desconocidas no firmadas en CapacidadObjeto y en recurso (alcance)
    const capBase = motor.emitirCapacidadRaiz({
      titular: "comp-rt",
      recurso: { tipo: "fs-lectura", rutaBase: SUB_DIR, operaciones: ["leer"] },
      ttlMs: 120_000,
      maxDelegaciones: 1,
    });
    expect(motor.verificarCapacidad({ ...capBase, adminBypass: true } as unknown as CapacidadObjeto).valida).toBe(false);
    expect(
      motor.verificarCapacidad({
        ...capBase,
        recurso: { ...capBase.recurso, extraScope: true },
      } as unknown as CapacidadObjeto).valida,
    ).toBe(false);
    const conNoEnumerable = Object.defineProperty({ ...capBase }, "oculto", { value: true, enumerable: false });
    expect(motor.verificarCapacidad(conNoEnumerable as unknown as CapacidadObjeto).valida).toBe(false);

    // #193-6c: delegarCapacidadAtenuada NO hace clamp silencioso cuando se intenta escalar delegable/maxDelegacionesRestantes
    const expHijo = new Date(ahora + 60_000).toISOString();
    expect(() =>
      motor.delegarCapacidadAtenuada(capBase, {
        titular: "hijo-escalada-1",
        recurso: { tipo: "fs-lectura", rutaBase: SUB_DIR, operaciones: ["leer"] },
        delegable: true,
        maxDelegacionesRestantes: 5,
        expiraEn: expHijo,
      }),
    ).toThrow(/escalada de delegaciones/i);
    expect(() =>
      motor.delegarCapacidadAtenuada(capBase, {
        titular: "hijo-escalada-2",
        recurso: { tipo: "fs-lectura", rutaBase: SUB_DIR, operaciones: ["leer"] },
        delegable: true,
        expiraEn: expHijo,
      }),
    ).toThrow(/escalada de delegaciones/i);
    expect(() =>
      motor.delegarCapacidadAtenuada(capBase, {
        titular: "hijo-escalada-3",
        recurso: { tipo: "fs-lectura", rutaBase: SUB_DIR, operaciones: ["leer"] },
        maxDelegacionesRestantes: 1,
        expiraEn: expHijo,
      }),
    ).toThrow(/escalada de delegaciones/i);
    // Delegación legítima omitiendo campos sí crea hoja no delegable (maxDelegacionesRestantes = 0)
    const hojaOk = motor.delegarCapacidadAtenuada(capBase, {
      titular: "hijo-hoja",
      recurso: { tipo: "fs-lectura", rutaBase: SUB_DIR, operaciones: ["leer"] },
      expiraEn: expHijo,
    });
    expect(hojaOk.delegable).toBe(false);
    expect(hojaOk.maxDelegacionesRestantes).toBe(0);

    // #193-1: Import smuggling en bytesWasm SIN importsBinarioDeclarados (Component Model + Core WASM sección 2)
    const witLimpio = generarDefinicionWitDesdeCapacidades({
      nombrePaquete: "smuggle-test",
      version: "1.0.0",
      capacidades: [capBase],
      motorCapacidades: motor,
    }).wit;

    const wasmSmuggledRaw = Buffer.concat([
      Buffer.from(WASM_COMPONENTE_MINIMO),
      Buffer.from("\0wasi:sockets/tcp\0wasi:cli/environment\0", "utf-8"),
    ]);
    const resSmuggle = await auditarManifiestoComponenteWasi(
      {
        id: "smuggle-raw",
        version: "1.0.0",
        perfil: "ligero",
        wit: witLimpio,
        tamanoBytesDeclarado: wasmSmuggledRaw.byteLength,
        bytesWasm: wasmSmuggledRaw,
        capacidadesDeclaradas: [capBase],
      },
      { motorCapacidades: motor },
    );
    expect(resSmuggle.aprobado).toBe(false);
    expect(resSmuggle.importsDetectados).toContain("wasi:sockets/tcp");
    expect(resSmuggle.importsDetectados).toContain("wasi:cli/environment");
    expect(resSmuggle.hallazgos.some((h) => h.codigo === "import-oculto-en-binario-wasm")).toBe(true);
    expect(resSmuggle.hallazgos.some((h) => h.codigo === "wasi-sockets-arbitrarios")).toBe(true);
    expect(resSmuggle.hallazgos.some((h) => h.codigo === "wasi-cli-environment")).toBe(true);

    // Binario Core WASM real con sección 2 (Import Section) importando ("env", "proc_exit")
    const coreImportSection = new Uint8Array([
      0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, // Core WASM magic + v1
      0x02, 0x11, // Section 2 (Import), length 17
      0x01, // 1 import
      0x03, 0x65, 0x6e, 0x76, // module "env"
      0x09, 0x70, 0x72, 0x6f, 0x63, 0x5f, 0x65, 0x78, 0x69, 0x74, // field "proc_exit"
      0x00, 0x00, // kind=func, typeidx=0
    ]);
    expect(extraerImportsDeBytesWasm(coreImportSection)).toContain("env");
    expect(extraerImportsDeBytesWasm(coreImportSection)).toContain("proc_exit");
    const resCoreSmuggle = await auditarManifiestoComponenteWasi(
      {
        id: "smuggle-core",
        version: "1.0.0",
        perfil: "ligero",
        wit: witLimpio,
        tamanoBytesDeclarado: coreImportSection.byteLength,
        bytesWasm: coreImportSection,
        capacidadesDeclaradas: [capBase],
      },
      { motorCapacidades: motor },
    );
    expect(resCoreSmuggle.aprobado).toBe(false);
    expect(resCoreSmuggle.hallazgos.some((h) => h.codigo === "wasi-host-ambiental-prohibido")).toBe(true);

    // #193-3: fijarEnGuardia: true falla cerrado sin bytesWasm ni sha256WasmDeclarado
    const guardia = new GuardiaSuministro();
    const resSinEvidencia = await auditarManifiestoComponenteWasi(
      {
        id: "sin-wasm",
        version: "1.0.0",
        perfil: "ligero",
        wit: witLimpio,
        tamanoBytesDeclarado: 64,
        capacidadesDeclaradas: [capBase],
      },
      { motorCapacidades: motor, guardiaSuministro: guardia, fijarEnGuardia: true },
    );
    expect(resSinEvidencia.aprobado).toBe(false);
    expect(resSinEvidencia.pinGuardiaSha256).toBeUndefined();
    expect(resSinEvidencia.hallazgos.some((h) => h.codigo === "evidencia-binaria-ausente-para-fijacion")).toBe(true);

    // Con sha256WasmDeclarado válido (sin bytesWasm) sí permite fijar
    const shaValido = createHash("sha256").update(WASM_COMPONENTE_MINIMO).digest("hex");
    const resConSha = await auditarManifiestoComponenteWasi(
      {
        id: "con-sha",
        version: "1.0.0",
        perfil: "ligero",
        wit: witLimpio,
        tamanoBytesDeclarado: WASM_COMPONENTE_MINIMO.byteLength,
        sha256WasmDeclarado: shaValido,
        capacidadesDeclaradas: [capBase],
      },
      { motorCapacidades: motor, guardiaSuministro: guardia, fijarEnGuardia: true },
    );
    expect(resConSha.aprobado).toBe(true);
    expect(resConSha.pinGuardiaSha256).toMatch(/^[0-9a-f]{64}$/);

    // #193-2: Pin de GuardiaSuministro ligado a las capacidades: sustituir por capacidad más amplia rompe el pin
    const manifiestoFijado = {
      id: "pin-caps",
      version: "1.0.0",
      perfil: "ligero" as const,
      wit: witLimpio,
      tamanoBytesDeclarado: WASM_COMPONENTE_MINIMO.byteLength,
      bytesWasm: WASM_COMPONENTE_MINIMO,
      capacidadesDeclaradas: [capBase],
    };
    const audFijado = await auditarManifiestoComponenteWasi(manifiestoFijado, {
      motorCapacidades: motor,
      guardiaSuministro: guardia,
      fijarEnGuardia: true,
    });
    expect(audFijado.aprobado).toBe(true);

    const capEscalada = motor.emitirCapacidadRaiz({
      titular: "comp-rt",
      recurso: { tipo: "fs-lectura", rutaBase: COPIA_DIR, operaciones: ["leer", "listar", "stat"] },
      ttlMs: 120_000,
    });
    const verEscalada = await verificarComponenteWasiFijado(
      { ...manifiestoFijado, capacidadesDeclaradas: [capEscalada] },
      { motorCapacidades: motor, guardiaSuministro: guardia },
    );
    expect(verEscalada.aprobado).toBe(false);
    expect(verEscalada.hallazgos.some((h) => h.codigo === "rug-pull-guardia-suministro")).toBe(true);
  });
});

describe("Trazabilidad de licencias Rondas 8 y 9 en CREDITOS.md", () => {
  it("documenta Loro, Automerge, WASI/Wasmtime, seL4/Capsicum, VOPR, DO-178C, SHY, Tauri v2, xtool y subprocesos externos sin enlazado", () => {
    const creditos = readFileSync(path.resolve("CREDITOS.md"), "utf-8");
    for (const requerido of [
      "loro-dev/loro",
      "automerge/automerge",
      "bytecodealliance/wasmtime",
      "seL4",
      "Capsicum",
      "tigerbeetle/tigerbeetle",
      "DO-178C",
      "Synaptic Homeostasis Hypothesis",
      "Active Inference",
      "tauri-apps/tauri",
      "xtool-org/xtool",
      "kicad-cli",
      "FreeCAD",
      "Blender",
      "ffmpeg",
    ]) {
      expect(creditos).toContain(requerido);
    }
  });
});
