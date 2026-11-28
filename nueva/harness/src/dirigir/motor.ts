// Abrir el motor dentro del propio proceso: un servidor con su fábrica de IAs y un cliente conectado por WebSocket al bucle local.
// «Dirigir» usa el motor tal cual: la copia aislada, la política de permisos, la comprobación y el bucle de arreglo son los suyos.
import { conectar, type ClienteEsme } from "../cliente/index.js";
import { ServidorEsme, escucharWs, type ConfigServidor, type FabricaTurnos, type WsEscuchando } from "../servidor/index.js";

export type Motor = {
  readonly servidor: ServidorEsme;
  readonly cliente: ClienteEsme;
  readonly datos: string;
  cerrar(): Promise<void>;
};

export async function abrirMotor(o: {
  readonly datos: string;
  readonly fabrica: FabricaTurnos;
  readonly config?: Partial<ConfigServidor>;
  readonly registrar?: (l: string) => void;
}): Promise<Motor> {
  const servidor = await ServidorEsme.crear({
    datos: o.datos, fabrica: o.fabrica, verificarAlFinal: true, plazoAprobacionMs: 5_000,
    ...(o.registrar ? { registrar: o.registrar } : {}), ...o.config,
  }).catch((e: unknown) => {
    if (/ya hay un servidor/.test((e as Error).message)) throw new Error(`Otra orden de Esme (o la app) está usando esta carpeta de datos (${o.datos}). Espera a que acabe, o usa otra con --datos.`);
    throw e;
  });
  let ws: WsEscuchando | undefined;
  let cliente: ClienteEsme | undefined;
  try {
    ws = await escucharWs(servidor, { puerto: 0, escribirFicha: false });
    cliente = await conectar({ ws: ws.url, ficha: ws.ficha, nombre: "esme-dirigir", capacidades: ["aprobaciones"] });
  } catch (e) { await cliente?.cerrar().catch(() => undefined); await ws?.cerrar().catch(() => undefined); await servidor.cerrar().catch(() => undefined); throw e; }
  const c = cliente, w = ws;
  return {
    servidor, cliente: c, datos: servidor.datos,
    async cerrar() { await c.cerrar().catch(() => undefined); await w.cerrar().catch(() => undefined); await servidor.cerrar().catch(() => undefined); },
  };
}
