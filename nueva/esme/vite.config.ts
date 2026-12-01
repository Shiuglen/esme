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
      output: {
        manualChunks(id) {
          if (id.includes("node_modules")) {
            if (id.includes("@xyflow")) return "vendor-xyflow";
            if (id.includes("recharts") || id.includes("d3-") || id.includes("victory-vendor")) return "vendor-charts";
            if (
              id.includes("react-markdown") ||
              id.includes("remark-") ||
              id.includes("micromark") ||
              id.includes("mdast") ||
              id.includes("hast") ||
              id.includes("unified") ||
              id.includes("unist")
            ) {
              return "vendor-markdown";
            }
            if (id.includes("prism-react-renderer")) return "vendor-prism";
            if (id.includes("sonner")) return "vendor-sonner";
            if (id.includes("react-diff-view") || id.includes("refractor") || id.includes("prismjs")) return "vendor-diff";
            if (id.includes("motion") || id.includes("framer-motion")) return "vendor-motion";
            if (id.includes("lucide-react")) return "vendor-icons";
            if (id.includes("@fontsource")) return "vendor-fonts";
            if (id.includes("radix-ui") || id.includes("cmdk") || id.includes("vaul")) return "vendor-ui";
            if (id.includes("react-dom") || id.includes("/react/")) return "vendor-react";
          }
          return undefined;
        },
      },
    },
  },
  test: { environment: "jsdom", globals: true, setupFiles: ["./src/pruebas/preparar.ts"], include: ["src/**/*.test.{ts,tsx}"] },
});
