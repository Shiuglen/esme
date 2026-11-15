#!/usr/bin/env node
// Lanza src/cli/esme-movil.ts con tsx (sin paso de compilación, igual que el harness).
import { register } from "tsx/esm/api";
register();
await import("../src/cli/esme-movil.ts");
