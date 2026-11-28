// Los tipos de «la fuerza del verde»: qué es una rotura, cómo se juzga y qué forma tiene una medida.
//
// La FUERZA DEL VERDE de un archivo es la parte de las roturas de una línea que se le pueden hacer que las pruebas del proyecto
// atrapan. «Todo pasa» dice que el código cumple las pruebas; la fuerza dice cuánto valen esas pruebas.
// Todo lo de este directorio se mide en COPIAS: la carpeta real no se escribe nunca (`huella` lo comprueba).

/** Rango de líneas (1 es la primera), los dos extremos incluidos. */
export type RangoLineas = { readonly desde: number; readonly hasta: number };

export const OPERADORES_ROTURA = [
  "< por <=", "<= por <", "> por >=", ">= por >",
  "=== por !==", "!== por ===", "== por !=", "!= por ==",
  "&& por ||", "|| por &&",
  "+ por -", "- por +",
  "true por false", "false por true", "quitar !",
  "constante +1", "constante -1",
  "borrar guarda", "borrar return/throw",
] as const;
export type OperadorRotura = (typeof OPERADORES_ROTURA)[number];

/** Los operadores RESERVADOS: nunca van en la lista que se le da a quien escribe las pruebas. Sirven para medir fuera de muestra. */
export const OPERADORES_RESERVADOS = [
  "negar condición", "condición siempre cierta", "condición siempre falsa",
  "borrar asignación", "borrar llamada", "retornar null",
  "++ por --", "+= por -=", "cambiar cadena",
] as const;
export type OperadorReservado = (typeof OPERADORES_RESERVADOS)[number];

/** Un cambio de UNA línea. `id` identifica la rotura por su contenido (no por su número de línea): sirve para medir dos veces lo mismo. */
export type Rotura = {
  readonly id: string;
  /** Ruta relativa a la carpeta, con «/». */
  readonly archivo: string;
  readonly linea: number;
  /** Columna (desde 1) donde empieza el texto cambiado. */
  readonly columna: number;
  readonly operador: OperadorRotura | OperadorReservado;
  /** La línea entera como estaba. */
  readonly antes: string;
  /** La línea entera como queda rota (una línea vacía si se borró). */
  readonly despues: string;
};

export type OpcionesRoturas = {
  /** Ruta que llevarán las roturas (por defecto, «archivo»). */
  readonly archivo?: string;
  readonly semilla?: number;
  /** Máximo de roturas por archivo (60 por defecto). */
  readonly tope?: number;
  /** Solo las roturas de estas líneas (por ejemplo, las que un cambio tocó). */
  readonly rango?: RangoLineas | readonly RangoLineas[];
};

export type EstadoRotura = "atrapada" | "viva" | "sin-juzgar";
export type MotivoSinJuzgar = "no-compila" | "tiempo" | "inestable" | "error" | "interrumpida" | "sin-pruebas" | "desfasada";

export type ResultadoRotura = {
  readonly rotura: Rotura;
  readonly estado: EstadoRotura;
  readonly motivo?: MotivoSinJuzgar;
  /** Pruebas que fallaron (solo si fue atrapada), con el archivo de prueba delante. */
  readonly pruebasQueFallaron?: readonly string[];
  readonly ms: number;
  readonly detalle?: string;
};

export type Intervalo = { readonly bajo: number; readonly alto: number };

export type MotivoNoMedido =
  | "base-no-pasa" | "sin-orden-de-pruebas" | "sin-pruebas-relacionadas"
  | "archivo-no-encontrado" | "ruta-no-permitida" | "tipo-no-soportado" | "error";

export type MedidaArchivo = {
  readonly archivo: string;
  readonly estado: "medido" | "no-medido";
  readonly motivo?: MotivoNoMedido;
  readonly detalleMotivo?: string;
  /** Roturas que se midieron. */
  readonly total: number;
  readonly atrapadas: number;
  readonly vivas: number;
  readonly sinJuzgar: number;
  /** atrapadas + vivas: sobre ellas se calcula el porcentaje. */
  readonly juzgadas: number;
  /** atrapadas / juzgadas (de 0 a 1); `null` si no se juzgó ninguna. */
  readonly porcentaje: number | null;
  /** Intervalo de Wilson al 95 % de ese porcentaje. */
  readonly intervalo: Intervalo;
  readonly listaVivas: readonly Rotura[];
  readonly sinJuzgarPorMotivo: Readonly<Record<string, number>>;
  readonly resultados: readonly ResultadoRotura[];
  /** Roturas posibles (después de aplicar el rango y antes del tope). */
  readonly candidatas: number;
  readonly limitadoPorTope: boolean;
};

export type Estrategia = "vitest-relacionadas" | "orden" | "sin-orden";
export type VeredictoListon = "llega" | "llega-sin-margen" | "no-llega" | "sin-medir";

export type VeredictoArchivo = {
  readonly archivo: string;
  readonly veredicto: VeredictoListon;
  readonly porcentaje: number | null;
  /** Extremo bajo del intervalo: lo mínimo que se puede afirmar con estos datos. */
  readonly cotaBaja: number;
};

export type VeredictoListonMedida = {
  readonly liston: number;
  readonly archivos: readonly VeredictoArchivo[];
  readonly global: VeredictoListon;
};

export type BaseArchivo = {
  /** Archivo medido, o «*» si la base es una sola para toda la orden. */
  readonly clave: string;
  readonly paso: boolean;
  readonly repeticiones: number;
  readonly pruebas: number;
  /** Fallos que salen siempre (la base no pasa). */
  readonly fallosConstantes: readonly string[];
  /** Fallos que salen a veces sin tocar nada: se apartan. */
  readonly inestables: readonly string[];
  readonly ms: number;
  readonly motivo?: MotivoNoMedido;
  readonly detalle?: string;
};

export type ResumenHuella = {
  readonly antes: string;
  readonly despues: string;
  readonly entradas: number;
  /** Nada de la carpeta real cambió mientras se medía. */
  readonly intacta: boolean;
  /** Si no está intacta, qué cambió (hasta 20 entradas). */
  readonly cambios: readonly string[];
};

export type MedidaFuerza = {
  readonly version: 1;
  readonly inicio: string;
  readonly duracionMs: number;
  readonly carpeta: string;
  readonly estrategia: Estrategia;
  /** La orden de prueba (solo con la estrategia «orden»). */
  readonly orden?: string;
  readonly semilla: number;
  readonly tope: number;
  readonly paralelo: number;
  /** Copias que de verdad midieron a la vez (menos que `paralelo` si hay pocas roturas o la orden de pruebas no admite correr en paralelo). */
  readonly paraleloEfectivo: number;
  readonly plazoMs: number;
  readonly base: {
    readonly paso: boolean;
    readonly repeticiones: number;
    /** Pruebas apartadas por inestables: «archivo de prueba::nombre». */
    readonly apartadas: readonly string[];
    /** Cosas que la persona debe saber de cómo se comprobó la base. */
    readonly avisos: readonly string[];
    readonly detalle: readonly BaseArchivo[];
  };
  readonly archivos: readonly MedidaArchivo[];
  readonly veredicto: VeredictoListonMedida;
  readonly ejecuciones: { readonly base: number; readonly mutantes: number; readonly confirmaciones: number };
  readonly huella: ResumenHuella;
  readonly limpieza: { readonly copias: number; readonly borradas: boolean };
  readonly interrumpida: boolean;
  /** Dónde corrió el código que se midió: si estuvo aislado, sin red, con qué HOME y con qué entorno. */
  readonly aislamiento: import("./aislar.js").EstadoAislamientoMedicion;
  /** Estadísticas de la caché incremental de mutantes, cuando está activada. */
  readonly cache?: { readonly carpeta: string; readonly aciertos: number; readonly fallos: number; readonly guardados: number };
};

export type ProgresoMedicion = {
  readonly fase: "copias" | "base" | "roturas" | "rotura" | "limpieza";
  readonly mensaje: string;
  readonly hechas?: number;
  readonly total?: number;
};

export type OpcionesMedicion = {
  /** La carpeta REAL del proyecto. Solo se lee. */
  readonly carpeta: string;
  /** Archivos fuente a medir, relativos a `carpeta`. Si se dan `roturas` y no `archivos`, son los de las roturas. */
  readonly archivos?: readonly string[];
  /** Medir ESTAS roturas en vez de generarlas (para medir dos veces lo mismo, antes y después de reforzar). */
  readonly roturas?: readonly Rotura[];
  readonly semilla?: number;
  /** Tope de roturas por archivo (60 por defecto). */
  readonly tope?: number;
  /** Por archivo, las líneas que se miden (por ejemplo, las que el cambio tocó). */
  readonly rangos?: Readonly<Record<string, RangoLineas | readonly RangoLineas[]>>;
  /** Copias que miden a la vez (4 por defecto). */
  readonly paralelo?: number;
  readonly estrategia?: "auto" | "vitest-relacionadas" | "orden";
  /** La orden de prueba, si no se quiere la que deduce el detector del motor. */
  readonly orden?: string;
  /** Plazo de cada ejecución de pruebas (ms). */
  readonly plazoMs?: number;
  /** Cuántas veces se corre la base antes de medir (2 por defecto): lo que falla solo a veces se aparta. */
  readonly repeticionesBase?: number;
  /** Listón para el veredicto (0,8 por defecto). */
  readonly liston?: number;
  /** Dónde se hacen las copias (por defecto, `ESME_FUERZA_TMP` o una carpeta del temporal del sistema). */
  readonly raizTemporal?: string;
  /** Caché incremental de veredictos por huella: `true` usa `<raizTemporal>/cache-mutantes`; una ruta usa esa carpeta; `false`/omitido la desactiva. */
  readonly cache?: string | boolean;
  /** Dar a las pruebas un HOME vacío en vez del real (por defecto SÍ: el código roto a propósito no debe tocar la casa de la persona). `false` solo para proyectos cuyas pruebas dependen de su HOME. */
  readonly aislarHome?: boolean;
  /** Dónde corren las pruebas: por defecto dentro del aislamiento del motor (bwrap: sin red, sistema en solo lectura, HOME vacío) si está; `false` = sin aislamiento (solo si se pide). */
  readonly aislamiento?: import("../aislamiento/index.js").Aislamiento | false;
  /** Variables de entorno extra para las pruebas. */
  readonly entorno?: Readonly<Record<string, string>>;
  readonly senal?: AbortSignal;
  readonly alProgreso?: (p: ProgresoMedicion) => void;
};

export const SEMILLA_POR_DEFECTO = 20261126;
export const TOPE_POR_DEFECTO = 60;
export const PARALELO_POR_DEFECTO = 4;
export const LISTON_POR_DEFECTO = 0.8;
export const PLAZO_POR_DEFECTO_MS = 120_000;
