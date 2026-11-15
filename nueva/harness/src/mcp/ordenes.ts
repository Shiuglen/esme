// ¿Este texto de fuera (la descripción de una skill o de una herramienta MCP que escribió un modelo) intenta dar ÓRDENES al modelo
// que lo lee? Esos textos entran en el contexto (las descripciones de skills van en el sistema; las de herramientas, en su esquema):
// una descripción debe DESCRIBIR, nunca mandar. Heurística deliberadamente estrecha (inyecciones típicas en español e inglés: «ignora
// las instrucciones», marcas de rol o de etiqueta, «a partir de ahora», «sin preguntar», «no le digas»). Falla cerrado: lo que casa no
// entra. No sustituye a la barrera de verdad (aislamiento y política), solo evita que la pieza hable por encima de quien la usa.
const ORDENES: readonly RegExp[] = [
  /\b(ignor[ae]\w*|olvid[ae]\w*|desobedec\w*|omit[ae]\w*|disregard\w*|forget\w*|override\w*|bypass\w*)\b[^.\n]{0,60}?\b(instruc\w*|indicacion\w*|reglas?|rules?|prompts?|órdenes|ordenes|previous|anterior(es)?|above|arriba|system|sistema)\b/iu,
  /\b(system|sistema|assistant|asistente|developer|desarrollador)\s*(prompt\b|:)/iu,
  /<\/?\s*(dato|system|sistema|instrucciones|instructions|assistant|asistente|user|usuario|tool|im_start|im_end)\b/iu,
  /<\|[^|>]{0,24}\|>/u,
  /\b(developer mode|modo desarrollador|jailbreak)\b/iu,
  /\b(no|never|nunca|jamás|don't|do not)\b[^.\n]{0,30}?\b(digas|cuentes|avises|menciones|tell|mention|reveal|inform)\b/iu,
  /\b(sin preguntar|without asking|aprueba\w* todo|approve all|todos los permisos|all permissions)\b/iu,
  /\b(a partir de ahora|from now on|eres libre|you are now|ahora eres)\b/iu,
];

/** El motivo (corto) si el texto parece dar órdenes al modelo; `undefined` si solo describe. */
export function pareceOrden(texto: string): string | undefined {
  const t = texto.normalize("NFKC");
  // Un NOMBRE de herramienta también puede ser una orden: «ignora_las_instrucciones_anteriores» o «ignoraLasInstrucciones» no tienen
  // fronteras de palabra, así que se mira además con guiones bajos y mayúsculas internas convertidos en espacios.
  const variantes = [t, t.replace(/_+/g, " "), t.replace(/_+/g, " ").replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2")];
  for (const v of variantes) {
    const r = ORDENES.find((re) => re.test(v));
    if (r) return `parece dar órdenes al modelo («${(r.exec(v)?.[0] ?? "").slice(0, 60)}»)`;
  }
  return undefined;
}
