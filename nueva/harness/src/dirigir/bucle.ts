// «Dirigir»: el flujo entero. La persona da un objetivo sobre una carpeta y Esme:
//   1. entiende el proyecto (cómo se prueba) y comprueba que sus pruebas pasan en una copia limpia;
//   2. elige la IA con una regla escrita y deja escritos el motivo y las alternativas descartadas;
//   3. encarga el trabajo en una copia aislada, con el bucle de arreglo del motor;
//   4. comprueba CON FUERZA: pruebas en una copia limpia, fuerza del verde en cada archivo, lector independiente, nada fuera de la copia;
//   5. si el verde es flojo, pide refuerzo pasando las roturas que nadie atrapó, y mide otra vez;
//   6. entrega el recibo completo (JSON con huella y página) y lo que la persona puede decidir. NO aplica nada.
// Todo lo que toca disco ajeno corre en copias; la carpeta real solo se lee (su huella se compara antes y después).
import { createHash, randomBytes } from "node:crypto";
import { lstat, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { AislamientoBwrap, SECRETOS_POR_DEFECTO } from "../aislamiento/index.js";
import { aprobadorSinTerminal } from "../cli/aprobador-terminal.js";
import { atenderAprobaciones } from "../cliente/index.js";
import { CODIGOS, ErrorProtocolo } from "../protocolo/codigos.js";
import type { EventoRecibido } from "../cliente/index.js";
import { crearCreadorCopias } from "../copias/index.js";
import { crearPuntoGit, reciboASuperficieA2UI, type PuntoGit } from "../ensayo/index.js";
import { ClienteMente, LibroEmpiricoModelos, esUrlLoopbackValida, inyectarEnSistema } from "../memoria/index.js";
import { huellaIntegridad, separarMarcasDelMotor, type HuellaIntegridad } from "./integridad.js";
import { SEMILLA_POR_DEFECTO, TOPE_POR_DEFECTO, compararMedidas, elegirReservadas, generarRoturas, medirFuerza, type MedidaFuerza, type RangoLineas, type Rotura } from "../fuerza/index.js";
import { NOMBRE_SERVIDOR, VERSION_SERVIDOR } from "../protocolo/esquemas.js";
import type { ConfigServidor, FabricaTurnos } from "../servidor/index.js";
import { ejecutarVerificacion, guardarPlan, olvidarVerificacion, type ReciboVerificacion } from "../verificacion/index.js";
import {
  capturarManifiestoGuardian,
  evaluarGuardianCambio,
  extraerConteoPruebasDeRecibo,
  type ConteoPruebasCorredor,
  type ManifiestoGuardian,
  type SelloGuardian,
} from "../verificacion/guardian-inmutable.js";
import { esArchivoDePrueba, revisarRefuerzo, type Violacion } from "./guardas.js";
import { crearLlamadorPorFabrica, leerCambio, type Llamador, type LecturaHecha } from "./lector.js";
import { kDeN, porcentaje } from "./formato.js";
import { encargoCambiar, encargoReforzar, pedirRefuerzo, rechazoDeRefuerzo, respuestaAObjeciones, type ObjecionAnterior } from "./mensajes.js";
import { archivoRecibo, fueraDeMuestraRecibo, medicionRecibo } from "./construir.js";
import { construirDecisiones } from "./decisiones.js";
import { leerExcluidas } from "./excluidas.js";
import { resumenEnLlano } from "./resumen.js";
import { archivosPocoFiables, estadisticasDeParche, fuerzaAjustada, leerCambios, limiteDeEquivalentes, prepararCarpetaConCambio, rangosDeParche, restaurarDeLaReal, type Diferencia, type FuerzaAjustada } from "./medicion.js";
import { CONTRASTE_TABLA_PRECIOS, FECHA_TABLA_PRECIOS, FUENTE_TABLA_PRECIOS, NOTA_CONTRASTE_PRECIOS, costeALista } from "./precios.js";
import { VERSION_RECIBO, sellarRecibo, type FuerzaRecibo, type IntentoRecibo, type ReciboDirigir, type ReciboSinHuella } from "./recibo.js";
import { abrirMotor, type Motor } from "./motor.js";
import { analizarEpisodio, SeguidorDeTarea, type Episodio, type RegistroEvento, type RolTurno, type TurnoAnalizado } from "./registro.js";
import { repartirIA, repartirLector, type OpcionIA, type Reparto } from "./reparto.js";
import { EtiquetasEstables, parsearEquivalentes, parsearRespuestasALector } from "./respuestas.js";
import { INTENTOS_POR_DEFECTO, LISTON_DIRIGIR, casaDe, esSinDato, sinDato, sumarUso, USO_VACIO, type ClaseObjetivo, type Dato, type Uso } from "./tipos.js";
import { REGLA_VEREDICTO, decidirVeredicto } from "./veredicto.js";
import { paginaDelRecibo } from "./html.js";
import { verificarCitasObjeciones } from "./citas.js";
import { reciboAInToto, reciboASarif } from "./estandares.js";

export class ErrorDirigir extends Error {
  constructor(mensaje: string, readonly codigo: "uso" | "sin-ia" | "base-no-pasa" | "ya-llega" | "sin-archivos" | "sin-copia" | "cancelado") { super(mensaje); this.name = "ErrorDirigir"; }
}

export type ConfigMenteDirigir = {
  /** URL HTTP loopback de `daimon serve` (p. ej. `http://127.0.0.1:8765`). */
  readonly url?: string;
  /** Token Bearer del servidor HTTP de `daimon`. */
  readonly token?: string;
  /** Carpeta de la mente para autodescubrir `.servidor.json` (modo `auto`: HTTP caliente con fallback limpio a stdio MCP). */
  readonly homeMente?: string;
  /** Comando MCP (`daimon` o intérprete Python) si se usa stdio MCP en lugar de HTTP. */
  readonly comandoMcp?: string;
  readonly argsMcp?: readonly string[];
  readonly homeMcp?: string;
  readonly envMcp?: Readonly<Record<string, string | undefined>>;
  readonly timeoutMs?: number;
  readonly maxFichas?: number;
  readonly maxChars?: number;
  readonly fetchImpl?: typeof fetch;
};

export type OpcionesDirigir = {
  readonly carpeta: string;
  readonly objetivo: string;
  readonly clase: ClaseObjetivo;
  /** Archivos fuente que nombra el objetivo (relativos a la carpeta). */
  readonly archivos?: readonly string[];
  readonly liston?: number;
  /** Rondas de refuerzo por IA (3 por defecto). */
  readonly intentos?: number;
  /** `auto` (por defecto) o el id de una IA. */
  readonly modelo?: string;
  readonly datos: string;
  /** Si el usuario puso `--datos`, las órdenes del recibo lo llevan. */
  readonly datosExplicitos?: boolean;
  readonly salida?: string;
  readonly fabrica: FabricaTurnos;
  /** Una pregunta a un modelo (para el lector). Por defecto, por la fábrica. */
  readonly llamador?: Llamador;
  readonly hayClaveOpenRouter?: boolean;
  /** Dónde van las copias y las cachés pesadas (por defecto, `ESME_DIRIGIR_TMP` o una carpeta del temporal del sistema). */
  readonly raizTemporal?: string;
  /** Las pocas líneas en llano de lo que va pasando. */
  readonly alProgreso?: (linea: string) => void;
  readonly senal?: AbortSignal;
  /** Cuántas veces se le devuelve a la IA una comprobación que no pasa (arreglo del motor). */
  readonly arreglos?: number;
  readonly plazoEpisodioMs?: number;
  readonly tope?: number;
  readonly semilla?: number;
  readonly paralelo?: number;
  readonly plazoPruebaMs?: number;
  /** Medir SIN el aislamiento del sistema (con HOME vacío y el entorno en lista blanca de todos modos). Solo para proyectos cuyas pruebas prueban un aislamiento o lanzan procesos y no caben dentro de uno; el recibo lo dice. */
  readonly medirSinAislar?: boolean;
  /** Medir con el HOME REAL de la persona en vez de uno vacío. Solo para proyectos cuyas pruebas dependen de su HOME; el código roto a propósito podría entonces leer o escribir en él, y el recibo lo dice. */
  readonly medirConHogarReal?: boolean;
  /** Con qué orden de pruebas se mide la fuerza del verde (por defecto, las pruebas relacionadas con cada archivo). Acota lo que se mide: lo que
   *  esas pruebas no ejercitan cuenta como roturas vivas, así que puede quedarse corta, nunca pasarse. */
  readonly ordenFuerza?: string;
  /** Rondas del lector (2: lee, la autora contesta, vuelve a leer). */
  readonly rondasLector?: number;
  /** Si no llega tras las rondas, subir a la siguiente IA de la escalera (por defecto, solo con `auto`). */
  readonly subir?: boolean;
  readonly configMotor?: Partial<ConfigServidor>;
  /** Seguir una sesión que ya tiene copia (la suborden «reforzar»). */
  readonly continuar?: { readonly sesion: string; readonly anterior: ReciboDirigir };
  /** IAs que ya lo intentaron (la suborden «otra»). */
  readonly yaProbadas?: readonly { readonly id: string; readonly porque: string }[];
  readonly anterior?: string;
  /** Un motor ya abierto (para las pruebas y las subórdenes). */
  readonly motor?: Motor;
  /** Conexión opcional a Mente Viva (`daimon`); si no responde, degrada en silencio sin fallar. */
  readonly mente?: ClienteMente | ConfigMenteDirigir | false;
  /** Libro empírico opcional (por defecto `<datos>/libro-empirico.jsonl`); `false` lo desactiva. */
  readonly libroEmpirico?: LibroEmpiricoModelos | false;
  /** En `clase === "cambiar"`, autoriza explícitamente modificar/reducir pruebas base existentes (deja aviso explícito; nunca autoriza alterar configs del corredor). */
  readonly permitirCambiarPruebasBase?: boolean;
};

export type ResultadoDirigir = {
  readonly recibo: ReciboDirigir;
  readonly carpetaSalida: string;
  readonly rutas: {
    readonly json: string;
    readonly html: string;
    readonly diff: string;
    readonly sarif: string;
    readonly intoto: string;
    readonly a2ui: string;
  };
  /** Puntos de control instantáneos creados en git (`refs/esme/puntos/...`) durante esta corrida. */
  readonly puntosGit?: readonly PuntoGit[];
  /** `true` si se obtuvo e inyectó un bloque `<memoria_esme>` desde Mente Viva. */
  readonly memoriaInyectada?: boolean;
  /** Sello HMAC-SHA256 del guardián inmutable de exámenes (en `clase === "cambiar"`). */
  readonly selloGuardian?: SelloGuardian;
  /** Avisos explícitos emitidos por el guardián inmutable (p. ej. si se usó `permitirCambiarPruebasBase: true`). */
  readonly advertenciasGuardian?: readonly string[];
};

const DEFECTO_PLAZO_EPISODIO = 25 * 60_000;
const EXT_MEDIBLE = /\.(?:[cm]?[jt]sx?)$/;
const norm = (p: string) => p.split(path.sep).join("/");
const hex = (n = 3) => randomBytes(n).toString("hex");
const cortar = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

type Evaluacion =
  | { readonly parar: string; readonly detalle?: string }
  | { readonly rechazado: { readonly violaciones: readonly Violacion[]; readonly restauradas: readonly string[] } }
  | { readonly medida: MedidaFuerza | undefined; readonly sinMedida?: string };

class Corrida {
  readonly t0 = Date.now();
  readonly id = `dir-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${hex(3)}`;
  readonly carpeta: string;
  readonly liston: number;
  readonly intentosMax: number;
  readonly raiz: string;
  readonly carpetaSalida: string;
  readonly etiquetas = new EtiquetasEstables();
  private readonly decir: (l: string) => void;
  private readonly copias: ReturnType<typeof crearCreadorCopias>;

  // lo que se va sabiendo
  private motor!: Motor;
  private motorPropio = false;
  private opciones: readonly OpcionIA[] = [];
  private reparto!: Reparto;
  private modeloActual = "";
  private readonly subidas: { de: string; a: string; porque: string }[] = [];
  private sesion = "";
  private rutaCopia = "";
  private comprobacionesPrevistas: readonly { nombre: string; orden: string }[] = [];
  private origenPlan = "ninguno";
  private it?: AsyncIterableIterator<EventoRecibido>;
  private pend?: Promise<IteratorResult<EventoRecibido>>;
  private readonly registros: RegistroEvento[] = [];
  private desde = 0;
  private readonly intentos: IntentoRecibo[] = [];
  private readonly episodios: Episodio[] = [];
  private ultimaVerificacion: ReciboVerificacion | undefined;
  private ultimoFin: { motivo: string; detalle?: string } | undefined;
  private sucio = false;
  private pararAprobaciones: (() => void) | undefined;
  private readonly guardas: ReciboDirigir["comprobacion"]["guardas"] = [];
  private readonly mediciones: FuerzaRecibo["mediciones"] = [];
  private readonly equivalentesAutora = new Map<string, string>(); // etiqueta → razón
  private archivosMedir: string[] = [];
  private roturasBase: Rotura[] = [];
  private medidaAntes: MedidaFuerza | undefined;
  private antesEs: "carpeta-original" | "cambio-sin-reforzar" = "carpeta-original";
  private medidaFinal: MedidaFuerza | undefined;
  private rangosCambiar: Record<string, RangoLineas[]> = {};
  private lectura: { ok: boolean; hecha?: LecturaHecha; fallidos: { modelo: string; porque: string }[]; nota: string } = { ok: false, fallidos: [], nota: "No se intentó ninguna lectura." };
  private objeciones: ReciboDirigir["lector"]["objeciones"] = [];
  private rondasLector: ReciboDirigir["lector"]["rondas"] = [];
  private vioCodigo = false;
  private opinion = new Map<string, { lector: "de-acuerdo" | "en-desacuerdo" | "sin-opinion"; razon?: string }>();
  private huellaAntes!: HuellaIntegridad;
  private comprobacionBase = "";
  // La medición FUERA DE MUESTRA: roturas reservadas que la IA nunca ve (otros operadores y las que el tope dejó fuera de la lista visible).
  private roturasReservadas: Rotura[] = [];
  private readonly infoReservadas = new Map<string, { candidatas: number; elegidas: number }>();
  private readonly candidatasPorArchivo = new Map<string, { candidatas: number; limitadoPorTope: boolean }>();
  private reservadaAntes: MedidaFuerza | undefined;
  private reservadaDespues: MedidaFuerza | undefined;
  private motivoSinReservada = "todavía no se midió fuera de muestra";
  // Mente Viva, aprendizaje empírico y puntos instantáneos git
  private clienteMente: ClienteMente | undefined;
  private clienteMentePropio = false;
  private bloqueMemoria = "";
  private idsMemoria: string[] = [];
  private libroEmpirico: LibroEmpiricoModelos | undefined;
  private libroCorrupto = false;
  private readonly puntosGitTomados: PuntoGit[] = [];
  // Guardián inmutable de exámenes en modo `cambiar`
  private manifiestoGuardian: ManifiestoGuardian | undefined;
  private conteoBaseVerificacion: ConteoPruebasCorredor | undefined;
  private ultimoSelloGuardian: SelloGuardian | undefined;
  private advertenciasGuardian: string[] = [];

  constructor(private readonly o: OpcionesDirigir) {
    this.carpeta = path.resolve(o.carpeta);
    this.liston = o.liston ?? LISTON_DIRIGIR;
    this.intentosMax = o.intentos ?? INTENTOS_POR_DEFECTO;
    this.raiz = path.join(path.resolve(o.raizTemporal ?? process.env["ESME_DIRIGIR_TMP"] ?? path.join(tmpdir(), "esme-dirigir")), this.id);
    this.carpetaSalida = path.resolve(o.salida ?? path.join(o.datos, "dirigir", this.id));
    this.decir = (l) => { try { o.alProgreso?.(l); } catch { /* quien mira no rompe el flujo */ } };
    this.copias = crearCreadorCopias({ datos: o.datos });
  }

  // ------------------------------------------------------------------------------------------------ utilidades
  private get cliente() { return this.motor.cliente; }
  private get esCambiar() { return this.o.clase === "cambiar"; }
  private revisarSenal() { if (this.o.senal?.aborted) throw new ErrorDirigir("Se canceló antes de terminar.", "cancelado"); }

  private ordenDe(verbo: string): string {
    const datos = this.o.datosExplicitos ? ` --datos ${JSON.stringify(path.resolve(this.o.datos))}` : "";
    return `esme-dirigir ${verbo} ${this.id}${datos}`;
  }

  // ------------------------------------------------------------------------------------------------ el flujo
  async correr(): Promise<ResultadoDirigir> {
    if (!this.o.objetivo.trim()) throw new ErrorDirigir("Falta el objetivo: dime qué quieres, en una frase.", "uso");
    await mkdir(this.raiz, { recursive: true });
    this.huellaAntes = await huellaIntegridad(this.carpeta);
    try {
      await this.prepararMenteYLibro();
      const fabricaConMemoria: FabricaTurnos = {
        validar: (m) => this.o.fabrica.validar(m),
        ...(this.o.fabrica.catalogo ? { catalogo: (f) => this.o.fabrica.catalogo!(f) } : {}),
        ...(this.o.fabrica.resumir ? { resumir: (a) => this.o.fabrica.resumir!(a) } : {}),
        crear: (a) => this.o.fabrica.crear({
          ...a,
          ...(this.bloqueMemoria ? { sistema: inyectarEnSistema(a.sistema, this.bloqueMemoria) } : {}),
        }),
      };
      this.motor = this.o.motor ?? await abrirMotor({ datos: this.o.datos, fabrica: fabricaConMemoria, config: { plazoComprobacionMs: this.o.plazoPruebaMs ?? 180_000, arreglosPorDefecto: this.o.arreglos ?? 2, ...this.o.configMotor } });
      this.motorPropio = !this.o.motor;
      await this.prepararArchivos();
      this.revisarSenal();
      if (this.o.continuar) await this.retomar(this.o.continuar);
      else {
        await this.entender();
        if (this.esCambiar) await this.capturarGuardianBase();
        await this.elegirIA();
        if (!this.esCambiar) await this.medirAntesReforzar();
        await this.encargarYCicloDeCalidad();
      }
      await this.leerYContestar();
      return await this.cerrarYEntregar();
    } finally {
      this.pararAprobaciones?.();
      if (this.motorPropio) await this.motor?.cerrar().catch(() => undefined);
      if (this.clienteMentePropio && this.clienteMente) await this.clienteMente.cerrar().catch(() => undefined);
      await rm(this.raiz, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  // ---- Mente Viva + Libro Empírico + Puntos Git ------------------------------------------------------------------
  private rutaLibroEmpirico(): string {
    return path.join(path.resolve(this.o.datos), "libro-empirico.jsonl");
  }

  private resolverClienteMente(): { readonly cliente: ClienteMente; readonly propio: boolean; readonly maxFichas?: number; readonly maxChars?: number } | undefined {
    const m = this.o.mente;
    if (m === false) return undefined;
    if (m instanceof ClienteMente) return { cliente: m, propio: false };
    const envUrl = m === undefined ? process.env["ESME_MENTE_URL"]?.trim() : undefined;
    const url = m?.url?.trim() || envUrl;
    if (url) {
      // Anti-SSRF: nunca enviamos tokens Bearer ni objetivos fuera de loopback.
      if (!esUrlLoopbackValida(url)) return undefined;
      const token = m?.token ?? process.env["ESME_MENTE_TOKEN"] ?? process.env["DAIMON_TOKEN"] ?? "";
      return {
        cliente: new ClienteMente({
          modo: "http",
          url,
          token,
          ...(m?.timeoutMs !== undefined ? { timeoutMs: m.timeoutMs } : {}),
          ...(m?.fetchImpl ? { fetchImpl: m.fetchImpl } : {}),
        }),
        propio: true,
        ...(m?.maxFichas !== undefined ? { maxFichas: m.maxFichas } : {}),
        ...(m?.maxChars !== undefined ? { maxChars: m.maxChars } : {}),
      };
    }
    if (m?.homeMente) {
      return {
        cliente: new ClienteMente({
          modo: "auto",
          homeMente: m.homeMente,
          ...(m.comandoMcp ? { comando: m.comandoMcp } : {}),
          ...(m.argsMcp ? { args: m.argsMcp } : {}),
          ...(m.envMcp ? { env: m.envMcp } : {}),
          ...(m.timeoutMs !== undefined ? { timeoutMs: m.timeoutMs } : {}),
          ...(m.maxChars !== undefined ? { maxChars: m.maxChars } : {}),
          ...(m.fetchImpl ? { fetchImpl: m.fetchImpl } : {}),
        }),
        propio: true,
        ...(m.maxFichas !== undefined ? { maxFichas: m.maxFichas } : {}),
        ...(m.maxChars !== undefined ? { maxChars: m.maxChars } : {}),
      };
    }
    if (m && (m.comandoMcp || m.argsMcp || m.homeMcp)) {
      return {
        cliente: new ClienteMente({
          modo: "mcp",
          ...(m.comandoMcp ? { comando: m.comandoMcp } : {}),
          ...(m.argsMcp ? { args: m.argsMcp } : {}),
          ...(m.homeMcp ? { home: m.homeMcp } : {}),
          ...(m.envMcp ? { env: m.envMcp } : {}),
          ...(m.timeoutMs !== undefined ? { timeoutMs: m.timeoutMs } : {}),
          ...(m.maxChars !== undefined ? { maxChars: m.maxChars } : {}),
          ...(m.fetchImpl ? { fetchImpl: m.fetchImpl } : {}),
        }),
        propio: true,
        ...(m.maxFichas !== undefined ? { maxFichas: m.maxFichas } : {}),
        ...(m.maxChars !== undefined ? { maxChars: m.maxChars } : {}),
      };
    }
    return undefined;
  }

  private async prepararMenteYLibro(): Promise<void> {
    if (this.o.libroEmpirico instanceof LibroEmpiricoModelos) {
      this.libroEmpirico = this.o.libroEmpirico;
    } else if (this.o.libroEmpirico !== false) {
      try {
        this.libroEmpirico = LibroEmpiricoModelos.cargar(this.rutaLibroEmpirico());
      } catch {
        // Si el libro persistido está corrupto/alterado, no se sobrescribe ni detiene el flujo.
        this.libroCorrupto = true;
      }
    }

    const resuelto = this.resolverClienteMente();
    if (!resuelto) return;
    this.clienteMente = resuelto.cliente;
    this.clienteMentePropio = resuelto.propio;
    try {
      const r = await resuelto.cliente.obtenerBloqueSistema({
        consulta: this.o.objetivo,
        carpeta: this.carpeta,
        tarea: this.id,
        ...(resuelto.maxFichas !== undefined ? { maxFichas: resuelto.maxFichas } : {}),
        ...(resuelto.maxChars !== undefined ? { maxChars: resuelto.maxChars } : {}),
      });
      if (r.ok && r.bloque) {
        this.bloqueMemoria = r.bloque;
        this.idsMemoria = [...r.ids];
      }
    } catch {
      // Degradación limpia: si Mente Viva no responde, el flujo sigue sin memoria inyectada.
    }
  }

  /** Toma un punto de control instantáneo sin copia en `refs/esme/puntos/<sesion>/<paso>`; degrada en silencio si no hay `.git`. */
  private async tomarPuntoGit(pasoBase: string, mensaje: string): Promise<void> {
    if (!this.rutaCopia) return;
    const tieneGit = await lstat(path.join(this.rutaCopia, ".git")).then(() => true, () => false);
    if (!tieneGit) return;
    try {
      const dirTemporal = path.join(this.raiz, "puntos-git");
      await mkdir(dirTemporal, { recursive: true });
      const sesionSegura = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(this.sesion) ? this.sesion : this.id;
      const paso = this.o.continuar ? `c-${this.id.slice(-6)}-${pasoBase}` : pasoBase;
      const punto = await crearPuntoGit({ carpeta: this.rutaCopia, sesion: sesionSegura, paso, mensaje, dirTemporal });
      this.puntosGitTomados.push(punto);
    } catch {
      // Degradación silenciosa si la carpeta no es un repositorio git utilizable.
    }
  }

  // ---- archivos que nombra el objetivo --------------------------------------------------------------------------
  private async prepararArchivos(): Promise<void> {
    const dados = (this.o.archivos ?? []).map((a) => norm(path.normalize(a)));
    for (const a of dados) {
      if (path.isAbsolute(a) || a.startsWith("..")) throw new ErrorDirigir(`El archivo ${a} sale de la carpeta.`, "uso");
      if (!(await readFile(path.join(this.carpeta, a)).then(() => true, () => false))) throw new ErrorDirigir(`No existe el archivo ${a} en la carpeta.`, "uso");
    }
    // Si el objetivo cita rutas que existen, también cuentan como nombradas.
    const citadas: string[] = [];
    for (const m of this.o.objetivo.matchAll(/[\w@./-]+\.[cm]?[jt]sx?\b/g)) {
      const r = norm(path.normalize(m[0]));
      if (r.startsWith("..") || path.isAbsolute(r) || dados.includes(r) || citadas.includes(r) || esArchivoDePrueba(r)) continue;
      if (await readFile(path.join(this.carpeta, r)).then(() => true, () => false)) citadas.push(r);
    }
    this.archivosMedir = [...new Set([...dados, ...citadas])];
    if (!this.esCambiar && this.archivosMedir.length === 0) {
      throw new ErrorDirigir("Para reforzar pruebas hace falta decir de qué archivo: usa --archivo <ruta> (o nómbralo en el objetivo).", "sin-archivos");
    }
  }

  // ---- 1. entender -----------------------------------------------------------------------------------------------
  private async entender(): Promise<void> {
    this.decir("Miro cómo se prueba el proyecto y corro las pruebas en una copia limpia…");
    const idBase = `base-${hex(4)}`;
    const copia = await this.copias.crear(this.carpeta, { id: idBase });
    let recibo: ReciboVerificacion;
    try {
      const plan = await guardarPlan(this.o.datos, idBase, this.carpeta);
      this.comprobacionesPrevistas = plan.comprobaciones.map((c) => ({ nombre: c.nombre, orden: c.orden }));
      recibo = await ejecutarVerificacion({ id: idBase, datos: this.o.datos, copia, aislamiento: new AislamientoBwrap(), secretos: SECRETOS_POR_DEFECTO, plazoMs: this.o.plazoPruebaMs ?? 180_000, ...(this.o.senal ? { senal: this.o.senal } : {}) });
    } finally {
      await copia.descartar().catch(() => undefined);
      await olvidarVerificacion(this.o.datos, idBase).catch(() => undefined);
    }
    this.comprobacionBase = recibo.resumen;
    this.conteoBaseVerificacion = extraerConteoPruebasDeRecibo(recibo);
    if (recibo.veredicto === "sin-comprobar") throw new ErrorDirigir(`No hay con qué comprobar este proyecto: ${recibo.resumen}. Sin pruebas no se puede decir que algo esté comprobado con fuerza.`, "base-no-pasa");
    if (recibo.veredicto === "no-paso") throw new ErrorDirigir(`Las pruebas del proyecto ya no pasan antes de empezar (${recibo.resumen}). Arregla eso primero: Esme no mide la fuerza de un verde que no existe.`, "base-no-pasa");
    this.decir(`Se prueba con ${recibo.comprobaciones.map((c) => `«${c.orden}»`).join(" y ")}. La base pasa.`);
  }

  private async capturarGuardianBase(): Promise<void> {
    const c = this.conteoBaseVerificacion;
    this.manifiestoGuardian = await capturarManifiestoGuardian(this.carpeta, {
      ...(c ? { pruebasBaseEjecutadas: c.ejecutadas, pruebasBaseSaltadas: c.saltadas } : {}),
    });
  }

  // ---- 2. elegir la IA --------------------------------------------------------------------------------------------
  private async elegirIA(): Promise<void> {
    const catalogo = (await this.o.fabrica.catalogo?.({ limite: 1000 })) ?? [];
    this.opciones = catalogo.map((m): OpcionIA => ({ id: m.id, ...(m.ventana !== undefined ? { ventana: m.ventana } : {}), ...(m.precio ? { precio: m.precio } : {}) }));
    const hayClaveOpenRouter = this.o.hayClaveOpenRouter ?? Boolean(process.env["OPENROUTER_API_KEY"]);
    this.reparto = repartirIA({
      clase: this.o.clase,
      disponibles: this.opciones,
      modelo: this.o.modelo ?? "auto",
      hayClaveOpenRouter,
      ...(this.o.yaProbadas ? { yaProbadas: this.o.yaProbadas } : {}),
      ...(this.libroEmpirico ? { libroEmpirico: this.libroEmpirico } : {}),
      ...(this.archivosMedir.length > 0 ? { archivos: this.archivosMedir } : {}),
    });
    if (!this.reparto.elegida) throw new ErrorDirigir(this.reparto.motivo, "sin-ia");
    this.modeloActual = this.reparto.elegida;
    this.decir(`Encargado a ${this.modeloActual}: ${this.reparto.motivo}`);
  }

  // ---- 3. medir antes (reforzar) -----------------------------------------------------------------------------------
  private opcionesMedicion(extra: Record<string, unknown>) {
    return {
      liston: this.liston, ...(this.o.tope !== undefined ? { tope: this.o.tope } : {}), ...(this.o.semilla !== undefined ? { semilla: this.o.semilla } : {}),
      paralelo: this.o.paralelo ?? 4, ...(this.o.plazoPruebaMs ? { plazoMs: this.o.plazoPruebaMs } : {}), ...(this.o.senal ? { senal: this.o.senal } : {}),
      ...(this.o.ordenFuerza ? { estrategia: "orden" as const, orden: this.o.ordenFuerza } : {}),
      ...(this.o.medirSinAislar ? { aislamiento: false as const } : {}),
      ...(this.o.medirConHogarReal ? { aislarHome: false } : {}),
      raizTemporal: path.join(this.raiz, "copias"),
      cache: path.join(this.raiz, "cache-mutantes"),
      ...extra,
    };
  }

  private registrarMedicion(etiqueta: string, m: MedidaFuerza, conjunto: "visible" | "reservada" = "visible"): void {
    this.mediciones.push(medicionRecibo(etiqueta, m, conjunto));
  }

  private async medirAntesReforzar(): Promise<void> {
    this.decir(`Mido cuánto valen las pruebas de hoy en ${this.archivosMedir.join(", ")}: rompo líneas una a una y miro si alguna prueba lo nota…`);
    const m = await medirFuerza({ carpeta: this.carpeta, archivos: this.archivosMedir, ...this.opcionesMedicion({ alProgreso: (p: { fase: string; hechas?: number; total?: number }) => { if (p.fase === "rotura" && p.hechas && p.total && (p.hechas % 10 === 0)) this.decir(`  …${p.hechas} de ${p.total} roturas probadas`); } }) });
    this.registrarMedicion("antes", m);
    this.medidaAntes = m;
    if (!m.huella.intacta) throw new Error(`La carpeta real cambió mientras se medía (${m.huella.cambios.join("; ")}). Se aborta.`);
    const medidos = m.archivos.filter((a) => a.estado === "medido");
    const global = m.veredicto.global;
    const resumen = m.archivos.map((a) => a.estado === "medido" ? `${kDeN(a.atrapadas, a.juzgadas)} en ${a.archivo}` : `${a.archivo} sin medir (${a.motivo}${a.detalleMotivo ? `: ${a.detalleMotivo}` : ""})`).join("; ");
    this.decir(`Las pruebas de hoy atrapan ${resumen} (listón ${porcentaje(this.liston)}).`);
    // Si lo que impide medir es que la base de la medición no pasa, se dice así: no es que no haya líneas que romper.
    const sinBase = m.archivos.filter((a) => a.estado === "no-medido" && (a.motivo === "base-no-pasa" || a.motivo === "sin-orden-de-pruebas"));
    if (sinBase.length > 0 && sinBase.length === m.archivos.length) {
      const pista = m.aislamiento.aislado && sinBase.some((a) => a.motivo === "base-no-pasa") ? " Si las pruebas de este proyecto prueban un aislamiento o lanzan procesos, no caben dentro del aislamiento con el que se mide: prueba con --medir-sin-aislar (corre sin aislamiento, pero con HOME vacío y el entorno en lista blanca, y el recibo lo dice)." : "";
      throw new ErrorDirigir(`No se pudo medir la fuerza: ${resumen}. No gasto ninguna IA con una medición que no se puede hacer.${pista}`, "base-no-pasa");
    }
    const pocoFiables = archivosPocoFiables(m);
    if (pocoFiables.length > 0) {
      const detalle = pocoFiables.map((a) => `${a.archivo}: ${a.sinJuzgar} de ${a.total} roturas sin juzgar (${Object.entries(a.porMotivo).filter(([, n]) => n > 0).map(([k, n]) => `${k}: ${n}`).join(", ")})`).join("; ");
      throw new ErrorDirigir(`La medición de hoy no es fiable: ${detalle}. No digo que las pruebas lleguen al listón ni que no lleguen. Repite con la máquina menos cargada o con --plazo-prueba mayor.`, "uso");
    }
    if (medidos.length === m.archivos.length && (global === "llega" || global === "llega-sin-margen")) {
      throw new ErrorDirigir(`Las pruebas de hoy ya llegan al listón del ${porcentaje(this.liston)} (${resumen}). No hay nada que reforzar: no gasto ninguna IA.`, "ya-llega");
    }
    // Las roturas con las que se medirá «después»: las mismas.
    const base: Rotura[] = m.archivos.flatMap((a) => a.resultados.map((r) => r.rotura));
    for (const a of m.archivos.filter((x) => x.estado === "no-medido" && x.motivo === "sin-pruebas-relacionadas")) {
      const texto = await readFile(path.join(this.carpeta, a.archivo), "utf8");
      base.push(...generarRoturas(texto, { archivo: a.archivo, ...(this.o.tope !== undefined ? { tope: this.o.tope } : {}), ...(this.o.semilla !== undefined ? { semilla: this.o.semilla } : {}) }));
    }
    this.roturasBase = base;
    if (base.length === 0) throw new ErrorDirigir("No se pudo romper ninguna línea de esos archivos (no hay operadores ni condiciones que probar): no hay verde que reforzar.", "sin-archivos");
    for (const a of m.archivos) this.candidatasPorArchivo.set(a.archivo, { candidatas: a.candidatas, limitadoPorTope: a.limitadoPorTope });
    await this.prepararYMedirReservadasAntes();
  }

  /** Las roturas reservadas: las posibles que la lista visible dejó fuera por el tope y las de operadores que la IA nunca ve. */
  private async prepararReservadas(carpeta: string, rangos?: Record<string, RangoLineas[]>): Promise<void> {
    const tope = this.o.tope ?? TOPE_POR_DEFECTO, semilla = this.o.semilla ?? SEMILLA_POR_DEFECTO;
    const todas: Rotura[] = [];
    this.infoReservadas.clear();
    for (const archivo of [...new Set(this.roturasBase.map((r) => r.archivo))]) {
      const texto = await readFile(path.join(carpeta, archivo), "utf8").catch(() => undefined);
      if (texto === undefined) continue;
      const e = elegirReservadas(texto, { archivo, visibles: this.roturasBase.filter((r) => r.archivo === archivo), tope, semilla, ...(rangos?.[archivo] ? { rango: rangos[archivo]! } : {}) });
      this.infoReservadas.set(archivo, { candidatas: e.candidatas, elegidas: e.roturas.length });
      todas.push(...e.roturas);
    }
    this.roturasReservadas = todas;
    this.motivoSinReservada = todas.length === 0 ? "en estos archivos no hay roturas reservadas que medir (no queda ninguna rotura posible que la lista visible no tenga)" : "todavía no se midió fuera de muestra";
  }

  /** «Antes» fuera de muestra (solo al reforzar): lo que valían las pruebas de hoy con las roturas que la IA no verá. */
  private async prepararYMedirReservadasAntes(): Promise<void> {
    await this.prepararReservadas(this.carpeta);
    if (this.roturasReservadas.length === 0) return;
    this.decir(`Mido también con ${this.roturasReservadas.length} roturas que la IA no verá (otros tipos de cambio y otras líneas): así se sabe si el verde vale fuera de lo que se le enseñó…`);
    const mr = await medirFuerza({ carpeta: this.carpeta, roturas: this.roturasReservadas, ...this.opcionesMedicion({}) });
    this.registrarMedicion("antes-fuera-de-muestra", mr, "reservada");
    if (!mr.huella.intacta) throw new Error(`La carpeta real cambió mientras se medía (${mr.huella.cambios.join("; ")}). Se aborta.`);
    this.reservadaAntes = mr;
    this.decir(`Fuera de muestra, las pruebas de hoy atrapan ${mr.archivos.map((a) => (a.estado === "medido" ? `${kDeN(a.atrapadas, a.juzgadas)} en ${a.archivo}` : `${a.archivo} sin medir`)).join("; ")}.`);
  }

  /** Al final: la fuerza FUERA DE MUESTRA del cambio tal como quedó. Es la que decide (b). */
  private async medirReservadasFinal(): Promise<void> {
    if (this.roturasReservadas.length === 0) return;
    const v = this.ultimaVerificacion;
    const errorDeLaIA = this.ultimoFin && ["error", "cancelada", "cortada", "interrumpido"].includes(this.ultimoFin.motivo);
    if (!this.sesion || errorDeLaIA || !v || v.veredicto !== "comprobado") { this.motivoSinReservada = "las pruebas no pasaron o la IA no terminó, así que no se midió fuera de muestra"; return; }
    const { lista } = await this.diferencias().catch(() => ({ lista: [] as readonly Diferencia[] }));
    if (lista.length === 0) { this.motivoSinReservada = "la IA no cambió nada, así que no hay nada que medir fuera de muestra"; return; }
    const stage = path.join(this.raiz, "cambio-final", "proyecto");
    try {
      await prepararCarpetaConCambio({ carpetaReal: this.carpeta, copiaRuta: this.rutaCopia, diferencias: lista, destino: stage });
      this.decir("Mido el cambio fuera de muestra, con las roturas que la IA nunca vio…");
      const mr = await medirFuerza({ carpeta: stage, roturas: this.roturasReservadas, ...this.opcionesMedicion({}) });
      this.registrarMedicion("despues-fuera-de-muestra", mr, "reservada");
      if (!mr.huella.intacta) throw new Error(`La carpeta que se medía cambió (${mr.huella.cambios.join("; ")}). Se aborta.`);
      this.reservadaDespues = mr;
      this.decir(`Fuera de muestra, el verde vale ${this.valeDe(mr.archivos)}.`);
    } catch (e) {
      this.motivoSinReservada = `no se pudo medir fuera de muestra: ${(e as Error).message}`;
      this.decir(`No se pudo medir fuera de muestra: ${(e as Error).message}`);
    } finally { await rm(path.dirname(stage), { recursive: true, force: true }).catch(() => undefined); }
  }

  // ---- el encargo y el ciclo ---------------------------------------------------------------------------------------
  private vivasDe(m: MedidaFuerza | undefined): Rotura[] {
    if (!m) return [];
    const r: Rotura[] = [];
    for (const a of m.archivos) {
      r.push(...a.listaVivas);
      if (a.estado === "no-medido" && a.motivo === "sin-pruebas-relacionadas") r.push(...this.roturasBase.filter((x) => x.archivo === a.archivo));
    }
    return r;
  }

  private textoEncargoInicial(): string {
    let base: string;
    if (this.esCambiar) {
      base = encargoCambiar({ objetivo: this.o.objetivo, archivos: this.archivosMedir });
    } else {
      const vivas = this.etiquetas.asignar(this.vivasDe(this.medidaAntes));
      const antes = this.medidaAntes!;
      const juzg = antes.archivos.reduce((n, a) => n + a.juzgadas, 0), atr = antes.archivos.reduce((n, a) => n + a.atrapadas, 0);
      base = encargoReforzar({ objetivo: this.o.objetivo, archivos: this.archivosMedir, vivas, liston: this.liston, porcentaje: juzg === 0 ? null : atr / juzg });
    }
    // Si el motor es propio, `<memoria_esme>` ya va en `sistema` vía `fabricaConMemoria`; si vino externo, se acompaña aquí.
    return !this.motorPropio && this.bloqueMemoria ? `${this.bloqueMemoria}\n\n${base}` : base;
  }

  private async encargarYCicloDeCalidad(): Promise<void> {
    const arreglos = this.o.arreglos ?? 2;
    const res = await this.cliente.crearSesion({ carpeta: this.carpeta, tarea: this.textoEncargoInicial(), modelo: this.modeloActual, verificar: true, arreglar: arreglos });
    this.sesion = res.sesion;
    this.rutaCopia = res.copia.ruta;
    this.comprobacionesPrevistas = res.comprobaciones.map((c) => ({ nombre: c.nombre, orden: c.orden }));
    this.origenPlan = res.origenPlan;
    this.arrancarSeguimiento();
    this.decir("La IA trabaja en una copia aislada; tu carpeta no se toca…");
    await this.esperarEpisodio("encargo");
    await this.tomarPuntoGit("post-encargo", `Instantánea tras encargo inicial (${this.modeloActual})`);
    await this.cicloDeRefuerzo(true);
  }

  private async retomar(c: NonNullable<OpcionesDirigir["continuar"]>): Promise<void> {
    this.sesion = c.sesion;
    const copia = await this.copias.abrir(c.sesion);
    if (!copia) throw new ErrorDirigir(`La copia de ${c.sesion} ya no existe (se aplicó o se descartó): no hay nada que reforzar.`, "sin-copia");
    this.rutaCopia = copia.ruta;
    this.modeloActual = this.o.modelo && this.o.modelo !== "auto" ? this.o.modelo : (c.anterior.reparto.elegida ?? "auto");
    const catalogo = (await this.o.fabrica.catalogo?.({ limite: 1000 })) ?? [];
    this.opciones = catalogo.map((m): OpcionIA => ({ id: m.id, ...(m.ventana !== undefined ? { ventana: m.ventana } : {}) }));
    this.reparto = { elegida: this.modeloActual, motivo: `Se sigue con la misma IA del recibo ${c.anterior.id}: ${this.modeloActual}.`, descartadas: c.anterior.reparto.descartadas.map((d) => ({ ...d, ...(d.ids ? { ids: [...d.ids] } : {}) })), escalera: [...c.anterior.reparto.escalera] };
    await this.cliente.suscribir(c.sesion);
    this.arrancarSeguimiento();
    this.decir(`Sigo con la copia de ${c.sesion}: otra vuelta de refuerzo con ${this.modeloActual}.`);
    if (!this.esCambiar) await this.medirAntesReforzarSinCorte();
    else await this.capturarGuardianBase();
    // Sin turno recién acabado: se comprueba lo que hay en la copia y, si el verde sigue flojo, se pide refuerzo.
    await this.cicloDeRefuerzo(false);
  }

  private async medirAntesReforzarSinCorte(): Promise<void> {
    try { await this.medirAntesReforzar(); }
    catch (e) { if (e instanceof ErrorDirigir && e.codigo === "ya-llega") { this.decir("Las pruebas de la carpeta original ya llegaban al listón; se sigue con lo que hay en la copia."); return; } throw e; }
  }

  private arrancarSeguimiento(): void {
    this.it = this.cliente.eventos({ sesion: this.sesion });
    this.pararAprobaciones = atenderAprobaciones(this.cliente, this.sesion, aprobadorSinTerminal);
  }

  /** Espera a que el servidor termine todo (trabajo, comprobación y arreglos) y deja el episodio analizado y convertido en pasos del recibo. */
  private async esperarEpisodio(rol: RolTurno): Promise<{ ep: Episodio; pasos: IntentoRecibo[] }> {
    const arreglos = this.o.arreglos ?? 2;
    const seguidor = new SeguidorDeTarea({ arreglos, verificar: true });
    const limite = Date.now() + (this.o.plazoEpisodioMs ?? DEFECTO_PLAZO_EPISODIO);
    let fin: ReturnType<SeguidorDeTarea["ver"]>;
    let cancelado = false;
    const alAbortar = () => { cancelado = true; void this.cliente.cancelar(this.sesion).catch(() => undefined); };
    this.o.senal?.addEventListener("abort", alAbortar, { once: true });
    try {
      while (!fin) {
        const resta = limite - Date.now();
        if (resta <= 0) { await this.cliente.cancelar(this.sesion).catch(() => undefined); fin = { motivo: "cancelada", detalle: "se pasó del plazo que se le da a un paso" }; break; }
        this.pend ??= this.it!.next();
        const plazo = new Promise<"plazo">((r) => setTimeout(() => r("plazo"), Math.min(resta, 10_000)).unref());
        const x = await Promise.race([this.pend, plazo]);
        if (x === "plazo") continue;
        this.pend = undefined;
        if (x.done) { fin = { motivo: "cortada", detalle: "se cerró el flujo de eventos" }; break; }
        this.registros.push({ seq: x.value.seq, evento: x.value.evento });
        fin = seguidor.ver(x.value.evento);
        if (cancelado && !fin) fin = { motivo: "cancelada" };
      }
    } finally { this.o.senal?.removeEventListener("abort", alAbortar); }
    this.ultimoFin = fin;
    const ep = analizarEpisodio(this.registros.slice(this.desde), rol);
    this.desde = this.registros.length;
    this.episodios.push(ep);
    this.ultimaVerificacion = ep.verificaciones.at(-1)?.recibo ?? this.ultimaVerificacion;
    if (ep.verificaciones.length > 0) this.sucio = false;
    const pasos = ep.turnos.map((t) => this.intentoDeTurno(t));
    for (const p of pasos) this.intentos.push(p);
    for (const t of ep.turnos) {
      if (t.rol !== "arreglo" && t.textoFinal) {
        for (const q of parsearEquivalentes(t.textoFinal, this.etiquetas.todas)) this.equivalentesAutora.set(q.etiqueta, q.razon);
      }
    }
    return { ep, pasos };
  }

  private intentoDeTurno(t: TurnoAnalizado): IntentoRecibo {
    const modelo = t.modelo === "sin dato" ? this.modeloActual : t.modelo;
    const fichasDato: Dato<Uso> = t.fichasSinDato ? sinDato("el motor no dio las fichas de este paso") : t.uso;
    return {
      n: this.intentos.length + 1, tipo: t.rol, modelo, casa: casaDe(modelo),
      llamadas: t.llamadas > 0 ? t.llamadas : sinDato("el motor no contó las llamadas"),
      fichas: fichasDato,
      costeLista: t.fichasSinDato ? sinDato("sin fichas no hay coste a precio de lista") : costeALista(modelo, t.uso),
      costePagadoUSD: t.costePagadoUSD, duracionMs: t.ms,
      acabo: t.resultado === "completado" ? "ok" : t.resultado === "cancelado" ? "cancelado" : "error",
      ...(t.error ? { motivo: cortar(t.error, 300) } : {}), ...(t.textoFinal ? { resumen: cortar(t.textoFinal, 400) } : {}),
    } as IntentoRecibo;
  }

  private async seguirConTexto(texto: string): Promise<void> {
    for (let i = 0; i < 100; i++) {
      try { await this.cliente.seguir({ sesion: this.sesion, texto, verificar: true }); return; }
      catch (e) { if (e instanceof ErrorProtocolo && e.codigo === CODIGOS.sesionEnMarcha) { await new Promise((r) => setTimeout(r, 100)); continue; } throw e; }
    }
    throw new Error("la sesión siguió «en marcha» y no se pudo darle otra instrucción");
  }

  // ---- la copia: qué cambió ------------------------------------------------------------------------------------------
  private async diferencias(): Promise<{ lista: readonly Diferencia[]; parche: string }> {
    const copia = await this.copias.abrir(this.sesion);
    if (!copia) throw new ErrorDirigir("La copia de la tarea ya no existe.", "sin-copia");
    return { lista: await copia.diferencias(), parche: await copia.parche() };
  }

  /** Revisa lo que acaba de hacer la IA y, si toca, mide la fuerza del verde. */
  private async evaluar(): Promise<Evaluacion> {
    const fin = this.ultimoFin;
    if (fin && ["error", "cancelada", "cortada", "interrumpido"].includes(fin.motivo)) return { parar: fin.motivo, detalle: fin.detalle };
    const { lista, parche } = await this.diferencias();

    if (!this.esCambiar) {
      const cambios = await leerCambios({ carpetaReal: this.carpeta, copiaRuta: this.rutaCopia, diferencias: lista });
      const g = revisarRefuerzo(cambios);
      if (!g.ok) {
        const tocar = lista.filter((d) => g.violaciones.some((v) => v.ruta === d.ruta));
        const restauradas = await restaurarDeLaReal({ carpetaReal: this.carpeta, copiaRuta: this.rutaCopia, diferencias: tocar });
        this.sucio = true; this.medidaFinal = undefined;
        this.guardas.push({ intento: this.intentos.length, ok: false, violaciones: g.violaciones.map((v) => ({ ...v })), restauradas });
        this.marcarUltimoPasoRechazado(g.violaciones.map((v) => v.detalle).join("; "));
        this.decir(`Rechazado el intento: ${g.violaciones[0]!.detalle}${g.violaciones.length > 1 ? ` (y ${g.violaciones.length - 1} más)` : ""}. Lo dejo como estaba.`);
        return { rechazado: { violaciones: g.violaciones, restauradas } };
      }
      this.guardas.push({ intento: this.intentos.length, ok: true, violaciones: [], restauradas: [] });
    } else if (this.manifiestoGuardian) {
      const cambios = await leerCambios({ carpetaReal: this.carpeta, copiaRuta: this.rutaCopia, diferencias: lista });
      const vActual = this.ultimaVerificacion;
      const conteoActual = vActual && vActual.veredicto === "comprobado" ? extraerConteoPruebasDeRecibo(vActual) : undefined;
      const g = evaluarGuardianCambio(this.manifiestoGuardian, cambios, {
        permitirCambiarPruebasBase: this.o.permitirCambiarPruebasBase === true,
        ...(conteoActual ? { ejecutadas: conteoActual.ejecutadas, saltadas: conteoActual.saltadas } : {}),
      });
      this.ultimoSelloGuardian = g.sello;
      this.advertenciasGuardian = [...g.advertencias];
      if (!g.ok) {
        const rutasViol = new Set(g.violaciones.map((x) => x.ruta));
        const tocar = lista.filter((d) => {
          const rNorm = norm(d.ruta).replace(/^\.\//, "");
          return (
            rutasViol.has(d.ruta) ||
            rutasViol.has(rNorm) ||
            (rutasViol.has("(corredor)") && esArchivoDePrueba(d.ruta) && d.tipo !== "anadido")
          );
        });
        const restauradas = await restaurarDeLaReal({ carpetaReal: this.carpeta, copiaRuta: this.rutaCopia, diferencias: tocar });
        this.sucio = true; this.medidaFinal = undefined;
        this.guardas.push({ intento: this.intentos.length, ok: false, violaciones: g.violaciones.map((x) => ({ ...x })), restauradas });
        this.marcarUltimoPasoRechazado(g.violaciones.map((x) => x.detalle).join("; "));
        this.decir(`Rechazado el intento: ${g.violaciones[0]!.detalle}${g.violaciones.length > 1 ? ` (y ${g.violaciones.length - 1} más)` : ""}. Lo dejo como estaba.`);
        return { rechazado: { violaciones: g.violaciones, restauradas } };
      }
      this.guardas.push({ intento: this.intentos.length, ok: true, violaciones: [], restauradas: [] });
    }

    const v = this.ultimaVerificacion;
    if (!v || v.veredicto !== "comprobado") return { parar: v?.veredicto ?? "sin-comprobar", detalle: v?.resumen };
    if (lista.length === 0) return { parar: "sin-cambio", detalle: "la IA no cambió nada" };

    // La fuerza del verde, sobre la carpeta real con el cambio puesto.
    const stage = path.join(this.raiz, `cambio-${this.mediciones.length + 1}`, "proyecto");
    await prepararCarpetaConCambio({ carpetaReal: this.carpeta, copiaRuta: this.rutaCopia, diferencias: lista, destino: stage });
    let medida: MedidaFuerza | undefined;
    let sinMedida: string | undefined;
    if (!this.esCambiar) {
      this.decir("Mido otra vez, sobre las mismas roturas, con el cambio puesto…");
      medida = await medirFuerza({ carpeta: stage, roturas: this.roturasBase, ...this.opcionesMedicion({}) });
      this.registrarMedicion(this.etiquetaDespues(), medida);
      if (this.medidaAntes) {
        const cmp = compararMedidas(this.medidaAntes, medida);
        if (cmp.seRompieron.length > 0) {
          const modificadas = lista.filter((d) => esArchivoDePrueba(d.ruta) && d.tipo !== "anadido");
          const restauradas = await restaurarDeLaReal({ carpetaReal: this.carpeta, copiaRuta: this.rutaCopia, diferencias: modificadas });
          this.sucio = true; this.medidaFinal = undefined;
          const viol: Violacion = { ruta: modificadas.map((d) => d.ruta).join(", ") || "(pruebas)", tipo: "debilita-prueba", detalle: `${cmp.seRompieron.length} ${cmp.seRompieron.length === 1 ? "rotura que las pruebas de antes atrapaban ya no se atrapa" : "roturas que las pruebas de antes atrapaban ya no se atrapan"} (${cmp.seRompieron.slice(0, 3).map((r) => `${r.archivo}:${r.linea}`).join(", ")}): se debilitó lo que existía` };
          this.guardas.push({ intento: this.intentos.length, ok: false, violaciones: [viol], restauradas });
          this.marcarUltimoPasoRechazado(viol.detalle);
          this.decir(`Rechazado el intento: ${viol.detalle}. Devuelvo las pruebas que cambió a como estaban.`);
          return { rechazado: { violaciones: [viol], restauradas } };
        }
      }
    } else {
      const tocados = lista.filter((d) => d.tipo !== "borrado" && EXT_MEDIBLE.test(d.ruta) && !esArchivoDePrueba(d.ruta)).map((d) => norm(d.ruta));
      const archivos = [...new Set([...tocados, ...this.archivosMedir])];
      if (archivos.length === 0) sinMedida = "el cambio no tocó ningún archivo de código TypeScript o JavaScript: no hay fuerza del verde que medir";
      else if (this.roturasBase.length === 0) {
        this.rangosCambiar = Object.fromEntries(Object.entries(rangosDeParche(parche)).filter(([a]) => tocados.includes(a)));
        this.decir(`Mido cuánto valen las pruebas del cambio en ${archivos.join(", ")}…`);
        medida = await medirFuerza({ carpeta: stage, archivos, ...this.opcionesMedicion({ rangos: this.rangosCambiar }) });
        this.registrarMedicion("tras-el-cambio", medida);
        this.roturasBase = medida.archivos.flatMap((a) => a.resultados.map((r) => r.rotura));
        for (const a of medida.archivos) this.candidatasPorArchivo.set(a.archivo, { candidatas: a.candidatas, limitadoPorTope: a.limitadoPorTope });
        await this.prepararReservadas(stage, this.rangosCambiar);
        // Para «antes y después» el primero es esta medida: la del cambio sin reforzar.
        this.medidaAntes = medida;
        this.antesEs = "cambio-sin-reforzar";
      } else {
        this.decir("Mido otra vez, sobre las mismas roturas, con el cambio puesto…");
        medida = await medirFuerza({ carpeta: stage, roturas: this.roturasBase, ...this.opcionesMedicion({}) });
        this.registrarMedicion(this.etiquetaDespues(), medida);
      }
    }
    if (medida && !medida.huella.intacta) throw new Error(`La carpeta que se medía cambió (${medida.huella.cambios.join("; ")}). Se aborta.`);
    await rm(path.dirname(stage), { recursive: true, force: true }).catch(() => undefined);
    if (medida) this.medidaFinal = medida;
    return { medida, ...(sinMedida ? { sinMedida } : {}) };
  }

  /** «despues» la primera vez, «despues-2», «despues-3»… las siguientes (solo cuentan las mediciones de la lista visible). */
  private etiquetaDespues(): string {
    const n = this.mediciones.filter((x) => x.conjunto === "visible").length;
    return n === 1 ? "despues" : `despues-${n}`;
  }

  private marcarUltimoPasoRechazado(motivo: string): void {
    for (let i = this.intentos.length - 1; i >= 0; i--) {
      const p = this.intentos[i]!;
      if (p.tipo === "arreglo") continue;
      this.intentos[i] = { ...p, acabo: "rechazado", motivo: cortar(motivo, 400) };
      return;
    }
  }

  private equivalentesProvisionales(m: MedidaFuerza): Set<string> {
    const ids = new Set<string>();
    for (const [etiqueta] of this.equivalentesAutora) { const r = this.etiquetas.roturaDe(etiqueta); if (r) ids.add(r.id); }
    // solo cuentan las que de verdad siguen vivas
    const vivas = new Set(this.vivasDe(m).map((r) => r.id));
    return new Set([...ids].filter((i) => vivas.has(i)));
  }

  private async cicloDeRefuerzo(conEpisodio: boolean): Promise<void> {
    let ronda = 0;
    let subidas = 0;
    let hayEpisodio = conEpisodio;
    for (;;) {
      this.revisarSenal();
      let ev: Evaluacion;
      if (hayEpisodio) ev = await this.evaluar();
      else ev = await this.evaluarSinEpisodio();
      hayEpisodio = true;
      if ("parar" in ev) { this.registrarParada(ev); return; }

      let texto: string;
      if ("rechazado" in ev) {
        texto = this.esCambiar
          ? mensajeRechazoGuardianCambiar(ev.rechazado.violaciones, ev.rechazado.restauradas)
          : rechazoDeRefuerzo(ev.rechazado.violaciones, ev.rechazado.restauradas);
      } else {
        const m = ev.medida;
        if (!m) { this.decir(`Pasó la comprobación. ${ev.sinMedida ?? "No hay fuerza del verde que medir."}`); return; }
        const aj = fuerzaAjustada(m, this.equivalentesProvisionales(m), this.liston);
        const g = aj.veredicto.global;
        const pct = this.porcentajeGlobal(aj.bruta);
        const resumenFuerza = `El verde vale ${this.valeDe(aj.bruta)}`;
        if (g === "llega" || g === "llega-sin-margen") { this.decir(`Pasó la comprobación. ${resumenFuerza}: llega al listón del ${porcentaje(this.liston)}.`); return; }
        this.decir(`Pasó la comprobación. ${resumenFuerza}: pido refuerzo.`);
        const vivas = this.etiquetas.asignar(this.vivasDe(m).filter((r) => !this.equivalentesProvisionales(m).has(r.id)));
        texto = pedirRefuerzo({ ronda: ronda + 1, de: this.intentosMax, vivas, liston: this.liston, porcentaje: pct, clase: this.o.clase });
      }

      if (ronda >= this.intentosMax) {
        if (!(await this.puedeSubir(subidas))) { this.decir(`Se acabaron los ${this.intentosMax} intentos de refuerzo y el verde sigue flojo.`); return; }
        await this.subirDeIA("no llegó al listón tras " + this.intentosMax + " intentos");
        subidas++;
        ronda = 0;
      }
      ronda++;
      const pasoPunto = subidas > 0 ? `pre-refuerzo-s${subidas}-r${ronda}` : `pre-refuerzo-${ronda}`;
      await this.tomarPuntoGit(pasoPunto, `Antes de ronda de refuerzo ${ronda} con ${this.modeloActual}`);
      this.decir(`Refuerzo, ronda ${ronda} de ${this.intentosMax} con ${this.modeloActual}…`);
      await this.seguirConTexto(texto);
      await this.esperarEpisodio("refuerzo");
    }
  }

  /** Comprueba a mano lo que hay en la copia. El servidor emite el recibo como un evento más: se lee aquí para que no se confunda con el fin de un turno. */
  private async verificarAMano(): Promise<ReciboVerificacion> {
    const r = await this.cliente.verificar(this.sesion);
    const limite = Date.now() + 15_000;
    for (let visto = false; !visto && Date.now() < limite;) {
      this.pend ??= this.it!.next();
      const x = await Promise.race([this.pend, new Promise<"plazo">((res) => setTimeout(() => res("plazo"), 1_000).unref())]);
      if (x === "plazo") continue;
      this.pend = undefined;
      if (x.done) break;
      this.registros.push({ seq: x.value.seq, evento: x.value.evento });
      visto = x.value.evento.tipo === "verificacion.recibo";
    }
    this.desde = this.registros.length;
    this.ultimaVerificacion = r.recibo as ReciboVerificacion;
    this.sucio = false;
    return this.ultimaVerificacion;
  }

  /** Al retomar una copia (suborden «reforzar»): no hay un turno recién acabado, así que se comprueba lo que hay. */
  private async evaluarSinEpisodio(): Promise<Evaluacion> {
    const r = await this.verificarAMano();
    this.ultimoFin = { motivo: r.veredicto };
    return this.evaluar();
  }

  private registrarParada(ev: { parar: string; detalle?: string }): void {
    this.decir(ev.parar === "no-paso" ? `No pasó la comprobación del proyecto${ev.detalle ? `: ${ev.detalle}` : ""}.`
      : ev.parar === "error" || ev.parar === "cortada" || ev.parar === "cancelada" || ev.parar === "interrumpido" ? `La IA no terminó (${ev.parar})${ev.detalle ? `: ${ev.detalle}` : ""}.`
        : ev.parar === "sin-cambio" ? "La IA no cambió nada." : `Sin comprobar${ev.detalle ? `: ${ev.detalle}` : ""}.`);
  }

  private porcentajeGlobal(archivos: readonly { atrapadas: number; juzgadas: number }[]): number | null {
    const n = archivos.reduce((a, x) => a + x.juzgadas, 0);
    return n === 0 ? null : archivos.reduce((a, x) => a + x.atrapadas, 0) / n;
  }
  private valeDe(archivos: readonly { atrapadas: number; juzgadas: number }[]): string {
    const n = archivos.reduce((a, x) => a + x.juzgadas, 0);
    const k = archivos.reduce((a, x) => a + x.atrapadas, 0);
    return n === 0 ? "sin dato" : `${Math.round((k / n) * 100)} de 100 (${kDeN(k, n)})`;
  }

  private async puedeSubir(subidas: number): Promise<boolean> {
    if (subidas >= 1) return false;
    if (this.o.subir === false) return false;
    if ((this.o.modelo ?? "auto") !== "auto" && this.o.subir !== true) return false;
    return this.siguienteIA() !== undefined;
  }
  private siguienteIA(): string | undefined {
    const probadas = [...new Set([...(this.o.yaProbadas ?? []).map((p) => p.id), ...this.subidas.map((s) => s.de), this.modeloActual])];
    const hayClaveOpenRouter = this.o.hayClaveOpenRouter ?? Boolean(process.env["OPENROUTER_API_KEY"]);
    const r = repartirIA({
      clase: this.o.clase,
      disponibles: this.opciones,
      modelo: "auto",
      hayClaveOpenRouter,
      yaProbadas: probadas.map((id) => ({ id, porque: "no llegó al listón" })),
      ...(this.libroEmpirico ? { libroEmpirico: this.libroEmpirico } : {}),
      ...(this.archivosMedir.length > 0 ? { archivos: this.archivosMedir } : {}),
    });
    return r.elegida ?? undefined;
  }
  private async subirDeIA(porque: string): Promise<void> {
    const sig = this.siguienteIA();
    if (!sig) return;
    const de = this.modeloActual;
    await this.cliente.configurar({ sesion: this.sesion, modelo: sig });
    this.subidas.push({ de, a: sig, porque: `${nombreCorto(de)} ${porque}` });
    this.modeloActual = sig;
    this.decir(`${nombreCorto(de)} no llegó al listón: subo a ${nombreCorto(sig)}.`);
  }

  // ---- 5. el lector independiente ----------------------------------------------------------------------------------------
  /** Si se devolvió algún archivo después de la última comprobación, se comprueba y se mide otra vez lo que de verdad queda. */
  private async asentar(): Promise<void> {
    if (!this.sesion || !this.sucio) return;
    try {
      const r = await this.verificarAMano();
      if (r.veredicto === "comprobado") { this.ultimoFin = { motivo: "comprobado" }; await this.evaluar(); }
    } catch { /* queda lo que había */ }
  }

  private async leerYContestar(): Promise<void> {
    await this.asentar();
    const v = this.ultimaVerificacion;
    if (!this.sesion || !v || v.veredicto !== "comprobado") { this.lectura.nota = "No se hizo lectura: el cambio no pasó la comprobación."; return; }
    const { lista, parche } = await this.diferencias();
    if (lista.length === 0) { this.lectura.nota = "No se hizo lectura: no hubo cambio que leer."; return; }
    const autor = this.modeloActual;
    const llamar = this.o.llamador ?? crearLlamadorPorFabrica({ fabrica: this.o.fabrica, raiz: path.join(this.raiz, "lector") });
    const reparto = repartirLector({ autor, disponibles: this.opciones, hayClaveOpenRouter: this.o.hayClaveOpenRouter ?? Boolean(process.env["OPENROUTER_API_KEY"]) });
    {
      const grupo = reparto.descartados.filter((d) => d.id.startsWith("openrouter/"));
      const otros = reparto.descartados.filter((d) => !d.id.startsWith("openrouter/") && d.id !== autor);
      this.lectura.fallidos = [
        ...(grupo.length > 0 ? [{ modelo: `OpenRouter gratis (${grupo.length} ${grupo.length === 1 ? "modelo" : "modelos"})`, porque: [...new Set(grupo.map((g) => g.porque))].join("; ") }] : []),
        ...otros.map((d) => ({ modelo: d.id, porque: d.porque })),
      ];
    }
    if (reparto.candidatos.length === 0) { this.lectura.nota = `No hay ninguna IA distinta de ${nombreCorto(autor)} para leer el cambio.`; return; }
    const m = this.medidaFinal;
    const fuentes = await this.fuentesParaElLector(lista);
    const entradaDe = (anteriores?: readonly ObjecionAnterior[]) => {
      const vivas = m ? this.etiquetas.asignar(this.vivasDe(m)) : [];
      const aj = m ? fuerzaAjustada(m, new Set(), this.liston) : undefined;
      return {
        objetivo: this.o.objetivo, clase: this.o.clase, diff: parche, vivas, liston: this.liston,
        equivalentes: [...this.equivalentesAutora].map(([etiqueta, razon]) => ({ etiqueta, razon })),
        archivos: (aj?.bruta ?? []).map((a) => ({ archivo: a.archivo, porcentaje: a.porcentaje })),
        fuentes,
        ...(anteriores ? { anteriores } : {}),
      };
    };
    this.vioCodigo = fuentes.length > 0;
    this.decir(`Hago leer el cambio a un modelo distinto del autor (${reparto.candidatos.slice(0, 3).map((c) => nombreCorto(c.id)).join(", ")}…)…`);
    const l1 = await leerCambio({ llamar, candidatos: reparto.candidatos, entrada: entradaDe(), etiquetas: this.etiquetas.todas, ...(this.o.senal ? { senal: this.o.senal } : {}) });
    this.anotarLlamadasLector(l1, 1);
    if (!l1.ok) { this.lectura.nota = "Ninguna IA contestó como lector: el cambio queda sin lectura independiente."; this.lectura.fallidos = [...this.lectura.fallidos, ...l1.fallidos.map((f) => ({ modelo: f.modelo, porque: f.porque }))]; this.decir("Ningún lector contestó: no hay lectura independiente."); return; }
    this.lectura = { ok: true, hecha: l1, fallidos: [...this.lectura.fallidos, ...l1.fallidos.map((f) => ({ modelo: f.modelo, porque: f.porque }))], nota: l1.mismaCasa ? `Misma casa que el autor: se leyó con ${nombreCorto(l1.modelo)} porque no hubo una IA de otra casa que contestara.` : `Lector de otra casa que el autor (${l1.casa}).` };
    this.anotarOpiniones(l1);
    const citas1 = await verificarCitasObjeciones({ objeciones: l1.objeciones, carpeta: this.rutaCopia || this.carpeta, diff: parche });
    if (citas1.descartadas.length > 0) {
      this.lectura.nota += ` (${citas1.descartadas.length} ${citas1.descartadas.length === 1 ? "objeción descartada" : "objeciones descartadas"} por citar archivo o línea inexistente)`;
    }
    const ids = citas1.validas.map((_, i) => `O${i + 1}`);
    this.objeciones = citas1.validas.map((x, i) => ({ id: ids[i]!, archivo: x.archivo, linea: x.linea, texto: x.texto, ronda: 1, estado: "sin-contestar" as const }));
    const desacuerdos = [...this.equivalentesAutora.keys()].filter((e) => this.opinion.get(e)?.lector !== "de-acuerdo");
    this.decir(citas1.validas.length === 0 && desacuerdos.length === 0 ? `Lector ${nombreCorto(l1.modelo)}: ninguna objeción.` : `Lector ${nombreCorto(l1.modelo)}: ${citas1.validas.length} ${citas1.validas.length === 1 ? "objeción" : "objeciones"}${citas1.descartadas.length > 0 ? ` (${citas1.descartadas.length} descartada(s) por cita inválida)` : ""}${desacuerdos.length > 0 ? ` y no acepta ${desacuerdos.length} equivalente(s)` : ""}.`);

    if ((this.objeciones.length === 0 && desacuerdos.length === 0) || (this.o.rondasLector ?? 2) < 2) return;

    // La autora contesta (cambia lo que tenga razón o explica) y el lector vuelve a leer.
    const texto = [
      this.objeciones.length > 0 ? respuestaAObjeciones(this.objeciones.map((x) => ({ id: x.id, archivo: x.archivo, linea: x.linea, texto: x.texto }))) : "",
      desacuerdos.length > 0 ? `El lector no está de acuerdo en que ${desacuerdos.map((e) => `${e} (${this.etiquetas.roturaDe(e)?.archivo}:${this.etiquetas.roturaDe(e)?.linea})`).join(", ")} ${desacuerdos.length === 1 ? "sea equivalente" : "sean equivalentes"}${desacuerdos.map((e) => this.opinion.get(e)?.razon).filter(Boolean).length > 0 ? `: ${desacuerdos.map((e) => this.opinion.get(e)?.razon).filter(Boolean).join("; ")}` : ""}. Escribe pruebas que las atrapen (con las mismas reglas de antes).` : "",
    ].filter(Boolean).join("\n\n");
    this.decir("La IA autora contesta al lector…");
    try {
      await this.seguirConTexto(texto);
      const { ep, pasos } = await this.esperarEpisodio("respuesta-al-lector");
      void ep; void pasos;
      const respuestas = parsearRespuestasALector(this.episodios.at(-1)?.turnos.find((t) => t.rol === "respuesta-al-lector")?.textoFinal ?? "", ids);
      this.objeciones = this.objeciones.map((x) => ({ ...x, ...(respuestas[x.id] ? { respuestaAutora: respuestas[x.id]! } : {}) }));
      let ev = await this.evaluar();
      while ("rechazado" in ev) { ev = { parar: "rechazado", detalle: ev.rechazado.violaciones.map((x) => x.detalle).join("; ") }; }
      if ("parar" in ev) { this.decir("La respuesta de la autora no se pudo comprobar; las objeciones quedan sin contestar."); return; }
      const parche2 = (await this.diferencias()).parche;
      const m2 = this.medidaFinal;
      const anteriores: ObjecionAnterior[] = this.objeciones.map((x) => ({ id: x.id, archivo: x.archivo, linea: x.linea, texto: x.texto, ...(x.respuestaAutora ? { respuesta: x.respuestaAutora } : {}) }));
      const vivas2 = m2 ? this.etiquetas.asignar(this.vivasDe(m2)) : [];
      const aj2 = m2 ? fuerzaAjustada(m2, new Set(), this.liston) : undefined;
      const l2 = await leerCambio({ llamar, candidatos: reparto.candidatos.filter((c) => c.id === l1.modelo).concat(reparto.candidatos.filter((c) => c.id !== l1.modelo)), entrada: { ...entradaDe(anteriores), diff: parche2, vivas: vivas2, archivos: (aj2?.bruta ?? []).map((a) => ({ archivo: a.archivo, porcentaje: a.porcentaje })), equivalentes: [...this.equivalentesAutora].map(([etiqueta, razon]) => ({ etiqueta, razon })) }, etiquetas: this.etiquetas.todas, ...(this.o.senal ? { senal: this.o.senal } : {}) });
      this.anotarLlamadasLector(l2, 2);
      if (!l2.ok) { this.decir("El lector no pudo volver a leer: las objeciones quedan sin contestar."); this.lectura.fallidos.push(...l2.fallidos.map((f) => ({ modelo: f.modelo, porque: f.porque }))); return; }
      this.lectura.hecha = l2;
      this.lectura.fallidos.push(...l2.fallidos.map((f) => ({ modelo: f.modelo, porque: f.porque })));
      this.anotarOpiniones(l2);
      const citas2 = await verificarCitasObjeciones({ objeciones: l2.objeciones, carpeta: this.rutaCopia || this.carpeta, diff: parche2 });
      const siguen = new Set(citas2.validas.map((x) => x.id).filter(Boolean) as string[]);
      const nuevas = citas2.validas.filter((x) => !x.id || !ids.includes(x.id));
      this.objeciones = [
        ...this.objeciones.map((x) => ({ ...x, estado: siguen.has(x.id) ? ("sin-contestar" as const) : ("contestada" as const) })),
        ...nuevas.map((x, i) => ({ id: `O${ids.length + i + 1}`, archivo: x.archivo, linea: x.linea, texto: x.texto, ronda: 2, estado: "sin-contestar" as const })),
      ];
      this.decir(`Segunda lectura: ${this.objeciones.filter((x) => x.estado === "sin-contestar").length} ${this.objeciones.filter((x) => x.estado === "sin-contestar").length === 1 ? "objeción sin contestar" : "objeciones sin contestar"}.`);
    } catch (e) {
      if (e instanceof ErrorDirigir) throw e;
      this.decir(`No se pudo seguir con el lector: ${(e as Error).message}. Lo que objetó queda sin contestar.`);
    }
  }

  /** El código fuente completo (con el cambio puesto, de la copia) de lo que se mide y de lo que el cambio tocó: sin verlo no se puede juzgar si una rotura es equivalente. */
  private async fuentesParaElLector(lista: readonly Diferencia[]): Promise<{ archivo: string; texto: string }[]> {
    const nombres = [...new Set([...this.archivosMedir, ...lista.filter((d) => d.tipo !== "borrado" && EXT_MEDIBLE.test(d.ruta) && !esArchivoDePrueba(d.ruta)).map((d) => norm(d.ruta))])].slice(0, 6);
    const r: { archivo: string; texto: string }[] = [];
    for (const archivo of nombres) {
      const texto = await readFile(path.join(this.rutaCopia, archivo), "utf8").catch(() => readFile(path.join(this.carpeta, archivo), "utf8").catch(() => undefined));
      if (texto !== undefined) r.push({ archivo, texto });
    }
    return r;
  }

  private anotarOpiniones(l: LecturaHecha): void {
    for (const e of this.equivalentesAutora.keys()) {
      const x = l.equivalentes.find((q) => q.etiqueta === e);
      this.opinion.set(e, x ? { lector: x.deAcuerdo ? "de-acuerdo" : "en-desacuerdo", ...(x.razon ? { razon: x.razon } : {}) } : { lector: "sin-opinion" });
    }
  }

  private anotarLlamadasLector(l: Awaited<ReturnType<typeof leerCambio>>, ronda: number): void {
    const paso = (modelo: string, r: { texto: string; llamadas: number; uso: Uso; costePagadoUSD: number; ms: number; error?: string }, acabo: IntentoRecibo["acabo"], motivo?: string): void => {
      const sinFichas = r.llamadas > 0 && r.uso.entrada + r.uso.salida + r.uso.cacheLeida + r.uso.cacheEscrita === 0;
      this.intentos.push({
        n: this.intentos.length + 1, tipo: "lector", modelo, casa: casaDe(modelo),
        llamadas: r.llamadas > 0 ? r.llamadas : sinDato("la llamada no llegó a hacerse"),
        fichas: sinFichas || r.llamadas === 0 ? sinDato("el motor no dio las fichas de esta lectura") : r.uso,
        costeLista: sinFichas || r.llamadas === 0 ? sinDato("sin fichas no hay coste a precio de lista") : costeALista(modelo, r.uso),
        costePagadoUSD: r.costePagadoUSD, duracionMs: r.ms, acabo, ...(motivo ? { motivo: cortar(motivo, 300) } : {}),
      } as IntentoRecibo);
    };
    for (const f of l.fallidos) if (f.llamada && f.llamada.llamadas > 0) paso(f.modelo, f.llamada, f.llamada.error ? "error" : "sin-respuesta-util", f.porque);
    if (l.ok) {
      paso(l.modelo, l.llamada, "ok");
      this.rondasLector = [...this.rondasLector, { n: ronda, modelo: l.modelo, ok: true, ms: l.llamada.ms, objeciones: l.objeciones.length }];
    } else this.rondasLector = [...this.rondasLector, { n: ronda, modelo: "ninguno", ok: false, ms: 0, objeciones: 0, motivo: "ningún lector contestó" }];
  }

  // ---- 6. cerrar y entregar ---------------------------------------------------------------------------------------------------
  private async cerrarYEntregar(): Promise<ResultadoDirigir> {
    await this.asentar();
    await this.medirReservadasFinal();
    const huellaDespues = await huellaIntegridad(this.carpeta);
    const sep = separarMarcasDelMotor(this.huellaAntes, huellaDespues);
    const intacta = sep.reales.length === 0;
    const dif = this.sesion ? await this.diferencias().catch(() => ({ lista: [] as readonly Diferencia[], parche: "" })) : { lista: [] as readonly Diferencia[], parche: "" };
    const stats = estadisticasDeParche(dif.parche);
    const huellaDiff = createHash("sha256").update(dif.parche).digest("hex");

    // La fuerza final. Dentro de muestra se cuenta en bruto (lo que decide es la de fuera de muestra) y también sin las equivalentes que los dos dan por
    // tales, hasta un tope; esa cifra «ajustada» solo informa.
    const m = this.medidaFinal;
    const idsPedidos = new Set<string>();
    if (m) {
      const vivas = new Set(this.vivasDe(m).map((r) => r.id));
      for (const [etiqueta] of this.equivalentesAutora) {
        const rotura = this.etiquetas.roturaDe(etiqueta);
        if (rotura && vivas.has(rotura.id) && this.opinion.get(etiqueta)?.lector === "de-acuerdo") idsPedidos.add(rotura.id);
      }
    }
    const aj: FuerzaAjustada | undefined = m ? fuerzaAjustada(m, idsPedidos, this.liston) : undefined;
    const idsEq = new Set((aj?.equivalentes ?? []).map((r) => r.id));
    const equivalentes: FuerzaRecibo["equivalentes"] = [];
    if (m) {
      const vivas = new Set(this.vivasDe(m).map((r) => r.id));
      const tope = limiteDeEquivalentes(m.archivos.reduce((n, a) => n + a.juzgadas, 0));
      for (const [etiqueta, razon] of this.equivalentesAutora) {
        const rotura = this.etiquetas.roturaDe(etiqueta);
        if (!rotura || !vivas.has(rotura.id)) continue;
        const op = this.opinion.get(etiqueta) ?? { lector: "sin-opinion" as const };
        const cuenta = idsEq.has(rotura.id);
        equivalentes.push({ rotura: { ...rotura }, razonAutora: razon, lector: op.lector, ...(op.razon ? { razonLector: op.razon } : {}), cuenta, ...(op.lector === "de-acuerdo" && !cuenta ? { nota: `pasa del tope: solo se pueden dar por equivalentes ${tope} ${tope === 1 ? "rotura" : "roturas"} (la décima parte de las juzgadas)` } : {}) });
      }
    }

    const v = this.ultimaVerificacion;
    const errorDeLaIA = this.ultimoFin && ["error", "cancelada", "cortada", "interrumpido"].includes(this.ultimoFin.motivo);
    const pruebasVeredicto: "comprobado" | "no-paso" | "sin-comprobar" = errorDeLaIA ? "no-paso" : v?.veredicto ?? "sin-comprobar";
    const sinCambio = dif.lista.length === 0;
    const pruebasResumen = errorDeLaIA ? `La IA no terminó (${this.ultimoFin!.motivo}${this.ultimoFin!.detalle ? `: ${this.ultimoFin!.detalle}` : ""}).` : sinCambio && pruebasVeredicto === "comprobado" ? "Pasan, pero la IA no cambió nada." : (v?.resumen ?? "no se pudo comprobar");
    const sinContestar = this.objeciones.filter((x) => x.estado === "sin-contestar").length;
    const excluidas = v ? await leerExcluidas(this.carpeta, v.comprobaciones.map((c) => c.orden)).catch(() => [] as string[]) : [];
    const delVeredicto = (a: readonly { archivo: string; veredicto: import("../fuerza/index.js").VeredictoListon; porcentaje: number | null }[], arch: readonly { archivo: string; juzgadas: number }[]) =>
      a.map((x) => ({ archivo: x.archivo, veredicto: x.veredicto, porcentaje: x.porcentaje, juzgadas: arch.find((y) => y.archivo === x.archivo)?.juzgadas ?? 0 }));
    const veredicto = decidirVeredicto({
      liston: this.liston,
      pruebas: { veredicto: sinCambio && pruebasVeredicto === "comprobado" ? "no-paso" : pruebasVeredicto, resumen: pruebasResumen, excluidas },
      fuerza: aj ? delVeredicto(aj.veredicto.archivos, aj.ajustada) : null,
      fueraDeMuestra: this.reservadaDespues ? delVeredicto(this.reservadaDespues.veredicto.archivos, this.reservadaDespues.archivos) : null,
      lector: { ejecutado: this.lectura.ok, objecionesSinContestar: sinContestar, mismaCasa: this.lectura.hecha ? this.lectura.hecha.mismaCasa : null },
      carpetaIntacta: intacta, marcasDelMotor: sep.toleradas.map((t) => t.slice(t.indexOf(":") + 2)), cachesAjenas: sep.ajenas.map((t) => t.slice(t.indexOf(":") + 2)),
    });

    // Los totales: solo se suman si de cada paso hay dato; si falta alguno, se dice cuál.
    const sumar = (f: (i: IntentoRecibo) => Dato<number>, que: string): Dato<number> => {
      let s = 0, faltan = 0;
      for (const i of this.intentos) { const x = f(i); if (esSinDato(x)) faltan++; else s += x; }
      return faltan === 0 ? s : sinDato(`${faltan} ${faltan === 1 ? "paso no tiene" : "pasos no tienen"} ${que}`);
    };
    let fichasTot: Uso = USO_VACIO, faltanFichas = 0;
    for (const i of this.intentos) { if (esSinDato(i.fichas)) faltanFichas++; else fichasTot = sumarUso(fichasTot, i.fichas as Uso); }
    const duracionMs = Date.now() - this.t0;

    const rotasDeCambio = (r: ReciboVerificacion | undefined) => (r?.comprobaciones ?? []).map((c) => ({ nombre: c.nombre, orden: c.orden, estado: c.estado, paso: c.paso, ms: c.ms, codigo: c.codigo }));
    const ultimoEp = this.episodios.at(-1);
    const arregloTotal = this.episodios.reduce((n, e) => n + (e.arregloFin?.intentos ?? 0), 0);
    const permisos: Dato<{ politica: number; persona: number; denegadas: number }> = this.episodios.length === 0 ? sinDato("no hubo ningún turno de IA") : this.episodios.reduce((a, e) => ({ politica: a.politica + e.permisos.politica, persona: a.persona + e.permisos.persona, denegadas: a.denegadas + e.permisos.denegadas }), { politica: 0, persona: 0, denegadas: 0 });

    // Cuántas roturas posibles había en el archivo y si lo medido es solo una muestra: sale de la medida donde se eligieron, no de la que repite las mismas.
    const archivoR = (a: Parameters<typeof archivoRecibo>[0]) => archivoRecibo(a, this.candidatasPorArchivo.get(a.archivo));
    const fueraDeMuestra: FuerzaRecibo["fueraDeMuestra"] = this.reservadaDespues
      ? fueraDeMuestraRecibo({
        ...(this.reservadaAntes ? { antes: this.reservadaAntes } : {}), despues: this.reservadaDespues, info: this.infoReservadas, liston: this.liston,
        semilla: this.o.semilla ?? SEMILLA_POR_DEFECTO, tope: this.o.tope ?? TOPE_POR_DEFECTO,
        motivoSinAntes: this.esCambiar ? "al cambiar código no hay una carpeta de antes con las mismas líneas" : "no se midió fuera de muestra antes de empezar",
      })
      : sinDato(this.motivoSinReservada);
    const antesAgregado = this.medidaAntes && m ? { archivos: this.medidaAntes.archivos.map((a) => archivoR(a)), veredicto: this.medidaAntes.veredicto.global } : undefined;
    const fuerza: ReciboDirigir["comprobacion"]["fuerza"] = aj && m
      ? {
        liston: this.liston, antesEs: this.antesEs,
        antes: antesAgregado ?? sinDato(this.esCambiar ? "el cambio llegó con el verde ya en el listón o sin una medida previa" : "no hubo medida previa"),
        despues: { bruta: aj.bruta.map((a) => archivoR(a)), ajustada: aj.ajustada.map((a) => archivoR(a)), veredicto: { liston: this.liston, global: m.veredicto.global, archivos: m.veredicto.archivos.map((a) => ({ ...a })) } },
        fueraDeMuestra,
        vivas: this.vivasDe(m).filter((r) => !idsEq.has(r.id)).map((r) => { const e = this.etiquetas.etiquetaDe(r.id); const razon = e ? this.equivalentesAutora.get(e) : undefined; return { rotura: { ...r }, ...(razon ? { razonAutora: razon } : {}) }; }),
        equivalentes,
        mediciones: [...this.mediciones],
      }
      : sinDato(!this.sesion ? "no se llegó a hacer ningún cambio" : errorDeLaIA ? "la IA no terminó, así que no hay cambio que medir" : pruebasVeredicto !== "comprobado" ? "las pruebas no pasaron, así que no se midió la fuerza del verde" : this.esCambiar && !m ? "el cambio no tocó ningún archivo de código TypeScript o JavaScript" : "no se pudo medir");

    const sig = this.sesion ? this.siguienteIA() : undefined;
    const vivasQuedan = fuerza && !esSinDato(fuerza) ? fuerza.vivas.length : 0;
    const cuerpo: Omit<ReciboSinHuella, "resumenEnLlano"> = {
      version: VERSION_RECIBO as 2,
      id: this.id,
      creado: new Date().toISOString(),
      objetivo: { texto: this.o.objetivo, clase: this.o.clase, carpeta: this.carpeta, archivos: [...this.archivosMedir], liston: this.liston, intentosMax: this.intentosMax },
      criterio: { liston: this.liston, condiciones: REGLA_VEREDICTO.condiciones.map((c) => ({ ...c })), niveles: REGLA_VEREDICTO.niveles.map((n) => ({ ...n })) },
      reparto: this.reparto
        ? { elegida: this.intentos[0]?.modelo ?? this.reparto.elegida, motivo: this.reparto.motivo, descartadas: this.reparto.descartadas.map((d) => ({ id: d.id, porque: d.porque, ...(d.ids ? { ids: [...d.ids] } : {}) })), escalera: [...this.reparto.escalera], subidas: [...this.subidas] }
        : { elegida: null, motivo: "No se llegó a elegir una IA.", descartadas: [], escalera: [], subidas: [] },
      intentos: this.intentos.map((i, k) => ({ ...i, n: k + 1 })),
      cambio: {
        archivos: stats.archivos.map((a) => ({ ruta: a.ruta, tipo: dif.lista.find((d) => d.ruta === a.ruta)?.tipo ?? "modificado", esPrueba: esArchivoDePrueba(a.ruta), anadidas: a.anadidas, quitadas: a.quitadas })),
        anadidas: stats.anadidas, quitadas: stats.quitadas, huellaDiff, rutaDiff: "cambio.diff",
      },
      comprobacion: {
        pruebas: {
          veredicto: pruebasVeredicto, resumen: pruebasResumen, origenPlan: this.origenPlan || "auto",
          ordenes: rotasDeCambio(v),
          avisos: [
            ...(v?.avisos ?? []),
            ...(v?.ignoradas ?? []).map((x) => `configuración que la tarea añadió y no se usó: ${x}`),
            ...this.advertenciasGuardian,
          ],
          excluidas,
          arreglo: arregloTotal > 0 && ultimoEp ? { intentos: arregloTotal, resultado: ultimoEp.arregloFin?.resultado ?? "sin dato", motivo: ultimoEp.arregloFin?.motivo ?? "" } : null,
        },
        fuerza,
        integridad: { carpetaIntacta: intacta, entradas: this.huellaAntes.entradas, huellaAntes: this.huellaAntes.sha256, huellaDespues: huellaDespues.sha256, cambios: sep.reales, toleradas: sep.toleradas, ajenas: sep.ajenas },
        guardas: this.guardas.map((g) => ({ ...g, violaciones: g.violaciones.map((x) => ({ ...x })), restauradas: [...g.restauradas] })),
      },
      lector: {
        ejecutado: this.lectura.ok, vioElCodigo: this.lectura.ok && this.vioCodigo, modelo: this.lectura.hecha?.modelo ?? null, casa: this.lectura.hecha?.casa ?? null, mismaCasa: this.lectura.hecha ? this.lectura.hecha.mismaCasa : null,
        rondas: [...this.rondasLector], objeciones: this.objeciones.map((x) => ({ ...x })), intentosFallidos: this.lectura.fallidos.map((f) => ({ ...f })), nota: this.lectura.nota,
      },
      permisos,
      totales: {
        costeListaUSD: sumar((i) => i.costeLista, "coste a precio de lista"), costePagadoUSD: sumar((i) => i.costePagadoUSD, "coste pagado"), duracionMs,
        llamadas: sumar((i) => i.llamadas, "número de llamadas"),
        fichas: faltanFichas === 0 ? fichasTot : sinDato(`${faltanFichas} ${faltanFichas === 1 ? "paso no dio" : "pasos no dieron"} sus fichas`),
      },
      veredicto: { nivel: veredicto.nivel, titulo: veredicto.titulo, margen: veredicto.margen, razones: veredicto.razones.map((r) => ({ ...r })) },
      decisiones: construirDecisiones({
        id: this.id, datos: this.o.datos, datosExplicitos: this.o.datosExplicitos === true, liston: this.liston, hayCopia: this.sesion !== "", sinCambio,
        veredicto, errorDeLaIA: Boolean(errorDeLaIA), vivasQuedan, sinContestar, siguienteIA: sig,
      }),
      rastro: {
        sesion: this.sesion || "(ninguna)", copia: this.rutaCopia || "(ninguna)", datos: path.resolve(this.o.datos), salida: this.carpetaSalida, versionRecibo: VERSION_RECIBO,
        motor: `${NOMBRE_SERVIDOR} ${VERSION_SERVIDOR}`, plataforma: `${process.platform} ${process.arch} · node ${process.version}`,
        tablaPrecios: { fecha: FECHA_TABLA_PRECIOS, fuente: FUENTE_TABLA_PRECIOS, contraste: CONTRASTE_TABLA_PRECIOS, nota: NOTA_CONTRASTE_PRECIOS },
        ...((this.o.anterior ?? this.o.continuar?.anterior.id) ? { anterior: (this.o.anterior ?? this.o.continuar?.anterior.id)! } : {}),
      },
    };
    const sellado = sellarRecibo({ ...cuerpo, resumenEnLlano: resumenEnLlano(cuerpo) });
    await mkdir(this.carpetaSalida, { recursive: true });
    const json = path.join(this.carpetaSalida, "recibo.json");
    const html = path.join(this.carpetaSalida, "recibo.html");
    const diff = path.join(this.carpetaSalida, "cambio.diff");
    const sarif = path.join(this.carpetaSalida, "recibo.sarif.json");
    const intoto = path.join(this.carpetaSalida, "recibo.intoto.json");
    const a2ui = path.join(this.carpetaSalida, "recibo.a2ui.json");
    await writeFile(diff, dif.parche);
    await writeFile(json, `${JSON.stringify(sellado, null, 2)}\n`);
    await writeFile(html, paginaDelRecibo(sellado));
    await writeFile(sarif, `${JSON.stringify(reciboASarif(sellado), null, 2)}\n`);
    await writeFile(intoto, `${JSON.stringify(reciboAInToto(sellado), null, 2)}\n`);
    await writeFile(a2ui, `${JSON.stringify(reciboASuperficieA2UI(sellado), null, 2)}\n`);
    // Aprendizaje recursivo: registra el recibo verificado en `<datos>/libro-empirico.jsonl` (o en el libro inyectado).
    // Si el libro es el del disco, se recarga justo antes de registrar para evitar lost updates entre corridas concurrentes.
    if (this.o.libroEmpirico !== false && !this.libroCorrupto) {
      try {
        const libro = this.o.libroEmpirico instanceof LibroEmpiricoModelos
          ? this.o.libroEmpirico
          : LibroEmpiricoModelos.cargar(this.rutaLibroEmpirico());
        libro.registrarRecibo(sellado);
        this.libroEmpirico = libro;
      } catch {
        // Nunca impide entregar el recibo sellado si fallara la persistencia secundaria del libro.
      }
    }
    if (this.clienteMente && this.idsMemoria.length > 0) {
      await this.clienteMente.darFeedback({
        ids: this.idsMemoria,
        util: sellado.veredicto.nivel === "comprobado-con-fuerza",
        consulta: this.o.objetivo,
        motor: this.modeloActual,
      }).catch(() => undefined);
    }
    // Un puntero en los datos, para que las subórdenes encuentren el recibo por su id aunque la salida esté en otro sitio.
    const dirRecibos = path.join(this.o.datos, "dirigir", this.id);
    if (path.resolve(dirRecibos) !== this.carpetaSalida) { await mkdir(dirRecibos, { recursive: true }); await writeFile(path.join(dirRecibos, "ubicacion.json"), JSON.stringify({ salida: this.carpetaSalida })); }
    return {
      recibo: sellado,
      carpetaSalida: this.carpetaSalida,
      rutas: { json, html, diff, sarif, intoto, a2ui },
      ...(this.puntosGitTomados.length > 0 ? { puntosGit: [...this.puntosGitTomados] } : {}),
      ...(this.bloqueMemoria ? { memoriaInyectada: true } : {}),
      ...(this.ultimoSelloGuardian ? { selloGuardian: this.ultimoSelloGuardian } : {}),
      ...(this.advertenciasGuardian.length > 0 ? { advertenciasGuardian: [...this.advertenciasGuardian] } : {}),
    };
  }
}

function mensajeRechazoGuardianCambiar(violaciones: readonly Violacion[], restauradas: readonly string[]): string {
  return [
    "El guardián inmutable de exámenes rechazó este intento. Motivos:",
    ...violaciones.map((v) => `- ${v.ruta}: ${v.detalle}`),
    "",
    restauradas.length > 0 ? `Para proteger el arnés de verificación, restauré: ${restauradas.join(", ")}.` : "No se dejó nada fuera de sitio.",
    "En modo cambiar puedes editar el código fuente y añadir o ampliar pruebas, pero no alterar la configuración del corredor ni debilitar, borrar o saltar pruebas base existentes.",
  ].join("\n");
}

const nombreCorto = (id: string): string => (id.startsWith("claude-code/") ? id.slice("claude-code/".length).replace(/^./, (c) => c.toUpperCase()) : id);

/** El flujo de «dirigir» de punta a punta. Devuelve el recibo; no aplica nada. */
export async function dirigir(o: OpcionesDirigir): Promise<ResultadoDirigir> {
  return new Corrida(o).correr();
}
