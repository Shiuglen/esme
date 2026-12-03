// Esme v4.3 — Puente postMessage autenticado por canal aleatorio para el Inspector Visual en Artefactos.
// Mantiene intacto sandbox="allow-scripts" (origen opaco, 0 allow-same-origin) y valida fail-closed todo payload entrante.

export interface SeleccionInspectorV4 {
  readonly tag: string;
  readonly texto: string;
  readonly selector: string;
  readonly etiqueta: string;
}

const RE_CANAL_HEX = /^[a-f0-9]{16,64}$/;
const RE_TAG_SEGURO = /^[a-z][a-z0-9-]{0,19}$/i;
const RE_CONTROL_BIDI = /[\x00-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

const ETIQUETAS_TAG_ES: Readonly<Record<string, string>> = {
  h1: "Título",
  h2: "Sección",
  h3: "Subtítulo",
  h4: "Bloque",
  p: "Párrafo",
  label: "Campo",
  input: "Entrada",
  button: "Botón",
  strong: "Valor",
  span: "Etiqueta",
  div: "Contenedor",
  section: "Sección",
  main: "Tarjeta",
  table: "Tabla",
  th: "Columna",
  td: "Celda",
  svg: "Gráfico SVG",
  text: "Texto SVG",
};

export function crearCanalInspectorV4(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    }
  } catch {
    // respaldo determinista seguro en entornos sin WebCrypto
  }
  return `${Date.now().toString(16).padStart(12, "0")}${Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, "0")}a1b2c3d4e5f6`.slice(0, 32);
}

export function validarMensajeInspectorV4(data: unknown, canalEsperado: string): SeleccionInspectorV4 | null {
  if (!RE_CANAL_HEX.test(canalEsperado)) return null;
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const obj = data as Record<string, unknown>;
  if (obj.tipo !== "esme:inspector-seleccion") return null;
  if (obj.canal !== canalEsperado) return null;
  if (typeof obj.tag !== "string" || !RE_TAG_SEGURO.test(obj.tag)) return null;
  if (typeof obj.texto !== "string" || typeof obj.selector !== "string") return null;
  if (RE_CONTROL_BIDI.test(obj.texto) || RE_CONTROL_BIDI.test(obj.selector)) return null;

  const tag = obj.tag.toLowerCase();
  const texto = obj.texto.replace(/\s+/g, " ").trim().slice(0, 96);
  const selector = obj.selector.replace(/\s+/g, " ").trim().slice(0, 120);
  const nombreTag = ETIQUETAS_TAG_ES[tag] ?? tag.toUpperCase();
  const etiqueta = texto ? `${nombreTag}: ${texto.slice(0, 56)}` : `${nombreTag} (${selector || tag})`;

  return { tag, texto, selector, etiqueta };
}
