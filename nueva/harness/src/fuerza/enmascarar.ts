// Qué es código y qué no: comentarios, cadenas, plantillas y expresiones regulares se tapan con espacios (mismo largo, mismas líneas)
// para que un operador dentro de ellos no se rompa. Y qué líneas son solo tipos o importaciones: no se rompen.

/** Devuelve el texto con comentarios, cadenas, plantillas y regex en blanco (conserva los saltos de línea y el largo). */
export function enmascararCodigo(texto: string): string {
  const n = texto.length;
  const salida = texto.split("");
  const blanco = (a: number, b: number) => { for (let k = a; k < b; k++) if (salida[k] !== "\n") salida[k] = " "; };
  let i = 0;
  let ultimo = ""; // último carácter de código que no es espacio ("w" palabra, "s" cadena o regex)
  let ultimaPalabra = "";

  // devuelve el índice tras el cierre de la plantilla; lo que hay dentro de ${…} se trata como texto
  const plantilla = (ini: number): number => {
    let k = ini + 1;
    while (k < n) {
      if (texto[k] === "\\") { k += 2; continue; }
      if (texto[k] === "`") return k + 1;
      if (texto[k] === "$" && texto[k + 1] === "{") {
        let prof = 1;
        k += 2;
        while (k < n && prof > 0) {
          if (texto[k] === "`") { k = plantilla(k); continue; }
          if (texto[k] === "{") prof++;
          else if (texto[k] === "}") prof--;
          k++;
        }
        continue;
      }
      k++;
    }
    return n;
  };

  while (i < n) {
    const c = texto[i]!;
    const d = texto[i + 1];
    if (c === "/" && d === "/") { let j = i; while (j < n && texto[j] !== "\n") j++; blanco(i, j); i = j; continue; }
    if (c === "/" && d === "*") { let j = texto.indexOf("*/", i + 2); j = j < 0 ? n : j + 2; blanco(i, j); i = j; continue; }
    if (c === "'" || c === "\"") {
      let j = i + 1;
      while (j < n && texto[j] !== c && texto[j] !== "\n") { if (texto[j] === "\\") j++; j++; }
      j = Math.min(n, j + 1);
      blanco(i, j); i = j; ultimo = "s"; ultimaPalabra = ""; continue;
    }
    if (c === "`") { const j = plantilla(i); blanco(i, j); i = j; ultimo = "s"; ultimaPalabra = ""; continue; }
    if (c === "/") {
      const regexOk = ultimo === "" || "(,=:[!&|?{};".includes(ultimo) || ultimaPalabra === "return";
      if (regexOk) {
        let j = i + 1, clase = false;
        while (j < n && texto[j] !== "\n") {
          if (texto[j] === "\\") { j += 2; continue; }
          if (texto[j] === "[") clase = true;
          else if (texto[j] === "]") clase = false;
          else if (texto[j] === "/" && !clase) break;
          j++;
        }
        j++;
        while (j < n && /[a-z]/i.test(texto[j]!)) j++;
        blanco(i, j); i = j; ultimo = "s"; ultimaPalabra = ""; continue;
      }
    }
    if (!/\s/.test(c)) {
      ultimo = c;
      if (/[A-Za-z_$]/.test(c)) {
        let j = i;
        while (j < n && /[\w$]/.test(texto[j]!)) j++;
        ultimaPalabra = texto.slice(i, j);
        ultimo = "w";
        i = j;
        continue;
      }
      ultimaPalabra = "";
    }
    i++;
  }
  return salida.join("");
}

/** Índices (desde 0) de las líneas que son solo tipos (`interface`, `type`) o importaciones y reexportaciones: no se rompen. */
export function lineasQueNoSonCodigo(codigoPorLinea: readonly string[]): Set<number> {
  const fuera = new Set<number>();
  let k = 0;
  while (k < codigoPorLinea.length) {
    const l = codigoPorLinea[k]!;
    if (/^\s*(?:export\s+)?(?:declare\s+)?(?:interface|type)\s+[\w$]+/.test(l) || /^\s*declare\s+/.test(l)) {
      let prof = 0, fin = k;
      for (let j = k; j < codigoPorLinea.length; j++) {
        const sinFlechas = codigoPorLinea[j]!.replace(/=>/g, "  "); // «=>» no cierra ningún «<»
        for (const ch of sinFlechas) {
          if ("{(<[".includes(ch)) prof++; else if ("})>]".includes(ch)) prof--;
        }
        fin = j;
        // la declaración sigue si queda algo abierto, si la línea acaba en un operador (`=`, `|`, `&`…) o si la siguiente empieza por `|` o `&`
        const sigue = /[=|&,(<?:]\s*$/.test(sinFlechas) || /^\s*[|&]/.test(codigoPorLinea[j + 1] ?? "");
        if (prof <= 0 && !sigue) break;
      }
      for (let j = k; j <= fin; j++) fuera.add(j);
      k = fin + 1;
      continue;
    }
    if (/^\s*(import\b|export\s+(?:\*|\{[^}]*\})\s+from\b)/.test(l)) fuera.add(k);
    k++;
  }
  return fuera;
}
