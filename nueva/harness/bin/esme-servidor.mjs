#!/usr/bin/env node
// Lanza src/cli/esme-servidor.ts con tsx (el harness se ejecuta desde TypeScript, sin paso de compilación).
import { register } from "tsx/esm/api";
register();
await import("../src/cli/esme-servidor.ts");
