// Las pruebas lanzan muchos procesos (tsx, bwrap, servidores): con todos los ficheros a la vez en 16 núcleos, los arranques de tsx
// se solapan y alguna orden pasa del plazo de 5 s por pura contención. Menos ficheros a la vez; ninguna prueba cambia.
import { defineConfig } from "vitest/config";

export default defineConfig({ test: { maxWorkers: 4 } });
