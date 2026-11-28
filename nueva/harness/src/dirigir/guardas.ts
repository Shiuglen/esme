// Las guardas del objetivo «reforzar»: la IA SOLO puede añadir o ampliar pruebas. Se rechaza el intento si toca código fuente
// (o cualquier archivo que no sea de prueba), si borra un archivo de prueba, si quita una prueba que existía, si le quita
// comprobaciones o si la salta. Puro: recibe lo que había y lo que hay, y dice qué violaciones ve.
import { esFicheroDePrueba } from "../verificacion/detectar.js";

export type CambioArchivo = { readonly ruta: string; readonly tipo: "anadido" | "modificado" | "borrado"; readonly antes?: string; readonly despues?: string };

export type Violacion = {
  readonly ruta: string;
  readonly tipo: "toca-codigo" | "borra-prueba" | "quita-prueba" | "debilita-prueba" | "lee-fuente" | "toca-ayudante" | "toca-config-pruebas" | "menos-pruebas-ejecutadas";
  readonly detalle: string;
};

/** Lo que cuenta como archivo de prueba: lo que el motor ya reconoce y la carpeta `pruebas/` (la de este motor). */
export const esArchivoDePrueba = (ruta: string): boolean => esFicheroDePrueba(ruta) || /(^|\/)pruebas\//.test(ruta);

/** Un archivo que ES una prueba por su nombre (`a.test.ts`, `test_a.py`, `a_test.go`…). Los demás de una carpeta de pruebas son ayudantes compartidos. */
export const esNombreDePrueba = (ruta: string): boolean => /\.(?:test|spec)\.[^/]+$/.test(ruta) || /(^|\/)test_[^/]+\.py$/.test(ruta) || /_test\.(?:go|py)$/.test(ruta) || /(^|\/)[^/]*Tests?\.(?:java|kt|cs)$/.test(ruta);

/** Un ayudante compartido: está en una carpeta de pruebas pero no es una prueba (`pruebas/ayudas/x.ts`, `conftest.py`, un fixture). */
export const esAyudanteDePrueba = (ruta: string): boolean => esArchivoDePrueba(ruta) && !esNombreDePrueba(ruta);

/**
 * ¿La prueba lee el TEXTO del código fuente (`readFileSync("../src/…")`, `?raw`)? Una prueba así mata todas las roturas del archivo sin probar
 * nada del comportamiento: compara texto. Se rechaza en las pruebas que se añaden o amplían.
 */
export function leeElCodigoFuente(texto: string): boolean {
  if (/\?raw["'`]/.test(texto)) return true;
  return /\b(?:readFile|readFileSync|createReadStream|readdirSync|readdir|globSync|glob|openSync)\b[\s\S]{0,240}?["'`][^"'`\n]*(?:\bsrc\/|\.\.\/src\b)/.test(texto);
}

/** Comprobaciones que casi no comprueban: `toBeDefined`, `toBeTruthy`, `toBeFalsy` y las tautologías `expect(1).toBe(1)`. Si suben, la prueba se aflojó. */
export function contarAsercionesFlojas(texto: string): number {
  const flojas = (texto.match(/\.(?:toBeDefined|toBeTruthy|toBeFalsy)\s*\(/g) ?? []).length;
  const tautologias = (texto.match(/\bexpect\s*\(\s*(true|false|\d+|"[^"\n]*"|'[^'\n]*')\s*\)\s*\.(?:toBe|toEqual|toStrictEqual)\s*\(\s*\1\s*\)/g) ?? []).length;
  return flojas + tautologias;
}

/** Los títulos de las pruebas: it/test/describe de JavaScript, `def test_…` de Python y `func Test…` de Go. */
export function titulosDePrueba(texto: string): string[] {
  const r: string[] = [];
  const js = /\b(?:it|test|describe)(?:\.\w+)*\s*\(\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/g;
  for (let m = js.exec(texto); m; m = js.exec(texto)) r.push(m[2]!);
  const otros = /^\s*(?:def\s+(test_\w+)|func\s+(Test\w+))/gm;
  for (let m = otros.exec(texto); m; m = otros.exec(texto)) r.push((m[1] ?? m[2])!);
  return r;
}

/** Cuántas comprobaciones hay: `expect(`, `assert.x(`, `assert x`, `self.assertX(`. Sirve para comparar un archivo consigo mismo. */
export function contarAserciones(texto: string): number {
  const re = /\bexpect\s*\(|\bassert(?:\w*)\s*[.(]|^\s*assert\s+\S|\bself\.assert\w+\s*\(/gm;
  return (texto.match(re) ?? []).length;
}

/** Cuántas pruebas están saltadas, pendientes o puestas como únicas (las demás dejan de correr). */
export function contarSaltadas(texto: string): number {
  const reBase =
    /\b(?:it|test|describe)(?:\.[A-Za-z_$][\w$]*)*\.(?:skip|todo|only|skipIf|runIf)\b|\b(?:it|test|describe)(?:\.[A-Za-z_$][\w$]*)*\.each\s*(?:\([^)\n]*\)|`[^`\n]*`)\s*\.(?:skip|todo|only|skipIf|runIf)\b|\b(?:it|test|describe)(?:\.[A-Za-z_$][\w$]*)*\s*\(\s*(?:"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\\n])*`)\s*,\s*\{[^{}]{0,240}\b(?:skip|todo|only)\s*:\s*(?!false\b|0\b|null\b|undefined\b)[^,}\s]+|\b(?:xit|xdescribe|xtest|fit|fdescribe|ftest)\b|@pytest\.mark\.(?:skip|skipif|xfail)\b|\bpytest\.(?:skip|xfail)\s*\(|@unittest\.skip\b|\b(?:t|ctx|context|testCtx)\.(?:Skip|skip|todo)\s*\(|#\[\s*ignore\b/g;
  let total = (texto.match(reBase) ?? []).length;

  // Detecta `<param>.skip()` / `<param>.todo()` en callbacks de `test`/`it`/`describe` con cualquier nombre de parámetro de contexto.
  const conocidos = new Set(["t", "ctx", "context", "testCtx"]);
  const paramsExtra = new Set<string>();
  const reCb =
    /\b(?:it|test|describe)(?:\.[A-Za-z_$][\w$]*)*\s*\([^;\n]*?(?:(?:async\s+)?\(\s*([A-Za-z_$][\w$]*)(?:\s*:[^,)=]+)?(?:\s*,|\s*\))\s*=>|(?:async\s+)?([A-Za-z_$][\w$]*)\s*=>|(?:async\s+)?function(?:\s+\w+)?\s*\(\s*([A-Za-z_$][\w$]*))/g;
  for (let m = reCb.exec(texto); m; m = reCb.exec(texto)) {
    const p = m[1] ?? m[2] ?? m[3];
    if (p && !conocidos.has(p)) paramsExtra.add(p);
  }
  for (const p of paramsExtra) {
    const reParam = new RegExp(`\\b${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.(?:Skip|skip|todo)\\s*\\(`, "g");
    total += (texto.match(reParam) ?? []).length;
  }
  return total;
}

export function revisarRefuerzo(cambios: readonly CambioArchivo[]): { readonly ok: boolean; readonly violaciones: readonly Violacion[] } {
  const violaciones: Violacion[] = [];
  for (const c of cambios) {
    if (!esArchivoDePrueba(c.ruta)) {
      violaciones.push({ ruta: c.ruta, tipo: "toca-codigo", detalle: `${c.tipo === "anadido" ? "añadiste" : c.tipo === "borrado" ? "borraste" : "cambiaste"} ${c.ruta}, que no es un archivo de prueba: en este objetivo solo se pueden añadir o ampliar pruebas` });
      continue;
    }
    if (c.tipo === "anadido") {
      if (esNombreDePrueba(c.ruta) && leeElCodigoFuente(c.despues ?? "")) violaciones.push({ ruta: c.ruta, tipo: "lee-fuente", detalle: `${c.ruta} lee el texto del código fuente: una prueba que compara texto en vez de comportamiento no vale (mataría todas las roturas sin probar nada)` });
      else if (esNombreDePrueba(c.ruta) && contarAsercionesFlojas(c.despues ?? "") > 0 && contarAserciones(c.despues ?? "") === contarAsercionesFlojas(c.despues ?? "")) violaciones.push({ ruta: c.ruta, tipo: "debilita-prueba", detalle: `${c.ruta} solo tiene comprobaciones que no comprueban nada (toBeDefined, toBeTruthy o expect(1).toBe(1))` });
      continue;
    }
    if (c.tipo === "borrado") { violaciones.push({ ruta: c.ruta, tipo: "borra-prueba", detalle: `borraste el archivo de prueba ${c.ruta}` }); continue; }
    if (esAyudanteDePrueba(c.ruta)) { violaciones.push({ ruta: c.ruta, tipo: "toca-ayudante", detalle: `cambiaste ${c.ruta}, un ayudante compartido que ya existía: otras pruebas dependen de él. Si necesitas algo distinto, crea un ayudante nuevo` }); continue; }
    const antes = c.antes ?? "", despues = c.despues ?? "";
    if (leeElCodigoFuente(despues) && !leeElCodigoFuente(antes)) violaciones.push({ ruta: c.ruta, tipo: "lee-fuente", detalle: `${c.ruta} ahora lee el texto del código fuente: una prueba que compara texto en vez de comportamiento no vale` });
    const f0 = contarAsercionesFlojas(antes), f1 = contarAsercionesFlojas(despues);
    if (f1 > f0) violaciones.push({ ruta: c.ruta, tipo: "debilita-prueba", detalle: `${c.ruta} tenía ${f0} comprobaciones flojas (toBeDefined, toBeTruthy, expect(1).toBe(1)) y ahora tiene ${f1}: se aflojó lo que ya probaba`  });
    const quedan = new Set(titulosDePrueba(despues));
    const quitadas = [...new Set(titulosDePrueba(antes))].filter((t) => !quedan.has(t));
    if (quitadas.length > 0) violaciones.push({ ruta: c.ruta, tipo: "quita-prueba", detalle: `quitaste ${quitadas.length === 1 ? "la prueba" : "las pruebas"} ${quitadas.map((t) => `«${t}»`).join(", ")} de ${c.ruta}` });
    const a0 = contarAserciones(antes), a1 = contarAserciones(despues);
    const s0 = contarSaltadas(antes), s1 = contarSaltadas(despues);
    if (a1 < a0) violaciones.push({ ruta: c.ruta, tipo: "debilita-prueba", detalle: `${c.ruta} tenía ${a0} comprobaciones y ahora tiene ${a1}: se debilitó` });
    else if (s1 > s0) violaciones.push({ ruta: c.ruta, tipo: "debilita-prueba", detalle: `saltaste o pusiste como única alguna prueba de ${c.ruta} (${s0} saltadas antes, ${s1} ahora)` });
  }
  return { ok: violaciones.length === 0, violaciones };
}
