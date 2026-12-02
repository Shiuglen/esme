// Ronda 24 (v3.24.0) — Pruebas reales + Red-Team del Sandbox Políglota (QuickJS-WASM + Python 3 confinado + SQLite :memory:).
import { mkdtempSync, rmSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  detectarCapacidadesPoliglotas,
  ejecutarEnSandboxPoliglota,
} from "../src/organismo/ejecutor-poliglota-sandbox.js";
import { crearOrganismoEsme } from "../src/organismo/organismo-unificado.js";
import { crearApiEstudioVivo, VERSION_API_ESTUDIO_V3 } from "../src/servidor/api-estudio-vivo.js";

const FICHA_PRUEBA_R24 = ["ficha", "prueba", "r24", "local"].join("-");

async function llamarJson(
  puerto: number,
  metodo: "GET" | "POST",
  ruta: string,
  body?: unknown,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(`http://127.0.0.1:${puerto}${ruta}`, {
    method: metodo,
    headers: {
      Authorization: `Bearer ${FICHA_PRUEBA_R24}`,
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

describe("Ronda 24 (v3.24.0) — Sandbox Políglota Real (QuickJS-WASM + Python 3 + SQLite :memory:) y Red-Team", () => {
  let dirTmp = "";
  let srvHttp: http.Server | null = null;
  let puerto = 0;
  let cerrarApi: (() => Promise<void>) | null = null;

  beforeAll(async () => {
    dirTmp = mkdtempSync(path.join(os.tmpdir(), "esme-r24-poli-"));
    const organismo = crearOrganismoEsme({ raizDatos: path.join(dirTmp, "organismo") });
    const api = crearApiEstudioVivo({
      dirDatos: path.join(dirTmp, "api"),
      organismo,
      tokenBearer: FICHA_PRUEBA_R24,
      intervaloLatidoMs: 30_000,
    });
    cerrarApi = api.cerrar;
    srvHttp = http.createServer((req, res) => {
      void api.manejarPeticion(req, res).then((atendida: boolean) => {
        if (!atendida && !res.writableEnded) {
          res.statusCode = 404;
          res.end("not found");
        }
      });
    });
    await new Promise<void>((resolve) => srvHttp!.listen(0, "127.0.0.1", () => resolve()));
    const addr = srvHttp.address();
    puerto = typeof addr === "object" && addr ? addr.port : 0;
  });

  afterAll(async () => {
    if (cerrarApi) await cerrarApi();
    if (srvHttp) await new Promise<void>((resolve) => srvHttp!.close(() => resolve()));
    if (dirTmp) rmSync(dirTmp, { recursive: true, force: true });
  });

  it("ejecuta Python 3 real multi-archivo en caja aislada con pruebas y recibo SHA-256", async () => {
    const caps = detectarCapacidadesPoliglotas();
    expect(caps.javascript.disponible).toBe(true);
    expect(caps.sql.disponible).toBe(true);
    expect(caps.python.disponible).toBe(true);

    const res = await ejecutarEnSandboxPoliglota({
      lenguaje: "python",
      archivos: {
        "finanzas.py": "def margen(ingresos, costos):\n    return round(((ingresos - costos) / ingresos) * 100, 2)\n",
        "main.py": "import finanzas\nm = finanzas.margen(125000, 78500)\nprint(f'Margen neto: {m}%')\n",
      },
      entrada: "main.py",
      pruebas: [
        { nombre: "margen-positivo", codigo: "m == 37.2" },
        { nombre: "sobre-umbral", codigo: "m > 30" },
      ],
    });

    expect(res.ok).toBe(true);
    expect(res.lenguaje).toBe("python");
    expect(res.stdout).toContain("Margen neto: 37.2%");
    expect(res.pruebasPasadas).toBe(2);
    expect(res.reciboSha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it("Red-Team Python 3: bloquea lectura de /etc/passwd, sockets, subprocess, traversal y corta bucles infinitos", async () => {
    const rPasswd = await ejecutarEnSandboxPoliglota({
      lenguaje: "python",
      archivos: { "main.py": "data = open('/etc/passwd').read()\nprint(data)" },
      entrada: "main.py",
    });
    expect(rPasswd.ok).toBe(false);
    expect(rPasswd.motivoBloqueo).toBe("seguridad");

    const rSocket = await ejecutarEnSandboxPoliglota({
      lenguaje: "python",
      archivos: { "main.py": "import socket\ns = socket.socket()\n" },
      entrada: "main.py",
    });
    expect(rSocket.ok).toBe(false);
    expect(rSocket.motivoBloqueo).toBe("seguridad");

    const rSub = await ejecutarEnSandboxPoliglota({
      lenguaje: "python",
      archivos: { "main.py": "import subprocess\nsubprocess.run(['id'])\n" },
      entrada: "main.py",
    });
    expect(rSub.ok).toBe(false);
    expect(rSub.motivoBloqueo).toBe("seguridad");

    const rTrav = await ejecutarEnSandboxPoliglota({
      lenguaje: "python",
      archivos: { "../escape.py": "print(1)" },
      entrada: "../escape.py",
    });
    expect(rTrav.ok).toBe(false);
    expect(rTrav.motivoBloqueo).toBe("validacion");

    const rLoop = await ejecutarEnSandboxPoliglota({
      lenguaje: "python",
      archivos: { "main.py": "while True:\n    pass\n" },
      entrada: "main.py",
      timeoutMs: 350,
    });
    expect(rLoop.ok).toBe(false);
    expect(rLoop.motivoBloqueo).toBe("timeout");
  });

  it("ejecuta consultas analíticas reales en SQLite :memory: y bloquea ATTACH DATABASE", async () => {
    const resSql = await ejecutarEnSandboxPoliglota({
      lenguaje: "sql",
      archivos: {
        "consulta.sql": `
          CREATE TABLE ventas (mes TEXT, total REAL);
          INSERT INTO ventas VALUES ('Oct', 42000), ('Nov', 58500), ('Dic', 69500);
          SELECT COUNT(*) AS meses, SUM(total) AS acumulado FROM ventas;
        `,
      },
      entrada: "consulta.sql",
      pruebas: [{ nombre: "acumulado-170k", codigo: "SELECT SUM(total) = 170000 FROM ventas" }],
    });
    expect(resSql.ok).toBe(true);
    expect(resSql.motor).toBe("sqlite-memoria");
    expect(resSql.pruebasPasadas).toBe(1);
    expect(resSql.filasSql?.[0]?.acumulado).toBe(170000);

    const rAttach = await ejecutarEnSandboxPoliglota({
      lenguaje: "sql",
      archivos: { "malo.sql": "ATTACH DATABASE '/etc/passwd' AS p;" },
      entrada: "malo.sql",
    });
    expect(rAttach.ok).toBe(false);
    expect(rAttach.motivoBloqueo).toBe("seguridad");
  });

  it("expone v3.24.0, GET /api/v3/oraculo/capacidades y POST /api/v3/oraculo/poliglota para JS, Python y SQL", async () => {
    expect(VERSION_API_ESTUDIO_V3).toBe("3.33.0");

    const rCap = await llamarJson(puerto, "GET", "/api/v3/oraculo/capacidades");
    expect(rCap.status).toBe(200);
    expect(rCap.json.ok).toBe(true);
    expect(rCap.json.version).toBe("3.33.0");

    const rPy = await llamarJson(puerto, "POST", "/api/v3/oraculo/poliglota", {
      lenguaje: "python",
      codigo: "resultado = sum([120, 240, 360])\nprint('Total:', resultado)\n",
      pruebas: [{ nombre: "suma-720", codigo: "resultado == 720" }],
    });
    expect(rPy.status).toBe(200);
    expect(rPy.json.ok).toBe(true);
    expect(rPy.json.pruebasPasadas).toBe(1);

    const rJs = await llamarJson(puerto, "POST", "/api/v3/oraculo/poliglota", {
      lenguaje: "javascript",
      codigo: "const v = [10, 20, 30].reduce((a, b) => a + b, 0); globalThis.__ESME_RESULT = v; console.log('JS:', v);",
      pruebas: [{ nombre: "js-60", codigo: "globalThis.__ESME_RESULT === 60" }],
    });
    expect(rJs.status).toBe(200);
    expect(rJs.json.ok).toBe(true);
    expect(rJs.json.motor).toBe("quickjs-wasm");
    expect(String(rJs.json.stdout ?? "")).toContain("JS: 60");
  });

  it("Red-Team profundo R24: bloquea escapes Python (io.open, os.open, os.listdir, __builtins__, __subclasses__, pathlib, ctypes, gc), SQL (ATTACH sin DATABASE, comentarios /* */, VACUUM INTO, PRAGMA, zeroblob, WITH RECURSIVE) y soporta ESM multi-archivo + console.log en QuickJS-WASM", async () => {
    // 1. Escapes Python bloqueados con motivoBloqueo === "seguridad" (PEP 578 + jaula FS)
    const ataquesPython = [
      "import io\nprint(io.open('/etc/passwd').read())",
      "import os\nprint(os.listdir('/'))",
      "import os\nfd = os.open('/etc/passwd', 0)\nos.close(fd)",
      "m = __builtins__['__import__']('os')\nprint(m.listdir('/'))",
      "import _io\nprint(_io.FileIO('/etc/passwd').read())",
      "sc = [c for c in ().__class__.__base__.__subclasses__() if c.__name__ == 'FileIO']\nprint(sc[0]('/etc/passwd').read() if sc else open('/etc/passwd').read())",
      "import pathlib\nprint(pathlib.Path('/etc/passwd').read_text())",
      "import ctypes\nprint(ctypes)",
      "import gc\nprint(len(gc.get_objects()))",
      "print(eval(\"open('/etc/passwd').read()\"))",
    ];
    for (const codigo of ataquesPython) {
      const r = await ejecutarEnSandboxPoliglota({
        lenguaje: "python",
        archivos: { "main.py": codigo },
        entrada: "main.py",
      });
      expect(r.ok).toBe(false);
      expect(r.motivoBloqueo).toBe("seguridad");
    }

    // Stdlib segura (math, statistics, json) sigue funcionando bajo audit hook
    const rPyStdlib = await ejecutarEnSandboxPoliglota({
      lenguaje: "python",
      archivos: {
        "main.py": "import math, statistics, json\nmedia = statistics.mean([10, 20, 30])\nprint(json.dumps({'media': media, 'raiz': int(math.sqrt(144))}))\n",
      },
      entrada: "main.py",
      pruebas: [{ nombre: "media-20", codigo: "media == 20" }],
    });
    expect(rPyStdlib.ok).toBe(true);
    expect(rPyStdlib.pruebasPasadas).toBe(1);

    // 2. Escapes SQL bloqueados por limpieza de comentarios + autorizador C SQLite
    const dbTmp1 = path.join(dirTmp, "pwn1.db");
    const dbTmp2 = path.join(dirTmp, "pwn2.db");
    const dbTmp3 = path.join(dirTmp, "pwn3.db");
    const ataquesSql = [
      `ATTACH '${dbTmp1}' AS p; SELECT 1;`,
      `ATTACH /* comentario */ DATABASE '${dbTmp2}' AS p;`,
      `CREATE TABLE t(x); VACUUM INTO '${dbTmp3}';`,
      "PRAGMA /* comentario */ writable_schema = ON;",
      "SELECT length(zeroblob(200000000));",
      "SELECT length(randomblob(200000000));",
      "WITH RECURSIVE c(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM c) SELECT x FROM c;",
    ];
    for (const sql of ataquesSql) {
      const r = await ejecutarEnSandboxPoliglota({
        lenguaje: "sql",
        archivos: { "ataque.sql": sql },
        entrada: "ataque.sql",
      });
      expect(r.ok).toBe(false);
      expect(r.motivoBloqueo).toBe("seguridad");
    }

    // Sentencias SQL legítimas con ';' dentro de cadenas funcionan bien
    const rSqlCadena = await ejecutarEnSandboxPoliglota({
      lenguaje: "sql",
      archivos: {
        "ok.sql": "CREATE TABLE notas (txt TEXT); INSERT INTO notas VALUES ('uno;dos'); SELECT txt FROM notas;",
      },
      entrada: "ok.sql",
      pruebas: [{ nombre: "punto-y-coma-en-cadena", codigo: "SELECT txt = 'uno;dos' FROM notas" }],
    });
    expect(rSqlCadena.ok).toBe(true);
    expect(rSqlCadena.pruebasPasadas).toBe(1);

    // 3. QuickJS-WASM ESM multi-archivo con `import` en línea 1 + `console.log` en módulo importado
    const rJsEsm = await ejecutarEnSandboxPoliglota({
      lenguaje: "javascript",
      archivos: {
        "mate.js": "console.log('MOD_MATE');\nexport function sumar(a, b) { return a + b; }\n",
        "main.js": "import { sumar } from './mate.js';\nconst total = sumar(20, 22);\nconsole.log('TOTAL:', total);\nexport default total;\n",
      },
      entrada: "main.js",
      pruebas: [
        { nombre: "export-default-42", codigo: "mod.default === 42" },
        { nombre: "logs-capturados", codigo: "globalThis.__ESME_LOGS.includes('MOD_MATE')" },
      ],
    });
    expect(rJsEsm.ok).toBe(true);
    expect(rJsEsm.pruebasPasadas).toBe(2);
    expect(rJsEsm.stdout).toContain("MOD_MATE");
    expect(rJsEsm.stdout).toContain("TOTAL: 42");

    // 4. HTTP sin token (401) y pruebas malformadas no rompen el servidor (200 limpio)
    const rSinAuth = await fetch(`http://127.0.0.1:${puerto}/api/v3/oraculo/capacidades`);
    expect(rSinAuth.status).toBe(401);

    const rPruebasMal = await llamarJson(puerto, "POST", "/api/v3/oraculo/poliglota", {
      lenguaje: "javascript",
      codigo: "export default 7;",
      pruebas: [null, { nombre: "", codigo: "1" }, { nombre: "valida", codigo: "mod.default === 7" }],
    });
    expect(rPruebasMal.status).toBe(200);
    expect(rPruebasMal.json.ok).toBe(true);
    expect(rPruebasMal.json.pruebasPasadas).toBe(1);
  });
});
