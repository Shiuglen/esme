// Códigos de error del protocolo. Los cinco primeros son los de JSON-RPC 2.0; el resto (-32000 a -32099, el rango que
// JSON-RPC reserva a la implementación) son de Esme. Cada uno está documentado aquí y en el LEEME.
export const CODIGOS = {
  jsonInvalido: -32700,
  solicitudInvalida: -32600,
  metodoDesconocido: -32601,
  parametrosInvalidos: -32602,
  interno: -32603,

  noInicializado: -32001,
  versionIncompatible: -32002,
  yaInicializado: -32003,

  sesionNoExiste: -32010,
  sesionOcupada: -32011,
  sesionEnMarcha: -32012,
  sesionNoEnMarcha: -32013,
  sesionSinCopia: -32014,

  aprobacionDesconocida: -32020,
  aprobacionYaContestada: -32021,
  aprobacionDeOtraSesion: -32022,
  respuestaNoOfrecida: -32023,

  copiaCambio: -32030,
  copiaFallo: -32031,
  puntoDesconocido: -32032,

  mensajeDemasiadoGrande: -32040,
  loteDemasiadoGrande: -32041,

  carpetaNoValida: -32052,
  demasiadasTareas: -32053,
  servidorCerrando: -32054,
  modoNoPermitido: -32055,
  modeloNoDisponible: -32056,
  capacidadFaltante: -32057,
  colaLlena: -32058,

  desdeNoValido: -32060,
  turnoDistinto: -32061,
  compactacionFallo: -32062,

  tiendaNoDisponible: -32070,
  cosaDesconocida: -32071,
  crecerNoDisponible: -32072,
  crecerOcupado: -32073,
} as const;

export type CodigoProtocolo = (typeof CODIGOS)[keyof typeof CODIGOS];

export const DESCRIPCION_CODIGOS: Readonly<Record<keyof typeof CODIGOS, string>> = {
  jsonInvalido: "El texto recibido no es JSON.",
  solicitudInvalida: "El mensaje no es una solicitud JSON-RPC 2.0 válida (falta jsonrpc, method…).",
  metodoDesconocido: "El método no existe.",
  parametrosInvalidos: "Los parámetros no cumplen el esquema del método (data.errores dice qué campo).",
  interno: "Fallo interno del servidor; el mensaje no revela rutas ni secretos.",
  noInicializado: "Hay que llamar a `inicializar` antes que a cualquier otro método.",
  versionIncompatible: "La versión mayor del protocolo del cliente no es la del servidor (data.soportadas la lista).",
  yaInicializado: "`inicializar` ya se llamó en esta conexión.",
  sesionNoExiste: "No hay una sesión con ese id.",
  sesionOcupada: "Otro proceso tiene el cerrojo de la sesión (data.pid).",
  sesionEnMarcha: "La sesión tiene una tarea en marcha; la operación pide que esté parada.",
  sesionNoEnMarcha: "La sesión no tiene una tarea en marcha.",
  sesionSinCopia: "La sesión ya no tiene copia pendiente (se aplicó o se descartó).",
  aprobacionDesconocida: "No hay ninguna aprobación con ese id (inventado o ya olvidado).",
  aprobacionYaContestada: "La aprobación ya la contestó otro cliente, venció el plazo o se canceló la tarea.",
  aprobacionDeOtraSesion: "Ese id de aprobación pertenece a otra sesión.",
  respuestaNoOfrecida: "La respuesta no está entre las posibles de esa aprobación (la aprobación sigue pendiente).",
  copiaCambio: "La carpeta real cambió desde que se creó la copia: no se aplicó nada y la copia sigue pendiente.",
  copiaFallo: "La operación sobre la copia falló (data.detalle).",
  puntoDesconocido: "No hay un punto de guardado con ese id.",
  mensajeDemasiadoGrande: "El mensaje supera el tope de bytes (limites.maxMensajeBytes de `inicializar`). Se descarta; la conexión sigue.",
  loteDemasiadoGrande: "El lote tiene más mensajes que limites.maxLote. Se descarta entero; la conexión sigue.",
  carpetaNoValida: "La carpeta no existe, no es una carpeta o no se pudo copiar.",
  demasiadasTareas: "Hay demasiadas tareas en marcha a la vez (limites.maxTareas).",
  servidorCerrando: "El servidor se está cerrando y no acepta tareas nuevas.",
  modoNoPermitido: "El modo `completo` (sin aislamiento) solo se admite si el servidor se arrancó con esa opción.",
  modeloNoDisponible: "El servidor no sabe construir un turno con ese modelo (data.detalle).",
  colaLlena: "La cola de rumbo de la tarea está llena: espera a que se entregue algo o quita (`sesion.cola.quitar`).",
  turnoDistinto: "La guarda de turno no coincide: el turno en marcha es otro (data.turnoActual). No se encoló nada.",
  compactacionFallo: "No se pudo compactar (data.detalle): no hay con qué resumir o el modelo falló. La sesión queda como estaba.",
  capacidadFaltante: "La conexión no declaró en `inicializar` la capacidad que pide este método (data.capacidad).",
  desdeNoValido: "`desde` es mayor que el último evento de la sesión: el cliente tiene eventos que el servidor no (data.cabeza).",
  tiendaNoDisponible: "Este servidor no tiene Tienda configurada (arráncalo con un catálogo y una raíz de extensiones).",
  cosaDesconocida: "No hay nada con ese id en el catálogo de la Tienda.",
  crecerNoDisponible: "Este servidor no tiene «Esme crece sola» configurada (arráncalo con --crecer-de-mentira o con una fábrica de crecer).",
  crecerOcupado: "Ya hay una petición de «Esme crece sola» en marcha: solo corre una a la vez.",
};

export class ErrorProtocolo extends Error {
  constructor(readonly codigo: number, mensaje: string, readonly data?: unknown) {
    super(mensaje);
    this.name = "ErrorProtocolo";
  }
}
