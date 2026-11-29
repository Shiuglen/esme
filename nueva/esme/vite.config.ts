import { homedir } from "node:os";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
// @ts-expect-error el puente es JavaScript plano
import { puenteEsme } from "./scripts/puente.mjs";

export const PUERTO = Number(process.env.ESME_PUERTO ?? 4747);
const datos = process.env.ESME_DATOS_CERO ?? path.join(homedir(), ".local", "share", "esme-cero");

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  plugins: [react(), tailwindcss(), puenteEsme({ datos, puerto: PUERTO })],
  server: { host: "127.0.0.1", port: PUERTO, strictPort: true, open: false },
  build: {
    target: "es2023",
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      input: {
        main: path.resolve(import.meta.dirname, "index.html"),
        studio: path.resolve(import.meta.dirname, "studio.html"),
      },
    },
  },
  test: { environment: "jsdom", globals: true, setupFiles: ["./src/pruebas/preparar.ts"], include: ["src/**/*.test.{ts,tsx}"] },
});
