// Contrato Herramienta: algo que el modelo puede pedir ejecutar.
// Garantiza: declara sus `efectos` (la política decide sin heurísticas) y las `rutas` que tocará
// ANTES de ejecutar; ejecutar respeta la señal de corte y no lanza por fallos esperables (devuelve ok:false).

export type Efecto = "leer" | "escribir" | "ejecutar" | "red";

/** JSON Schema de los parámetros (objeto). */
export type EsquemaParametros = {
  readonly type: "object";
  readonly properties: Readonly<Record<string, unknown>>;
  readonly required?: readonly string[];
};

export type ResultadoHerramienta = { readonly ok: boolean; readonly salida: string };

export type ContextoEjecucion = {
  /** Carpeta de trabajo (la copia aislada en uso real). */
  readonly carpeta: string;
  readonly senal: AbortSignal;
  readonly alActualizar?: (parcial: string) => void;
  /** Perfil de aislamiento decidido por la política para esta llamada (la herramienta de órdenes lo usa). */
  readonly perfil?: "solo-lectura" | "escritura-en-copia" | "completo";
  /** La política permitió red dentro del aislamiento para esta llamada. */
  readonly red?: boolean;
};

export interface Herramienta<P = Record<string, unknown>> {
  readonly nombre: string;
  readonly descripcion: string;
  readonly parametros: EsquemaParametros;
  readonly efectos: readonly Efecto[];
  /** Rutas (relativas a la carpeta o absolutas) que la llamada tocaría, para decidir el aislamiento. */
  rutas?(args: P, carpeta: string): readonly string[];
  /** Orden de shell que ejecutaría la llamada, tal cual (para decidir y para enseñarla en la aprobación). */
  orden?(args: P): string | undefined;
  ejecutar(args: P, ctx: ContextoEjecucion): Promise<ResultadoHerramienta>;
}
