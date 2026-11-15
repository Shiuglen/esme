// Qué puede pedir un teléfono. Lista blanca de métodos del protocolo del harness: todo lo demás se rechaza ANTES de tocar el
// harness. Código sin dependencias de Node (lo usa el puente y lo usan las pruebas del cliente).

export const METODOS_PERMITIDOS = [
  "sesion.lista", // ver tareas
  "sesion.leer", // ver lo que hizo una tarea
  "sesion.crear", // lanzar una tarea (solo en carpetas permitidas para el móvil; lo comprueba el puente)
  "eventos.suscribir", // eventos en vivo y reconexión con `desde`
  "eventos.cancelar",
  "aprobacion.responder", // contestar aprobaciones (solo «una vez» o «denegar»)
  "copia.diferencia", // ver diferencias
  "copia.avisos", // avisos del recibo
  "copia.aplicar",
  "copia.descartar",
] as const;
export type MetodoMovil = (typeof METODOS_PERMITIDOS)[number];
const PERMITIDOS: ReadonlySet<string> = new Set(METODOS_PERMITIDOS);
export const esMetodoPermitido = (m: unknown): m is MetodoMovil => typeof m === "string" && PERMITIDOS.has(m);

/** Respuestas de aprobación que un teléfono puede dar. «permitir-prefijo» deja una regla permanente: eso se hace en el ordenador. */
export const RESPUESTAS_PERMITIDAS: readonly string[] = ["permitir-una-vez", "denegar"];

export const CODIGOS_MOVIL = {
  formato: -32600,
  metodoNoPermitido: -32601,
  parametros: -32602,
  carpetaNoPermitida: -32070,
  demasiadasPeticiones: -32071,
  harnessNoDisponible: -32072,
} as const;

export class ErrorMovil extends Error {
  constructor(readonly codigo: number, mensaje: string, readonly datos?: unknown) { super(mensaje); this.name = "ErrorMovil"; }
}

export type Peticion = { readonly jsonrpc: "2.0"; readonly id: number | string; readonly method: string; readonly params?: Record<string, unknown> };

/** Valida la forma de una petición de un teléfono (nada de lotes ni de notificaciones sin respuesta). */
export function leerPeticion(x: unknown): Peticion {
  if (typeof x !== "object" || x === null || Array.isArray(x)) throw new ErrorMovil(CODIGOS_MOVIL.formato, "se espera una petición, no un lote");
  const p = x as Record<string, unknown>;
  if (p.jsonrpc !== "2.0" || typeof p.method !== "string") throw new ErrorMovil(CODIGOS_MOVIL.formato, "petición mal formada");
  if (typeof p.id !== "number" && typeof p.id !== "string") throw new ErrorMovil(CODIGOS_MOVIL.formato, "falta el número de la petición");
  if (p.params !== undefined && (typeof p.params !== "object" || p.params === null || Array.isArray(p.params))) throw new ErrorMovil(CODIGOS_MOVIL.parametros, "los datos de la petición no son un objeto");
  return p as unknown as Peticion;
}

/**
 * Comprueba método y datos. Devuelve los datos que se reenvían al harness (que puede haber retocado: la carpeta ya viene resuelta).
 * `resolverCarpeta` devuelve la ruta real si la carpeta está permitida para el móvil y `undefined` si no.
 */
export function revisarPeticion(p: Peticion, resolverCarpeta: (carpeta: string) => string | undefined): Record<string, unknown> {
  if (!esMetodoPermitido(p.method)) throw new ErrorMovil(CODIGOS_MOVIL.metodoNoPermitido, "el teléfono no puede hacer esto");
  const params: Record<string, unknown> = { ...(p.params ?? {}) };
  if (p.method === "sesion.crear") {
    if (typeof params.carpeta !== "string" || params.carpeta.length === 0) throw new ErrorMovil(CODIGOS_MOVIL.parametros, "falta la carpeta");
    if (params.modo === "completo") throw new ErrorMovil(CODIGOS_MOVIL.parametros, "el modo sin protección no se puede pedir desde el teléfono");
    if (params.red === true) throw new ErrorMovil(CODIGOS_MOVIL.parametros, "dar acceso a internet a una tarea se decide en el ordenador");
    const real = resolverCarpeta(params.carpeta);
    if (real === undefined) throw new ErrorMovil(CODIGOS_MOVIL.carpetaNoPermitida, "esa carpeta no está permitida para el móvil");
    params.carpeta = real;
  }
  if (p.method === "aprobacion.responder" && !RESPUESTAS_PERMITIDAS.includes(params.respuesta as string)) {
    throw new ErrorMovil(CODIGOS_MOVIL.parametros, "desde el teléfono solo se puede permitir una vez o denegar");
  }
  return params;
}
