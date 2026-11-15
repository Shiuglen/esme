// Lectura CONSERVADORA de una orden de shell. No es un intérprete de shell: solo parte la orden en órdenes simples
// cuando puede hacerlo con seguridad. Lo que no entiende (sustituciones, subshells, estructuras de control, heredocs,
// variables en el nombre de la orden, asignaciones antes de la orden…) lo declara con `ok: false` y la política pregunta.
// Garantiza: si `ok` es true, cada parte tiene su `argv` sin comillas y sus redirecciones; ninguna orden que el shell
// ejecutaría queda fuera de `partes`.
export type Redireccion = {
  readonly operador: string;
  /** Destino ya sin comillas; null si no se puede saber (variable, comodín o tilde). */
  readonly destino: string | null;
  /** ¿Escribe en el destino? (`>`, `>>`, `>|`, `&>`…). Las lecturas (`<`) no. */
  readonly escribe: boolean;
};
export type Parte = { readonly argv: readonly string[]; readonly redirecciones: readonly Redireccion[] };
export type AnalisisOrden =
  | { readonly ok: true; readonly partes: readonly Parte[] }
  | { readonly ok: false; readonly motivo: string };

const CONTROL = new Set(["if", "then", "else", "elif", "fi", "for", "while", "until", "do", "done", "case", "esac", "select", "function", "coproc", "time", "!"]);
const ASIGNACION = /^[A-Za-z_][A-Za-z0-9_]*(\[[^\]]*\])?\+?=/;

type Fallo = { fallo: string };
const fallo = (fallo: string): Fallo => ({ fallo });

export function analizarOrden(src: string): AnalisisOrden {
  const partes: Parte[] = [];
  let argv: string[] = [];
  let reds: Redireccion[] = [];
  let palabra = "";
  let hayPalabra = false;
  let dinamica = false; // la palabra en curso contiene una expansión ($x, comodín, tilde)
  const dinamicas: boolean[] = []; // por palabra de argv
  let pendiente: { operador: string; escribe: boolean } | null = null;
  let i = 0;

  const cerrarPalabra = (): Fallo | undefined => {
    if (!hayPalabra) return;
    const p = palabra;
    const dina = dinamica;
    palabra = ""; hayPalabra = false; dinamica = false;
    if (pendiente) {
      reds.push({ operador: pendiente.operador, destino: dina ? null : p, escribe: pendiente.escribe });
      pendiente = null;
      return;
    }
    argv.push(p);
    dinamicas.push(dina);
  };
  const cerrarParte = (): Fallo | undefined => {
    const f = cerrarPalabra();
    if (f) return f;
    if (pendiente) return fallo("redirección sin destino");
    if (argv.length > 0 || reds.length > 0) {
      if (argv.length === 0) return fallo("redirección sin orden");
      if (dinamicas[0]) return fallo(`el nombre de la orden usa una variable, comodín o tilde: ${argv[0]}`);
      if (ASIGNACION.test(argv[0]!)) return fallo("asignación de variable antes de la orden");
      if (CONTROL.has(argv[0]!)) return fallo(`estructura de control del shell («${argv[0]}»)`);
      partes.push({ argv, redirecciones: reds });
    }
    argv = []; reds = []; dinamicas.length = 0;
    return;
  };

  const leer = (): Fallo | undefined => {
    while (i < src.length) {
      const c = src[i]!;
      const sig = src[i + 1];
      if (c === " " || c === "\t" || c === "\r") { const f = cerrarPalabra(); if (f) return f; i++; continue; }
      if (c === "\n") { const f = cerrarParte(); if (f) return f; i++; continue; }
      if (c === "#" && !hayPalabra) { while (i < src.length && src[i] !== "\n") i++; continue; }
      if (c === "\\") {
        if (sig === undefined) return fallo("barra invertida al final");
        if (sig === "\n") { i += 2; continue; }
        palabra += sig; hayPalabra = true; i += 2; continue;
      }
      if (c === "'") {
        const fin = src.indexOf("'", i + 1);
        if (fin < 0) return fallo("comilla simple sin cerrar");
        palabra += src.slice(i + 1, fin); hayPalabra = true; i = fin + 1; continue;
      }
      if (c === '"') {
        i++; hayPalabra = true;
        for (;;) {
          if (i >= src.length) return fallo("comilla doble sin cerrar");
          const d = src[i]!;
          if (d === '"') { i++; break; }
          if (d === "\\") {
            const e = src[i + 1];
            if (e === undefined) return fallo("comilla doble sin cerrar");
            if (e === "$" || e === "`" || e === '"' || e === "\\") palabra += e;
            else if (e === "\n") { /* continuación */ } else palabra += "\\" + e;
            i += 2; continue;
          }
          if (d === "`") return fallo("sustitución de orden con comillas invertidas");
          if (d === "$") {
            if (src[i + 1] === "(") return fallo("sustitución de orden $(…)");
            if (/[A-Za-z_{0-9@*#?$!-]/.test(src[i + 1] ?? "")) dinamica = true;
          }
          palabra += d; i++;
        }
        continue;
      }
      if (c === "`") return fallo("sustitución de orden con comillas invertidas");
      if (c === "$") {
        if (sig === "(") return fallo("sustitución de orden $(…) o aritmética");
        if (sig === "'") return fallo("cadena $'…'");
        if (/[A-Za-z_{0-9@*#?$!-]/.test(sig ?? "")) dinamica = true;
        palabra += c; hayPalabra = true; i++; continue;
      }
      if (c === "(" || c === ")") return fallo("subshell o paréntesis");
      if (c === "*" || c === "?" || c === "[") { dinamica = true; palabra += c; hayPalabra = true; i++; continue; }
      if (c === "~" && !hayPalabra) { dinamica = true; palabra += c; hayPalabra = true; i++; continue; }
      if (c === ";" || c === "|" || c === "&") {
        // Operadores de control. `&>` y `&>>` son redirecciones.
        if (c === "&" && sig === ">") {
          const f = cerrarPalabra(); if (f) return f;
          const doble = src[i + 2] === ">";
          pendiente = { operador: doble ? "&>>" : "&>", escribe: true };
          i += doble ? 3 : 2; continue;
        }
        const f = cerrarParte(); if (f) return f;
        if ((c === "&" && sig === "&") || (c === "|" && (sig === "|" || sig === "&"))) i += 2;
        else if (c === ";" && sig === ";") i += 2;
        else i++;
        continue;
      }
      if (c === "<" || c === ">") {
        if (sig === "(") return fallo("sustitución de proceso");
        // Un descriptor pegado a la redirección (`2>`) no es una palabra de la orden.
        if (hayPalabra && /^\d+$/.test(palabra) && !dinamica) { palabra = ""; hayPalabra = false; }
        else { const f = cerrarPalabra(); if (f) return f; }
        if (c === "<") {
          if (sig === "<" && src[i + 2] === "<") { pendiente = { operador: "<<<", escribe: false }; i += 3; continue; }
          if (sig === "<") return fallo("heredoc");
          if (sig === "&") { pendiente = { operador: "<&", escribe: false }; i += 2; continue; }
          pendiente = { operador: "<", escribe: false }; i++; continue;
        }
        if (sig === ">") { pendiente = { operador: ">>", escribe: true }; i += 2; continue; }
        if (sig === "|") { pendiente = { operador: ">|", escribe: true }; i += 2; continue; }
        if (sig === "&") {
          // `>&2` duplica un descriptor; `>& fichero` escribe en el fichero. Se decide al ver la palabra.
          i += 2;
          let j = i; while (src[j] === " ") j++;
          const m = /^(\d+|-)(?=[\s;&|)]|$)/.exec(src.slice(j));
          if (m) { i = j + m[0].length; continue; }
          pendiente = { operador: ">&", escribe: true }; continue;
        }
        pendiente = { operador: ">", escribe: true }; i++; continue;
      }
      if (c === "{" || c === "}") { /* palabra reservada solo si va sola; se trata como palabra normal */ }
      palabra += c; hayPalabra = true; i++;
    }
    return cerrarParte();
  };

  const f = leer();
  if (f) return { ok: false, motivo: f.fallo };
  if (partes.length === 0) return { ok: false, motivo: "orden vacía" };
  return { ok: true, partes };
}
