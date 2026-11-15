// El estado de la app: un almacén sencillo (sin librerías) que vive fuera de React y se lee con useSyncExternalStore.
// Habla con un «cliente»: el real del puente móvil, o el de muestra para ver la app en el navegador.
import type { CambioArchivo, ClienteMovil, EstadoConexion, EventoMovil } from "../datos/cliente";
import { conResumen, desdeResumen, plegar, tareaVacia } from "./plegar";
import type { Aprobacion, Tarea } from "./tipos";
import { esViva } from "./tipos";

export type ClienteLike = Pick<ClienteMovil, "lista" | "suscribir" | "alEvento" | "responderAprobacion" | "crearSesion" | "diferencia" | "avisos" | "aplicar" | "descartar" | "cerrar"> & { readonly estado: EstadoConexion };

export type DiferenciaVista = { cargando: boolean; archivos: readonly CambioArchivo[]; parche: string; truncado: boolean; avisos: readonly string[]; error?: string };
export type Vista = {
  readonly hayCliente: boolean;
  readonly conexion: EstadoConexion;
  readonly tareas: Readonly<Record<string, Tarea>>;
  readonly diferencias: Readonly<Record<string, DiferenciaVista>>;
  /** Acciones en curso por id de tarea (aplicar, descartar…). */
  readonly ocupadas: Readonly<Record<string, "aplicando" | "descartando">>;
  readonly aviso?: string;
  readonly cargadaLista: boolean;
};

const SEGUIR_ULTIMAS = 20;
export const mensajeDeError = (e: unknown): string => (e instanceof Error && e.message ? e.message : "Algo salió mal.");

export class Mando {
  private vista: Vista = { hayCliente: false, conexion: "cerrado", tareas: {}, diferencias: {}, ocupadas: {}, cargadaLista: false };
  private oyentes = new Set<() => void>();
  private cliente: ClienteLike | undefined;
  private quitarOyente: (() => void) | undefined;
  private seguidas = new Set<string>();

  /** Para useSyncExternalStore. */
  suscribirse = (f: () => void): (() => void) => { this.oyentes.add(f); return () => { this.oyentes.delete(f); }; };
  leer = (): Vista => this.vista;

  private poner(cambio: Partial<Vista>): void {
    this.vista = { ...this.vista, ...cambio };
    for (const f of [...this.oyentes]) f();
  }
  private ponerTarea(t: Tarea): void { this.poner({ tareas: { ...this.vista.tareas, [t.id]: t } }); }

  async adoptar(cliente: ClienteLike): Promise<void> {
    await this.soltar();
    this.cliente = cliente;
    this.seguidas.clear();
    this.quitarOyente = cliente.alEvento((e) => this.alEvento(e));
    this.poner({ hayCliente: true, conexion: cliente.estado, cargadaLista: false });
    await this.refrescar(true);
  }

  async soltar(): Promise<void> {
    this.quitarOyente?.();
    this.quitarOyente = undefined;
    const c = this.cliente;
    this.cliente = undefined;
    this.seguidas.clear();
    this.vista = { hayCliente: false, conexion: "cerrado", tareas: {}, diferencias: {}, ocupadas: {}, cargadaLista: false };
    for (const f of [...this.oyentes]) f();
    try { await c?.cerrar(); } catch { /* ya cerrado */ }
  }

  alCambiarConexion = (e: EstadoConexion): void => { this.poner({ conexion: e }); if (e === "conectado") void this.refrescar(false); };

  /** Lee la lista de tareas y empieza a seguir las más recientes (y todas las vivas). */
  async refrescar(seguir: boolean): Promise<void> {
    const c = this.cliente;
    if (!c) return;
    try {
      const { sesiones } = await c.lista();
      if (c !== this.cliente) return;
      const tareas = { ...this.vista.tareas };
      for (const r of sesiones) tareas[r.id] = tareas[r.id] ? conResumen(tareas[r.id]!, r) : desdeResumen(r);
      this.poner({ tareas, cargadaLista: true });
      if (seguir) {
        const orden = [...sesiones].sort((a, b) => b.en - a.en);
        const ids = new Set(orden.slice(0, SEGUIR_ULTIMAS).map((r) => r.id));
        for (const r of orden) if (["creando", "en-marcha"].includes(r.estado)) ids.add(r.id);
        await Promise.all([...ids].map((id) => this.seguir(id)));
      }
    } catch (e) {
      this.poner({ aviso: mensajeDeError(e), cargadaLista: true });
    }
  }

  async seguir(id: string): Promise<void> {
    const c = this.cliente;
    if (!c || this.seguidas.has(id)) return;
    this.seguidas.add(id);
    try { await c.suscribir(id, 0); } catch { this.seguidas.delete(id); }
  }

  private alEvento(m: EventoMovil): void {
    const antes = this.vista.tareas[m.sesion] ?? tareaVacia(m.sesion);
    const despues = plegar(antes, m);
    if (despues === antes) return;
    this.ponerTarea(despues);
    const tipo = m.evento.tipo;
    if (tipo === "tarea.estado" || tipo === "recibo") void this.refrescarFilas();
  }

  /** Solo las filas (sin volver a pedir los eventos). */
  private async refrescarFilas(): Promise<void> {
    const c = this.cliente;
    if (!c) return;
    try {
      const { sesiones } = await c.lista();
      if (c !== this.cliente) return;
      const tareas = { ...this.vista.tareas };
      for (const r of sesiones) tareas[r.id] = tareas[r.id] ? conResumen(tareas[r.id]!, r) : desdeResumen(r);
      this.poner({ tareas });
    } catch { /* se verá en la próxima */ }
  }

  // ---- Lo que hace la persona ---------------------------------------------------------------------------------------
  async responder(a: Aprobacion, permitir: boolean): Promise<void> {
    const c = this.cliente;
    if (!c) return;
    try {
      await c.responderAprobacion(a.sesion, a.id, permitir ? "permitir-una-vez" : "denegar");
    } catch (e) {
      this.poner({ aviso: mensajeDeError(e) });
      throw e;
    }
  }

  async lanzar(carpeta: string, tarea: string): Promise<string> {
    const c = this.cliente;
    if (!c) throw new Error("No hay conexión con el ordenador.");
    const r = await c.crearSesion({ carpeta, tarea });
    const t: Tarea = { ...tareaVacia(r.sesion), titulo: tarea.trim(), carpeta, estado: "creando" };
    if (!this.vista.tareas[r.sesion]) this.ponerTarea(t);
    await this.seguir(r.sesion);
    return r.sesion;
  }

  async cargarDiferencia(id: string): Promise<void> {
    const c = this.cliente;
    if (!c) return;
    const previo = this.vista.diferencias[id];
    this.poner({ diferencias: { ...this.vista.diferencias, [id]: { archivos: previo?.archivos ?? [], parche: previo?.parche ?? "", truncado: previo?.truncado ?? false, avisos: previo?.avisos ?? [], cargando: true } } });
    try {
      const [d, a] = await Promise.all([c.diferencia(id, 60_000), c.avisos(id)]);
      this.poner({ diferencias: { ...this.vista.diferencias, [id]: { cargando: false, archivos: d.archivos, parche: d.parche, truncado: d.truncado, avisos: a.avisos } } });
    } catch (e) {
      this.poner({ diferencias: { ...this.vista.diferencias, [id]: { cargando: false, archivos: [], parche: "", truncado: false, avisos: [], error: mensajeDeError(e) } } });
    }
  }

  async aplicar(id: string): Promise<void> { await this.cerrarCopia(id, "aplicando"); }
  async descartar(id: string): Promise<void> { await this.cerrarCopia(id, "descartando"); }

  private async cerrarCopia(id: string, accion: "aplicando" | "descartando"): Promise<void> {
    const c = this.cliente;
    if (!c) return;
    this.poner({ ocupadas: { ...this.vista.ocupadas, [id]: accion } });
    try {
      if (accion === "aplicando") await c.aplicar(id); else await c.descartar(id);
      const t = this.vista.tareas[id];
      if (t) this.ponerTarea({ ...t, estado: accion === "aplicando" ? "aplicada" : "descartada", copiaPendiente: false });
    } catch (e) {
      this.poner({ aviso: mensajeDeError(e) });
      throw e;
    } finally {
      const { [id]: _quitada, ...resto } = this.vista.ocupadas;
      this.poner({ ocupadas: resto });
      void this.refrescarFilas();
    }
  }

  quitarAviso = (): void => this.poner({ aviso: undefined } as Partial<Vista>);
}

// ---- Lo que leen las pantallas -------------------------------------------------------------------------------------------
export const aprobacionesPendientes = (v: Vista): Aprobacion[] =>
  Object.values(v.tareas).flatMap((t) => t.pendientes).sort((a, b) => a.vence - b.vence);
export const tareasVivas = (v: Vista): Tarea[] => Object.values(v.tareas).filter(esViva).sort((a, b) => b.en - a.en);
/** Terminadas (o cortadas): primero las que esperan tu decisión sobre la copia. */
export const tareasConRecibo = (v: Vista): Tarea[] =>
  Object.values(v.tareas).filter((t) => !esViva(t)).sort((a, b) => Number(b.copiaPendiente) - Number(a.copiaPendiente) || b.en - a.en);
export const carpetasConocidas = (v: Vista): string[] => {
  const cuenta = new Map<string, number>();
  for (const t of Object.values(v.tareas)) if (t.carpeta) cuenta.set(t.carpeta, (cuenta.get(t.carpeta) ?? 0) + 1);
  return [...cuenta.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
};
