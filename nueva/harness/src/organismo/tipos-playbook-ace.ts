// Ronda 30 (v3.30.0) — Contratos compartidos del Playbook ACE Vivo (módulo hoja acíclico).
// Extraído por auto-curación arquitectónica tras la auditoría Rust R29 para eliminar el ciclo
// `almacen-ace-persistente.ts <-> playbook-ace-vivo.ts` y dejar `nueva/harness/src/organismo` en 0 ciclos.

export type DominioPlaybookAceV3 =
  | "finanzas"
  | "codigo"
  | "sql"
  | "seguridad"
  | "investigacion"
  | "general";

export type OrigenPlaybookAceV3 =
  | "semilla-verificada"
  | "curada-por-autorreparacion"
  | "curada-por-benchmark";

export interface ReglaPlaybookAceV3 {
  readonly id: string;
  readonly dominio: DominioPlaybookAceV3;
  readonly estrategia: string;
  readonly origen: OrigenPlaybookAceV3;
  readonly exitos: number;
  readonly fallos: number;
  readonly creadaEn: string;
  readonly ultimoUsoEn: string;
}

export interface EntradaCurarDeltaAceV3 {
  readonly dominio: DominioPlaybookAceV3;
  readonly estrategia: string;
  readonly origen: Exclude<OrigenPlaybookAceV3, "semilla-verificada">;
}

export interface ResultadoCurarDeltaAceV3 {
  readonly ok: boolean;
  readonly accion: "insertada" | "reforzada" | "rechazada";
  readonly regla?: ReglaPlaybookAceV3;
  readonly totalReglas: number;
  readonly motivo?: string;
}

export interface ResumenPlaybookAceV3<TVersion extends string = string> {
  readonly ok: true;
  readonly version: TVersion;
  readonly totalReglas: number;
  readonly limiteMaximoReglas: number;
  readonly tasaExitoGlobalPct: number;
  readonly curadasAutomaticamente: number;
  readonly reglas: readonly ReglaPlaybookAceV3[];
  readonly actualizadoEn: string;
}
