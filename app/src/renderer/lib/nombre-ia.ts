// Cómo se llama en una frase la IA que hizo algo: el proveedor que la persona eligió (Claude, Gemini, OpenRouter…), nunca
// el programa que lo mueve por debajo (Claude Code, Gemini CLI, Qwen Code). Decidido con operador el 9-nov: Esme es el
// arnés; la persona elige proveedores o suscripciones, no programas. Un agente que no es de nadie conocido sí se llama
// por su nombre, porque eso es lo que la persona instaló.
import { proveedorDe } from '../../main/motores/proveedor-persona'

export function nombreIA(t: { motor: string; modelo?: string | null; motorNombre?: string }): string {
  const p = proveedorDe(t.motor, t.modelo, t.motorNombre)
  return p.id === 'claves' ? 'Esme' : p.nombre
}
