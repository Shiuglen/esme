import { chmod, lstat, mkdir, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AislamientoBwrap } from "../src/aislamiento/index.js";
import { huellaIntegridad } from "../src/dirigir/integridad.js";
import {
  calcularConcurrenciaNodo,
  EjecutorRemoto,
  ErrorSeguridadSsh,
  PoolNodosEjecucion,
  TransporteSsh,
  type TareaPool,
} from "../src/remoto/index.js";

const RAIZ_TMP = "/tmp/esme-swarm-remoto-r2";
const DIR_CONTROL = path.join(RAIZ_TMP, "control-ssh");
const DIR_SSHDS = path.join(RAIZ_TMP, "sshds");
const DIR_NODOS = path.join(RAIZ_TMP, "nodos");
const DIR_PROYECTO = path.join(RAIZ_TMP, "proyecto-pool");
const DIR_BASE_LOCAL = path.join(RAIZ_TMP, "copias-locales");

type ConfigNodoSimulado = {
  readonly nombre: string;
  readonly nucleos: number;
  readonly usuarioSimulado: string;
  readonly retardoMs?: number;
  /** Si se fija >= 0, el nodo falla con exit 255 (corte SSH) cuando supera ese número de ejecuciones de tarea (`bwrap`). */
  readonly morirDespuesDeTareas?: number;
  /** Si true, el nodo cuelga en tareas `bwrap` para probar cuarentena por timeout. */
  readonly colgarEnTarea?: boolean;
  /** Si true, oculta `bwrap` y `podman` para probar descarte por falta de aislamiento. */
  readonly sinAislamiento?: boolean;
  /** Si se fija, el nodo muere hasta que exista este archivo bandera (para probar recuperación semi-abierta). */
  readonly banderaRecuperacion?: string;
};

type NodoSimuladoCreado = {
  readonly nombre: string;
  readonly binSsh: string;
  readonly baseRemota: string;
  readonly homeRemoto: string;
  readonly contadorArchivo: string;
  readonly logArchivo: string;
};

/** Crea un nodo SSH simulado local con `tar` y `bwrap` reales + capacidad/comportamiento realista configurable. */
async function crearNodoSimulado(cfg: ConfigNodoSimulado): Promise<NodoSimuladoCreado> {
  const dirNodo = path.join(DIR_NODOS, cfg.nombre);
  const dirBinFake = path.join(dirNodo, "fake-bin");
  const homeRemoto = path.join(dirNodo, "home");
  const baseRemota = path.join(dirNodo, "copias");
  const contadorArchivo = path.join(dirNodo, "contador-tareas.txt");
  const logArchivo = path.join(dirNodo, "invocaciones.log");
  const binSsh = path.join(dirNodo, `ssh-${cfg.nombre}`);

  await mkdir(dirBinFake, { recursive: true, mode: 0o700 });
  await mkdir(path.join(homeRemoto, ".ssh"), { recursive: true, mode: 0o700 });
  await chmod(homeRemoto, 0o700);
  await mkdir(baseRemota, { recursive: true, mode: 0o700 });
  await writeFile(contadorArchivo, "0\n", "utf8");
  await writeFile(logArchivo, "", "utf8");

  // Fake `nproc` para simular núcleos heterogéneos reales reportados por `diagnosticarNodo`
  const fakeNproc = path.join(dirBinFake, "nproc");
  await writeFile(fakeNproc, `#!/bin/sh\necho ${cfg.nucleos}\n`, { mode: 0o700 });
  await chmod(fakeNproc, 0o700);

  // Fake `id` para simular cuenta UNIX dedicada sin grupos privilegiados (como en un VPS endurecido)
  const fakeId = path.join(dirBinFake, "id");
  await writeFile(
    fakeId,
    [
      "#!/bin/sh",
      'case "${1:-}" in',
      '  -u) echo "1050" ;;',
      `  -un) echo ${JSON.stringify(cfg.usuarioSimulado)} ;;`,
      `  -Gn) echo ${JSON.stringify(cfg.usuarioSimulado)} ;;`,
      '  *) exec /usr/bin/id "$@" ;;',
      "esac",
      "",
    ].join("\n"),
    { mode: 0o700 },
  );
  await chmod(fakeId, 0o700);

  if (cfg.sinAislamiento) {
    // Oculta bwrap y podman devolviendo error 127 cuando el script de sonda los prueba
    for (const tool of ["bwrap", "podman"]) {
      const f = path.join(dirBinFake, tool);
      await writeFile(f, "#!/bin/sh\nexit 127\n", { mode: 0o700 });
      await chmod(f, 0o700);
    }
  }

  const retardoSeg = cfg.retardoMs ? (cfg.retardoMs / 1000).toFixed(3) : "";
  const script = `#!/usr/bin/env bash
set -u
LOG_FILE=${JSON.stringify(logArchivo)}
CONTADOR_FILE=${JSON.stringify(contadorArchivo)}
FAKE_BIN=${JSON.stringify(dirBinFake)}
FAKE_HOME=${JSON.stringify(homeRemoto)}
RETARDO=${JSON.stringify(retardoSeg)}
MORIR_TRAS=${JSON.stringify(cfg.morirDespuesDeTareas !== undefined ? String(cfg.morirDespuesDeTareas) : "")}
COLGAR=${JSON.stringify(cfg.colgarEnTarea ? "1" : "")}
BANDERA_REC=${JSON.stringify(cfg.banderaRecuperacion ?? "")}

SALIDA_CONTROL=0
while [ $# -gt 0 ]; do
  case "$1" in
    -T|-N|-n|-q|-v) shift ;;
    -O)
      if [ "\${2:-}" = "exit" ]; then SALIDA_CONTROL=1; fi
      shift 2
      ;;
    -o|-p|-i|-S|-F|-l) shift 2 ;;
    --) shift; break ;;
    -*) shift ;;
    *) break ;;
  esac
done

if [ "$SALIDA_CONTROL" = "1" ]; then exit 0; fi
DESTINO="\${1:-}"
shift || true
ORDEN="$*"
if [ -z "$DESTINO" ] || [ -z "$ORDEN" ]; then exit 0; fi

# Detecta si esta invocación SSH es una ejecución de tarea real (bwrap sobre trabajo)
ES_TAREA=0
case "$ORDEN" in
  *"exec bwrap"*) ES_TAREA=1 ;;
esac

echo "EXEC es_tarea=$ES_TAREA" >> "$LOG_FILE"

if [ "$ES_TAREA" = "1" ]; then
  if [ "$COLGAR" = "1" ]; then
    sleep 15
    exit 0
  fi

  if [ -n "$BANDERA_REC" ] && [ ! -f "$BANDERA_REC" ]; then
    # Recuperación determinista: el primer intento real de tarea falla con exit 255
    # (disparando cuarentena) y crea la bandera justo antes de salir para que el
    # reintento semi-abierto triunfe sin depender de temporizadores de reloj de pared.
    printf '1\n' > "$BANDERA_REC"
    echo "Connection reset by peer (simulado antes de recuperación)" >&2
    exit 255
  fi

  if [ -n "$MORIR_TRAS" ]; then
    # Incremento atómico bajo flock para soportar concurrencia real en el nodo inestable
    N=$(flock "$CONTADOR_FILE.lock" bash -c '
      n=$(cat "$1" 2>/dev/null || echo 0)
      n=$((n + 1))
      echo "$n" > "$1"
      echo "$n"
    ' _ "$CONTADOR_FILE")
    if [ "$N" -gt "$MORIR_TRAS" ]; then
      echo "ssh_exchange_identification: Connection closed by remote host" >&2
      exit 255
    fi
  fi

  if [ -n "$RETARDO" ]; then
    sleep "$RETARDO"
  fi
fi

export HOME="$FAKE_HOME"
export PATH="$FAKE_BIN:$PATH"
exec /bin/sh -c "$ORDEN"
`;

  await writeFile(binSsh, script, { mode: 0o700 });
  await chmod(binSsh, 0o700);

  return { nombre: cfg.nombre, binSsh, baseRemota, homeRemoto, contadorArchivo, logArchivo };
}

function crearEjecutorParaNodo(nodo: NodoSimuladoCreado, host: string, usuario: string): EjecutorRemoto {
  const transporte = new TransporteSsh({
    host,
    usuario,
    puerto: 2222,
    llavePrivada: path.join(RAIZ_TMP, "llave_ed25519"),
    knownHosts: path.join(RAIZ_TMP, "known_hosts"),
    directorioControl: DIR_CONTROL,
    binarioSsh: nodo.binSsh,
  });
  return new EjecutorRemoto({
    transporte,
    motor: "bwrap",
    baseRemota: nodo.baseRemota,
  });
}

let sshdSeguroPath = "";
let sshdInseguroPath = "";

beforeAll(async () => {
  await rm(RAIZ_TMP, { recursive: true, force: true });
  await mkdir(DIR_CONTROL, { recursive: true, mode: 0o700 });
  await mkdir(DIR_SSHDS, { recursive: true, mode: 0o700 });
  await mkdir(DIR_NODOS, { recursive: true, mode: 0o700 });
  await mkdir(DIR_BASE_LOCAL, { recursive: true, mode: 0o700 });
  await mkdir(path.join(DIR_PROYECTO, "src"), { recursive: true });
  await mkdir(path.join(DIR_PROYECTO, "node_modules", "pkg"), { recursive: true });

  await writeFile(path.join(DIR_PROYECTO, "src", "base.ts"), "export const version = 1;\n");
  await writeFile(path.join(DIR_PROYECTO, "node_modules", "pkg", "index.js"), "NO-SINCRONIZAR\n");
  await writeFile(path.join(RAIZ_TMP, "llave_ed25519"), "LLAVE-SIMULADA\n", { mode: 0o600 });
  await writeFile(path.join(RAIZ_TMP, "known_hosts"), "nodo.test ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAA\n", { mode: 0o600 });

  sshdSeguroPath = path.join(DIR_SSHDS, "sshd_seguro");
  await writeFile(
    sshdSeguroPath,
    [
      "PubkeyAuthentication yes",
      "PasswordAuthentication no",
      "KbdInteractiveAuthentication no",
      "PermitRootLogin no",
    ].join("\n"),
  );

  sshdInseguroPath = path.join(DIR_SSHDS, "sshd_inseguro");
  await writeFile(
    sshdInseguroPath,
    [
      "PubkeyAuthentication yes",
      "PasswordAuthentication yes",
      "PermitRootLogin no",
    ].join("\n"),
  );
});

afterAll(async () => {
  await rm(RAIZ_TMP, { recursive: true, force: true });
});

describe("PoolNodosEjecucion multi-nodo con work-stealing y circuit-breaker", () => {
  it("lote de 20 tareas aisladas reales sobre 3 nodos SSH heterogéneos (rápido, lento, inestable) + 1 inseguro rechazado: reparto proporcional, recuperación 20/20, cuarentena e integridad SHA-256 intacta", async () => {
    const huellaAntes = await huellaIntegridad(DIR_PROYECTO);

    const simRapido = await crearNodoSimulado({
      nombre: "rapido",
      nucleos: 8,
      usuarioSimulado: "esme_rapido",
    });
    const simLento = await crearNodoSimulado({
      nombre: "lento",
      nucleos: 1,
      usuarioSimulado: "esme_lento",
      retardoMs: 120,
    });
    const simInestable = await crearNodoSimulado({
      nombre: "inestable",
      nucleos: 4,
      usuarioSimulado: "esme_inestable",
      morirDespuesDeTareas: 2,
    });
    const simInseguro = await crearNodoSimulado({
      nombre: "inseguro",
      nucleos: 8,
      usuarioSimulado: "esme_inseguro",
    });

    const pool = new PoolNodosEjecucion({
      nodos: [
        {
          id: "nodo-rapido",
          tipo: "remoto",
          ejecutor: crearEjecutorParaNodo(simRapido, "rapido.nodo.test", "esme_rapido"),
          opcionesDoctor: { rutaSshdConfig: sshdSeguroPath, usarSshdT: false },
          maxConcurrencia: 4,
        },
        {
          id: "nodo-lento",
          tipo: "remoto",
          ejecutor: crearEjecutorParaNodo(simLento, "lento.nodo.test", "esme_lento"),
          opcionesDoctor: { rutaSshdConfig: sshdSeguroPath, usarSshdT: false },
        },
        {
          id: "nodo-inestable",
          tipo: "remoto",
          ejecutor: crearEjecutorParaNodo(simInestable, "inestable.nodo.test", "esme_inestable"),
          opcionesDoctor: { rutaSshdConfig: sshdSeguroPath, usarSshdT: false },
          maxConcurrencia: 2,
        },
        {
          id: "nodo-inseguro",
          tipo: "remoto",
          ejecutor: crearEjecutorParaNodo(simInseguro, "inseguro.nodo.test", "esme_inseguro"),
          opcionesDoctor: { rutaSshdConfig: sshdInseguroPath, usarSshdT: false },
        },
      ],
      exigirSshEndurecido: true,
      umbralCircuitBreaker: 1,
      duracionCuarentenaMs: 60_000,
      maxReintentosPorTarea: 3,
    });

    // Sondeo inicial con diagnosticarNodo
    const estadoInicial = await pool.sondearNodos();
    const porIdInicial = new Map(estadoInicial.map((n) => [n.id, n]));

    expect(porIdInicial.get("nodo-inseguro")?.estado).toBe("descartado");
    expect(porIdInicial.get("nodo-inseguro")?.motivoDescarte).toContain("SSHD_PASSWORD_AUTH_ACTIVO");
    expect(porIdInicial.get("nodo-inseguro")?.concurrenciaAsignada).toBe(0);

    expect(porIdInicial.get("nodo-rapido")?.estado).toBe("sano");
    expect(porIdInicial.get("nodo-rapido")?.nucleosDetectados).toBe(8);
    expect(porIdInicial.get("nodo-rapido")?.concurrenciaAsignada).toBe(4);

    expect(porIdInicial.get("nodo-lento")?.estado).toBe("sano");
    expect(porIdInicial.get("nodo-lento")?.nucleosDetectados).toBe(1);
    expect(porIdInicial.get("nodo-lento")?.concurrenciaAsignada).toBe(1);

    expect(porIdInicial.get("nodo-inestable")?.estado).toBe("sano");
    expect(porIdInicial.get("nodo-inestable")?.nucleosDetectados).toBe(4);
    expect(porIdInicial.get("nodo-inestable")?.concurrenciaAsignada).toBe(2);

    // Lote de 20 tareas aisladas reales (verifican ausencia de red `lo` y node_modules + producen diff único)
    const tareas: TareaPool[] = Array.from({ length: 20 }, (_, i) => {
      const num = String(i + 1).padStart(2, "0");
      return {
        id: `t-${num}`,
        carpeta: DIR_PROYECTO,
        perfil: "escritura-en-copia",
        orden: [
          "set -eu",
          "test ! -e node_modules",
          "IFACES=$(cut -d: -f1 /proc/net/dev | tail -n +3 | tr -d ' ' | paste -sd, -)",
          'test "$IFACES" = "lo"',
          `printf 'tarea-${num}-ok\\n' > src/resultado-${num}.txt`,
          `echo "HECHO:${num}"`,
        ].join("\n"),
      };
    });

    const res = await pool.ejecutarLote(tareas);

    // Recuperación 20/20 completa sin perder determinismo
    expect(res.ok).toBe(true);
    expect(res.totalTareas).toBe(20);
    expect(res.tareasCompletadas).toBe(20);
    expect(res.tareasFallidas).toBe(0);
    expect(res.resultados.map((r) => r.tareaId)).toEqual(tareas.map((t) => t.id));

    for (let i = 0; i < 20; i++) {
      const num = String(i + 1).padStart(2, "0");
      const r = res.resultados[i]!;
      expect(r.resultado.codigo).toBe(0);
      expect(r.resultado.aislado).toBe(true);
      expect(r.resultado.salida).toContain(`HECHO:${num}`);
      expect(r.resultado.cambioDiff).toContain(`b/src/resultado-${num}.txt`);
      expect(r.resultado.cambioDiff).toContain(`+tarea-${num}-ok`);
      expect(r.resultado.integridadLocal.intacta).toBe(true);
      expect(r.resultado.copiaRemotaLimpiada).toBe(true);
      expect(r.nodoId).not.toBe("nodo-inseguro");
    }

    const tel = new Map(res.telemetriaNodos.map((n) => [n.id, n]));
    const tRapido = tel.get("nodo-rapido")!;
    const tLento = tel.get("nodo-lento")!;
    const tInestable = tel.get("nodo-inestable")!;
    const tInseguro = tel.get("nodo-inseguro")!;

    // El nodo inseguro nunca recibió trabajo
    expect(tInseguro.estado).toBe("descartado");
    expect(tInseguro.tareasCompletadas).toBe(0);
    expect(tInseguro.tareasFallidas).toBe(0);

    // El nodo inestable completó sus primeras tareas, falló a mitad de lote y quedó en cuarentena
    expect(tInestable.estado).toBe("cuarentena");
    expect(tInestable.fallosInfraestructura).toBeGreaterThanOrEqual(1);
    expect(tInestable.vecesEnCuarentena).toBeGreaterThanOrEqual(1);
    expect(tInestable.cuarentenaHastaMs).not.toBeNull();
    expect(tInestable.tareasCompletadas).toBeLessThanOrEqual(2);

    // Work-stealing y recuperación real de fallos
    expect(res.fallosRecuperados).toBeGreaterThanOrEqual(1);
    expect(res.tareasRobadas).toBeGreaterThanOrEqual(1);
    expect(tRapido.fallosRecuperados + tLento.fallosRecuperados).toBe(res.fallosRecuperados);

    // Reparto proporcional: el nodo rápido (4 slots, sin retardo) completa claramente más tareas que el lento (1 slot, 120ms)
    expect(tRapido.tareasCompletadas).toBeGreaterThan(tLento.tareasCompletadas);
    expect(tRapido.tareasCompletadas + tLento.tareasCompletadas + tInestable.tareasCompletadas).toBe(20);
    expect(tRapido.msMedios).toBeGreaterThan(0);

    // Carpeta local 100 % intacta por huella SHA-256 antes y después
    expect(res.integridadLocalIntacta).toBe(true);
    const huellaDespues = await huellaIntegridad(DIR_PROYECTO);
    expect(huellaDespues.sha256).toBe(huellaAntes.sha256);

    // Ninguna copia efímera filtrada en disco en ninguno de los nodos
    for (const sim of [simRapido, simLento, simInestable, simInseguro]) {
      expect(await readdir(sim.baseRemota)).toEqual([]);
    }
  }, 30_000);

  it("combina trabajador local bwrap + nodo remoto SSH en el mismo pool sin mutar la carpeta local", async () => {
    const huellaAntes = await huellaIntegridad(DIR_PROYECTO);
    const simRemoto = await crearNodoSimulado({
      nombre: "mixto-remoto",
      nucleos: 2,
      usuarioSimulado: "esme_mixto",
    });

    const pool = new PoolNodosEjecucion({
      nodos: [
        {
          id: "pc-local",
          tipo: "local",
          aislamiento: new AislamientoBwrap(),
          baseLocalCopias: DIR_BASE_LOCAL,
          maxConcurrencia: 2,
          nucleosEfectivos: 2,
        },
        {
          id: "vps-remoto",
          tipo: "remoto",
          ejecutor: crearEjecutorParaNodo(simRemoto, "mixto.nodo.test", "esme_mixto"),
          opcionesDoctor: { rutaSshdConfig: sshdSeguroPath, usarSshdT: false },
          maxConcurrencia: 2,
        },
      ],
    });

    const tareas: TareaPool[] = Array.from({ length: 6 }, (_, i) => ({
      id: `mix-${i + 1}`,
      carpeta: DIR_PROYECTO,
      orden: `printf 'valor-${i + 1}\\n' > src/mix-${i + 1}.txt && echo OK-${i + 1}`,
    }));

    const res = await pool.ejecutarLote(tareas);
    expect(res.ok).toBe(true);
    expect(res.tareasCompletadas).toBe(6);
    expect(res.integridadLocalIntacta).toBe(true);

    const telLocal = res.telemetriaNodos.find((n) => n.id === "pc-local")!;
    const telRemoto = res.telemetriaNodos.find((n) => n.id === "vps-remoto")!;
    expect(telLocal.estado).toBe("sano");
    expect(telRemoto.estado).toBe("sano");
    expect(telLocal.tareasCompletadas).toBeGreaterThanOrEqual(1);
    expect(telRemoto.tareasCompletadas).toBeGreaterThanOrEqual(1);

    for (const r of res.resultados) {
      expect(r.resultado.aislado).toBe(true);
      expect(r.resultado.cambioDiff).toContain(`+${r.tareaId.replace("mix-", "valor-")}`);
    }

    const huellaDespues = await huellaIntegridad(DIR_PROYECTO);
    expect(huellaDespues.sha256).toBe(huellaAntes.sha256);
    expect(await readdir(DIR_BASE_LOCAL)).toEqual([]);
    expect(await readdir(simRemoto.baseRemota)).toEqual([]);
  });

  it("cuarentena por timeout y recupera la tarea en otro nodo sano mediante work-stealing", async () => {
    const simColgado = await crearNodoSimulado({
      nombre: "colgado",
      nucleos: 2,
      usuarioSimulado: "esme_colgado",
      colgarEnTarea: true,
    });
    const simSano = await crearNodoSimulado({
      nombre: "respaldo-timeout",
      nucleos: 2,
      usuarioSimulado: "esme_respaldo",
    });

    const pool = new PoolNodosEjecucion({
      nodos: [
        {
          id: "nodo-colgado",
          tipo: "remoto",
          ejecutor: crearEjecutorParaNodo(simColgado, "colgado.nodo.test", "esme_colgado"),
          opcionesDoctor: { rutaSshdConfig: sshdSeguroPath, usarSshdT: false },
          maxConcurrencia: 1,
        },
        {
          id: "nodo-sano",
          tipo: "remoto",
          ejecutor: crearEjecutorParaNodo(simSano, "sano.nodo.test", "esme_respaldo"),
          opcionesDoctor: { rutaSshdConfig: sshdSeguroPath, usarSshdT: false },
          maxConcurrencia: 2,
        },
      ],
      umbralCircuitBreaker: 1,
      duracionCuarentenaMs: 60_000,
      maxReintentosPorTarea: 2,
    });

    const tareas: TareaPool[] = [
      { id: "to-1", carpeta: DIR_PROYECTO, plazoMs: 350, orden: "echo ok-1 > src/to1.txt" },
      { id: "to-2", carpeta: DIR_PROYECTO, plazoMs: 350, orden: "echo ok-2 > src/to2.txt" },
      { id: "to-3", carpeta: DIR_PROYECTO, plazoMs: 350, orden: "echo ok-3 > src/to3.txt" },
    ];

    const res = await pool.ejecutarLote(tareas);
    expect(res.ok).toBe(true);
    expect(res.tareasCompletadas).toBe(3);
    expect(res.fallosRecuperados).toBeGreaterThanOrEqual(1);

    const telColgado = res.telemetriaNodos.find((n) => n.id === "nodo-colgado")!;
    expect(telColgado.estado).toBe("cuarentena");
    expect(telColgado.vecesEnCuarentena).toBe(1);
    expect(res.integridadLocalIntacta).toBe(true);
  });

  it("no cuarentena un nodo sano por un fallo lógico de la tarea (exit 1) ni por un ErrorSeguridadSsh del llamador", async () => {
    const sim = await crearNodoSimulado({
      nombre: "logico",
      nucleos: 2,
      usuarioSimulado: "esme_logico",
    });

    const pool = new PoolNodosEjecucion({
      nodos: [
        {
          id: "nodo-logico",
          tipo: "remoto",
          ejecutor: crearEjecutorParaNodo(sim, "logico.nodo.test", "esme_logico"),
          opcionesDoctor: { rutaSshdConfig: sshdSeguroPath, usarSshdT: false },
          maxConcurrencia: 2,
        },
      ],
      umbralCircuitBreaker: 1,
    });

    const res = await pool.ejecutarLote([
      { id: "falla-test", carpeta: DIR_PROYECTO, orden: "echo fallo-unitario && exit 1" },
      { id: "pasa-test", carpeta: DIR_PROYECTO, orden: "echo ok-unitario" },
    ]);

    expect(res.ok).toBe(false);
    expect(res.tareasCompletadas).toBe(1);
    expect(res.tareasFallidas).toBe(1);
    expect(res.resultados[0]!.resultado.codigo).toBe(1);
    expect(res.resultados[1]!.resultado.codigo).toBe(0);

    const tel = res.telemetriaNodos[0]!;
    expect(tel.estado).toBe("sano");
    expect(tel.fallosInfraestructura).toBe(0);
    expect(tel.vecesEnCuarentena).toBe(0);

    // Intento de pasar secreto en entornoExtra lanza ErrorSeguridadSsh sin cuarentenar al nodo
    await expect(
      pool.ejecutarLote([
        {
          id: "secreto-prohibido",
          carpeta: DIR_PROYECTO,
          orden: "echo x",
          entornoExtra: { ANTHROPIC_API_KEY: "sk-ant-bloqueada" },
        },
      ]),
    ).rejects.toThrow(ErrorSeguridadSsh);

    expect(pool.estadoNodos()[0]!.estado).toBe("sano");
  });

  it("descarta nodos sin bwrap/podman y recupera un nodo cuarentenado al vencer la cuarentena (transición semi-abierta -> cerrado)", async () => {
    const simSinBwrap = await crearNodoSimulado({
      nombre: "sin-bwrap",
      nucleos: 4,
      usuarioSimulado: "esme_sinbwrap",
      sinAislamiento: true,
    });

    const bandera = path.join(RAIZ_TMP, "recuperado.flag");
    const simRecuperable = await crearNodoSimulado({
      nombre: "recuperable",
      nucleos: 2,
      usuarioSimulado: "esme_recup",
      banderaRecuperacion: bandera,
    });

    const pool = new PoolNodosEjecucion({
      nodos: [
        {
          id: "nodo-sin-aislamiento",
          tipo: "remoto",
          ejecutor: crearEjecutorParaNodo(simSinBwrap, "sinbwrap.nodo.test", "esme_sinbwrap"),
          opcionesDoctor: { rutaSshdConfig: sshdSeguroPath, usarSshdT: false },
        },
        {
          id: "nodo-recuperable",
          tipo: "remoto",
          ejecutor: crearEjecutorParaNodo(simRecuperable, "recup.nodo.test", "esme_recup"),
          opcionesDoctor: { rutaSshdConfig: sshdSeguroPath, usarSshdT: false },
          maxConcurrencia: 2,
        },
      ],
      umbralCircuitBreaker: 1,
      duracionCuarentenaMs: 120,
      maxReintentosPorTarea: 1,
      plazoEsperaCuarentenaMs: 1_000,
    });

    const sondeo = await pool.sondearNodos();
    expect(sondeo.find((n) => n.id === "nodo-sin-aislamiento")?.estado).toBe("descartado");
    expect(sondeo.find((n) => n.id === "nodo-sin-aislamiento")?.motivoDescarte).toContain("SIN_AISLAMIENTO_REMOTO");

    // El primer intento real de tarea falla con exit 255 (-> cuarentena de 120ms) y
    // el mock SSH escribe `bandera` de forma determinista antes de salir; así el
    // reintento semi-abierto tras la cuarentena siempre triunfa sin carreras de reloj.
    const res = await pool.ejecutarLote([
      { id: "rec-1", carpeta: DIR_PROYECTO, orden: "echo recuperado > src/rec.txt" },
    ]);

    expect(res.ok).toBe(true);
    expect(res.tareasCompletadas).toBe(1);
    expect(res.fallosRecuperados).toBe(1);
    const tel = res.telemetriaNodos.find((n) => n.id === "nodo-recuperable")!;
    expect(tel.estado).toBe("sano");
    expect(tel.vecesEnCuarentena).toBe(1);
    expect(tel.fallosInfraestructura).toBe(1);
  });

  it("valida parámetros numéricos (rechaza NaN/Infinity/negativos), IDs duplicados y pondera concurrencia por núcleos y RAM", () => {
    // Ponderación determinista por núcleos y RAM
    expect(
      calcularConcurrenciaNodo({ nucleos: 8, ramDisponibleMb: 8192, ramPorTareaMb: 512, topeGlobal: 16 }),
    ).toBe(8);
    expect(
      calcularConcurrenciaNodo({ nucleos: 16, ramDisponibleMb: 1536, ramPorTareaMb: 512, topeGlobal: 16 }),
    ).toBe(3);
    expect(
      calcularConcurrenciaNodo({ nucleos: 16, ramDisponibleMb: 32768, ramPorTareaMb: 512, topeGlobal: 6 }),
    ).toBe(6);
    expect(
      calcularConcurrenciaNodo({ nucleos: 8, ramDisponibleMb: 8192, ramPorTareaMb: 512, topeGlobal: 16, maxConcurrencia: 2 }),
    ).toBe(2);
    expect(
      calcularConcurrenciaNodo({ nucleos: 8, ramDisponibleMb: 0, ramPorTareaMb: 512, topeGlobal: 16 }),
    ).toBe(1);

    expect(() =>
      new PoolNodosEjecucion({
        nodos: [{ id: "local-malo", tipo: "local", binarioTar: "tar; id" }],
      }),
    ).toThrow(ErrorSeguridadSsh);

    expect(() =>
      calcularConcurrenciaNodo({ nucleos: 4, ramDisponibleMb: 4096, ramPorTareaMb: Number.NaN, topeGlobal: 8 }),
    ).toThrow();

    expect(() => new PoolNodosEjecucion({ nodos: [] })).toThrow();
    expect(
      () =>
        new PoolNodosEjecucion({
          nodos: [
            { id: "dup", tipo: "local" },
            { id: "dup", tipo: "local" },
          ],
        }),
    ).toThrow(/duplicado/i);

    expect(
      () =>
        new PoolNodosEjecucion({
          nodos: [{ id: "local-1", tipo: "local" }],
          duracionCuarentenaMs: Number.NaN,
        }),
    ).toThrow();

    expect(
      () =>
        new PoolNodosEjecucion({
          nodos: [{ id: "local-1", tipo: "local" }],
          umbralCircuitBreaker: 0,
        }),
    ).toThrow();
  });

  it("termina limpiamente sin bloqueo si todos los nodos mueren simultáneamente y soporta cancelación por AbortSignal", async () => {
    const simMuertoA = await crearNodoSimulado({
      nombre: "muerto-a",
      nucleos: 2,
      usuarioSimulado: "esme_ma",
      morirDespuesDeTareas: 0,
    });
    const simMuertoB = await crearNodoSimulado({
      nombre: "muerto-b",
      nucleos: 2,
      usuarioSimulado: "esme_mb",
      morirDespuesDeTareas: 0,
    });

    const poolMuerto = new PoolNodosEjecucion({
      nodos: [
        {
          id: "muerto-a",
          tipo: "remoto",
          ejecutor: crearEjecutorParaNodo(simMuertoA, "ma.nodo.test", "esme_ma"),
          opcionesDoctor: { rutaSshdConfig: sshdSeguroPath, usarSshdT: false },
          maxConcurrencia: 1,
        },
        {
          id: "muerto-b",
          tipo: "remoto",
          ejecutor: crearEjecutorParaNodo(simMuertoB, "mb.nodo.test", "esme_mb"),
          opcionesDoctor: { rutaSshdConfig: sshdSeguroPath, usarSshdT: false },
          maxConcurrencia: 1,
        },
      ],
      umbralCircuitBreaker: 1,
      duracionCuarentenaMs: 60_000,
      plazoEsperaCuarentenaMs: 100,
      maxReintentosPorTarea: 2,
    });

    const resMuerto = await poolMuerto.ejecutarLote([
      { id: "m-1", carpeta: DIR_PROYECTO, orden: "echo 1" },
      { id: "m-2", carpeta: DIR_PROYECTO, orden: "echo 2" },
    ]);
    expect(resMuerto.ok).toBe(false);
    expect(resMuerto.tareasCompletadas).toBe(0);
    expect(resMuerto.tareasFallidas).toBe(2);
    expect(resMuerto.integridadLocalIntacta).toBe(true);
    expect(resMuerto.telemetriaNodos.every((n) => n.estado === "cuarentena")).toBe(true);

    // AbortSignal cancela un lote sin colgarse y preserva la integridad local
    const simLentoAbort = await crearNodoSimulado({
      nombre: "abort-lento",
      nucleos: 1,
      usuarioSimulado: "esme_ab",
      retardoMs: 2_000,
    });
    const poolAbort = new PoolNodosEjecucion({
      nodos: [
        {
          id: "abort-lento",
          tipo: "remoto",
          ejecutor: crearEjecutorParaNodo(simLentoAbort, "ab.nodo.test", "esme_ab"),
          opcionesDoctor: { rutaSshdConfig: sshdSeguroPath, usarSshdT: false },
          maxConcurrencia: 1,
        },
      ],
    });
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 120);
    const resAbort = await poolAbort.ejecutarLote(
      [
        { id: "ab-1", carpeta: DIR_PROYECTO, orden: "echo 1" },
        { id: "ab-2", carpeta: DIR_PROYECTO, orden: "echo 2" },
      ],
      { senal: ac.signal },
    );
    expect(resAbort.ok).toBe(false);
    expect(resAbort.resultados).toHaveLength(2);
    expect(resAbort.resultados.some((r) => r.resultado.abortado)).toBe(true);
    expect(resAbort.integridadLocalIntacta).toBe(true);
    expect(poolAbort.estadoNodos()[0]!.estado).toBe("sano");
  });

  it("rechaza symlink padre en baseLocalCopias ANTES de crear carpetas dentro del proyecto real (integridad intacta) y cancela hermanas en vuelo ante ErrorSeguridadSsh", async () => {
    const huellaAntes = await huellaIntegridad(DIR_PROYECTO);
    const enlaceProyecto = path.join(RAIZ_TMP, "link-hacia-proyecto");
    await symlink(DIR_PROYECTO, enlaceProyecto);
    const baseFugada = path.join(enlaceProyecto, "copias-fugadas");

    const simHermanoLento = await crearNodoSimulado({
      nombre: "hermano-cancelado",
      nucleos: 1,
      usuarioSimulado: "esme_hc",
      retardoMs: 5_000,
    });

    const pool = new PoolNodosEjecucion({
      nodos: [
        {
          id: "local-symlink-hostil",
          tipo: "local",
          aislamiento: new AislamientoBwrap(),
          baseLocalCopias: baseFugada,
          maxConcurrencia: 1,
          nucleosEfectivos: 1,
        },
        {
          id: "remoto-hermano",
          tipo: "remoto",
          ejecutor: crearEjecutorParaNodo(simHermanoLento, "hc.nodo.test", "esme_hc"),
          opcionesDoctor: { rutaSshdConfig: sshdSeguroPath, usarSshdT: false },
          maxConcurrencia: 1,
        },
      ],
    });

    const t0 = Date.now();
    await expect(
      pool.ejecutarLote([
        { id: "s-1", carpeta: DIR_PROYECTO, orden: "echo primero" },
        { id: "s-2", carpeta: DIR_PROYECTO, orden: "echo segundo" },
      ]),
    ).rejects.toThrow(ErrorSeguridadSsh);
    const duracionMs = Date.now() - t0;

    // La hermana en vuelo (retardo 5s) fue cancelada de inmediato en lugar de esperar 5s
    expect(duracionMs).toBeLessThan(2_500);
    // Jamás se creó `copias-fugadas/` dentro de DIR_PROYECTO y la huella SHA-256 quedó intacta
    await expect(lstat(path.join(DIR_PROYECTO, "copias-fugadas"))).rejects.toThrow();
    const huellaDespues = await huellaIntegridad(DIR_PROYECTO);
    expect(huellaDespues.sha256).toBe(huellaAntes.sha256);

    // Pre-validación de entornoExtra rechaza antes de lanzar cualquier tarea (ni siquiera arranca la tarea 1)
    const tPre = Date.now();
    await expect(
      pool.ejecutarLote([
        { id: "pre-1", carpeta: DIR_PROYECTO, orden: "sleep 10" },
        { id: "pre-2", carpeta: DIR_PROYECTO, orden: "echo x", entornoExtra: { ANTHROPIC_API_KEY: "sk-ant" } },
      ]),
    ).rejects.toThrow(ErrorSeguridadSsh);
    expect(Date.now() - tPre).toBeLessThan(1_000);
  });

  it("preserva la cuarentena de un nodo con 2 slots concurrentes aunque el slot lanzado antes del fallo termine con éxito después", async () => {
    // Slot 1 entra con N=1 (duerme 250ms y termina bien); Slot 2 entra con N=2 > 1 y cae con exit 255 de inmediato (~20ms)
    const simDosSlots = await crearNodoSimulado({
      nombre: "dos-slots-race",
      nucleos: 4,
      usuarioSimulado: "esme_race",
      retardoMs: 250,
      morirDespuesDeTareas: 1,
    });
    const simRespaldo = await crearNodoSimulado({
      nombre: "respaldo-race",
      nucleos: 2,
      usuarioSimulado: "esme_resprace",
    });

    const pool = new PoolNodosEjecucion({
      nodos: [
        {
          id: "nodo-dos-slots",
          tipo: "remoto",
          ejecutor: crearEjecutorParaNodo(simDosSlots, "race.nodo.test", "esme_race"),
          opcionesDoctor: { rutaSshdConfig: sshdSeguroPath, usarSshdT: false },
          maxConcurrencia: 2,
        },
        {
          id: "nodo-respaldo",
          tipo: "remoto",
          ejecutor: crearEjecutorParaNodo(simRespaldo, "resprace.nodo.test", "esme_resprace"),
          opcionesDoctor: { rutaSshdConfig: sshdSeguroPath, usarSshdT: false },
          maxConcurrencia: 2,
        },
      ],
      umbralCircuitBreaker: 1,
      duracionCuarentenaMs: 60_000,
      maxReintentosPorTarea: 2,
    });

    const res = await pool.ejecutarLote([
      { id: "r-1", carpeta: DIR_PROYECTO, orden: "echo 1 > src/r1.txt" },
      { id: "r-2", carpeta: DIR_PROYECTO, orden: "echo 2 > src/r2.txt" },
      { id: "r-3", carpeta: DIR_PROYECTO, orden: "echo 3 > src/r3.txt" },
      { id: "r-4", carpeta: DIR_PROYECTO, orden: "echo 4 > src/r4.txt" },
    ]);

    expect(res.ok).toBe(true);
    expect(res.tareasCompletadas).toBe(4);
    const telDosSlots = res.telemetriaNodos.find((n) => n.id === "nodo-dos-slots")!;
    // El éxito tardío de slot 1 NO debe borrar la cuarentena abierta por el fallo de slot 2
    expect(telDosSlots.fallosInfraestructura).toBeGreaterThanOrEqual(1);
    expect(telDosSlots.vecesEnCuarentena).toBe(1);
    expect(telDosSlots.estado).toBe("cuarentena");
    expect(telDosSlots.cuarentenaHastaMs).not.toBeNull();
  });
});
