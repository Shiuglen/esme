// Contrato Copia de trabajo: la tarea trabaja en una copia aislada de la carpeta del usuario.
// Garantiza: `diferencias` no modifica nada; `aplicar` solo vuelca esas diferencias en el origen;
// `descartar` borra la copia y deja el origen intacto; tras aplicar o descartar la copia no se reutiliza.

export type Diferencia = {
  readonly ruta: string;
  readonly tipo: "anadido" | "modificado" | "borrado";
};

export interface CopiaDeTrabajo {
  readonly origen: string;
  /** Carpeta de la copia, donde trabajan las herramientas. */
  readonly ruta: string;
  diferencias(): Promise<readonly Diferencia[]>;
  aplicar(): Promise<readonly Diferencia[]>;
  descartar(): Promise<void>;
}

export interface CreadorCopias {
  crear(origen: string): Promise<CopiaDeTrabajo>;
}

// Copia aislada real (paso 3): además del contrato base, tiene identidad, parche, y captura/restauración
// de ficheros para los puntos de guardado de la sesión.
// Garantiza: la carpeta `origen` no se toca hasta `aplicar`; `aplicar` falla sin dejar nada a medias si
// `origen` cambió desde `crear`; `descartar` no deja carpeta, worktree ni rama; `restaurar` deja los
// ficheros de la copia exactamente como los capturó `capturar`.
export interface CopiaAislada extends CopiaDeTrabajo {
  readonly id: string;
  readonly modo: "git" | "carpeta";
  /** Parche (formato git, binario incluido) con lo que la copia cambió respecto a su estado inicial. */
  parche(): Promise<string>;
  /** Copia los ficheros de trabajo (sin `.git`) a `destino`. */
  capturar(destino: string): Promise<void>;
  /** Deja los ficheros de trabajo exactamente como están en `origen` (una captura previa). */
  restaurar(origen: string): Promise<void>;
  /** Avisos del recibo: enlaces que salen de la carpeta y ficheros que se ejecutan solos más tarde (ganchos, scripts…). No bloquean nada. */
  avisos(): Promise<readonly string[]>;
  /** Carpetas de git (la de la copia y la común del repositorio real) que el aislamiento debe mostrar en solo lectura. */
  rutasGit(): Promise<readonly string[]>;
}

export type OpcionesCopia = { readonly id?: string; readonly limiteBytes?: number };

export interface CreadorCopiasAisladas extends CreadorCopias {
  crear(origen: string, opciones?: OpcionesCopia): Promise<CopiaAislada>;
  abrir(id: string): Promise<CopiaAislada | undefined>;
  listar(): Promise<readonly string[]>;
}
