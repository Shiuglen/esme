#!/usr/bin/env node
/**
 * CLI local `esme-video` — Absorbe cualquier video de YouTube en < 2s vía Innertube ANDROID
 * (0 cookies, 0 HTTP 429 de yt-dlp, citas exactas [MM:SS] y puntos clave destilados).
 * Uso: node bin/esme-video.mjs <URL_O_ID> [--json] [--lang en|es]
 */
import { register } from "tsx/esm/api";

register();
const { absorberVideoYoutubeProfundo } = await import("../src/navegador-ia/absorbedor-video-profundo.ts");

const args = process.argv.slice(2);
const urlOId = args.find((a) => !a.startsWith("--")) ?? "";
const enJson = args.includes("--json");
const idxLang = args.indexOf("--lang");
const idioma = idxLang >= 0 && args[idxLang + 1] ? args[idxLang + 1] : "en";

if (!urlOId) {
  console.error("Uso: esme-video <url-o-id-youtube> [--lang en|es] [--json]");
  process.exit(2);
}

const res = await absorberVideoYoutubeProfundo({ urlOId, idiomaPreferido: idioma });
if (enJson) {
  console.log(JSON.stringify(res, null, 2));
} else if (!res.ok) {
  console.error(`ERROR: ${res.motivo}`);
  process.exit(1);
} else {
  console.log(`# ${res.titulo}`);
  console.log(`Canal: ${res.canal} · Duración: ${res.duracionSeg}s · Idioma: ${res.idioma} · SHA-256: ${res.sha256.slice(0, 16)}`);
  console.log("\n## Puntos clave citables");
  for (const p of res.puntosClave) console.log(`- ${p}`);
  console.log(`\n(${res.segmentos.length} segmentos absorbidos · usa --json para volcado completo)`);
}
