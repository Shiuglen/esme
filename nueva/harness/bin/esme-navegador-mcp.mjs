#!/usr/bin/env node
// Lanza el servidor MCP 2025/2026 propio del Navegador Agéntico 4-Peldaños de Esme (`esme-navegador-mcp`) sobre stdio.
import { register } from "tsx/esm/api";

register();
const { ejecutarServidorMcpNavegadorStdio } = await import("../src/navegador-ia/servidor-mcp-navegador.ts");
await ejecutarServidorMcpNavegadorStdio(process.argv.slice(2));
