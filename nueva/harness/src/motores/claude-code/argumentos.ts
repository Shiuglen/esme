// Los argumentos con los que Esme abre Claude Code (el binario oficial, sin modificar, con la sesión de la persona).
// Fuente de cada flag: code.claude.com/docs/en/cli-reference.md y headless.md (leídos el 16-nov-2026) y `claude --help` de la 2.1.319.
// `--permission-prompt-tool stdio` no está en la referencia (que documenta la forma MCP): es lo que pasa el SDK oficial de
// TypeScript cuando hay `canUseTool` (sdk.mjs 0.3.319: `q.push("--permission-prompt-tool=stdio")`). Con él, los permisos llegan
// como `control_request` `can_use_tool` por stdout y se contestan por stdin.
// Garantiza: NUNCA `--bare` (no lee la sesión de claude.ai, solo ANTHROPIC_API_KEY), ni `--dangerously-skip-permissions`,
// `--allow-dangerously-skip-permissions`, `bypassPermissions`, `--add-dir`, `--continue`, `--worktree`, `--bg` ni `--cloud`;
// siempre `--setting-sources user` salvo que se pida otra cosa (la copia puede traer `.claude/settings.json` con ganchos, `env`
// o `apiKeyHelper`, que `-p` ejecutaría sin preguntar: permissions.md, «What runs before you trust a folder») y siempre
// `--strict-mcp-config` (sin los `.mcp.json` de la copia).

import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";

export type Esfuerzo = "low" | "medium" | "high" | "xhigh" | "max";
export type FuenteAjustes = "user" | "project" | "local";

/** Lo que una tarea del Taller usa de Claude Code (la «mochila justa», medida en el PC de operador el 12-nov: 15.203 fichas por llamada
 *  en lugar de 61.384; app/src/main/genoma/genoma.ts). El binario ignora los nombres que no conoce. */
export const HERRAMIENTAS_DE_TRABAJO: readonly string[] = [
  "Bash", "PowerShell", "TaskOutput", "TaskStop", "BashOutput", "KillShell", "Read", "Glob", "Grep", "Edit", "MultiEdit", "Write",
  "NotebookEdit", "LSP", "WebFetch", "WebSearch", "ToolSearch", "ListMcpResourcesTool", "ReadMcpResourceTool",
];
/** Lo que una tarea de Esme no puede atender aunque el binario lo traiga: subagentes y flujos (trabajo fuera de lo que Esme ve),
 *  preguntas (Esme contesta permisos con sí o no), tareas programadas, otros árboles de trabajo (la tarea ya está en una copia),
 *  el modo plan y los avisos fuera de Esme. Va SIEMPRE en `--disallowedTools`, también con `herramientas: "todas"`. */
export const FUERA_DE_LA_TAREA: readonly string[] = [
  "Agent", "Workflow", "AskUserQuestion", "CronCreate", "CronDelete", "CronList", "EnterPlanMode", "ExitPlanMode",
  "EnterWorktree", "ExitWorktree", "Monitor", "PushNotification", "ScheduleWakeup", "SendMessage",
];
/** Herramientas de solo lectura permitidas en el perfil `lectorRestringido` (`--restricted`). */
export const HERRAMIENTAS_SOLO_LECTURA: readonly string[] = [
  "Read", "Glob", "Grep", "LSP", "ToolSearch", "ListMcpResourcesTool", "ReadMcpResourceTool",
];
/** Herramientas de escritura o ejecución de órdenes, bloqueadas siempre en `lectorRestringido`. */
export const HERRAMIENTAS_ESCRITURA_Y_EJECUCION: readonly string[] = [
  "Bash", "PowerShell", "TaskOutput", "TaskStop", "BashOutput", "KillShell",
  "Edit", "MultiEdit", "Write", "NotebookEdit", "WebFetch", "WebSearch",
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOMBRE = /^[A-Za-z0-9][A-Za-z0-9._:@\[\]\/-]{0,127}$/;
const CLAVES_PROHIBIDAS_ESQUEMA = new Set(["__proto__", "constructor", "prototype"]);
const MAX_BYTES_ESQUEMA_JSON = 256 * 1024;
const MAX_MODELOS_RESPALDO = 8;
const MAX_PRESUPUESTO_USD = 10_000;

export type SesionClaude =
  /** Conversación nueva con un id que elige Esme (así lo sabe antes de la primera línea). */
  | { readonly nueva: string }
  /** Retomar la conversación `retomar`; con `bifurcar`, en un id nuevo (la original no cambia: `--fork-session`). */
  | { readonly retomar: string; readonly bifurcar?: boolean };

export type SandboxBash = {
  /** Rutas (con `~/`) que los comandos de Bash no pueden leer: Claude Code no trae lista propia (sandboxing.md, «Protect credentials»). */
  readonly leerProhibido: readonly string[];
};

export type OpcionesArgumentos = {
  readonly sesion: SesionClaude;
  /** Alias («sonnet», «opus», «fable») o nombre completo. Sin él, el del plan de la persona. */
  readonly modelo?: string;
  readonly esfuerzo?: Esfuerzo;
  /** Herramientas integradas que se ofrecen. Por defecto, las de trabajo. «todas» = las del binario menos FUERA_DE_LA_TAREA. */
  readonly herramientas?: readonly string[] | "todas";
  /** `--include-partial-messages`: texto a trozos mientras se genera. */
  readonly parciales?: boolean;
  /** Servidores MCP de Esme (la mente, por ejemplo), con la forma de `mcpServers`. Van en línea, no en un fichero de la copia. */
  readonly mcp?: Readonly<Record<string, unknown>>;
  /** Qué ajustes del disco lee el binario. Por defecto solo los de la persona (`user`). */
  readonly fuentesAjustes?: readonly FuenteAjustes[];
  /** El aislamiento propio de Claude Code para sus comandos de Bash (bubblewrap en Linux, Seatbelt en macOS). Por defecto,
   *  encendido y obligatorio (`failIfUnavailable`) salvo en Windows, donde no existe. `false` omite `--settings`; `{ enabled: false }`
   *  pasa explícitamente `--settings '{"sandbox":{"enabled":false}}'` para imponerse sobre `~/.claude/settings.json`. */
  readonly sandbox?: SandboxBash | false | { readonly enabled: false };
  /** `--no-session-persistence`: no se guarda en disco y no se podrá retomar. */
  readonly sinPersistencia?: boolean;
  readonly maxTurnos?: number;
  /** `--safe-mode` (por defecto, sí): el binario arranca sin las personalizaciones de la cuenta de la persona (su CLAUDE.md, skills,
   *  complementos instalados y sus ganchos, MCP, órdenes propias). La sesión, el modelo, las herramientas integradas y los permisos
   *  siguen igual (`claude --help`, 2.1.319). Motivo, visto el 21-nov-2026 con la cuenta de operador: un complemento sincronizado dejó
   *  seis ficheros suyos (`.hooks-local/`) dentro de la copia de la tarea, y habrían llegado a la carpeta real al aplicar. */
  readonly personalizaciones?: boolean;
  /** `--exclude-dynamic-system-prompt-sections` (claude v2.1.319): estabiliza el prefijo de prompt-cache entre copias aisladas. */
  readonly excluirSeccionesDinamicas?: boolean;
  /** `--system-prompt-snapshot on|off` (claude v2.1.319): congela byte-a-byte el system prompt para maximizar cache hits en relevos. */
  readonly instantaneaPromptSistema?: "on" | "off";
  /** Perfil `lectorRestringido` (`--restricted`): elimina herramientas de escritura/Bash y confina el lector a solo lectura. */
  readonly lectorRestringido?: boolean;
  /** `--json-schema <schema>` (claude v2.1.319): fuerza salida JSON conforme a esquema validado. */
  readonly esquemaJson?: Readonly<Record<string, unknown>>;
  /** `--fallback-model <m1,m2>` (claude v2.1.319): degradación automática ante sobrecarga. */
  readonly modelosRespaldo?: readonly string[];
  /** `--max-budget-usd <amount>` (claude v2.1.319): tope duro de gasto en USD para la invocación. */
  readonly presupuestoMaxUSD?: number;
};

export const SECRETOS_BASH_POR_DEFECTO: readonly string[] = [
  "~/.claude/.credentials.json", "~/.claude.json", "~/.ssh", "~/.gnupg", "~/.aws", "~/.config/gcloud", "~/.netrc",
  "~/.npmrc", "~/.docker/config.json", "~/.kube", "~/.git-credentials", "~/.config/gh", "~/.password-store", "~/.local/share/keyrings", "~/rea",
];

export const sandboxPorDefecto = (plataforma: NodeJS.Platform = process.platform): SandboxBash | false =>
  (plataforma === "win32" ? false : { leerProhibido: SECRETOS_BASH_POR_DEFECTO });

export type ModoSandboxClaude =
  | "claude-nativo"
  | "esme-bwrap-exterior"
  | "permisos-deterministas"
  | "desactivado-explicito";

export type ResultadoSondaSandbox = {
  readonly disponible: boolean;
  readonly motivo: string;
};

export type InfoModoSandbox = {
  readonly modo: ModoSandboxClaude;
  readonly motivo: string;
  readonly sandboxInternoActivo: boolean;
  readonly bloqueoSecretosEstricto: boolean;
  readonly exteriorAislado: boolean;
};

export type OpcionesSondaSandbox = {
  readonly plataforma?: NodeJS.Platform;
  /** Si el motor ya corre dentro de `AislamientoBwrap` de Esme (`lanzador.aislado === true`). */
  readonly exteriorAislado?: boolean;
  /** Ignora la caché del proceso (pruebas o re-comprobación explícita). */
  readonly sinCache?: boolean;
  /** Ejecutor inyectable para pruebas deterministas sin tocar el kernel real. */
  readonly probar?: (cmd: string, args: readonly string[]) => Promise<{ readonly ok: boolean; readonly salida: string }>;
  /** Lector inyectable de sysctl/proc para pruebas deterministas. */
  readonly leerSysctl?: (ruta: string) => string | undefined;
};

const PATRON_FALLO_SANDBOX =
  /apply-seccomp[^\n]*(?:permission denied|operation not permitted|eperm|eacces)|bwrap:\s*(?:creating new namespace failed|setting up uid map|no permissions to create (?:a )?new namespace)|seccomp[^\n]*(?:permission denied|operation not permitted)/i;

/** Detecta errores de choque de doble sandbox (`apply-seccomp … Permission denied` o `bwrap` sin permiso de userns). */
export const esFalloSandboxAnidado = (texto: string): boolean => PATRON_FALLO_SANDBOX.test(texto);

const cacheSondaSandbox = new Map<NodeJS.Platform, ResultadoSondaSandbox>();

export function limpiarCacheSondaSandbox(): void {
  cacheSondaSandbox.clear();
}

/** Registra en caché un fallo real de `apply-seccomp`/`bwrap` observado en tiempo de ejecución para que turnos siguientes no tropiecen otra vez. */
export function registrarFalloSandboxEnEntorno(motivo: string, plataforma: NodeJS.Platform = process.platform): void {
  cacheSondaSandbox.set(plataforma, {
    disponible: false,
    motivo: `fallo observado en tiempo de ejecución: ${motivo.trim().slice(0, 200)}`,
  });
}

const ejecutarSondaReal = (cmd: string, args: readonly string[]): Promise<{ ok: boolean; salida: string }> =>
  new Promise((res) => {
    execFile(cmd, [...args], { timeout: 3000, encoding: "utf8" }, (err, so, se) => {
      res({ ok: !err, salida: `${so ?? ""}\n${se ?? ""}`.trim() });
    });
  });

const leerSysctlReal = (ruta: string): string | undefined => {
  try { return readFileSync(ruta, "utf8").trim(); } catch { return undefined; }
};

/**
 * Sonda rápida y cacheada para saber si el sandbox interno de Bash de Claude Code (`bwrap` + `apply-seccomp`)
 * puede arrancar en este kernel/contenedor sin fallar con `apply-seccomp … Permission denied` o fallo de userns anidado.
 */
export async function sondarSandboxAnidado(o: OpcionesSondaSandbox = {}): Promise<ResultadoSondaSandbox> {
  const plataforma = o.plataforma ?? process.platform;
  if (o.exteriorAislado) {
    return {
      disponible: false,
      motivo: "el motor ya corre dentro de AislamientoBwrap exterior de Esme; anidar bwrap+seccomp de Claude Code provoca choques",
    };
  }
  const usarCache = !o.sinCache && !o.probar && !o.leerSysctl;
  if (usarCache) {
    const previa = cacheSondaSandbox.get(plataforma);
    if (previa) return previa;
  }

  let res: ResultadoSondaSandbox;
  if (plataforma === "win32") {
    res = { disponible: false, motivo: "Claude Code no dispone de sandbox Bash en win32" };
  } else if (plataforma !== "linux") {
    res = { disponible: true, motivo: `sandbox nativo disponible en ${plataforma}` };
  } else {
    const probar = o.probar ?? ejecutarSondaReal;
    const leerSysctl = o.leerSysctl ?? leerSysctlReal;

    const r1 = await probar("bwrap", ["--unshare-user", "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--", "/bin/sh", "-c", "exit 0"]);
    if (!r1.ok) {
      res = {
        disponible: false,
        motivo: `bwrap no puede crear espacio de nombres de usuario: ${r1.salida.slice(0, 180) || "sin salida"}`,
      };
    } else if (leerSysctl("/proc/sys/kernel/apparmor_restrict_unprivileged_userns") === "1") {
      // Con AppArmor restringiendo userns sin privilegios (Ubuntu 24.04+, perfil `bwrap-userns-restrict`),
      // bwrap bloquea exec de helpers externos como `apply-seccomp` (Permission denied) y el anidamiento de userns.
      res = {
        disponible: false,
        motivo: "apparmor_restrict_unprivileged_userns=1 impide ejecutar apply-seccomp y anidar bwrap en este kernel",
      };
    } else {
      const r2 = await probar("bwrap", [
        "--unshare-user", "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc",
        "--", "bwrap", "--unshare-user", "--ro-bind", "/", "/", "--", "/bin/sh", "-c", "exit 0",
      ]);
      if (!r2.ok) {
        res = {
          disponible: false,
          motivo: `el kernel/contenedor impide anidar bwrap+seccomp: ${r2.salida.slice(0, 180) || "sin salida"}`,
        };
      } else {
        res = { disponible: true, motivo: "bwrap y seccomp anidado disponibles en este kernel" };
      }
    }
  }

  if (usarCache) cacheSondaSandbox.set(plataforma, res);
  return res;
}

/**
 * Decide el modo de sandbox para Claude Code garantizando que nunca se desactive el sandbox interno sin protección equivalente:
 *  - Si `sinSandboxBash` fue pedido explícitamente (p. ej. pruebas con binario falso) → `desactivado-explicito`.
 *  - Si el proceso corre dentro de `AislamientoBwrap` de Esme (`exteriorAislado: true`) → desactiva solo el sandbox redundante (`esme-bwrap-exterior`) + bloqueo determinista de secretos.
 *  - Si la sonda detecta que `bwrap+seccomp` interno falla en este kernel → desactiva solo el sandbox interno y activa bloqueo determinista estricto de `SECRETOS_BASH_POR_DEFECTO` (`permisos-deterministas`).
 *  - Si la sonda pasa → mantiene el sandbox nativo de Claude Code (`claude-nativo`).
 */
export async function resolverModoSandboxClaude(o: {
  readonly sinSandboxBash?: boolean;
  readonly exteriorAislado?: boolean;
  readonly plataforma?: NodeJS.Platform;
  readonly sonda?: () => Promise<ResultadoSondaSandbox> | ResultadoSondaSandbox;
}): Promise<InfoModoSandbox> {
  const plataforma = o.plataforma ?? process.platform;
  const exteriorAislado = Boolean(o.exteriorAislado);
  if (o.sinSandboxBash) {
    return {
      modo: "desactivado-explicito",
      motivo: "desactivado explícitamente por configuración (sinSandboxBash)",
      sandboxInternoActivo: false,
      bloqueoSecretosEstricto: false,
      exteriorAislado,
    };
  }
  if (plataforma === "win32") {
    return {
      modo: "desactivado-explicito",
      motivo: "Claude Code no dispone de sandbox Bash en win32; se aplica bloqueo determinista de secretos",
      sandboxInternoActivo: false,
      bloqueoSecretosEstricto: true,
      exteriorAislado,
    };
  }
  if (exteriorAislado) {
    return {
      modo: "esme-bwrap-exterior",
      motivo: "protegido por AislamientoBwrap exterior de Esme; se desactiva el sandbox interno redundante de Claude Code para evitar choque bwrap/seccomp",
      sandboxInternoActivo: false,
      bloqueoSecretosEstricto: true,
      exteriorAislado: true,
    };
  }
  const s = o.sonda ? await o.sonda() : await sondarSandboxAnidado({ plataforma, exteriorAislado: false });
  if (s.disponible) {
    return {
      modo: "claude-nativo",
      motivo: s.motivo,
      sandboxInternoActivo: true,
      bloqueoSecretosEstricto: false,
      exteriorAislado: false,
    };
  }
  return {
    modo: "permisos-deterministas",
    motivo: `${s.motivo}; se desactiva el sandbox interno y se aplica bloqueo determinista estricto de SECRETOS_BASH_POR_DEFECTO`,
    sandboxInternoActivo: false,
    bloqueoSecretosEstricto: true,
    exteriorAislado: false,
  };
}

/** Los ajustes que van por `--settings` (están por encima de los del disco). Con `allowUnsandboxedCommands: false` puesto aquí, el
 *  aislamiento pasa a ser obligatorio y Claude Code ignora lo que la copia traiga para aflojarlo (sandboxing.md). Con `{ enabled: false }`,
 *  anula un `sandbox.enabled: true` que pudiera traer `~/.claude/settings.json` cuando Esme apaga el sandbox redundante por choque de kernel. */
export function ajustesEnLinea(sandbox: SandboxBash | false | { readonly enabled: false }): Record<string, unknown> {
  if (sandbox === false) return {};
  if ("enabled" in sandbox) {
    return { sandbox: { enabled: false } };
  }
  return {
    sandbox: {
      enabled: true,
      failIfUnavailable: true,
      allowUnsandboxedCommands: false,
      credentials: { files: sandbox.leerProhibido.map((p) => ({ path: p, mode: "deny" })) },
    },
  };
}

function tieneClaveProhibidaJson(valor: unknown, profundidad = 0, enPila = new WeakSet<object>()): boolean {
  if (profundidad > 32) return true;
  if (valor === null || typeof valor !== "object") return false;
  if (enPila.has(valor)) return true;
  enPila.add(valor);
  try {
    if (Array.isArray(valor)) return valor.some((v) => tieneClaveProhibidaJson(v, profundidad + 1, enPila));
    for (const k of Object.keys(valor as Record<string, unknown>)) {
      if (CLAVES_PROHIBIDAS_ESQUEMA.has(k)) return true;
      if (tieneClaveProhibidaJson((valor as Record<string, unknown>)[k], profundidad + 1, enPila)) return true;
    }
    return false;
  } finally {
    enPila.delete(valor);
  }
}

export function argumentosClaudeCode(o: OpcionesArgumentos, plataforma: NodeJS.Platform = process.platform): string[] {
  const a = [
    "-p", "--output-format", "stream-json", "--input-format", "stream-json", "--verbose",
    // Manual («default»): lo que necesita permiso se pregunta a Esme. «default» vale en todas las versiones; «manual» es su alias desde la 2.1.200.
    "--permission-mode", "default",
    "--permission-prompt-tool", "stdio",
    "--setting-sources", (o.fuentesAjustes ?? ["user"]).join(","),
    "--strict-mcp-config",
    "--disable-slash-commands",
  ];
  for (const f of o.fuentesAjustes ?? []) if (!["user", "project", "local"].includes(f)) throw new Error(`fuente de ajustes desconocida: ${f}`);
  if (!o.personalizaciones) a.push("--safe-mode");
  if (o.parciales) a.push("--include-partial-messages");
  if (o.excluirSeccionesDinamicas) a.push("--exclude-dynamic-system-prompt-sections");
  if (o.instantaneaPromptSistema !== undefined) {
    if (o.instantaneaPromptSistema !== "on" && o.instantaneaPromptSistema !== "off") {
      throw new Error(`instantaneaPromptSistema debe ser "on" u "off": ${String(o.instantaneaPromptSistema)}`);
    }
    a.push("--system-prompt-snapshot", o.instantaneaPromptSistema);
  }
  if (o.lectorRestringido) a.push("--restricted");
  if ("nueva" in o.sesion) {
    if (!UUID.test(o.sesion.nueva)) throw new Error("el id de una sesión nueva debe ser un UUID");
    a.push("--session-id", o.sesion.nueva);
  } else {
    if (!UUID.test(o.sesion.retomar)) throw new Error("el id de la sesión a retomar debe ser un UUID");
    a.push("--resume", o.sesion.retomar);
    if (o.sesion.bifurcar) a.push("--fork-session");
  }
  if (o.modelo !== undefined) {
    if (!NOMBRE.test(o.modelo)) throw new Error(`nombre de modelo no válido: ${o.modelo}`);
    a.push("--model", o.modelo);
  }
  if (o.modelosRespaldo !== undefined) {
    if (!Array.isArray(o.modelosRespaldo) || o.modelosRespaldo.length === 0 || o.modelosRespaldo.length > MAX_MODELOS_RESPALDO) {
      throw new Error(`modelosRespaldo debe tener entre 1 y ${MAX_MODELOS_RESPALDO} modelos`);
    }
    const limpios: string[] = [];
    const vistos = new Set<string>();
    for (const m of o.modelosRespaldo) {
      if (typeof m !== "string" || !NOMBRE.test(m) || m.includes(",")) {
        throw new Error(`modelo de respaldo no válido: ${String(m)}`);
      }
      if (!vistos.has(m)) {
        vistos.add(m);
        limpios.push(m);
      }
    }
    a.push("--fallback-model", limpios.join(","));
  }
  if (o.esfuerzo !== undefined) {
    if (!["low", "medium", "high", "xhigh", "max"].includes(o.esfuerzo)) throw new Error(`esfuerzo no válido: ${o.esfuerzo}`);
    a.push("--effort", o.esfuerzo);
  }
  const prohibidasEfectivas = o.lectorRestringido
    ? [...new Set([...FUERA_DE_LA_TAREA, ...HERRAMIENTAS_ESCRITURA_Y_EJECUCION])]
    : FUERA_DE_LA_TAREA;
  const herramientas = o.lectorRestringido
    ? (o.herramientas === undefined || o.herramientas === "todas" ? HERRAMIENTAS_SOLO_LECTURA : o.herramientas)
    : (o.herramientas ?? HERRAMIENTAS_DE_TRABAJO);
  if (herramientas !== "todas") {
    for (const h of herramientas) if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(h)) throw new Error(`nombre de herramienta no válido: ${h}`);
    const filtradas = [...new Set(herramientas.filter((h) => !prohibidasEfectivas.includes(h)))];
    if (o.lectorRestringido && filtradas.length === 0) {
      throw new Error(
        "lectorRestringido no permite ninguna de las herramientas solicitadas (todas están prohibidas o la lista está vacía)",
      );
    }
    if (herramientas.length > 0 && filtradas.length === 0) {
      throw new Error("todas las herramientas solicitadas están prohibidas por FUERA_DE_LA_TAREA");
    }
    a.push("--tools", filtradas.join(","));
  }
  a.push("--disallowedTools", prohibidasEfectivas.join(","));
  if (o.esquemaJson !== undefined) {
    if (o.esquemaJson === null || typeof o.esquemaJson !== "object" || Array.isArray(o.esquemaJson) || tieneClaveProhibidaJson(o.esquemaJson)) {
      throw new Error("esquemaJson debe ser un objeto JSON plano válido sin ciclos ni claves prohibidas");
    }
    const serializado = JSON.stringify(o.esquemaJson);
    if (!serializado.startsWith("{") || Buffer.byteLength(serializado, "utf8") > MAX_BYTES_ESQUEMA_JSON) {
      throw new Error(`esquemaJson inválido o excede ${MAX_BYTES_ESQUEMA_JSON} bytes`);
    }
    a.push("--json-schema", serializado);
  }
  if (o.mcp && Object.keys(o.mcp).length > 0) a.push("--mcp-config", JSON.stringify({ mcpServers: o.mcp }));
  const ajustes = ajustesEnLinea(o.sandbox === undefined ? sandboxPorDefecto(plataforma) : o.sandbox);
  if (Object.keys(ajustes).length > 0) a.push("--settings", JSON.stringify(ajustes));
  if (o.sinPersistencia) a.push("--no-session-persistence");
  if (o.maxTurnos !== undefined) {
    if (!Number.isInteger(o.maxTurnos) || o.maxTurnos < 1) throw new Error("maxTurnos debe ser un entero positivo");
    a.push("--max-turns", String(o.maxTurnos));
  }
  if (o.presupuestoMaxUSD !== undefined) {
    if (typeof o.presupuestoMaxUSD !== "number" || !Number.isFinite(o.presupuestoMaxUSD) || o.presupuestoMaxUSD <= 0 || o.presupuestoMaxUSD > MAX_PRESUPUESTO_USD) {
      throw new Error(`presupuestoMaxUSD debe ser un número finito en (0, ${MAX_PRESUPUESTO_USD}]`);
    }
    const redondeado = Number(o.presupuestoMaxUSD.toFixed(6));
    if (redondeado <= 0) {
      throw new Error("presupuestoMaxUSD es demasiado pequeño (debe ser >= 0.000001 USD)");
    }
    a.push("--max-budget-usd", String(redondeado));
  }
  // Invariante duro de salida: jamás se cuela ningún argumento prohibido (incluido `--bare`).
  for (const arg of a) {
    for (const p of ARGUMENTOS_PROHIBIDOS) {
      if (arg === p || (p.startsWith("--") && arg.startsWith(`${p}=`))) {
        throw new Error(`invariante violado: argumento prohibido detectado (${p})`);
      }
    }
  }
  return a;
}

/** Lo que NUNCA debe aparecer en la línea de órdenes (lo comprueban las pruebas sobre cualquier combinación de opciones). */
export const ARGUMENTOS_PROHIBIDOS: readonly string[] = [
  "--bare", "--dangerously-skip-permissions", "--allow-dangerously-skip-permissions", "bypassPermissions", "--add-dir", "--continue", "-c",
  "--worktree", "-w", "--bg", "--background", "--cloud", "--permission-prompts", "--remote-control",
];
