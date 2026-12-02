#!/usr/bin/env node
// Ronda 33+ (Esme v3.33.0) — Puerta Unificada de Calidad Arquitectónica y Seguridad.
// Uso: node nueva/harness/scripts/puerta-calidad.mjs [--strict-loc] [--base HEAD~1]
// 0 dependencias externas (Node built-ins + `esme-nucleo-rs` + `gitleaks` opcional).

import { spawnSync } from "node:child_process";
import { accessSync, constants as fsConst, existsSync, readdirSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ_REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const IGNORAR_DIRS = new Set(["node_modules", "target", "dist", ".git", ".vite", "coverage"]);
const EXTS_CONTROL = new Set([".ts", ".tsx", ".rs", ".css"]);
const EXTS_CODIGO = new Set([".ts", ".tsx", ".rs", ".css", ".mjs", ".js"]);
const LIMITE_LOC = 800;
const LIMITE_BYTES_ARCHIVO_RUST = 110 * 1024;
const LIMITE_BYTES_LOTE_RUST = 1_400_000;

const aPosix = (p) => p.split(path.sep).join("/");
const relRepo = (abs) => aPosix(path.relative(RAIZ_REPO, abs));
const esPrueba = (rel) => /(?:^|\/)(?:__tests__|pruebas)\//.test(rel) || /\.(?:test|spec)\.[a-z0-9]+$/i.test(rel);
const quitarBloques = (s) => s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));

function esEjecutable(ruta) {
  try { accessSync(ruta, fsConst.X_OK); return true; } catch { return false; }
}

function recorrer(dirAbs, aceptar) {
  const out = [];
  if (!existsSync(dirAbs)) return out;
  const pila = [dirAbs];
  while (pila.length > 0) {
    const cur = pila.pop();
    for (const ent of readdirSync(cur, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const abs = path.join(cur, ent.name);
      if (ent.isDirectory()) {
        if (!IGNORAR_DIRS.has(ent.name)) pila.push(abs);
      } else if (ent.isFile() && aceptar(abs, relRepo(abs))) {
        out.push(abs);
      }
    }
  }
  return out.sort((a, b) => a.localeCompare(b));
}

function extraerSoloImportsTs(contenido) {
  const limpio = quitarBloques(contenido).replace(/(^|[^:\\])\/\/[^\n]*/g, "$1");
  const specs = new Set();
  for (const re of [
    /\b(?:import|export)\b[^;]*?\bfrom\s*["']([^"'\n]+)["']/g,
    /(?:^|\n)\s*import\s*["']([^"'\n]+)["']/g,
    /\b(?:import|require)\s*\(\s*["']([^"'\n]+)["']\s*\)/g,
  ]) {
    let m;
    while ((m = re.exec(limpio)) !== null) if (m[1]) specs.add(m[1]);
  }
  return [...specs].sort().map((s) => `import ${JSON.stringify(s)};`).join("\n");
}

function auditarBytesControl() {
  const hallazgos = [];
  let revisados = 0;
  for (const raiz of ["nueva/harness", "nueva/esme", "nueva/nucleo-rust"]) {
    for (const abs of recorrer(path.join(RAIZ_REPO, raiz), (p) => EXTS_CONTROL.has(path.extname(p).toLowerCase()))) {
      revisados += 1;
      const buf = readFileSync(abs);
      let linea = 1;
      for (let i = 0; i < buf.length; i += 1) {
        const b = buf[i];
        if (b === 0x0a) { linea += 1; continue; }
        if ((b >= 0x00 && b <= 0x08) || b === 0x0b || b === 0x0c || (b >= 0x0e && b <= 0x1f) || b === 0x7f) {
          hallazgos.push({ archivo: relRepo(abs), linea, byteHex: `0x${b.toString(16).padStart(2, "0")}` });
          break;
        }
      }
    }
  }
  return { ok: hallazgos.length === 0, archivosRevisados: revisados, hallazgos };
}

function auditarCiclosObjetivo(binRust, dirRel, exts) {
  const dirAbs = path.join(RAIZ_REPO, dirRel);
  const cargados = recorrer(dirAbs, (p, rel) => exts.has(path.extname(p).toLowerCase()) && !esPrueba(rel)).map((abs) => {
    const crudo = readFileSync(abs, "utf8");
    return { ruta: aPosix(path.relative(dirAbs, abs)), crudo, bytes: Buffer.byteLength(crudo, "utf8") };
  });
  const compactarLote = cargados.reduce((acc, f) => acc + f.bytes, 0) > LIMITE_BYTES_LOTE_RUST;
  let compactados = 0;
  const archivos = cargados.map((f) => {
    const comp = compactarLote || f.bytes > LIMITE_BYTES_ARCHIVO_RUST;
    if (comp) compactados += 1;
    return { ruta: f.ruta, contenido: comp ? extraerSoloImportsTs(f.crudo) : f.crudo };
  });
  const proc = spawnSync(binRust, [], {
    input: `${JSON.stringify({ cmd: "analizar_grafo_codigo", payload: { archivos } })}\n`,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    timeout: 15_000,
  });
  if (proc.error || proc.status !== 0) {
    return { objetivo: dirRel, ok: false, error: proc.error?.message || `codigo ${proc.status}`, ciclos: [] };
  }
  let parsed;
  try { parsed = JSON.parse((proc.stdout || "").trim().split("\n").pop() || ""); } catch {
    return { objetivo: dirRel, ok: false, error: "JSON invalido desde esme-nucleo-rs", ciclos: [] };
  }
  if (!parsed?.ok) return { objetivo: dirRel, ok: false, error: parsed?.error || "error en analizar_grafo_codigo", ciclos: [] };
  const ciclos = Array.isArray(parsed.ciclos) ? parsed.ciclos : [];
  return {
    objetivo: dirRel,
    ok: ciclos.length === 0,
    archivos: Array.isArray(parsed.archivos) ? parsed.archivos.length : archivos.length,
    aristas: Array.isArray(parsed.aristas) ? parsed.aristas.length : 0,
    compactadosImports: compactados,
    ciclos,
    sha256: typeof parsed.sha256 === "string" ? parsed.sha256 : null,
  };
}

function auditarCiclosAst() {
  const binRust = [
    process.env.ESME_NUCLEO_RS_BIN,
    path.join(RAIZ_REPO, "nueva/nucleo-rust/target/release/esme-nucleo-rs"),
    path.join(RAIZ_REPO, "nueva/nucleo-rust/target/debug/esme-nucleo-rs"),
  ].find((c) => c && esEjecutable(c));
  if (!binRust) return { ok: false, motor: "no-encontrado", error: "esme-nucleo-rs no encontrado", objetivos: [] };
  const objetivos = [
    auditarCiclosObjetivo(binRust, "nueva/harness/src/organismo", new Set([".ts"])),
    auditarCiclosObjetivo(binRust, "nueva/esme/src/v3", new Set([".ts", ".tsx"])),
  ];
  return { ok: objetivos.every((o) => o.ok), motor: "esme-nucleo-rs", binario: relRepo(binRust), objetivos };
}

function auditarCssSinInfinite() {
  const rel = "nueva/esme/src/v3/mundos.css";
  const abs = path.join(RAIZ_REPO, rel);
  if (!existsSync(abs)) return { ok: false, archivo: rel, error: "archivo no encontrado", hallazgos: [] };
  const hallazgos = [];
  quitarBloques(readFileSync(abs, "utf8")).split("\n").forEach((txt, idx) => {
    if (/\binfinite\b/i.test(txt)) hallazgos.push({ archivo: rel, linea: idx + 1 });
  });
  return { ok: hallazgos.length === 0, archivo: rel, hallazgos };
}

function auditarComponentesSeguros() {
  const dirRel = "nueva/esme/src/v3/componentes";
  const archivos = recorrer(path.join(RAIZ_REPO, dirRel), (p, rel) => (p.endsWith(".ts") || p.endsWith(".tsx")) && !esPrueba(rel));
  const hallazgos = [];
  for (const abs of archivos) {
    quitarBloques(readFileSync(abs, "utf8")).split("\n").forEach((raw, idx) => {
      if (/^\s*\/\//.test(raw)) return;
      if (/\bdangerouslySetInnerHTML\b/.test(raw)) hallazgos.push({ archivo: relRepo(abs), linea: idx + 1, regla: "dangerouslySetInnerHTML" });
      if (/\ballow-same-origin\b/i.test(raw)) hallazgos.push({ archivo: relRepo(abs), linea: idx + 1, regla: "allow-same-origin" });
    });
  }
  return { ok: hallazgos.length === 0, directorio: dirRel, archivosRevisados: archivos.length, hallazgos };
}

function cargarAllowlistGitleaks() {
  const pares = new Set();
  const ruta = path.join(RAIZ_REPO, ".gitleaksignore");
  if (!existsSync(ruta)) return pares;
  for (const raw of readFileSync(ruta, "utf8").split("\n")) {
    const l = raw.trim();
    if (!l || l.startsWith("#")) continue;
    const p = l.split(":");
    if (p.length >= 4 && /^\d+$/.test(p[p.length - 1])) pares.add(`${p.slice(1, -2).join(":")}:${p[p.length - 1]}`);
  }
  return pares;
}

function auditarFugasYSecretos() {
  const allowlist = cargarAllowlistGitleaks();
  const homeCrudo = process.env.PUERTA_HOME_PROHIBIDO || os.homedir();
  const homeProhibido = /^\/home\/[^/\s]+$/.test(homeCrudo) ? homeCrudo : null;
  const reglas = [
    { id: "github-pat", re: new RegExp(`\\b${"ghp"}_[A-Za-z0-9]{20,}\\b`) },
    { id: "google-api", re: new RegExp(`\\b${"AIza"}[0-9A-Za-z_-]{35}\\b`) },
    { id: "anthropic-api", re: new RegExp(`\\b${"sk-ant"}-api[0-9]{2}-[A-Za-z0-9_-]{20,}\\b`) },
    { id: "openai-proj", re: new RegExp(`\\b${"sk-proj"}-[A-Za-z0-9_-]{20,}\\b`) },
    { id: "private-key", re: new RegExp(`-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?${"PRIVATE"} KEY-----`) },
  ];
  const rutasPrivadas = [];
  const secretos = [];
  const permitidosGitleaksIgnore = [];
  let revisados = 0;

  for (const raiz of ["nueva/harness/src", "nueva/esme/src", "nueva/nucleo-rust/src"]) {
    for (const abs of recorrer(path.join(RAIZ_REPO, raiz), (p, rel) => EXTS_CODIGO.has(path.extname(p).toLowerCase()) && !esPrueba(rel))) {
      revisados += 1;
      const rel = relRepo(abs);
      readFileSync(abs, "utf8").split("\n").forEach((txt, idx) => {
        const num = idx + 1;
        if (homeProhibido && txt.includes(homeProhibido)) rutasPrivadas.push({ archivo: rel, linea: num, regla: "ruta-home-privada" });
        for (const r of reglas) {
          if (r.re.test(txt)) {
            (allowlist.has(`${rel}:${num}`) ? permitidosGitleaksIgnore : secretos).push({ archivo: rel, linea: num, regla: r.id });
          }
        }
      });
    }
  }
  return { ok: rutasPrivadas.length === 0 && secretos.length === 0, archivosRevisados: revisados, rutasPrivadas, secretos, permitidosGitleaksIgnore };
}

function auditarLocArchivosNuevos(baseRef, strictLoc) {
  const origenPorArchivo = new Map();
  const diff = spawnSync("git", ["diff", "--name-only", "--diff-filter=A", `${baseRef}..HEAD`], { cwd: RAIZ_REPO, encoding: "utf8" });
  if (diff.status === 0 && diff.stdout) {
    for (const l of diff.stdout.split("\n")) if (l.trim()) origenPorArchivo.set(l.trim(), "ultimo-commit");
  }
  const st = spawnSync("git", ["status", "--porcelain", "-uall"], { cwd: RAIZ_REPO, encoding: "utf8" });
  if (st.status === 0 && st.stdout) {
    for (const l of st.stdout.split("\n")) {
      if (l.startsWith("?? ") || l.startsWith("A  ") || l.startsWith("AM ")) {
        const ruta = l.slice(3).trim().replace(/^"|"$/g, "");
        if (ruta) origenPorArchivo.set(ruta, "working-tree");
      }
    }
  }
  const exceden800 = [];
  let evaluados = 0;
  for (const rel of [...origenPorArchivo.keys()].sort()) {
    if (!/^nueva\/(?:harness|esme|nucleo-rust)\//.test(rel) || !EXTS_CODIGO.has(path.extname(rel).toLowerCase())) continue;
    const abs = path.join(RAIZ_REPO, rel);
    if (!existsSync(abs)) continue;
    evaluados += 1;
    const raw = readFileSync(abs, "utf8");
    const lineas = raw.length === 0 ? 0 : raw.replace(/\n$/, "").split("\n").length;
    if (lineas > LIMITE_LOC) exceden800.push({ archivo: rel, lineas, origen: origenPorArchivo.get(rel) });
  }
  return { ok: strictLoc ? exceden800.length === 0 : true, strictLoc, limite: LIMITE_LOC, archivosNuevosEvaluados: evaluados, exceden800 };
}

function auditarGitleaks(baseRef) {
  const candidatos = [
    process.env.GITLEAKS_BIN,
    ...(process.env.PATH || "").split(path.delimiter).filter(Boolean).map((d) => path.join(d, "gitleaks")),
  ];
  const bin = candidatos.find((c) => c && esEjecutable(c));
  if (!bin) return { ok: true, ejecutado: false, estado: "no-instalado" };
  const tieneBase = spawnSync("git", ["rev-parse", "--verify", baseRef], { cwd: RAIZ_REPO, encoding: "utf8" }).status === 0;
  const rango = tieneBase ? `${baseRef}..HEAD` : "HEAD";
  const res = spawnSync(bin, ["git", ".", `--log-opts=${rango}`, "--redact", "--no-banner", "--exit-code", "1"], {
    cwd: RAIZ_REPO,
    encoding: "utf8",
    timeout: 30_000,
  });
  if (res.error) return { ok: false, ejecutado: true, estado: "error-ejecucion", error: res.error.message };
  return { ok: res.status === 0, ejecutado: true, rango, estado: res.status === 0 ? "limpio" : "fugas-detectadas", codigoSalida: res.status };
}

function principal() {
  const inicioMs = Date.now();
  const args = process.argv.slice(2);
  const strictLoc = args.includes("--strict-loc");
  const idxBase = args.indexOf("--base");
  const baseRef = idxBase >= 0 && args[idxBase + 1] ? args[idxBase + 1] : "HEAD~1";

  const puertas = {
    bytesControl: auditarBytesControl(),
    ciclosAst: auditarCiclosAst(),
    cssSinInfinite: auditarCssSinInfinite(),
    componentesSeguros: auditarComponentesSeguros(),
    fugasYSecretos: auditarFugasYSecretos(),
    locArchivosNuevos: auditarLocArchivosNuevos(baseRef, strictLoc),
    gitleaks: auditarGitleaks(baseRef),
  };
  const ok = Object.values(puertas).every((p) => p.ok);
  process.stdout.write(`${JSON.stringify({ ok, version: "3.33.0", duracionMs: Date.now() - inicioMs, puertas }, null, 2)}\n`);
  process.exitCode = ok ? 0 : 1;
}

principal();
