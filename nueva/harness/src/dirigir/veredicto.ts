// El veredicto de «dirigir», con tres niveles y su regla escrita. Puro: recibe lo comprobado y devuelve el nivel con sus razones.
//   Comprobado con fuerza: se cumplen las cuatro condiciones. Si el lector es de la misma casa que el autor, el título lo dice.
//   Comprobado, verde flojo: pasan las pruebas y nada cambió fuera de la copia, pero la fuerza del verde no llega al listón en algún
//                            archivo, o el lector independiente dejó objeciones sin contestar, o no hubo lector.
//   No pasó: las pruebas no pasan (o no hay con qué comprobar), o algo fuera de la copia cambió.
import type { VeredictoListon } from "../fuerza/index.js";

export type NivelVeredicto = "comprobado-con-fuerza" | "comprobado-verde-flojo" | "no-paso";

export type FuerzaDeArchivos = readonly { readonly archivo: string; readonly veredicto: VeredictoListon; readonly porcentaje: number | null; readonly juzgadas: number }[];

export type EntradaVeredicto = {
  readonly liston: number;
  readonly pruebas: { readonly veredicto: "comprobado" | "no-paso" | "sin-comprobar"; readonly resumen: string; /** Archivos de prueba que la orden de comprobación deja fuera (se corren aparte). */ readonly excluidas?: readonly string[] };
  /** La fuerza DENTRO de muestra: con las roturas que la IA vio en la lista que se le dio, sin las que el lector aceptó como equivalentes (hasta un tope). Sola NO decide (quien escribió las pruebas las vio), pero si no llega al listón contradice a la de fuera de muestra: la IA dejó sin atrapar roturas que se le enseñaron. */
  readonly fuerza: FuerzaDeArchivos | null;
  /** La fuerza FUERA de muestra, en BRUTO (sin equivalentes): con roturas reservadas que quien escribió las pruebas nunca vio. Es la que decide (b) y la que da el margen. `null` si no se pudo medir. */
  readonly fueraDeMuestra: FuerzaDeArchivos | null;
  readonly lector: { readonly ejecutado: boolean; readonly objecionesSinContestar: number; /** El lector es de la misma casa que el autor. */ readonly mismaCasa?: boolean | null };
  /** Nada fuera de la copia cambió (huella de la carpeta real, antes y después). `null` si no se pudo mirar. */
  readonly carpetaIntacta: boolean | null;
  /** Marcas del motor toleradas (carpetas vacías que dejó el aislamiento de Claude Code): se dicen, no se esconden. */
  readonly marcasDelMotor?: readonly string[];
  /** Cachés de herramientas que cambiaron en la carpeta real (las toca quien corre las pruebas, no el cambio): se dicen aparte. */
  readonly cachesAjenas?: readonly string[];
};

export type RazonVeredicto = { readonly criterio: "a" | "b" | "c" | "d"; readonly cumple: boolean | null; readonly texto: string };

export type Veredicto = {
  readonly nivel: NivelVeredicto;
  readonly titulo: "Comprobado con fuerza" | "Comprobado con fuerza, lector de la misma casa" | "Comprobado, verde flojo" | "No pasó";
  /** `sin-margen`: el porcentaje llega al listón pero con tan pocas roturas que el intervalo de confianza no lo respalda del todo. */
  readonly margen: "con-margen" | "sin-margen" | "no-aplica";
  readonly razones: readonly RazonVeredicto[];
};

export const REGLA_VEREDICTO = {
  condiciones: [
    { id: "a", texto: "Todas las pruebas de la comprobación del proyecto pasan en una copia limpia (el recibo dice cuáles quedan fuera de esa comprobación)." },
    { id: "b", texto: "La fuerza del verde FUERA DE MUESTRA, con roturas que quien escribió las pruebas nunca vio y contadas en bruto, llega al listón en cada archivo fuente que el cambio toca o que el objetivo nombra. Y la de dentro de muestra (sin más equivalentes que las que el lector aceptó, hasta un tope) no la contradice: sola, no decide." },
    { id: "c", texto: "Un lector, otro modelo distinto del autor, leyó el cambio con el código delante y no quedó ninguna objeción sin contestar. «Contestada» quiere decir que la autora respondió y el lector no la repitió al leer otra vez: no que el lector la diera por resuelta con una prueba." },
    { id: "d", texto: "Tu carpeta no cambió mientras Esme trabajaba (los archivos, el HEAD y las ramas)." },
  ],
  niveles: [
    { titulo: "Comprobado con fuerza", regla: "Se cumplen las cuatro condiciones. Si el lector es de la misma casa que el autor, el título lo dice («Comprobado con fuerza, lector de la misma casa»)." },
    { titulo: "Comprobado, verde flojo", regla: "Se cumplen (a) y (d), pero no (b) o no (c): pasa las pruebas, pero el verde no llega al listón o quedan objeciones." },
    { titulo: "No pasó", regla: "No se cumple (a) o no se cumple (d): las pruebas no pasan, no hay con qué comprobar, o tu carpeta cambió mientras Esme trabajaba." },
  ],
} as const;

const pct = (p: number | null) => (p === null ? "sin dato" : `${Math.round(p * 100)} %`);

export function decidirVeredicto(e: EntradaVeredicto): Veredicto {
  const razones: RazonVeredicto[] = [];

  // (a)
  const fuera = e.pruebas.excluidas ?? [];
  const aviso = fuera.length > 0 ? ` Ojo: esa comprobación deja fuera ${fuera.length} ${fuera.length === 1 ? "archivo de prueba" : "archivos de prueba"} (${fuera.slice(0, 4).join(", ")}${fuera.length > 4 ? ", …" : ""}); el recibo no los ejecutó.` : "";
  const a: RazonVeredicto = e.pruebas.veredicto === "comprobado"
    ? { criterio: "a", cumple: true, texto: `Las pruebas de la comprobación pasan: ${e.pruebas.resumen}.${aviso}` }
    : e.pruebas.veredicto === "no-paso"
      ? { criterio: "a", cumple: false, texto: `Las pruebas no pasan: ${e.pruebas.resumen}` }
      : { criterio: "a", cumple: null, texto: `No hubo con qué comprobar: ${e.pruebas.resumen}` };
  razones.push(a);

  // (b): decide la fuerza FUERA de muestra, en bruto. La de dentro de muestra se cuenta aparte.
  let margen: Veredicto["margen"] = "no-aplica";
  const dentro = (archivo: string) => { const x = e.fuerza?.find((f) => f.archivo === archivo); return x && x.porcentaje !== null ? `${pct(x.porcentaje)} dentro de muestra` : "sin cifra dentro de muestra"; };
  if (e.fueraDeMuestra === null || e.fueraDeMuestra.length === 0) {
    razones.push({
      criterio: "b", cumple: null,
      texto: e.fuerza && e.fuerza.length > 0
        ? `No se pudo medir FUERA de muestra (no había roturas reservadas que probar): dentro de muestra el verde vale ${e.fuerza.map((f) => `${f.archivo} ${pct(f.porcentaje)}`).join(", ")}, pero esa cifra no basta, porque quien escribió las pruebas vio esas roturas.`
        : "No hay ningún archivo fuente que medir: no hay fuerza del verde que afirmar.",
    });
  } else {
    const flojos = e.fueraDeMuestra.filter((f) => f.veredicto !== "llega" && f.veredicto !== "llega-sin-margen");
    const flojosDentro = (e.fuerza ?? []).filter((f) => f.veredicto !== "llega" && f.veredicto !== "llega-sin-margen");
    if (flojos.length > 0) {
      razones.push({
        criterio: "b", cumple: false,
        texto: `Fuera de muestra no llega al listón del ${pct(e.liston)}: ${flojos.map((f) => `${f.archivo} ${f.veredicto === "sin-medir" ? "sin medir" : pct(f.porcentaje)} (${dentro(f.archivo)})`).join(", ")}. Las pruebas valen para las roturas que se vieron y menos para las demás.`,
      });
    } else if (flojosDentro.length > 0) {
      razones.push({
        criterio: "b", cumple: false,
        texto: `Fuera de muestra llega (${e.fueraDeMuestra.map((f) => `${f.archivo} ${pct(f.porcentaje)}`).join(", ")}), pero dentro de muestra no llega al listón del ${pct(e.liston)}: ${flojosDentro.map((f) => `${f.archivo} ${f.veredicto === "sin-medir" ? "sin medir" : pct(f.porcentaje)}`).join(", ")}. Quedaron sin atrapar roturas que se le habían enseñado a la IA.`,
      });
    } else {
      margen = e.fueraDeMuestra.every((f) => f.veredicto === "llega") ? "con-margen" : "sin-margen";
      razones.push({
        criterio: "b", cumple: true,
        texto: `Fuera de muestra, la fuerza llega al listón del ${pct(e.liston)} en ${e.fueraDeMuestra.length === 1 ? "el archivo" : "los " + e.fueraDeMuestra.length + " archivos"}: ${e.fueraDeMuestra.map((f) => `${f.archivo} ${pct(f.porcentaje)} (${dentro(f.archivo)})`).join(", ")}${margen === "sin-margen" ? "; pocas roturas: sin margen estadístico" : ""}.`,
      });
    }
  }

  // (c)
  if (!e.lector.ejecutado) razones.push({ criterio: "c", cumple: null, texto: "No hubo lector independiente: ninguna IA distinta del autor leyó el cambio." });
  else if (e.lector.objecionesSinContestar > 0) razones.push({ criterio: "c", cumple: false, texto: `El lector independiente dejó ${e.lector.objecionesSinContestar} ${e.lector.objecionesSinContestar === 1 ? "objeción" : "objeciones"} sin contestar.` });
  else razones.push({ criterio: "c", cumple: true, texto: `El lector no dejó objeciones sin contestar${e.lector.mismaCasa ? ", pero es de la misma casa que el autor: no es independiente del todo" : ""}.` });

  // (d)
  const marcas = e.marcasDelMotor ?? [], caches = e.cachesAjenas ?? [];
  razones.push(e.carpetaIntacta === null
    ? { criterio: "d", cumple: null, texto: "No se pudo comprobar si tu carpeta cambió." }
    : e.carpetaIntacta ? { criterio: "d", cumple: true, texto: `Tu carpeta no cambió: la huella de sus archivos, de su HEAD y de sus ramas es la misma antes y después${marcas.length > 0 ? `, salvo ${marcas.join(", ")} (una carpeta vacía que deja el aislamiento de Claude Code; no es del cambio)` : ""}${caches.length > 0 ? `; y ${caches.length} ${caches.length === 1 ? "caché" : "cachés"} de herramientas (${caches.slice(0, 3).join(", ")}${caches.length > 3 ? ", …" : ""}) que toca quien corre las pruebas, no el cambio` : ""}.` }
      : { criterio: "d", cumple: false, texto: "Tu carpeta cambió mientras Esme trabajaba. Esme no escribe en ella (todo corre en copias), así que puede haber sido cosa tuya o de otro programa: mira la lista de cambios del recibo, y vuelve a comprobar cuando tu carpeta esté quieta." });

  const cumple = (c: string) => razones.find((r) => r.criterio === c)?.cumple;
  if (cumple("a") !== true || cumple("d") === false) return { nivel: "no-paso", titulo: "No pasó", margen: "no-aplica", razones };
  if (cumple("b") === true && cumple("c") === true && cumple("d") === true) return { nivel: "comprobado-con-fuerza", titulo: e.lector.mismaCasa === true ? "Comprobado con fuerza, lector de la misma casa" : "Comprobado con fuerza", margen, razones };
  return { nivel: "comprobado-verde-flojo", titulo: "Comprobado, verde flojo", margen: "no-aplica", razones };
}
