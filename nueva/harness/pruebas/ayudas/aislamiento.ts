// Ayudas de las pruebas de aislamiento. Las pruebas que necesitan bwrap se saltan con un motivo VISIBLE si no lo hay;
// en este PC tienen que correr todas (se imprime cuántas se saltan).
import { readdirSync, readFileSync } from "node:fs";
import { it } from "vitest";
import { AislamientoBwrap, type EstadoAislamiento } from "../../src/aislamiento/index.js";

export const bwrap = new AislamientoBwrap();
export const estadoBwrap: EstadoAislamiento = await bwrap.disponible();
export const sinBwrap: string | undefined = estadoBwrap.disponible ? undefined : (estadoBwrap.motivo ?? "bwrap no disponible");
if (sinBwrap) console.warn(`[PRUEBAS DE AISLAMIENTO SALTADAS] ${sinBwrap}`);
else console.warn(`[aislamiento] bwrap ${estadoBwrap.version ?? ""} disponible: las pruebas de aislamiento corren (0 saltadas)`);

/** `it` que solo corre si hay bwrap. */
export const itBwrap = it.skipIf(sinBwrap !== undefined);

/** Procesos del sistema cuya línea de órdenes contiene `marca` (se lee /proc; sin `pgrep`, que se encontraría a sí mismo). */
export function procesosConMarca(marca: string): string[] {
  const r: string[] = [];
  for (const d of readdirSync("/proc")) {
    if (!/^\d+$/.test(d) || Number(d) === process.pid) continue;
    try {
      const c = readFileSync(`/proc/${d}/cmdline`, "utf8").replace(/\0/g, " ");
      if (c.includes(marca)) r.push(`${d}: ${c.slice(0, 120)}`);
    } catch { /* el proceso acabó */ }
  }
  return r;
}

export const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
