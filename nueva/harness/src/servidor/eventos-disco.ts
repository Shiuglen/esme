// Eventos de cada sesión en disco: `<datos>/eventos/<id>.jsonl`, una línea por evento `{seq, en, evento}`.
// Garantiza: `seq` empieza en 1 y crece de uno en uno sin huecos; cada evento queda escrito (appendFileSync, en orden)
// ANTES de que lo vea ningún cliente; el fichero solo crece; una línea final cortada por un fallo se recorta al abrir.
// Con esto un cliente que se cae vuelve con `desde: N` y recibe exactamente lo que se perdió.
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, truncateSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";
import type { EstadoTarea, EventoProtocolo } from "../protocolo/esquemas.js";

export type RegistroEvento = { readonly seq: number; readonly en: number; readonly evento: EventoProtocolo };
export type OpcionesTarea = {
  readonly modo: string; readonly red: boolean; readonly modelo: string; readonly verificar: boolean;
  /** Nivel de razonamiento pedido (`sesion.configurar`). */
  readonly razonamiento?: string;
  /** Con `modelo: "auto"`: en qué peldaño de la escalera va (sube cuando el recibo de verificación falla). */
  readonly peldano?: number;
  /** Cuántas veces se le devuelve a la IA una comprobación que no pasa antes de parar (0: nunca). */
  readonly arreglos?: number;
};
export type EstadoGuardado = { readonly estado: EstadoTarea; readonly en: number; readonly opciones?: OpcionesTarea };

export class EventosDeSesion {
  private _seq = 0;
  private constructor(readonly ruta: string, readonly rutaEstado: string) {}

  static abrir(dir: string, id: string): EventosDeSesion {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const e = new EventosDeSesion(path.join(dir, `${id}.jsonl`), path.join(dir, `${id}.estado.json`));
    if (existsSync(e.ruta)) {
      const texto = readFileSync(e.ruta, "utf8");
      const corte = texto.lastIndexOf("\n");
      if (corte + 1 < texto.length) { truncateSync(e.ruta, Buffer.byteLength(texto.slice(0, corte + 1))); } // línea final cortada
      e._seq = texto.slice(0, corte + 1).split("\n").filter(Boolean).length;
    }
    return e;
  }

  get cabeza(): number { return this._seq; }

  agregar(evento: EventoProtocolo): RegistroEvento {
    const reg: RegistroEvento = { seq: this._seq + 1, en: Date.now(), evento };
    appendFileSync(this.ruta, JSON.stringify(reg) + "\n", { mode: 0o600 });
    this._seq = reg.seq; // solo avanza si la escritura salió bien
    return reg;
  }

  /** Eventos con `seq > desde`, en orden. */
  leerDesde(desde: number, limite = Number.POSITIVE_INFINITY): RegistroEvento[] {
    if (desde >= this._seq || !existsSync(this.ruta)) return [];
    const lineas = readFileSync(this.ruta, "utf8").split("\n").filter(Boolean);
    const r: RegistroEvento[] = [];
    for (let i = desde; i < lineas.length && r.length < limite; i++) {
      const reg = JSON.parse(lineas[i]!) as RegistroEvento;
      if (reg.seq !== i + 1) throw new Error(`el registro de eventos ${this.ruta} está roto en la línea ${i + 1}`);
      r.push(reg);
    }
    return r;
  }

  guardarEstado(e: EstadoGuardado): void {
    const tmp = `${this.rutaEstado}.${randomBytes(3).toString("hex")}`;
    writeFileSync(tmp, JSON.stringify(e), { mode: 0o600, flag: "wx" });
    renameSync(tmp, this.rutaEstado);
  }
  leerEstado(): EstadoGuardado | undefined {
    try { return JSON.parse(readFileSync(this.rutaEstado, "utf8")) as EstadoGuardado; } catch { return undefined; }
  }
}

export class AlmacenEventos {
  private readonly abiertos = new Map<string, EventosDeSesion>();
  constructor(readonly dir: string) { mkdirSync(dir, { recursive: true, mode: 0o700 }); }
  de(id: string): EventosDeSesion {
    let e = this.abiertos.get(id);
    if (!e) { e = EventosDeSesion.abrir(this.dir, id); this.abiertos.set(id, e); }
    return e;
  }
  existe(id: string): boolean { return this.abiertos.has(id) || existsSync(path.join(this.dir, `${id}.jsonl`)); }
  ids(): string[] {
    const r = new Set(this.abiertos.keys());
    for (const f of readdirSync(this.dir)) if (f.endsWith(".jsonl")) r.add(f.slice(0, -6));
    return [...r].sort();
  }
}
