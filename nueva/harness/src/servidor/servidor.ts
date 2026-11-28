// El servidor del harness: sesiones, tareas en su copia aislada, eventos con número de secuencia, aprobaciones y verificación,
// detrás de un protocolo JSON-RPC que le da igual el transporte (stdio, WebSocket).
// Garantiza:
//  - cada evento de una sesión lleva un `seq` creciente sin huecos y está en disco antes de que lo vea ningún cliente;
//    reenviar «desde N» y seguir en vivo es un solo paso síncrono: ni huecos ni duplicados;
//  - una tarea corre en su copia; varias a la vez no se pisan; un turno toma el cerrojo de su sesión mientras escribe;
//  - la primera respuesta a una aprobación gana; sin respuesta a tiempo, se deniega;
//  - al cerrar, lo que corría queda «cortada» (retomable con `sesion.seguir`) y no queda ningún proceso hijo.
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import path from "node:path";
import type { Readable, Writable } from "node:stream";
import { AislamientoBwrap, crearEjecutorOrden, SECRETOS_POR_DEFECTO, type Aislamiento } from "../aislamiento/index.js";
import type { ColaRumbo, CopiaAislada, CreadorCopiasAisladas, Evento, SesionPersistente } from "../contratos/index.js";
import { comprobarMemoria, estimarFichas, hechosClave, instruccionResumen, mensajesParaModelo, textoDeMensajes } from "../nucleo/index.js";
import { crearHerramientasPi } from "../adaptadores/pi/herramientas.js";
import { crearCreadorCopias } from "../copias/index.js";
import { crearPoliticaReal, MODO_POR_DEFECTO } from "../politica/index.js";
import { CerrojoOcupado, SesionEnDisco, duenoVivo, guardarPunto, tomarCerrojo, volverAPunto, type Cerrojo } from "../sesiones/index.js";
import { ejecutarVerificacion, guardarPlan, leerPlan, olvidarVerificacion } from "../verificacion/ejecutar.js";
import { fallidas, huellaDeFallo, textoDeArreglo } from "../verificacion/arreglo.js";
import type { ReciboVerificacion } from "../verificacion/esquema.js";
import { CODIGOS, ErrorProtocolo } from "../protocolo/codigos.js";
import {
  CAPACIDADES_SERVIDOR, METODOS, NOMBRE_SERVIDOR, VERSION_PROTOCOLO, VERSION_SERVIDOR, mayorDe,
  type EstadoTarea, type EventoProtocolo, type NombreMetodo, type ParamsDe, type ResultadoDe, type ResumenSesion,
} from "../protocolo/esquemas.js";
import { DivisorLineas, respuestaError, respuestaOk, validarParametros, type IdRpc } from "../protocolo/mensajes.js";
import { ErrorTienda, type Tienda } from "../tienda/index.js";
import { Aprobaciones } from "./aprobaciones.js";
import { AlmacenEventos, type OpcionesTarea, type RegistroEvento } from "./eventos-disco.js";
import type { FabricaTurnos } from "./fabrica.js";
import { sistemaDeTrabajo } from "./sistema.js";
import { motivoDeError } from "../nucleo/reintentos.js";

export type ConfigServidor = {
  readonly datos: string;
  readonly fabrica: FabricaTurnos;
  /** Modelo si `sesion.crear` no trae `modelo`. */
  readonly modeloPorDefecto?: string;
  readonly aislamiento?: Aislamiento;
  readonly secretos?: readonly string[];
  readonly home?: string;
  readonly entorno?: NodeJS.ProcessEnv;
  /** Si nadie contesta una aprobación en este plazo, se deniega. Por defecto 120 s. */
  readonly plazoAprobacionMs?: number;
  readonly maxMensajeBytes?: number;
  readonly maxLote?: number;
  readonly maxTareas?: number;
  readonly maxLeer?: number;
  /** Verificar sola al final de cada tarea. Por defecto sí. */
  readonly verificarAlFinal?: boolean;
  readonly plazoComprobacionMs?: number;
  /** El bucle cerrado: cuántas veces se le devuelve a la IA una comprobación que no pasa (0: nunca). Por defecto 2. Lo cambia `arreglar` en `sesion.crear`. */
  readonly arreglosPorDefecto?: number;
  readonly topeSalidaComprobacion?: number;
  /** Admite el modo `completo` (órdenes SIN aislar) pedido por un cliente. Por defecto no. */
  readonly permitirModoCompleto?: boolean;
  /** Cuánto se espera a que acaben las tareas al cerrar. */
  readonly plazoCierreMs?: number;
  /** Escalera de modelos, de barato a caro: con `modelo: "auto"` se empieza por el primero y se sube un peldaño cuando el recibo de verificación falla. */
  readonly escalera?: readonly string[];
  /** Compacta sola, al empezar un turno, si el contexto estimado pasa de estas fichas (y la fábrica sabe resumir). Sin ello, solo `sesion.compactar`. */
  readonly compactarDesdeFichas?: number;
  readonly registrar?: (linea: string) => void;
  /** La Tienda (paso 7): catálogo, probar, instalar y deshacer. Sin ella, los métodos `tienda.*` dicen que no está disponible. */
  readonly tienda?: Tienda;
  /** «Esme crece sola»: quien lanza el flujo `crecer.*` para una petición. Sin ella, `crecer.pedir` dice que no está disponible. */
  readonly crecerSola?: (p: { readonly peticion: string; readonly carpeta: string; readonly licencia?: string; readonly senal: AbortSignal }) => AsyncGenerator<Record<string, unknown> & { readonly tipo: string }, unknown>;
};

export interface MedioConexion {
  readonly etiqueta: string;
  enviar(texto: string): void;
  cerrar(codigo?: number, motivo?: string): void;
  /** El cliente no lee lo bastante rápido: se le corta (volverá con `desde`) en vez de acumular sin fin. */
  presionado?(): boolean;
}

export class Conexion {
  readonly id = randomBytes(4).toString("hex");
  inicializada = false;
  capacidades = new Set<string>();
  cliente: { nombre: string; version?: string | undefined } | undefined;
  todas = false;
  readonly sesiones = new Set<string>();
  cerrada = false;
  constructor(readonly medio: MedioConexion) {}
  mira(sesion: string): boolean { return this.todas || this.sesiones.has(sesion); }
  enviar(texto: string): void {
    if (this.cerrada) return;
    if (this.medio.presionado?.()) { this.cerrada = true; this.medio.cerrar(1013, "cliente lento: reconecta con `desde`"); return; }
    try { this.medio.enviar(texto); } catch { this.cerrada = true; }
  }
}

class Posterior<T> { constructor(readonly resultado: T, readonly despues: () => void) {} }

type Tarea = {
  readonly id: string;
  estado: EstadoTarea;
  opciones: OpcionesTarea;
  corriendo: boolean;
  ctrl: AbortController | undefined;
  corte: "cancelada" | "cortada" | undefined;
  promesa: Promise<void> | undefined;
  readonly aprobaciones: Aprobaciones;
  verificando: Promise<ReciboVerificacion> | undefined;
  ctrlVerif: AbortController | undefined;
  /** Lo que la persona dijo con la tarea en marcha y aún no se entregó (en memoria: no sobrevive a un corte, y se avisa con `rumbo.quitado`). */
  cola: ItemCola[];
  /** Número de turno de esta sesión en el servidor (1, 2…): la guarda de `sesion.dirigir`. */
  turno: number;
  /** Cuántas veces se ha lanzado: quien arregla o limpia comprueba que sigue siendo su lanzamiento (y no uno que la persona empezó después). */
  lanzamiento: number;
};
type ItemCola = { readonly id: string; readonly texto: string; readonly modo: "dirigir" | "despues"; readonly en: number; readonly turno: number };
const MAX_COLA = 32;

const MAX_PARCHE_POR_DEFECTO = 200_000;

export class ServidorEsme {
  readonly datos: string;
  readonly dirSesiones: string;
  private readonly almacen: AlmacenEventos;
  private readonly copias: CreadorCopiasAisladas;
  private readonly aislamiento: Aislamiento;
  private readonly secretos: readonly string[];
  private readonly conexiones = new Set<Conexion>();
  private readonly tareas = new Map<string, Tarea>();
  private readonly cierres: Array<() => Promise<void> | void> = [];
  private cerrando = false;
  private crecerEnMarcha: { ctrl: AbortController; promesa: Promise<void> } | undefined;
  private cerrado: Promise<void> | undefined;
  private readonly datosReal: string;
  private cerrojoDatos: Cerrojo | undefined;
  /** Plazas de tarea apartadas por una `sesion.crear`/`sesion.seguir` que aún no marcó su tarea «en marcha» (las esperas no dejan colarse a otras). */
  private reservadas = 0;
  readonly limites: { maxMensajeBytes: number; maxLote: number; maxTareas: number; plazoAprobacionMs: number; maxLeer: number };

  private constructor(readonly config: ConfigServidor) {
    this.datos = path.resolve(config.datos);
    mkdirSync(this.datos, { recursive: true, mode: 0o700 });
    // Una carpeta de datos que ya existía (p. ej. creada a mano con 0755) no se deja abierta a otras cuentas: tiene las copias, las
    // sesiones y la ficha. Si no es nuestra, `chmod` falla y el servidor no arranca (mejor que arrancar con lo de otros a la vista).
    chmodSync(this.datos, 0o700);
    this.datosReal = realpathSync(this.datos);
    this.dirSesiones = path.join(this.datos, "sesiones");
    this.almacen = new AlmacenEventos(path.join(this.datos, "eventos"));
    this.copias = crearCreadorCopias({ datos: this.datos });
    this.aislamiento = config.aislamiento ?? new AislamientoBwrap();
    this.secretos = config.secretos ?? SECRETOS_POR_DEFECTO;
    this.limites = {
      maxMensajeBytes: config.maxMensajeBytes ?? 1024 * 1024, maxLote: config.maxLote ?? 32, maxTareas: config.maxTareas ?? 16,
      plazoAprobacionMs: config.plazoAprobacionMs ?? 120_000, maxLeer: config.maxLeer ?? 1000,
    };
  }

  static async crear(config: ConfigServidor): Promise<ServidorEsme> {
    const s = new ServidorEsme(config);
    // Un solo servidor por carpeta de datos, sea cual sea el transporte (WebSocket o `--stdio`): dos servidores llevarían cada uno su
    // cabeza de `seq` y escribirían números repetidos en el mismo registro de eventos.
    try { s.cerrojoDatos = tomarCerrojo(path.join(s.datos, "servidor.cerrojo")); }
    catch (e) { throw new Error(`ya hay un servidor para esta carpeta de datos: ${(e as Error).message}`); }
    s.reconciliar();
    return s;
  }

  private registrar(l: string): void { try { this.config.registrar?.(l); } catch { /* el registro no tumba nada */ } }

  /** Tras una caída: toda tarea que quedó «en marcha» sin un proceso vivo que la lleve pasa a «cortada». */
  private reconciliar(): void {
    for (const id of this.almacen.ids()) {
      const ev = this.almacen.de(id);
      const g = ev.leerEstado();
      if (!g || (g.estado !== "en-marcha" && g.estado !== "creando")) continue;
      try {
        const dueno = JSON.parse(readFileSyncSeguro(SesionEnDisco.rutaCerrojo(this.dirSesiones, id)) ?? "null") as { pid: number; inicio?: string; en: number } | null;
        if (dueno && dueno.pid !== process.pid && duenoVivo(dueno)) continue; // otro proceso la lleva
      } catch { /* sin cerrojo legible: nadie la lleva */ }
      this.registrar(`tarea ${id} quedó a medias: se marca cortada`);
      this.fijarEstado(this.cargarTarea(id), "cortada", "el servidor anterior terminó sin cerrar la tarea");
    }
  }

  // ---- Conexiones ---------------------------------------------------------------------------------------------------
  abrirConexion(medio: MedioConexion): Conexion {
    const c = new Conexion(medio);
    this.conexiones.add(c);
    return c;
  }
  cerrarConexion(c: Conexion): void { c.cerrada = true; this.conexiones.delete(c); }
  get clientes(): number { return this.conexiones.size; }
  alCerrar(f: () => Promise<void> | void): void { this.cierres.push(f); }

  /** Atiende una conexión por stdio: un mensaje por línea. Devuelve cuando la entrada termina. */
  conectarStdio(entrada: Readable, salida: Writable, alTerminar?: () => void): Conexion {
    let c!: Conexion;
    const medio: MedioConexion = {
      etiqueta: "stdio",
      enviar: (t) => { salida.write(t + "\n"); },
      cerrar: () => { try { entrada.destroy(); } catch { /* ya cerrada */ } },
    };
    c = this.abrirConexion(medio);
    const divisor = new DivisorLineas(this.limites.maxMensajeBytes, (l) => { void this.recibir(c, l); }, () => this.rechazarGrande(c));
    entrada.on("data", (b: Buffer | string) => divisor.push(b));
    const fin = () => { this.cerrarConexion(c); alTerminar?.(); };
    entrada.once("end", fin);
    entrada.once("close", fin);
    return c;
  }

  rechazarGrande(c: Conexion): void {
    c.enviar(JSON.stringify(respuestaError(null, CODIGOS.mensajeDemasiadoGrande, `mensaje de más de ${this.limites.maxMensajeBytes} bytes: descartado`, { maxMensajeBytes: this.limites.maxMensajeBytes })));
  }

  /** Un mensaje entrante (texto). Responde por la propia conexión. Nunca lanza. */
  async recibir(c: Conexion, texto: string): Promise<void> {
    try {
      if (Buffer.byteLength(texto) > this.limites.maxMensajeBytes) { this.rechazarGrande(c); return; }
      let obj: unknown;
      try { obj = JSON.parse(texto); } catch { c.enviar(JSON.stringify(respuestaError(null, CODIGOS.jsonInvalido, "JSON no válido"))); return; }
      if (Array.isArray(obj)) {
        if (obj.length === 0) { c.enviar(JSON.stringify(respuestaError(null, CODIGOS.solicitudInvalida, "lote vacío"))); return; }
        if (obj.length > this.limites.maxLote) { c.enviar(JSON.stringify(respuestaError(null, CODIGOS.loteDemasiadoGrande, `lote de ${obj.length} mensajes: el máximo es ${this.limites.maxLote}`, { maxLote: this.limites.maxLote }))); return; }
        const rs: unknown[] = [];
        const luego: Array<() => void> = [];
        for (const o of obj) { const r = await this.atender(c, o); if (r?.respuesta !== undefined) rs.push(r.respuesta); if (r?.despues) luego.push(r.despues); }
        if (rs.length > 0) c.enviar(JSON.stringify(rs));
        for (const f of luego) f(); // lo que arranca (una tarea) empieza DESPUÉS de enviar el lote entero: el id llega antes que sus eventos
        return;
      }
      const r = await this.atender(c, obj);
      if (r?.respuesta !== undefined) c.enviar(JSON.stringify(r.respuesta));
      r?.despues?.(); // lo que arranca (una tarea) empieza DESPUÉS de enviar la respuesta: el id llega antes que sus eventos
    } catch (e) {
      this.registrar(`error al atender un mensaje: ${(e as Error).message}`);
    }
  }

  private async atender(c: Conexion, o: unknown): Promise<{ respuesta: object | undefined; despues: (() => void) | undefined } | undefined> {
    const r = (o && typeof o === "object" ? o : {}) as { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown };
    const conId = Object.hasOwn(r, "id");
    const idValido = typeof r.id === "string" || typeof r.id === "number";
    if (r.jsonrpc !== "2.0" || typeof r.method !== "string" || (conId && !idValido)) {
      return { respuesta: respuestaError(idValido ? (r.id as IdRpc) : null, CODIGOS.solicitudInvalida, "no es una solicitud JSON-RPC 2.0 válida"), despues: undefined };
    }
    try {
      let res = await this.llamar(c, r.method, r.params);
      let despues: (() => void) | undefined;
      if (res instanceof Posterior) { despues = res.despues; res = res.resultado; }
      return { respuesta: conId ? respuestaOk(r.id as IdRpc, res) : undefined, despues };
    } catch (e) {
      const ep = e instanceof ErrorProtocolo ? e : (this.registrar(`error interno en ${r.method}: ${(e as Error).stack ?? (e as Error).message}`), new ErrorProtocolo(CODIGOS.interno, "error interno del servidor"));
      return conId ? { respuesta: respuestaError(r.id as IdRpc, ep.codigo, ep.message, ep.data), despues: undefined } : undefined;
    }
  }

  private tienda(): Tienda {
    if (!this.config.tienda) throw new ErrorProtocolo(CODIGOS.tiendaNoDisponible, "este servidor no tiene Tienda configurada");
    return this.config.tienda;
  }
  private deTienda<T>(f: () => T): T {
    const traducir = (e: unknown): never => { throw e instanceof ErrorTienda ? new ErrorProtocolo(CODIGOS.cosaDesconocida, e.message) : e; };
    try { const r = f(); return r instanceof Promise ? (r.catch(traducir) as T) : r; } catch (e) { return traducir(e); }
  }

  private async llamar(c: Conexion, metodo: string, params: unknown): Promise<unknown> {
    if (!Object.hasOwn(METODOS, metodo)) throw new ErrorProtocolo(CODIGOS.metodoDesconocido, `método desconocido: ${metodo}`);
    const m = metodo as NombreMetodo;
    if (m !== "inicializar" && !c.inicializada) throw new ErrorProtocolo(CODIGOS.noInicializado, "llama primero a `inicializar`");
    if (params !== undefined && (params === null || typeof params !== "object" || Array.isArray(params))) throw new ErrorProtocolo(CODIGOS.parametrosInvalidos, "los parámetros deben ser un objeto");
    const p = (params ?? {}) as never;
    validarParametros(m, p);
    return (this.manejadores[m] as (c: Conexion, p: never) => unknown).call(this, c, p);
  }

  // ---- Métodos ------------------------------------------------------------------------------------------------------
  private readonly manejadores = {
    inicializar: (c: Conexion, p: ParamsDe<"inicializar">): ResultadoDe<"inicializar"> => {
      if (c.inicializada) throw new ErrorProtocolo(CODIGOS.yaInicializado, "`inicializar` ya se llamó");
      const mayor = mayorDe(p.versionProtocolo);
      if (Number.isNaN(mayor) || mayor !== mayorDe(VERSION_PROTOCOLO)) {
        throw new ErrorProtocolo(CODIGOS.versionIncompatible, `el servidor habla el protocolo ${VERSION_PROTOCOLO}; el cliente, ${p.versionProtocolo}`, { soportadas: [VERSION_PROTOCOLO], recibida: p.versionProtocolo });
      }
      c.inicializada = true; // síncrono: el mensaje siguiente de la misma conexión ya lo ve
      c.capacidades = new Set(p.capacidades ?? []);
      c.cliente = p.cliente;
      return { versionProtocolo: VERSION_PROTOCOLO, servidor: { nombre: NOMBRE_SERVIDOR, version: VERSION_SERVIDOR }, capacidades: [...CAPACIDADES_SERVIDOR], limites: this.limites, conexion: c.id };
    },

    "servidor.info": async (): Promise<ResultadoDe<"servidor.info">> => {
      const e = await this.aislamiento.disponible();
      return {
        servidor: { nombre: NOMBRE_SERVIDOR, version: VERSION_SERVIDOR }, versionProtocolo: VERSION_PROTOCOLO, capacidades: [...CAPACIDADES_SERVIDOR],
        aislamiento: { nombre: e.nombre, disponible: e.disponible, ...(e.version ? { version: e.version } : {}), ...(e.motivo ? { motivo: e.motivo } : {}) },
        tareasEnMarcha: this.activas(), clientes: this.conexiones.size, limites: this.limites,
      };
    },

    "sesion.crear": async (c: Conexion, p: ParamsDe<"sesion.crear">): Promise<Posterior<ResultadoDe<"sesion.crear">>> => {
      const modo = p.modo ?? MODO_POR_DEFECTO;
      if (modo === "completo" && !this.config.permitirModoCompleto) throw new ErrorProtocolo(CODIGOS.modoNoPermitido, "el modo `completo` (sin aislamiento) no está permitido en este servidor");
      const modelo = p.modelo ?? this.config.modeloPorDefecto;
      if (!modelo) throw new ErrorProtocolo(CODIGOS.parametrosInvalidos, "falta `modelo` y el servidor no tiene uno por defecto");
      const efectivo = modelo === "auto" ? this.config.escalera?.[0] : modelo;
      if (!efectivo) throw new ErrorProtocolo(CODIGOS.modeloNoDisponible, "`auto` necesita una escalera de modelos: el servidor no tiene ninguna", { detalle: "sin escalera" });
      const sinModelo = this.config.fabrica.validar(efectivo);
      if (sinModelo) throw new ErrorProtocolo(CODIGOS.modeloNoDisponible, sinModelo, { detalle: sinModelo });
      const soltar = this.reservar(); // la plaza se aparta AHORA, antes de la primera espera: varias `sesion.crear` a la vez no pasan del tope
      try {
        const carpeta = path.resolve(p.carpeta);
        if (!(await stat(carpeta).then((s) => s.isDirectory(), () => false))) throw new ErrorProtocolo(CODIGOS.carpetaNoValida, `no es una carpeta: ${p.carpeta}`);
        await this.comprobarCarpeta(carpeta);
        const sesion = SesionEnDisco.crear(this.dirSesiones, { origen: carpeta, cerrojo: true });
        let copia: CopiaAislada;
        try {
          copia = await this.copias.crear(carpeta, { id: sesion.id });
          await guardarPunto(sesion, copia, "inicio");
        } catch (e) {
          sesion.cerrar();
          rmSync(sesion.ruta, { force: true });
          throw new ErrorProtocolo(CODIGOS.carpetaNoValida, `no se pudo crear la copia: ${(e as Error).message}`);
        }
        const plan = await guardarPlan(this.datos, sesion.id, copia.origen).catch((e: unknown) => {
          this.registrar(`no se pudo guardar el plan de verificación de ${sesion.id}: ${(e as Error).message}`);
          return { origenPlan: "ninguno" as const, comprobaciones: [], congelados: [], creado: Date.now() };
        });
        const t = this.nuevaTarea(sesion.id, { modo, red: p.red === true, modelo, ...(p.razonamiento ? { razonamiento: p.razonamiento } : {}), verificar: p.verificar !== false && this.config.verificarAlFinal !== false, arreglos: p.arreglar ?? this.config.arreglosPorDefecto ?? 2 });
        t.corriendo = true;
        soltar(); // desde aquí cuenta como tarea en marcha (sin esperas entre las dos líneas)
        c.sesiones.add(sesion.id); // suscrita desde el evento 1
        // El estado «creando» se guarda ya (para que un corte lo reconozca) y su EVENTO sale después de la respuesta: el id llega antes que sus eventos.
        t.estado = "creando";
        this.almacen.de(t.id).guardarEstado({ estado: "creando", en: Date.now(), opciones: t.opciones });
        return new Posterior(
          { sesion: sesion.id, copia: { id: copia.id, modo: copia.modo, ruta: copia.ruta }, comprobaciones: [...plan.comprobaciones], origenPlan: plan.origenPlan },
          () => { this.emitir(t.id, { tipo: "tarea.estado", sesion: t.id, en: Date.now(), estado: "creando" }); this.lanzar(t, p.tarea, sesion); },
        );
      } finally { soltar(); }
    },

    "sesion.lista": (): ResultadoDe<"sesion.lista"> => {
      const sesiones: ResumenSesion[] = SesionEnDisco.listar(this.dirSesiones).map((r) => {
        const t = this.tareaSiExiste(r.id);
        const copiaPendiente = t ? !["aplicada", "descartada", "cerrada"].includes(t.estado) : false;
        return {
          id: r.id, en: r.en, ...(r.origen ? { origen: r.origen } : {}), entradas: r.entradas, ...(r.primera ? { primera: r.primera.slice(0, 200) } : {}),
          estado: t?.estado ?? "cerrada", copiaPendiente, seq: this.almacen.de(r.id).cabeza,
        };
      });
      return { sesiones };
    },

    "sesion.leer": (_c: Conexion, p: ParamsDe<"sesion.leer">): ResultadoDe<"sesion.leer"> => {
      const s = this.abrirLectura(p.sesion);
      const todas = [...s.entradas.values()];
      const desde = p.desde ?? 0;
      const limite = Math.min(p.limite ?? this.limites.maxLeer, this.limites.maxLeer);
      const entradas = todas.slice(desde, desde + limite);
      return { entradas: entradas as never, siguiente: desde + entradas.length, total: todas.length, hoja: s.hoja() };
    },

    "sesion.seguir": async (c: Conexion, p: ParamsDe<"sesion.seguir">): Promise<Posterior<ResultadoDe<"sesion.seguir">>> => {
      const t = this.tareaExistente(p.sesion);
      if (t.corriendo) throw new ErrorProtocolo(CODIGOS.sesionEnMarcha, "la sesión tiene una tarea en marcha");
      if (this.cerrando) throw new ErrorProtocolo(CODIGOS.servidorCerrando, "el servidor se está cerrando");
      const soltar = this.reservar();
      let sesion: SesionEnDisco;
      let marcada = false;
      try {
        if (!(await this.copias.abrir(t.id))) throw new ErrorProtocolo(CODIGOS.sesionSinCopia, "la sesión ya no tiene copia pendiente");
        if (t.corriendo) throw new ErrorProtocolo(CODIGOS.sesionEnMarcha, "la sesión tiene una tarea en marcha");
        t.corriendo = true;
        marcada = true;
        sesion = this.abrirEscritura(t.id);
      } catch (e) { if (marcada) t.corriendo = false; throw e; }
      finally { soltar(); }
      if (p.verificar !== undefined) t.opciones = { ...t.opciones, verificar: p.verificar };
      c.sesiones.add(t.id);
      return new Posterior({ sesion: t.id }, () => this.lanzar(t, p.texto, sesion));
    },

    "sesion.dirigir": (_c: Conexion, p: ParamsDe<"sesion.dirigir">): ResultadoDe<"sesion.dirigir"> => {
      const t = this.tareaExistente(p.sesion);
      if (!t.corriendo) throw new ErrorProtocolo(CODIGOS.sesionNoEnMarcha, "la sesión no tiene una tarea en marcha: usa `sesion.seguir`");
      if (p.turno !== undefined && p.turno !== t.turno) throw new ErrorProtocolo(CODIGOS.turnoDistinto, `el turno en marcha es el ${t.turno}, no el ${p.turno}: no se encoló nada`, { turnoActual: t.turno });
      if (t.cola.length >= MAX_COLA) throw new ErrorProtocolo(CODIGOS.colaLlena, `la cola ya tiene ${MAX_COLA} rumbos sin entregar`);
      const modo = p.despues === true ? "despues" : "dirigir";
      const item: ItemCola = { id: `rm-${randomBytes(4).toString("hex")}`, texto: p.texto, modo, en: Date.now(), turno: t.turno };
      t.cola.push(item);
      this.emitir(t.id, { tipo: "rumbo.encolado", sesion: t.id, en: item.en, id: item.id, texto: item.texto, modo, turno: t.turno, posicion: t.cola.length });
      return { id: item.id, turno: t.turno, posicion: t.cola.length, modo };
    },

    "sesion.cola": (_c: Conexion, p: ParamsDe<"sesion.cola">): ResultadoDe<"sesion.cola"> => {
      const t = this.tareaExistente(p.sesion);
      return { turno: t.turno, enMarcha: t.corriendo, items: t.cola.map((x) => ({ ...x })) };
    },

    "sesion.cola.quitar": (_c: Conexion, p: ParamsDe<"sesion.cola.quitar">): ResultadoDe<"sesion.cola.quitar"> => {
      const t = this.tareaExistente(p.sesion);
      return { quitados: this.quitarDeCola(t, p.id, "quitado por la persona antes de entregarse") };
    },

    "sesion.bifurcar": async (_c: Conexion, p: ParamsDe<"sesion.bifurcar">): Promise<ResultadoDe<"sesion.bifurcar">> => {
      const t = this.tareaExistente(p.sesion);
      if (t.corriendo) throw new ErrorProtocolo(CODIGOS.sesionEnMarcha, "la sesión tiene una tarea en marcha: bifurca cuando acabe");
      const copiaPadre = await this.copiaDe(p.sesion);
      const padre = this.abrirLectura(p.sesion);
      const conFicheros = (id: string) => existsSync(padre.dirInstantanea(id));
      let punto = p.punto;
      if (punto !== undefined) {
        const e = padre.entrada(punto);
        if (!e || e.tipo !== "punto" || !conFicheros(punto)) throw new ErrorProtocolo(CODIGOS.puntoDesconocido, `${punto} no es un punto de guardado con ficheros de esta sesión`);
      } else {
        punto = [...padre.rama()].reverse().find((e) => e.tipo === "punto" && conFicheros(e.id))?.id;
        if (!punto) throw new ErrorProtocolo(CODIGOS.puntoDesconocido, "la sesión no tiene ningún punto de guardado con ficheros");
      }
      // La conversación se bifurca en el punto Y la copia de ficheros se restaura desde la captura de ese punto: dos futuros de verdad.
      const hija = padre.bifurcar(punto) as SesionEnDisco;
      let copia: CopiaAislada | undefined;
      try {
        copia = await this.copias.crear(copiaPadre.origen, { id: hija.id });
        await copia.restaurar(padre.dirInstantanea(punto));
        await guardarPunto(hija, copia, "bifurcacion");
      } catch (e) {
        await copia?.descartar().catch(() => undefined);
        rmSync(hija.ruta, { force: true });
        rmSync(path.join(this.dirSesiones, `${hija.id}.instantaneas`), { recursive: true, force: true });
        throw new ErrorProtocolo(CODIGOS.copiaFallo, `no se pudo bifurcar: ${(e as Error).message}`, { detalle: (e as Error).message });
      }
      await guardarPlan(this.datos, hija.id, copia.origen).catch((e: unknown) => this.registrar(`plan de verificación de la bifurcación ${hija.id}: ${(e as Error).message}`));
      const n = this.nuevaTarea(hija.id, { ...t.opciones });
      n.estado = "terminada";
      this.almacen.de(hija.id).guardarEstado({ estado: "terminada", en: Date.now(), opciones: n.opciones });
      this.emitir(hija.id, { tipo: "tarea.estado", sesion: hija.id, en: Date.now(), estado: "terminada", motivo: `bifurcada de ${padre.id} en ${punto}` });
      for (const id of [padre.id, hija.id]) this.emitir(id, { tipo: "sesion.bifurcada", sesion: id, en: Date.now(), padre: padre.id, hija: hija.id, punto });
      return { sesion: hija.id, padre: padre.id, punto, copia: { id: copia.id, modo: copia.modo, ruta: copia.ruta } };
    },

    "sesion.futuros": async (_c: Conexion, p: ParamsDe<"sesion.futuros">): Promise<ResultadoDe<"sesion.futuros">> => {
      const futuros: ResultadoDe<"sesion.futuros">["futuros"] = [];
      for (const id of p.sesiones) {
        const t = this.tareaExistente(id);
        let recibo = this.resumenLog(id).recibo;
        if (!recibo && p.verificar === true && !t.corriendo) recibo = await this.verificar(t);
        const archivos = [...(await (await this.copiaDe(id)).diferencias())];
        futuros.push({ sesion: id, padre: SesionEnDisco.padreDe(this.dirSesiones, id) ?? null, estado: t.estado, archivos, recibo: recibo ?? null, coste: this.resumenLog(id).coste });
      }
      return { futuros };
    },

    "sesion.compactar": async (_c: Conexion, p: ParamsDe<"sesion.compactar">): Promise<ResultadoDe<"sesion.compactar">> => {
      const t = this.tareaExistente(p.sesion);
      if (t.corriendo) throw new ErrorProtocolo(CODIGOS.sesionEnMarcha, "la sesión tiene una tarea en marcha: compacta cuando acabe");
      if (!this.config.fabrica.resumir) throw new ErrorProtocolo(CODIGOS.compactacionFallo, "este servidor no sabe resumir (la fábrica no lo implementa)", { detalle: "sin resumir" });
      t.corriendo = true; // sin esperas entre mirar y marcar: nadie arranca un turno mientras se compacta
      let sesion: SesionEnDisco;
      try { sesion = this.abrirEscritura(t.id); } catch (e) { t.corriendo = false; throw e; }
      try { return await this.compactarSesion(t, sesion, { ...(p.instrucciones ? { instrucciones: p.instrucciones } : {}), ...(p.hasta ? { hasta: p.hasta } : {}), auto: false }); }
      finally { sesion.cerrar(); t.corriendo = false; }
    },

    "modelo.listar": async (_c: Conexion, p: ParamsDe<"modelo.listar">): Promise<ResultadoDe<"modelo.listar">> => {
      const catalogo = this.config.fabrica.catalogo ? await this.config.fabrica.catalogo({ ...(p.buscar ? { buscar: p.buscar } : {}), ...(p.limite ? { limite: p.limite } : {}) }) : [];
      const est = this.estadisticas();
      const dato = (id: string) => {
        const e = est.get(id) ?? { tareas: 0, comprobadas: 0, noPasaron: 0, coste: 0 };
        const verificadas = e.comprobadas + e.noPasaron;
        return { tareas: e.tareas, comprobadas: e.comprobadas, noPasaron: e.noPasaron, acierto: verificadas > 0 ? e.comprobadas / verificadas : null, costeMedio: e.tareas > 0 ? e.coste / e.tareas : null };
      };
      const vistos = new Set(catalogo.map((m) => m.id));
      const modelos = [
        ...catalogo.map((m) => ({ id: m.id, ...(m.proveedor ? { proveedor: m.proveedor } : {}), razonamiento: m.razonamiento, niveles: [...m.niveles], ...(m.ventana !== undefined ? { ventana: m.ventana } : {}), ...(m.precio ? { precio: { ...m.precio } } : {}), estadistica: dato(m.id) })),
        ...[...est.keys()].filter((id) => !vistos.has(id) && (!p.buscar || id.includes(p.buscar))).map((id) => ({ id, razonamiento: false, niveles: [] as string[], estadistica: dato(id) })),
      ];
      // Sugerido: el más barato de los que acertaron al menos el 80 % de lo verificado (con 3 verificaciones o más); si no hay datos, el primero de la escalera.
      const fiables = modelos.filter((m) => m.estadistica.comprobadas + m.estadistica.noPasaron >= 3 && (m.estadistica.acierto ?? 0) >= 0.8 && m.estadistica.costeMedio !== null)
        .sort((a, b) => a.estadistica.costeMedio! - b.estadistica.costeMedio!);
      return { modelos, escalera: [...(this.config.escalera ?? [])], sugerido: fiables[0]?.id ?? this.config.escalera?.[0] ?? null };
    },

    "sesion.configurar": async (_c: Conexion, p: ParamsDe<"sesion.configurar">): Promise<ResultadoDe<"sesion.configurar">> => {
      const t = this.tareaExistente(p.sesion);
      if (p.modelo === undefined && p.razonamiento === undefined) throw new ErrorProtocolo(CODIGOS.parametrosInvalidos, "indica `modelo` y/o `razonamiento`");
      const modelo = p.modelo ?? t.opciones.modelo;
      const nuevo = { ...t.opciones, modelo, ...(p.modelo !== undefined ? { peldano: 0 } : {}), ...(p.razonamiento !== undefined ? { razonamiento: p.razonamiento } : {}) };
      const efectivo = this.modeloEfectivo({ opciones: nuevo } as Tarea);
      if (modelo === "auto" && !this.config.escalera?.length) throw new ErrorProtocolo(CODIGOS.modeloNoDisponible, "`auto` necesita una escalera de modelos: el servidor no tiene ninguna");
      const sin = this.config.fabrica.validar(efectivo);
      if (sin) throw new ErrorProtocolo(CODIGOS.modeloNoDisponible, sin, { detalle: sin });
      if (nuevo.razonamiento !== undefined && nuevo.razonamiento !== "off") {
        const info = (await this.config.fabrica.catalogo?.({ buscar: efectivo, limite: 500 }))?.find((m) => m.id === efectivo);
        if (info && !info.niveles.includes(nuevo.razonamiento)) throw new ErrorProtocolo(CODIGOS.parametrosInvalidos, `el modelo ${efectivo} no admite el nivel «${nuevo.razonamiento}» (admite: ${info.niveles.join(", ") || "ninguno"})`);
      }
      t.opciones = nuevo; // lo lee el siguiente turno; el que corre no se toca
      this.almacen.de(t.id).guardarEstado({ estado: t.estado, en: Date.now(), opciones: t.opciones });
      this.emitir(t.id, { tipo: "sesion.configurada", sesion: t.id, en: Date.now(), modelo: efectivo, ...(nuevo.razonamiento !== undefined ? { razonamiento: nuevo.razonamiento } : {}), motivo: "vale desde el siguiente turno" });
      return { modelo, efectivo, razonamiento: nuevo.razonamiento ?? null, aplica: "siguiente-turno" };
    },

    "tienda.buscar": (_c: Conexion, p: ParamsDe<"tienda.buscar">): ResultadoDe<"tienda.buscar"> => ({ resultados: this.tienda().buscar(p.consulta, { ...(p.tipo ? { tipo: p.tipo } : {}), ...(p.limite ? { limite: p.limite } : {}) }) as never }),
    "tienda.ficha": (_c: Conexion, p: ParamsDe<"tienda.ficha">): ResultadoDe<"tienda.ficha"> => this.deTienda(() => this.tienda().ficha(p.id) as never),
    "tienda.probar": async (_c: Conexion, p: ParamsDe<"tienda.probar">): Promise<ResultadoDe<"tienda.probar">> => this.deTienda(async () => (await this.tienda().probar(p.id, p.concedido ? { concedido: p.concedido } : {})) as never),
    "tienda.instalar": async (_c: Conexion, p: ParamsDe<"tienda.instalar">): Promise<ResultadoDe<"tienda.instalar">> => this.deTienda(async () => (await this.tienda().instalar(p.id, p.concedido ? { concedido: p.concedido, directa: true } : {})) as never),
    "tienda.desinstalar": (_c: Conexion, p: ParamsDe<"tienda.desinstalar">): ResultadoDe<"tienda.desinstalar"> => this.deTienda(() => this.tienda().desinstalar(p.id) as never),
    "crecer.pedir": async (_c: Conexion, p: ParamsDe<"crecer.pedir">): Promise<Posterior<ResultadoDe<"crecer.pedir">>> => {
      const lanzar = this.config.crecerSola;
      if (!lanzar) throw new ErrorProtocolo(CODIGOS.crecerNoDisponible, "este servidor no tiene «Esme crece sola» configurada");
      if (this.cerrando) throw new ErrorProtocolo(CODIGOS.servidorCerrando, "el servidor se está cerrando");
      if (this.crecerEnMarcha) throw new ErrorProtocolo(CODIGOS.crecerOcupado, "ya hay una petición de «Esme crece sola» en marcha");
      if (this.crecerEnMarcha) throw new ErrorProtocolo(CODIGOS.crecerOcupado, "ya hay una petición de «Esme crece sola» en marcha");
      const carpeta = path.resolve(p.carpeta);
      await this.comprobarCarpeta(carpeta);
      if (this.crecerEnMarcha) throw new ErrorProtocolo(CODIGOS.crecerOcupado, "ya hay una petición de «Esme crece sola» en marcha");
      const ctrl = new AbortController();
      const marca = { ctrl, promesa: Promise.resolve() };
      this.crecerEnMarcha = marca; // se aparta el sitio ya: dos peticiones seguidas no se cuelan
      return new Posterior({ ok: true, sesion: "crecer" as const }, () => {
        marca.promesa = (async () => {
          try {
            const g = lanzar({ peticion: p.peticion, carpeta, ...(p.licencia ? { licencia: p.licencia } : {}), senal: ctrl.signal });
            for (let x = await g.next(); !x.done; x = await g.next()) this.emitir("crecer", x.value as unknown as EventoProtocolo);
          } catch (e) { this.registrar(`crecer.pedir falló: ${(e as Error).message}`); }
          finally { this.crecerEnMarcha = undefined; }
        })();
      });
    },
    "tienda.instalado": (): ResultadoDe<"tienda.instalado"> => ({ instalados: this.tienda().instalado() as never }),
    "sesion.volver": async (_c: Conexion, p: ParamsDe<"sesion.volver">): Promise<ResultadoDe<"sesion.volver">> => {
      const t = this.tareaExistente(p.sesion);
      if (t.corriendo) throw new ErrorProtocolo(CODIGOS.sesionEnMarcha, "la sesión tiene una tarea en marcha");
      const copia = await this.copias.abrir(t.id);
      if (!copia) throw new ErrorProtocolo(CODIGOS.sesionSinCopia, "la sesión ya no tiene copia pendiente");
      const sesion = this.abrirEscritura(t.id);
      try { await volverAPunto(sesion, copia, p.punto); }
      catch (e) {
        const msg = (e as Error).message;
        throw new ErrorProtocolo(/no es un punto|no guardó ficheros/.test(msg) ? CODIGOS.puntoDesconocido : CODIGOS.copiaFallo, msg, { detalle: msg });
      } finally { sesion.cerrar(); }
      return { ok: true };
    },

    "sesion.cancelar": async (_c: Conexion, p: ParamsDe<"sesion.cancelar">): Promise<ResultadoDe<"sesion.cancelar">> => {
      const t = this.tareaExistente(p.sesion);
      const estaba = t.corriendo;
      this.quitarDeCola(t, undefined, "la tarea se canceló antes de entregarlo");
      if (estaba) { t.corte = "cancelada"; t.ctrl?.abort(); }
      t.ctrlVerif?.abort();
      if (t.promesa) await Promise.race([t.promesa, new Promise((r) => setTimeout(r, 8000).unref())]);
      return { ok: true, estabaEnMarcha: estaba };
    },

    "copia.diferencia": async (_c: Conexion, p: ParamsDe<"copia.diferencia">): Promise<ResultadoDe<"copia.diferencia">> => {
      const copia = await this.copiaDe(p.sesion);
      const archivos = await copia.diferencias();
      const parche = await copia.parche();
      const max = p.maxParche ?? MAX_PARCHE_POR_DEFECTO;
      return { archivos: [...archivos], parche: parche.length > max ? parche.slice(0, max) : parche, truncado: parche.length > max };
    },

    "copia.avisos": async (_c: Conexion, p: ParamsDe<"copia.avisos">): Promise<ResultadoDe<"copia.avisos">> => ({ avisos: [...(await (await this.copiaDe(p.sesion)).avisos())] }),

    "copia.aplicar": async (_c: Conexion, p: ParamsDe<"copia.aplicar">): Promise<ResultadoDe<"copia.aplicar">> => {
      const t = this.tareaExistente(p.sesion);
      if (t.corriendo) throw new ErrorProtocolo(CODIGOS.sesionEnMarcha, "la sesión tiene una tarea en marcha");
      const copia = await this.copiaDe(p.sesion);
      try {
        const aplicados = await copia.aplicar();
        this.fijarEstado(t, "aplicada");
        await olvidarVerificacion(this.datos, t.id);
        return { aplicados: [...aplicados] };
      } catch (e) {
        const msg = (e as Error).message;
        throw new ErrorProtocolo(/^La carpeta real/.test(msg) ? CODIGOS.copiaCambio : CODIGOS.copiaFallo, msg, { detalle: msg });
      }
    },

    "copia.descartar": async (_c: Conexion, p: ParamsDe<"copia.descartar">): Promise<ResultadoDe<"copia.descartar">> => {
      const t = this.tareaExistente(p.sesion);
      if (t.corriendo) throw new ErrorProtocolo(CODIGOS.sesionEnMarcha, "la sesión tiene una tarea en marcha");
      await (await this.copiaDe(p.sesion)).descartar();
      this.fijarEstado(t, "descartada");
      await olvidarVerificacion(this.datos, t.id);
      return { ok: true };
    },

    "aprobacion.responder": (c: Conexion, p: ParamsDe<"aprobacion.responder">): ResultadoDe<"aprobacion.responder"> => {
      // Contestar aprobaciones es de quien lo declaró al saludar: un panel de solo lectura con la ficha no aprueba órdenes.
      if (!c.capacidades.has("aprobaciones")) throw new ErrorProtocolo(CODIGOS.capacidadFaltante, "esta conexión no declaró la capacidad `aprobaciones` al inicializar: no puede contestar aprobaciones", { capacidad: "aprobaciones" });
      const t = this.tareaExistente(p.sesion);
      const r = t.aprobaciones.responder(p.id, p.respuesta);
      if (r === "ok") return { ok: true };
      if (r === "no-ofrecida") throw new ErrorProtocolo(CODIGOS.respuestaNoOfrecida, "esa respuesta no está entre las posibles de esta aprobación", { id: p.id });
      if (r === "ya-contestada") throw new ErrorProtocolo(CODIGOS.aprobacionYaContestada, "la aprobación ya está contestada, venció o se canceló", { id: p.id });
      for (const otra of this.tareas.values()) {
        if (otra !== t && otra.aprobaciones.tiene(p.id)) throw new ErrorProtocolo(CODIGOS.aprobacionDeOtraSesion, "ese id de aprobación es de otra sesión", { id: p.id });
      }
      throw new ErrorProtocolo(CODIGOS.aprobacionDesconocida, "no hay ninguna aprobación con ese id", { id: p.id });
    },

    "verificar.ejecutar": async (_c: Conexion, p: ParamsDe<"verificar.ejecutar">): Promise<ResultadoDe<"verificar.ejecutar">> => {
      const t = this.tareaExistente(p.sesion);
      if (t.corriendo) throw new ErrorProtocolo(CODIGOS.sesionEnMarcha, "la sesión tiene una tarea en marcha: verifica cuando acabe");
      return { recibo: await this.verificar(t) };
    },

    "eventos.suscribir": (c: Conexion, p: ParamsDe<"eventos.suscribir">): ResultadoDe<"eventos.suscribir"> => {
      const unaSesion = p.sesion !== undefined;
      if (unaSesion === (p.todas === true)) throw new ErrorProtocolo(CODIGOS.parametrosInvalidos, "indica `sesion` o `todas: true` (una de las dos)");
      const cabeza: Record<string, number> = {};
      let reenviados = 0;
      const volcar = (id: string, desde: number | undefined): void => {
        const ev = this.almacen.de(id);
        const d = desde ?? ev.cabeza; // sin `desde`: solo lo nuevo
        if (d > ev.cabeza) throw new ErrorProtocolo(CODIGOS.desdeNoValido, `desde=${d} es mayor que el último evento (${ev.cabeza}) de la sesión ${id}`, { cabeza: ev.cabeza });
        for (const reg of ev.leerDesde(d)) { c.enviar(notificacion(id, reg)); reenviados++; }
        cabeza[id] = ev.cabeza;
      };
      // Todo lo que sigue es SÍNCRONO: entre reenviar lo perdido y registrar la suscripción no puede colarse ningún evento.
      if (unaSesion) {
        const id = p.sesion!;
        if (typeof p.desde === "object") throw new ErrorProtocolo(CODIGOS.parametrosInvalidos, "con `sesion`, `desde` es un número");
        if (!this.almacen.existe(id)) throw new ErrorProtocolo(CODIGOS.sesionNoExiste, `no hay sesión ${id}`);
        volcar(id, p.desde);
        c.sesiones.add(id);
      } else {
        if (typeof p.desde === "number") throw new ErrorProtocolo(CODIGOS.parametrosInvalidos, "con `todas`, `desde` es un objeto {sesion: número}");
        for (const id of this.almacen.ids()) volcar(id, p.desde?.[id] ?? p.desde?.["*"]);
        c.todas = true;
      }
      return { reenviados, cabeza };
    },

    "eventos.cancelar": (c: Conexion, p: ParamsDe<"eventos.cancelar">): ResultadoDe<"eventos.cancelar"> => {
      if (p.todas) { c.todas = false; c.sesiones.clear(); }
      if (p.sesion) c.sesiones.delete(p.sesion);
      return { ok: true };
    },
  } as const;

  // ---- Tareas -------------------------------------------------------------------------------------------------------
  private activas(): number { let n = 0; for (const t of this.tareas.values()) if (t.corriendo) n++; return n; }
  private permitirTarea(): void {
    if (this.cerrando) throw new ErrorProtocolo(CODIGOS.servidorCerrando, "el servidor se está cerrando");
    const n = this.activas() + this.reservadas;
    if (n >= this.limites.maxTareas) throw new ErrorProtocolo(CODIGOS.demasiadasTareas, `ya hay ${n} tareas en marcha (máximo ${this.limites.maxTareas})`);
  }
  /** Aparta una plaza de tarea de forma SÍNCRONA (o lanza `demasiadasTareas`). Devuelve quien la suelta (idempotente). */
  private reservar(): () => void {
    this.permitirTarea();
    this.reservadas++;
    let suelta = false;
    return () => { if (!suelta) { suelta = true; this.reservadas--; } };
  }

  /** La carpeta de una tarea no puede ser la carpeta de datos, estar dentro de ella ni contenerla: si no, la copia se llevaría la ficha, las sesiones y las demás copias. */
  private async comprobarCarpeta(carpeta: string): Promise<void> {
    const real = await realpath(carpeta).catch(() => carpeta);
    const dentro = (fuera: string, x: string) => { const r = path.relative(fuera, x); return r === "" || (r !== ".." && !r.startsWith(`..${path.sep}`) && !path.isAbsolute(r)); };
    if (dentro(this.datosReal, real) || dentro(real, this.datosReal)) {
      throw new ErrorProtocolo(CODIGOS.carpetaNoValida, "la carpeta es la carpeta de datos del servidor, está dentro de ella o la contiene: la copia se llevaría la ficha y las demás sesiones");
    }
  }

  private nuevaTarea(id: string, opciones: OpcionesTarea): Tarea {
    const t: Tarea = { id, estado: "creando", opciones, corriendo: false, ctrl: undefined, corte: undefined, promesa: undefined, aprobaciones: new Aprobaciones(), verificando: undefined, ctrlVerif: undefined, cola: [], turno: 0, lanzamiento: 0 };
    this.tareas.set(id, t);
    return t;
  }

  private tareaSiExiste(id: string): Tarea | undefined {
    const t = this.tareas.get(id);
    if (t) return t;
    if (!this.almacen.existe(id)) return undefined;
    return this.cargarTarea(id);
  }
  private cargarTarea(id: string): Tarea {
    const t = this.tareas.get(id);
    if (t) return t;
    const g = this.almacen.de(id).leerEstado();
    const n = this.nuevaTarea(id, g?.opciones ?? { modo: MODO_POR_DEFECTO, red: false, modelo: this.config.modeloPorDefecto ?? "", verificar: true });
    n.estado = g?.estado ?? "cerrada";
    return n;
  }
  private tareaExistente(id: string): Tarea {
    const t = this.tareaSiExiste(id);
    if (!t) throw new ErrorProtocolo(CODIGOS.sesionNoExiste, `no hay sesión ${id}`);
    return t;
  }

  private abrirLectura(id: string): SesionEnDisco {
    try { return SesionEnDisco.abrir(this.dirSesiones, id); }
    catch (e) { throw new ErrorProtocolo(CODIGOS.sesionNoExiste, `no hay sesión ${id}`, { detalle: (e as Error).message }); }
  }
  private abrirEscritura(id: string): SesionEnDisco {
    try { return SesionEnDisco.abrir(this.dirSesiones, id, { cerrojo: true }); }
    catch (e) {
      if (e instanceof CerrojoOcupado) throw new ErrorProtocolo(CODIGOS.sesionOcupada, e.message, { pid: e.dueno?.pid });
      throw new ErrorProtocolo(CODIGOS.sesionNoExiste, `no hay sesión ${id}`, { detalle: (e as Error).message });
    }
  }
  private async copiaDe(id: string): Promise<CopiaAislada> {
    const c = await this.copias.abrir(id);
    if (!c) throw new ErrorProtocolo(CODIGOS.sesionSinCopia, "la sesión ya no tiene copia pendiente (se aplicó o se descartó)");
    return c;
  }

  // ---- Eventos ------------------------------------------------------------------------------------------------------
  /** Guarda el evento en disco y, solo entonces, lo manda a quien mira esa sesión. */
  private emitir(id: string, evento: EventoProtocolo): void {
    const reg = this.almacen.de(id).agregar(evento);
    const texto = notificacion(id, reg);
    for (const c of this.conexiones) if (c.mira(id)) c.enviar(texto);
  }

  private fijarEstado(t: Tarea, estado: EstadoTarea, motivo?: string, extra: { turno?: number; modelo?: string } = {}): void {
    t.estado = estado;
    this.almacen.de(t.id).guardarEstado({ estado, en: Date.now(), opciones: t.opciones });
    this.emitir(t.id, { tipo: "tarea.estado", sesion: t.id, en: Date.now(), estado, ...(motivo ? { motivo } : {}), ...extra });
  }

  /** Con `modelo: "auto"`: el peldaño de la escalera en que va la tarea. */
  private modeloEfectivo(t: Pick<Tarea, "opciones">): string {
    const e = this.config.escalera;
    if (t.opciones.modelo !== "auto" || !e || e.length === 0) return t.opciones.modelo;
    return e[Math.min(t.opciones.peldano ?? 0, e.length - 1)]!;
  }

  // ---- Rumbo (lo que la persona dice con la tarea en marcha) ---------------------------------------------------------
  private quitarDeCola(t: Tarea, id: string | undefined, motivo: string): string[] {
    const quita = t.cola.filter((x) => id === undefined || x.id === id).map((x) => x.id);
    if (quita.length === 0) return [];
    t.cola = t.cola.filter((x) => !quita.includes(x.id));
    this.emitir(t.id, { tipo: "rumbo.quitado", sesion: t.id, en: Date.now(), ids: quita, motivo });
    return quita;
  }
  private colaRumbo(t: Tarea): ColaRumbo {
    return { tomar: () => { const r = t.cola.filter((x) => x.modo === "dirigir"); t.cola = t.cola.filter((x) => x.modo !== "dirigir"); return r.map((x) => ({ id: x.id, texto: x.texto })); } };
  }

  // ---- Lo que el servidor sabe de una sesión por su registro de eventos ------------------------------------------------
  private leerRegistros(id: string) { try { return this.almacen.de(id).leerDesde(0); } catch { return []; } }
  private resumenLog(id: string): { recibo: ReciboVerificacion | undefined; coste: number } {
    let recibo: ReciboVerificacion | undefined;
    let coste = 0;
    for (const r of this.leerRegistros(id)) {
      const e = r.evento;
      if (e.tipo === "verificacion.recibo") recibo = e.recibo as ReciboVerificacion;
      else if (e.tipo === "coste.turno") coste += e.coste.total;
    }
    return { recibo, coste };
  }
  /** Por modelo: en cuántas sesiones trabajó, qué dijeron los recibos de verificación y cuánto costó. Todo sale de los eventos en disco. */
  private estadisticas(): Map<string, { tareas: number; comprobadas: number; noPasaron: number; coste: number }> {
    const r = new Map<string, { tareas: number; comprobadas: number; noPasaron: number; coste: number }>();
    const de = (m: string) => { let x = r.get(m); if (!x) { x = { tareas: 0, comprobadas: 0, noPasaron: 0, coste: 0 }; r.set(m, x); } return x; };
    for (const id of this.almacen.ids()) {
      let modelo: string | undefined;
      const contados = new Set<string>();
      for (const reg of this.leerRegistros(id)) {
        const e = reg.evento;
        if (e.tipo === "tarea.estado" && e.estado === "en-marcha" && e.modelo) { modelo = e.modelo; if (!contados.has(modelo)) { contados.add(modelo); de(modelo).tareas++; } }
        else if (e.tipo === "coste.turno" && modelo) de(modelo).coste += e.coste.total;
        else if (e.tipo === "verificacion.recibo" && modelo) { if (e.recibo.veredicto === "comprobado") de(modelo).comprobadas++; else if (e.recibo.veredicto === "no-paso") de(modelo).noPasaron++; }
      }
    }
    return r;
  }

  // ---- Compactación ----------------------------------------------------------------------------------------------------
  private async compactarSesion(t: Tarea, sesion: SesionEnDisco, o: { instrucciones?: string; hasta?: string; auto: boolean }): Promise<ResultadoDe<"sesion.compactar">> {
    const rama = sesion.rama();
    const hasta = o.hasta ?? sesion.hoja();
    if (!hasta || !rama.some((e) => e.id === hasta)) throw new ErrorProtocolo(CODIGOS.parametrosInvalidos, "`hasta` no es una entrada de la rama de la sesión");
    const resumido = mensajesParaModelo(sesion, hasta);
    if (resumido.length === 0) throw new ErrorProtocolo(CODIGOS.compactacionFallo, "no hay nada que resumir", { detalle: "vacía" });
    const cola = rama.slice(rama.findIndex((e) => e.id === hasta) + 1).flatMap((e) => (e.tipo === "mensaje" ? [e.mensaje] : []));
    const r = await this.config.fabrica.resumir!({ modelo: this.modeloEfectivo(t), mensajes: resumido, instruccion: instruccionResumen(o.instrucciones), senal: new AbortController().signal })
      .catch((e: unknown) => { throw new ErrorProtocolo(CODIGOS.compactacionFallo, `el modelo falló al resumir: ${(e as Error).message}`, { detalle: (e as Error).message }); });
    if (r.error || r.resumen === "") throw new ErrorProtocolo(CODIGOS.compactacionFallo, `el modelo no devolvió un resumen${r.error ? `: ${r.error}` : ""}`, { detalle: r.error ?? "resumen vacío" });
    const memoria = comprobarMemoria(r.resumen, textoDeMensajes(cola), hechosClave(resumido));
    const entrada = sesion.compactar(r.resumen, hasta);
    const leidas = r.uso.entrada + r.uso.cacheLeida + r.uso.cacheEscrita;
    const antes = leidas > 0 ? { fichas: leidas, fuente: "proveedor" } : { fichas: estimarFichas(textoDeMensajes(resumido)), fuente: "estimada" };
    const despues = r.uso.salida > 0
      ? { fichas: r.uso.salida + estimarFichas(textoDeMensajes(cola)), fuente: cola.length > 0 ? "proveedor (resumen) + estimada (cola)" : "proveedor" }
      : { fichas: estimarFichas(r.resumen) + estimarFichas(textoDeMensajes(cola)), fuente: "estimada" };
    this.emitir(t.id, { tipo: "sesion.compactada", sesion: t.id, en: Date.now(), auto: o.auto, hasta, entrada: entrada.id, antes, despues, coste: r.coste, uso: r.uso, memoria });
    return { entrada: entrada.id, hasta, resumen: r.resumen, antes, despues, coste: r.coste, uso: r.uso, memoria };
  }

  private lanzar(t: Tarea, texto: string, sesion: SesionEnDisco): void {
    const mio = ++t.lanzamiento;
    t.ctrl = new AbortController();
    t.corte = undefined;
    t.promesa = (async () => {
      const bien = await this.correrTurnos(t, texto, sesion);
      t.corriendo = false;
      if (bien && !this.cerrando && t.opciones.verificar) await this.verificarYArreglar(t, mio);
    })()
      .catch((e: unknown) => this.registrar(`tarea ${t.id}: ${(e as Error).message}`))
      // Solo limpia si sigue siendo el último lanzamiento: mientras se comprobaba, la persona pudo empezar otro turno.
      .finally(() => { if (t.lanzamiento === mio) { t.corriendo = false; t.ctrl = undefined; } });
  }

  /** Los turnos de un lanzamiento: el pedido y los que la persona dejó «para después». Devuelve si el último acabó bien. */
  private async correrTurnos(t: Tarea, texto: string, sesion: SesionEnDisco): Promise<boolean> {
    let siguiente: { texto: string; sesion: SesionEnDisco } | undefined = { texto, sesion };
    let bien = false;
    while (siguiente) {
      t.turno++;
      bien = await this.correrTurno(t, siguiente.texto, siguiente.sesion);
      siguiente = undefined;
      // Un rumbo «para después» empieza un turno nuevo cuando acaba bien el actual.
      const i = bien && !this.cerrando ? t.cola.findIndex((x) => x.modo === "despues") : -1;
      if (i >= 0) {
        const x = t.cola[i]!;
        try { siguiente = { texto: x.texto, sesion: this.abrirEscritura(t.id) }; t.cola.splice(i, 1); this.emitir(t.id, { tipo: "rumbo.quitado", sesion: t.id, en: Date.now(), ids: [x.id], motivo: "entregado: empieza un turno nuevo" }); }
        catch (e) { this.registrar(`seguimiento de ${t.id}: ${(e as Error).message}`); }
      }
    }
    this.quitarDeCola(t, undefined, "la tarea acabó antes de entregarlo");
    return bien;
  }

  /**
   * El bucle cerrado. Comprueba; si no pasa, se lo devuelve a la IA con el fallo delante y vuelve a comprobar, hasta que pasa,
   * se acaban los intentos (`arreglos`) o deja de avanzar (el mismo fallo dos veces con la misma IA). La persona no interviene:
   * solo ve `arreglo.intento` y, al final, `arreglo.fin`. Si pasó a la primera o no hay intentos, no se emite nada de «arreglo».
   */
  private async verificarYArreglar(t: Tarea, mio: number): Promise<void> {
    const max = t.opciones.arreglos ?? 0;
    let intento = 0;
    let previa: string | undefined;
    const acabar = (resultado: "comprobado" | "comprobado-con-aviso" | "atascado" | "sin-comprobar" | "interrumpido", motivo: string): void => {
      if (intento > 0) this.emitir(t.id, { tipo: "arreglo.fin", sesion: t.id, en: Date.now(), resultado, intentos: intento, motivo });
    };
    for (;;) {
      let recibo: ReciboVerificacion;
      try { recibo = await this.verificar(t); }
      catch (e) { this.registrar(`verificación de ${t.id}: ${(e as Error).message}`); return acabar("sin-comprobar", `la verificación falló: ${(e as Error).message}`); }
      if (recibo.veredicto === "comprobado") {
        // Pasó, pero si por el camino tocó las pruebas o la configuración, no se da por bueno sin que alguien lo mire.
        return recibo.avisos.length > 0 ? acabar("comprobado-con-aviso", recibo.avisos.join(" ")) : acabar("comprobado", recibo.resumen);
      }
      if (recibo.veredicto === "sin-comprobar") return acabar("sin-comprobar", recibo.resumen);
      if (max === 0) return;
      if (intento >= max) return acabar("atascado", `sigue sin pasar tras ${intento} ${intento === 1 ? "intento" : "intentos"} de arreglo: ${recibo.resumen}`);
      const modelo = this.modeloEfectivo(t); // si hay escalera, `verificar` ya subió un peldaño: otra IA merece su intento
      const huella = `${modelo}\u0002${huellaDeFallo(recibo)}`;
      if (huella === previa) return acabar("atascado", `el mismo fallo dos veces seguidas con la misma IA: no avanza. ${recibo.resumen}`);
      previa = huella;
      if (this.cerrando || t.corte || t.corriendo || t.lanzamiento !== mio) return acabar("interrumpido", "la tarea se cortó o la persona siguió por su cuenta");
      t.corriendo = true; // sin esperas entre mirar y marcar: nadie más arranca un turno
      let sesion: SesionEnDisco;
      try { sesion = this.abrirEscritura(t.id); }
      catch (e) { t.corriendo = false; return acabar("interrumpido", `no se pudo abrir la sesión para arreglar: ${(e as Error).message}`); }
      intento++;
      this.emitir(t.id, { tipo: "arreglo.intento", sesion: t.id, en: Date.now(), intento, de: max, fallan: fallidas(recibo).map((c) => c.nombre), modelo });
      const bien = await this.correrTurnos(t, textoDeArreglo(recibo, intento, max), sesion);
      t.corriendo = false;
      if (!bien || this.cerrando) return acabar("interrumpido", "el intento de arreglo se cortó, se canceló o dio error");
    }
  }

  /** Un turno. Devuelve `true` si acabó bien (ni cortada ni cancelada ni con error). */
  private async correrTurno(t: Tarea, texto: string, sesion: SesionEnDisco): Promise<boolean> {
    const senal = t.ctrl!.signal;
    let copia: CopiaAislada | undefined;
    let error: string | undefined;
    let cancelado = false;
    try {
      copia = await this.copiaDe(t.id);
      const modelo = this.modeloEfectivo(t);
      this.fijarEstado(t, "en-marcha", undefined, { turno: t.turno, modelo });
      repararHerramientasSinResultado(sesion);
      const umbral = this.config.compactarDesdeFichas;
      if (umbral && this.config.fabrica.resumir && estimarFichas(textoDeMensajes(mensajesParaModelo(sesion))) > umbral) {
        await this.compactarSesion(t, sesion, { auto: true }).catch((e: unknown) => this.registrar(`compactación automática de ${t.id}: ${(e as Error).message}`));
      }
      const ejecutor = crearEjecutorOrden({ aislamiento: this.aislamiento, secretos: this.secretos, soloLectura: await copia.rutasGit(), home: this.config.home, entorno: this.config.entorno });
      const herramientas = crearHerramientasPi(copia.ruta, { ejecutor, secretos: this.secretos, home: this.config.home });
      const politica = crearPoliticaReal({ modo: t.opciones.modo as never, aislamiento: this.aislamiento, sesion, secretos: this.secretos, red: t.opciones.red, home: this.config.home });
      const plan = t.opciones.verificar ? await leerPlan(this.datos, t.id) : undefined;
      const flujo = await this.config.fabrica.crear({
        modelo, tarea: texto, sesion, carpeta: copia.ruta, politica, aprobador: t.aprobaciones,
        plazoAprobacionMs: this.limites.plazoAprobacionMs, herramientas, senal, rumbo: this.colaRumbo(t),
        sistema: sistemaDeTrabajo({ ...(plan ? { plan } : {}) }),
        ...(t.opciones.razonamiento ? { razonamiento: t.opciones.razonamiento } : {}),
      });
      for (let x = await flujo.next(); !x.done; x = await flujo.next()) {
        const ev = x.value as Evento;
        if (ev.tipo === "aprobacion-pedida") t.aprobaciones.ofrecer(ev.id, ev.respuestasPosibles); // antes de que nadie lo vea
        if (ev.tipo === "recibo" && ev.recibo.resultado === "cancelado") cancelado = true;
        // Un turno que acabó en error del proveedor NO es un turno terminado: no se comprueba ni se manda a arreglar.
        if (ev.tipo === "recibo" && ev.recibo.resultado === "error") error = ev.recibo.error ?? "la IA no terminó";
        this.emitir(t.id, ev as EventoProtocolo);
      }
    } catch (e) {
      error = (e as Error).message;
    } finally {
      t.aprobaciones.denegarTodas("fin del turno");
      if (copia && t.corte !== "cortada" && !error) { try { await guardarPunto(sesion, copia, "fin-tarea"); } catch (e) { this.registrar(`punto de fin de ${t.id}: ${(e as Error).message}`); } }
      sesion.cerrar();
    }
    const motivoCorte = t.corte;
    try {
      if (motivoCorte === "cortada") this.fijarEstado(t, "cortada", "el servidor se cerró con la tarea en marcha");
      else if (motivoCorte === "cancelada" || cancelado) this.fijarEstado(t, "cancelada", "cancelada por el cliente");
      else if (error) this.fijarEstado(t, "error", motivoDeError(error));
      else this.fijarEstado(t, "terminada");
    } catch (e) { this.registrar(`estado final de ${t.id}: ${(e as Error).message}`); }
    return !motivoCorte && !cancelado && !error;
  }

  private verificar(t: Tarea): Promise<ReciboVerificacion> {
    if (t.verificando) return t.verificando;
    const ctrl = new AbortController();
    t.ctrlVerif = ctrl;
    const p = (async () => {
      const copia = await this.copiaDe(t.id);
      const recibo = await ejecutarVerificacion({
        id: t.id, datos: this.datos, copia, aislamiento: this.aislamiento, home: this.config.home, secretos: this.secretos, entorno: this.config.entorno,
        senal: ctrl.signal, plazoMs: this.config.plazoComprobacionMs, topeSalida: this.config.topeSalidaComprobacion,
      }).catch((e: unknown): ReciboVerificacion => ({
        veredicto: "sin-comprobar", resumen: `sin comprobar: la verificación falló (${(e as Error).message})`, comprobaciones: [], avisos: [], ignoradas: [],
        dependencias: { montadas: [], omitidas: [] }, origenPlan: "ninguno", en: Date.now(),
      }));
      this.emitir(t.id, { tipo: "verificacion.recibo", sesion: t.id, en: Date.now(), recibo });
      // La escalera: empieza barato y sube un peldaño si el recibo falla (no es un selector ciego: lo decide la comprobación).
      const e = this.config.escalera;
      if (recibo.veredicto === "no-paso" && t.opciones.modelo === "auto" && e && (t.opciones.peldano ?? 0) < e.length - 1) {
        t.opciones = { ...t.opciones, peldano: (t.opciones.peldano ?? 0) + 1 };
        this.almacen.de(t.id).guardarEstado({ estado: t.estado, en: Date.now(), opciones: t.opciones });
        this.emitir(t.id, { tipo: "sesion.configurada", sesion: t.id, en: Date.now(), modelo: this.modeloEfectivo(t), motivo: "el recibo de verificación no pasó: sube un peldaño de la escalera" });
      }
      return recibo;
    })().finally(() => { t.verificando = undefined; t.ctrlVerif = undefined; });
    t.verificando = p;
    return p;
  }

  /** ¿Se contestó la verificación de esta sesión? (para pruebas y diagnóstico) */
  async planDe(id: string) { return leerPlan(this.datos, id); }

  // ---- Cierre -------------------------------------------------------------------------------------------------------
  /** Cierra: no acepta más, corta las tareas (quedan «cortada»), mata sus procesos y suelta cerrojos. Idempotente. */
  cerrar(): Promise<void> {
    this.cerrado ??= this.hacerCierre();
    return this.cerrado;
  }
  private async hacerCierre(): Promise<void> {
    this.cerrando = true;
    this.crecerEnMarcha?.ctrl.abort();
    for (const f of this.cierres.splice(0)) { try { await f(); } catch (e) { this.registrar(`al cerrar: ${(e as Error).message}`); } }
    const esperas: Promise<unknown>[] = [];
    for (const t of this.tareas.values()) {
      if (t.corriendo) t.corte = "cortada";
      t.ctrl?.abort();
      t.ctrlVerif?.abort();
      if (t.promesa) esperas.push(t.promesa);
      if (t.verificando) esperas.push(t.verificando.catch(() => undefined));
    }
    await Promise.race([Promise.allSettled(esperas), new Promise((r) => setTimeout(r, this.config.plazoCierreMs ?? 15_000).unref())]);
    for (const c of this.conexiones) { c.cerrada = true; try { c.medio.cerrar(1001, "servidor cerrándose"); } catch { /* ya cerrada */ } }
    this.conexiones.clear();
    this.cerrojoDatos?.liberar();
  }
}

const notificacion = (sesion: string, reg: RegistroEvento): string =>
  JSON.stringify({ jsonrpc: "2.0", method: "evento", params: { sesion, seq: reg.seq, evento: reg.evento } });

function readFileSyncSeguro(ruta: string): string | undefined {
  try { return readFileSync(ruta, "utf8"); } catch { return undefined; }
}

/** Tras un corte, la última respuesta del modelo puede haber pedido herramientas que nunca devolvieron resultado: se cierran con un error. */
export function repararHerramientasSinResultado(sesion: SesionPersistente): number {
  let abiertas = new Map<string, string>();
  for (const e of sesion.rama()) {
    if (e.tipo !== "mensaje") continue;
    if (e.mensaje.rol === "asistente") abiertas = new Map(e.mensaje.llamadas.map((l) => [l.id, l.herramienta]));
    else if (e.mensaje.rol === "herramienta") abiertas.delete(e.mensaje.idLlamada);
  }
  for (const [idLlamada, herramienta] of abiertas) {
    sesion.anadir({ tipo: "mensaje", mensaje: { rol: "herramienta", idLlamada, herramienta, texto: "interrumpida: la tarea se cortó antes de que esta herramienta devolviera un resultado", error: true } });
  }
  return abiertas.size;
}

