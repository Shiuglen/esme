#!/usr/bin/env node
/**
 * CLI unificado `esme` — Punto de entrada limpio para operar Esme desde la terminal.
 * Uso:
 *   node bin/esme.mjs autodiagnostico [--json]
 *   node bin/esme.mjs superar "<mensaje>" [--reales] [--json]
 *   node bin/esme.mjs abrir [--url http://127.0.0.1:3840]
 * Garantías: jamás imprime tokens/secretos en stdout/stderr ni mata sesiones externas de Electron.
 */
import { spawn } from "node:child_process";
import { closeSync, constants as fsConstants, existsSync, fstatSync, openSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "tsx/esm/api";

register();

const args = process.argv.slice(2);
const subcomando = (args[0] ?? "").trim().toLowerCase();
const enJson = args.includes("--json");

function leerTokenSesionLocalSinImprimir() {
  const ruta = path.join(os.homedir(), ".local", "share", "esme-faro", "datos", "sesion.json");
  if (!existsSync(ruta)) return null;
  let fd = -1;
  try {
    fd = openSync(ruta, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
    const st = fstatSync(fd);
    if (!st.isFile() || st.size > 64 * 1024) return null;
    const raw = JSON.parse(readFileSync(fd, "utf8"));
    const tok =
      typeof raw?.token === "string"
        ? raw.token
        : typeof raw?.tokenBearer === "string"
          ? raw.tokenBearer
          : typeof raw?.ficha === "string"
            ? raw.ficha
            : "";
    return tok.trim().length >= 8 ? tok.trim() : null;
  } catch {
    return null;
  } finally {
    if (fd >= 0) {
      try {
        closeSync(fd);
      } catch {
        // ignorar
      }
    }
  }
}

function validarUrlBucleLocal(urlCruda) {
  try {
    const parsed = new URL(urlCruda);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    if (host !== "127.0.0.1" && host !== "localhost" && host !== "::1" && host !== "[::1]") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function detectarNavegadorApp() {
  const candidatos = [
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/xdg-open",
  ];
  for (const bin of candidatos) {
    if (existsSync(bin)) return bin;
  }
  return null;
}

if (!subcomando || subcomando === "--help" || subcomando === "-h" || subcomando === "ayuda") {
  console.log("Uso: esme <comando> [opciones]");
  console.log("  autodiagnostico [--json]              Mide consumo real, activos verificados y brechas honestas");
  console.log("  superar \"<mensaje>\" [--reales] [--json] Ejecuta el ciclo de superación con oráculo aislado");
  console.log("  abrir [--url http://127.0.0.1:3840]   Abre Esme en ventana limpia sin robar sesiones");
  process.exit(0);
}

if (subcomando === "autodiagnostico") {
  const { diagnosticarFronteraYAutocritica } = await import("../src/organismo/autodiagnostico-frontera.ts");
  const informe = await diagnosticarFronteraYAutocritica();
  if (enJson) {
    console.log(JSON.stringify(informe, null, 2));
  } else {
    console.log(`Esme v${informe.version} · Autodiagnóstico de Frontera`);
    console.log(
      `Memoria: ${informe.medidas.rssMb} MB · Interfaz: ${
        informe.medidas.pesoInterfazKb !== null ? `${informe.medidas.pesoInterfazKb} KB` : "sin compilar"
      } · Activos verificados: ${informe.medidas.activosEd25519Verificados} · Proveedores: ${
        informe.medidas.proveedoresDetectados
      }/${informe.medidas.proveedoresTotales}`,
    );
    console.log("\nFortalezas medidas:");
    for (const f of informe.fortalezasMedidas) {
      console.log(`  + ${f.titulo}: ${f.medidaReal}`);
    }
    console.log("\nAutocrítica honesta abierta:");
    for (const b of informe.autocriticaAbierta) {
      console.log(`  - [${b.severidad}] ${b.area} (vs ${b.referenteFrontera}): ${b.brechaHonesta}`);
    }
  }
  process.exit(0);
}

if (subcomando === "superar") {
  const usarMotoresReales = args.includes("--reales");
  const mensaje = args
    .slice(1)
    .filter((a) => a !== "--json" && a !== "--reales")
    .join(" ")
    .trim();

  if (!mensaje) {
    console.error('Uso: esme superar "<mensaje>" [--reales] [--json]');
    process.exit(2);
  }

  const { ejecutarCicloSuperacion } = await import("../src/organismo/motor-superacion-recursiva.ts");
  const res = await ejecutarCicloSuperacion({ mensaje, usarMotoresReales });

  if (enJson) {
    console.log(JSON.stringify(res, null, 2));
    process.exit(res.ok ? 0 : 1);
  }

  if (!res.ok) {
    console.error(`ERROR: ${res.error ?? "No se pudo completar el ciclo."}`);
    process.exit(1);
  }

  console.log(`Ciclo ${res.cicloId} · Nota ${res.criticaJuezAjeno.puntuacionInicial} → ${res.criticaJuezAjeno.puntuacionSuperada}`);
  if (res.oraculoEjecucion) {
    console.log(`Oráculo: ${res.oraculoEjecucion.resumen}`);
  }
  console.log(`\n${res.respuestaSuperada}`);
  console.log(`\nRecibo: ${res.reciboSha256.slice(0, 16)} · Lección: ${res.leccionGuardadaEnMemoria}`);
  process.exit(0);
}

if (subcomando === "abrir") {
  const idxUrl = args.indexOf("--url");
  const urlCruda = idxUrl >= 0 && args[idxUrl + 1] ? args[idxUrl + 1] : "http://127.0.0.1:3840";
  const urlValida = validarUrlBucleLocal(urlCruda);
  if (!urlValida) {
    console.error("ERROR: solo se permiten direcciones locales (http://127.0.0.1 o http://localhost).");
    process.exit(2);
  }

  const tokenLocal = leerTokenSesionLocalSinImprimir();
  const urlSinSecreto = `${urlValida.origin}${urlValida.pathname}${urlValida.search}`;
  const urlConFicha = tokenLocal ? `${urlSinSecreto}#ficha=${encodeURIComponent(tokenLocal)}` : urlSinSecreto;
  const hayPantalla = Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
  const navegador = detectarNavegadorApp();

  if (!hayPantalla || !navegador) {
    const salida = {
      ok: true,
      abiertoEnVentana: false,
      url: urlSinSecreto,
      sesionLocalDetectada: Boolean(tokenLocal),
      motivo: !hayPantalla
        ? "Sin entorno gráfico activo (DISPLAY/WAYLAND_DISPLAY); abre la URL local en tu navegador."
        : "No se encontró navegador de escritorio; abre la URL local manualmente.",
    };
    if (enJson) {
      console.log(JSON.stringify(salida, null, 2));
    } else {
      console.log(`Esme disponible en ${urlSinSecreto} (sesión local: ${tokenLocal ? "lista" : "sin ficha"}).`);
      console.log(salida.motivo);
    }
    process.exit(0);
  }

  const spawnArgs = navegador.endsWith("xdg-open") ? [urlConFicha] : [`--app=${urlConFicha}`];
  const hijo = spawn(navegador, spawnArgs, {
    detached: true,
    stdio: "ignore",
    shell: false,
  });
  hijo.unref();

  if (enJson) {
    console.log(
      JSON.stringify(
        { ok: true, abiertoEnVentana: true, url: urlSinSecreto, sesionLocalDetectada: Boolean(tokenLocal) },
        null,
        2,
      ),
    );
  } else {
    console.log(`Ventana de Esme lanzada en ${urlSinSecreto} (sesión local protegida sin imprimir credenciales).`);
  }
  process.exit(0);
}

console.error(`Subcomando desconocido: «${subcomando}». Usa «esme --help».`);
process.exit(2);
