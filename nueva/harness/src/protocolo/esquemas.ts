// El protocolo, definido UNA vez en TypeBox: de aquí salen los tipos de TypeScript, los validadores del servidor, el cliente
// tipado y `protocolo.schema.json` (para hacer un cliente en cualquier lenguaje).
// Versión del protocolo: «mayor.menor». Dos lados hablan si la mayor coincide; la menor solo añade (campos y métodos nuevos).
import type { Evento } from "../contratos/index.js";
import { SReciboVerificacion, SComprobacion } from "../verificacion/esquema.js";
import { CODIGOS, DESCRIPCION_CODIGOS } from "./codigos.js";
import { A, Ab, B, Ce, DEFS, I, L, N, Opt, S, Type, Un, def, pascal, type Static, type TSchema } from "./def.js";

export const VERSION_PROTOCOLO = "1.0";
export const NOMBRE_SERVIDOR = "esme-servidor";
export const VERSION_SERVIDOR = "0.1.0";
export const mayorDe = (v: string): number => Number.parseInt(v.split(".")[0] ?? "", 10);

// ---- Piezas comunes -------------------------------------------------------------------------------------------------
const Coste = def("Coste", Ab({ moneda: L("USD"), total: N() }));
const Uso = def("Uso", Ab({ entrada: N(), salida: N(), cacheLeida: N(), cacheEscrita: N() }));
const Perfil = def("PerfilAislamiento", Un([L("solo-lectura"), L("escritura-en-copia"), L("completo")]));
const RespuestaAprobacion = def("RespuestaAprobacion", Un([L("permitir-una-vez"), L("permitir-prefijo"), L("denegar")]));
const Decision = def("Decision", Ab({ accion: Un([L("permitir"), L("preguntar"), L("denegar")]), perfil: Perfil, motivo: S(), red: Opt(B()), prefijo: Opt(A(S())) }));
export const IdSesion = S({ pattern: "^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$", maxLength: 64 });
const ResultadoTurno = Un([L("completado"), L("denegado"), L("cancelado"), L("error")]);
const Recibo = def("ReciboTarea", Ab({
  tarea: S(), resultado: ResultadoTurno, textoFinal: S(), herramientasUsadas: A(S()), denegaciones: I(), llamadasAlModelo: I(),
  coste: Coste, uso: Uso, error: Opt(S()),
  /** Cada vez que la persona cambió el rumbo con la tarea en marcha. */
  rumbo: Opt(A(Ab({ id: S(), paso: I(), texto: S() }))),
  reintentos: Opt(Ab({ cantidad: I(), coste: Coste })),
  /** Paso 6: lo que pesó cada herramienta en el contexto. */
  herramientasGasto: Opt(A(Ab({ herramienta: S(), fichas: I(), enviadaEnLlamadas: I(), usos: I() }))),
  fichasAhorradas: Opt(I()),
}));
export const SEstadoTarea = def("EstadoTarea", Un([
  L("creando"), L("en-marcha"), L("terminada"), L("cancelada"), L("cortada"), L("error"), L("aplicada"), L("descartada"), L("cerrada"),
]));
export type EstadoTarea = Static<typeof SEstadoTarea>;
export const SModo = def("ModoPermisos", Un([L("preguntar-siempre"), L("auto-en-aislamiento"), L("completo")]));
const Diferencia = def("Diferencia", Ab({ ruta: S(), tipo: Un([L("anadido"), L("modificado"), L("borrado")]) }));

// ---- Eventos --------------------------------------------------------------------------------------------------------
const base = { n: I(), sesion: S(), turno: I(), en: N() };
const evento = <T extends string, P extends Record<string, TSchema>>(tipo: T, p: P) =>
  def(`Evento${pascal(tipo)}`, Ab({ tipo: L(tipo), ...base, ...p }));
const evs = [
  evento("turno.inicio", { tarea: S(), modelo: S() }),
  evento("herramienta.llamada", { idLlamada: S(), herramienta: S(), parametros: Type.Unknown() }),
  evento("permiso.pedido", { idLlamada: S(), herramienta: S(), motivo: S() }),
  evento("aprobacion-pedida", {
    id: S(), idLlamada: S(), herramienta: S(), parametros: Type.Unknown(), orden: Opt(S()), motivo: S(), perfil: Perfil, red: B(),
    prefijo: Opt(A(S())), respuestasPosibles: A(RespuestaAprobacion), vence: N(),
  }),
  evento("aprobacion-respondida", {
    id: S(), idLlamada: S(), respuesta: RespuestaAprobacion, origen: Un([L("persona"), L("plazo"), L("abortado"), L("error")]), razon: Opt(S()),
  }),
  evento("permiso.decision", { idLlamada: S(), herramienta: S(), decision: Decision, resueltoPor: Un([L("politica"), L("persona")]) }),
  evento("herramienta.resultado", { idLlamada: S(), ok: B(), salida: S() }),
  evento("modelo.texto", { texto: S() }),
  evento("coste.turno", { coste: Coste, uso: Uso, llamadasAlModelo: I() }),
  evento("sesion.punto", { punto: S(), etiqueta: S() }),
  evento("recibo", { recibo: Recibo }),
  evento("rumbo.entregado", { id: S(), texto: S(), paso: I() }),
  evento("modelo.reintento", { intento: I(), maximo: I(), esperaMs: N(), clase: Un([L("red"), L("limite")]), error: S(), coste: Coste }),
  evento("modelo.corte", { clase: L("cuota"), error: S(), relevo: B() }),
  evento("plan.ventana", { proveedor: S(), ventana: S(), estado: Un([L("permitido"), L("aviso"), L("cortado")]), usado: Opt(N()), renueva: Opt(N()) }),
] as const;
export const SEventoContrato = def("EventoContrato", Un([...evs]));
/** Comprobación de tipos: todo lo que valide el esquema es un `Evento` del contrato (y no se desvían). */
export const comprobarEventoContrato = (x: Static<typeof SEventoContrato>): Evento => x;

// Eventos que añade el servidor (no los produce el bucle del agente).
const SEventoEstado = evento2("tarea.estado", { estado: SEstadoTarea, motivo: Opt(S()), turno: Opt(I()), modelo: Opt(S()) });
const ModoRumbo = Un([L("dirigir"), L("despues")]);
const SEventoRumboEncolado = evento2("rumbo.encolado", { id: S(), texto: S(), modo: ModoRumbo, turno: I(), posicion: I() });
const SEventoRumboQuitado = evento2("rumbo.quitado", { ids: A(S()), motivo: S() });
const Fichas = Ab({ fichas: I(), fuente: S() });
const SEventoCompactada = evento2("sesion.compactada", {
  auto: B(), hasta: S(), entrada: S(), antes: Fichas, despues: Fichas, coste: Coste, uso: Uso,
  memoria: Ab({ comprobados: I(), perdidos: A(S()) }),
});
const SEventoBifurcada = evento2("sesion.bifurcada", { padre: S(), hija: S(), punto: S() });
const SEventoConfigurada = evento2("sesion.configurada", { modelo: S(), razonamiento: Opt(S()), motivo: Opt(S()) });
// ---- La Tienda (paso 7): lo que enseña antes de instalar y lo que pasó ---------------------------------------------------
const PermisoTienda = def("PermisoTienda", Ab({ clave: S(), capacidad: Un([L("procesos"), L("ficheros"), L("red"), L("variables")]), detalle: S(), obligatorio: B(), conocido: B() }));
const OrigenTienda = def("OrigenTienda", Ab({ fuente: S(), repo: S(), fuenteUrl: S() }));
const FirmaTienda = def("FirmaTienda", Ab({ firmada: B(), por: Un([S(), Type.Null()]), nota: S() }));
const TipoCosaTienda = Un([L("servidor"), L("skill"), L("paquete"), L("modelo")]);
const SEventoInstalacionPedida = evento2("instalacion-pedida", {
  id: S(), nombre: S(), clase: Un([TipoCosaTienda, L("plantilla")]), version: S(), origen: OrigenTienda, firma: FirmaTienda, permisos: A(PermisoTienda), noSeSabe: A(S()), instalable: B(), motivoNoInstalable: Opt(S()),
  piezas: Opt(A(Ab({ id: S(), nombre: S(), permisos: A(S()), noSeSabe: A(S()) }))),
  plantilla: Opt(Ab({
    reglas: A(Ab({ prefijo: A(S()), accion: S(), perfil: Opt(S()), red: Opt(B()), motivo: Opt(S()) })), agentes: A(Ab({ id: S(), instrucciones: S() })), ias: A(S()),
    recetas: A(Ab({ nombre: S(), pasos: A(S()) })), comprobacion: Un([Ab({ descripcion: S(), orden: Opt(S()) }), Type.Null()]),
  })),
});
const SEventoInstalacionProbada = evento2("instalacion-probada", { id: S(), ok: B(), herramientas: I(), fichasTotal: I(), violaciones: A(S()), motivos: A(S()) });
const SEventoInstalacionHecha = evento2("instalacion-hecha", { id: S(), version: S(), hash: S(), permisos: A(S()), piezas: Opt(A(S())) });
const SEventoInstalacionDeshecha = evento2("instalacion-deshecha", { id: S(), piezas: Opt(A(S())) });
const SEventoTienda = def("EventoTienda", Un([SEventoInstalacionPedida, SEventoInstalacionProbada, SEventoInstalacionHecha, SEventoInstalacionDeshecha]));
// ---- «Esme crece sola»: buscar, probar con la tarea real, crear lo que falta y quedarse solo con lo que mejora -------------------
const CandidatoCrecer = def("CandidatoCrecer", Ab({ id: S(), tipo: TipoCosaTienda, nombre: S(), descripcion: S(), origen: Un([L("catalogo"), L("instalado")]), instalable: B(), motivoNoInstalable: Opt(S()), encaje: N(), pide: A(S()), noSeSabe: A(S()) }));
const MedidaCrecer = def("MedidaCrecer", Ab({ veredicto: Un([L("comprobado"), L("no-paso"), L("sin-comprobar")]), pasa: B(), completada: B(), fichas: I(), costeUsd: N(), denegaciones: I(), ficherosCambiados: I(), tocoVerificacion: B() }));
const AciertosFichas = Ab({ aciertos: I(), fichas: I() });
const ReciboCrecer = def("ReciboCrecer", Ab({
  version: I(), id: S(), nombre: S(), origen: Un([L("catalogo"), L("instalado"), L("creada")]), clase: Un([L("skill"), L("mcp"), L("servidor")]), verificacion: Ab({ hay: B(), origen: S() }),
  con: MedidaCrecer, sin: MedidaCrecer, veredicto: Un([L("mejora"), L("no-mejora")]), motivo: S(),
  comparacion: Ab({ skill: S(), en: N(), tareas: I(), con: AciertosFichas, sin: AciertosFichas, veredicto: Un([L("mantener"), L("retirar")]), motivo: S() }), avisos: A(S()), en: N(),
}));
const nCrecer = { n: I() };
const SEventoCrecerBuscando = evento2("crecer.buscando", { ...nCrecer, peticion: S(), palabras: A(S()), fuentes: A(S()) });
const SEventoCrecerEncontrado = evento2("crecer.encontrado", { ...nCrecer, candidatos: A(CandidatoCrecer), total: I(), ordenadoPor: S(), decision: S() });
const SEventoCrecerCreando = evento2("crecer.creando", { ...nCrecer, fase: Un([L("pidiendo"), L("escrita"), L("rechazada")]), motivo: S(), clase: Opt(Un([L("skill"), L("mcp")])), nombre: Opt(S()), ficheros: Opt(A(Ab({ ruta: S(), bytes: I() }))), avisos: Opt(A(S())) });
const SEventoCrecerProbando = evento2("crecer.probando", { ...nCrecer, que: Un([L("sin"), L("caja"), L("con")]), nombre: Opt(S()), detalle: S() });
const SEventoCrecerRecibo = evento2("crecer.recibo", { ...nCrecer, recibo: ReciboCrecer });
const SEventoCrecerGuardado = evento2("crecer.guardado", { ...nCrecer, id: S(), nombre: S(), etiqueta: Un([L("creada por ti"), L("del catálogo"), L("ya instalada")]), donde: S(), hash: S(), recibo: S(), deshacer: S(), compartir: Opt(Ab({ estado: Un([L("lista"), L("falta-licencia"), L("bloqueada")]), motivos: A(S()) })) });
const SEventoCrecerDescartado = evento2("crecer.descartado", { ...nCrecer, nombre: S(), motivo: S(), rastro: I(), deshecho: Opt(B()) });
const SEventoCrecerLista = evento2("crecer.lista-para-compartir", { ...nCrecer, nombre: S(), paquete: S(), licencia: S(), ficheros: A(S()), publicado: B() });
export const SEventoCrecer = def("EventoCrecer", Un([SEventoCrecerBuscando, SEventoCrecerEncontrado, SEventoCrecerCreando, SEventoCrecerProbando, SEventoCrecerRecibo, SEventoCrecerGuardado, SEventoCrecerDescartado, SEventoCrecerLista]));
const SEventoVerificacion = evento2("verificacion.recibo", { recibo: SReciboVerificacion });
// El bucle cerrado: la comprobación no pasó y se le devuelve sola a la IA; y cómo acabó.
const SEventoArregloIntento = evento2("arreglo.intento", { intento: I(), de: I(), fallan: A(S()), modelo: S() });
const SEventoArregloFin = evento2("arreglo.fin", { resultado: Un([L("comprobado"), L("comprobado-con-aviso"), L("atascado"), L("sin-comprobar"), L("interrumpido")]), intentos: I(), motivo: S() });
function evento2<T extends string, P extends Record<string, TSchema>>(tipo: T, p: P) {
  return def(`Evento${pascal(tipo)}`, Ab({ tipo: L(tipo), sesion: S(), en: N(), ...p }));
}
export const SEvento = def("Evento", Un([SEventoContrato, SEventoEstado, SEventoVerificacion, SEventoArregloIntento, SEventoArregloFin, SEventoRumboEncolado, SEventoRumboQuitado, SEventoCompactada, SEventoBifurcada, SEventoConfigurada, SEventoInstalacionPedida, SEventoInstalacionProbada, SEventoInstalacionHecha, SEventoInstalacionDeshecha, SEventoCrecerBuscando, SEventoCrecerEncontrado, SEventoCrecerCreando, SEventoCrecerProbando, SEventoCrecerRecibo, SEventoCrecerGuardado, SEventoCrecerDescartado, SEventoCrecerLista]));
export type EventoProtocolo = Static<typeof SEvento>;
export type EventoTareaEstado = Static<typeof SEventoEstado>;

export const SNotificacionEvento = def("NotificacionEvento", Ab({
  jsonrpc: L("2.0"), method: L("evento"),
  params: Ab({
    sesion: IdSesion,
    /** Número de secuencia: empieza en 1, crece de uno en uno por sesión, sin huecos. */
    seq: I({ minimum: 1 }),
    evento: SEvento,
  }),
}));
export type ParamsEvento = Static<typeof SNotificacionEvento>["params"];

// ---- Sesión en disco (para sesion.leer) -----------------------------------------------------------------------------
const Llamada = def("LlamadaModelo", Ab({ id: S(), herramienta: S(), parametros: Type.Unknown() }));
const Mensaje = def("MensajeModelo", Un([
  Ab({ rol: L("usuario"), texto: S() }),
  Ab({ rol: L("asistente"), texto: S(), llamadas: A(Llamada) }),
  Ab({ rol: L("herramienta"), idLlamada: S(), herramienta: S(), texto: S(), error: B() }),
]));
const cab = { id: S(), padre: Un([S(), Type.Null()]), en: N() };
const Entrada = def("EntradaSesion", Un([
  Ab({ tipo: L("mensaje"), mensaje: Mensaje, ...cab }),
  Ab({ tipo: L("uso"), uso: Uso, coste: Coste, ...cab }),
  Ab({ tipo: L("punto"), etiqueta: S(), ...cab }),
  Ab({ tipo: L("compactacion"), resumen: S(), hasta: S(), ...cab }),
  Ab({ tipo: L("regla"), prefijo: A(S()), accion: L("permitir"), red: Opt(B()), ...cab }),
]));

// ---- Métodos --------------------------------------------------------------------------------------------------------
const Vacio = Ce({});
const OkRes = Ab({ ok: B() });
const Capacidades = A(S());
const Aislamiento = Ab({ nombre: S(), disponible: B(), version: Opt(S()), motivo: Opt(S()) });
const Limites = Ab({ maxMensajeBytes: I(), maxLote: I(), maxTareas: I(), plazoAprobacionMs: I(), maxLeer: I() });
const Resumen = Ab({
  id: S(), en: N(), origen: Opt(S()), entradas: I(), primera: Opt(S()), estado: SEstadoTarea, copiaPendiente: B(), seq: I(),
});

type Metodo<P extends TSchema, R extends TSchema> = { readonly descripcion: string; readonly params: P; readonly result: R };
function m<P extends TSchema, R extends TSchema>(nombre: string, descripcion: string, params: P, result: R): Metodo<P, R> {
  const nm = pascal(nombre);
  return { descripcion, params: def(`${nm}Params`, params) as unknown as P, result: def(`${nm}Resultado`, result) as unknown as R };
}

const ManifiestoTienda = def("ManifiestoTienda", Ab({
  id: S(), nombre: S(), tipo: TipoCosaTienda, descripcion: S(), version: S(),
  origen: Ab({ fuente: S(), repo: S(), web: S(), fuenteUrl: S(), fecha: S(), licencia: S() }), firma: FirmaTienda, instalable: B(), motivoNoInstalable: Opt(S()),
  instalacion: Ab({ metodo: Un([L("npm"), L("pypi"), L("http-remoto"), L("ninguno")]), paquete: Opt(S()), version: Opt(S()), registro: Opt(S()), url: Opt(S()), tipoTransporte: Opt(S()), motivo: Opt(S()) }),
  transporte: Un([L("stdio"), L("http"), L("no se sabe")]), permisos: A(PermisoTienda), noSeSabe: A(S()),
}));
const PruebaTienda = def("PruebaTienda", Ab({
  ok: B(), arranco: B(), herramientas: A(Ab({ nombre: S(), fichas: I(), soloLectura: B() })), fichasTotal: I(),
  llamadaPrueba: Un([Ab({ herramienta: S(), ok: B(), salida: S() }), Type.Null()]), violaciones: A(S()), motivos: A(S()), ms: N(),
}));

export const METODOS = {
  inicializar: m("inicializar", "Saludo: versión del protocolo y capacidades de cada lado. Primera llamada obligatoria de la conexión.",
    Ce({ versionProtocolo: S(), cliente: Ce({ nombre: S({ maxLength: 100 }), version: Opt(S({ maxLength: 50 })) }), capacidades: Opt(Capacidades) }),
    Ab({ versionProtocolo: S(), servidor: Ab({ nombre: S(), version: S() }), capacidades: Capacidades, limites: Limites, conexion: S() })),
  "servidor.info": m("servidor.info", "Versión, capacidades y aislamiento disponible.", Vacio,
    Ab({ servidor: Ab({ nombre: S(), version: S() }), versionProtocolo: S(), capacidades: Capacidades, aislamiento: Aislamiento, tareasEnMarcha: I(), clientes: I(), limites: Limites })),
  "sesion.crear": m("sesion.crear", "Arranca una tarea en su copia aislada y devuelve el id sin esperar a que acabe. La conexión que la crea queda suscrita desde el evento 1.",
    Ce({ carpeta: S({ minLength: 1 }), tarea: S({ minLength: 1 }), modo: Opt(SModo), red: Opt(B()), modelo: Opt(S()), razonamiento: Opt(S()), verificar: Opt(B()), arreglar: Opt(I({ minimum: 0, maximum: 5 })) }),
    Ab({ sesion: IdSesion, copia: Ab({ id: S(), modo: Un([L("git"), L("carpeta")]), ruta: S() }), comprobaciones: A(SComprobacion), origenPlan: S() })),
  "sesion.lista": m("sesion.lista", "Las sesiones guardadas, con su estado.", Vacio, Ab({ sesiones: A(Resumen) })),
  "sesion.leer": m("sesion.leer", "Entradas de la sesión (mensajes, usos, puntos) desde una posición.",
    Ce({ sesion: IdSesion, desde: Opt(I({ minimum: 0 })), limite: Opt(I({ minimum: 1, maximum: 5000 })) }),
    Ab({ entradas: A(Entrada), siguiente: I(), total: I(), hoja: Un([S(), Type.Null()]) })),
  "sesion.seguir": m("sesion.seguir", "Otra instrucción en la misma sesión (también retoma una tarea cortada o cancelada).",
    Ce({ sesion: IdSesion, texto: S({ minLength: 1 }), verificar: Opt(B()) }), Ab({ sesion: IdSesion })),
  "sesion.dirigir": m("sesion.dirigir", "Corrige el rumbo de una tarea EN MARCHA. Queda en cola con un evento numerado (`rumbo.encolado`) y se entrega en el límite entre herramientas (`rumbo.entregado`, y en el recibo). `turno` es una guarda: si el turno en marcha ya es otro, no se encola nada. Con `despues: true` no interrumpe: empieza un turno nuevo cuando acabe el actual.",
    Ce({ sesion: IdSesion, texto: S({ minLength: 1 }), turno: Opt(I({ minimum: 1 })), despues: Opt(B()) }), Ab({ id: S(), turno: I(), posicion: I(), modo: ModoRumbo })),
  "sesion.cola": m("sesion.cola", "Lo que la persona dijo a la tarea y aún no se entregó.", Ce({ sesion: IdSesion }),
    Ab({ turno: I(), enMarcha: B(), items: A(Ab({ id: S(), texto: S(), modo: ModoRumbo, en: N(), turno: I() })) })),
  "sesion.cola.quitar": m("sesion.cola.quitar", "Quita de la cola un rumbo (`id`) o todos, antes de que se entreguen. Es el «deshacer» de `sesion.dirigir`.", Ce({ sesion: IdSesion, id: Opt(S()) }), Ab({ quitados: A(S()) })),
  "sesion.bifurcar": m("sesion.bifurcar", "Bifurca una sesión parada en un punto de guardado: conversación Y copia de ficheros (restaurada desde ese punto). La hija es una sesión nueva e independiente; la carpeta real no se toca.",
    Ce({ sesion: IdSesion, punto: Opt(S()) }), Ab({ sesion: IdSesion, padre: IdSesion, punto: S(), copia: Ab({ id: S(), modo: Un([L("git"), L("carpeta")]), ruta: S() }) })),
  "sesion.futuros": m("sesion.futuros", "Los futuros lado a lado: por cada sesión, su estado, los ficheros cambiados, su recibo de verificación (con `verificar: true` corre el que falte) y lo que costó. Se elige uno con `copia.aplicar` y el otro se descarta.",
    Ce({ sesiones: A(IdSesion, { minItems: 1, maxItems: 8 }), verificar: Opt(B()) }),
    Ab({ futuros: A(Ab({ sesion: IdSesion, padre: Un([S(), Type.Null()]), estado: SEstadoTarea, archivos: A(Diferencia), recibo: Un([SReciboVerificacion, Type.Null()]), coste: N() })) })),
  "sesion.compactar": m("sesion.compactar", "Compacta el contexto de una sesión parada: el modelo resume, el servidor MIDE (fichas antes y después con la cuenta del proveedor, coste del resumen) y comprueba que no se perdieron los hechos que la tarea necesita (ficheros tocados, nombres citados). Los perdidos salen en `memoria.perdidos`.",
    Ce({ sesion: IdSesion, instrucciones: Opt(S({ maxLength: 20000 })), hasta: Opt(S()) }),
    Ab({ entrada: S(), hasta: S(), resumen: S(), antes: Fichas, despues: Fichas, coste: Coste, uso: Uso, memoria: Ab({ comprobados: I(), perdidos: A(S()) }) })),
  "modelo.listar": m("modelo.listar", "Modelos que el servidor sabe usar, con sus niveles de razonamiento, su precio y lo que han dado en ESTE servidor (tareas, comprobadas por el recibo, coste medio). `escalera` es el orden barato→caro y `sugerido` el modelo con mejor relación entre acierto medido y coste (o el primero de la escalera).",
    Ce({ buscar: Opt(S({ maxLength: 100 })), limite: Opt(I({ minimum: 1, maximum: 500 })) }),
    Ab({ modelos: A(Ab({
      id: S(), proveedor: Opt(S()), razonamiento: B(), niveles: A(S()), ventana: Opt(N()), precio: Opt(Ab({ entradaPorMillon: N(), salidaPorMillon: N() })),
      estadistica: Ab({ tareas: I(), comprobadas: I(), noPasaron: I(), acierto: Un([N(), Type.Null()]), costeMedio: Un([N(), Type.Null()]) }),
    })), escalera: A(S()), sugerido: Un([S(), Type.Null()]) })),
  "sesion.configurar": m("sesion.configurar", "Cambia el modelo y/o el nivel de razonamiento de una sesión. Vale desde el SIGUIENTE turno (el que corre no se toca). `auto` sigue la escalera: empieza barato y sube un peldaño cuando el recibo de verificación falla.",
    Ce({ sesion: IdSesion, modelo: Opt(S()), razonamiento: Opt(S()) }), Ab({ modelo: S(), efectivo: S(), razonamiento: Un([S(), Type.Null()]), aplica: L("siguiente-turno") })),
  "sesion.volver": m("sesion.volver", "Devuelve sesión y ficheros de la copia a un punto de guardado.", Ce({ sesion: IdSesion, punto: S() }), OkRes),
  "sesion.cancelar": m("sesion.cancelar", "Corta el turno y mata los procesos del aislamiento.", Ce({ sesion: IdSesion }), Ab({ ok: B(), estabaEnMarcha: B() })),
  "copia.diferencia": m("copia.diferencia", "Ficheros cambiados y parche (con tope).", Ce({ sesion: IdSesion, maxParche: Opt(I({ minimum: 0 })) }),
    Ab({ archivos: A(Diferencia), parche: S(), truncado: B() })),
  "copia.avisos": m("copia.avisos", "Avisos del recibo: enlaces hacia fuera y ficheros que se ejecutan solos.", Ce({ sesion: IdSesion }), Ab({ avisos: A(S()) })),
  "copia.aplicar": m("copia.aplicar", "Lleva el cambio a la carpeta real (falla sin tocar nada si la carpeta cambió).", Ce({ sesion: IdSesion }), Ab({ aplicados: A(Diferencia) })),
  "copia.descartar": m("copia.descartar", "Borra la copia; la carpeta real no se toca.", Ce({ sesion: IdSesion }), OkRes),
  "aprobacion.responder": m("aprobacion.responder", "Contesta una aprobación pedida. Gana la primera respuesta; las demás se rechazan.",
    Ce({ sesion: IdSesion, id: S({ minLength: 1, maxLength: 200 }), respuesta: RespuestaAprobacion }), OkRes),
  "verificar.ejecutar": m("verificar.ejecutar", "Corre las comprobaciones del proyecto (leídas de la carpeta real) dentro del aislamiento, en la copia, sin red.",
    Ce({ sesion: IdSesion }), Ab({ recibo: SReciboVerificacion })),
  "eventos.suscribir": m("eventos.suscribir", "Recibe los eventos de una sesión o de todas. `desde` = último número de secuencia que ya tienes (0 = desde el principio); sin `desde`, solo los nuevos. Con `todas`, `desde` es {sesion: número} y la clave `*` vale para las sesiones que no se nombran. Se reenvía lo perdido y se sigue en vivo sin huecos ni duplicados.",
    Ce({ sesion: Opt(IdSesion), todas: Opt(B()), desde: Opt(Un([I({ minimum: 0 }), Type.Record(S(), I({ minimum: 0 }))])) }),
    Ab({ reenviados: I(), cabeza: Type.Record(S(), I()) })),
  "tienda.buscar": m("tienda.buscar", "Busca en el catálogo de la Tienda por palabras. Todo texto del catálogo es dato de la fuente, no instrucciones.",
    Ce({ consulta: S({ minLength: 1, maxLength: 200 }), tipo: Opt(TipoCosaTienda), limite: Opt(I({ minimum: 1, maximum: 50 })) }),
    Ab({ resultados: A(Ab({ id: S(), tipo: TipoCosaTienda, nombre: S(), titulo: S(), descripcion: S(), autor: S(), fuente: S(), origen: S(), instalable: B() })) })),
  "tienda.ficha": m("tienda.ficha", "La ficha de una cosa: su manifiesto con lo que pide (procesos, ficheros, red, variables), de dónde viene, quién la firma (si alguien) y lo que NO se sabe.",
    Ce({ id: S({ minLength: 1, maxLength: 300 }) }), Ab({ manifiesto: ManifiestoTienda, instalado: B() })),
  "tienda.probar": m("tienda.probar", "La arranca en una caja efímera (sin red salvo la concedida, sin ver el HOME), lista sus herramientas, mide su peso en contexto y hace una llamada de prueba inofensiva. No deja nada instalado. Sin `concedido`, concede solo lo obligatorio (nunca la red de uso ni variables).",
    Ce({ id: S({ minLength: 1, maxLength: 300 }), concedido: Opt(A(S())) }), Ab({ prueba: PruebaTienda, eventos: A(SEventoTienda) })),
  "tienda.instalar": m("tienda.instalar", "Instala con permiso: sin todos los permisos obligatorios en `concedido`, no instala y devuelve `pide-permiso` con el evento `instalacion-pedida`. Con ellos, la prueba en la caja debe pasar; si no, `rechazado`.",
    Ce({ id: S({ minLength: 1, maxLength: 300 }), concedido: Opt(A(S())) }), Ab({ estado: Un([L("pide-permiso"), L("instalado"), L("rechazado")]), motivos: A(S()), faltan: Opt(A(S())), prueba: Opt(PruebaTienda), eventos: A(SEventoTienda) })),
  "tienda.desinstalar": m("tienda.desinstalar", "Deshace la instalación: carpeta, bloqueo, configuración y permisos concedidos vuelven a como estaban.", Ce({ id: S({ minLength: 1, maxLength: 300 }) }),
    Ab({ estado: Un([L("desinstalado"), L("no-instalado"), L("rechazado")]), motivo: Opt(S()), eventos: A(SEventoTienda) })),
  "tienda.instalado": m("tienda.instalado", "Lo instalado, con su versión, hash, permisos concedidos y si el hash en disco sigue siendo el instalado.", Vacio,
    Ab({ instalados: A(Ab({ id: S(), nombre: S(), tipo: S(), version: S(), hash: S(), carpeta: S(), permisos: A(S()), fecha: S(), conjuntos: A(S()), directa: B(), estadoHash: Un([L("ok"), L("cambiado"), L("falta")]) })) })),
  "crecer.pedir": m("crecer.pedir", "«Esme crece sola»: busca, prueba con la tarea real, crea lo que falta y se queda solo con lo que mejora. Devuelve enseguida; todo lo demás llega como eventos `crecer.*` en la sesión `crecer` (suscríbete con `todas` o con `sesion: \"crecer\"`). Solo corre una a la vez.",
    Ce({ carpeta: S({ minLength: 1 }), peticion: S({ minLength: 1, maxLength: 4000 }), licencia: Opt(S({ maxLength: 60 })) }), Ab({ ok: B(), sesion: L("crecer") })),
  "eventos.cancelar": m("eventos.cancelar", "Deja de recibir los eventos de una sesión (o de todas).", Ce({ sesion: Opt(IdSesion), todas: Opt(B()) }), OkRes),
} as const;

export type NombreMetodo = keyof typeof METODOS;
export type ParamsDe<M extends NombreMetodo> = Static<(typeof METODOS)[M]["params"]>;
export type ResultadoDe<M extends NombreMetodo> = Static<(typeof METODOS)[M]["result"]>;
export type ResumenSesion = Static<typeof Resumen>;
export type EntradaSesion = Static<typeof Entrada>;
export type InfoServidor = ResultadoDe<"servidor.info">;

export const CAPACIDADES_SERVIDOR = [
  "sesiones", "eventos.repetir", "copia", "aprobaciones", "verificacion", "varios-clientes", "cerrojo-de-sesion",
  "rumbo", "bifurcar", "compactacion", "modelos", "reintentos", "tienda", "crecer",
] as const;

// ---- Mensajes JSON-RPC (para validar mensajes enteros) ---------------------------------------------------------------
const IdRpc = Un([S(), I()]);
const ErrorRpc = def("ErrorRpc", Ab({ code: I(), message: S(), data: Opt(Type.Unknown()) }));
export const SRespuestaError = def("RespuestaError", Ab({ jsonrpc: L("2.0"), id: Un([S(), I(), Type.Null()]), error: ErrorRpc }));

export function construirEsquemaJson(): Record<string, unknown> {
  const defs: Record<string, TSchema> = { ...DEFS };
  const mensajes: TSchema[] = [];
  const x_metodos: Record<string, unknown> = {};
  for (const [nombre, met] of Object.entries(METODOS)) {
    const nm = pascal(nombre);
    const paramsRef = { $ref: `#/$defs/${nm}Params` } as unknown as TSchema;
    const resRef = { $ref: `#/$defs/${nm}Resultado` } as unknown as TSchema;
    defs[`Solicitud${nm}`] = Ab({ jsonrpc: L("2.0"), id: IdRpc, method: L(nombre), params: Opt(paramsRef) });
    defs[`Respuesta${nm}`] = Ab({ jsonrpc: L("2.0"), id: IdRpc, result: resRef });
    mensajes.push({ $ref: `#/$defs/Solicitud${nm}` } as unknown as TSchema, { $ref: `#/$defs/Respuesta${nm}` } as unknown as TSchema);
    x_metodos[nombre] = { descripcion: met.descripcion, params: `#/$defs/${nm}Params`, resultado: `#/$defs/${nm}Resultado`, solicitud: `#/$defs/Solicitud${nm}`, respuesta: `#/$defs/Respuesta${nm}` };
  }
  mensajes.push({ $ref: "#/$defs/NotificacionEvento" } as unknown as TSchema, { $ref: "#/$defs/RespuestaError" } as unknown as TSchema);
  defs.Mensaje = Type.Union(mensajes);
  return JSON.parse(JSON.stringify({
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: "https://esme.local/protocolo/1/protocolo.schema.json",
    title: "Protocolo del servidor del harness de Esme (JSON-RPC 2.0)",
    description: "Un mensaje por línea (stdio) o por trama de texto (WebSocket). Los métodos y sus esquemas están en x-metodos; los eventos llegan como la notificación `evento`; los errores usan x-errores.",
    "x-versionProtocolo": VERSION_PROTOCOLO,
    "x-metodos": x_metodos,
    "x-notificaciones": { evento: "#/$defs/NotificacionEvento" },
    "x-errores": Object.fromEntries(Object.entries(CODIGOS).map(([k, v]) => [String(v), { nombre: k, descripcion: DESCRIPCION_CODIGOS[k as keyof typeof CODIGOS] }])),
    $ref: "#/$defs/Mensaje",
    $defs: defs,
  }));
}
