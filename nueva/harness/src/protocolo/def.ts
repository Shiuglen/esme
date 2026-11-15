// Registro de definiciones del protocolo: cada tipo con nombre vive en `$defs` del JSON Schema y se referencia con `$ref`.
// Así el esquema que se escribe a fichero y los validadores del servidor salen de las MISMAS definiciones TypeBox.
import Type, { type Static, type TSchema } from "typebox";

export const DEFS: Record<string, TSchema> = {};

/** Registra `schema` con ese nombre y devuelve una referencia que conserva el tipo estático. */
export function def<T extends TSchema>(nombre: string, schema: T) {
  if (DEFS[nombre]) throw new Error(`definición repetida: ${nombre}`);
  DEFS[nombre] = schema;
  return Type.Unsafe<Static<T>>({ $ref: `#/$defs/${nombre}` });
}

export const S = (o: Record<string, unknown> = {}) => Type.String(o);
export const N = (o: Record<string, unknown> = {}) => Type.Number(o);
export const I = (o: Record<string, unknown> = {}) => Type.Integer(o);
export const B = () => Type.Boolean();
export const L = <T extends string>(v: T) => Type.Literal(v);
export const A = <T extends TSchema>(t: T, o: Record<string, unknown> = {}) => Type.Array(t, o);
export const Opt = <T extends TSchema>(t: T) => Type.Optional(t);
export const Un = Type.Union;
/** Objeto abierto (los resultados y eventos admiten campos nuevos: compatibilidad hacia delante). */
export const Ab = <T extends Record<string, TSchema>>(p: T) => Type.Object(p);
/** Objeto cerrado (los parámetros de una petición no admiten campos desconocidos). */
export const Ce = <T extends Record<string, TSchema>>(p: T) => Type.Object(p, { additionalProperties: false });

export const pascal = (s: string) => s.split(/[.\-_]/).filter(Boolean).map((p) => p[0]!.toUpperCase() + p.slice(1)).join("");
export type { Static, TSchema };
export { Type };
