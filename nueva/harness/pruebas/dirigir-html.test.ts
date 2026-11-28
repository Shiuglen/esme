// La página del recibo: un solo archivo que se lee sola, sin red, sin animaciones, con lo que se puede decidir arriba, y sin
// que nada de lo que escribió una IA o la persona pueda meter etiquetas en ella.
import { describe, expect, it } from "vitest";
import { paginaDelRecibo } from "../src/dirigir/html.js";
import { verificarRecibo } from "../src/dirigir/recibo.js";
import { reciboDeEjemplo, reciboSinHuellaDeEjemplo } from "./ayudas/recibo-ejemplo.js";
import { sellarRecibo } from "../src/dirigir/recibo.js";

const html = paginaDelRecibo(reciboDeEjemplo());
const textoPlano = html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ");

describe("la página del recibo", () => {
  it("es un solo archivo: sin red, sin hojas ni imágenes de fuera, y con un único script que solo copia una orden al portapapeles", () => {
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).toMatch(/<meta name="viewport"/);
    const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
    expect(scripts).toHaveLength(1);
    expect(scripts[0]![0]).not.toMatch(/<script[^>]*\bsrc=/i);
    expect(scripts[0]![1]).toContain("navigator.clipboard");
    expect(scripts[0]![1]).not.toMatch(/fetch|XMLHttpRequest|WebSocket|sendBeacon|eval\(|Function\(|https?:|localStorage|document\.cookie|import\(/);
    expect(html).not.toMatch(/<link\b/i);
    expect(html).not.toMatch(/<img\b[^>]*src="http/i);
    expect(html).not.toMatch(/url\((?!data:|"data:|'data:)/);
    expect(html).not.toMatch(/https?:\/\//);
    // las fuentes van dentro
    expect(html).toMatch(/@font-face[^}]*data:font\/woff2;base64,/);
  });

  it("sin animaciones", () => {
    expect(html).not.toMatch(/@keyframes|animation\s*:|transition\s*:/);
  });

  it("arriba: el objetivo, el veredicto y tres cifras; después «Lo que puedes decidir»", () => {
    const i = (s: string) => html.indexOf(s);
    expect(textoPlano).toContain("Sube la fuerza de las pruebas de src/limites.ts");
    expect(textoPlano).toContain("Comprobado con fuerza");
    expect(i("El verde vale")).toBeGreaterThan(-1);
    expect(i("Lo que costó")).toBeGreaterThan(-1);
    expect(i("Lo que tardó")).toBeGreaterThan(-1);
    expect(i("Lo que puedes decidir")).toBeGreaterThan(i("El verde vale"));
  });

  it("las secciones, en el orden pedido", () => {
    const orden = ["Lo que puedes decidir", "Qué se hizo", "Por qué así", "Qué se comprobó", "Qué dijo el lector", "Cuánto costó", "Rastro"];
    const pos = orden.map((s) => html.indexOf(`>${s}<`));
    for (const p of pos) expect(p).toBeGreaterThan(-1);
    expect([...pos].sort((a, b) => a - b)).toEqual(pos);
  });

  it("el verde antes y después, en bruto y sin contar las equivalentes, bien separados", () => {
    expect(textoPlano).toMatch(/44 %/);
    expect(textoPlano).toMatch(/89 %/);
    expect(textoPlano).toMatch(/en bruto/i);
    expect(textoPlano).toMatch(/sin contar 1 equivalente/i);
    expect(textoPlano).toMatch(/100 %/);
  });

  it("la fuerza por archivo con su «k de n», barras y las roturas vivas con su línea y lo que se cambió", () => {
    expect(textoPlano).toContain("8 de 9");
    expect(textoPlano).toContain("4 de 9");
    expect(html).toMatch(/class="barra/);
    expect(textoPlano).toContain("src/limites.ts:12");
    expect(textoPlano).toContain("if (x < 10) return 1;");
    expect(textoPlano).toContain("if (x <= 10) return 1;");
  });

  it("las órdenes para decidir se pueden copiar tal cual", () => {
    for (const o of ["esme-dirigir aplicar dir-20261126-ab12cd", "esme-dirigir descartar dir-20261126-ab12cd", "esme-dirigir reforzar dir-20261126-ab12cd", "esme-dirigir otra dir-20261126-ab12cd"]) expect(html).toContain(`<code class="orden">${o}</code>`);
  });

  it("por qué así: la IA elegida, su motivo y las descartadas con su porqué", () => {
    expect(textoPlano).toContain("claude-code/haiku");
    expect(textoPlano).toContain("va por tu suscripción");
    expect(textoPlano).toContain("claude-code/sonnet");
    expect(textoPlano).toContain("tope diario de peticiones");
  });

  it("qué dijo el lector: modelo, si es de la misma casa, y cada objeción con su estado", () => {
    expect(textoPlano).toContain("misma casa");
    expect(textoPlano).toContain("pruebas/limites.test.ts:8");
    expect(textoPlano).toContain("contestada");
  });

  it("lo que no se pudo obtener se dice «sin dato», no un cero", () => {
    expect(textoPlano).toContain("sin dato");
  });

  it("el rastro lleva la huella entera y las versiones", () => {
    const r = reciboDeEjemplo();
    expect(html).toContain(r.huella.valor);
    expect(textoPlano).toContain("versión 2");
  });

  it("nada de lo que escribió una IA o la persona se cuela como etiqueta", () => {
    const malo = sellarRecibo({ ...reciboSinHuellaDeEjemplo(), objetivo: { ...reciboSinHuellaDeEjemplo().objetivo, texto: "<script>alert(1)</script><img src=x onerror=alert(2)>" } });
    const h = paginaDelRecibo(malo);
    expect(h).not.toContain("<script>alert");
    expect([...h.matchAll(/<script\b/gi)]).toHaveLength(1); // solo el del botón de copiar
    expect(h).not.toContain("<img src=x");
    expect(h).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  it("las marcas del motor toleradas se dicen en la página, junto a «nada fuera de la copia»", () => {
    const base = reciboSinHuellaDeEjemplo();
    const r = sellarRecibo({ ...base, comprobacion: { ...base.comprobacion, integridad: { ...base.comprobacion.integridad, toleradas: ["nuevo: .claude/.cc-writes"] } } });
    expect(paginaDelRecibo(r)).toContain("nuevo: .claude/.cc-writes");
  });

  it("la página se genera de un recibo válido y no cambia su huella", () => {
    const r = reciboDeEjemplo();
    paginaDelRecibo(r);
    expect(verificarRecibo(r).valido).toBe(true);
  });

  it("legible en el teléfono: una columna estrecha y tablas que no revientan", () => {
    expect(html).toMatch(/@media \(max-width:\s*\d+px\)/);
    expect(html).toMatch(/overflow-x:\s*auto/);
    expect(html).toMatch(/font-variant-numeric:\s*tabular-nums/);
  });

  it("el veredicto «No pasó» se ve distinto, y se dice por qué", () => {
    const r = sellarRecibo({ ...reciboSinHuellaDeEjemplo(), veredicto: { nivel: "no-paso", titulo: "No pasó", margen: "no-aplica", razones: [{ criterio: "a", cumple: false, texto: "Las pruebas no pasan: falla 1" }] } });
    const h = paginaDelRecibo(r);
    expect(h).toContain("No pasó");
    expect(h).toContain("Las pruebas no pasan: falla 1");
    expect(h).toMatch(/class="veredicto rojo"/);
  });

  it("arriba hay un resumen en frases llanas, y las decisiones tienen un botón que copia la orden", () => {
    expect(html.indexOf("EN POCAS PALABRAS")).toBeGreaterThan(-1);
    expect(textoPlano).toContain("Pediste una cosa y se hizo en una copia aparte.");
    for (const o of ["aplicar", "descartar", "reforzar", "otra"]) expect(html).toContain(`data-orden="esme-dirigir ${o} dir-20261126-ab12cd"`);
  });

  it("la fuerza fuera de muestra decide y sale primero, con la de dentro de muestra aparte, y se dice si es solo una muestra", () => {
    expect(textoPlano).toMatch(/Fuera de muestra, con roturas que la IA nunca vio/);
    expect(textoPlano).toMatch(/Esta cifra decide/);
    expect(textoPlano).toContain("Fuera de muestra: lo que decide");
    expect(textoPlano).toContain("Dentro de muestra (informa)");
    expect(textoPlano).toContain("se midieron las 9 roturas posibles");
    const base = reciboSinHuellaDeEjemplo();
    const f = base.comprobacion.fuerza;
    if ("sinDato" in f) throw new Error("el ejemplo debe tener fuerza");
    const muestra = sellarRecibo({ ...base, comprobacion: { ...base.comprobacion, fuerza: { ...f, despues: { ...f.despues, bruta: [{ ...f.despues.bruta[0]!, total: 60, candidatas: 61, limitadoPorTope: true }] } } } });
    expect(paginaDelRecibo(muestra).replace(/<[^>]+>/g, " ")).toContain("se midieron 60 de 61 roturas posibles (una muestra)");
  });

  it("si no se midió fuera de muestra, la página lo dice y no deja que la cifra de dentro valga", () => {
    const base = reciboSinHuellaDeEjemplo();
    const f = base.comprobacion.fuerza;
    if ("sinDato" in f) throw new Error("el ejemplo debe tener fuerza");
    const r = sellarRecibo({ ...base, comprobacion: { ...base.comprobacion, fuerza: { ...f, fueraDeMuestra: { sinDato: true, motivo: "no había roturas reservadas" } } } });
    const t = paginaDelRecibo(r).replace(/<[^>]+>/g, " ");
    expect(t).toContain("No se midió fuera de muestra");
    expect(t).toContain("la cifra de dentro de muestra no basta");
  });

  it("dice qué pruebas deja fuera la comprobación, dónde corrió lo medido, que el coste no está contrastado y que la huella no es una firma", () => {
    const base = reciboSinHuellaDeEjemplo();
    const r = sellarRecibo({ ...base, comprobacion: { ...base.comprobacion, pruebas: { ...base.comprobacion.pruebas, excluidas: ["pruebas/aislamiento.test.ts"] } } });
    const t = paginaDelRecibo(r).replace(/<[^>]+>/g, " ");
    expect(t).toContain("no corre todas las pruebas del proyecto");
    expect(t).toContain("pruebas/aislamiento.test.ts");
    expect(t).toContain("sin red");
    expect(t).toContain("Coste sin contrastar");
    expect(t).toContain("No es una firma");
  });

  it("avisa si los datos están en una carpeta temporal (se pierden al reiniciar) y no avisa si no lo están", () => {
    expect(html).toContain("están en una carpeta temporal");
    const base = reciboSinHuellaDeEjemplo();
    const r = sellarRecibo({ ...base, rastro: { ...base.rastro, datos: "/home/ana/.local/share/esme", copia: "/home/ana/.local/share/esme/copias/s-1" } });
    expect(paginaDelRecibo(r)).not.toContain("están en una carpeta temporal");
  });

  it("si el código medido no corrió aislado, la página lo dice con su motivo", () => {
    const base = reciboSinHuellaDeEjemplo();
    const f = base.comprobacion.fuerza;
    if ("sinDato" in f) throw new Error("el ejemplo debe tener fuerza");
    const r = sellarRecibo({ ...base, comprobacion: { ...base.comprobacion, fuerza: { ...f, mediciones: f.mediciones.map((m) => ({ ...m, aislamiento: { aislado: false, nombre: "ninguno", red: true, hogar: "vacio" as const, entorno: "lista-blanca" as const, motivo: "no hay bwrap" } })) } } });
    const t = paginaDelRecibo(r).replace(/<[^>]+>/g, " ");
    expect(t).toContain("NO corrió aislado");
    expect(t).toContain("no hay bwrap");
  });
});
