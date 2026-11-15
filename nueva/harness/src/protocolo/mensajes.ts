// Utilidades del cable: respuestas JSON-RPC, validación de parámetros y el divisor de líneas con tope de tamaño.
import { Compile } from "typebox/compile";
import { DEFS } from "./def.js";
import { METODOS, type NombreMetodo } from "./esquemas.js";
import { CODIGOS, ErrorProtocolo } from "./codigos.js";

export type IdRpc = string | number;
export const respuestaOk = (id: IdRpc, result: unknown) => ({ jsonrpc: "2.0" as const, id, result });
export const respuestaError = (id: IdRpc | null, code: number, message: string, data?: unknown) =>
  ({ jsonrpc: "2.0" as const, id, error: { code, message, ...(data !== undefined ? { data } : {}) } });

const validadores = new Map<string, ReturnType<typeof Compile>>();
function validadorDe(metodo: NombreMetodo) {
  let v = validadores.get(metodo);
  if (!v) {
    const nombre = (METODOS[metodo].params as unknown as { $ref: string }).$ref;
    v = Compile({ $defs: DEFS, $ref: nombre } as never);
    validadores.set(metodo, v);
  }
  return v;
}

/** Valida los parámetros de un método con su esquema. Lanza `parametrosInvalidos` con los primeros errores. */
export function validarParametros(metodo: NombreMetodo, params: unknown): void {
  const v = validadorDe(metodo);
  if (v.Check(params)) return;
  const errores = v.Errors(params).slice(0, 4).map((e) => `${e.instancePath || "/"}: ${e.message}`);
  throw new ErrorProtocolo(CODIGOS.parametrosInvalidos, `parámetros no válidos para ${metodo}`, { errores });
}

/**
 * Parte un flujo de bytes en líneas (un mensaje por línea) sin guardar nunca más de `max` bytes de una línea.
 * Una línea que lo supera se descarta ENTERA hasta su salto de línea y se avisa una vez con `alExceder`; el resto sigue.
 */
export class DivisorLineas {
  private trozos: Buffer[] = [];
  private total = 0;
  private descartando = false;
  constructor(private readonly max: number, private readonly alLinea: (linea: string) => void, private readonly alExceder: () => void) {}

  push(chunk: Buffer | string): void {
    const b = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
    let inicio = 0;
    for (;;) {
      const i = b.indexOf(10, inicio);
      if (i === -1) { this.acumular(b.subarray(inicio)); return; }
      this.acumular(b.subarray(inicio, i));
      this.terminar();
      inicio = i + 1;
    }
  }
  private acumular(b: Buffer): void {
    if (this.descartando || b.length === 0) return;
    this.total += b.length;
    if (this.total > this.max) { this.descartando = true; this.trozos = []; this.alExceder(); return; }
    this.trozos.push(Buffer.from(b));
  }
  private terminar(): void {
    const era = this.descartando;
    const linea = era ? "" : Buffer.concat(this.trozos).toString("utf8");
    this.trozos = []; this.total = 0; this.descartando = false;
    if (!era && linea.trim() !== "") this.alLinea(linea);
  }
}
