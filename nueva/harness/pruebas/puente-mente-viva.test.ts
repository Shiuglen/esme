import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { chmod, mkdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { jsonCanonico } from "../src/dirigir/recibo.js";
import {
  ARCHIVO_ARISTAS_JSONL,
  ARCHIVO_NODOS_JSONL,
  ARCHIVO_SUENIO_JSON,
  FORMATO_MANIFIESTO_MIND,
  crearPuenteMenteViva,
  validarDirDatosAislado,
  verificarManifiestoMind,
} from "../src/memoria/index.js";

const execFileAsync = promisify(execFile);
const DIR_BASE = "/tmp/esme-swarm-r12-mente";

describe("Ronda 12 — Puente Vivo de Mente Bi-Temporal + Grafo + Auto-Dream SHY", () => {
  beforeAll(async () => {
    await rm(DIR_BASE, { recursive: true, force: true });
    await mkdir(DIR_BASE, { recursive: true, mode: 0o700 });
  });

  afterAll(async () => {
    await rm(DIR_BASE, { recursive: true, force: true });
  });

  it("bloquea fail-closed mente_v2, ~/.config/Esme/mente, ~/rea, ~/.ssh, traversal y enlaces simbólicos", async () => {
    const home = os.homedir();
    const rutasProhibidas = [
      "/home/usuario/esme/data/mente_v2",
      "/home/usuario/esme/data/mente_v2/sub",
      path.join(home, ".config", "Esme", "mente"),
      "~/.config/Esme/mente",
      "~/rea",
      path.join(home, "rea", "notas"),
      "~/.ssh",
      path.join(home, ".ssh"),
      "/etc",
      "/proc",
      "/",
      home,
      "/tmp",
      "/tmp/esme-swarm-r12-mente/../mente_v2",
      "/tmp/esme-swarm-r12-mente/%2e%2e/secret",
      "/tmp/esme-swarm-r12-mente/subdir/mente_v2",
      "/tmp/esme-swarm-r12-mente/\x00nulo",
    ];

    for (const r of rutasProhibidas) {
      expect(() => validarDirDatosAislado(r)).toThrow();
      expect(() => crearPuenteMenteViva({ dirDatos: r })).toThrow();
    }

    // Symlink apuntando a directorio real en /tmp -> bloqueado
    const destinoReal = path.join(DIR_BASE, "real-dir");
    const enlaceDir = path.join(DIR_BASE, "sym-dir");
    await mkdir(destinoReal, { recursive: true, mode: 0o700 });
    await symlink(destinoReal, enlaceDir);
    expect(() => crearPuenteMenteViva({ dirDatos: enlaceDir })).toThrow(/enlace simbólico/i);

    // Symlink apuntando hacia mente_v2 -> bloqueado
    const enlaceMenteV2 = path.join(DIR_BASE, "sym-mente-v2");
    await symlink("/home/usuario/esme/data/mente_v2", enlaceMenteV2);
    expect(() => crearPuenteMenteViva({ dirDatos: enlaceMenteV2 })).toThrow();

    // Symlink en archivo JSONL interno (`O_NOFOLLOW`) -> bloqueado al abrir
    const dirConSymInterno = path.join(DIR_BASE, "dir-sym-interno");
    await mkdir(dirConSymInterno, { recursive: true, mode: 0o700 });
    const archivoExterno = path.join(DIR_BASE, "externo.jsonl");
    await writeFile(archivoExterno, "", { encoding: "utf-8", mode: 0o600 });
    await symlink(archivoExterno, path.join(dirConSymInterno, ARCHIVO_NODOS_JSONL));
    expect(() => crearPuenteMenteViva({ dirDatos: dirConSymInterno })).toThrow(/enlace simbólico|ELOOP/i);
  });

  it("persiste atómicamente en JSONL 0600, redacta secretos, detecta manipulación SHA-256 y bloquea prototype pollution", async () => {
    const dir = path.join(DIR_BASE, "caso-persistencia");
    let tick = Date.parse("2026-11-29T10:00:00.000Z");
    const puente = crearPuenteMenteViva({ dirDatos: dir, ahora: () => new Date(tick) });

    const r = puente.recordar({
      texto: "Conectar API usando OPENAI_API_KEY=sk-proj-supersecreto1234567890abcd y token ghp_abcdef1234567890",
      nivel: "context",
      dominio: "integraciones",
      origen: "usuario",
    });

    expect(r.ok).toBe(true);
    expect(r.secretosRedactados).toBe(true);
    expect(r.nodo.texto).not.toContain("sk-proj-supersecreto");
    expect(r.nodo.texto).not.toContain("ghp_abcdef");
    expect(r.nodo.texto).toContain("[SECRETO_REDACTADO]");
    expect(r.nodo.sha256).toMatch(/^[a-f0-9]{64}$/);

    // Verificar permisos 0600 en disco y ausencia del secreto crudo
    const rutaJsonl = path.join(dir, ARCHIVO_NODOS_JSONL);
    const st = await stat(rutaJsonl);
    expect(st.mode & 0o777).toBe(0o600);
    const crudo = await readFile(rutaJsonl, "utf-8");
    expect(crudo).not.toContain("sk-proj-supersecreto");

    // Recargar desde disco conserva el estado verificado
    const puenteRecargado = crearPuenteMenteViva({ dirDatos: dir, ahora: () => new Date(tick + 60_000) });
    expect(puenteRecargado.obtenerGrafo().nodos).toHaveLength(1);
    expect(puenteRecargado.obtenerGrafo().nodos[0]?.id).toBe(r.nodo.id);

    // Manipular 1 campo en JSONL -> falla fail-closed al recargar
    await writeFile(rutaJsonl, crudo.replace("integraciones", "manipulado"), { encoding: "utf-8", mode: 0o600 });
    expect(() => crearPuenteMenteViva({ dirDatos: dir })).toThrow(/SHA-256/i);

    // Prototype pollution en JSONL -> falla fail-closed
    const dirProto = path.join(DIR_BASE, "caso-proto");
    await mkdir(dirProto, { recursive: true, mode: 0o700 });
    await writeFile(
      path.join(dirProto, ARCHIVO_NODOS_JSONL),
      '{"__proto__":{"polluted":true},"id":"mem-123"}\n',
      { encoding: "utf-8", mode: 0o600 },
    );
    await chmod(path.join(dirProto, ARCHIVO_NODOS_JSONL), 0o600);
    expect(() => crearPuenteMenteViva({ dirDatos: dirProto })).toThrow(/prototipo/i);
  });

  it("impone estrictamente hold > constraint > context, registra aristas reemplaza/relaciona y permite búsqueda BM25 + histórica", async () => {
    const dir = path.join(DIR_BASE, "caso-jerarquia");
    let nowIso = "2026-11-01T09:00:00.000Z";
    const puente = crearPuenteMenteViva({ dirDatos: dir, ahora: () => new Date(nowIso) });

    // 1. Regla `hold` inquebrantable
    const holdRes = puente.recordar({
      texto: "NUNCA ejecutar eval dinámico en el motor del navegador agéntico",
      nivel: "hold",
      dominio: "seguridad",
      claveSemantica: "politica-eval-navegador",
    });

    // 2. Intento de `context` contradiciendo `hold` -> JAMÁS puede sobrescribir `hold`!
    nowIso = "2026-11-05T09:00:00.000Z";
    const intentoContext = puente.recordar({
      texto: "Ejecutar eval dinámico en el motor del navegador agéntico para pruebas rápidas",
      nivel: "context",
      dominio: "seguridad",
      claveSemantica: "politica-eval-navegador",
    });
    expect(intentoContext.sobrescrituraBloqueadaPorJerarquia).toBe(true);
    expect(intentoContext.bloqueadoPorIds).toContain(holdRes.nodo.id);
    expect(intentoContext.reemplazos).toHaveLength(0);

    // 3. Intento de `constraint` contradiciendo `hold` -> bloqueado contra `hold`, sí reemplaza al `context` inferior!
    nowIso = "2026-11-06T09:00:00.000Z";
    const intentoConstraint = puente.recordar({
      texto: "Permitir eval dinámico en el motor del navegador agéntico bajo demanda",
      nivel: "constraint",
      dominio: "seguridad",
      claveSemantica: "politica-eval-navegador",
    });
    expect(intentoConstraint.sobrescrituraBloqueadaPorJerarquia).toBe(true);
    expect(intentoConstraint.bloqueadoPorIds).toContain(holdRes.nodo.id);
    expect(intentoConstraint.reemplazos).not.toContain(holdRes.nodo.id);
    expect(intentoConstraint.reemplazos).toContain(intentoContext.nodo.id);

    // Verificar que `hold` sigue 100 % activo y sin arista `reemplaza` entrante
    const grafo1 = puente.obtenerGrafo();
    const holdActual = grafo1.nodos.find((n) => n.id === holdRes.nodo.id)!;
    expect(holdActual.reemplazadoEn).toBeUndefined();
    expect(grafo1.aristas.some((a) => a.tipo === "reemplaza" && a.destino === holdRes.nodo.id)).toBe(false);
    expect(grafo1.aristas.some((a) => a.tipo === "relaciona" && a.destino === holdRes.nodo.id)).toBe(true);

    // 4. Evolución bi-temporal válida (`constraint` actualiza `constraint` previo -> arista `reemplaza`)
    // y verificación de que `context` tampoco puede sobrescribir a `constraint`
    nowIso = "2026-11-10T10:00:00.000Z";
    const c1 = puente.recordar({
      texto: "puerto-estudio: 3840 en bucle local 127.0.0.1",
      nivel: "constraint",
      dominio: "servidor",
    });
    nowIso = "2026-11-12T10:00:00.000Z";
    const ctxVsConst = puente.recordar({
      texto: "puerto-estudio: 9999 expuesto públicamente",
      nivel: "context",
      dominio: "servidor",
    });
    expect(ctxVsConst.sobrescrituraBloqueadaPorJerarquia).toBe(true);
    expect(ctxVsConst.bloqueadoPorIds).toContain(c1.nodo.id);
    expect(ctxVsConst.reemplazos).toHaveLength(0);

    nowIso = "2026-11-20T10:00:00.000Z";
    const c2 = puente.recordar({
      texto: "puerto-estudio: 4840 en bucle local 127.0.0.1",
      nivel: "constraint",
      dominio: "servidor",
    });
    expect(c2.sobrescrituraBloqueadaPorJerarquia).toBe(false);
    expect(c2.reemplazos).toContain(c1.nodo.id);

    const grafo2 = puente.obtenerGrafo();
    const c1Post = grafo2.nodos.find((n) => n.id === c1.nodo.id)!;
    expect(c1Post.reemplazadoEn).toBe("2026-11-20T10:00:00.000Z");
    expect(c1Post.reemplazadoPor).toBe(c2.nodo.id);
    expect(grafo2.aristas.some((a) => a.tipo === "reemplaza" && a.origen === c2.nodo.id && a.destino === c1.nodo.id)).toBe(
      true,
    );

    // 5. Búsqueda híbrida BM25 + prioridad (`hold` primero sobre `constraint` y `context`)
    const resEval = puente.buscar("eval navegador", 5);
    expect(resEval.length).toBeGreaterThanOrEqual(2);
    expect(resEval[0]?.nodo.id).toBe(holdRes.nodo.id);
    expect(resEval[0]?.nodo.nivel).toBe("hold");

    // 6. Consulta bi-temporal histórica: el 15 nov el puerto vigente era 3840 (constraint arriba); hoy es 4840
    const resPasado = puente.buscar("puerto-estudio", { enFecha: "2026-11-15T00:00:00.000Z" });
    expect(resPasado[0]?.nodo.id).toBe(c1.nodo.id);
    expect(resPasado.some((r) => r.nodo.id === c2.nodo.id)).toBe(false);

    const resPresente = puente.buscar("puerto-estudio", 5);
    expect(resPresente).toHaveLength(1);
    expect(resPresente[0]?.nodo.id).toBe(c2.nodo.id);
  });

  it("ejecuta Auto-Dream en 4 fases (deduplicación + SHY preservando hold/constraint/bajaFrecuencia + poda) y exporta .mind verificable", async () => {
    const dir = path.join(DIR_BASE, "caso-autodream-mind");
    let nowIso = "2026-06-01T10:00:00.000Z";
    const puente = crearPuenteMenteViva({ dirDatos: dir, ahora: () => new Date(nowIso) });

    const hold = puente.recordar({
      texto: "Jamás leer cookies crudas del navegador del usuario",
      nivel: "hold",
      dominio: "privacidad",
    });
    const constraint = puente.recordar({
      texto: "Exigir Bearer con timingSafeEqual en toda ruta /api/v3",
      nivel: "constraint",
      dominio: "servidor",
    });
    const fiscal = puente.recordar({
      texto: "Cierre fiscal trimestral modelo 303 antes del día 20",
      nivel: "context",
      dominio: "finanzas",
      confianza: 0.9,
      bajaFrecuenciaCritica: true,
    });
    const utilRecibo = puente.recordar({
      texto: "Patrón Vitest paralelo verificado en recibo verde",
      nivel: "context",
      dominio: "pruebas",
      confianza: 0.85,
    });
    // Nota vieja que caducará (> 90 días)
    const vieja = puente.recordar({
      texto: "Apunte temporal obsoleto sobre experimento descartado de mayo",
      nivel: "context",
      dominio: "borrador",
      confianza: 0.8,
    });

    // Duplicados de contexto + exceso de carga sináptica en noviembre
    nowIso = "2026-11-29T10:00:00.000Z";
    puente.recordar({
      texto: "Recordatorio duplicado revisar logs locales del estudio",
      nivel: "context",
      dominio: "ops",
      confianza: 0.8,
    });
    nowIso = "2026-11-29T10:05:00.000Z";
    puente.recordar({
      texto: "Recordatorio duplicado revisar logs locales del estudio",
      nivel: "context",
      dominio: "ops",
      confianza: 0.8,
    });
    const ruidoA = puente.recordar({
      texto: "Idea suelta A sobre tipografía experimental secundaria",
      nivel: "context",
      dominio: "diseno",
      confianza: 0.9,
    });
    const ruidoB = puente.recordar({
      texto: "Idea suelta B sobre paleta auxiliar temporal",
      nivel: "context",
      dominio: "diseno",
      confianza: 0.9,
    });

    // Presupuesto sináptico ajustado (4.2): inmunes + útil suman 1.0 + 0.9 + 0.9 + 0.85 = 3.65 -> queda 0.55 para el resto
    const informe = puente.ejecutarAutoDream({
      presupuestoSinaptico: 4.2,
      recibosUtiles: [utilRecibo.nodo.id],
      ahora: "2026-11-29T12:00:00.000Z",
    });

    expect(informe.ciclo).toBe(1);
    expect(informe.reciboSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(informe.nodosConsolidados).toBe(1);
    expect(informe.fases.consolidar.shy.presupuestoCumplido).toBe(true);
    expect(informe.fases.consolidar.shy.inmunesPreservados).toEqual(
      expect.arrayContaining([hold.nodo.id, constraint.nodo.id, fiscal.nodo.id]),
    );
    expect(informe.fases.consolidar.shy.utilesPreservados).toContain(utilRecibo.nodo.id);
    expect(informe.fases.podar.archivados).toContain(vieja.nodo.id);
    expect(informe.holdsIntactos).toBe(1);

    const grafo = puente.obtenerGrafo();
    const porId = new Map(grafo.nodos.map((n) => [n.id, n]));
    // `hold`, `constraint`, `bajaFrecuenciaCritica` y útil verificado intactos bit-a-bit!
    expect(porId.get(hold.nodo.id)?.confianza).toBe(1.0);
    expect(porId.get(hold.nodo.id)?.archivado).toBeUndefined();
    expect(porId.get(constraint.nodo.id)?.confianza).toBe(0.9);
    expect(porId.get(fiscal.nodo.id)?.confianza).toBe(0.9);
    expect(porId.get(fiscal.nodo.id)?.archivado).toBeUndefined();
    expect(porId.get(utilRecibo.nodo.id)?.confianza).toBe(0.85);
    // Ruido reescalado proporcionalmente hacia abajo
    expect(porId.get(ruidoA.nodo.id)!.confianza).toBeLessThan(0.9);
    expect(porId.get(ruidoB.nodo.id)!.confianza).toBeLessThan(0.9);
    // Vieja archivada (sin borrar el historial de auditoría)
    expect(porId.get(vieja.nodo.id)?.archivado).toBe(true);

    // Verificar persistencia 0600 de todos los archivos
    for (const f of [ARCHIVO_NODOS_JSONL, ARCHIVO_ARISTAS_JSONL, ARCHIVO_SUENIO_JSON]) {
      const st = await stat(path.join(dir, f));
      expect(st.mode & 0o777).toBe(0o600);
    }

    // Exportar manifiesto `.mind` verificable con SHA-256 canónico
    const mind = puente.exportarMind();
    expect(mind.formato).toBe(FORMATO_MANIFIESTO_MIND);
    expect(mind.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(mind.ultimoSuenio?.reciboSha256).toBe(informe.reciboSha256);
    expect(verificarManifiestoMind(mind)).toEqual({ valido: true });

    // Alterar manifiesto `.mind` -> rechazado fail-closed!
    const alterado = structuredClone(mind);
    (alterado.nodos[0] as { texto: string }).texto = "texto alterado maliciosamente";
    expect(verificarManifiestoMind(alterado).valido).toBe(false);
  });

  it("interopera bit-a-bit con `python3 -m daimon.puente_estudio` (SHA-256 compartido en disco)", async () => {
    const dir = path.join(DIR_BASE, "caso-interop-py");
    const puente = crearPuenteMenteViva({
      dirDatos: dir,
      ahora: () => new Date("2026-11-29T14:00:00.000Z"),
    });
    const hold = puente.recordar({
      texto: "Regla hold interoperable entre TypeScript y Python",
      nivel: "hold",
      dominio: "arquitectura",
    });
    const ctx = puente.recordar({
      texto: "Nota de contexto temporal sujeta a reescalado SHY Python",
      nivel: "context",
      dominio: "arquitectura",
      confianza: 0.8,
    });

    const raizWorktree = path.resolve(process.cwd(), "..", "..");
    const { stdout } = await execFileAsync(
      "python3",
      ["-m", "daimon.puente_estudio", "--ruta-datos", dir, "--accion", "suenio", "--presupuesto", "1.2"],
      {
        cwd: raizWorktree,
        env: { ...process.env, PYTHONPATH: raizWorktree },
        timeout: 15_000,
      },
    );
    const resPy = JSON.parse(stdout) as { ok: boolean; informe: { shy: { reescalados: string[]; inmunesPreservados: string[] } } };
    expect(resPy.ok).toBe(true);
    expect(resPy.informe.shy.inmunesPreservados).toContain(hold.nodo.id);
    expect(resPy.informe.shy.reescalados).toContain(ctx.nodo.id);

    // Recargar en TypeScript verifica todas las huellas SHA-256 re-selladas por Python!
    const recargado = crearPuenteMenteViva({ dirDatos: dir });
    const g = recargado.obtenerGrafo();
    const hRec = g.nodos.find((n) => n.id === hold.nodo.id)!;
    const cRec = g.nodos.find((n) => n.id === ctx.nodo.id)!;
    expect(hRec.confianza).toBe(1.0);
    expect(cRec.confianza).toBeCloseTo(0.2, 4);
    expect(g.ultimoSuenio?.reciboSha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it("regresiones #260-1..5: HOME spoofed, .mind/suenio forjados, secretos en metadatos, rollback RAM/disco y recibosUtiles en Fase 2", async () => {
    const shaHex = (s: string) => createHash("sha256").update(s, "utf-8").digest("hex");

    // #260-1: HOME spoofed no burla `.config/Esme/mente`, ni segmentos `.claude`/`.docker`/`claves.env` ni `/var/tmp`
    const homeOrig = process.env.HOME;
    try {
      process.env.HOME = path.join(DIR_BASE, "fakehome");
      for (const r of [
        path.join(DIR_BASE, "victim", ".config", "Esme", "mente"),
        path.join(DIR_BASE, "proj", ".claude"),
        path.join(DIR_BASE, "proj", ".docker"),
        path.join(DIR_BASE, "proj", ".npmrc"),
        path.join(DIR_BASE, "proj", ".netrc"),
        path.join(DIR_BASE, "proj", ".git-credentials"),
        path.join(DIR_BASE, "proj", "claves.env"),
        "/var/tmp",
        "/var",
        "/usr",
      ]) {
        expect(() => validarDirDatosAislado(r)).toThrow();
      }
    } finally {
      if (homeOrig === undefined) delete process.env.HOME;
      else process.env.HOME = homeOrig;
    }

    // #260-2: Manifiestos `.mind` y `suenio-estudio.json` forjados con SHA-256 válido -> TODOS rechazados
    const sellarMind = (cuerpo: Record<string, unknown>) => ({
      ...cuerpo,
      sha256: shaHex(`${FORMATO_MANIFIESTO_MIND}\n${jsonCanonico(cuerpo)}`),
    });
    const sellarNodoTest = (sinSha: Record<string, unknown>) => ({
      ...sinSha,
      sha256: shaHex(`esme-nodo-mente-v1\n${jsonCanonico(sinSha)}`),
    });
    const sellarAristaTest = (sinSha: Record<string, unknown>) => ({
      ...sinSha,
      sha256: shaHex(`esme-arista-mente-v1\n${jsonCanonico(sinSha)}`),
    });

    const nValido = sellarNodoTest({
      id: "mem-ok-1",
      texto: "Regla válida",
      nivel: "context",
      dominio: "general",
      validoDesde: "2026-11-29T10:00:00.000Z",
      confianza: 0.75,
      origen: "test",
    });
    const holdArchivado = sellarNodoTest({
      id: "mem-hold-arch",
      texto: "Hold ilegalmente archivado",
      nivel: "hold",
      dominio: "seguridad",
      validoDesde: "2026-11-29T10:00:00.000Z",
      confianza: 1,
      origen: "test",
      archivado: true,
    });
    const estVacia = {
      totalNodos: 0,
      activos: 0,
      reemplazados: 0,
      archivados: 0,
      porNivel: { hold: 0, constraint: 0, context: 0 },
      totalAristas: 0,
      cargaSinapticaActiva: 0,
    };

    // Fecha inválida
    expect(
      verificarManifiestoMind(
        sellarMind({
          formato: FORMATO_MANIFIESTO_MIND,
          version: 1,
          exportadoEn: "NO-ES-FECHA",
          estadisticas: estVacia,
          nodos: [],
          aristas: [],
          ultimoSuenio: null,
        }),
      ).valido,
    ).toBe(false);

    // Estadísticas falsas
    expect(
      verificarManifiestoMind(
        sellarMind({
          formato: FORMATO_MANIFIESTO_MIND,
          version: 1,
          exportadoEn: "2026-11-29T10:00:00.000Z",
          estadisticas: { ...estVacia, totalNodos: 99999, activos: -7 },
          nodos: [],
          aristas: [],
          ultimoSuenio: null,
        }),
      ).valido,
    ).toBe(false);

    // Hold archivado
    expect(
      verificarManifiestoMind(
        sellarMind({
          formato: FORMATO_MANIFIESTO_MIND,
          version: 1,
          exportadoEn: "2026-11-29T10:00:00.000Z",
          estadisticas: { ...estVacia, totalNodos: 1, archivados: 1, porNivel: { hold: 1, constraint: 0, context: 0 } },
          nodos: [holdArchivado],
          aristas: [],
          ultimoSuenio: null,
        }),
      ).valido,
    ).toBe(false);

    // IDs duplicados
    expect(
      verificarManifiestoMind(
        sellarMind({
          formato: FORMATO_MANIFIESTO_MIND,
          version: 1,
          exportadoEn: "2026-11-29T10:00:00.000Z",
          estadisticas: { ...estVacia, totalNodos: 2, activos: 2, porNivel: { hold: 0, constraint: 0, context: 2 }, cargaSinapticaActiva: 1.5 },
          nodos: [nValido, nValido],
          aristas: [],
          ultimoSuenio: null,
        }),
      ).valido,
    ).toBe(false);

    // Ciclo `reemplaza` en `.mind`
    const a1 = sellarAristaTest({ id: "ar-c1", origen: "m1", destino: "m2", tipo: "reemplaza", creadaEn: "2026-11-29T10:00:00.000Z" });
    const a2 = sellarAristaTest({ id: "ar-c2", origen: "m2", destino: "m1", tipo: "reemplaza", creadaEn: "2026-11-29T10:00:00.000Z" });
    expect(
      verificarManifiestoMind(
        sellarMind({
          formato: FORMATO_MANIFIESTO_MIND,
          version: 1,
          exportadoEn: "2026-11-29T10:00:00.000Z",
          estadisticas: { ...estVacia, totalAristas: 2 },
          nodos: [],
          aristas: [a1, a2],
          ultimoSuenio: null,
        }),
      ).valido,
    ).toBe(false);

    // `ultimoSuenio` basura en `.mind` y en `suenio-estudio.json`
    expect(
      verificarManifiestoMind(
        sellarMind({
          formato: FORMATO_MANIFIESTO_MIND,
          version: 1,
          exportadoEn: "2026-11-29T10:00:00.000Z",
          estadisticas: estVacia,
          nodos: [],
          aristas: [],
          ultimoSuenio: "basura-total",
        }),
      ).valido,
    ).toBe(false);

    const dirSuenioForj = path.join(DIR_BASE, "reg260-suenio-forjado");
    await mkdir(dirSuenioForj, { recursive: true, mode: 0o700 });
    const suenioSinSha = { version: 1, ciclos: 1, ultimoSuenio: "no-es-informe", campoInyectado: 123 };
    const suenioForjado = { ...suenioSinSha, sha256: shaHex(`esme-suenio-estado-v1\n${jsonCanonico(suenioSinSha)}`) };
    await writeFile(path.join(dirSuenioForj, ARCHIVO_SUENIO_JSON), JSON.stringify(suenioForjado), { encoding: "utf-8", mode: 0o600 });
    await chmod(path.join(dirSuenioForj, ARCHIVO_SUENIO_JSON), 0o600);
    expect(() => crearPuenteMenteViva({ dirDatos: dirSuenioForj })).toThrow();

    // #260-3: Secretos en `dominio`, `origen`, `claveSemantica` y tokens `npm_`/`hf_` -> 0 fugas en disco
    const dirSec = path.join(DIR_BASE, "reg260-secretos-meta");
    const pSec = crearPuenteMenteViva({ dirDatos: dirSec, ahora: () => new Date("2026-11-29T12:00:00.000Z") });
    const rSec = pSec.recordar({
      texto: "Tokens npm_1234567890abcdef123456 y hf_1234567890abcdef123456 en nota",
      nivel: "context",
      dominio: "ghp_1234567890abcdef123456",
      origen: "sk-proj-ABCDEF1234567890secret",
      claveSemantica: "ghp_9999999999abcdef123456",
    });
    expect(rSec.secretosRedactados).toBe(true);
    const crudoSec = await readFile(path.join(dirSec, ARCHIVO_NODOS_JSONL), "utf-8");
    expect(crudoSec).not.toMatch(/ghp_|sk-proj-|npm_1234|hf_1234/);

    // #260-4: Rollback transaccional RAM/disco ante fallo EACCES (`chmod 0o500`)
    const dirRo = path.join(DIR_BASE, "reg260-rollback");
    const pRo = crearPuenteMenteViva({ dirDatos: dirRo, ahora: () => new Date("2026-11-29T12:00:00.000Z") });
    pRo.recordar({ texto: "Nodo base persistido correctamente", nivel: "context", dominio: "ops" });
    await chmod(dirRo, 0o500);
    try {
      expect(() => pRo.recordar({ texto: "Nodo que falla al escribir", nivel: "context", dominio: "ops" })).toThrow();
      expect(pRo.obtenerGrafo().nodos).toHaveLength(1);
      expect(() => pRo.ejecutarAutoDream({ presupuestoSinaptico: 0.2 })).toThrow();
      expect(pRo.obtenerGrafo().ultimoSuenio).toBeNull();
    } finally {
      await chmod(dirRo, 0o700);
    }
    expect(crearPuenteMenteViva({ dirDatos: dirRo }).obtenerGrafo().nodos).toHaveLength(1);

    // #260-5: Auto-Dream Fase 2 protege `recibosUtiles` y no fusiona polaridad opuesta ni números distintos
    const dirF2 = path.join(DIR_BASE, "reg260-fase2");
    let tsF2 = "2026-11-29T09:00:00.000Z";
    const pF2 = crearPuenteMenteViva({ dirDatos: dirF2, ahora: () => new Date(tsF2) });
    const rOldUtil = pF2.recordar({
      texto: "Procedimiento verificado desplegar artefacto local seguro",
      nivel: "context",
      dominio: "ops",
      confianza: 0.8,
    });
    tsF2 = "2026-11-29T10:00:00.000Z";
    const rNewDup = pF2.recordar({
      texto: "Procedimiento verificado desplegar artefacto local seguro",
      nivel: "context",
      dominio: "ops",
      confianza: 0.8,
    });
    const infF2 = pF2.ejecutarAutoDream({
      presupuestoSinaptico: 5.0,
      recibosUtiles: [rOldUtil.nodo.id],
      ahora: "2026-11-29T11:00:00.000Z",
    });
    expect(infF2.fases.consolidar.shy.utilesPreservados).toContain(rOldUtil.nodo.id);
    const gF2 = pF2.obtenerGrafo();
    const oldPost = gF2.nodos.find((n) => n.id === rOldUtil.nodo.id)!;
    const newPost = gF2.nodos.find((n) => n.id === rNewDup.nodo.id)!;
    expect(oldPost.reemplazadoEn).toBeUndefined();
    expect(newPost.reemplazadoPor).toBe(rOldUtil.nodo.id);

    // Probar Fase 2 directamente con pares activos de polaridad opuesta y números distintos -> 0 falsas fusiones!
    const dirF2NoMerge = path.join(DIR_BASE, "reg260-fase2-nomerge");
    await mkdir(dirF2NoMerge, { recursive: true, mode: 0o700 });
    const nodosActivosNoMerge = [
      sellarNodoTest({
        id: "mem-pol-pos",
        texto: "Activar caché local de paquetes compilados en disco",
        nivel: "context",
        dominio: "ops",
        validoDesde: "2026-11-29T09:00:00.000Z",
        confianza: 0.7,
        origen: "test",
      }),
      sellarNodoTest({
        id: "mem-pol-neg",
        texto: "No activar caché local de paquetes compilados en disco",
        nivel: "context",
        dominio: "ops",
        validoDesde: "2026-11-29T09:05:00.000Z",
        confianza: 0.7,
        origen: "test",
      }),
      sellarNodoTest({
        id: "mem-num-4",
        texto: "Lote de compilación paralela con 4 trabajadores locales",
        nivel: "context",
        dominio: "ops",
        validoDesde: "2026-11-29T09:10:00.000Z",
        confianza: 0.7,
        origen: "test",
      }),
      sellarNodoTest({
        id: "mem-num-8",
        texto: "Lote de compilación paralela con 8 trabajadores locales",
        nivel: "context",
        dominio: "ops",
        validoDesde: "2026-11-29T09:15:00.000Z",
        confianza: 0.7,
        origen: "test",
      }),
    ];
    await writeFile(
      path.join(dirF2NoMerge, ARCHIVO_NODOS_JSONL),
      `${nodosActivosNoMerge.map((n) => jsonCanonico(n)).join("\n")}\n`,
      { encoding: "utf-8", mode: 0o600 },
    );
    await chmod(path.join(dirF2NoMerge, ARCHIVO_NODOS_JSONL), 0o600);
    const pNoMerge = crearPuenteMenteViva({ dirDatos: dirF2NoMerge, ahora: () => new Date("2026-11-29T10:00:00.000Z") });
    const infNoMerge = pNoMerge.ejecutarAutoDream({ presupuestoSinaptico: 10.0, ahora: "2026-11-29T10:00:00.000Z" });
    expect(infNoMerge.nodosConsolidados).toBe(0);
    expect(pNoMerge.obtenerGrafo().estadisticas.activos).toBe(4);
  });
});
