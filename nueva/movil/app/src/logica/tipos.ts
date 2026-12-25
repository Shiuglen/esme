// Lo que enseña la app. Todo en español llano; lo técnico va en `detalle`.
export type Sello = "comprobado" | "no-paso" | "sin-comprobar";
export type EstadoTarea = "creando" | "en-marcha" | "terminada" | "cancelada" | "cortada" | "error" | "aplicada" | "descartada" | "cerrada";

export type EstadoPaso = "en-curso" | "hecho" | "fallo" | "esperando";
export type ClasePaso = "empieza" | "lee" | "escribe" | "ejecuta" | "dice" | "otra" | "aviso" | "fin";
export type Paso = {
  readonly id: string;
  readonly clase: ClasePaso;
  readonly titulo: string;
  /** Lo que ves al abrir el paso (la orden, el resultado…). */
  readonly detalle?: string;
  /** Lo que contestó la herramienta, tal cual (suele venir en inglés): se enseña plegado y marcado como texto original. */
  readonly salida?: string;
  readonly estado: EstadoPaso;
  readonly en: number;
};

export type Aprobacion = {
  readonly id: string;
  readonly sesion: string;
  readonly idLlamada: string;
  /** «Quiere ejecutar una orden en tu ordenador». */
  readonly que: string;
  /** Lo que pasa si dices que sí. */
  readonly consecuencia: string;
  /** Por qué pregunta Esme. */
  readonly porQue?: string;
  /** La orden o la ruta tal cual, para quien quiera verla. */
  readonly literal?: string;
  readonly usaRed: boolean;
  /** Sin copia de seguridad: actúa directo en el ordenador. */
  readonly riesgoAlto: boolean;
  readonly vence: number;
  readonly en: number;
};

export type Comprobacion = { readonly nombre: string; readonly orden: string; readonly paso: boolean; readonly estado: string; readonly origen: string; readonly salida?: string };
export type ReciboVista = {
  readonly resultado: "completado" | "denegado" | "cancelado" | "error";
  readonly textoFinal: string;
  readonly costeUsd?: number;
  readonly llamadas: number;
  readonly herramientas: readonly string[];
  readonly denegaciones: number;
  readonly error?: string;
};
export type Veredicto = {
  readonly sello: Sello;
  readonly resumen: string;
  readonly comprobaciones: readonly Comprobacion[];
  readonly avisos: readonly string[];
};

export type Tarea = {
  readonly id: string;
  readonly titulo: string;
  readonly carpeta?: string;
  readonly estado: EstadoTarea;
  readonly pasos: readonly Paso[];
  readonly pendientes: readonly Aprobacion[];
  readonly recibo?: ReciboVista;
  readonly veredicto?: Veredicto;
  readonly copiaPendiente: boolean;
  readonly ultimoSeq: number;
  readonly en: number;
  /** Si ya se recibieron sus eventos desde el principio (si no, solo hay el resumen de la lista). */
  readonly completa: boolean;
};

export const VIVAS: readonly EstadoTarea[] = ["creando", "en-marcha"];
export const esViva = (t: Tarea): boolean => VIVAS.includes(t.estado);
