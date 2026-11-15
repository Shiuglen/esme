// Fábrica de turnos: dado un nombre de modelo, construye el flujo de eventos de UN turno. El servidor no sabe de proveedores:
// esta pieza (inyectable) los une. La de por defecto sabe del modelo falso (sin red ni clave) y de los modelos reales de pi.
import type { Aprobador, ColaRumbo, Coste, Evento, Herramienta, MensajeModelo, Politica, SesionPersistente, Uso } from "../contratos/index.js";
import { guionEscribirNota, guionIntentarSalir, proveedorFalso, type Guion } from "../falsos/index.js";
import { ejecutarTurno, resumirConProveedor, type OpcionesReintento } from "../nucleo/index.js";

export type ArgsTurno = {
  readonly modelo: string;
  readonly tarea: string;
  readonly sesion: SesionPersistente;
  /** La copia aislada donde trabajan las herramientas. */
  readonly carpeta: string;
  readonly politica: Politica;
  readonly aprobador: Aprobador;
  readonly plazoAprobacionMs: number;
  readonly herramientas: readonly Herramienta<never>[];
  readonly senal: AbortSignal;
  /** Nivel de razonamiento pedido (uno de los `niveles` del modelo), si la persona lo fijó. */
  readonly razonamiento?: string;
  /** Lo que la persona dice con la tarea en marcha. */
  readonly rumbo?: ColaRumbo;
};

/** Una opción del catálogo: un modelo con lo que el cliente necesita para elegir. */
export type ModeloOpcion = {
  readonly id: string;
  readonly proveedor?: string;
  readonly razonamiento: boolean;
  /** Niveles de razonamiento que admite (vacío si no razona). */
  readonly niveles: readonly string[];
  readonly ventana?: number;
  /** Dólares por millón de fichas. */
  readonly precio?: { readonly entradaPorMillon: number; readonly salidaPorMillon: number };
};

export type ArgsResumen = { readonly modelo: string; readonly mensajes: readonly MensajeModelo[]; readonly instruccion: string; readonly senal: AbortSignal };
export type ResultadoResumen = { readonly resumen: string; readonly uso: Uso; readonly coste: Coste; readonly error?: string };

export interface FabricaTurnos {
  /** Devuelve un texto si el modelo no se puede usar (se comprueba ANTES de crear la sesión y la copia). */
  validar(modelo: string): string | undefined;
  crear(a: ArgsTurno): Promise<AsyncGenerator<Evento, unknown>>;
  /** Modelos que sabe construir, con sus niveles de razonamiento y precio. */
  catalogo?(filtro: { buscar?: string; limite?: number }): Promise<readonly ModeloOpcion[]> | readonly ModeloOpcion[];
  /** Resume una conversación con ese modelo (compactación). Sin esto, no se compacta. */
  resumir?(a: ArgsResumen): Promise<ResultadoResumen>;
}

export const NIVELES_RAZONAMIENTO = ["off", "minimal", "low", "medium", "high", "xhigh"] as const;

/** Fábrica con modelos falsos guionados: `guiones[modelo]`. Para pruebas y para `esme-servidor --falso`. */
export function fabricaFalsa(guiones: Readonly<Record<string, Guion>>, extra: { catalogo?: readonly ModeloOpcion[]; reintentos?: OpcionesReintento } = {}): FabricaTurnos {
  return {
    catalogo: ({ buscar, limite } = {}) => (extra.catalogo ?? Object.keys(guiones).map((id): ModeloOpcion => ({ id, razonamiento: false, niveles: [] })))
      .filter((m) => !buscar || m.id.includes(buscar)).slice(0, limite ?? 200),
    async resumir(a) { return resumirConProveedor(proveedorFalso(guiones[a.modelo]!), { ...a, modelo: "falso-1" }); },
    validar: (m) => (Object.hasOwn(guiones, m) ? undefined : `modelo falso desconocido: ${m} (hay: ${Object.keys(guiones).join(", ")})`),
    async crear(a) {
      const guion = guiones[a.modelo]!;
      return ejecutarTurno({ proveedor: proveedorFalso(guion), modelo: "falso-1", herramientas: a.herramientas, politica: a.politica, aprobador: a.aprobador, plazoAprobacionMs: a.plazoAprobacionMs, sesion: a.sesion, carpeta: a.carpeta, ...(a.rumbo ? { rumbo: a.rumbo } : {}), ...(extra.reintentos ? { reintentos: extra.reintentos } : {}) }, a.tarea, a.senal);
    },
  };
}

const entrecomillar = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** Guion «lento»: una orden aislada que tarda, para enseñar cancelar y cortar. */
export const guionLento = (marca = "ESME-LENTO"): Guion => (p) => {
  const n = p.mensajes.filter((m) => m.rol === "herramienta").length;
  return n === 0 ? { texto: "Voy a esperar.", llamadas: [{ id: "l1", herramienta: "ejecutar", parametros: { command: `sleep 30; echo ${entrecomillar(marca)}` } }] } : { texto: "Listo (modelo falso)." };
};

export type OpcionesFabricaPorDefecto = {
  /** Admite `falso`, `falso:nota`, `falso:fuera` y `falso:lento`. */
  readonly falso?: boolean;
  /** Carpeta fuera de la copia donde `falso:fuera` intenta escribir. */
  readonly fueraDeLaCopia?: string;
};

export function fabricaPorDefecto(o: OpcionesFabricaPorDefecto = {}): FabricaTurnos {
  const falsos: Record<string, Guion> = o.falso
    ? { falso: guionEscribirNota(), "falso:nota": guionEscribirNota(), "falso:fuera": guionIntentarSalir(o.fueraDeLaCopia ?? "/var/tmp/esme-FUERA-DE-LA-COPIA.txt"), "falso:lento": guionLento(`ESME-LENTO-${process.pid}`) }
    : {};
  const delFalso = fabricaFalsa(falsos);
  return {
    validar(m) {
      if (m.startsWith("falso")) return o.falso ? delFalso.validar(m) : "los modelos falsos no están activados (arranca el servidor con --falso)";
      return /^[^/\s]+\/[^\s]+$/.test(m) ? undefined : `modelo no válido: ${m} (usa proveedor/id, p. ej. deepseek/deepseek-chat)`;
    },
    async catalogo({ buscar, limite } = {}) {
      const falsos = o.falso ? await delFalso.catalogo!({ buscar, limite }) : [];
      await import("../adaptadores/pi/sin-telemetria.js");
      const { crearModelosPi } = await import("../adaptadores/pi/proveedor.js");
      const todos = await crearModelosPi().getModels();
      const reales = todos
        .map((m): ModeloOpcion => ({
          id: `${m.provider}/${m.id}`, proveedor: m.provider, razonamiento: m.reasoning === true, niveles: m.reasoning === true ? [...NIVELES_RAZONAMIENTO] : [],
          ventana: m.contextWindow, precio: { entradaPorMillon: m.cost.input, salidaPorMillon: m.cost.output },
        }))
        .filter((m) => !buscar || m.id.includes(buscar));
      return [...falsos, ...reales].slice(0, limite ?? 200);
    },
    async resumir(a) {
      if (a.modelo.startsWith("falso")) return delFalso.resumir!(a);
      await import("../adaptadores/pi/sin-telemetria.js");
      const { crearModelosPi, crearProveedorPi } = await import("../adaptadores/pi/proveedor.js");
      const [prov, ...resto] = a.modelo.split("/");
      return resumirConProveedor(crearProveedorPi({ idProveedor: prov!, models: crearModelosPi() }), { ...a, modelo: resto.join("/") });
    },
    async crear(a) {
      if (a.modelo.startsWith("falso")) return delFalso.crear(a);
      // Modelo real: la clave se lee de la variable de entorno del proveedor, al usarla. Nunca llega al cliente.
      await import("../adaptadores/pi/sin-telemetria.js");
      const { crearModelosPi, mensajeSiFaltaClave } = await import("../adaptadores/pi/proveedor.js");
      const { ejecutarTurnoPi } = await import("../adaptadores/pi/bucle.js");
      const models = crearModelosPi();
      const [prov, ...resto] = a.modelo.split("/");
      const modelo = models.getModel(prov!, resto.join("/"));
      if (!modelo) throw new Error(`modelo no encontrado: ${a.modelo}`);
      const falta = await mensajeSiFaltaClave(models, modelo);
      if (falta) throw new Error(falta);
      return ejecutarTurnoPi({ models, modelo, herramientas: a.herramientas, politica: a.politica, aprobador: a.aprobador, plazoAprobacionMs: a.plazoAprobacionMs, sesion: a.sesion, carpeta: a.carpeta,
        ...(a.rumbo ? { rumbo: a.rumbo } : {}), ...(a.razonamiento && a.razonamiento !== "off" ? { razonamiento: a.razonamiento as never } : {}),
      }, a.tarea, a.senal);
    },
  };
}
