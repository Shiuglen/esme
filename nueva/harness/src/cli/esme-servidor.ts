// esme-servidor: el servidor del harness (protocolo JSON-RPC 2.0) por stdio y/o WebSocket.
//   esme-servidor --ws [--puerto N] [--datos ruta] [--falso]
//   esme-servidor --stdio
// La ficha de acceso del WebSocket se escribe en <datos>/servidor.json (0600); NUNCA se imprime ni va en argumentos.
import "../adaptadores/pi/sin-telemetria.js";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { ServidorEsme, escucharWs, fabricaPorDefecto } from "../servidor/index.js";
import { crecerDeMentira } from "../servidor/crecer-de-mentira.js";
import { Catalogo, InstaladorNpm, Tienda } from "../tienda/index.js";
import { InstaladorDeMentira } from "../falsos/tienda-falsa.js";

const AYUDA = `Uso: esme-servidor [--ws] [--stdio] [opciones]
  --ws                 escucha por WebSocket en 127.0.0.1 (o --host ::1). Exige una ficha aleatoria, escrita en <datos>/servidor.json (0600).
  --stdio              atiende por stdin/stdout (un mensaje JSON por línea). Los registros van a stderr.
  --puerto N           puerto del WebSocket (0 o sin poner: lo elige el sistema).
  --host H             dirección: 127.0.0.1 (por defecto) o ::1. Otra exige --permitir-no-loopback.
  --permitir-no-loopback   escuchar fuera del bucle local (la ficha sigue siendo obligatoria; el tráfico NO va cifrado).
  --origen O           origen de navegador permitido (repetible). Sin ninguno, se rechaza toda conexión que traiga cabecera Origin.
  --datos ruta         carpeta de datos (sesiones, copias, eventos). Por defecto $ESME_DATOS o ~/.local/share/esme-harness.
  --falso              admite los modelos falsos: falso, falso:nota, falso:aprende, falso:fuera, falso:lento (sin red ni clave).
  --modelo m           modelo por defecto de las tareas.
  --plazo-aprobacion s segundos sin respuesta tras los que una aprobación se deniega (120 por defecto).
  --sin-verificar      no verifica sola al final de cada tarea (se puede pedir con verificar.ejecutar).
  --tienda ruta        carpeta raíz de la Tienda (lo instalado, bloqueos, permisos). Junto con --catalogo activa los métodos tienda.*.
  --catalogo ruta      el catalogo.db de la Tienda (solo lectura).
  --tienda-de-mentira  «Obtener» NO baja nada de internet: ante cualquier paquete npm instala un servidor local de mentira con ese nombre (el flujo es el real:
                       permisos, prueba en la caja, bloqueo por hash, deshacer). Sin esto se instala de verdad con npm (necesita red).
  --crecer-de-mentira  activa crecer.pedir con catálogo, paquetes y modelo de mentira (solo sabe las peticiones de la demostración).
  --permitir-completo  admite el modo «completo» (órdenes SIN aislar) pedido por un cliente.`;

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      ws: { type: "boolean", default: false }, stdio: { type: "boolean", default: false }, puerto: { type: "string" }, host: { type: "string" },
      "permitir-no-loopback": { type: "boolean", default: false }, origen: { type: "string", multiple: true }, datos: { type: "string" },
      falso: { type: "boolean", default: false }, modelo: { type: "string" }, "plazo-aprobacion": { type: "string" }, "sin-verificar": { type: "boolean", default: false },
      "permitir-completo": { type: "boolean", default: false }, tienda: { type: "string" }, catalogo: { type: "string" },
      "tienda-de-mentira": { type: "boolean", default: false }, "crecer-de-mentira": { type: "boolean", default: false }, ayuda: { type: "boolean", default: false },
    },
  });
  if (values.ayuda || (!values.ws && !values.stdio)) { console.log(AYUDA); return values.ayuda ? 0 : 2; }
  const datos = path.resolve(values.datos ?? process.env.ESME_DATOS ?? path.join(homedir(), ".local", "share", "esme-harness"));
  mkdirSync(datos, { recursive: true, mode: 0o700 });
  // Los registros van SIEMPRE a stderr (stdout es del protocolo en --stdio) y nunca llevan la ficha.
  const registrar = (l: string) => process.stderr.write(`[esme-servidor] ${l}\n`);
  if ((values.tienda === undefined) !== (values.catalogo === undefined)) { console.error("--tienda y --catalogo van juntos."); return 2; }
  const catalogo = values.catalogo ? new Catalogo(path.resolve(values.catalogo)) : undefined;
  const tienda = catalogo && values.tienda
    ? new Tienda({ raiz: path.resolve(values.tienda), catalogo, instalador: values["tienda-de-mentira"] ? new InstaladorDeMentira(path.join(datos, "paquetes-de-mentira")) : new InstaladorNpm(), home: process.env.HOME ?? homedir() })
    : undefined;
  if (tienda && values["tienda-de-mentira"]) registrar("Tienda: «Obtener» instala servidores de MENTIRA (sin internet); el flujo de permisos, prueba y bloqueo es el real");
  const crece = values["crecer-de-mentira"] ? crecerDeMentira(datos) : undefined;
  const servidor = await ServidorEsme.crear({
    ...(tienda ? { tienda } : {}), ...(crece ? { crecerSola: crece.crecerSola } : {}),
    datos, fabrica: fabricaPorDefecto({ falso: values.falso, fueraDeLaCopia: path.join("/var/tmp", `esme-FUERA-DE-LA-COPIA-${process.pid}.txt`) }),
    ...(values.modelo ? { modeloPorDefecto: values.modelo } : values.falso ? { modeloPorDefecto: "falso" } : {}),
    ...(values["plazo-aprobacion"] ? { plazoAprobacionMs: Math.round(Number(values["plazo-aprobacion"]) * 1000) } : {}),
    verificarAlFinal: !values["sin-verificar"], permitirModoCompleto: values["permitir-completo"], registrar,
  });

  let salir!: (c: number) => void;
  const fin = new Promise<number>((r) => { salir = r; });
  let cerrando = false;
  const cerrar = async (codigo: number) => {
    if (cerrando) return;
    cerrando = true;
    registrar("cerrando: las tareas en marcha quedan «cortada» y se pueden retomar con sesion.seguir");
    await servidor.cerrar();
    catalogo?.cerrar(); crece?.cerrar();
    salir(codigo);
  };
  process.on("SIGINT", () => { void cerrar(0); });
  process.on("SIGTERM", () => { void cerrar(0); });

  if (values.ws) {
    const ws = await escucharWs(servidor, {
      ...(values.host ? { host: values.host } : {}), puerto: values.puerto ? Number(values.puerto) : 0,
      origenesPermitidos: values.origen ?? [], permitirNoLoopback: values["permitir-no-loopback"],
    });
    registrar(`escuchando en ${ws.url}`);
    registrar(`ficha de acceso en ${ws.rutaFicha} (permisos 0600). La ficha no se imprime.`);
  }
  if (values.stdio) {
    registrar("atendiendo por stdio");
    servidor.conectarStdio(process.stdin, process.stdout, () => { if (!values.ws) void cerrar(0); });
  }
  return fin;
}

main().then((c) => process.exit(c), (e: unknown) => { process.stderr.write(`[esme-servidor] error: ${(e as Error).message}\n`); process.exit(1); });
