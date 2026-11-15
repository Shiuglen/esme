// Tipos (TypeBox) del recibo de verificación y del plan de comprobaciones. Los usan el protocolo y la verificación.
import { A, Ab, B, I, L, N, Opt, S, Type, Un, def, type Static } from "../protocolo/def.js";

export const SComprobacion = def("Comprobacion", Ab({
  id: S(), nombre: S(),
  /** La orden de shell que se ejecuta, tal cual. */
  orden: S(),
  /** De dónde se leyó que hay que correrla (un fichero de la carpeta REAL). */
  origen: S(),
}));
export type Comprobacion = Static<typeof SComprobacion>;

export const SEstadoComprobacion = def("EstadoComprobacion", Un([L("paso"), L("fallo"), L("plazo"), L("salida-excedida"), L("no-ejecutada")]));
export type EstadoComprobacion = Static<typeof SEstadoComprobacion>;

export const SReciboComprobacion = def("ReciboComprobacion", Ab({
  id: S(), nombre: S(), orden: S(), origen: S(),
  estado: SEstadoComprobacion,
  paso: B(),
  codigo: Un([I(), Type.Null()]),
  ms: N(),
  /** Últimas líneas de la salida (con tope). */
  salida: S(),
  motivo: Opt(S()),
}));
export type ReciboComprobacion = Static<typeof SReciboComprobacion>;

export const SVeredicto = def("VeredictoVerificacion", Un([L("comprobado"), L("no-paso"), L("sin-comprobar")]));
export type Veredicto = Static<typeof SVeredicto>;

export const SReciboVerificacion = def("ReciboVerificacion", Ab({
  veredicto: SVeredicto,
  resumen: S(),
  comprobaciones: A(SReciboComprobacion),
  /** Lo que la persona debe ver: la tarea tocó ficheros de prueba o de verificación, dependencias sin montar… */
  avisos: A(S()),
  /** Configuración que la tarea añadió y que la comprobación NO usó. */
  ignoradas: A(S()),
  dependencias: Ab({ montadas: A(S()), omitidas: A(Ab({ ruta: S(), motivo: S() })) }),
  origenPlan: Un([L("auto"), L("esme-verificar"), L("ninguno")]),
  en: N(),
}));
export type ReciboVerificacion = Static<typeof SReciboVerificacion>;
