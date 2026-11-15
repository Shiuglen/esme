// Las pruebas de punta a punta de la app se ejecutan con el vitest del puente (ya instalado): arrancan el harness de verdad
// (`esme-servidor --ws --falso --puerto 0`) y un puente en 127.0.0.1 con puerto 0. Nunca el puerto 47321.
import path from "node:path";

const app = path.resolve(import.meta.dirname, "..");
const puente = path.resolve(app, "..", "puente");
export default {
  root: puente,
  server: { fs: { strict: false } },
  resolve: { alias: [{ find: /^vitest$/, replacement: path.join(puente, "node_modules", "vitest") }] },
  test: { include: [path.resolve(app, "e2e", "*.test.ts")], testTimeout: 120_000, hookTimeout: 120_000, fileParallelism: false },
};
