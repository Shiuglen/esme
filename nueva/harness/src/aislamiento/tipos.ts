// Aislamiento del sistema para las órdenes de shell (paso 4).
// Garantiza: con un perfil distinto de `completo`, la orden NUNCA corre sin aislar: si no hay aislamiento
// disponible, no se ejecuta y el resultado lo dice (`noEjecutada`). Con `completo` corre sin aislar, pero con
// el mismo entorno filtrado, plazo, tope de salida y muerte del árbol de procesos.
import type { PerfilAislamiento } from "../contratos/index.js";

export type EstadoAislamiento = {
  readonly disponible: boolean;
  readonly nombre: string;
  readonly version?: string;
  /** Si no está disponible: por qué. */
  readonly motivo?: string;
};

export type OpcionesOrden = {
  /** Copia de trabajo: directorio de trabajo de la orden y única ruta con escritura (salvo `solo-lectura`). */
  readonly carpeta: string;
  /** Permite red dentro del aislamiento. Por defecto no hay red. */
  readonly red?: boolean;
  readonly senal?: AbortSignal;
  readonly plazoMs?: number;
  /** Bytes máximos de salida (stdout y stderr juntos). Al pasarlo se corta y se mata el árbol. */
  readonly topeSalida?: number;
  /** HOME contra el que se tapan los secretos. Por defecto, el HOME del entorno. */
  readonly home?: string;
  /** Rutas a tapar: relativas a HOME o absolutas. Por defecto, `SECRETOS_POR_DEFECTO`. */
  readonly secretos?: readonly string[];
  /** Zócalos y ficheros absolutos a tapar. Por defecto, `zocalosPorDefecto()`. */
  readonly zocalos?: readonly string[];
  /** Rutas que deben verse (solo lectura) aunque estén bajo el /tmp privado, p. ej. el .git de un worktree. */
  readonly soloLectura?: readonly string[];
  /** Entorno de origen para la lista de permitidos. Por defecto, `process.env`. */
  readonly entorno?: NodeJS.ProcessEnv;
  /** Variables que se AÑADEN a la lista de permitidos (p. ej. caches en /tmp para npm). Las elige quien llama, no la tarea. */
  readonly entornoExtra?: Readonly<Record<string, string>>;
  /** Carpetas de fuera que se ven en SOLO LECTURA dentro de la copia, en `hasta` (ruta relativa a la copia): p. ej.
   *  `node_modules` o `.venv` de la carpeta real. Si `hasta` existe y no es una carpeta (un enlace, un fichero) o algún
   *  componente de la ruta es un enlace, la orden no se ejecuta. */
  readonly montajes?: readonly { readonly desde: string; readonly hasta: string }[];
  readonly alDato?: (trozo: Buffer) => void;
  /** Texto para la entrada estándar de la orden (los ganchos reciben así el evento). */
  readonly entrada?: string;
};

export type ResultadoOrden = {
  readonly codigo: number | null;
  readonly senal: string | null;
  /** Stdout y stderr mezclados, en orden de llegada, como mucho `topeSalida` bytes. */
  readonly salida: string;
  readonly vencio: boolean;
  readonly abortado: boolean;
  readonly truncada: boolean;
  readonly ms: number;
  /** ¿Corrió dentro de un aislamiento del sistema? */
  readonly aislado: boolean;
  readonly perfil: PerfilAislamiento;
  /** Si no se llegó a ejecutar (no hay aislamiento, fallo al lanzar…): por qué. */
  readonly noEjecutada?: string;
};

export interface Aislamiento {
  readonly nombre: string;
  disponible(): Promise<EstadoAislamiento>;
  ejecutar(orden: string, perfil: PerfilAislamiento, opciones: OpcionesOrden): Promise<ResultadoOrden>;
}

export const PLAZO_POR_DEFECTO_MS = 120_000;
export const PLAZO_MAXIMO_MS = 15 * 60_000;
export const TOPE_SALIDA_POR_DEFECTO = 1024 * 1024;
