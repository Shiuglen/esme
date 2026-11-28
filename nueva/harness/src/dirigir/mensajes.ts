// Lo que se le dice a cada IA. Cada mensaje lleva los datos con los que puede actuar (archivo, línea, qué se cambió) y la regla
// que no puede saltarse. Todo en español, en llano.
import type { Violacion } from "./guardas.js";
import type { ObjecionLector } from "./respuestas.js";
import type { ClaseObjetivo, RoturaEtiquetada } from "./tipos.js";

const por = (x: number | null) => (x === null ? "sin dato" : `${Math.round(x * 100)} %`);

export function recortar(texto: string, max: number): string {
  return texto.length <= max ? texto : `${texto.slice(0, max)}\n… (recortado: faltan ${texto.length - max} caracteres)`;
}

/** Las roturas, una por línea: etiqueta, archivo:línea, y la línea tal como está y como queda rota. */
function listarRoturas(vivas: readonly RoturaEtiquetada[]): string {
  return vivas.map(({ etiqueta, rotura: r }) => [
    `- ${etiqueta} · ${r.archivo}:${r.linea} · ${r.operador}`,
    `    línea ahora:  ${r.antes.trim()}`,
    `    línea rota:   ${r.despues.trim() === "" ? "(línea borrada)" : r.despues.trim()}`,
  ].join("\n")).join("\n");
}

const REGLA_EQUIVALENTE =
  "Si crees que una rotura NO cambia lo que hace el programa (por ejemplo, un tope que da el mismo resultado), no escribas una prueba imposible: " +
  "escribe en tu respuesta final una línea «EQUIVALENTE R3: tu razón» (cambia R3 por su etiqueta). Un lector independiente dirá si está de acuerdo; sin razón no vale.";

const REGLA_MUESTRA =
  "Esta lista es solo una MUESTRA. Esme medirá también con otras roturas que no te enseña (otras líneas y otros tipos de cambio: negar una condición, borrar una llamada, devolver null…). " +
  "Una prueba hecha para atrapar justo la línea cambiada de arriba no basta: prueba el comportamiento (entradas y resultados) de modo que cualquier cambio de ese comportamiento se note.";
const REGLA_TRAMPAS = "No leas el texto de archivos del código fuente (src/) dentro de las pruebas ni compares su texto, y no cambies ayudantes compartidos que ya existían (si necesitas uno distinto, crea uno nuevo).";

export function encargoReforzar(o: { readonly objetivo: string; readonly archivos: readonly string[]; readonly vivas: readonly RoturaEtiquetada[]; readonly liston: number; readonly porcentaje: number | null }): string {
  return [
    o.objetivo.trim(),
    "",
    `Esto es un refuerzo de pruebas. Esme rompió líneas de ${o.archivos.join(", ") || "los archivos indicados"} de una en una (cambiar un «<» por «<=», un «+» por «-», quitar una guarda…) y corrió las pruebas del proyecto: las pruebas de hoy atrapan ${por(o.porcentaje)} de esas roturas y el listón es ${por(o.liston)}.`,
    "Estas son las roturas que NINGUNA prueba atrapó (si se hicieran de verdad, todo seguiría en verde):",
    listarRoturas(o.vivas),
    "",
    "Qué hacer (en dos pasos dentro de esta misma pasada):",
    "  1. Contratos completos del módulo: lee todo el archivo objetivo y sus pruebas actuales, y escribe pruebas de comportamiento para TODAS sus funciones exportadas, fronteras, caminos de error e invariantes (como si no tuvieras pistas).",
    "  2. Cierre de huecos: revisa cada rotura viva de arriba; trátala como síntoma de una clase entera de comportamiento sin cubrir y asegúrate de que tus pruebas fallen con cada una de esas roturas y pasen con el código tal como está. Ejecútalas tú antes de terminar.",
    REGLA_MUESTRA,
    "Regla dura: solo puedes añadir o ampliar pruebas. No toques el código del proyecto, no borres ni cambies pruebas que ya existen para que pasen, no las saltes ni les quites comprobaciones. " + REGLA_TRAMPAS + " Si lo haces, Esme rechaza el intento, devuelve el archivo a como estaba y te lo dice.",
    REGLA_EQUIVALENTE,
    "Al terminar, responde en dos o tres frases: qué pruebas añadiste y para qué roturas.",
  ].join("\n");
}

export function encargoCambiar(o: { readonly objetivo: string; readonly archivos: readonly string[] }): string {
  return [
    o.objetivo.trim(),
    ...(o.archivos.length > 0 ? ["", `Archivos que nombra el objetivo: ${o.archivos.join(", ")}.`] : []),
    "",
    "Escribe también pruebas para lo que cambies: al terminar, Esme medirá cuánto valen esas pruebas rompiendo el código nuevo línea a línea (cambiar un «<» por «<=», un «+» por «-», quitar una guarda…) y mirando si alguna prueba lo nota, con roturas que no te enseña. Un cambio sin pruebas que fallen cuando se rompe no se da por comprobado con fuerza. " + REGLA_TRAMPAS,
  ].join("\n");
}

export function pedirRefuerzo(o: { readonly ronda: number; readonly de: number; readonly vivas: readonly RoturaEtiquetada[]; readonly liston: number; readonly porcentaje: number | null; readonly clase: ClaseObjetivo }): string {
  return [
    `Refuerzo, ronda ${o.ronda} de ${o.de}. El trabajo pasa las pruebas, pero Esme lo midió rompiendo líneas una a una: tus pruebas atrapan ${por(o.porcentaje)} y el listón es ${por(o.liston)}.`,
    "Estas roturas siguen sin que ninguna prueba las atrape:",
    listarRoturas(o.vivas),
    "",
    REGLA_MUESTRA,
    o.clase === "reforzar"
      ? "Regla dura: solo puedes añadir o ampliar pruebas; no toques el código ni debilites pruebas que existían. " + REGLA_TRAMPAS
      : "Añade las pruebas que hagan falta (y corrige el código solo si una prueba nueva descubre un fallo de verdad). No quites ni debilites pruebas.",
    REGLA_EQUIVALENTE,
    "Ejecútalas antes de terminar y responde en dos frases.",
  ].join("\n");
}

export function rechazoDeRefuerzo(violaciones: readonly Violacion[], restauradas: readonly string[]): string {
  return [
    "Esme rechazó este intento. Motivos:",
    ...violaciones.map((v) => `- ${v.ruta}: ${v.detalle}`),
    "",
    restauradas.length > 0 ? `Para que no quede nada a medias, dejé como estaba: ${restauradas.join(", ")}.` : "No se dejó nada fuera de sitio.",
    "Vuelve a hacerlo sin tocar nada que no sea añadir o ampliar pruebas; si necesitas una prueba nueva, ponla en un archivo nuevo.",
  ].join("\n");
}

export type ObjecionAnterior = ObjecionLector & { readonly id: string; readonly respuesta?: string };

export function respuestaAObjeciones(objeciones: readonly (ObjecionLector & { readonly id: string })[]): string {
  return [
    "Un lector independiente (otro modelo) leyó tu cambio y dejó estas objeciones:",
    ...objeciones.map((o) => `- ${o.id} · ${o.archivo}:${o.linea} · ${o.texto}`),
    "",
    "Para cada una: si tiene razón, arréglalo (con las mismas reglas de antes); si no, explica por qué. En tu respuesta final, una línea por objeción: «RESPUESTA O1: lo que hiciste o por qué no hace falta». Las que no contestes quedan sin contestar en el recibo.",
  ].join("\n");
}

export type EntradaLector = {
  readonly objetivo: string;
  readonly clase: ClaseObjetivo;
  readonly diff: string;
  readonly vivas: readonly RoturaEtiquetada[];
  readonly equivalentes: readonly { readonly etiqueta: string; readonly razon: string }[];
  readonly liston: number;
  readonly archivos: readonly { readonly archivo: string; readonly porcentaje: number | null }[];
  /** Segunda ronda: lo que objetaste, con lo que contestó la autora. */
  readonly anteriores?: readonly ObjecionAnterior[];
  /** El código fuente completo de los archivos que se miden (con el cambio puesto): para juzgar si una rotura es equivalente hay que verlo. */
  readonly fuentes?: readonly { readonly archivo: string; readonly texto: string }[];
};

const MAX_DIFF = 60_000;
const MAX_FUENTE = 40_000;

export function peticionLector(e: EntradaLector): string {
  return [
    "Eres el lector independiente de Esme. Otro modelo hizo un cambio en el código de una persona y Esme te lo da para que lo revises: eres un modelo distinto del autor y no hablas con él salvo por lo que Esme te pasa. No modifiques nada y no uses herramientas: todo lo que hace falta está en este mensaje. Solo lee y contesta.",
    `Objetivo que se pidió (${e.clase === "reforzar" ? "reforzar pruebas: solo se puede añadir o ampliar pruebas" : "un cambio de código con sus pruebas"}):`,
    e.objetivo.trim(),
    "",
    `Fuerza del verde medida (qué parte de las roturas de una línea atrapan las pruebas; listón ${por(e.liston)}): ${e.archivos.map((a) => `${a.archivo} ${por(a.porcentaje)}`).join(", ") || "sin archivos medidos"}.`,
    e.vivas.length > 0 ? "Roturas que NINGUNA prueba atrapa:" : "Ninguna rotura quedó viva.",
    listarRoturas(e.vivas),
    ...(e.equivalentes.length > 0 ? ["", "La autora dice que estas roturas son equivalentes (no cambian lo que hace el programa):", ...e.equivalentes.map((x) => `- ${x.etiqueta}: ${x.razon}`)] : []),
    "",
    ...(e.fuentes && e.fuentes.length > 0
      ? ["El código fuente COMPLETO de lo que se mide (con el cambio puesto). Para decir si una rotura es equivalente, mira aquí:", ...e.fuentes.flatMap((f) => [`--- ${f.archivo}`, "```", recortar(f.texto, MAX_FUENTE), "```"]), ""]
      : ["(No se te pasa el código fuente de lo que se mide: si no puedes comprobar que una rotura es equivalente, di que no estás de acuerdo; no des por buena una razón que no puedes ver.)", ""]),
    "El cambio (diff):",
    "```diff",
    recortar(e.diff, MAX_DIFF),
    "```",
    ...(e.anteriores && e.anteriores.length > 0
      ? [
        "",
        "Es tu segunda lectura. En la primera objetaste esto, y la autora contestó:",
        ...e.anteriores.map((o) => `- ${o.id} · ${o.archivo}:${o.linea} · ${o.texto}\n    respuesta de la autora: ${o.respuesta ?? "(no contestó)"}`),
        "Devuelve solo las que siguen en pie (repite su id) y las nuevas que veas. Lo que ya quedó contestado, no lo repitas.",
      ]
      : []),
    "",
    "Qué buscar: errores en el cambio, pruebas que no prueban lo que dicen (o que pasan por casualidad), casos sin cubrir que el objetivo pedía, y si las roturas que la autora da por equivalentes de verdad lo son.",
    "Mira también el ACOPLAMIENTO: ¿alguna prueba nueva depende de detalles internos (el orden de llamadas internas, mocks que reproducen la secuencia exacta de la implementación, nombres privados, el texto del código) en vez del comportamiento que se ve desde fuera? Si es así, objétalo: esas pruebas «atrapan» roturas sin proteger a nadie.",
    "Etiquetas: usa SOLO las etiquetas de roturas que aparecen arriba (R1, R2…); no inventes otras. Si no puedes comprobar algo, dilo en la objeción en vez de darlo por bueno.",
    "Cada objeción lleva archivo y línea (de los archivos del cambio) y una frase llana. No hagas objeciones de estilo.",
    "Responde SOLO con un objeto JSON, sin texto antes ni después, con esta forma:",
    "{\"objeciones\": [{\"archivo\": \"src/a.ts\", \"linea\": 12, \"texto\": \"…\"}], \"equivalentes\": [{\"etiqueta\": \"R2\", \"deAcuerdo\": true, \"razon\": \"…\"}]}",
    "«objeciones» vacía si no tienes ninguna. En «equivalentes» solo las etiquetas que la autora dio por equivalentes: deAcuerdo true si de verdad no cambian el comportamiento, false si sí lo cambian.",
  ].join("\n");
}
