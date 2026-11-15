// «Esme crece sola»: tipos del flujo de eventos `crecer.*` y del recibo. Todo lo que ve la cara, la web y el móvil sale de aquí.
// Garantiza: cada evento lleva `sesion: "crecer"`, un número `n` creciente sin huecos y una marca de tiempo; ningún evento lleva
// rutas del equipo de la persona (las carpetas se nombran por su papel, no por su ruta) ni claves.
import type { Comparacion } from "../skills/index.js";

export type ClaseCreada = "skill" | "mcp";
export type OrigenCosa = "catalogo" | "instalado" | "creada";

type Base = { readonly sesion: "crecer"; readonly n: number; readonly en: number };

/** Un candidato a resolver la petición, con lo que pide para funcionar. */
export type Candidato = {
  readonly id: string;
  readonly tipo: "servidor" | "skill" | "paquete" | "modelo";
  readonly nombre: string;
  readonly descripcion: string;
  readonly origen: "catalogo" | "instalado";
  readonly instalable: boolean;
  readonly motivoNoInstalable?: string;
  /** 0 a 1: cuánto encaja con la petición (lo dice el modelo; si no contesta, las palabras). */
  readonly encaje: number;
  /** Lo que pide para funcionar, en claro (los permisos del manifiesto). */
  readonly pide: readonly string[];
  readonly noSeSabe: readonly string[];
};

export type EventoBuscando = Base & { readonly tipo: "crecer.buscando"; readonly peticion: string; readonly palabras: readonly string[]; readonly fuentes: readonly string[] };
export type EventoEncontrado = Base & { readonly tipo: "crecer.encontrado"; readonly candidatos: readonly Candidato[]; readonly total: number; readonly ordenadoPor: string; readonly decision: string };
export type EventoCreando = Base & {
  readonly tipo: "crecer.creando";
  readonly fase: "pidiendo" | "escrita" | "rechazada";
  readonly motivo: string;
  readonly clase?: ClaseCreada;
  readonly nombre?: string;
  readonly ficheros?: readonly { readonly ruta: string; readonly bytes: number }[];
  readonly avisos?: readonly string[];
};
export type EventoProbando = Base & { readonly tipo: "crecer.probando"; readonly que: "sin" | "caja" | "con"; readonly nombre?: string; readonly detalle: string };

/** Lo medido en UNA ejecución de la tarea real en una copia aislada. */
export type Medida = {
  readonly veredicto: "comprobado" | "no-paso" | "sin-comprobar";
  /** Pasó la verificación del proyecto; sin verificación, acabó y dejó cambios. */
  readonly pasa: boolean;
  readonly completada: boolean;
  readonly fichas: number;
  readonly costeUsd: number;
  readonly denegaciones: number;
  readonly ficherosCambiados: number;
  /** La tarea tocó ficheros de prueba o de verificación (la comprobación usó los de la carpeta real, pero se avisa). */
  readonly tocoVerificacion: boolean;
};

export type ReciboCrecer = {
  readonly version: 1;
  readonly id: string;
  readonly nombre: string;
  readonly origen: OrigenCosa;
  readonly clase: ClaseCreada | "servidor";
  readonly verificacion: { readonly hay: boolean; readonly origen: string };
  readonly con: Medida;
  readonly sin: Medida;
  readonly veredicto: "mejora" | "no-mejora";
  readonly motivo: string;
  readonly comparacion: Comparacion;
  readonly avisos: readonly string[];
  readonly en: number;
};
export type EventoRecibo = Base & { readonly tipo: "crecer.recibo"; readonly recibo: ReciboCrecer };
export type EventoGuardado = Base & {
  readonly tipo: "crecer.guardado";
  readonly id: string;
  readonly nombre: string;
  readonly etiqueta: "creada por ti" | "del catálogo" | "ya instalada";
  /** Dónde queda, relativo a la raíz del harness. */
  readonly donde: string;
  readonly hash: string;
  readonly recibo: string;
  readonly deshacer: string;
  /** Si se pudo dejar listo para la Tienda (sin publicar nada) y, si no, por qué. */
  readonly compartir?: { readonly estado: "lista" | "falta-licencia" | "bloqueada"; readonly motivos: readonly string[] };
};
export type EventoDescartado = Base & { readonly tipo: "crecer.descartado"; readonly nombre: string; readonly motivo: string; /** Cuántos ficheros dejó en la raíz: siempre 0. */ readonly rastro: number; readonly deshecho?: boolean };
export type EventoListaParaCompartir = Base & { readonly tipo: "crecer.lista-para-compartir"; readonly nombre: string; readonly paquete: string; readonly licencia: string; readonly ficheros: readonly string[]; readonly publicado: false };

export type EventoCrecer = EventoBuscando | EventoEncontrado | EventoCreando | EventoProbando | EventoRecibo | EventoGuardado | EventoDescartado | EventoListaParaCompartir;
export type TipoEventoCrecer = EventoCrecer["tipo"];

export type ResultadoCrecer = {
  readonly estado: "del-catalogo" | "creada" | "ya-instalada" | "nada";
  readonly nombre?: string;
  readonly recibo?: ReciboCrecer;
  readonly paquete?: string;
  readonly motivos: readonly string[];
};

/** Lo que el modelo escribe para resolver lo que no existe. */
export type Creacion =
  | { readonly clase: "skill"; readonly nombre: string; readonly descripcion: string; readonly cuerpo: string; readonly apoyo: Readonly<Record<string, string>> }
  | { readonly clase: "mcp"; readonly nombre: string; readonly descripcion: string; readonly programa: string };
