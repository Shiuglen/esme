#!/usr/bin/env node
// CLI soberano del Canal de Actualizaciones Firmadas Ed25519 con Rollback en 1 Clic (`esme-actualizar`).
// Garantías fail-closed:
//  - Valida `--datos <dir>` y cualquier archivo de entrada contra `mente_v2`, `~/rea`, `.ssh`, rutas de sistema y symlinks (`O_NOFOLLOW`).
//  - Jamás fabrica ni autofirma releases sintéticos: `--aplicar` exige un manifiesto JSON + paquete firmados
//    con una llave pública Ed25519 externa confiable (`--llave-publica`, `--key-id`, `--manifiesto`, `--paquete`).
//  - Jamás imprime llaves privadas ni secretos en stdout/stderr.
import { closeSync, constants as fsConstants, fstatSync, openSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { register } from "tsx/esm/api";

register();

const { crearGestorCanalActualizaciones } = await import("../src/equipo/canal-actualizaciones.ts");

const AYUDA = `Uso: esme-actualizar.mjs --datos <directorio> [--estado | --comprobar | --aplicar | --rollback] [opciones]
  --datos <dir>           Directorio de datos aislado de Esme (obligatorio; jamás mente_v2, ~/rea ni ~/.ssh).
  --estado                Muestra la versión activa, canal y disponibilidad de rollback (acción por defecto).
  --comprobar             Comprueba si existe una actualización verificada por Ed25519 (honesto: sin canal => disponible: undefined).
  --aplicar               Aplica un paquete firmado Ed25519 externo con respaldo atómico y chequeo de salud.
  --llave-publica <pem>   Archivo PEM de llave pública Ed25519 confiable del publicador (requerido para --aplicar).
  --key-id <id>           Identificador de llave pública (si se omite, se toma del manifiesto tras validar).
  --manifiesto <json>     Manifiesto firmado Ed25519 del release (requerido para --aplicar).
  --paquete <bin>         Archivo binario del paquete del release (requerido para --aplicar).
  --rollback              Revierte atómicamente a la versión anterior verificando SHA-256 del respaldo.
  --canal <canal>         Canal inicial si no existe estado: "empresa-estable" (defecto) o "frontera".
  --motivo <texto>        Motivo auditable para --rollback.
  --ayuda                 Muestra esta ayuda.`;

const SEGMENTOS_BLOQUEADOS = new Set(["mente_v2", ".ssh", ".gnupg", ".aws", ".git", "rea", "claves.env"]);

function leerArchivoEntradaNoFollow(rutaCruda, maxBytes) {
  if (typeof rutaCruda !== "string" || !rutaCruda.trim() || rutaCruda.includes("..")) {
    throw new Error(`ruta de archivo inválida: ${String(rutaCruda)}`);
  }
  const abs = path.resolve(rutaCruda.trim());
  for (const seg of abs.split(path.sep).filter(Boolean).map((s) => s.toLowerCase())) {
    if (SEGMENTOS_BLOQUEADOS.has(seg)) {
      throw new Error(`ruta de entrada prohibida (${seg}): ${abs}`);
    }
  }
  const fd = openSync(abs, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) throw new Error(`la ruta no es un archivo regular: ${abs}`);
    if (st.size > maxBytes) throw new Error(`archivo excede ${maxBytes} bytes: ${abs}`);
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

async function ejecutar(argv = process.argv.slice(2)) {
  const { values } = parseArgs({
    args: [...argv],
    strict: true,
    allowPositionals: false,
    options: {
      datos: { type: "string" },
      estado: { type: "boolean", default: false },
      comprobar: { type: "boolean", default: false },
      aplicar: { type: "boolean", default: false },
      rollback: { type: "boolean", default: false },
      canal: { type: "string" },
      "llave-publica": { type: "string" },
      "key-id": { type: "string" },
      manifiesto: { type: "string" },
      paquete: { type: "string" },
      motivo: { type: "string" },
      ayuda: { type: "boolean", default: false },
    },
  });

  if (values.ayuda) {
    process.stdout.write(`${AYUDA}\n`);
    return 0;
  }
  if (!values.datos || !values.datos.trim()) {
    process.stderr.write("[esme-actualizar] error: --datos <directorio> es obligatorio.\n");
    return 2;
  }

  const acciones = [values.estado, values.comprobar, values.aplicar, values.rollback].filter(Boolean).length;
  if (acciones > 1) {
    process.stderr.write("[esme-actualizar] error: indica solo una acción (--estado, --comprobar, --aplicar o --rollback).\n");
    return 2;
  }

  const canal =
    values.canal === undefined
      ? "empresa-estable"
      : values.canal === "empresa-estable" || values.canal === "frontera"
        ? values.canal
        : null;
  if (!canal) {
    process.stderr.write('[esme-actualizar] error: --canal debe ser "empresa-estable" o "frontera".\n');
    return 2;
  }

  const llavesConfiables = new Map();
  let manifiestoObj;
  let paqueteBytes;

  if (values.manifiesto) {
    const rawMan = leerArchivoEntradaNoFollow(values.manifiesto, 256 * 1024).toString("utf8");
    if (/"(?:__proto__|constructor|prototype)"\s*:/.test(rawMan)) {
      throw new Error("manifiesto contiene claves de prototipo prohibidas");
    }
    manifiestoObj = JSON.parse(rawMan);
  }
  if (values.paquete) {
    paqueteBytes = leerArchivoEntradaNoFollow(values.paquete, 50 * 1024 * 1024);
  }
  if (values["llave-publica"]) {
    const pem = leerArchivoEntradaNoFollow(values["llave-publica"], 16 * 1024).toString("utf8");
    const kid = values["key-id"]?.trim() || (typeof manifiestoObj?.keyId === "string" ? manifiestoObj.keyId.trim() : "");
    if (!kid) {
      throw new Error("--key-id (o --manifiesto con keyId) es obligatorio al pasar --llave-publica");
    }
    llavesConfiables.set(kid, pem);
  }

  const gestor = crearGestorCanalActualizaciones({
    dirDatos: values.datos,
    canal,
    ...(llavesConfiables.size > 0 ? { llavesPublicasConfiables: llavesConfiables } : {}),
  });

  if (values.comprobar) {
    const estado = await gestor.comprobarActualizacion();
    process.stdout.write(`${JSON.stringify({ ok: true, accion: "comprobar", ...estado }, null, 2)}\n`);
    return 0;
  }

  if (values.aplicar) {
    if (!manifiestoObj || !paqueteBytes || llavesConfiables.size === 0) {
      process.stderr.write(
        "[esme-actualizar] error: --aplicar exige --llave-publica <pem>, --manifiesto <json> y --paquete <bin> firmados Ed25519.\n",
      );
      return 2;
    }
    const res = await gestor.aplicarActualizacion({
      manifiesto: manifiestoObj,
      paqueteBytes,
    });
    process.stdout.write(`${JSON.stringify({ accion: "aplicar", ...res }, null, 2)}\n`);
    return res.ok ? 0 : 1;
  }

  if (values.rollback) {
    const res = gestor.ejecutarRollback({ motivo: values.motivo ?? "rollback-cli-manual" });
    process.stdout.write(`${JSON.stringify({ accion: "rollback", ...res }, null, 2)}\n`);
    return res.ok ? 0 : 1;
  }

  const estado = gestor.obtenerEstado();
  process.stdout.write(`${JSON.stringify({ ok: true, accion: "estado", ...estado }, null, 2)}\n`);
  return 0;
}

try {
  process.exitCode = await ejecutar(process.argv.slice(2));
} catch (err) {
  process.stderr.write(`[esme-actualizar] error: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
}
