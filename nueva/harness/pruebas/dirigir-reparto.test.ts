// El reparto: qué IA se elige para el trabajo, con su motivo en una frase llana y cada alternativa descartada con su porqué.
// Y el lector independiente: de otra casa si se puede; si no, otro modelo de Claude y el recibo lo dice.
import { describe, expect, it } from "vitest";
import { repartirIA, repartirLector, type OpcionIA } from "../src/dirigir/reparto.js";

const claude: OpcionIA[] = ["haiku", "sonnet", "opus"].map((m) => ({ id: `claude-code/${m}` }));
const gratis: OpcionIA[] = [
  { id: "openrouter/google/gemma-4-31b-it:free", ventana: 262144 },
  { id: "openrouter/nvidia/nemotron-3-ultra-550b-a55b:free", ventana: 1000000 },
  { id: "openrouter/cohere/north-mini-code:free", ventana: 256000 },
  { id: "openrouter/liquid/lfm-2.5-2.6b:free", ventana: 65536 },
];
const pago: OpcionIA[] = [{ id: "anthropic/claude-opus-5", precio: { entradaPorMillon: 5, salidaPorMillon: 25 } }, { id: "deepseek/deepseek-chat", precio: { entradaPorMillon: 0.3, salidaPorMillon: 1 } }];

describe("repartirIA: la regla escrita", () => {
  it("para un bucle elige el modelo pequeño de Claude por suscripción, aunque haya gratis más baratos", () => {
    const r = repartirIA({ clase: "reforzar", disponibles: [...gratis, ...claude, ...pago], modelo: "auto" });
    expect(r.elegida).toBe("claude-code/haiku");
    expect(r.motivo).toMatch(/suscripción/);
    expect(r.motivo).toMatch(/tope diario/);
    expect(r.motivo.split("\n")).toHaveLength(1); // una frase llana, no un párrafo
  });

  it("deja escritas las alternativas descartadas, cada una con su porqué", () => {
    const r = repartirIA({ clase: "cambiar", disponibles: [...gratis, ...claude, ...pago], modelo: "auto" });
    const por = (id: string) => r.descartadas.find((d) => d.id === id || d.ids?.includes(id));
    expect(por("claude-code/sonnet")?.porque).toMatch(/solo si/i);
    expect(por("claude-code/opus")?.porque).toMatch(/solo si/i);
    expect(por("openrouter/google/gemma-4-31b-it:free")?.porque).toMatch(/tope diario de peticiones/);
    expect(por("deepseek/deepseek-chat")?.porque).toMatch(/dinero/);
    // todos los modelos disponibles están o elegidos o descartados con motivo: ninguno desaparece en silencio
    const vistos = new Set([r.elegida, ...r.descartadas.flatMap((d) => d.ids ?? [d.id])]);
    for (const m of [...gratis, ...claude, ...pago]) expect(vistos.has(m.id), m.id).toBe(true);
    for (const d of r.descartadas) expect(d.porque.length).toBeGreaterThan(10);
  });

  it("la escalera va de pequeño a grande, solo con lo que hay", () => {
    expect(repartirIA({ clase: "cambiar", disponibles: claude, modelo: "auto" }).escalera).toEqual(["claude-code/haiku", "claude-code/sonnet", "claude-code/opus"]);
    expect(repartirIA({ clase: "cambiar", disponibles: [claude[1]!, claude[2]!], modelo: "auto" }).escalera).toEqual(["claude-code/sonnet", "claude-code/opus"]);
  });

  it("si el pequeño ya se probó y no llegó, sube al siguiente y lo dice", () => {
    const r = repartirIA({ clase: "reforzar", disponibles: claude, modelo: "auto", yaProbadas: [{ id: "claude-code/haiku", porque: "no llegó al listón tras 3 intentos" }] });
    expect(r.elegida).toBe("claude-code/sonnet");
    expect(r.motivo).toMatch(/haiku/i);
    expect(r.motivo).toMatch(/no llegó al listón/);
    expect(r.descartadas.find((d) => d.id === "claude-code/haiku")?.porque).toMatch(/no llegó al listón tras 3 intentos/);
  });

  it("si ya se probaron todas, no inventa: no elige ninguna y lo dice", () => {
    const r = repartirIA({ clase: "reforzar", disponibles: claude, modelo: "auto", yaProbadas: claude.map((c) => ({ id: c.id, porque: "no llegó" })) });
    expect(r.elegida).toBeNull();
    expect(r.motivo).toMatch(/ya se probaron/i);
  });

  it("un modelo pedido a mano se respeta y se dice que lo pediste tú", () => {
    const r = repartirIA({ clase: "reforzar", disponibles: [...claude, ...gratis], modelo: "claude-code/sonnet" });
    expect(r.elegida).toBe("claude-code/sonnet");
    expect(r.motivo).toMatch(/lo pediste/i);
    expect(r.descartadas.find((d) => d.id === "claude-code/haiku")?.porque).toMatch(/pediste/i);
  });

  it("un modelo pedido que no existe no se sustituye en silencio", () => {
    const r = repartirIA({ clase: "reforzar", disponibles: claude, modelo: "claude-code/fantasma" });
    expect(r.elegida).toBeNull();
    expect(r.motivo).toMatch(/no está disponible/);
  });

  it("sin Claude por suscripción: queda la gratis con más ventana, avisando del tope; los de pago nunca sin pedirlos", () => {
    const r = repartirIA({ clase: "reforzar", disponibles: [...gratis, ...pago], modelo: "auto" });
    expect(r.elegida).toBe("openrouter/nvidia/nemotron-3-ultra-550b-a55b:free");
    expect(r.motivo).toMatch(/tope diario/);
    const sinNada = repartirIA({ clase: "reforzar", disponibles: pago, modelo: "auto" });
    expect(sinNada.elegida).toBeNull();
    expect(sinNada.motivo).toMatch(/sin gastar dinero/);
  });

  it("los modelos de ensayo no se eligen solos", () => {
    const r = repartirIA({ clase: "reforzar", disponibles: [{ id: "falso:aprende" }, ...claude], modelo: "auto" });
    expect(r.elegida).toBe("claude-code/haiku");
    expect(r.descartadas.find((d) => d.id === "falso:aprende")?.porque).toMatch(/ensayo/);
  });
});

describe("repartirLector: otro modelo distinto del autor, mejor de otra casa", () => {
  it("con clave de OpenRouter, primero los gratis (otra casa), el de más ventana primero; Claude queda de refuerzo", () => {
    const r = repartirLector({ autor: "claude-code/haiku", disponibles: [...claude, ...gratis], hayClaveOpenRouter: true });
    expect(r.candidatos[0]).toMatchObject({ id: "openrouter/nvidia/nemotron-3-ultra-550b-a55b:free", casa: "openrouter", mismaCasa: false });
    expect(r.candidatos.some((c) => c.id === "claude-code/sonnet" && c.mismaCasa)).toBe(true);
    expect(r.candidatos.some((c) => c.id === "claude-code/haiku")).toBe(false);
    expect(r.descartados.find((d) => d.id === "claude-code/haiku")?.porque).toMatch(/autor/);
  });

  it("sin clave de OpenRouter: solo Claude, y cada candidato avisa que es la misma casa", () => {
    const r = repartirLector({ autor: "claude-code/haiku", disponibles: [...claude, ...gratis], hayClaveOpenRouter: false });
    expect(r.candidatos.map((c) => c.id)).toEqual(["claude-code/sonnet", "claude-code/opus"]);
    expect(r.candidatos.every((c) => c.mismaCasa)).toBe(true);
    expect(r.descartados.find((d) => d.id.startsWith("openrouter/"))?.porque).toMatch(/clave/);
  });

  it("no hay lector posible: lo dice, no inventa", () => {
    const r = repartirLector({ autor: "claude-code/haiku", disponibles: [claude[0]!], hayClaveOpenRouter: false });
    expect(r.candidatos).toEqual([]);
  });
});

describe("reparto: los detalles que la regla promete", () => {
  const cinco: OpcionIA[] = ["a", "b", "c", "d", "e"].map((n, i) => ({ id: `openrouter/x/${n}:free`, ventana: 1000 - i }));
  const ids = (xs: readonly { id: string }[]) => xs.map((x) => x.id);

  it("las familias descartadas se cuentan y llevan sus ids; una sola gratis es «1 modelo»", () => {
    const r = repartirIA({ clase: "cambiar", disponibles: [...claude, gratis[0]!, ...pago], modelo: "auto" });
    const g = r.descartadas.find((d) => d.id.startsWith("OpenRouter gratis"))!;
    expect(g.id).toBe("OpenRouter gratis (1 modelo)");
    expect(g.ids).toEqual([gratis[0]!.id]);
    const p = r.descartadas.find((d) => d.id.startsWith("Modelos de pago"))!;
    expect(p.id).toBe("Modelos de pago (2 modelos)");
    expect(p.ids).toEqual(pago.map((x) => x.id));
    // sin gratis ni de pago no hay familia vacía
    expect(repartirIA({ clase: "cambiar", disponibles: claude, modelo: "auto" }).descartadas.map((d) => d.id)).toEqual(["claude-code/sonnet", "claude-code/opus"]);
  });

  it("una familia de pago no mete a Claude, a los de ensayo ni a los gratis", () => {
    const r = repartirIA({ clase: "cambiar", disponibles: [...claude, { id: "falso:x" }, gratis[0]!, pago[1]!], modelo: "auto" });
    expect(r.descartadas.find((d) => d.id.startsWith("Modelos de pago"))!.ids).toEqual([pago[1]!.id]);
    expect(r.descartadas.find((d) => d.id.startsWith("OpenRouter gratis"))!.ids).toEqual([gratis[0]!.id]);
  });

  it("al subir a Sonnet, Opus sigue «solo si Sonnet no llega» y Haiku consta como ya probado", () => {
    const r = repartirIA({ clase: "reforzar", disponibles: claude, modelo: "auto", yaProbadas: [{ id: "claude-code/haiku", porque: "no llegó" }] });
    expect(r.descartadas.find((d) => d.id === "claude-code/opus")!.porque).toMatch(/Opus solo si Sonnet no llega/);
    expect(r.descartadas.find((d) => d.id === "claude-code/haiku")!.porque).toMatch(/^ya se probó y no llegó/);
  });

  it("un modelo pedido deja el resto como «no la pediste», también las familias", () => {
    const r = repartirIA({ clase: "reforzar", disponibles: [...claude, ...gratis, ...pago], modelo: "claude-code/opus" });
    expect(r.descartadas.every((d) => d.porque === "no la pediste")).toBe(true);
    expect(r.descartadas.some((d) => d.ids?.includes(pago[0]!.id))).toBe(true);
  });

  it("sin Claude, la más grande de las gratis, y las otras gratis dicen que tienen menos ventana; las ya probadas se saltan", () => {
    const r = repartirIA({ clase: "reforzar", disponibles: cinco, modelo: "auto" });
    expect(r.elegida).toBe("openrouter/x/a:free");
    expect(r.descartadas.find((d) => d.id.startsWith("OpenRouter gratis"))).toMatchObject({ porque: "otra gratis con menos ventana", ids: ids(cinco.slice(1)) });
    const s = repartirIA({ clase: "reforzar", disponibles: cinco, modelo: "auto", yaProbadas: [{ id: "openrouter/x/a:free", porque: "no llegó" }] });
    expect(s.elegida).toBe("openrouter/x/b:free");
    // si empatan en ventana, manda el orden del nombre
    const empate = repartirIA({ clase: "reforzar", disponibles: [{ id: "openrouter/x/z:free", ventana: 5 }, { id: "openrouter/x/m:free", ventana: 5 }], modelo: "auto" });
    expect(empate.elegida).toBe("openrouter/x/m:free");
    // sin ventana conocida cuenta como cero
    expect(repartirIA({ clase: "reforzar", disponibles: [{ id: "openrouter/x/s:free" }, { id: "openrouter/x/t:free", ventana: 1 }], modelo: "auto" }).elegida).toBe("openrouter/x/t:free");
  });

  it("el lector gratis: solo las tres primeras por ventana; las demás constan como descartadas", () => {
    const r = repartirLector({ autor: "claude-code/haiku", disponibles: [...claude, ...cinco], hayClaveOpenRouter: true });
    expect(ids(r.candidatos.filter((c) => c.casa === "openrouter"))).toEqual(["openrouter/x/a:free", "openrouter/x/b:free", "openrouter/x/c:free"]);
    expect(r.candidatos.filter((c) => c.casa === "openrouter").every((c) => c.motivo === "otra casa y gratis" && !c.mismaCasa)).toBe(true);
    expect(r.descartados.filter((d) => d.id.startsWith("openrouter/")).map((d) => d.id)).toEqual(["openrouter/x/d:free", "openrouter/x/e:free"]);
    expect(r.descartados.find((d) => d.id === "openrouter/x/d:free")!.porque).toMatch(/solo se intentan las tres primeras/);
    // con exactamente tres no se descarta ninguna
    expect(repartirLector({ autor: "claude-code/haiku", disponibles: cinco.slice(0, 3), hayClaveOpenRouter: true }).descartados).toEqual([]);
    // sin gratis no hay nada que descartar por la clave
    expect(repartirLector({ autor: "claude-code/haiku", disponibles: claude, hayClaveOpenRouter: false }).descartados.map((d) => d.id)).toEqual(["claude-code/haiku"]);
  });

  it("el orden de los lectores de Claude es Sonnet, Haiku, Opus, sin el autor, y dice que es la misma casa", () => {
    expect(ids(repartirLector({ autor: "claude-code/opus", disponibles: claude, hayClaveOpenRouter: false }).candidatos)).toEqual(["claude-code/sonnet", "claude-code/haiku"]);
    expect(ids(repartirLector({ autor: "claude-code/sonnet", disponibles: claude, hayClaveOpenRouter: false }).candidatos)).toEqual(["claude-code/haiku", "claude-code/opus"]);
    const c = repartirLector({ autor: "claude-code/haiku", disponibles: claude, hayClaveOpenRouter: false }).candidatos[0]!;
    expect(c).toMatchObject({ casa: "anthropic", mismaCasa: true, motivo: "otro modelo de Claude (misma casa que el autor)" });
    // un autor de otra casa: el lector de Claude es de otra casa
    expect(repartirLector({ autor: "deepseek/chat", disponibles: claude, hayClaveOpenRouter: false }).candidatos[0]).toMatchObject({ mismaCasa: false, motivo: "otra casa" });
  });

  it("un autor de ensayo solo lo leen modelos de ensayo, y no a sí mismo", () => {
    const f: OpcionIA[] = [{ id: "falso:autora" }, { id: "falso:lectora" }, ...claude];
    const r = repartirLector({ autor: "falso:autora", disponibles: f, hayClaveOpenRouter: false });
    expect(r.candidatos.find((c) => c.id === "falso:lectora")).toMatchObject({ casa: "falso", mismaCasa: true, motivo: "modelo de ensayo" });
    expect(r.candidatos.some((c) => c.id === "falso:autora")).toBe(false);
    expect(r.descartados.find((d) => d.id === "falso:autora")!.porque).toMatch(/autor/);
    // un autor real no es leído por modelos de ensayo
    expect(repartirLector({ autor: "claude-code/haiku", disponibles: f, hayClaveOpenRouter: false }).candidatos.some((c) => c.casa === "falso")).toBe(false);
  });
});
