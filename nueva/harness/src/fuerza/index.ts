export * from "./tipos.js";
export { enmascararCodigo, lineasQueNoSonCodigo } from "./enmascarar.js";
export { aplicarRotura, candidatasReservadas, candidatasRotura, elegirReservadas, generarRoturas, type ReservadasElegidas } from "./roturas.js";
export { evaluarListon, intervaloWilson, resumirArchivo } from "./estadistica.js";
export { compararMedidas, type ComparacionArchivo, type ComparacionMedidas } from "./comparar.js";
export { diferenciaHuellas, huellaCarpeta, type Huella } from "./huella.js";
export { detectarEstrategia, type EstrategiaDetectada } from "./corredores.js";
export { juzgarRotura, medirFuerza } from "./medir.js";
export type { Corredor, Ejecucion, EstadoEjecucion } from "./corredores.js";
export { lanzarEnCopia, resolverAislamiento, type EstadoAislamientoMedicion } from "./aislar.js";
export { CacheMutantes, claveMutante, huellaPruebasDirectas, type EstadisticasCacheMutantes, type HuellaPruebasArchivo, type OpcionesHuellaPruebas } from "./cache.js";
export {
  aplicarHunkEnReversa,
  parsearHunksDiff,
  sondearHunksDiff,
  validarRutaDiffSegura,
  verificarSelloSondaHunks,
  type EstadoHunkSonda,
  type HunkDiff,
  type HunkIgnorado,
  type MotivoHunkIgnorado,
  type OpcionesSondaHunks,
  type ResultadoHunkSonda,
  type ResultadoParseoDiffHunks,
  type ResultadoSondaHunks,
} from "./sonda-hunk.js";
