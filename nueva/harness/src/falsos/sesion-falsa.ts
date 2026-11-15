// Sesión en memoria: árbol de entradas con id y padre.
import { randomUUID } from "node:crypto";
import type { CuerpoEntrada, Entrada, Sesion } from "../contratos/index.js";

class SesionEnMemoria implements Sesion {
  readonly id = randomUUID();
  private entradas = new Map<string, Entrada>();
  private _hoja: string | null = null;
  private contador = 0;

  constructor(copiaDe?: { entradas: Entrada[]; hoja: string | null }) {
    if (copiaDe) {
      for (const e of copiaDe.entradas) this.entradas.set(e.id, e);
      this._hoja = copiaDe.hoja;
      this.contador = copiaDe.entradas.length;
    }
  }
  hoja() { return this._hoja; }
  anadir(cuerpo: CuerpoEntrada): Entrada {
    const e = { ...cuerpo, id: `e${++this.contador}`, padre: this._hoja, en: Date.now() } as Entrada;
    this.entradas.set(e.id, e);
    this._hoja = e.id;
    return e;
  }
  private hasta(id: string | null): Entrada[] {
    const r: Entrada[] = [];
    for (let c = id; c; ) {
      const e = this.entradas.get(c);
      if (!e) throw new Error(`entrada desconocida: ${c}`);
      r.unshift(e);
      c = e.padre;
    }
    return r;
  }
  rama() { return this.hasta(this._hoja); }
  bifurcar(desde = this._hoja ?? undefined): Sesion {
    if (desde !== undefined && !this.entradas.has(desde)) throw new Error(`entrada desconocida: ${desde}`);
    const rama = this.hasta(desde ?? null);
    return new SesionEnMemoria({ entradas: rama, hoja: desde ?? null });
  }
  marcarPunto(etiqueta: string) { return this.anadir({ tipo: "punto", etiqueta }).id; }
  volverA(id: string) {
    if (!this.entradas.has(id)) throw new Error(`entrada desconocida: ${id}`);
    this._hoja = id;
  }
  compactar(resumen: string, hasta: string): Entrada {
    if (!this.entradas.has(hasta)) throw new Error(`entrada desconocida: ${hasta}`);
    return this.anadir({ tipo: "compactacion", resumen, hasta });
  }
}

export const crearSesionFalsa = (): Sesion => new SesionEnMemoria();
