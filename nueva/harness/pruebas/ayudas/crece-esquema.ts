// Valida un evento `crecer.*` contra el JSON Schema escrito del protocolo (`protocolo.schema.json`): lo mismo que haría un cliente de otro lenguaje.
import { readFileSync } from "node:fs";
import { Compile } from "typebox/compile";
import { RUTA_ESQUEMA } from "../../src/protocolo/generar-esquema.js";

const esquema = JSON.parse(readFileSync(RUTA_ESQUEMA, "utf8")) as { $defs: Record<string, unknown> };
const v = Compile({ $defs: esquema.$defs, $ref: "#/$defs/EventoCrecer" } as never);
export const validadorEvento = (e: unknown): string[] => (v.Check(e) ? [] : v.Errors(e).slice(0, 3).map((x) => `${x.instancePath}: ${x.message}`));
