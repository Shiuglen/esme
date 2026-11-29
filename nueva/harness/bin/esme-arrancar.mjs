#!/usr/bin/env node
// Lanza src/cli/esme-arrancar.ts con tsx (arranque 1-clic de Esme Portal Universal + Organismo Unificado).
import { register } from "tsx/esm/api";
register();
await import("../src/cli/esme-arrancar.ts");
