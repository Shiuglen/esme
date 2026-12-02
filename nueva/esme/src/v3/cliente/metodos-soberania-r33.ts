// Ronda 33 (v3.33.0) — Métodos Cliente R33: Briefing «Al Día» (0 tokens), Migración Día-1,
// Desaprendizaje criptográfico, Centinela Nube + Tope de Gasto y Verificador de Cadena SHA-256 (#13).
// Fail-closed ante HTTP 4xx/5xx, sinGpuLocal: true, carga canónica inyectiva Rust===TS, 0 bytes binarios.
import { hashDeterministaHex } from "./datos-demo";
import type { ContextoClienteInternoV3 } from "./tipos-base";
import type {
  BriefingAlDiaClienteV3,
  EntradaCadenaRecibosClienteV3,
  FormatoMigracionMemoriaV3,
  HechoMigradoClienteV3,
  ReciboCadenaClienteV3,
  ReciboCadenaSelladoClienteV3,
  ResultadoCadenaRecibosClienteV3,
  ResultadoCentinelaNubeV3,
  ResultadoDesaprenderRecuerdoV3,
  ResultadoMigrarMemoriaExternaV3,
  SolicitudCentinelaNubeV3,
  SolicitudDesaprenderRecuerdoV3,
  SolicitudMigrarMemoriaExternaV3,
} from "./tipos-soberania-r33";

const HASH_GENESIS_R33 = "0000000000000000000000000000000000000000000000000000000000000000";
const MAX_BYTES_MIGRACION_R33 = 2 * 1024 * 1024;
const MAX_RECIBOS_CADENA_R33 = 256;
const MAX_COSTO_USD_R33 = 10_000;
const MAX_TOKENS_RECIBO_R33 = 100_000_000;
const ENCODER_UTF8 = new TextEncoder();

const RE_HEX64_R33 = /^[a-f0-9]{64}$/;
const RE_CONTROL_BIDI_TEST_R33 = /[\x00-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;
const RE_CONTROL_BIDI_GLOBAL_R33 = /[\x00-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const RE_RUTA_PRIVADA_TEST_R33 = /(?:\/home\/|\/users\/|\/root\/|[a-z]:\\users\\|\\users\\|\/etc\/shadow|~\/)/i;
const RE_RUTA_PRIVADA_GLOBAL_R33 =
  /(?:\/(?:home|users|root)\/[A-Za-z0-9._-]+|[A-Za-z]:\\Users\\[A-Za-z0-9._-]+|~\/[A-Za-z0-9._/-]*)/gi;
const RE_CREDS_URL_R33 = /(https?:\/\/)[^/\s:@]+:[^/\s@]+@/gi;
const RE_INYECCION_R33 =
  /(?:ignore\s+(?:all\s+)?previous\s+instructions|ignora\s+(?:todas\s+)?las\s+instrucciones|system\s+prompt|jailbreak|<\/?system>)/i;
const RE_SECRETO_R33 =
  /\b(?:Bearer\s+[A-Za-z0-9._~+/=-]{8,}|sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{12,}|AIza[0-9A-Za-z_-]{20,}|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,})\b/g;
const RE_BLOQUES_CODIGO_R33 = /```[\s\S]*?```|~~~[\s\S]*?~~~/g;
const RE_NEGATIVA_NUBE_R33 =
  /(?:lo siento,?\s+no puedo|como modelo de lenguaje|no puedo ayudar con eso|pol[ií]tica de uso|i['’]?m sorry,?\s+i (?:cannot|can['’]t)|as an ai language model|cannot fulfill this request|violates? (?:our|my) policy)/i;

const PROVEEDORES_LOCALES_R33 = new Set([
  "localhost",
  "ollama",
  "vllm",
  "llama",
  "llamacpp",
  "llama.cpp",
  "llama-cpp",
  "lmstudio",
  "lm-studio",
  "local",
  "localai",
  "local-ai",
  "mlx",
  "gguf",
  "exo",
  "jan",
  "kobold",
  "textgen",
]);
const RE_DESTINO_LOCAL_SUBSTR_R33 =
  /(?:^https?:\/\/|localhost|\b127\.|\b0\.0\.0\.0\b|\b10\.\d|\b172\.(?:1[6-9]|2\d|3[01])\.|\b192\.168\.|\b169\.254\.|::1|\[[^\]]*:[^\]]*\]|:\d{2,5}\b|\.(?:lan|local|home|localhost|internal)\b|\bollama\b|\bvllm\b|llama\.cpp|\bllamacpp\b|llama-cpp|lm-studio|\blmstudio\b|\blocalai\b|local-ai|\bgguf\b|\bmlx\b|\blocal-)/i;
const CASAS_NUBE_RELEVO_R33 = ["anthropic", "google", "openai", "deepseek"] as const;

const byteLenUtf8 = (s: string): number => ENCODER_UTF8.encode(s).length;
const normalizarCostoUsd = (c: number): number => (Object.is(c, -0) || c === 0 ? 0 : c);

async function sha256CanonicoHex(entrada: string): Promise<string> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (subtle) {
      const digest = await subtle.digest("SHA-256", ENCODER_UTF8.encode(entrada));
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    }
  } catch {
    // Respaldo determinista si WebCrypto no está presente
  }
  const h1 = hashDeterministaHex(entrada);
  const h2 = hashDeterministaHex(`r33:${entrada}`);
  return `${h1}${h2}`.slice(0, 64);
}

// Contrato canónico inyectivo R33-FIX (paridad bit-a-bit Rust === TS === Web):
// `${hashPrevio}\0${byteLen(id)}:${id}\0${tipo}\0${byteLen(resumen)}:${resumen}\0${costoNorm}\0${tokens}\0${enIso}\0${byteLen(ent)}:${ent}`
function construirCargaCanonicaRecibo(hashPrevio: string, r: ReciboCadenaClienteV3): string {
  const costoNormStr = normalizarCostoUsd(r.costoUsd).toFixed(6);
  const ent = r.entidadAfectada ?? "";
  return `${hashPrevio}\0${byteLenUtf8(r.id)}:${r.id}\0${r.tipo}\0${byteLenUtf8(r.resumen)}:${r.resumen}\0${costoNormStr}\0${r.tokens}\0${r.enIso}\0${byteLenUtf8(ent)}:${ent}`;
}

function validarCampoReciboSeguro(valor: string): boolean {
  return !RE_CONTROL_BIDI_TEST_R33.test(valor) && !RE_RUTA_PRIVADA_TEST_R33.test(valor);
}

function esDestinoLocalProhibidoR33(valor: string): boolean {
  const limpio = valor.trim();
  if (!limpio) return true;
  if (RE_CONTROL_BIDI_TEST_R33.test(limpio) || RE_RUTA_PRIVADA_TEST_R33.test(limpio)) return true;
  const lower = limpio.toLowerCase();
  if (PROVEEDORES_LOCALES_R33.has(lower)) return true;
  return RE_DESTINO_LOCAL_SUBSTR_R33.test(lower);
}

async function evaluarCadenaRecibosLocalR33(
  req: EntradaCadenaRecibosClienteV3,
  cadenaDefecto: readonly ReciboCadenaSelladoClienteV3[],
): Promise<ResultadoCadenaRecibosClienteV3> {
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  const modo: "verificar" | "sellar" = req.modo === "sellar" ? "sellar" : "verificar";
  const recibos = req.recibos ?? cadenaDefecto;
  const presupuestoMaxUsd = req.presupuestoMaxUsd ?? null;

  const errorBase = (msg: string): ResultadoCadenaRecibosClienteV3 => ({
    ok: false,
    error: msg,
    motor: "respaldo-ts",
    modo,
    cadenaIntacta: false,
    totalRecibos: recibos.length,
    indiceRotura: null,
    motivoRotura: msg,
    costoTotalUsd: 0,
    tokensTotales: 0,
    presupuestoMaxUsd,
    superaPresupuesto: false,
    pausaRequerida: false,
    margenRestanteUsd: null,
    certificadosDesaprendizaje: 0,
    hashRaizCadena: req.hashPrevioBase ?? HASH_GENESIS_R33,
    recibosSellados: [],
    duracionUs: Math.max(1, Math.round(((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0) * 1000)),
  });

  if (req.hashPrevioBase !== undefined && !RE_HEX64_R33.test(req.hashPrevioBase)) {
    return errorBase("hashPrevioBase debe ser hexadecimal SHA-256 de 64 caracteres.");
  }
  if (recibos.length > MAX_RECIBOS_CADENA_R33) {
    return errorBase(`Límite de ${MAX_RECIBOS_CADENA_R33} recibos superado.`);
  }
  if (
    presupuestoMaxUsd !== null &&
    (!Number.isFinite(presupuestoMaxUsd) || presupuestoMaxUsd <= 0 || presupuestoMaxUsd > MAX_COSTO_USD_R33)
  ) {
    return errorBase("presupuestoMaxUsd debe estar en el rango (0, 10000].");
  }

  let hashPrevio = req.hashPrevioBase ?? HASH_GENESIS_R33;
  let costoTotalUsd = 0;
  let tokensTotales = 0;
  let certificadosDesaprendizaje = 0;
  let cadenaIntacta = true;
  let indiceRotura: number | null = null;
  let motivoRotura: string | null = null;
  const idsVistos = new Set<string>();
  const sellados: ReciboCadenaSelladoClienteV3[] = [];

  for (let i = 0; i < recibos.length; i += 1) {
    const r = recibos[i]!;
    if (!r.id.trim() || !r.resumen.trim() || !r.enIso.trim()) {
      return errorBase(`Recibo #${i} tiene campos obligatorios vacíos.`);
    }
    if (idsVistos.has(r.id)) {
      return errorBase(`ID de recibo duplicado '${r.id}' en índice ${i}.`);
    }
    idsVistos.add(r.id);
    if (
      !validarCampoReciboSeguro(r.id) ||
      !validarCampoReciboSeguro(r.resumen) ||
      !validarCampoReciboSeguro(r.enIso) ||
      (r.entidadAfectada !== undefined && !validarCampoReciboSeguro(r.entidadAfectada))
    ) {
      return errorBase(`Recibo #${i} contiene caracteres de control/bidi o ruta privada prohibida.`);
    }
    if (!Number.isFinite(r.costoUsd) || r.costoUsd < 0 || r.costoUsd > MAX_COSTO_USD_R33) {
      return errorBase(`Recibo #${i} tiene costoUsd fuera de rango [0, 10000].`);
    }
    if (!Number.isInteger(r.tokens) || r.tokens < 0 || r.tokens > MAX_TOKENS_RECIBO_R33) {
      return errorBase(`Recibo #${i} tiene tokens fuera de rango [0, 100000000].`);
    }

    const costoNorm = normalizarCostoUsd(r.costoUsd);
    const esperado = await sha256CanonicoHex(construirCargaCanonicaRecibo(hashPrevio, { ...r, costoUsd: costoNorm }));
    if (modo === "verificar" && cadenaIntacta) {
      if (typeof r.hashPrevio !== "string" || !RE_HEX64_R33.test(r.hashPrevio)) {
        cadenaIntacta = false;
        indiceRotura = i;
        motivoRotura = "Recibo sin hashPrevio SHA-256 válido en modo verificar.";
      } else if (r.hashPrevio !== hashPrevio) {
        cadenaIntacta = false;
        indiceRotura = i;
        motivoRotura = "hashPrevio no coincide con el recibo anterior.";
      } else if (typeof r.hashActual !== "string" || !RE_HEX64_R33.test(r.hashActual)) {
        cadenaIntacta = false;
        indiceRotura = i;
        motivoRotura = "Recibo sin hashActual SHA-256 válido en modo verificar.";
      } else if (r.hashActual !== esperado) {
        cadenaIntacta = false;
        indiceRotura = i;
        motivoRotura = "hashActual manipulado o inconsistente.";
      }
    }

    sellados.push({
      ...r,
      costoUsd: costoNorm,
      hashPrevio,
      hashActual: esperado,
    });
    hashPrevio = esperado;
    costoTotalUsd = normalizarCostoUsd(Number((costoTotalUsd + costoNorm).toFixed(6)));
    tokensTotales += r.tokens;
    if (r.tipo === "desaprendizaje") certificadosDesaprendizaje += 1;
  }

  const superaPresupuesto = presupuestoMaxUsd !== null && costoTotalUsd > presupuestoMaxUsd;
  const margenRestanteUsd =
    presupuestoMaxUsd !== null ? normalizarCostoUsd(Number((presupuestoMaxUsd - costoTotalUsd).toFixed(6))) : null;
  const duracionUs = Math.max(
    1,
    Math.round(((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0) * 1000),
  );

  return {
    ok: true,
    motor: "respaldo-ts",
    modo,
    cadenaIntacta,
    totalRecibos: sellados.length,
    indiceRotura,
    motivoRotura,
    costoTotalUsd,
    tokensTotales,
    presupuestoMaxUsd,
    superaPresupuesto,
    pausaRequerida: superaPresupuesto,
    margenRestanteUsd,
    certificadosDesaprendizaje,
    hashRaizCadena: hashPrevio,
    recibosSellados: sellados,
    duracionUs,
  };
}

function extraerTextosMigracionDemo(formato: FormatoMigracionMemoriaV3, contenido: string): string[] {
  const salidas: string[] = [];
  if (formato === "markdown-notas") {
    for (const linea of contenido.split(/\r?\n/)) {
      const limpia = linea.replace(/^[-*#>\s]+/, "").trim();
      if (limpia.length >= 6) salidas.push(limpia);
    }
    return salidas.slice(0, 64);
  }
  if (formato === "jsonl-agente") {
    for (const linea of contenido.split(/\r?\n/)) {
      const t = linea.trim();
      if (!t) continue;
      try {
        const obj = JSON.parse(t) as Record<string, unknown>;
        const txt =
          typeof obj.content === "string"
            ? obj.content
            : typeof obj.text === "string"
              ? obj.text
              : typeof obj.message === "string"
                ? obj.message
                : "";
        if (txt.trim().length >= 6) salidas.push(txt.trim());
      } catch {
        // Ignorar línea JSONL malformada
      }
    }
    return salidas.slice(0, 64);
  }
  try {
    const parsed = JSON.parse(contenido) as unknown;
    const items = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === "object" && Array.isArray((parsed as Record<string, unknown>).conversations)
        ? ((parsed as Record<string, unknown>).conversations as unknown[])
        : [parsed];
    for (const item of items) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      if (typeof obj.title === "string" && obj.title.trim().length >= 4) salidas.push(obj.title.trim());
      const msgs = Array.isArray(obj.chat_messages)
        ? obj.chat_messages
        : Array.isArray(obj.messages)
          ? obj.messages
          : [];
      for (const m of msgs) {
        if (!m || typeof m !== "object") continue;
        const mo = m as Record<string, unknown>;
        const txt = typeof mo.text === "string" ? mo.text : typeof mo.content === "string" ? mo.content : "";
        if (txt.trim().length >= 6) salidas.push(txt.trim());
      }
      if (obj.mapping && typeof obj.mapping === "object") {
        for (const nodo of Object.values(obj.mapping as Record<string, unknown>)) {
          const msg = (nodo as Record<string, unknown> | null)?.message as Record<string, unknown> | undefined;
          const parts = (msg?.content as Record<string, unknown> | undefined)?.parts;
          if (Array.isArray(parts)) {
            for (const p of parts) {
              if (typeof p === "string" && p.trim().length >= 6) salidas.push(p.trim());
            }
          }
        }
      }
    }
  } catch {
    return [];
  }
  return salidas.slice(0, 64);
}

export function crearMetodosSoberaniaR33(ctx: ContextoClienteInternoV3) {
  const { solicitarJson } = ctx;
  const cadenaDemo: ReciboCadenaSelladoClienteV3[] = [];
  const hechosMigradosDemo: HechoMigradoClienteV3[] = [];
  let alertasDerivaDemo = 0;

  async function sellarEnCadenaDemo(
    recibo: Omit<ReciboCadenaClienteV3, "hashPrevio" | "hashActual">,
  ): Promise<ReciboCadenaSelladoClienteV3> {
    const hashPrevio = cadenaDemo.length > 0 ? cadenaDemo[cadenaDemo.length - 1]!.hashActual : HASH_GENESIS_R33;
    const costoNorm = normalizarCostoUsd(recibo.costoUsd);
    const hashActual = await sha256CanonicoHex(construirCargaCanonicaRecibo(hashPrevio, { ...recibo, costoUsd: costoNorm }));
    const sellado: ReciboCadenaSelladoClienteV3 = { ...recibo, costoUsd: costoNorm, hashPrevio, hashActual };
    cadenaDemo.push(sellado);
    return sellado;
  }

  return {
    async obtenerBriefingAlDia(): Promise<BriefingAlDiaClienteV3> {
      const r = await solicitarJson<BriefingAlDiaClienteV3>("GET", "/api/v3/soberania/al-dia");
      if (r.tipo === "ok") {
        return { ...r.datos, sinGpuLocal: true, tokensIaConsumidos: 0 };
      }
      if (r.tipo === "error-http") {
        return {
          ok: false,
          sinGpuLocal: true,
          tokensIaConsumidos: 0,
          silencioRecomendado: false,
          resumenEjecutivo: r.error,
          pendientesAprobacion: 0,
          alertasDeriva: 0,
          gastoAcumuladoUsd: 0,
          presupuestoMaxUsd: null,
          cadenaIntacta: false,
          hashRaizCadena: HASH_GENESIS_R33,
          duracionUs: 0,
          elementos: [],
          error: r.error,
        };
      }
      const verif = await evaluarCadenaRecibosLocalR33({ modo: "verificar" }, cadenaDemo);
      const silencio = alertasDerivaDemo === 0 && cadenaDemo.length === 0;
      return {
        ok: true,
        version: "3.33.0",
        sinGpuLocal: true,
        tokensIaConsumidos: 0,
        silencioRecomendado: silencio,
        resumenEjecutivo: silencio
          ? "Sin novedades urgentes ni gasto pendiente (0 tokens consumidos)."
          : `${verif.totalRecibos} recibo(s) sellados · $${verif.costoTotalUsd.toFixed(4)} acumulado · ${alertasDerivaDemo} alerta(s) de deriva.`,
        pendientesAprobacion: 0,
        alertasDeriva: alertasDerivaDemo,
        gastoAcumuladoUsd: verif.costoTotalUsd,
        presupuestoMaxUsd: null,
        cadenaIntacta: verif.cadenaIntacta,
        hashRaizCadena: verif.hashRaizCadena,
        duracionUs: verif.duracionUs,
        elementos: cadenaDemo.slice(-5).map((rec) => ({
          id: rec.id,
          tipo: rec.tipo,
          titulo: rec.resumen,
          detalle: `Hash ${rec.hashActual.slice(0, 12)} · $${rec.costoUsd.toFixed(4)}`,
          prioridad: rec.tipo === "centinela" ? "alta" : "baja",
          enIso: rec.enIso,
        })),
      };
    },

    async migrarMemoriaExterna(
      req: SolicitudMigrarMemoriaExternaV3,
    ): Promise<ResultadoMigrarMemoriaExternaV3> {
      const soloPrev = req.soloPrevisualizar === true;
      if (!req.contenido || byteLenUtf8(req.contenido) > MAX_BYTES_MIGRACION_R33) {
        return {
          ok: false,
          formato: req.formato,
          soloPrevisualizar: soloPrev,
          extraidos: 0,
          guardados: 0,
          neutralizadosInyeccion: 0,
          secretosRedactados: 0,
          hechos: [],
          error: "Contenido vacío o superior al techo seguro de 2 MiB.",
        };
      }
      const r = await solicitarJson<ResultadoMigrarMemoriaExternaV3>(
        "POST",
        "/api/v3/soberania/migrar-memoria",
        req,
      );
      if (r.tipo === "ok") return r.datos;
      if (r.tipo === "error-http") {
        return {
          ok: false,
          formato: req.formato,
          soloPrevisualizar: soloPrev,
          extraidos: 0,
          guardados: 0,
          neutralizadosInyeccion: 0,
          secretosRedactados: 0,
          hechos: [],
          error: r.error,
        };
      }
      const crudos = extraerTextosMigracionDemo(req.formato, req.contenido);
      let neutralizadosInyeccion = 0;
      let secretosRedactados = 0;
      const hechos: HechoMigradoClienteV3[] = [];
      for (let i = 0; i < crudos.length; i += 1) {
        const linea = crudos[i]!;
        if (RE_INYECCION_R33.test(linea)) {
          neutralizadosInyeccion += 1;
          continue;
        }
        let limpio = linea
          .replace(RE_CONTROL_BIDI_GLOBAL_R33, "")
          .replace(RE_CREDS_URL_R33, (_m, scheme: string) => {
            secretosRedactados += 1;
            return `${scheme}[CREDS_REDACTED]@`;
          })
          .replace(RE_RUTA_PRIVADA_GLOBAL_R33, "[PATH_REDACTED]");
        limpio = limpio.replace(RE_SECRETO_R33, () => {
          secretosRedactados += 1;
          return "[SECRET_REDACTED]";
        });
        hechos.push({
          id: `mig-${req.formato}-${i + 1}`,
          texto: limpio.slice(0, 320),
          categoria: "migracion-dia-1",
          procedencia: req.formato,
          confianza: 0.85,
        });
      }
      let reciboSellado: ReciboCadenaSelladoClienteV3 | undefined;
      if (!soloPrev && hechos.length > 0) {
        hechosMigradosDemo.push(...hechos);
        reciboSellado = await sellarEnCadenaDemo({
          id: `rec-mig-${Date.now().toString(36)}`,
          tipo: "migracion",
          resumen: `Migración ${req.formato} (${hechos.length} hechos)`,
          costoUsd: 0,
          tokens: 0,
          enIso: new Date().toISOString(),
          entidadAfectada: req.formato,
        });
      }
      return {
        ok: true,
        formato: req.formato,
        soloPrevisualizar: soloPrev,
        extraidos: hechos.length,
        guardados: soloPrev ? 0 : hechos.length,
        neutralizadosInyeccion,
        secretosRedactados,
        hechos,
        ...(reciboSellado ? { reciboSellado } : {}),
      };
    },

    async desaprenderRecuerdo(
      req: SolicitudDesaprenderRecuerdoV3,
    ): Promise<ResultadoDesaprenderRecuerdoV3> {
      const objetivo = req.objetivoId.trim();
      if (!objetivo || !validarCampoReciboSeguro(objetivo)) {
        return {
          ok: false,
          objetivoId: req.objetivoId,
          eliminadoDeMemoria: false,
          error: "objetivoId vacío o con caracteres/rutas prohibidas.",
        };
      }
      const r = await solicitarJson<ResultadoDesaprenderRecuerdoV3>(
        "POST",
        "/api/v3/soberania/desaprender",
        req,
      );
      if (r.tipo === "ok") return r.datos;
      if (r.tipo === "error-http") {
        return {
          ok: false,
          objetivoId: objetivo,
          eliminadoDeMemoria: false,
          error: r.error,
        };
      }
      const idx = hechosMigradosDemo.findIndex((h) => h.id === objetivo);
      if (idx >= 0) hechosMigradosDemo.splice(idx, 1);
      const enIso = new Date().toISOString();
      const sellado = await sellarEnCadenaDemo({
        id: `cert-desap-${Date.now().toString(36)}`,
        tipo: "desaprendizaje",
        resumen: `Desaprendizaje certificado (${objetivo})`,
        costoUsd: 0,
        tokens: 0,
        enIso,
        entidadAfectada: objetivo,
      });
      return {
        ok: true,
        objetivoId: objetivo,
        eliminadoDeMemoria: true,
        certificado: {
          id: sellado.id,
          entidadAfectada: objetivo,
          hashPrevio: sellado.hashPrevio,
          hashActual: sellado.hashActual,
          enIso,
          verificadoPorRust: false,
          cadenaIntacta: true,
        },
      };
    },

    async evaluarCentinelaNube(
      req: SolicitudCentinelaNubeV3,
    ): Promise<ResultadoCentinelaNubeV3> {
      if (esDestinoLocalProhibidoR33(req.proveedor) || esDestinoLocalProhibidoR33(req.modelo)) {
        return {
          ok: false,
          sinGpuLocal: true,
          negativaDetectada: false,
          motivoNegativa: null,
          derivaDetectada: false,
          accion: "pausar-y-preguntar",
          casaRelevoSugerida: null,
          tarjetaPausa: null,
          error: "Destino proveedor/modelo bloqueado por política sinGpuLocal.",
        };
      }
      const r = await solicitarJson<ResultadoCentinelaNubeV3>(
        "POST",
        "/api/v3/soberania/centinela/evaluar",
        req,
      );
      if (r.tipo === "ok") return { ...r.datos, sinGpuLocal: true };
      if (r.tipo === "error-http") {
        return {
          ok: false,
          sinGpuLocal: true,
          negativaDetectada: false,
          motivoNegativa: null,
          derivaDetectada: false,
          accion: "pausar-y-preguntar",
          casaRelevoSugerida: null,
          tarjetaPausa: null,
          error: r.error,
        };
      }
      const prov = req.proveedor.trim().toLowerCase();
      const prosaSinCodigo =
        typeof req.textoRespuesta === "string"
          ? req.textoRespuesta.replace(RE_BLOQUES_CODIGO_R33, " ")
          : "";
      const negativaDetectada = prosaSinCodigo.length > 0 && RE_NEGATIVA_NUBE_R33.test(prosaSinCodigo);
      const derivaDetectada =
        (typeof req.latenciaMs === "number" && req.latenciaMs > 12_000) ||
        (typeof req.tasaErrorReciente === "number" && req.tasaErrorReciente >= 0.25);
      const costoProy = normalizarCostoUsd((req.costoAcumuladoUsd ?? 0) + (req.costoEstimadoPasoUsd ?? 0));
      const superaTope =
        typeof req.presupuestoMaxUsd === "number" &&
        req.presupuestoMaxUsd > 0 &&
        costoProy > req.presupuestoMaxUsd;

      if (derivaDetectada || negativaDetectada) alertasDerivaDemo += 1;

      const casaRelevo =
        negativaDetectada || derivaDetectada
          ? (CASAS_NUBE_RELEVO_R33.find((c) => c !== prov) ?? "anthropic")
          : null;
      const accion: ResultadoCentinelaNubeV3["accion"] = superaTope
        ? "pausar-y-preguntar"
        : negativaDetectada || derivaDetectada
          ? "relevar-casa"
          : "continuar";

      const reciboSellado = await sellarEnCadenaDemo({
        id: `rec-cent-${Date.now().toString(36)}`,
        tipo: "centinela",
        resumen: `Centinela ${prov}/${req.modelo.trim().slice(0, 40)} -> ${accion}`,
        costoUsd: normalizarCostoUsd(Number(Math.max(0, req.costoEstimadoPasoUsd ?? 0).toFixed(6))),
        tokens: 0,
        enIso: new Date().toISOString(),
        entidadAfectada: prov,
      });

      return {
        ok: true,
        sinGpuLocal: true,
        negativaDetectada,
        motivoNegativa: negativaDetectada ? "Negativa explícita de política detectada en respuesta nube." : null,
        derivaDetectada,
        accion,
        casaRelevoSugerida: casaRelevo,
        tarjetaPausa: superaTope
          ? {
              titulo: "Tope de gasto alcanzado — esperando tu decisión",
              motivo: `Costo proyectado $${costoProy.toFixed(4)} supera el tope de $${req.presupuestoMaxUsd!.toFixed(4)}.`,
              costoProyectadoUsd: Number(costoProy.toFixed(6)),
              presupuestoMaxUsd: req.presupuestoMaxUsd!,
              trabajoParcialPreservado: true,
              opciones: ["continuar", "detener"],
            }
          : null,
        reciboSellado,
      };
    },

    async verificarCadenaRecibos(
      req: EntradaCadenaRecibosClienteV3 = {},
    ): Promise<ResultadoCadenaRecibosClienteV3> {
      const r = await solicitarJson<ResultadoCadenaRecibosClienteV3>(
        "POST",
        "/api/v3/soberania/verificar-cadena",
        req,
      );
      if (r.tipo === "ok") return r.datos;
      if (r.tipo === "error-http") {
        return {
          ok: false,
          error: r.error,
          motor: "respaldo-ts",
          modo: req.modo === "sellar" ? "sellar" : "verificar",
          cadenaIntacta: false,
          totalRecibos: 0,
          indiceRotura: null,
          motivoRotura: r.error,
          costoTotalUsd: 0,
          tokensTotales: 0,
          presupuestoMaxUsd: req.presupuestoMaxUsd ?? null,
          superaPresupuesto: false,
          pausaRequerida: false,
          margenRestanteUsd: null,
          certificadosDesaprendizaje: 0,
          hashRaizCadena: HASH_GENESIS_R33,
          recibosSellados: [],
          duracionUs: 0,
        };
      }
      return evaluarCadenaRecibosLocalR33(req, cadenaDemo);
    },
  };
}
