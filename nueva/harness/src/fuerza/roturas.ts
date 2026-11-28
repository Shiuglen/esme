// Las roturas de una línea de un archivo TypeScript o JavaScript.
// Garantiza: determinista (misma semilla y mismo texto, mismas roturas); solo toca código (nunca comentarios, cadenas, plantillas,
// expresiones regulares, importaciones ni tipos); cada rotura cambia UNA línea; y su `id` sale del contenido, no del número de línea.
import { createHash } from "node:crypto";
import { enmascararCodigo, lineasQueNoSonCodigo } from "./enmascarar.js";
import {
  type OpcionesRoturas, type OperadorReservado, type OperadorRotura, type RangoLineas, type Rotura, SEMILLA_POR_DEFECTO, TOPE_POR_DEFECTO,
} from "./tipos.js";

function generadorConSemilla(semilla: number): () => number {
  let a = semilla >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function barajar<T>(lista: readonly T[], r: () => number): T[] {
  const a = lista.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; }
  return a;
}
function hashTexto(s: string): number { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

const balanceada = (s: string): boolean => {
  let p = 0, b = 0, c = 0;
  for (const ch of s) {
    if (ch === "(") p++; else if (ch === ")") p--; else if (ch === "[") b++; else if (ch === "]") b--; else if (ch === "{") c++; else if (ch === "}") c--;
    if (p < 0 || b < 0 || c < 0) return false;
  }
  return p === 0 && b === 0 && c === 0;
};

type Hueco = Omit<Rotura, "id">;

/** TODAS las roturas posibles del texto, por línea y columna. */
export function candidatasRotura(texto: string, archivo: string): Rotura[] {
  const lineas = texto.split("\n");
  const codigo = enmascararCodigo(texto).split("\n");
  const noCodigo = lineasQueNoSonCodigo(codigo);
  const huecos: Hueco[] = [];

  for (let idx = 0; idx < lineas.length; idx++) {
    if (noCodigo.has(idx)) continue;
    const m = codigo[idx]!;
    if (!m.trim()) continue;
    const original = lineas[idx]!;
    const poner = (ini: number, fin: number, nuevo: string, operador: OperadorRotura) => {
      huecos.push({ archivo, linea: idx + 1, columna: ini + 1, operador, antes: original, despues: original.slice(0, ini) + nuevo + original.slice(fin) });
    };
    const cada = (rx: RegExp, f: (x: RegExpExecArray) => void) => {
      const g = new RegExp(rx.source, rx.flags.includes("g") ? rx.flags : rx.flags + "g");
      let r: RegExpExecArray | null;
      while ((r = g.exec(m))) { if (r[0] === "") g.lastIndex++; f(r); }
    };
    // operadores binarios con espacios a los dos lados (así no se confunden con genéricos, flechas, ++ ni +=)
    const binario = (op: string, por: string, operador: OperadorRotura) =>
      cada(new RegExp(` ${op.replace(/[|+*?^$.()[\]{}\\]/g, "\\$&")} `), (x) => poner(x.index + 1, x.index + 1 + op.length, por, operador));
    binario("<=", "<", "<= por <");
    binario(">=", ">", ">= por >");
    binario("<", "<=", "< por <=");
    binario(">", ">=", "> por >=");
    binario("===", "!==", "=== por !==");
    binario("!==", "===", "!== por ===");
    binario("==", "!=", "== por !=");
    binario("!=", "==", "!= por ==");
    binario("&&", "||", "&& por ||");
    binario("||", "&&", "|| por &&");
    binario("+", "-", "+ por -");
    binario("-", "+", "- por +");

    // true / false: no cuando es la anotación de un tipo (`x: true`); sí en un ternario o en `{ clave: true }`
    const booleano = (palabra: "true" | "false", por: string, operador: OperadorRotura) =>
      cada(new RegExp(`(?<![\\w$.])${palabra}(?![\\w$])`), (x) => {
        const antes = m.slice(0, x.index);
        const trasDosPuntos = /[\w$\])]\s*:\s*$/.test(antes);
        const ternario = /\?[^:?]*:\s*$/.test(antes);
        const propiedad = /[{,(]\s*[\w$]+\s*:\s*$/.test(antes);
        if (!trasDosPuntos || ternario || propiedad) poner(x.index, x.index + palabra.length, por, operador);
      });
    booleano("true", "false", "true por false");
    booleano("false", "true", "false por true");

    cada(/(?<=^|[\s(&|?:,=])!(?![=!])(?=[\w$(])/, (x) => poner(x.index, x.index + 1, "", "quitar !"));

    cada(/(?<![\w$.-])\d+(?![\w$.])/, (x) => {
      const v = Number(x[0]);
      if (!Number.isSafeInteger(v)) return;
      poner(x.index, x.index + x[0].length, String(v === 0 ? 1 : v + 1), "constante +1");
      if (v > 0) poner(x.index, x.index + x[0].length, String(v - 1), "constante -1");
    });

    // borrar un retorno temprano o una guarda de una línea (solo si la línea se cierra sola)
    const t = m.trim();
    const sangria = original.search(/\S/);
    if (/^(?:return\b.*|throw\b.*|continue|break);$/.test(t) && balanceada(t)) poner(sangria, original.length, "", "borrar return/throw");
    else if (/^if \(.*\) (?:return\b.*|throw\b.*|continue|break);$/.test(t) && balanceada(t)) poner(sangria, original.length, "", "borrar guarda");
  }

  return conIds(huecos);
}

/** Ordena los huecos por línea y columna y les pone el id: archivo, operador, línea antes y después, y cuántas veces se repite ese par. */
function conIds(huecos: Hueco[]): Rotura[] {
  huecos.sort((a, b) => a.linea - b.linea || a.columna - b.columna || a.operador.localeCompare(b.operador));
  const vistas = new Map<string, number>();
  return huecos.map((h) => {
    const base = `${h.archivo}#${h.operador}#${createHash("sha1").update(`${h.antes.trim()}\u0000${h.despues.trim()}`).digest("hex").slice(0, 10)}`;
    const k = vistas.get(base) ?? 0;
    vistas.set(base, k + 1);
    return { ...h, id: `${base}#${k}` };
  });
}

/**
 * Las roturas RESERVADAS de un texto: operadores que `candidatasRotura` no usa (negar una condición, ponerla siempre cierta o siempre
 * falsa, borrar una asignación o una llamada, retornar null, `++` por `--`, `+=` por `-=`, cambiar una cadena). Quien escribe las
 * pruebas no las ve nunca: sirven para medir fuera de muestra. Mismas garantías que `candidatasRotura`: solo código, una línea.
 */
export function candidatasReservadas(texto: string, archivo: string): Rotura[] {
  const lineas = texto.split("\n");
  const codigo = enmascararCodigo(texto).split("\n");
  const noCodigo = lineasQueNoSonCodigo(codigo);
  const huecos: Hueco[] = [];
  for (let idx = 0; idx < lineas.length; idx++) {
    if (noCodigo.has(idx)) continue;
    const m = codigo[idx]!;
    if (!m.trim()) continue;
    const o = lineas[idx]!;
    const poner = (columna: number, operador: OperadorReservado, despues: string) => huecos.push({ archivo, linea: idx + 1, columna, operador, antes: o, despues });
    const condicion = /^(\s*(?:\} else )?if \()(.*)(\) \{)$/.exec(m);
    if (condicion && balanceada(condicion[2]!)) {
      const ini = condicion[1]!.length, fin = ini + condicion[2]!.length;
      poner(ini + 1, "negar condición", `${o.slice(0, ini)}!(${o.slice(ini, fin)})${o.slice(fin)}`);
      poner(ini + 1, "condición siempre cierta", `${o.slice(0, ini)}true${o.slice(fin)}`);
      poner(ini + 1, "condición siempre falsa", `${o.slice(0, ini)}false${o.slice(fin)}`);
    }
    const t = m.trim();
    const sangria = o.search(/\S/);
    if (/^(?:this\.)?[\w$.]+(?:\[[^\]]*\])?\s*(?:=|\+=|-=)\s[^=].*;$/.test(t) && !/^(?:const|let|var|return|throw)\b/.test(t) && balanceada(t)) poner(sangria + 1, "borrar asignación", "");
    else if (/^[\w$.]+(?:\?\.)?\(.*\);$/.test(t) && !/^(?:return|throw)\b/.test(t) && balanceada(t)) poner(sangria + 1, "borrar llamada", "");
    const ret = /^(\s*)return (.+);$/.exec(m);
    if (ret && balanceada(ret[2]!) && !/^(null|undefined)$/.test(ret[2]!.trim())) poner(ret[1]!.length + 1, "retornar null", `${o.slice(0, ret[1]!.length)}return null;`);
    for (const x of m.matchAll(/(\+\+|--)/g)) poner(x.index! + 1, "++ por --", o.slice(0, x.index!) + (x[0] === "++" ? "--" : "++") + o.slice(x.index! + 2));
    for (const x of m.matchAll(/ (\+=|-=) /g)) { const i = x.index! + 1; poner(i + 1, "+= por -=", o.slice(0, i) + (x[1] === "+=" ? "-=" : "+=") + o.slice(i + 2)); }
    // cadenas con comillas dobles (no las importaciones ni las reexportaciones)
    if (!/^\s*(import|export\s+(\*|\{[^}]*\})\s+from)\b/.test(o)) {
      for (const x of o.matchAll(/"([A-Za-zÁ-ú0-9_-]{2,24})"/g)) {
        const i = x.index!;
        if (m.slice(i, i + x[0].length).trim() !== "") continue; // lo que no está enmascarado no es una cadena
        poner(i + 1, "cambiar cadena", `${o.slice(0, i + x[0].length - 1)}_x"${o.slice(i + x[0].length)}`);
      }
    }
  }
  // lo que ya cubre un operador visible se quita: aquí solo cuenta lo distinto
  const visibles = new Set(candidatasRotura(texto, archivo).map((c) => `${c.linea}|${c.despues}`));
  return conIds(huecos.filter((h) => !visibles.has(`${h.linea}|${h.despues}`)));
}

const enRango = (linea: number, rango: OpcionesRoturas["rango"]): boolean => {
  if (!rango) return true;
  const rangos: readonly RangoLineas[] = Array.isArray(rango) ? rango : [rango as RangoLineas];
  return rangos.some((r) => linea >= r.desde && linea <= r.hasta);
};

/**
 * Las roturas de un archivo: TODAS las posibles (dentro del rango, si lo hay) hasta un tope. Si hay más que el tope, se eligen con la
 * semilla repartiendo por operador (que ninguno copie el reparto), y salen ordenadas por línea.
 */
export function generarRoturas(texto: string, o: OpcionesRoturas = {}): Rotura[] {
  const archivo = o.archivo ?? "archivo";
  const tope = o.tope ?? TOPE_POR_DEFECTO;
  const semilla = o.semilla ?? SEMILLA_POR_DEFECTO;
  const todas = candidatasRotura(texto, archivo).filter((r) => enRango(r.linea, o.rango));
  return muestrear(todas, tope, semilla, archivo);
}

/** Elige `tope` roturas con la semilla repartiendo por operador (que ninguno copie el reparto); salen ordenadas por línea. */
function muestrear(todas: readonly Rotura[], tope: number, semilla: number, archivo: string): Rotura[] {
  if (tope <= 0) return [];
  if (todas.length <= tope) return [...todas];
  const r = generadorConSemilla((semilla ^ hashTexto(archivo)) >>> 0);
  const grupos = new Map<string, Rotura[]>();
  for (const c of barajar(todas, r)) { const g = grupos.get(c.operador); if (g) g.push(c); else grupos.set(c.operador, [c]); }
  const orden = barajar([...grupos.keys()].sort(), r);
  const elegidas: Rotura[] = [];
  while (elegidas.length < tope) {
    let alguna = false;
    for (const op of orden) {
      const x = grupos.get(op)?.shift();
      if (x && elegidas.length < tope) { elegidas.push(x); alguna = true; }
    }
    if (!alguna) break;
  }
  return elegidas.sort((a, b) => a.linea - b.linea || a.columna - b.columna || a.operador.localeCompare(b.operador));
}

export type ReservadasElegidas = {
  readonly roturas: readonly Rotura[];
  /** Cuántas roturas reservadas había (antes del tope). */
  readonly candidatas: number;
  /** De ellas, las roturas posibles del tipo de siempre que la muestra visible dejó fuera por el tope. */
  readonly sobrantes: number;
};

/**
 * Las roturas con las que se mide FUERA DE MUESTRA: las posibles que la lista visible no incluyó (por el tope) más las de los
 * operadores reservados, sin repetir ninguna que la lista visible ya tenía (ni por id ni por la línea que quedaría rota).
 * Se eligen con otra semilla que la de la lista visible.
 */
export function elegirReservadas(texto: string, o: { readonly archivo: string; readonly visibles: readonly Rotura[]; readonly tope?: number; readonly semilla?: number; readonly rango?: OpcionesRoturas["rango"] }): ReservadasElegidas {
  const tope = o.tope ?? TOPE_POR_DEFECTO;
  const semilla = ((o.semilla ?? SEMILLA_POR_DEFECTO) ^ 0x5e5e5e5e) >>> 0;
  const idsVistos = new Set(o.visibles.map((r) => r.id));
  const lineasVistas = new Set(o.visibles.map((r) => `${r.linea}|${r.despues}`));
  const sobrantes = candidatasRotura(texto, o.archivo).filter((r) => enRango(r.linea, o.rango) && !idsVistos.has(r.id) && !lineasVistas.has(`${r.linea}|${r.despues}`));
  const propias = new Set(sobrantes.map((r) => `${r.linea}|${r.despues}`));
  const nuevas = candidatasReservadas(texto, o.archivo).filter((r) => enRango(r.linea, o.rango) && !lineasVistas.has(`${r.linea}|${r.despues}`) && !propias.has(`${r.linea}|${r.despues}`));
  const pool = [...sobrantes, ...nuevas];
  return { roturas: muestrear(pool, tope, semilla, o.archivo), candidatas: pool.length, sobrantes: sobrantes.length };
}

/** El texto con la rotura puesta. */
export function aplicarRotura(texto: string, r: Rotura): string {
  const lineas = texto.split("\n");
  lineas[r.linea - 1] = r.despues;
  return lineas.join("\n");
}

export { enRango as lineaEnRango };
