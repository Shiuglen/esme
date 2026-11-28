// El reparto: qué IA hace el trabajo, por qué ella y qué otras se descartaron. La regla es corta y está escrita:
//   1. La más barata que pueda con un BUCLE (varios intentos seguidos).
//   2. Los modelos gratis de OpenRouter tienen un tope diario de peticiones que no alcanza para un bucle largo: para un bucle se
//      elige el modelo pequeño de Claude, que va por la suscripción de la persona y no cobra por llamada.
//   3. Si no llega al listón tras los intentos, se sube al siguiente de la escalera (pequeño, mediano, grande).
//   4. Nunca se elige solo un modelo que cobre dinero por llamada, ni uno de ensayo.
// Puro: recibe lo que hay disponible y devuelve la decisión, el motivo y las descartadas. Todo eso va al recibo.
import type { LibroEmpiricoModelos } from "../memoria/enrutador-empirico.js";
import { casaDe, type Casa, type ClaseObjetivo } from "./tipos.js";

export type OpcionIA = {
  readonly id: string;
  readonly ventana?: number;
  /** Dólares por millón de fichas (si cobra por llamada). */
  readonly precio?: { readonly entradaPorMillon: number; readonly salidaPorMillon: number };
};

export type Descartada = { readonly id: string; readonly porque: string; /** Si agrupa varios modelos con el mismo motivo. */ readonly ids?: readonly string[] };

export type Reparto = {
  readonly elegida: string | null;
  /** Una frase llana. */
  readonly motivo: string;
  readonly descartadas: readonly Descartada[];
  /** La escalera de Claude que hay disponible, de pequeño a grande. */
  readonly escalera: readonly string[];
};

export const ESCALERA_CLAUDE = ["claude-code/haiku", "claude-code/sonnet", "claude-code/opus"] as const;
const NOMBRE_CORTO: Readonly<Record<string, string>> = { "claude-code/haiku": "Haiku", "claude-code/sonnet": "Sonnet", "claude-code/opus": "Opus" };
const nombre = (id: string) => NOMBRE_CORTO[id] ?? id;

const esGratisOpenRouter = (m: OpcionIA) => m.id.startsWith("openrouter/") && m.id.endsWith(":free");
const esGratisOpenCode = (m: OpcionIA) => /^opencode-cli\/opencode\/.+-free$/.test(m.id);
const esGeminiCli = (m: OpcionIA) => m.id.startsWith("gemini-cli/");
const esEnsayo = (m: OpcionIA) => m.id.startsWith("falso");
const esClaudeCode = (m: OpcionIA) => (ESCALERA_CLAUDE as readonly string[]).includes(m.id);

export type EntradaReparto = {
  readonly clase: ClaseObjetivo;
  readonly disponibles: readonly OpcionIA[];
  /** «auto» o el id de un modelo pedido por la persona. */
  readonly modelo?: string;
  /** Las que ya se probaron en este objetivo y no llegaron, con el motivo: se sube al siguiente. */
  readonly yaProbadas?: readonly { readonly id: string; readonly porque: string }[];
  /** Libro empírico opcional para desempatar/priorizar modelos con evidencia real verificada (cota baja de Wilson). */
  readonly libroEmpirico?: Pick<LibroEmpiricoModelos, "recomendarModeloEmpirico">;
  /** Archivos objetivo (su extensión alimenta la consulta exacta al libro empírico). */
  readonly archivos?: readonly string[];
  /** Si existe `OPENROUTER_API_KEY` en este equipo; sin clave, el enrutado empírico nunca elige `openrouter/*:free`. */
  readonly hayClaveOpenRouter?: boolean;
};

const PORQUE_GRATIS = "los modelos gratis de OpenRouter tienen un tope diario de peticiones que no alcanza para un bucle de varios intentos";
const PORQUE_GRATIS_OPENCODE = "se reserva para lectura cruzada de otra casa; para un bucle principal se prefiere tu suscripción de Claude";
const PORQUE_GEMINI_CLI = "se reserva para lectura cruzada de otra casa (Google); para un bucle principal se prefiere tu suscripción de Claude";
const PORQUE_PAGO = "cobra dinero por cada llamada y Esme no gasta tu dinero sin que lo pidas";
const PORQUE_ENSAYO = "es un modelo de ensayo, sin IA de verdad: solo se usa si lo pides tú";

function agrupar(lista: readonly OpcionIA[], etiqueta: string, porque: string): Descartada[] {
  if (lista.length === 0) return [];
  return [{ id: etiqueta, ids: lista.map((m) => m.id), porque }];
}

export function repartirIA(e: EntradaReparto): Reparto {
  const disponibles = [...e.disponibles];
  const ids = new Set(disponibles.map((m) => m.id));
  const escalera = ESCALERA_CLAUDE.filter((x) => ids.has(x));
  const probadas = new Map((e.yaProbadas ?? []).map((p) => [p.id, p.porque]));
  const pedido = e.modelo && e.modelo !== "auto" ? e.modelo : undefined;

  // El resto, ordenado: lo que se descarta se dice por familias para que la lista se pueda leer.
  const descartarTodoMenos = (elegida: string | null, porqueGeneral: (m: OpcionIA) => string): Descartada[] => {
    const resto = disponibles.filter((m) => m.id !== elegida);
    const individuales = resto.filter((m) => esClaudeCode(m) || esEnsayo(m));
    const gratisOr = resto.filter(esGratisOpenRouter);
    const gratisOc = resto.filter(esGratisOpenCode);
    const geminiCli = resto.filter(esGeminiCli);
    const pago = resto.filter((m) => !esClaudeCode(m) && !esEnsayo(m) && !esGratisOpenRouter(m) && !esGratisOpenCode(m) && !esGeminiCli(m));
    return [
      ...individuales.map((m): Descartada => ({ id: m.id, porque: porqueGeneral(m) })),
      ...agrupar(gratisOc, `OpenCode gratis (${gratisOc.length} ${gratisOc.length === 1 ? "modelo" : "modelos"})`, pedido ? "no la pediste" : PORQUE_GRATIS_OPENCODE),
      ...agrupar(geminiCli, `Gemini CLI (${geminiCli.length} ${geminiCli.length === 1 ? "modelo" : "modelos"})`, pedido ? "no la pediste" : PORQUE_GEMINI_CLI),
      ...agrupar(gratisOr, `OpenRouter gratis (${gratisOr.length} ${gratisOr.length === 1 ? "modelo" : "modelos"})`, pedido ? "no la pediste" : PORQUE_GRATIS),
      ...agrupar(pago, `Modelos de pago (${pago.length} ${pago.length === 1 ? "modelo" : "modelos"})`, pedido ? "no la pediste" : PORQUE_PAGO),
    ];
  };

  if (pedido) {
    if (!ids.has(pedido)) {
      return { elegida: null, motivo: `Pediste ${pedido} y no está disponible en este equipo: no la sustituyo por otra sin que lo sepas.`, descartadas: descartarTodoMenos(null, () => "no la pediste"), escalera };
    }
    return { elegida: pedido, motivo: `Lo pediste tú (${pedido}); Esme no cambia de IA sola.`, descartadas: descartarTodoMenos(pedido, () => "no la pediste"), escalera };
  }

  const porqueIndividual = (elegida: string | null, motivoEmpirico?: string) => (m: OpcionIA): string => {
    if (esEnsayo(m)) return PORQUE_ENSAYO;
    const antes = probadas.get(m.id);
    if (antes) return `ya se probó y ${antes}`;
    if (motivoEmpirico && elegida) return `tiene menos evidencia empírica verificada que ${nombre(elegida)} para este objetivo`;
    const i = escalera.indexOf(m.id as (typeof ESCALERA_CLAUDE)[number]);
    const iElegida = elegida ? escalera.indexOf(elegida as (typeof ESCALERA_CLAUDE)[number]) : -1;
    if (i >= 0 && iElegida >= 0 && i > iElegida) return `gasta más cuota de tu suscripción; se sube a ${nombre(m.id)} solo si ${nombre(elegida!)} no llega al listón`;
    return "se prefiere una más pequeña que cumpla";
  };

  // Aprendizaje empírico opcional: si hay recibos verificados con evidencia suficiente (cota inferior de Wilson),
  // prioriza/desempata entre los modelos elegibles sin gasto automático (nunca elige de pago ni modelos de ensayo,
  // excluye OpenRouter sin clave y nunca desplaza la escalera de Claude por suscripción con modelos OpenRouter con tope diario).
  if (e.libroEmpirico) {
    const hayClaudePendiente = escalera.some((x) => !probadas.has(x));
    const elegiblesAuto = disponibles.filter((m) => {
      if (probadas.has(m.id)) return false;
      if (m.precio && (m.precio.entradaPorMillon > 0 || m.precio.salidaPorMillon > 0)) return false;
      if (esGratisOpenRouter(m)) {
        if (!e.hayClaveOpenRouter) return false;
        if (hayClaudePendiente) return false;
        return true;
      }
      return esClaudeCode(m) || esGratisOpenCode(m) || esGeminiCli(m);
    });
    if (elegiblesAuto.length > 0) {
      const ext = e.archivos && e.archivos.length > 0 ? e.archivos[0]! : "*";
      const rec = e.libroEmpirico.recomendarModeloEmpirico({
        clase: e.clase,
        extensionArchivo: ext,
        disponibles: elegiblesAuto,
        permitirDePago: false,
        yaProbadas: [...probadas.keys()],
      });
      if (
        rec.modelo !== null &&
        rec.estadistica !== null &&
        Number.isFinite(rec.estadistica.cotaInferiorWilson) &&
        !probadas.has(rec.modelo) &&
        elegiblesAuto.some((m) => m.id === rec.modelo)
      ) {
        const est = rec.estadistica;
        const ambito = rec.origen === "exacto" ? `${e.clase} · ${est.extensionArchivo}` : `${e.clase} agregado`;
        const motivo = `Evidencia empírica (${ambito}): ${nombre(rec.modelo)} logra ${est.aciertos}/${est.muestras} éxitos fuera de muestra (cota baja de Wilson ${(est.cotaInferiorWilson * 100).toFixed(1)} %).`;
        return {
          elegida: rec.modelo,
          motivo,
          descartadas: descartarTodoMenos(rec.modelo, porqueIndividual(rec.modelo, motivo)),
          escalera,
        };
      }
    }
  }

  // Primero Claude por suscripción: el primer peldaño que no se haya probado.
  const siguiente = escalera.find((x) => !probadas.has(x));
  if (siguiente) {
    const primera = escalera[0] === siguiente;
    const previas = escalera.filter((x) => probadas.has(x));
    const motivo = primera
      ? `${nombre(siguiente)} es el modelo pequeño de Claude: va por tu suscripción, no cobra por llamada y no tiene el tope diario de peticiones de los gratis, que no alcanza para un bucle de varios intentos.`
      : `${previas.map((p) => `${nombre(p)} ${probadas.get(p)}`).join("; ")}: se sube a ${nombre(siguiente)}, que también va por tu suscripción.`;
    return { elegida: siguiente, motivo, descartadas: descartarTodoMenos(siguiente, porqueIndividual(siguiente)), escalera };
  }
  if (escalera.length > 0) {
    return { elegida: null, motivo: `Ya se probaron todas las IAs de Claude de la escalera (${escalera.map(nombre).join(", ")}) y ninguna llegó al listón.`, descartadas: descartarTodoMenos(null, porqueIndividual(null)), escalera };
  }

  // Sin Claude por suscripción: lo gratis, avisando del tope. Lo que cobra no se elige solo.
  const gratis = disponibles.filter(esGratisOpenRouter).filter((m) => !probadas.has(m.id)).sort((a, b) => (b.ventana ?? 0) - (a.ventana ?? 0) || a.id.localeCompare(b.id));
  if (gratis[0]) {
    return {
      elegida: gratis[0].id,
      motivo: `No hay Claude por suscripción en este equipo: queda ${gratis[0].id}, gratis y con la ventana más grande, pero con un tope diario de peticiones que puede cortar un bucle largo.`,
      descartadas: descartarTodoMenos(gratis[0].id, porqueIndividual(gratis[0].id)).map((d) => (d.ids && d.id.startsWith("OpenRouter gratis") ? { ...d, porque: "otra gratis con menos ventana" } : d)),
      escalera,
    };
  }
  const gemini = disponibles
    .filter(esGeminiCli)
    .filter((m) => !probadas.has(m.id))
    .sort((a, b) => Number(/pro/.test(b.id)) - Number(/pro/.test(a.id)) || a.id.localeCompare(b.id));
  if (gemini[0]) {
    return {
      elegida: gemini[0].id,
      motivo: `No hay Claude por suscripción ni gratis de OpenRouter en este equipo: queda ${gemini[0].id} por tu sesión oficial de Gemini CLI.`,
      descartadas: descartarTodoMenos(gemini[0].id, porqueIndividual(gemini[0].id)).map((d) => (d.ids && d.id.startsWith("Gemini CLI") ? { ...d, porque: "otro modelo de Gemini CLI en reserva" } : d)),
      escalera,
    };
  }
  return { elegida: null, motivo: "No hay ninguna IA que se pueda usar sin gastar dinero en este equipo: conecta Claude Code o una clave de OpenRouter, o elige tú una de pago con --modelo.", descartadas: descartarTodoMenos(null, porqueIndividual(null)), escalera };
}

// ------------------------------------------------------------------------------------------------ el lector independiente

export type CandidatoLector = { readonly id: string; readonly casa: Casa; /** Misma casa que el autor: el recibo lo dice. */ readonly mismaCasa: boolean; readonly motivo: string };

export type RepartoLector = { readonly candidatos: readonly CandidatoLector[]; readonly descartados: readonly { readonly id: string; readonly porque: string }[] };

/**
 * Quién lee el cambio: otro modelo distinto del autor, mejor de otra casa. Primero los gratis de otra casa que no requieren clave
 * externa (OpenCode gratis, DeepSeek primero) y los gratis de OpenRouter (si hay clave), con la ventana más grande delante; si
 * ninguno contesta, otro modelo de Claude (y el recibo dice «misma casa»).
 */
export function repartirLector(e: { readonly autor: string; readonly disponibles: readonly OpcionIA[]; readonly hayClaveOpenRouter: boolean }): RepartoLector {
  const casaAutor = casaDe(e.autor);
  const candidatos: CandidatoLector[] = [];
  const descartados: { id: string; porque: string }[] = [];

  // Modelos de ensayo: solo leen a modelos de ensayo (nunca disparan llamadas reales a proveedores externos).
  if (casaAutor === "falso") {
    for (const m of e.disponibles.filter(esEnsayo)) {
      if (m.id === e.autor) descartados.push({ id: m.id, porque: "es el autor del cambio: no se lee a sí mismo" });
      else candidatos.push({ id: m.id, casa: "falso", mismaCasa: true, motivo: "modelo de ensayo" });
    }
    return { candidatos, descartados };
  }

  // 1) OpenRouter gratis (otra casa, con clave)
  const gratisOr = e.disponibles.filter(esGratisOpenRouter).sort((a, b) => (b.ventana ?? 0) - (a.ventana ?? 0) || a.id.localeCompare(b.id));
  if (gratisOr.length > 0) {
    if (!e.hayClaveOpenRouter) for (const m of gratisOr) descartados.push({ id: m.id, porque: "no hay clave de OpenRouter en este equipo" });
    else for (const m of gratisOr.slice(0, 3)) candidatos.push({ id: m.id, casa: "openrouter", mismaCasa: casaAutor === "openrouter", motivo: "otra casa y gratis" });
    if (e.hayClaveOpenRouter) for (const m of gratisOr.slice(3)) descartados.push({ id: m.id, porque: "hay otras gratis con más ventana; solo se intentan las tres primeras" });
  }

  // 2) OpenCode gratis (otra casa, sin clave externa: DeepSeek primero)
  const gratisOc = e.disponibles
    .filter(esGratisOpenCode)
    .filter((m) => m.id !== e.autor)
    .sort((a, b) => Number(/deepseek/.test(b.id)) - Number(/deepseek/.test(a.id)) || a.id.localeCompare(b.id));
  for (const m of gratisOc.slice(0, 3)) {
    candidatos.push({ id: m.id, casa: "opencode", mismaCasa: casaAutor === "opencode", motivo: "otra casa y gratis (OpenCode)" });
  }
  for (const m of gratisOc.slice(3)) {
    descartados.push({ id: m.id, porque: "solo se intentan los tres primeros modelos gratis de OpenCode" });
  }

  // 3) Gemini CLI oficial por ACP (otra casa: Google, sin clave externa)
  const todosGemini = e.disponibles.filter(esGeminiCli);
  for (const m of todosGemini) {
    if (m.id === e.autor) descartados.push({ id: m.id, porque: "es el autor del cambio: no se lee a sí mismo" });
  }
  const gemini = todosGemini
    .filter((m) => m.id !== e.autor)
    .sort((a, b) => Number(/pro/.test(b.id)) - Number(/pro/.test(a.id)) || a.id.localeCompare(b.id));
  for (const m of gemini.slice(0, 3)) {
    candidatos.push({
      id: m.id,
      casa: "google",
      mismaCasa: casaAutor === "google",
      motivo: casaAutor === "google" ? "otro modelo de Gemini CLI (misma casa que el autor)" : "otra casa (Google / Gemini CLI)",
    });
  }
  for (const m of gemini.slice(3)) {
    descartados.push({ id: m.id, porque: "solo se intentan los tres primeros modelos de Gemini CLI" });
  }

  // 4) Otros modelos de Claude, de menos a más cuota y distintos del autor: el de en medio primero, luego el pequeño y al final el grande.
  const claude = ["claude-code/sonnet", "claude-code/haiku", "claude-code/opus"].filter((x) => e.disponibles.some((m) => m.id === x));
  for (const id of claude) {
    if (id === e.autor) { descartados.push({ id, porque: "es el autor del cambio: no se lee a sí mismo" }); continue; }
    candidatos.push({ id, casa: "anthropic", mismaCasa: casaAutor === "anthropic", motivo: casaAutor === "anthropic" ? "otro modelo de Claude (misma casa que el autor)" : "otra casa" });
  }
  // Siempre preferimos lectores de OTRA casa antes que cualquiera de la misma casa (orden estable dentro de cada grupo).
  const ordenados = [
    ...candidatos.filter((c) => !c.mismaCasa),
    ...candidatos.filter((c) => c.mismaCasa),
  ];
  return { candidatos: ordenados, descartados };
}
