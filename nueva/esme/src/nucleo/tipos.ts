// Tipos de lo que el harness manda. Los de los métodos salen del esquema de `nueva/harness/protocolo.schema.json`; aquí solo lo que la cara lee.
export type Veredicto = "comprobado" | "no-paso" | "sin-comprobar";
export type ReciboComprobacion = { id: string; nombre: string; orden: string; estado: string; paso: boolean; codigo: number | null; ms: number; salida: string; motivo?: string };
export type ReciboVerificacion = { veredicto: Veredicto; resumen: string; comprobaciones: ReciboComprobacion[]; avisos: string[]; ignoradas: string[]; origenPlan: string; en: number };
export type Diferencia = { ruta: string; tipo: "anadido" | "modificado" | "borrado" };
export type RespuestaAprobacion = "permitir-una-vez" | "permitir-prefijo" | "denegar";
export type Evento = { tipo: string; en: number; sesion: string; [k: string]: any };
export type Notificacion = { sesion: string; seq: number; evento: Evento };
export type ModeloInfo = {
  id: string; proveedor?: string; razonamiento: boolean; niveles: string[]; ventana?: number; precio?: { entradaPorMillon: number; salidaPorMillon: number };
  estadistica: { tareas: number; comprobadas: number; noPasaron: number; acierto: number | null; costeMedio: number | null };
};
export type Cosa = { id: string; tipo: string; nombre: string; titulo: string; descripcion: string; autor: string; fuente: string; origen: string; instalable: boolean };
export type Permiso = { clave: string; capacidad: "procesos" | "ficheros" | "red" | "variables"; detalle: string; obligatorio: boolean; conocido: boolean };
export type Manifiesto = {
  id: string; nombre: string; tipo: string; descripcion: string; version: string;
  origen: { fuente: string; repo: string; web: string; fuenteUrl: string; fecha: string; licencia: string };
  firma: { firmada: boolean; por: string | null; nota: string }; instalable: boolean; motivoNoInstalable?: string;
  instalacion: { metodo: string; paquete?: string }; transporte: string; permisos: Permiso[]; noSeSabe: string[];
};
export type Prueba = { ok: boolean; arranco: boolean; herramientas: { nombre: string; fichas: number; soloLectura: boolean }[]; fichasTotal: number; llamadaPrueba: { herramienta: string; ok: boolean; salida: string } | null; violaciones: string[]; motivos: string[]; ms: number };
export type Instalado = { id: string; nombre: string; tipo: string; version: string; hash: string; carpeta: string; permisos: string[]; fecha: string; directa: boolean; estadoHash: "ok" | "cambiado" | "falta" };
export type Entorno = { modeloDePrueba: boolean; tiendaDeMentira: boolean; crecerDeMentira: boolean; ejemplo: string; lineas: string; catalogo: { total?: number; [k: string]: unknown }; clavePuesta: boolean; clavesPuestas?: string[] };
