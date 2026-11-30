import { generateKeyPairSync, randomBytes } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { crearOrganismoEsme } from "../src/organismo/organismo-unificado.js";
import { crearApiEstudioVivo } from "../src/servidor/api-estudio-vivo.js";
import {
  CLAVES_FIJADAS_TIENDA_V3,
  HUELLAS_REVOCADAS_TIENDA_V3,
  VERSION_REGISTRO_TIENDA_V3,
  cargarRegistroOficialTienda,
  clavePublicaHexAPem,
  firmarActivoTienda,
  firmarArchivoConsolidadoTienda,
  huellaClavePublicaEd25519,
  pemAClavePublicaHex,
  verificarActivoTienda,
  verificarPaqueteTgzTienda,
  type ActivoTiendaV3,
} from "../src/tienda/registro-oficial.js";
import {
  ErrorCheckpointEspacio,
  GestorCheckpointsEspacio,
  VERSION_SALUD_ESPACIO_V3,
  crearGestorCheckpointsEspacio,
  diagnosticarSaludEspacio,
} from "../src/servidor/checkpoints-espacio.js";

const temporales: string[] = [];

function crearTmp(prefijo: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefijo));
  temporales.push(dir);
  return dir;
}

afterEach(() => {
  while (temporales.length > 0) {
    const dir = temporales.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

const DIR_TIENDA_OFICIAL = path.resolve(process.cwd(), "datos/tienda-oficial");

describe("Ronda 18 — Registro Oficial Ed25519 (9/9 artefactos firmados + 90 activos + 3 .tgz)", () => {
  it("fija exactamente 4 claves públicas Ed25519 oficiales con conversión PEM <-> hex de 64 chars", () => {
    expect(CLAVES_FIJADAS_TIENDA_V3).toHaveLength(4);
    const huellas = CLAVES_FIJADAS_TIENDA_V3.map((k) => k.huella);
    expect(huellas).toEqual([
      "62304bfd9e441c73",
      "d9978d32d1e71df0",
      "adaaf79999a7296f",
      "76b0d2152bf7c3d9",
    ]);
    for (const k of CLAVES_FIJADAS_TIENDA_V3) {
      expect(k.clavePublicaHex).toMatch(/^[0-9a-f]{64}$/);
      expect(huellaClavePublicaEd25519(clavePublicaHexAPem(k.clavePublicaHex))).toBe(k.huella);
      expect(HUELLAS_REVOCADAS_TIENDA_V3.has(k.huella)).toBe(false);
    }
  });

  it("verifica matemáticamente 9/9 archivos firmados reales (6 JSON + 3 .tgz) y expone 90 activos + 14 deseos", async () => {
    const registro = await cargarRegistroOficialTienda();

    expect(registro.version).toBe(VERSION_REGISTRO_TIENDA_V3);
    expect(registro.firmaEd25519Valida).toBe(true);
    expect(registro.erroresVerificacion).toEqual([]);
    expect(registro.clavesFijadas).toHaveLength(4);

    // Conteos exactos: 15 Pieles ADN + 3 Módulos Núcleo + 55 Skills + 6 Agentes CLI + 11 Recursos = 90
    expect(registro.totalActivos).toBe(90);
    expect(registro.activos).toHaveLength(90);
    expect(registro.pieles).toHaveLength(15);
    expect(registro.modulos).toHaveLength(3);
    expect(registro.skills).toHaveLength(55);
    expect(registro.agentes).toHaveLength(6);
    expect(registro.recursos).toHaveLength(11);
    expect(registro.deseos).toHaveLength(14);
    expect(registro.conteoPorCategoria).toEqual({
      pieles: 15,
      modulos: 3,
      skills: 55,
      agentes: 6,
      recursos: 11,
    });

    // Los 6 documentos JSON firmados deben verificar al 100 %
    expect(registro.verificacionDocumentos).toHaveLength(6);
    expect(registro.verificacionDocumentos.map((d) => d.archivo)).toEqual([
      "index.json",
      "catalogo.json",
      "veredictos-modulos.json",
      "veredictos-skills.json",
      "recursos.json",
      "deseos.json",
    ]);
    for (const doc of registro.verificacionDocumentos) {
      expect(doc.ok).toBe(true);
      expect(doc.hashValido).toBe(true);
      expect(doc.firmaValida).toBe(true);
    }

    // Los 3 paquetes binarios .tgz deben verificar matemáticamente (bytes + SHA-256 + Ed25519)
    expect(registro.verificacionPaquetesTgz).toHaveLength(3);
    for (const pkg of registro.verificacionPaquetesTgz) {
      expect(pkg.ok).toBe(true);
      expect(pkg.bytesValidos).toBe(true);
      expect(pkg.hashValido).toBe(true);
      expect(pkg.firmaValida).toBe(true);
      expect(pkg.firmante).toBe("76b0d2152bf7c3d9");
    }

    // Benchmarks reales en módulos núcleo (troceo-pro: recall 25 % -> 100 %)
    const troceo = registro.modulos.find((m) => m.id === "esme.nucleo.troceo-pro");
    expect(troceo).toBeDefined();
    expect(troceo?.bench?.recallBase).toBe(0.25);
    expect(troceo?.bench?.recallCon).toBe(1);
    expect(troceo?.permisosRequeridos).toContain("mind:write");

    // Pieles con colores noche/día reales
    for (const piel of registro.pieles) {
      expect(piel.coloresNoche?.fondo).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(piel.coloresDia?.fondo).toMatch(/^#[0-9a-fA-F]{6}$/);
    }
  });

  it("falla en modo fail-closed si se altera 1 bit en un .tgz, catalogo.json o deseos.json", async () => {
    const copiaDir = path.join(crearTmp("esme-tienda-tamper-"), "tienda-oficial");
    cpSync(DIR_TIENDA_OFICIAL, copiaDir, { recursive: true });

    // Caso 1: manipular 1 byte de un .tgz real
    const rutaTgz = path.join(copiaDir, "paquetes", "esme-nucleo-troceo-pro-0.1.0.tgz");
    const bytesOriginales = readFileSync(rutaTgz);
    const bytesAlterados = Buffer.from(bytesOriginales);
    const idxUltimo = bytesAlterados.length - 1;
    bytesAlterados[idxUltimo] = (bytesAlterados[idxUltimo] ?? 0) ^ 0xff;
    writeFileSync(rutaTgz, bytesAlterados);

    const verTgz = verificarPaqueteTgzTienda(copiaDir, "esme.nucleo.troceo-pro", "0.1.0");
    expect(verTgz.ok).toBe(false);
    expect(verTgz.hashValido).toBe(false);
    expect(verTgz.firmaValida).toBe(false);

    const regAlterado = await cargarRegistroOficialTienda(copiaDir);
    expect(regAlterado.firmaEd25519Valida).toBe(false);
    expect(regAlterado.activos).toHaveLength(0);
    expect(regAlterado.totalActivos).toBe(0);
    expect(regAlterado.erroresVerificacion.length).toBeGreaterThan(0);

    // Caso 2: restaurar tgz y alterar 1 letra en catalogo.json
    writeFileSync(rutaTgz, bytesOriginales);
    const rutaCat = path.join(copiaDir, "catalogo.json");
    const catOriginal = readFileSync(rutaCat, "utf8");
    writeFileSync(rutaCat, catOriginal.replace("Neón Tokio", "Neon Alterado"), "utf8");

    const regCatAlterado = await cargarRegistroOficialTienda(copiaDir);
    expect(regCatAlterado.firmaEd25519Valida).toBe(false);
    expect(regCatAlterado.activos).toHaveLength(0);

    // Caso 3: restaurar catalogo.json y alterar 1 letra en deseos.json
    writeFileSync(rutaCat, catOriginal, "utf8");
    const rutaDeseos = path.join(copiaDir, "deseos.json");
    const deseosOriginal = readFileSync(rutaDeseos, "utf8");
    writeFileSync(rutaDeseos, deseosOriginal.replace("@shuxer", "@alterado"), "utf8");

    const regDeseoAlterado = await cargarRegistroOficialTienda(copiaDir);
    expect(regDeseoAlterado.firmaEd25519Valida).toBe(false);
    expect(regDeseoAlterado.activos).toHaveLength(0);
    expect(regDeseoAlterado.deseos).toHaveLength(0);
  });

  it("rechaza fail-closed si un atacante reemplaza una clave pública en index.json.claves", async () => {
    const copiaDir = path.join(crearTmp("esme-tienda-swapkey-"), "tienda-oficial");
    cpSync(DIR_TIENDA_OFICIAL, copiaDir, { recursive: true });

    const { publicKey } = generateKeyPairSync("ed25519");
    const pubAtacante = publicKey.export({ type: "spki", format: "pem" }).toString();
    const rutaIdx = path.join(copiaDir, "index.json");
    const idx = JSON.parse(readFileSync(rutaIdx, "utf8")) as { claves: Record<string, string> };
    idx.claves["76b0d2152bf7c3d9"] = pubAtacante;
    writeFileSync(rutaIdx, JSON.stringify(idx, null, 2), "utf8");

    const reg = await cargarRegistroOficialTienda(copiaDir);
    expect(reg.firmaEd25519Valida).toBe(false);
    expect(reg.activos).toHaveLength(0);
    expect(reg.erroresVerificacion.some((e) => e.includes("no coincide con la clave fijada"))).toBe(true);
  });

  it("verificarActivoTienda valida firmas Ed25519 con clave pública hex y rechaza alteraciones o claves falsas", () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const pubPem = publicKey.export({ type: "spki", format: "pem" }).toString();
    const privPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const pubHex = pemAClavePublicaHex(pubPem);

    const activo: ActivoTiendaV3 = {
      id: "esme.nucleo.troceo-pro",
      nombre: "Troceo Pro",
      categoria: "modulo-nucleo",
      tipo: "modulo",
      descripcion: "Troceo por filas de tabla para recall 100 %.",
      autor: "Esme Núcleo",
      version: "0.1.0",
      sha256: "c13e12ba40306a03aa1e48ad593780532b9f788f3a87247ced91bf50a680e159",
      tamanoBytes: 2477,
      permisosRequeridos: ["mind:write"],
      licencia: "MIT",
      wilson95: 100,
      firmasEd25519: [],
      firmante: huellaClavePublicaEd25519(pubPem),
      etiquetas: ["memoria", "recall"],
    };

    const firma = firmarActivoTienda(activo, privPem);
    expect(verificarActivoTienda(activo, firma, pubHex)).toBe(true);
    expect(verificarActivoTienda({ ...activo, firmasEd25519: [firma] }, firma, pubHex)).toBe(true);
    expect(verificarActivoTienda({ ...activo, version: "0.1.1" }, firma, pubHex)).toBe(false);
    const otraPubHex = CLAVES_FIJADAS_TIENDA_V3[0]!.clavePublicaHex;
    expect(verificarActivoTienda(activo, firma, otraPubHex)).toBe(false);
    expect(verificarActivoTienda(activo, "firma-rota", pubHex)).toBe(false);
    expect(verificarActivoTienda(activo, firma, "zzzz")).toBe(false);
  });

  it("soporta carga y verificación Ed25519 de archivo único consolidado tienda-oficial-ed25519.json", async () => {
    const regDir = await cargarRegistroOficialTienda();
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const pubPem = publicKey.export({ type: "spki", format: "pem" }).toString();
    const privPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();

    const bundle = firmarArchivoConsolidadoTienda(regDir.activos, privPem, pubPem, 1793563500087);
    const rutaBundle = path.join(crearTmp("esme-tienda-bundle-"), "tienda-oficial-ed25519.json");
    writeFileSync(rutaBundle, JSON.stringify(bundle), "utf8");

    // Sin pin de esa clave efímera, debe rechazarse fail-closed
    const regNoConfiable = await cargarRegistroOficialTienda(rutaBundle);
    expect(regNoConfiable.firmaEd25519Valida).toBe(false);
    expect(regNoConfiable.activos).toHaveLength(0);

    // Con clave autorizada explícitamente, valida los 90 activos
    const regValido = await cargarRegistroOficialTienda(rutaBundle, {
      clavesAdicionales: [pubPem],
    });
    expect(regValido.firmaEd25519Valida).toBe(true);
    expect(regValido.totalActivos).toBe(90);
    expect(regValido.pieles).toHaveLength(15);
    expect(regValido.modulos).toHaveLength(3);
    expect(regValido.skills).toHaveLength(55);
    expect(regValido.agentes).toHaveLength(6);
    expect(regValido.recursos).toHaveLength(11);
  });
});

describe("Ronda 18 — Pulso Real del Espacio y Checkpoints Reversibles SHA-256", () => {
  it("diagnosticarSaludEspacio inspecciona git real, CLIs, RSS/uptime, tienda Ed25519 y versión 3.18.0", async () => {
    const dirMente = crearTmp("esme-mente-salud-");
    writeFileSync(
      path.join(dirMente, "mente-bitemporal.jsonl"),
      `${JSON.stringify({ id: "n1", texto: "Regla hold", nivel: "hold" })}\n${JSON.stringify({ id: "n2", texto: "Contexto", nivel: "context" })}\n`,
      "utf8",
    );

    const salud = await diagnosticarSaludEspacio(process.cwd(), {
      dirDatosMente: dirMente,
    });

    expect(salud.ok).toBe(true);
    expect(salud.version).toBe(VERSION_SALUD_ESPACIO_V3);
    expect(salud.version).toBe("3.18.0");
    expect(salud.git.disponible).toBe(true);
    expect(salud.git.rama.length).toBeGreaterThan(0);
    expect(salud.git.headCorto).toMatch(/^[0-9a-f]{7,12}$/i);
    expect(salud.git.commitCorto).toBe(salud.git.headCorto);
    expect(typeof salud.git.cambiosPendientes).toBe("number");
    expect(salud.git.cambiosPendientes).toBeGreaterThanOrEqual(0);
    expect(salud.clis).toHaveLength(4);
    expect(salud.clis.map((c) => c.nombre)).toEqual(["claude", "gemini", "qwen", "opencode"]);
    expect(salud.menteViva.nodosActivos).toBe(2);
    expect(salud.menteViva.estado).toBe("activo");
    expect(salud.sistema.rssBytes).toBeGreaterThan(0);
    expect(salud.sistema.ramUsadaMb).toBeGreaterThan(0);
    expect(salud.sistema.uptimeSegundos).toBeGreaterThanOrEqual(0);
    expect(salud.tiendaEd25519Valida).toBe(true);
    expect(salud.totalActivosTienda).toBe(90);
  });

  it("diagnosticarSaludEspacio hace fallback limpio cuando raizEspacio NO es un repositorio git", async () => {
    const dirSinGit = crearTmp("esme-sin-git-");
    const salud = await diagnosticarSaludEspacio(dirSinGit);

    expect(salud.ok).toBe(true);
    expect(salud.version).toBe("3.18.0");
    expect(salud.git.disponible).toBe(false);
    expect(salud.git.rama).toBe("sin-git");
    expect(salud.git.headCorto).toBe("ninguno");
    expect(salud.git.cambiosPendientes).toBe(0);
    expect(salud.git.limpio).toBe(true);
    expect(salud.totalActivosTienda).toBe(90);
  });

  it("GestorCheckpointsEspacio crea, lista y restaura snapshots con verificación SHA-256 atómica", async () => {
    const dirDatos = crearTmp("esme-chk-r18-");
    const gestor = crearGestorCheckpointsEspacio(dirDatos);

    const snap1 = {
      adn: "nyx",
      archivos: ["src/a.ts", "src/b.ts"],
      estado: { modo: "produccion", reglas: 4 },
    };
    const c1 = await gestor.crearCheckpoint("Antes de refactor tienda", snap1);
    expect(c1.id).toMatch(/^chk-/);
    expect(c1.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(c1.totalArchivos).toBe(2);
    expect(c1.integro).toBe(true);

    const snap2 = {
      adn: "jade",
      archivos: ["src/a.ts", "src/b.ts", "src/c.ts"],
      estado: { modo: "cabina", reglas: 6 },
    };
    const c2 = await gestor.crearCheckpoint("Post auditoría R18", snap2);

    const lista = await gestor.listarCheckpoints();
    expect(lista).toHaveLength(2);
    expect(lista.map((c) => c.id)).toContain(c1.id);
    expect(lista.map((c) => c.id)).toContain(c2.id);
    expect(lista.every((c) => c.integro)).toBe(true);

    const restaurado = await gestor.restaurarCheckpoint<typeof snap1>(c1.id);
    expect(restaurado.ok).toBe(true);
    expect(restaurado.verificadoSha256).toBe(true);
    expect(restaurado.sha256).toBe(c1.sha256);
    expect(restaurado.snapshot).toEqual(snap1);
  });

  it("GestorCheckpointsEspacio bloquea fail-closed manipulación SHA-256, traversal, symlinks y rutas prohibidas", async () => {
    const dirDatos = crearTmp("esme-chk-sec-");
    const gestor = new GestorCheckpointsEspacio(dirDatos);

    const chk = await gestor.crearCheckpoint("Punto íntegro", { archivos: ["x.ts"], secreto: "no-tocar" });

    // 1. Manipular el snapshot en disco -> restauración debe lanzar INTEGRIDAD_SHA256
    const rutaChk = path.join(dirDatos, "checkpoints", `${chk.id}.json`);
    const contenido = JSON.parse(readFileSync(rutaChk, "utf8")) as { snapshot: { secreto: string } };
    contenido.snapshot.secreto = "ALTERADO";
    writeFileSync(rutaChk, JSON.stringify(contenido, null, 2), "utf8");

    await expect(gestor.restaurarCheckpoint(chk.id)).rejects.toThrow(ErrorCheckpointEspacio);
    const listaPostTamper = await gestor.listarCheckpoints();
    expect(listaPostTamper.find((x) => x.id === chk.id)?.integro).toBe(false);

    // 2. Path traversal en ID -> rechazado
    await expect(gestor.restaurarCheckpoint("../../etc/passwd")).rejects.toThrow(ErrorCheckpointEspacio);
    await expect(gestor.restaurarCheckpoint("../otro")).rejects.toThrow(ErrorCheckpointEspacio);

    // 3. Prototype pollution en snapshot -> rechazado
    const peligroso = JSON.parse('{"__proto__":{"polluted":true}}') as Record<string, unknown>;
    await expect(gestor.crearCheckpoint("Maligno", peligroso)).rejects.toThrow(ErrorCheckpointEspacio);

    // 4. Symlink en archivo de checkpoint -> rechazado
    const objetivoExterno = path.join(dirDatos, "externo.json");
    writeFileSync(objetivoExterno, "{}", "utf8");
    const idSymlink = "chk-symlink1-deadbeef";
    symlinkSync(objetivoExterno, path.join(dirDatos, "checkpoints", `${idSymlink}.json`));
    await expect(gestor.restaurarCheckpoint(idSymlink)).rejects.toThrow(ErrorCheckpointEspacio);

    // 5. Rutas personales/sistema prohibidas -> rechazadas
    expect(() => new GestorCheckpointsEspacio("/etc")).toThrow(ErrorCheckpointEspacio);
    expect(() => new GestorCheckpointsEspacio(path.join(os.homedir(), ".ssh"))).toThrow(ErrorCheckpointEspacio);
    expect(() => new GestorCheckpointsEspacio(path.join(os.homedir(), "rea"))).toThrow(ErrorCheckpointEspacio);
    expect(() => new GestorCheckpointsEspacio("/tmp/algo/data/mente_v2")).toThrow(ErrorCheckpointEspacio);

    // 6. Symlink como dirDatos o ancestro (tanto subcarpeta inexistente como existente) -> rechazado
    const dirReal = path.join(crearTmp("esme-chk-real-"), "datos");
    mkdirSync(path.join(dirReal, "existente"), { recursive: true });
    const enlaceDatos = path.join(crearTmp("esme-chk-link-"), "enlace");
    symlinkSync(dirReal, enlaceDatos);
    expect(() => new GestorCheckpointsEspacio(enlaceDatos)).toThrow(ErrorCheckpointEspacio);
    expect(() => new GestorCheckpointsEspacio(path.join(enlaceDatos, "subcarpeta"))).toThrow(ErrorCheckpointEspacio);
    expect(() => new GestorCheckpointsEspacio(path.join(enlaceDatos, "existente"))).toThrow(ErrorCheckpointEspacio);
  });

  it("respeta ESME_TIENDA_DIR y falla cerrado si apunta a copia alterada o symlink", async () => {
    const prevEnv = process.env.ESME_TIENDA_DIR;
    try {
      const copiaDir = path.join(crearTmp("esme-tienda-env-"), "tienda-oficial");
      cpSync(DIR_TIENDA_OFICIAL, copiaDir, { recursive: true });
      process.env.ESME_TIENDA_DIR = copiaDir;

      const regOk = await cargarRegistroOficialTienda();
      expect(regOk.firmaEd25519Valida).toBe(true);
      expect(regOk.totalActivos).toBe(90);
      expect(regOk.origen).toBe(copiaDir);

      // Alterar 1 byte de catalogo.json -> fail-closed sin caer al directorio por defecto
      const rutaCat = path.join(copiaDir, "catalogo.json");
      writeFileSync(rutaCat, readFileSync(rutaCat, "utf8").replace("Neón Tokio", "Tampered"), "utf8");
      const regFail = await cargarRegistroOficialTienda();
      expect(regFail.firmaEd25519Valida).toBe(false);
      expect(regFail.totalActivos).toBe(0);
    } finally {
      if (prevEnv === undefined) delete process.env.ESME_TIENDA_DIR;
      else process.env.ESME_TIENDA_DIR = prevEnv;
    }
  });
});

async function peticionHttpR18(
  puerto: number,
  metodo: "GET" | "POST",
  ruta: string,
  opciones: { readonly token?: string; readonly cuerpo?: unknown } = {},
): Promise<{ readonly status: number; readonly json: Record<string, unknown> }> {
  const payload = opciones.cuerpo !== undefined ? JSON.stringify(opciones.cuerpo) : undefined;
  return await new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port: puerto,
        path: ruta,
        method: metodo,
        headers: {
          Host: `127.0.0.1:${puerto}`,
          ...(opciones.token ? { Authorization: `Bearer ${opciones.token}` } : {}),
          ...(payload !== undefined
            ? { "Content-Type": "application/json", "Content-Length": String(Buffer.byteLength(payload, "utf8")) }
            : {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          let json: Record<string, unknown> = {};
          try {
            json = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
          } catch {
            json = {};
          }
          resolve({ status: res.statusCode ?? 0, json });
        });
      },
    );
    req.on("error", reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

describe("Ronda 18 — HTTP E2E API Viva (Tienda Ed25519 + Salud Espacio + Checkpoints + RBAC + Direct Law)", () => {
  it("expone los endpoints R18 en vivo con verificación Ed25519 real, RBAC deny-by-default y bloqueo Direct Law", async () => {
    const dirDatos = crearTmp("esme-r18-http-e2e-");
    const tokenAdmin = `tok-admin-r18-${randomBytes(12).toString("hex")}`;
    const organismo = crearOrganismoEsme({
      raizDatos: path.join(dirDatos, "organismo"),
    });
    const api = crearApiEstudioVivo({
      organismo,
      tokenBearer: tokenAdmin,
      dirDatos,
      intervaloLatidoMs: 30_000,
    });
    const server = http.createServer((req, res) => {
      void api.manejarPeticion(req, res).then((manejada) => {
        if (!manejada && !res.writableEnded) res.writeHead(404).end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const addr = server.address();
    const puerto = typeof addr === "object" && addr ? addr.port : 0;

    try {
      // 0. Sin Bearer -> 401
      const rNoAuth = await peticionHttpR18(puerto, "GET", "/api/v3/tienda/registro-oficial");
      expect(rNoAuth.status).toBe(401);

      // 1. GET /api/v3/tienda/registro-oficial (admin) -> 90 activos + Ed25519 verificado
      const rTienda = await peticionHttpR18(puerto, "GET", "/api/v3/tienda/registro-oficial", { token: tokenAdmin });
      expect(rTienda.status).toBe(200);
      expect(rTienda.json.ok).toBe(true);
      expect(rTienda.json.totalActivos).toBe(90);
      expect(rTienda.json.origen).toBe("ed25519-verificado");
      const ver = rTienda.json.verificacion as {
        firmaVerificada: boolean;
        clavesFijadas: string[];
        detalle: { indexOk: boolean; catalogoOk: boolean; artefactosOk: boolean; recursosOk: boolean };
      };
      expect(ver.firmaVerificada).toBe(true);
      expect(ver.clavesFijadas).toHaveLength(4);
      expect(ver.detalle).toEqual({
        indexOk: true,
        catalogoOk: true,
        artefactosOk: true,
        recursosOk: true,
      });
      expect(rTienda.json.pieles).toHaveLength(15);
      expect(rTienda.json.modulos).toHaveLength(3);
      expect(rTienda.json.skills).toHaveLength(55);
      expect(rTienda.json.agentes).toHaveLength(6);
      expect(rTienda.json.recursos).toHaveLength(11);

      // 2. GET /api/v3/espacio/salud (admin)
      const rSalud = await peticionHttpR18(puerto, "GET", "/api/v3/espacio/salud", { token: tokenAdmin });
      expect(rSalud.status).toBe(200);
      expect(rSalud.json.ok).toBe(true);
      expect(rSalud.json.version).toBe("3.18.0");
      expect(rSalud.json.totalActivosTienda).toBe(90);
      expect(rSalud.json.tiendaEd25519Valida).toBe(true);
      expect(Array.isArray(rSalud.json.clis)).toBe(true);
      expect((rSalud.json.clis as unknown[]).length).toBe(4);

      // 3. POST /api/v3/espacio/checkpoint + GET /checkpoints + POST /restaurar
      const rCrear = await peticionHttpR18(puerto, "POST", "/api/v3/espacio/checkpoint", {
        token: tokenAdmin,
        cuerpo: { etiqueta: "Checkpoint E2E R18", snapshot: { nombreAdn: "Neón Tokio", urlVideo: "https://youtu.be/Xyb1Bn_L2U4" } },
      });
      expect(rCrear.status).toBe(200);
      const chk = rCrear.json.checkpoint as { id: string; sha256: string; etiqueta: string; integro: boolean };
      expect(chk.id).toMatch(/^chk-/);
      expect(chk.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(chk.integro).toBe(true);

      const rLista = await peticionHttpR18(puerto, "GET", "/api/v3/espacio/checkpoints", { token: tokenAdmin });
      expect(rLista.status).toBe(200);
      const lista = rLista.json.checkpoints as { id: string; integro: boolean }[];
      expect(lista.some((c) => c.id === chk.id && c.integro === true)).toBe(true);

      const rRest = await peticionHttpR18(puerto, "POST", "/api/v3/espacio/restaurar", {
        token: tokenAdmin,
        cuerpo: { id: chk.id },
      });
      expect(rRest.status).toBe(200);
      const rest = rRest.json.restaurado as { id: string; verificadoSha256: boolean; snapshot: { nombreAdn: string } };
      expect(rest.id).toBe(chk.id);
      expect(rest.verificadoSha256).toBe(true);
      expect(rest.snapshot.nombreAdn).toBe("Neón Tokio");

      // Traversal -> 400; Inexistente -> 404; Alteración en disco -> 409
      const rTrav = await peticionHttpR18(puerto, "POST", "/api/v3/espacio/restaurar", {
        token: tokenAdmin,
        cuerpo: { id: "../../etc/passwd" },
      });
      expect(rTrav.status).toBe(400);

      const r404 = await peticionHttpR18(puerto, "POST", "/api/v3/espacio/restaurar", {
        token: tokenAdmin,
        cuerpo: { id: "chk-noexiste-12345678" },
      });
      expect(r404.status).toBe(404);

      const rutaChkDisco = path.join(dirDatos, "checkpoints", `${chk.id}.json`);
      const discoJson = JSON.parse(readFileSync(rutaChkDisco, "utf8")) as { snapshot: { nombreAdn: string } };
      discoJson.snapshot.nombreAdn = "MANIPULADO";
      writeFileSync(rutaChkDisco, JSON.stringify(discoJson, null, 2), "utf8");
      const rTamper = await peticionHttpR18(puerto, "POST", "/api/v3/espacio/restaurar", {
        token: tokenAdmin,
        cuerpo: { id: chk.id },
      });
      expect(rTamper.status).toBe(409);

      // 4. RBAC: crear invitado y miembro reales
      const crearUsuario = async (nombre: string, rol: "miembro" | "invitado"): Promise<string> => {
        const inv = await peticionHttpR18(puerto, "POST", "/api/v3/equipo/invitar", {
          token: tokenAdmin,
          cuerpo: { nombreSugerido: nombre, rol },
        });
        expect(inv.status).toBe(200);
        const canje = await peticionHttpR18(puerto, "POST", "/api/v3/equipo/canjear", {
          cuerpo: { invitacionId: inv.json.invitacionId, firmaEd25519: inv.json.firmaEd25519, nombre },
        });
        expect(canje.status).toBe(200);
        return String(canje.json.tokenSesionUsuario);
      };

      const tokInvitado = await crearUsuario("Invitado R18", "invitado");
      const tokMiembro = await crearUsuario("Miembro R18", "miembro");

      // Invitado -> 403 en todas las rutas R18 protegidas
      expect((await peticionHttpR18(puerto, "GET", "/api/v3/tienda/registro-oficial", { token: tokInvitado })).status).toBe(403);
      expect((await peticionHttpR18(puerto, "GET", "/api/v3/espacio/salud", { token: tokInvitado })).status).toBe(403);
      expect((await peticionHttpR18(puerto, "GET", "/api/v3/espacio/checkpoints", { token: tokInvitado })).status).toBe(403);
      expect(
        (await peticionHttpR18(puerto, "POST", "/api/v3/espacio/checkpoint", { token: tokInvitado, cuerpo: { etiqueta: "x" } })).status,
      ).toBe(403);
      expect(
        (await peticionHttpR18(puerto, "POST", "/api/v3/espacio/restaurar", { token: tokInvitado, cuerpo: { id: chk.id } })).status,
      ).toBe(403);

      // Miembro -> 200 en lectura y crear checkpoint, 403 en restaurar (solo admin)
      expect((await peticionHttpR18(puerto, "GET", "/api/v3/tienda/registro-oficial", { token: tokMiembro })).status).toBe(200);
      expect((await peticionHttpR18(puerto, "GET", "/api/v3/espacio/salud", { token: tokMiembro })).status).toBe(200);
      const rMiembroChk = await peticionHttpR18(puerto, "POST", "/api/v3/espacio/checkpoint", {
        token: tokMiembro,
        cuerpo: { etiqueta: "Checkpoint Miembro" },
      });
      expect(rMiembroChk.status).toBe(200);
      expect(
        (await peticionHttpR18(puerto, "POST", "/api/v3/espacio/restaurar", { token: tokMiembro, cuerpo: { id: chk.id } })).status,
      ).toBe(403);

      // 5. Direct Law -> 403 en POST /checkpoint y POST /restaurar incluso para admin
      organismo.sincronizarLeyVuelo({ integridadIntacta: false });
      const rDirectCrear = await peticionHttpR18(puerto, "POST", "/api/v3/espacio/checkpoint", {
        token: tokenAdmin,
        cuerpo: { etiqueta: "Bloqueado en Direct Law" },
      });
      expect(rDirectCrear.status).toBe(403);
      const rDirectRest = await peticionHttpR18(puerto, "POST", "/api/v3/espacio/restaurar", {
        token: tokenAdmin,
        cuerpo: { id: chk.id },
      });
      expect(rDirectRest.status).toBe(403);
    } finally {
      await api.cerrar();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
