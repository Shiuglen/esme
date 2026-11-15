const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]

export function plural(n: number, uno: string, varios: string): string {
  return n === 1 ? uno : varios
}

export function usosEnLlano(n: number): string {
  return n > 0 ? `${n} ${plural(n, "uso", "usos")}` : "Sin estrenar"
}

/** «2026-11-15» → «15 nov». La fecha exacta no caduca; «hoy» sí. */
export function fechaCorta(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  if (!m) return ""
  return `${Number(m[3])} ${MESES[Number(m[2]) - 1] ?? ""}`
}

/** «2026-11-15 01:42» → «15 nov 2026, 01:42». */
export function fechaLarga(texto: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}:\d{2}))?/.exec(texto)
  if (!m) return texto
  const dia = `${Number(m[3])} ${MESES[Number(m[2]) - 1] ?? ""} ${m[1]}`
  return m[4] ? `${dia}, ${m[4]}` : dia
}

/** Siglas que se escriben como siglas («Ai evaluation» → «AI evaluation»). */
const SIGLAS: Record<string, string> = {
  ai: "AI", adr: "ADR", adrs: "ADRs", api: "API", ui: "UI", ux: "UX", mcp: "MCP", seo: "SEO", sdk: "SDK", cli: "CLI",
  ci: "CI", cd: "CD", pr: "PR", prs: "PRs", qa: "QA", tdd: "TDD", gdpr: "GDPR", pdf: "PDF", sql: "SQL", ml: "ML",
  llm: "LLM", rag: "RAG", e2e: "E2E", json: "JSON", css: "CSS", html: "HTML", url: "URL", aws: "AWS", crm: "CRM",
  nda: "NDA", dsar: "DSAR", dpia: "DPIA", ropa: "ROPA", dpa: "DPA", oas: "OAS", ado: "ADO", ag2: "AG2", a2a: "A2A",
  b2b: "B2B", iam: "IAM", sox: "SOX", urp: "URP", birp: "BIRP", gtk: "GTK", hf: "HF", mvp: "MVP", pqc: "PQC",
  hw: "HW", sw: "SW", sre: "SRE", cto: "CTO", dba: "DBA", sde: "SDE", aso: "ASO", qml: "QML", gsap: "GSAP",
  docx: "DOCX", pptx: "PPTX", xlsx: "XLSX", ios: "iOS", a11y: "a11y", i18n: "i18n",
}

/** «account-research» → «Account research»; «ai-evaluation» → «AI evaluation». El nombre exacto se enseña aparte. */
export function legible(identificador: string): string {
  const palabras = identificador.replace(/^_+/, "").replace(/[-_]+/g, " ").trim().split(/\s+/).filter(Boolean)
  if (!palabras.length) return identificador
  return palabras
    .map((p, i) => SIGLAS[p.toLowerCase()] ?? (i === 0 ? p.charAt(0).toUpperCase() + p.slice(1) : p))
    .join(" ")
}

/** La inicial de la pieza sin imagen. Si el nombre empieza por cifra, el número (hasta dos): «10X Team» → «10». */
export function inicial(nombre: string): string {
  const cifra = /^\s*(\d{1,2})/.exec(nombre)
  if (cifra) return cifra[1]
  const m = /\p{L}/u.exec(nombre)
  return (m ? m[0] : "·").toUpperCase()
}

/** Lo que no puede quedar colgando al final de un corte. */
const COLGANTE = /[\s,;:—–\-([«"']+$/

/** La primera frase entera de un texto, sin el punto final. */
export function primeraFrase(texto: string): string {
  const t = texto.replace(/…$/, "").trim()
  let f = /^(.+?[.!?])(?=\s|$)/.exec(t)?.[1] ?? t
  // «e.g.» y otras abreviaturas: una frase tan corta no es la idea entera.
  if (f.length < 24 && t.length > f.length) f = /^(.+?[.!?]\s+.+?[.!?])(?=\s|$)/.exec(t)?.[1] ?? t
  return f.replace(/\.$/, "").replace(COLGANTE, "")
}

/**
 * Una idea que cabe en `tope` caracteres: la primera frase y, si aún es larga, hasta su última pausa.
 * Se corta por frases y pausas, nunca a media palabra ni dejando un signo colgado; los puntos suspensivos
 * solo aparecen cuando lo que queda fuera es parte de la misma idea.
 */
export function fraseCorta(texto: string, tope = 110): string {
  const f = primeraFrase(texto)
  if (f.length <= tope) return f
  const trozo = f.slice(0, tope + 1)
  const pausa = Math.max(
    trozo.lastIndexOf(": "),
    trozo.lastIndexOf(". "),
    trozo.lastIndexOf("; "),
    trozo.lastIndexOf(" — "),
    trozo.lastIndexOf(" – "),
    trozo.lastIndexOf(" - "),
    trozo.lastIndexOf(" ("),
  )
  if (pausa >= 28) return trozo.slice(0, pausa).replace(COLGANTE, "")
  const coma = trozo.lastIndexOf(", ")
  if (coma >= Math.min(44, tope * 0.5)) return trozo.slice(0, coma).replace(COLGANTE, "") + "…"
  return trozo.slice(0, Math.max(trozo.lastIndexOf(" "), 1)).replace(COLGANTE, "") + "…"
}

/** El léeme llega aplanado: se le quitan los restos de tablas y reglas. */
export function limpiaLeeme(texto: string, id: string): string {
  let t = texto
    .replace(/[-=|_*#`>]{2,}/g, " ")
    .replace(/\s[|*#>]\s/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  if (t.toLowerCase().startsWith(id.toLowerCase())) t = t.slice(id.length).trim()
  return t
}

export function dominio(url: string): string {
  try {
    const u = new URL(url)
    const ruta = u.pathname.replace(/\/$/, "")
    return (u.hostname.replace(/^www\./, "") + ruta).slice(0, 44)
  } catch {
    return url
  }
}
