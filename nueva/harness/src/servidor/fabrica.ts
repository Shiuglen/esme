// Fábrica de turnos: dado un nombre de modelo, construye el flujo de eventos de UN turno. El servidor no sabe de proveedores:
// esta pieza (inyectable) los une. La de por defecto sabe del modelo falso (sin red ni clave) y de los modelos reales de pi.
import type { Aprobador, ColaRumbo, Coste, Evento, Herramienta, MensajeModelo, Politica, SesionPersistente, Uso } from "../contratos/index.js";
import { guionAprende, guionEscribirNota, guionIntentarSalir, proveedorFalso, type Guion } from "../falsos/index.js";
import { ejecutarTurno, resumirConProveedor, type OpcionesReintento } from "../nucleo/index.js";

export type ArgsTurno = {
  readonly modelo: string;
  readonly tarea: string;
  readonly sesion: SesionPersistente;
  /** La copia aislada donde trabajan las herramientas. */
  readonly carpeta: string;
  readonly politica: Politica;
  readonly aprobador: Aprobador;
  readonly plazoAprobacionMs: number;
  readonly herramientas: readonly Herramienta<never>[];
  readonly senal: AbortSignal;
  /** Nivel de razonamiento pedido (uno de los `niveles` del modelo), si la persona lo fijó. */
  readonly razonamiento?: string;
  /** Lo que la persona dice con la tarea en marcha. */
  readonly rumbo?: ColaRumbo;
  /** Las instrucciones de trabajo de este turno (dónde trabaja, con qué, cómo se le va a comprobar). */
  readonly sistema?: string;
};

/** Una opción del catálogo: un modelo con lo que el cliente necesita para elegir. */
export type ModeloOpcion = {
  readonly id: string;
  readonly proveedor?: string;
  readonly razonamiento: boolean;
  /** Niveles de razonamiento que admite (vacío si no razona). */
  readonly niveles: readonly string[];
  readonly ventana?: number;
  /** Dólares por millón de fichas. */
  readonly precio?: { readonly entradaPorMillon: number; readonly salidaPorMillon: number };
};

export type ArgsResumen = { readonly modelo: string; readonly mensajes: readonly MensajeModelo[]; readonly instruccion: string; readonly senal: AbortSignal };
export type ResultadoResumen = { readonly resumen: string; readonly uso: Uso; readonly coste: Coste; readonly error?: string };

export interface FabricaTurnos {
  /** Devuelve un texto si el modelo no se puede usar (se comprueba ANTES de crear la sesión y la copia). */
  validar(modelo: string): string | undefined;
  crear(a: ArgsTurno): Promise<AsyncGenerator<Evento, unknown>>;
  /** Modelos que sabe construir, con sus niveles de razonamiento y precio. */
  catalogo?(filtro: { buscar?: string; limite?: number }): Promise<readonly ModeloOpcion[]> | readonly ModeloOpcion[];
  /** Resume una conversación con ese modelo (compactación). Sin esto, no se compacta. */
  resumir?(a: ArgsResumen): Promise<ResultadoResumen>;
}

export const NIVELES_RAZONAMIENTO = ["off", "minimal", "low", "medium", "high", "xhigh"] as const;

/** Fábrica con modelos falsos guionados: `guiones[modelo]`. Para pruebas y para `esme-servidor --falso`. */
export function fabricaFalsa(guiones: Readonly<Record<string, Guion>>, extra: { catalogo?: readonly ModeloOpcion[]; reintentos?: OpcionesReintento } = {}): FabricaTurnos {
  return {
    catalogo: ({ buscar, limite } = {}) => (extra.catalogo ?? Object.keys(guiones).map((id): ModeloOpcion => ({ id, razonamiento: false, niveles: [] })))
      .filter((m) => !buscar || m.id.includes(buscar)).slice(0, limite ?? 200),
    async resumir(a) { return resumirConProveedor(proveedorFalso(guiones[a.modelo]!), { ...a, modelo: "falso-1" }); },
    validar: (m) => (Object.hasOwn(guiones, m) ? undefined : `modelo falso desconocido: ${m} (hay: ${Object.keys(guiones).join(", ")})`),
    async crear(a) {
      const guion = guiones[a.modelo]!;
      return ejecutarTurno({ proveedor: proveedorFalso(guion), modelo: "falso-1", herramientas: a.herramientas, politica: a.politica, aprobador: a.aprobador, plazoAprobacionMs: a.plazoAprobacionMs, sesion: a.sesion, carpeta: a.carpeta, ...(a.sistema ? { sistema: a.sistema } : {}), ...(a.rumbo ? { rumbo: a.rumbo } : {}), ...(extra.reintentos ? { reintentos: extra.reintentos } : {}) }, a.tarea, a.senal);
    },
  };
}

const entrecomillar = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** Guion «lento»: una orden aislada que tarda, para enseñar cancelar y cortar. */
export const guionLento = (marca = "ESME-LENTO"): Guion => (p) => {
  const n = p.mensajes.filter((m) => m.rol === "herramienta").length;
  return n === 0 ? { texto: "Voy a esperar.", llamadas: [{ id: "l1", herramienta: "ejecutar", parametros: { command: `sleep 30; echo ${entrecomillar(marca)}` } }] } : { texto: "Listo (modelo falso)." };
};

export type OpcionesFabricaPorDefecto = {
  /** Admite `falso`, `falso:nota`, `falso:aprende`, `falso:fuera` y `falso:lento`. */
  readonly falso?: boolean;
  /** Carpeta fuera de la copia donde `falso:fuera` intenta escribir. */
  readonly fueraDeLaCopia?: string;
  /** Claude Code oficial con la sesión de la persona (`claude-code/haiku`, `claude-code/sonnet`…). `false` lo quita del todo. */
  readonly claudeCode?: false | { readonly ejecutable?: string; readonly entorno?: NodeJS.ProcessEnv; readonly sinSandboxBash?: boolean };
  /** OpenCode oficial (`opencode acp`) con las cuentas que la persona guardó en él: `opencode/<modelo de OpenCode>`. `false` lo quita.
   *  `lanzador`: por defecto dentro de la caja de Esme; `modelos`: lista fija (pruebas) en vez de preguntar al programa. */
  readonly opencode?: false | { readonly ejecutable?: string; readonly entorno?: NodeJS.ProcessEnv; readonly lanzador?: import("../motores/aislar-motor.js").Lanzador; readonly modelos?: readonly string[] };
  /** Gemini CLI oficial (`gemini --acp --policy <toml>`) aislado con `--policy` derivado de `politica-real`. `false` lo quita. */
  readonly gemini?: false | {
    readonly ejecutable?: string;
    readonly entorno?: NodeJS.ProcessEnv;
    readonly lanzador?: import("../motores/aislar-motor.js").Lanzador;
    readonly modelos?: readonly string[];
    readonly reglasPolitica?: readonly import("../politica/reglas.js").ReglaPrefijo[];
    readonly dirPoliticaBase?: string;
  };
  /** Qwen Code oficial (`qwen --acp`) OBLIGATORIAMENTE envuelto en `AislamientoBwrap`. `false` lo quita. */
  readonly qwen?: false | {
    readonly ejecutable?: string;
    readonly entorno?: NodeJS.ProcessEnv;
    readonly aislamiento?: import("../aislamiento/bwrap.js").AislamientoBwrap;
    readonly lanzador?: import("../motores/aislar-motor.js").Lanzador;
    readonly permitirLanzadorPruebas?: boolean;
    readonly modelos?: readonly string[];
    readonly maxWallTimeSegundos?: number;
    readonly maxToolCalls?: number;
    readonly guardiaExterna?: import("../motores/acp/qwen.js").GuardiaExternaQwen;
  };
};

// «opencode-cli» y no «opencode»: ese nombre ya es un proveedor por clave (OpenCode Zen) en el catálogo de pi.
export const PROVEEDOR_OPENCODE = "opencode-cli";
export const PROVEEDOR_GEMINI_CLI = "gemini-cli";
export const PROVEEDOR_QWEN_CODE = "qwen-code";
export const MODELOS_GEMINI_CLI = ["gemini-2.5-pro", "gemini-2.5-flash"] as const;
export const MODELOS_QWEN_CODE = ["qwen3-coder-plus", "qwen3-coder-flash", "coder-model"] as const;

const ID_MODELO_MOTOR_SEGURO = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,127}$/;

/** Valida estrictamente el identificador de modelo para motores CLI/ACP evitando inyección de flags (`--...`), traversal (`..`) o caracteres de control. */
export function validarIdModeloMotor(proveedor: string, idModelo: string): string | undefined {
  if (
    !idModelo ||
    idModelo.startsWith("-") ||
    idModelo.includes("..") ||
    /[\0\r\n\s;|&`$()<>\\'"]/.test(idModelo) ||
    !ID_MODELO_MOTOR_SEGURO.test(idModelo)
  ) {
    return `modelo no válido para ${proveedor}: ${idModelo} (solo alfanumérico y . _ : @ / - sin prefijo '-' ni '..')`;
  }
  return undefined;
}

/** De todo lo que ofrece el OpenCode de la persona, lo que Esme enseña: sus modelos gratuitos (DeepSeek primero) y, si los tiene,
 *  el Grok y el Gemini más recientes (esos van por la cuenta que la persona guardó en OpenCode y pueden costarle). */
export function elegirModelosOpenCode(todos: readonly string[]): string[] {
  const gratis = todos.filter((m) => /^opencode\/.+free$/.test(m)).sort((a, b) => Number(/deepseek/.test(b)) - Number(/deepseek/.test(a)));
  const ultimo = (r: RegExp) => todos.filter((m) => r.test(m)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).at(-1);
  const grok = ultimo(/^openrouter\/x-ai\/grok-[\d.]+$/);
  const gemini = todos.find((m) => m === "openrouter/google/gemini-4-neon") ?? ultimo(/^openrouter\/google\/gemini-[\d.]+-(pro|flash)$/);
  return [...gratis.slice(0, 3), ...(grok ? [grok] : []), ...(gemini ? [gemini] : [])];
}

let modelosOpenCode: { en: number; lista: string[] } | undefined;
async function listarOpenCode(ejecutable: string, entorno: NodeJS.ProcessEnv): Promise<string[]> {
  if (modelosOpenCode && Date.now() - modelosOpenCode.en < 10 * 60_000) return modelosOpenCode.lista;
  const { execFile } = await import("node:child_process");
  const salida = await new Promise<string>((res) => execFile(ejecutable, ["models"], { timeout: 20_000, env: entorno as NodeJS.ProcessEnv, maxBuffer: 4_000_000 }, (_e, out) => res(String(out ?? ""))));
  const lista = elegirModelosOpenCode(salida.split("\n").map((l) => l.trim()).filter((l) => /^[\w.~-]+\/\S+$/.test(l)));
  if (lista.length > 0) modelosOpenCode = { en: Date.now(), lista };
  return lista;
}

/** Los modelos que se ofrecen por Claude Code oficial: alias que el binario resuelve al modelo vigente del plan de la persona. */
export const MODELOS_CLAUDE_CODE = ["haiku", "sonnet", "opus"] as const;
export const PROVEEDOR_CLAUDE_CODE = "claude-code";

export function fabricaPorDefecto(o: OpcionesFabricaPorDefecto = {}): FabricaTurnos {
  const falsos: Record<string, Guion> = o.falso
    ? { falso: guionEscribirNota(), "falso:nota": guionEscribirNota(), "falso:aprende": guionAprende(), "falso:fuera": guionIntentarSalir(o.fueraDeLaCopia ?? "/var/tmp/esme-FUERA-DE-LA-COPIA.txt"), "falso:lento": guionLento(`ESME-LENTO-${process.pid}`) }
    : {};
  const delFalso = fabricaFalsa(falsos);
  return {
    validar(m) {
      if (m.startsWith("falso")) return o.falso ? delFalso.validar(m) : "los modelos falsos no están activados (arranca el servidor con --falso)";
      if (!/^[^/\s]+\/[^\s]+$/.test(m)) {
        return `modelo no válido: ${m} (usa proveedor/id, p. ej. deepseek/deepseek-chat)`;
      }
      const corte = m.indexOf("/");
      const prov = m.slice(0, corte);
      const idModelo = m.slice(corte + 1);
      if (
        prov === PROVEEDOR_CLAUDE_CODE ||
        prov === PROVEEDOR_OPENCODE ||
        prov === PROVEEDOR_GEMINI_CLI ||
        prov === PROVEEDOR_QWEN_CODE
      ) {
        return validarIdModeloMotor(prov, idModelo);
      }
      return undefined;
    },
    async catalogo({ buscar, limite } = {}) {
      const falsos = o.falso ? await delFalso.catalogo!({ buscar, limite }) : [];
      await import("../adaptadores/pi/sin-telemetria.js");
      const { crearModelosPi } = await import("../adaptadores/pi/proveedor.js");
      const todos = await crearModelosPi().getModels();
      // Claude por su programa oficial: solo si está instalado. Sin precio: va con la suscripción de la persona.
      const { buscarEjecutable: buscarBin } = await import("../motores/aislar-motor.js");
      const cc = o.claudeCode === false ? undefined : (o.claudeCode?.ejecutable ?? buscarBin("claude", (o.claudeCode?.entorno ?? process.env).PATH ?? ""));
      const deClaude = cc ? MODELOS_CLAUDE_CODE.map((m): ModeloOpcion => ({ id: `${PROVEEDOR_CLAUDE_CODE}/${m}`, proveedor: PROVEEDOR_CLAUDE_CODE, razonamiento: true, niveles: [] })).filter((m) => !buscar || m.id.includes(buscar)) : [];
      // OpenCode oficial: solo si está instalado; los modelos se le preguntan a él.
      const oc = o.opencode === false ? undefined : (o.opencode?.ejecutable ?? buscarBin("opencode", (o.opencode?.entorno ?? process.env).PATH ?? ""));
      const deOpenCode = oc ? (o.opencode && o.opencode.modelos ? [...o.opencode.modelos] : await listarOpenCode(oc, (o.opencode ? o.opencode.entorno : undefined) ?? process.env).catch(() => []))
        .map((m): ModeloOpcion => ({ id: `${PROVEEDOR_OPENCODE}/${m}`, proveedor: PROVEEDOR_OPENCODE, razonamiento: false, niveles: [] })).filter((m) => !buscar || m.id.includes(buscar)) : [];
      // Gemini CLI oficial (`gemini --acp --policy`): solo si está instalado.
      const gm = o.gemini === false ? undefined : (o.gemini?.ejecutable ?? buscarBin("gemini", (o.gemini?.entorno ?? process.env).PATH ?? ""));
      const deGemini = gm
        ? (o.gemini && o.gemini.modelos ? [...o.gemini.modelos] : [...MODELOS_GEMINI_CLI])
            .filter((m) => validarIdModeloMotor(PROVEEDOR_GEMINI_CLI, m) === undefined)
            .map((m): ModeloOpcion => ({ id: `${PROVEEDOR_GEMINI_CLI}/${m}`, proveedor: PROVEEDOR_GEMINI_CLI, razonamiento: true, niveles: [] }))
            .filter((m) => !buscar || m.id.includes(buscar))
        : [];
      // Qwen Code oficial (`qwen --acp`, obligatorio en `AislamientoBwrap`): solo si está instalado.
      const qw = o.qwen === false ? undefined : (o.qwen?.ejecutable ?? buscarBin("qwen", (o.qwen?.entorno ?? process.env).PATH ?? ""));
      const deQwen = qw
        ? (o.qwen && o.qwen.modelos ? [...o.qwen.modelos] : [...MODELOS_QWEN_CODE])
            .filter((m) => validarIdModeloMotor(PROVEEDOR_QWEN_CODE, m) === undefined)
            .map((m): ModeloOpcion => ({ id: `${PROVEEDOR_QWEN_CODE}/${m}`, proveedor: PROVEEDOR_QWEN_CODE, razonamiento: true, niveles: [] }))
            .filter((m) => !buscar || m.id.includes(buscar))
        : [];
      const reales = todos
        .map((m): ModeloOpcion => ({
          id: `${m.provider}/${m.id}`, proveedor: m.provider, razonamiento: m.reasoning === true, niveles: m.reasoning === true ? [...NIVELES_RAZONAMIENTO] : [],
          ventana: m.contextWindow, precio: { entradaPorMillon: m.cost.input, salidaPorMillon: m.cost.output },
        }))
        .filter((m) => !buscar || m.id.includes(buscar));
      return [...falsos, ...deClaude, ...deOpenCode, ...deGemini, ...deQwen, ...reales].slice(0, limite ?? 200);
    },
    async resumir(a) {
      if (a.modelo.startsWith("falso")) return delFalso.resumir!(a);
      await import("../adaptadores/pi/sin-telemetria.js");
      const { crearModelosPi, crearProveedorPi } = await import("../adaptadores/pi/proveedor.js");
      const [prov, ...resto] = a.modelo.split("/");
      return resumirConProveedor(crearProveedorPi({ idProveedor: prov!, models: crearModelosPi() }), { ...a, modelo: resto.join("/") });
    },
    async crear(a) {
      if (a.modelo.startsWith("falso")) return delFalso.crear(a);
      if (a.modelo.startsWith(`${PROVEEDOR_CLAUDE_CODE}/`)) {
        if (o.claudeCode === false) throw new Error("Claude Code no está activado en este servidor");
        // El binario oficial, con la sesión de la persona. Esme no ve ni toca la credencial.
        const { ejecutarTurnoClaudeCode } = await import("../motores/claude-code/turno.js");
        const alias = a.modelo.slice(PROVEEDOR_CLAUDE_CODE.length + 1);
        const errAlias = validarIdModeloMotor(PROVEEDOR_CLAUDE_CODE, alias);
        if (errAlias) throw new Error(errAlias);
        return ejecutarTurnoClaudeCode({ ...(alias && alias !== "plan" ? { modelo: alias } : {}), sesion: a.sesion, carpeta: a.carpeta, politica: a.politica, aprobador: a.aprobador,
          plazoAprobacionMs: a.plazoAprobacionMs, ...(a.sistema ? { sistema: a.sistema } : {}), ...(a.rumbo ? { rumbo: a.rumbo } : {}), ...(o.claudeCode ?? {}) }, a.tarea, a.senal);
      }
      if (a.modelo.startsWith(`${PROVEEDOR_OPENCODE}/`)) {
        if (o.opencode === false) throw new Error("OpenCode no está activado en este servidor");
        const modeloOc = a.modelo.slice(PROVEEDOR_OPENCODE.length + 1);
        const errOc = validarIdModeloMotor(PROVEEDOR_OPENCODE, modeloOc);
        if (errOc) throw new Error(errOc);
        // El programa oficial, con las cuentas que la persona guardó en él, dentro de la caja de Esme.
        const { ejecutarTurnoAcp } = await import("../motores/acp/turno.js");
        const { buscarEjecutable, instalacionDe, lanzadorAislado } = await import("../motores/aislar-motor.js");
        const { entornoDeMotor } = await import("../motores/entorno-motor.js");
        const origen = o.opencode?.entorno ?? process.env;
        const exe = o.opencode?.ejecutable ?? buscarEjecutable("opencode", origen.PATH ?? "");
        if (!exe) throw new Error("No encuentro OpenCode en esta computadora.");
        const home = origen.HOME ?? (await import("node:os")).homedir();
        const path = await import("node:path");
        const nodo = buscarEjecutable("node", origen.PATH ?? "");
        const inst = [instalacionDe(exe), ...(nodo ? [instalacionDe(nodo)] : [])];
        const { entorno } = entornoDeMotor(origen, { home });
        entorno.PATH = [...new Set([...inst.flatMap((i) => i.binarios), "/usr/local/bin", "/usr/bin", "/bin"])].join(path.delimiter);
        const lanzador = o.opencode?.lanzador ?? lanzadorAislado(new (await import("../aislamiento/bwrap.js")).AislamientoBwrap());
        return ejecutarTurnoAcp({
          argv: [exe, "acp"], nombre: "OpenCode", modelo: modeloOc, sesion: a.sesion, carpeta: a.carpeta, politica: a.politica, aprobador: a.aprobador,
          plazoAprobacionMs: a.plazoAprobacionMs, lanzador, entorno, lectura: inst.flatMap((i) => i.lectura),
          estado: [".local/share/opencode", ".config/opencode", ".cache/opencode", ".local/state/opencode"].map((d) => path.join(home, d)),
          ...(a.sistema ? { sistema: a.sistema } : {}), ...(a.rumbo ? { rumbo: a.rumbo } : {}),
        }, a.tarea, a.senal);
      }
      if (a.modelo.startsWith(`${PROVEEDOR_GEMINI_CLI}/`)) {
        if (o.gemini === false) throw new Error("Gemini CLI no está activado en este servidor");
        const modeloGm = a.modelo.slice(PROVEEDOR_GEMINI_CLI.length + 1);
        const errGm = validarIdModeloMotor(PROVEEDOR_GEMINI_CLI, modeloGm);
        if (errGm) throw new Error(errGm);
        const { ejecutarTurnoAcp } = await import("../motores/acp/turno.js");
        const { prepararDependenciasGeminiAcp } = await import("../motores/acp/gemini.js");
        const { buscarEjecutable, lanzadorAislado } = await import("../motores/aislar-motor.js");
        const origen = o.gemini?.entorno ?? process.env;
        const exe = o.gemini?.ejecutable ?? buscarEjecutable("gemini", origen.PATH ?? "");
        if (!exe) throw new Error("No encuentro Gemini CLI (`gemini`) en esta computadora.");
        const lanzador = o.gemini?.lanzador ?? lanzadorAislado(new (await import("../aislamiento/bwrap.js")).AislamientoBwrap());
        const { dependencias } = await prepararDependenciasGeminiAcp({
          ejecutable: exe,
          modelo: modeloGm,
          sesion: a.sesion,
          carpeta: a.carpeta,
          politica: a.politica,
          aprobador: a.aprobador,
          plazoAprobacionMs: a.plazoAprobacionMs,
          lanzador,
          entornoOrigen: origen,
          ...(a.sistema ? { sistema: a.sistema } : {}),
          ...(a.rumbo ? { rumbo: a.rumbo } : {}),
          opcionesPolitica: {
            ...(o.gemini?.reglasPolitica ? { reglas: o.gemini.reglasPolitica } : {}),
            ...(o.gemini?.dirPoliticaBase ? { dirBase: o.gemini.dirPoliticaBase } : {}),
          },
        });
        return ejecutarTurnoAcp(dependencias, a.tarea, a.senal);
      }
      if (a.modelo.startsWith(`${PROVEEDOR_QWEN_CODE}/`)) {
        if (o.qwen === false) throw new Error("Qwen Code no está activado en este servidor");
        const modeloQw = a.modelo.slice(PROVEEDOR_QWEN_CODE.length + 1);
        const errQw = validarIdModeloMotor(PROVEEDOR_QWEN_CODE, modeloQw);
        if (errQw) throw new Error(errQw);
        const { ejecutarTurnoAcp } = await import("../motores/acp/turno.js");
        const { prepararDependenciasQwenAcp } = await import("../motores/acp/qwen.js");
        const { buscarEjecutable } = await import("../motores/aislar-motor.js");
        const origen = o.qwen?.entorno ?? process.env;
        const exe = o.qwen?.ejecutable ?? buscarEjecutable("qwen", origen.PATH ?? "");
        if (!exe) throw new Error("No encuentro Qwen Code (`qwen`) en esta computadora.");
        const dependencias = await prepararDependenciasQwenAcp({
          ejecutable: exe,
          modelo: modeloQw,
          sesion: a.sesion,
          carpeta: a.carpeta,
          politica: a.politica,
          aprobador: a.aprobador,
          plazoAprobacionMs: a.plazoAprobacionMs,
          ...(o.qwen?.aislamiento ? { aislamiento: o.qwen.aislamiento } : {}),
          ...(o.qwen?.lanzador ? { lanzador: o.qwen.lanzador } : {}),
          ...(o.qwen?.permitirLanzadorPruebas !== undefined ? { permitirLanzadorPruebas: o.qwen.permitirLanzadorPruebas } : {}),
          ...(o.qwen?.maxWallTimeSegundos !== undefined ? { maxWallTimeSegundos: o.qwen.maxWallTimeSegundos } : {}),
          ...(o.qwen?.maxToolCalls !== undefined ? { maxToolCalls: o.qwen.maxToolCalls } : {}),
          ...(o.qwen?.guardiaExterna ? { guardiaExterna: o.qwen.guardiaExterna } : {}),
          entornoOrigen: origen,
          ...(a.sistema ? { sistema: a.sistema } : {}),
          ...(a.rumbo ? { rumbo: a.rumbo } : {}),
        });
        return ejecutarTurnoAcp(dependencias, a.tarea, a.senal);
      }
      // Modelo real: la clave se lee de la variable de entorno del proveedor, al usarla. Nunca llega al cliente.
      await import("../adaptadores/pi/sin-telemetria.js");
      const { crearModelosPi, mensajeSiFaltaClave } = await import("../adaptadores/pi/proveedor.js");
      const { ejecutarTurnoPi } = await import("../adaptadores/pi/bucle.js");
      const models = crearModelosPi();
      const [prov, ...resto] = a.modelo.split("/");
      const modelo = models.getModel(prov!, resto.join("/"));
      if (!modelo) throw new Error(`modelo no encontrado: ${a.modelo}`);
      const falta = await mensajeSiFaltaClave(models, modelo);
      if (falta) throw new Error(falta);
      return ejecutarTurnoPi({ models, modelo, herramientas: a.herramientas, politica: a.politica, aprobador: a.aprobador, plazoAprobacionMs: a.plazoAprobacionMs, sesion: a.sesion, carpeta: a.carpeta,
        ...(a.sistema ? { sistema: a.sistema } : {}), ...(a.rumbo ? { rumbo: a.rumbo } : {}), ...(a.razonamiento && a.razonamiento !== "off" ? { razonamiento: a.razonamiento as never } : {}),
      }, a.tarea, a.senal);
    },
  };
}
