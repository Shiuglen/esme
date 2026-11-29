// Servidor MCP/MHS Estándar de Hardware de Esme (`esme-mhs-mcp`) sobre stdio JSON-RPC 2.0:
// - Protocolo MCP `2025-06-18` (`initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`)
//   con rechazo explícito `-32601` de `sampling/createMessage` (SEP-2577).
// - Validación zero-eval (`validador-pi-schema.ts`), tope estricto de frame `512 KiB`, protección
//   anti-prototype-pollution y redacción profunda de secretos.
// - Expone las 7 herramientas MHS+:
//   1. `mhs_descubrir` (solo lectura)
//   2. `mhs_inspeccionar_manifiesto` (solo lectura)
//   3. `mhs_simular_gemelo` (solo lectura — emite TicketSimulacionMhs sellado SHA-256)
//   4. `mhs_ejecutar_accion` (exige simulación previa válida + mandato Ed25519 en zona crítica;
//      JAMÁS acepta auto-confirmación humana forjada por el agente/MCP)
//   5. `mhs_telemetria` (solo lectura + watchdog dead-man's switch)
//   6. `mhs_estop` (parada de emergencia fail-safe < 1 ms, latched)
//   7. `mhs_rearmar_estado` (ESTRICTAMENTE solo lectura — el rearme humano 2FA NO puede ejecutarse desde MCP!)
import type { JsonSchema } from "@earendil-works/pi-schema";
import { contieneClavesPrototipoOSimbolos } from "../capacidades-wit/motor-capacidades.js";
import { ERROR_SAMPLING_PROHIBIDO_SEP_2577 } from "../ecosistema/mcp-tasks-elicitation.js";
import {
  compilarValidadorPiSchema,
  redactarObjetoEcosistema,
  redactarSecretosEcosistema,
  type ValidadorPiSchema,
} from "../ecosistema/validador-pi-schema.js";
import {
  exportarManifiestoMhsAnthropic,
  MotorEsmeMhsPlus,
  type MandatoCriticoMhsEd25519,
  type OpcionesMotorEsmeMhsPlus,
  type ParametrosComandoMhs,
} from "./esme-mhs-plus.js";

export const VERSION_PROTOCOLO_MCP_MHS = "2025-06-18";
export const NOMBRE_SERVIDOR_MCP_MHS = "esme-mhs-mcp";
export const VERSION_SERVIDOR_MCP_MHS = "1.0.0";
export const MAX_BYTES_FRAME_MCP_MHS = 512 * 1024; // 512 KiB

interface RespuestaJsonRpcMhs {
  readonly jsonrpc: "2.0";
  readonly id: string | number | null;
  readonly result?: unknown;
  readonly error?: { readonly code: number; readonly message: string; readonly data?: unknown };
}

export interface DefinicionHerramientaMcpMhs {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: JsonSchema;
  readonly annotations: {
    readonly readOnlyHint: boolean;
    readonly destructiveHint: boolean;
    readonly openWorldHint: boolean;
  };
}

const ESQUEMA_VACIO: JsonSchema = {
  type: "object",
  properties: {},
  additionalProperties: false,
};

const ESQUEMA_DISPOSITIVO_ID: JsonSchema = {
  type: "object",
  properties: {
    dispositivoId: { type: "string", minLength: 2, maxLength: 64 },
  },
  required: ["dispositivoId"],
  additionalProperties: false,
};

const ESQUEMA_SIMULAR_GEMELO: JsonSchema = {
  type: "object",
  properties: {
    dispositivoId: { type: "string", minLength: 2, maxLength: 64 },
    comando: { type: "string", minLength: 2, maxLength: 64 },
    parametros: { type: "object" },
  },
  required: ["dispositivoId", "comando"],
  additionalProperties: false,
};

const ESQUEMA_EJECUTAR_ACCION: JsonSchema = {
  type: "object",
  properties: {
    dispositivoId: { type: "string", minLength: 2, maxLength: 64 },
    simulacionId: { type: "string", minLength: 6, maxLength: 64 },
    intencionUsuarioOriginal: { type: "string", minLength: 3, maxLength: 500 },
    mandatoId: { type: "string", minLength: 6, maxLength: 64 },
    mandatoMhs: { type: "object" },
  },
  required: ["dispositivoId", "simulacionId"],
  additionalProperties: false,
};

const ESQUEMA_TELEMETRIA: JsonSchema = {
  type: "object",
  properties: {
    dispositivoId: { type: "string", minLength: 2, maxLength: 64 },
  },
  additionalProperties: false,
};

const ESQUEMA_ESTOP: JsonSchema = {
  type: "object",
  properties: {
    motivo: { type: "string", minLength: 3, maxLength: 240 },
  },
  required: ["motivo"],
  additionalProperties: false,
};

export const HERRAMIENTAS_MCP_MHS: readonly DefinicionHerramientaMcpMhs[] = [
  {
    name: "mhs_descubrir",
    description:
      "Descubre todos los dispositivos ESME-MHS+ registrados con firma Ed25519, envelope 4D, telemetría y estado de E-STOP/Watchdog.",
    inputSchema: ESQUEMA_VACIO,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "mhs_inspeccionar_manifiesto",
    description:
      "Inspecciona el manifiesto ESME-MHS+ firmado Ed25519 y su proyección interoperable Anthropic MHS de un dispositivo.",
    inputSchema: ESQUEMA_DISPOSITIVO_ID,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "mhs_simular_gemelo",
    description:
      "Simula una acción en el Gemelo Digital 4D (colisión segmento-AABB, límites térmicos/potencia/cinemática) y emite TicketSimulacionMhs SHA-256.",
    inputSchema: ESQUEMA_SIMULAR_GEMELO,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "mhs_ejecutar_accion",
    description:
      "Ejecuta una acción física usando un simulacionId seguro vigente (single-use) y mandato Ed25519 humano en zonas/dispositivos críticos.",
    inputSchema: ESQUEMA_EJECUTAR_ACCION,
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  },
  {
    name: "mhs_telemetria",
    description:
      "Verifica el watchdog dead-man's switch y devuelve telemetría en vivo e integridad de la cadena de auditoría SHA-256.",
    inputSchema: ESQUEMA_TELEMETRIA,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "mhs_estop",
    description:
      "Activa inmediatamente la Parada de Emergencia E-STOP (< 1 ms, latched), cortando potencia en todos los dispositivos.",
    inputSchema: ESQUEMA_ESTOP,
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  },
  {
    name: "mhs_rearmar_estado",
    description:
      "Consulta de solo lectura del estado de E-STOP y el procedimiento de rearme humano en 2 factores (el rearme NO puede ejecutarse desde MCP).",
    inputSchema: ESQUEMA_VACIO,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
];

const CLAVES_FORJADAS_PROHIBIDAS_MCP = new Set([
  "confirmacionHumana",
  "confirmacionHumana1",
  "confirmacionHumana2",
  "rearmar",
  "bypassEstop",
  "omitirSimulacion",
  "forzarEjecucion",
]);

function respuestaToolOk(datos: unknown) {
  const saneado = redactarObjetoEcosistema(datos);
  return {
    content: [{ type: "text", text: JSON.stringify(saneado) }],
    structuredContent: saneado,
    isError: false,
  };
}

function respuestaToolError(mensaje: string, detalle?: unknown) {
  const msg = redactarSecretosEcosistema(mensaje);
  const cuerpo = redactarObjetoEcosistema({ ok: false, error: msg, ...(detalle !== undefined ? { detalle } : {}) });
  return {
    content: [{ type: "text", text: JSON.stringify(cuerpo) }],
    structuredContent: cuerpo,
    isError: true,
  };
}

export interface OpcionesServidorMcpMhs {
  readonly motor?: MotorEsmeMhsPlus;
  readonly opcionesMotor?: OpcionesMotorEsmeMhsPlus;
}

export class ServidorMcpMhs {
  readonly motor: MotorEsmeMhsPlus;
  private readonly validadores = new Map<string, ValidadorPiSchema<Record<string, unknown>>>();
  private inicializado = false;

  constructor(opciones: OpcionesServidorMcpMhs = {}) {
    this.motor = opciones.motor ?? new MotorEsmeMhsPlus(opciones.opcionesMotor);
    for (const h of HERRAMIENTAS_MCP_MHS) {
      this.validadores.set(
        h.name,
        compilarValidadorPiSchema<Record<string, unknown>>(h.inputSchema, {
          draft: "2020-12",
          coerce: false,
          unresolvedRefs: "reject",
          permitirRefsExternos: false,
        }),
      );
    }
  }

  async manejarMensaje(mensaje: unknown): Promise<RespuestaJsonRpcMhs | null> {
    if (!mensaje || typeof mensaje !== "object" || Array.isArray(mensaje) || contieneClavesPrototipoOSimbolos(mensaje)) {
      return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } };
    }
    const req = mensaje as Record<string, unknown>;
    const id = typeof req.id === "string" || typeof req.id === "number" ? req.id : null;
    const esNotificacion = !Object.prototype.hasOwnProperty.call(req, "id");

    if (req.jsonrpc !== "2.0" || typeof req.method !== "string") {
      return esNotificacion ? null : { jsonrpc: "2.0", id, error: { code: -32600, message: "Invalid Request" } };
    }

    const metodo = req.method;

    // Bloqueo duro SEP-2577: un servidor MCP JAMÁS puede invocar sampling al modelo
    if (metodo === "sampling/createMessage") {
      return esNotificacion
        ? null
        : {
            jsonrpc: "2.0",
            id,
            error: {
              code: -32601,
              message: `${ERROR_SAMPLING_PROHIBIDO_SEP_2577}: sampling/createMessage prohibido en esme-mhs-mcp`,
            },
          };
    }

    if (metodo === "notifications/initialized") {
      this.inicializado = true;
      return null;
    }

    if (metodo === "initialize") {
      this.inicializado = true;
      return esNotificacion
        ? null
        : {
            jsonrpc: "2.0",
            id,
            result: {
              protocolVersion: VERSION_PROTOCOLO_MCP_MHS,
              capabilities: {
                tools: { listChanged: false },
              },
              serverInfo: {
                name: NOMBRE_SERVIDOR_MCP_MHS,
                version: VERSION_SERVIDOR_MCP_MHS,
              },
            },
          };
    }

    if (metodo === "ping") {
      return esNotificacion ? null : { jsonrpc: "2.0", id, result: {} };
    }

    if (!this.inicializado) {
      return esNotificacion
        ? null
        : { jsonrpc: "2.0", id, error: { code: -32002, message: "Servidor MCP MHS+ no inicializado: ejecuta initialize primero" } };
    }

    if (metodo === "tools/list") {
      return esNotificacion
        ? null
        : {
            jsonrpc: "2.0",
            id,
            result: { tools: HERRAMIENTAS_MCP_MHS },
          };
    }

    if (metodo === "tools/call") {
      const params = req.params;
      if (!params || typeof params !== "object" || Array.isArray(params) || contieneClavesPrototipoOSimbolos(params)) {
        return esNotificacion ? null : { jsonrpc: "2.0", id, error: { code: -32602, message: "Invalid params" } };
      }
      const p = params as Record<string, unknown>;
      const nombre = typeof p.name === "string" ? p.name : "";
      const argsCrudos = p.arguments === undefined ? {} : p.arguments;
      if (!argsCrudos || typeof argsCrudos !== "object" || Array.isArray(argsCrudos) || contieneClavesPrototipoOSimbolos(argsCrudos)) {
        return esNotificacion
          ? null
          : { jsonrpc: "2.0", id, result: respuestaToolError("argumentos de herramienta inválidos o con claves de prototipo") };
      }

      // Bloqueo explícito contra cualquier intento de inyectar confirmación humana o rearme vía MCP
      for (const k of Object.getOwnPropertyNames(argsCrudos)) {
        if (CLAVES_FORJADAS_PROHIBIDAS_MCP.has(k)) {
          return esNotificacion
            ? null
            : {
                jsonrpc: "2.0",
                id,
                result: respuestaToolError(`parámetro privilegiado prohibido vía transporte MCP: «${k}»`),
              };
        }
      }

      // Bloqueo explícito si un agente intenta llamar a una supuesta tool de rearme
      if (/rearmar|disarm|reset[_-]?estop/i.test(nombre) && nombre !== "mhs_rearmar_estado") {
        return esNotificacion
          ? null
          : {
              jsonrpc: "2.0",
              id,
              error: {
                code: -32601,
                message: "el rearme de E-STOP está físicamente prohibido en el transporte MCP del agente; usa el panel humano 2FA",
              },
            };
      }

      const validador = this.validadores.get(nombre);
      if (!validador) {
        return esNotificacion ? null : { jsonrpc: "2.0", id, error: { code: -32601, message: `herramienta desconocida: ${nombre}` } };
      }
      const val = validador.validate(argsCrudos);
      if (!val.ok) {
        return esNotificacion
          ? null
          : {
              jsonrpc: "2.0",
              id,
              result: respuestaToolError(
                `validación de esquema fallida en ${nombre}: ${val.errores.map((e) => `${e.path || "/"}: ${e.message}`).join("; ")}`,
              ),
            };
      }

      const resultado = await this.invocarHerramienta(nombre, val.value);
      return esNotificacion ? null : { jsonrpc: "2.0", id, result: resultado };
    }

    return esNotificacion ? null : { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${metodo}` } };
  }

  private async invocarHerramienta(nombre: string, args: Record<string, unknown>) {
    try {
      switch (nombre) {
        case "mhs_descubrir": {
          const estado = this.motor.listarDispositivos();
          return respuestaToolOk({ ok: true, ...estado });
        }

        case "mhs_inspeccionar_manifiesto": {
          const id = String(args.dispositivoId);
          const man = this.motor.obtenerManifiesto(id);
          if (!man) return respuestaToolError(`dispositivo no encontrado: ${id}`);
          return respuestaToolOk({
            ok: true,
            manifiestoEsmeMhsPlus: man,
            proyeccionAnthropicMhs: exportarManifiestoMhsAnthropic(man),
          });
        }

        case "mhs_simular_gemelo": {
          const ticket = this.motor.simularEnGemeloDigital({
            dispositivoId: String(args.dispositivoId),
            comando: String(args.comando),
            ...(args.parametros !== undefined ? { parametros: args.parametros as ParametrosComandoMhs } : {}),
          });
          return respuestaToolOk(ticket);
        }

        case "mhs_ejecutar_accion": {
          const res = await this.motor.ejecutarConTicket({
            dispositivoId: String(args.dispositivoId),
            simulacionId: String(args.simulacionId),
            ...(typeof args.intencionUsuarioOriginal === "string" ? { intencionUsuarioOriginal: args.intencionUsuarioOriginal } : {}),
            ...(typeof args.mandatoId === "string" ? { mandatoId: args.mandatoId } : {}),
            ...(args.mandatoMhs !== undefined ? { mandatoMhs: args.mandatoMhs as MandatoCriticoMhsEd25519 } : {}),
          });
          return res.ok ? respuestaToolOk(res) : respuestaToolError(res.motivo, res);
        }

        case "mhs_telemetria": {
          const id = typeof args.dispositivoId === "string" ? args.dispositivoId : undefined;
          const wd = this.motor.verificarWatchdogDeadMan(id);
          const inv = this.motor.listarDispositivos();
          const aud = this.motor.verificarIntegridadAuditoria();
          const filtrados = id ? inv.dispositivos.filter((d) => d.id === id) : inv.dispositivos;
          if (id && filtrados.length === 0) {
            return respuestaToolError(`dispositivo no encontrado: ${id}`);
          }
          return respuestaToolOk({
            ok: true,
            estopActivo: inv.estopActivo,
            ...(inv.motivoEstop !== undefined ? { motivoEstop: inv.motivoEstop } : {}),
            watchdogVencidos: wd.vencidos,
            auditoriaIntegra: aud.integra,
            auditoriaRegistros: aud.registros,
            auditoriaUltimoHash: aud.ultimoHash,
            dispositivos: filtrados.map((d) => ({
              id: d.id,
              nombre: d.nombre,
              latidoOk: d.latidoOk,
              bloqueadoPorWatchdog: d.bloqueadoPorWatchdog,
              bloqueadoPorSensor: d.bloqueadoPorSensor,
              telemetria: d.telemetria,
            })),
          });
        }

        case "mhs_estop": {
          const res = this.motor.activarEstop({
            motivo: String(args.motivo),
            origen: "mcp-agente",
          });
          return respuestaToolOk(res);
        }

        case "mhs_rearmar_estado": {
          const est = this.motor.estadoEstop();
          return respuestaToolOk({
            ok: true,
            soloLectura: true,
            rearmePermitidoPorMcp: false,
            ...est,
            instruccionesRearmeHumano: est.estopActivo
              ? "E-STOP activo (latched). Un operador humano físico debe confirmar 2 factores distintos en la consola local o POST /api/v3/mhs/rearmar."
              : "Sistema operativo (E-STOP inactivo).",
          });
        }

        default:
          return respuestaToolError(`herramienta no soportada: ${nombre}`);
      }
    } catch (err) {
      return respuestaToolError((err as Error)?.message ?? String(err));
    }
  }

  /** Conecta el servidor a streams newline-delimited JSON-RPC 2.0 (stdio real o PassThrough en pruebas). */
  conectarTransporteStream(
    entrada: NodeJS.ReadableStream,
    salida: NodeJS.WritableStream,
  ): { readonly cerrar: () => void; readonly terminado: Promise<void> } {
    let buffer = "";
    let cerrado = false;
    let descartandoLineaGigante = false;
    let cola: Promise<void> = Promise.resolve();

    const escribir = (resp: RespuestaJsonRpcMhs): void => {
      if (cerrado || !salida.writable) return;
      try {
        salida.write(`${JSON.stringify(resp)}\n`);
      } catch {
        cerrado = true;
      }
    };

    const procesarLinea = (linea: string): void => {
      const limpia = linea.trim();
      if (!limpia) return;
      cola = cola
        .then(async () => {
          if (cerrado) return;
          if (/"(?:__proto__|constructor|prototype)"\s*:/.test(limpia)) {
            escribir({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request: prototype key forbidden" } });
            return;
          }
          let parsed: unknown;
          try {
            parsed = JSON.parse(limpia);
          } catch {
            escribir({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
            return;
          }
          try {
            const resp = await this.manejarMensaje(parsed);
            if (resp !== null) escribir(resp);
          } catch (err) {
            escribir({
              jsonrpc: "2.0",
              id: null,
              error: {
                code: -32603,
                message: redactarSecretosEcosistema(`Internal error: ${(err as Error)?.message ?? String(err)}`),
              },
            });
          }
        })
        .catch(() => {});
    };

    const alDato = (chunk: Buffer | string): void => {
      if (cerrado) return;
      buffer += typeof chunk === "string" ? chunk : chunk.toString("utf8");
      if (descartandoLineaGigante) {
        const nl = buffer.indexOf("\n");
        if (nl < 0) {
          buffer = "";
          return;
        }
        buffer = buffer.slice(nl + 1);
        descartandoLineaGigante = false;
      }
      if (Buffer.byteLength(buffer, "utf8") > MAX_BYTES_FRAME_MCP_MHS && !buffer.includes("\n")) {
        buffer = "";
        descartandoLineaGigante = true;
        escribir({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "frame JSON-RPC excede 512 KiB" } });
        return;
      }
      let idx: number;
      while ((idx = buffer.indexOf("\n")) >= 0) {
        const linea = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 1);
        if (Buffer.byteLength(linea, "utf8") > MAX_BYTES_FRAME_MCP_MHS) {
          escribir({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "frame JSON-RPC excede 512 KiB" } });
        } else {
          procesarLinea(linea);
        }
      }
      if (Buffer.byteLength(buffer, "utf8") > MAX_BYTES_FRAME_MCP_MHS) {
        buffer = "";
        descartandoLineaGigante = true;
        escribir({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "frame JSON-RPC excede 512 KiB" } });
      }
    };

    const terminado = new Promise<void>((resolve) => {
      let finalizado = false;
      const finalizar = () => {
        if (finalizado) return;
        finalizado = true;
        if (!descartandoLineaGigante && buffer.trim()) {
          if (Buffer.byteLength(buffer, "utf8") > MAX_BYTES_FRAME_MCP_MHS) {
            escribir({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "frame JSON-RPC excede 512 KiB" } });
          } else {
            procesarLinea(buffer);
          }
          buffer = "";
        }
        void cola.finally(() => {
          resolve();
        });
      };
      entrada.on("data", alDato);
      entrada.once("end", finalizar);
      entrada.once("close", finalizar);
      entrada.once("error", finalizar);
    });

    return {
      cerrar: () => {
        cerrado = true;
        entrada.off("data", alDato);
      },
      terminado,
    };
  }
}

/** Punto de entrada CLI `stdio` invocado por `bin/esme-mhs-mcp.mjs`. */
export async function ejecutarServidorMcpMhsStdio(_argv: readonly string[] = process.argv.slice(2)): Promise<void> {
  const servidor = new ServidorMcpMhs();
  const transporte = servidor.conectarTransporteStream(process.stdin, process.stdout);
  const apagar = () => {
    transporte.cerrar();
    process.exit(0);
  };
  process.once("SIGINT", apagar);
  process.once("SIGTERM", apagar);
  await transporte.terminado;
}
