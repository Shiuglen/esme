// Esme v5.0 Lab — Motor de Parches Quirúrgicos Instantáneos (0 ms, 0 tokens LLM) sobre Artefactos HTML/SVG.
// Permite editar texto, color o escala directamente sobre el elemento señalado con `Apuntar`
// manteniendo validación fail-closed (sin <script>, sin on*=, sin javascript:, sin caracteres bidi/control).

const RE_CTRL_BIDI = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;
const RE_HEX_COLOR = /^#[0-9a-fA-F]{3,8}$/;
const RE_TAG_SEGURA = /^[a-z][a-z0-9]{0,15}$/;
const RE_ID_SEGURO = /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/;

export interface SolicitudParcheQuirurgicoV4 {
  readonly codigo: string;
  readonly tag?: string;
  readonly selector?: string;
  readonly textoActual?: string;
  readonly nuevoTexto?: string;
  readonly colorTexto?: string;
  readonly escalaPorcentaje?: number;
}

export interface ResultadoParcheQuirurgicoV4 {
  readonly ok: boolean;
  readonly codigoActualizado: string;
  readonly resumen: string;
}

function escaparHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escaparRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extraerIdDeSelector(selector?: string): string | null {
  if (!selector) return null;
  const partes = selector.split(">").map((p) => p.trim());
  const ultima = partes[partes.length - 1] ?? "";
  const m = /#([a-zA-Z][a-zA-Z0-9_-]{0,63})$/.exec(ultima);
  return m?.[1] && RE_ID_SEGURO.test(m[1]) ? m[1] : null;
}

function inyectarEstiloInlineEnApertura(apertura: string, reglasCss: string): string {
  if (!reglasCss) return apertura;
  const mStyle = /\bstyle\s*=\s*"([^"]*)"/i.exec(apertura);
  if (mStyle) {
    const prev = (mStyle[1] ?? "").trim().replace(/;+$/, "");
    const combinado = prev ? `${prev}; ${reglasCss}` : reglasCss;
    return `${apertura.slice(0, mStyle.index)}style="${combinado}"${apertura.slice(mStyle.index + mStyle[0].length)}`;
  }
  const posCierre = apertura.endsWith("/>") ? apertura.length - 2 : apertura.length - 1;
  return `${apertura.slice(0, posCierre)} style="${reglasCss}"${apertura.slice(posCierre)}`;
}

/** Aplica un parche determinista y seguro sobre el elemento HTML/SVG señalado en vivo. */
export function aplicarParcheQuirurgicoHtmlV4(sol: SolicitudParcheQuirurgicoV4): ResultadoParcheQuirurgicoV4 {
  const { codigo } = sol;
  if (!codigo.trim()) return { ok: false, codigoActualizado: codigo, resumen: "Código vacío." };

  if (sol.nuevoTexto !== undefined && RE_CTRL_BIDI.test(sol.nuevoTexto)) {
    return { ok: false, codigoActualizado: codigo, resumen: "Texto rechazado por caracteres de control o bidi." };
  }
  if (sol.colorTexto && !RE_HEX_COLOR.test(sol.colorTexto.trim())) {
    return { ok: false, codigoActualizado: codigo, resumen: "Color inválido (solo formato hexadecimal #RGB/#RRGGBB)." };
  }

  const reglas: string[] = [];
  if (sol.colorTexto && RE_HEX_COLOR.test(sol.colorTexto.trim())) {
    reglas.push(`color:${sol.colorTexto.trim()}`);
  }
  if (typeof sol.escalaPorcentaje === "number" && Number.isFinite(sol.escalaPorcentaje) && sol.escalaPorcentaje !== 100) {
    const clamped = Math.max(70, Math.min(180, Math.round(sol.escalaPorcentaje)));
    reglas.push(`font-size:${clamped}%`);
  }
  const reglasCss = reglas.join("; ");
  const textoNuevoSeguro = sol.nuevoTexto !== undefined && sol.nuevoTexto.trim() ? escaparHtml(sol.nuevoTexto.trim().slice(0, 240)) : null;

  if (!textoNuevoSeguro && !reglasCss) {
    return { ok: false, codigoActualizado: codigo, resumen: "Sin cambios que aplicar." };
  }

  const tag = sol.tag && RE_TAG_SEGURA.test(sol.tag.toLowerCase()) ? sol.tag.toLowerCase() : null;
  const idObj = extraerIdDeSelector(sol.selector);

  // 1) Coincidencia exacta por id (más precisa, e.g. h1#titulo-roi)
  if (idObj) {
    const reId = new RegExp(`(<${tag ?? "[a-z][a-z0-9]*"}\\b[^>]*\\bid\\s*=\\s*["']${escaparRegex(idObj)}["'][^>]*>)([\\s\\S]{0,600}?)(<\\/${tag ?? "[a-z][a-z0-9]*"}\\s*>)`, "i");
    const m = reId.exec(codigo);
    if (m && m[1] && m[3]) {
      const nuevaApertura = inyectarEstiloInlineEnApertura(m[1], reglasCss);
      const nuevoCuerpo = textoNuevoSeguro ?? m[2] ?? "";
      const actualizado = `${codigo.slice(0, m.index)}${nuevaApertura}${nuevoCuerpo}${m[3]}${codigo.slice(m.index + m[0].length)}`;
      return {
        ok: true,
        codigoActualizado: actualizado,
        resumen: `Parche quirúrgico aplicado a #${idObj} (0 ms).`,
      };
    }
  }

  // 2) Coincidencia por etiqueta + texto actual
  const textoActualLimpio = (sol.textoActual ?? "").replace(/\s+/g, " ").trim();
  if (tag && textoActualLimpio.length >= 2) {
    const reTagTexto = new RegExp(`(<${tag}\\b[^>]*>)(\\s*${escaparRegex(textoActualLimpio)}\\s*)(<\\/${tag}\\s*>)`, "i");
    const m = reTagTexto.exec(codigo);
    if (m && m[1] && m[3]) {
      const nuevaApertura = inyectarEstiloInlineEnApertura(m[1], reglasCss);
      const nuevoCuerpo = textoNuevoSeguro ?? m[2] ?? "";
      const actualizado = `${codigo.slice(0, m.index)}${nuevaApertura}${nuevoCuerpo}${m[3]}${codigo.slice(m.index + m[0].length)}`;
      return {
        ok: true,
        codigoActualizado: actualizado,
        resumen: `Parche quirúrgico aplicado a <${tag}> (0 ms).`,
      };
    }
  }

  // 3) Coincidencia por primera aparición del texto visible fuera de tags
  if (textoActualLimpio.length >= 3 && textoNuevoSeguro) {
    const reTexto = new RegExp(`(>\\s*)(${escaparRegex(textoActualLimpio)})(\\s*<)`, "i");
    const m = reTexto.exec(codigo);
    if (m) {
      const actualizado = `${codigo.slice(0, m.index)}${m[1]}${textoNuevoSeguro}${m[3]}${codigo.slice(m.index + m[0].length)}`;
      return {
        ok: true,
        codigoActualizado: actualizado,
        resumen: "Texto sustituido quirúrgicamente (0 ms).",
      };
    }
  }

  // 4) Solo estilo sobre primera etiqueta coincidente
  if (tag && reglasCss) {
    const reSoloTag = new RegExp(`(<${tag}\\b[^>]*>)`, "i");
    const m = reSoloTag.exec(codigo);
    if (m && m[1]) {
      const nuevaApertura = inyectarEstiloInlineEnApertura(m[1], reglasCss);
      const actualizado = `${codigo.slice(0, m.index)}${nuevaApertura}${codigo.slice(m.index + m[0].length)}`;
      return {
        ok: true,
        codigoActualizado: actualizado,
        resumen: `Estilo aplicado quirúrgicamente a <${tag}> (0 ms).`,
      };
    }
  }

  return { ok: false, codigoActualizado: codigo, resumen: "No se encontró el nodo exacto en el HTML; usa «Aplicar con IA»." };
}
