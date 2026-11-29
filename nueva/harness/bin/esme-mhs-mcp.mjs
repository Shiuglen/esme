#!/usr/bin/env node
// Lanza el servidor MCP/MHS Estándar de Hardware de Esme (`esme-mhs-mcp`) sobre stdio JSON-RPC 2.0.
import { register } from "tsx/esm/api";

register();
const { ejecutarServidorMcpMhsStdio } = await import("../src/fisico/servidor-mcp-mhs.ts");
await ejecutarServidorMcpMhsStdio(process.argv.slice(2));
