// De qué clase es un objetivo, si la persona no la dice: si habla de pruebas y de su fuerza, es «reforzar»; si no, «cambiar».
// La orden dice cuál entendió, para que se corrija con --clase.
export function deducirClase(objetivo: string): "reforzar" | "cambiar" {
  return /\b(refuerz\w*|fuerza (?:de las |del )?(?:pruebas|verde)|más pruebas|mejor(?:a|ar) (?:las )?pruebas|pruebas (?:de|para|del)\b)/i.test(objetivo) ? "reforzar" : "cambiar";
}
