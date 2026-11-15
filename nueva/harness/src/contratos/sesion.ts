// Contrato Sesión: árbol de entradas añadible (id + padre). Nada se borra: volver atrás mueve la hoja.
// Garantiza: `anadir` cuelga de la hoja actual; `bifurcar` no altera la sesión origen;
// `volverA` solo acepta ids existentes; `compactar` conserva el original y añade un resumen.
import type { Coste, MensajeModelo, Uso } from "./proveedor.js";

export type CuerpoEntrada =
  | { readonly tipo: "mensaje"; readonly mensaje: MensajeModelo }
  | { readonly tipo: "uso"; readonly uso: Uso; readonly coste: Coste }
  | { readonly tipo: "punto"; readonly etiqueta: string }
  | { readonly tipo: "compactacion"; readonly resumen: string; readonly hasta: string }
  /** «Permitir siempre este prefijo en esta sesión» (paso 4): vale para lo que viene después en la rama. */
  | { readonly tipo: "regla"; readonly prefijo: readonly string[]; readonly accion: "permitir"; readonly red?: boolean };

export type Entrada = CuerpoEntrada & {
  readonly id: string;
  readonly padre: string | null;
  readonly en: number;
};

export interface Sesion {
  readonly id: string;
  /** Id de la entrada actual (la hoja), o null si está vacía. */
  hoja(): string | null;
  anadir(cuerpo: CuerpoEntrada): Entrada;
  /** Entradas desde la raíz hasta la hoja, en orden. */
  rama(): readonly Entrada[];
  /** Nueva sesión independiente cuya hoja es `desde` (por defecto, la hoja actual). */
  bifurcar(desde?: string): Sesion;
  /** Marca un punto de guardado en la hoja actual y devuelve su id. */
  marcarPunto(etiqueta: string): string;
  volverA(id: string): void;
  /** Sustituye, para el modelo, la rama hasta `hasta` por un resumen. Devuelve la entrada nueva. */
  compactar(resumen: string, hasta: string): Entrada;
}

// Sesión guardada en disco (paso 3): JSONL que solo crece, una línea por entrada.
// Garantiza: cada `anadir`, `volverA` y `marcarPunto` queda escrito antes de devolver; abrir el fichero
// reproduce exactamente el árbol y la hoja; una última línea cortada por un fallo se ignora.
export interface SesionPersistente extends Sesion {
  /** Ruta del fichero JSONL. */
  readonly ruta: string;
  /** Carpeta de origen declarada al crear la sesión (la de la persona), si la hay. */
  readonly origen: string | undefined;
  entrada(id: string): Entrada | undefined;
  /** Carpeta donde se guardan los ficheros de un punto de guardado. */
  dirInstantanea(punto: string): string;
}
