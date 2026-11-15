// Declaración mínima de `ws` 8.x (MIT): lo que usa el servidor y el cliente. El paquete no trae tipos y no se añadió @types/ws.
declare module "ws" {
  import type { IncomingMessage, Server as HttpServer } from "node:http";
  import type { Duplex } from "node:stream";
  import { EventEmitter } from "node:events";

  export type RawData = Buffer | ArrayBuffer | Buffer[];

  export class WebSocket extends EventEmitter {
    static readonly CONNECTING: 0;
    static readonly OPEN: 1;
    static readonly CLOSING: 2;
    static readonly CLOSED: 3;
    constructor(url: string, protocols?: string | string[], options?: { headers?: Record<string, string>; maxPayload?: number; handshakeTimeout?: number });
    readonly readyState: number;
    readonly bufferedAmount: number;
    readonly protocol: string;
    send(data: string | Buffer, cb?: (err?: Error) => void): void;
    close(code?: number, reason?: string): void;
    terminate(): void;
    ping(data?: unknown, mask?: boolean, cb?: (err?: Error) => void): void;
    on(evento: "message", f: (data: RawData, esBinario: boolean) => void): this;
    on(evento: "close", f: (codigo: number, motivo: Buffer) => void): this;
    on(evento: "error", f: (e: Error) => void): this;
    on(evento: "open" | "pong" | "ping", f: () => void): this;
    on(evento: "unexpected-response", f: (req: unknown, res: IncomingMessage) => void): this;
    on(evento: string, f: (...a: never[]) => void): this;
    once(evento: string, f: (...a: never[]) => void): this;
  }

  export class WebSocketServer extends EventEmitter {
    constructor(opciones: { noServer?: boolean; maxPayload?: number; perMessageDeflate?: boolean; handleProtocols?: (protocolos: Set<string>, req: IncomingMessage) => string | false });
    readonly clients: Set<WebSocket>;
    handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer, cb: (ws: WebSocket, req: IncomingMessage) => void): void;
    close(cb?: () => void): void;
  }
  export type { HttpServer };
}
