// Pruebas completas de Ronda 7 — Aislamiento Tri-SO + Modo Equipo de Empresa + Generador Faro 24/7 1-Clic:
// 1. `src/aislamiento/tri-so.ts`:
//    - Contrato Tri-SO (`linux-bwrap` con ejecución viva real en `/tmp/esme-swarm-r7-equipo`,
//      `macos-seatbelt` SBPL endurecido, `windows-mxc` JobObject+AppContainer).
//    - Ataques de inyección SBPL (`") (allow network-outbound`, `\n`, `;`, `$`, `..`) y rutas Windows UNC/traversal.
//    - Puerta fail-closed de autonomía y llavero: bloquea manos libres si falta sandbox o si Linux cae a `basic_text`.
// 2. `src/equipo/mente-equipo.ts`:
//    - Separación física y criptográfica Mente Privada + claves propias vs Mente de Equipo.
//    - Invitaciones Ed25519 (`ESME-...`): firma verificada, un solo uso (anti-replay), TTL y roles `admin`/`colaborador`/`lector`.
//    - Revocación instantánea de miembro expulsado (invalidación inmediata de sesiones + bloqueo de invitaciones emitidas).
//    - Promoción explícita `promoverAMenteEquipo` (prohíbe subida silenciosa, bloquea secretos/claves privadas/SSH/tokens y depura/bloquea PII).
//    - Techo estricto del 35 % para recuerdos de equipo (la mente privada conserva >= 65 % siempre).
// 3. `src/equipo/faro-despliegue.ts`:
//    - Paquete Faro 24/7 (`esme-faro.service` endurecido, `Caddyfile` solo `127.0.0.1`, `backup-cifrado-faro.sh`,
//      `relevo-proveedores.json`), bloqueo de inyección en dominio/puerto/usuario/rutas y 0 contraseñas hardcodeadas.
import { execFile } from "node:child_process";
import { chmod, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  AislamientoTriSO,
  evaluarPuertaAutonomiaTriSO,
  generarEspecificacionWindowsMxc,
  generarPerfilSeatbeltSBPL,
  rutaNormalizadaParaTriSO,
} from "../src/aislamiento/index.js";
import {
  MAX_PROPORCION_MEMORIA_EQUIPO,
  MenteEquipo,
  MentePrivadaMiembro,
  PREFIJO_INVITACION_ESME,
  auditarPaqueteFaro,
  componerPresupuestoRecuperacion,
  generarPaqueteFaro24x7,
  inspeccionarSecretosYPii,
} from "../src/equipo/index.js";

const execFileAsync = promisify(execFile);

const DIR_TMP = "/tmp/esme-swarm-r7-equipo";

beforeAll(async () => {
  await rm(DIR_TMP, { recursive: true, force: true });
  await mkdir(DIR_TMP, { recursive: true });
});

afterAll(async () => {
  await rm(DIR_TMP, { recursive: true, force: true });
});

// ═════════════════════════════════════════════════════════════════════════════
// 1. Aislamiento Tri-SO (`linux-bwrap` / `macos-seatbelt` / `windows-mxc`)
// ═════════════════════════════════════════════════════════════════════════════

describe("Aislamiento Tri-SO (tri-so.ts)", () => {
  it("genera perfil macOS Seatbelt SBPL endurecido y bloquea inyecciones de comillas, paréntesis y saltos", () => {
    const perfil = generarPerfilSeatbeltSBPL({
      carpetaCopia: "/tmp/esme-copia-123",
      homeUsuario: "/Users/alice",
      soloLectura: false,
      permitirRed: false,
    });
    expect(perfil.backend).toBe("macos-seatbelt");
    expect(perfil.sbpl).toContain("(version 1)");
    expect(perfil.sbpl).toContain("(deny default)");
    expect(perfil.sbpl).toContain("(deny network*)");
    expect(perfil.sbpl).toContain('(allow file-write* (subpath "/tmp/esme-copia-123"))');
    expect(perfil.sbpl).toContain('(deny file-write* (subpath "/tmp/esme-copia-123/.git"))');
    expect(perfil.sbpl).toContain('(deny file-read* file-write* (subpath "/Users/alice/.ssh"))');
    // En Seatbelt gana la última regla: las negaciones de red y .git deben ir DESPUÉS del allow de escritura
    expect(perfil.sbpl.indexOf("(deny network*)")).toBeGreaterThan(perfil.sbpl.indexOf("(allow file-write*"));
    expect(perfil.sbpl.indexOf(".git")).toBeGreaterThan(perfil.sbpl.indexOf("(allow file-write*"));

    // Ataques de inyección SBPL -> SIEMPRE bloqueados
    const inyecciones = [
      '/tmp/copia") (allow network-outbound) (deny default (subpath "/x',
      "/tmp/copia\n(allow network*)",
      "/tmp/copia\\n(allow default)",
      "/tmp/copia;echo pwned",
      "/tmp/copia/../../Users/alice/.ssh",
      "/Users/alice/.ssh",
      "/Users/alice",
      "/",
    ];
    for (const rutaMala of inyecciones) {
      expect(() =>
        generarPerfilSeatbeltSBPL({ carpetaCopia: rutaMala, homeUsuario: "/Users/alice" }),
      ).toThrow();
    }

    // `rutasLecturaExtra` no puede abrir `.ssh`
    expect(() =>
      generarPerfilSeatbeltSBPL({
        carpetaCopia: "/tmp/esme-copia-123",
        homeUsuario: "/Users/alice",
        rutasLecturaExtra: ["/Users/alice/.ssh"],
      }),
    ).toThrow(/sensible/i);
  });

  it("genera especificación determinista Windows MXC (JobObject + AppContainer) y bloquea UNC/traversal", () => {
    const spec = generarEspecificacionWindowsMxc({
      carpetaCopia: "C:\\Work\\esme-copia-1",
      perfilUsuario: "C:\\Users\\alice",
      soloLectura: false,
      permitirRed: false,
      memoriaMaxMB: Number.NaN, // fallback seguro a 1500
    });
    expect(spec.backend).toBe("windows-mxc");
    expect(spec.jobObject.killOnJobClose).toBe(true);
    expect(spec.jobObject.jobMemoryLimitBytes).toBe(1500 * 1024 * 1024);
    expect(spec.appContainer.enabled).toBe(true);
    expect(spec.appContainer.capabilities).toEqual([]);
    expect(spec.appContainer.redBloqueada).toBe(true);
    expect(spec.listaBlancaRutas.escritura).toEqual(["C:\\Work\\esme-copia-1"]);
    expect(spec.listaBlancaRutas.denegadas).toContain("C:\\Users\\alice\\.ssh");
    expect(spec.listaBlancaRutas.denegadas).toContain("C:\\Work\\esme-copia-1\\.git");

    // Bloquea UNC, traversal y metacaracteres
    for (const mala of [
      "\\\\evil-server\\share\\x",
      "C:\\Work\\..\\Windows\\System32",
      'C:\\Work\\copia" & calc.exe',
      "C:\\Windows",
      "C:\\Users\\alice",
    ]) {
      expect(() =>
        generarEspecificacionWindowsMxc({ carpetaCopia: mala, perfilUsuario: "C:\\Users\\alice" }),
      ).toThrow();
    }
  });

  it("puerta fail-closed bloquea autonomía sin sandbox o con llavero basic_text y delega ejecución viva a bwrap cuando es seguro", async () => {
    // 1. Linux con llavero `basic_text` -> BLOQUEADO aunque bwrap exista
    const sinLlavero = evaluarPuertaAutonomiaTriSO({
      plataforma: "linux",
      backend: "linux-bwrap",
      disponible: true,
      tipoLlavero: "basic_text",
    });
    expect(sinLlavero.permitirAutonomia).toBe(false);
    expect(sinLlavero.requiereConfirmacionExplicita).toBe(true);
    expect(sinLlavero.bloqueos).toContain("llavero-basic-text-inseguro");

    // 2. Sin backend de aislamiento -> BLOQUEADO
    const sinSandbox = evaluarPuertaAutonomiaTriSO({
      plataforma: "darwin",
      backend: "ninguno",
      disponible: false,
      tipoLlavero: "keychain",
    });
    expect(sinSandbox.permitirAutonomia).toBe(false);
    expect(sinSandbox.bloqueos).toContain("sin-backend-aislamiento");

    // 3. `AislamientoTriSO.ejecutarAutonomo` con `basic_text` JAMÁS ejecuta el comando
    const triBloqueado = new AislamientoTriSO({ plataforma: "linux", tipoLlavero: "basic_text" });
    const resBloq = await triBloqueado.ejecutarAutonomo("echo NO_DEBE_CORRER", "solo-lectura", { carpeta: DIR_TMP });
    expect(resBloq.aislado).toBe(false);
    expect(resBloq.puertaAutonomia.permitirAutonomia).toBe(false);
    expect(resBloq.salida).toBe("");

    // 4. `AislamientoTriSO.ejecutarAutonomo` en Linux con `secret-service` y `bwrap` real ejecuta dentro de la jaula
    const triLinux = new AislamientoTriSO({ plataforma: "linux", tipoLlavero: "secret-service" });
    const diag = await triLinux.diagnosticar();
    if (diag.disponible) {
      const resOk = await triLinux.ejecutarAutonomo("echo OK_BWRAP_TRISO", "solo-lectura", { carpeta: DIR_TMP });
      expect(resOk.aislado).toBe(true);
      expect(resOk.codigo).toBe(0);
      expect(resOk.salida).toContain("OK_BWRAP_TRISO");

      // Intento de colar `perfil: "completo"` en runtime -> rechazado fail-closed
      const resCompleto = await triLinux.ejecutarAutonomo(
        "echo NO",
        "completo" as unknown as "solo-lectura",
        { carpeta: DIR_TMP },
      );
      expect(resCompleto.aislado).toBe(false);
      expect(resCompleto.puertaAutonomia.permitirAutonomia).toBe(false);
    }
  });

  it("regresiones #143-1..4: traversal en rutaNormalizadaParaTriSO, ancestros home/.envrc/rea, ADS Win32 y desajuste plataforma↔backend", () => {
    // #1: rutaNormalizadaParaTriSO no debe colapsar `..` antes de validar
    expect(() => rutaNormalizadaParaTriSO("/tmp/copia/../../etc/passwd", "linux")).toThrow(/traversal/i);

    // #2: Seatbelt bloquea ancestros de home (`/Users`), `.envrc`, `rea` y `rutasLecturaExtra: ["/", "/Users/alice"]`
    for (const mala of ["/Users", "/tmp/x/.envrc", "/tmp/x/rea"]) {
      expect(() => generarPerfilSeatbeltSBPL({ carpetaCopia: mala, homeUsuario: "/Users/alice" })).toThrow();
    }
    for (const extraMala of ["/", "/Users", "/Users/alice", "/Users/alice/rea"]) {
      expect(() =>
        generarPerfilSeatbeltSBPL({
          carpetaCopia: "/tmp/copia-ok",
          homeUsuario: "/Users/alice",
          rutasLecturaExtra: [extraMala],
        }),
      ).toThrow();
    }

    // #3: Windows MXC bloquea rutas sensibles en lecturaExtra, ADS `:`, trailing space/dot y nombres reservados CON/NUL
    for (const extraWin of ["C:\\Users\\alice\\.ssh", "C:\\Windows\\System32", "C:\\", "C:\\Users\\alice"]) {
      expect(() =>
        generarEspecificacionWindowsMxc({
          carpetaCopia: "C:\\Work\\copia",
          perfilUsuario: "C:\\Users\\alice",
          rutasLecturaExtra: [extraWin],
        }),
      ).toThrow();
    }
    for (const pathMaloWin of ["C:\\Work\\copia:adsStream", "C:\\Work\\.. \\x", "C:\\Work\\NUL", "C:\\Work\\CON.txt"]) {
      expect(() =>
        generarEspecificacionWindowsMxc({ carpetaCopia: pathMaloWin, perfilUsuario: "C:\\Users\\alice" }),
      ).toThrow();
    }

    // #4: evaluarPuertaAutonomiaTriSO rechaza desajuste plataforma↔backend o backend forjado
    expect(
      evaluarPuertaAutonomiaTriSO({
        plataforma: "linux",
        backend: "macos-seatbelt",
        disponible: true,
        tipoLlavero: "secret-service",
      }).permitirAutonomia,
    ).toBe(false);
    expect(
      evaluarPuertaAutonomiaTriSO({
        plataforma: "linux",
        backend: "fake-backend" as unknown as "linux-bwrap",
        disponible: true,
        tipoLlavero: "secret-service",
      }).permitirAutonomia,
    ).toBe(false);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 2. Modo Equipo de Empresa (`MentePrivadaMiembro` + `MenteEquipo` Ed25519 + Techo 35 %)
// ═════════════════════════════════════════════════════════════════════════════

describe("Modo Equipo de Empresa (mente-equipo.ts)", () => {
  it("gestiona invitaciones Ed25519 de un solo uso, roles, revocación instantánea, bloqueo de secretos/PII y techo estricto 35 %", () => {
    let relojMs = Date.parse("2026-11-28T14:00:00.000Z");
    const equipo = new MenteEquipo({
      equipoId: "empresa-fase1",
      nombreEquipo: "Equipo Producto 5p",
      adminInicial: { miembroId: "operador", nombre: "Operador" },
      ahora: () => new Date(relojMs),
    });

    // 1. Emitir invitación Ed25519 (`ESME-...`) para colaborador y lector
    const invColab = equipo.emitirInvitacion({
      adminSesionToken: equipo.sesionAdminInicial,
      rol: "colaborador",
      ttlMs: 30 * 60_000,
    });
    expect(invColab.codigo.startsWith(PREFIJO_INVITACION_ESME)).toBe(true);

    // Invitación alterada -> firma Ed25519 rechazada
    const alterada = `${invColab.codigo.slice(0, -3)}AAA`;
    expect(
      equipo.aceptarInvitacion({ codigoInvitacion: alterada, miembroId: "intruso", nombre: "Intruso" }).ok,
    ).toBe(false);

    // Aceptar invitación legítima (1.ª vez) -> OK
    const ana = equipo.aceptarInvitacion({
      codigoInvitacion: invColab.codigo,
      miembroId: "ana",
      nombre: "Ana",
    });
    expect(ana.ok).toBe(true);
    if (!ana.ok) return;
    expect(ana.miembro.rol).toBe("colaborador");

    // Reusar la misma invitación Ed25519 (replay) -> BLOQUEADO (un solo uso)
    const replay = equipo.aceptarInvitacion({
      codigoInvitacion: invColab.codigo,
      miembroId: "clon",
      nombre: "Clon",
    });
    expect(replay.ok).toBe(false);
    if (!replay.ok) expect(replay.motivo).toMatch(/ya utilizada|nonce/i);

    // Invitación caducada por TTL -> BLOQUEADA
    const invCad = equipo.emitirInvitacion({
      adminSesionToken: equipo.sesionAdminInicial,
      rol: "lector",
      ttlMs: 5 * 60_000,
    });
    relojMs += 10 * 60_000;
    expect(
      equipo.aceptarInvitacion({ codigoInvitacion: invCad.codigo, miembroId: "tarde", nombre: "Tarde" }).ok,
    ).toBe(false);

    // Lector válido no puede promover ni crear encargos
    const invLec = equipo.emitirInvitacion({
      adminSesionToken: equipo.sesionAdminInicial,
      rol: "lector",
    });
    const luis = equipo.aceptarInvitacion({ codigoInvitacion: invLec.codigo, miembroId: "luis", nombre: "Luis" });
    expect(luis.ok).toBe(true);
    if (!luis.ok) return;
    const promLector = equipo.promoverAMenteEquipo({
      sesionToken: luis.sesionToken,
      titulo: "Intento lector",
      texto: "No debería poder escribir",
      confirmacionExplicita: true,
    });
    expect(promLector.promovido).toBe(false);

    // 2. Promoción explícita: prohíbe subida silenciosa, bloquea secretos/claves privadas y depura/bloquea PII
    const silenciosa = equipo.promoverAMenteEquipo({
      sesionToken: ana.sesionToken,
      titulo: "Convención API",
      texto: "Usar respuestas JSON con código estable.",
      confirmacionExplicita: false,
    });
    expect(silenciosa.promovido).toBe(false);

    const conSecreto = equipo.promoverAMenteEquipo({
      sesionToken: ana.sesionToken,
      titulo: "Credenciales de despliegue",
      texto: "Usa OPENAI_API_KEY=sk-proj-secretazo1234567890 para subir",
      confirmacionExplicita: true,
    });
    expect(conSecreto.promovido).toBe(false);
    if (!conSecreto.promovido) expect(conSecreto.bloqueadoPor).toBe("secreto-o-clave-detectada");

    const conPem = equipo.promoverAMenteEquipo({
      sesionToken: ana.sesionToken,
      titulo: "Clave SSH",
      texto: "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXk...",
      confirmacionExplicita: true,
      politicaPii: "depurar", // ni en modo depurar pasan secretos/claves
    });
    expect(conPem.promovido).toBe(false);

    // PII bloqueada por defecto, y depurable explícitamente cuando se pide `politicaPii: "depurar"`
    const conPiiBloq = equipo.promoverAMenteEquipo({
      sesionToken: ana.sesionToken,
      titulo: "Contacto de soporte",
      texto: "Escribir a ana@empresa.com o revisar /home/ana/notas.md",
      confirmacionExplicita: true,
    });
    expect(conPiiBloq.promovido).toBe(false);

    const conPiiDepurada = equipo.promoverAMenteEquipo({
      sesionToken: ana.sesionToken,
      titulo: "Contacto de soporte",
      texto: "Escribir a ana@empresa.com o revisar /home/ana/notas.md",
      confirmacionExplicita: true,
      politicaPii: "depurar",
    });
    expect(conPiiDepurada.promovido).toBe(true);
    if (conPiiDepurada.promovido) {
      expect(conPiiDepurada.recuerdo.piiDepurada).toBe(true);
      expect(conPiiDepurada.recuerdo.texto).not.toContain("ana@empresa.com");
      expect(conPiiDepurada.recuerdo.texto).not.toContain("/home/ana");
    }

    // 3. Techo estricto del 35 % para recuerdos de equipo (la mente privada conserva >= 65 %)
    const menteAna = new MentePrivadaMiembro("ana");
    menteAna.registrarProveedorPersonal("anthropic", "llavero-local-ana"); // jamás entra a MenteEquipo
    for (let i = 0; i < 15; i++) {
      menteAna.guardarRecuerdoPrivado(`Recuerdo privado ${i}: ${"P".repeat(240)}`);
    }
    for (let i = 0; i < 15; i++) {
      equipo.promoverAMenteEquipo({
        sesionToken: ana.sesionToken,
        titulo: `Decisión equipo ${i}`,
        texto: `Arquitectura compartida verificada ${i}: ${"E".repeat(240)}`,
        confirmacionExplicita: true,
      });
    }
    // Incluso pidiendo `proporcionMaxEquipo: 0.9`, el techo duro 0.35 prevalece!
    const recup = equipo.recuperarContextoConTecho35({
      sesionToken: ana.sesionToken,
      mentePrivada: menteAna,
      presupuestoTotalFichas: 1000,
      proporcionMaxEquipo: 0.9,
    });
    expect(recup.ok).toBe(true);
    if (recup.ok) {
      expect(recup.resultado.maxFichasEquipo).toBeLessThanOrEqual(Math.floor(1000 * MAX_PROPORCION_MEMORIA_EQUIPO));
      expect(recup.resultado.maxFichasPrivada).toBeGreaterThanOrEqual(650);
      expect(recup.resultado.fichasEquipoUsadas).toBeLessThanOrEqual(350);
      expect(recup.resultado.proporcionEquipoReal).toBeLessThanOrEqual(0.35);
    }

    // También comprobar `componerPresupuestoRecuperacion` directo con NaN -> tope 35 %
    const compDirecto = componerPresupuestoRecuperacion({
      presupuestoTotalFichas: 1000,
      recuerdosPrivados: [],
      recuerdosEquipo: [],
      proporcionMaxEquipo: Number.NaN,
    });
    expect(compDirecto.maxFichasEquipo).toBe(350);
    expect(compDirecto.maxFichasPrivada).toBe(650);

    // Tablero de encargos y procedimientos verificados
    expect(
      equipo.crearEncargo({
        sesionToken: ana.sesionToken,
        titulo: "Revisar despliegue Faro 133",
        descripcion: "Validar Caddyfile y backup cifrado",
        asignadoA: "operador",
      }).ok,
    ).toBe(true);
    expect(
      equipo.registrarProcedimientoVerificado({
        sesionToken: ana.sesionToken,
        nombre: "Despliegue seguro",
        pasos: ["Correr vitest", "Verificar SHA-256"],
        huellaVerificacion: "a".repeat(64),
      }).ok,
    ).toBe(true);

    // 4. REVOCACIÓN INSTANTÁNEA: al expulsar a Ana, su sesión muere en el acto
    const rev = equipo.revocarMiembro({
      adminSesionToken: equipo.sesionAdminInicial,
      miembroIdObjetivo: "ana",
      motivo: "salida del proyecto",
    });
    expect(rev.ok).toBe(true);
    expect(rev.sesionesInvalidadas).toBeGreaterThanOrEqual(1);

    expect(equipo.autenticarSesion(ana.sesionToken).ok).toBe(false);
    expect(
      equipo.promoverAMenteEquipo({
        sesionToken: ana.sesionToken,
        titulo: "Post-revocación",
        texto: "No debe entrar",
        confirmacionExplicita: true,
      }).promovido,
    ).toBe(false);
    expect(
      equipo.recuperarContextoConTecho35({
        sesionToken: ana.sesionToken,
        mentePrivada: menteAna,
        presupuestoTotalFichas: 1000,
      }).ok,
    ).toBe(false);

    expect(inspeccionarSecretosYPii("authorization: secretvalue1234").contieneSecretos).toBe(true);
  });

  it("regresiones #143-5..9: PII en etiquetas, cota 35% con etiquetas, secreto al borde de truncado/PGP, crearEncargo y no-resurrección de revocados", () => {
    let relojMs = Date.parse("2026-11-28T15:00:00.000Z");
    const eq = new MenteEquipo({
      equipoId: "reg143-eq",
      nombreEquipo: "Equipo Reg 143",
      adminInicial: { miembroId: "admin1", nombre: "Admin" },
      ahora: () => new Date(relojMs),
    });

    // #5: PII en etiquetas en modo `depurar` NO puede guardarse en claro, y politicaPii inválida falla cerrado
    const dep = eq.promoverAMenteEquipo({
      sesionToken: eq.sesionAdminInicial,
      titulo: "Nota limpia",
      texto: "Procedimiento técnico",
      etiquetas: ["ana@empresa.com", "/home/ana/privado", "123-45-6789"],
      confirmacionExplicita: true,
      politicaPii: "depurar",
    });
    expect(dep.promovido).toBe(true);
    if (dep.promovido) {
      const etStr = JSON.stringify(dep.recuerdo.etiquetas);
      expect(etStr).not.toContain("ana@empresa.com");
      expect(etStr).not.toContain("/home/ana");
      expect(etStr).not.toContain("123-45-6789");
    }
    expect(
      eq.promoverAMenteEquipo({
        sesionToken: eq.sesionAdminInicial,
        titulo: "x",
        texto: "ana@empresa.com",
        confirmacionExplicita: true,
        politicaPii: "invalida" as unknown as "bloquear",
      }).promovido,
    ).toBe(false);

    // #6: etiquetas acotadas (<=16) y contabilizadas en techo 35 %
    expect(
      eq.promoverAMenteEquipo({
        sesionToken: eq.sesionAdminInicial,
        titulo: "Muchas",
        texto: "Texto",
        etiquetas: Array.from({ length: 30 }, (_, i) => `tag-${i}`),
        confirmacionExplicita: true,
      }).promovido,
    ).toBe(false);
    const compTags = componerPresupuestoRecuperacion({
      presupuestoTotalFichas: 100,
      recuerdosPrivados: [],
      recuerdosEquipo: [
        {
          id: "eq-tags-gordos",
          titulo: "t",
          texto: "x",
          promovidoPor: "admin1",
          promovidoEn: "2026-11-28T15:00:00Z",
          etiquetas: Array.from({ length: 50 }, (_, i) => `etiqueta_larga_${i}_${"z".repeat(30)}`),
          piiDepurada: false,
          huellaSha256: "a".repeat(64),
        },
      ],
    });
    expect(compTags.recuerdosEquipo).toHaveLength(0);

    // #7: secreto tras el borde de 2000 chars NO escapa por truncado previo, ni PGP private key ni JSON `"OPENAI_API_KEY":`
    const secretoAlFinal = `${"A".repeat(1995)}sk-proj-secretazo1234567890`;
    expect(
      eq.promoverAMenteEquipo({
        sesionToken: eq.sesionAdminInicial,
        titulo: "Largo",
        texto: secretoAlFinal,
        confirmacionExplicita: true,
      }).promovido,
    ).toBe(false);
    expect(inspeccionarSecretosYPii("-----BEGIN PGP PRIVATE KEY BLOCK-----\nabc").contieneSecretos).toBe(true);
    expect(inspeccionarSecretosYPii('{"OPENAI_API_KEY": "CANARIO_9999"}').contieneSecretos).toBe(true);

    // #8: crearEncargo rechaza título vacío y secretos o usuarios inexistentes en asignadoA
    expect(
      eq.crearEncargo({
        sesionToken: eq.sesionAdminInicial,
        titulo: "",
        descripcion: "tarea",
        asignadoA: "sk-ant-api03-1234567890abcdef",
      }).ok,
    ).toBe(false);
    expect(
      eq.crearEncargo({
        sesionToken: eq.sesionAdminInicial,
        titulo: "Tarea válida",
        descripcion: "Desc",
        asignadoA: "no-existe",
      }).ok,
    ).toBe(false);

    // #9: aceptarInvitacion NO quema nonce ante miembro ya activo y BLOQUEA auto-resurrección con invitación pre-revocación
    const inv1 = eq.emitirInvitacion({ adminSesionToken: eq.sesionAdminInicial, rol: "colaborador" });
    const invPreRev = eq.emitirInvitacion({ adminSesionToken: eq.sesionAdminInicial, rol: "colaborador" });
    const bob = eq.aceptarInvitacion({ codigoInvitacion: inv1.codigo, miembroId: "bob", nombre: "Bob" });
    expect(bob.ok).toBe(true);

    // Intentar usar invPreRev con bob ya activo falla SIN quemar el nonce todavía
    expect(eq.aceptarInvitacion({ codigoInvitacion: invPreRev.codigo, miembroId: "bob", nombre: "Bob" }).ok).toBe(false);

    // Revocar a Bob 1 segundo después -> invPreRev (emitida ANTES de revocadoEn) JAMÁS puede resucitar a Bob
    relojMs += 5000;
    expect(eq.revocarMiembro({ adminSesionToken: eq.sesionAdminInicial, miembroIdObjetivo: "bob" }).ok).toBe(true);
    const resurreccion = eq.aceptarInvitacion({ codigoInvitacion: invPreRev.codigo, miembroId: "bob", nombre: "Bob" });
    expect(resurreccion.ok).toBe(false);
    if (!resurreccion.ok) expect(resurreccion.motivo).toMatch(/revocaci[oó]n/i);

    // Pero invPreRev sí sigue válida para otro miembro nuevo (no se quemó indebidamente)
    expect(eq.aceptarInvitacion({ codigoInvitacion: invPreRev.codigo, miembroId: "carla", nombre: "Carla" }).ok).toBe(true);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 3. Generador Faro 24/7 1-Clic (`faro-despliegue.ts`)
// ═════════════════════════════════════════════════════════════════════════════

describe("Generador Faro 24/7 1-Clic (faro-despliegue.ts)", () => {
  it("genera paquete systemd endurecido + Caddyfile 127.0.0.1 + backup cifrado + relevo sin contraseñas hardcodeadas", () => {
    const pkg = generarPaqueteFaro24x7({
      dominio: "faro.miempresa.example",
      puerto: 8787,
      usuarioSistema: "esme",
      carpetaTrabajo: "/opt/esme/harness",
      carpetaDatos: "/var/lib/esme-faro",
      memoriaMaxMB: 1500,
    });

    expect(auditarPaqueteFaro(pkg).valido).toBe(true);
    const svc = pkg.archivos["esme-faro.service"];
    expect(svc).toContain("ProtectSystem=strict");
    expect(svc).toContain("NoNewPrivileges=true");
    expect(svc).toContain("PrivateTmp=true");
    expect(svc).toContain("MemoryMax=1500M");
    expect(svc).toContain("--host 127.0.0.1 --port 8787");
    expect(pkg.archivos.Caddyfile).toContain("reverse_proxy 127.0.0.1:8787");
    expect(pkg.archivos["backup-cifrado-faro.sh"]).toContain("ESME_BACKUP_KEY_FILE");
    expect(pkg.archivos["backup-cifrado-faro.sh"]).toContain("openssl enc -aes-256-cbc -pbkdf2");

    // Máquina LAN `133` también soportada limpiamente
    const pkg133 = generarPaqueteFaro24x7({
      dominio: "192.168.1.20",
      puerto: 9090,
      usuarioSistema: "esme_nodo",
      carpetaTrabajo: "/srv/esme",
      carpetaDatos: "/srv/esme-datos",
    });
    expect(auditarPaqueteFaro(pkg133).valido).toBe(true);
    expect(pkg133.archivos.Caddyfile).toContain("http://192.168.1.20");
    expect(pkg133.archivos.Caddyfile).toContain("reverse_proxy 127.0.0.1:9090");

    // Alterar paquete tras generación -> auditoría detecta tampering
    const alterado = structuredClone(pkg);
    (alterado.archivos as Record<string, string>)["Caddyfile"] = "evil.com { reverse_proxy 0.0.0.0:80 }";
    expect(auditarPaqueteFaro(alterado).valido).toBe(false);
  });

  it("bloquea inyección de directivas en dominio/usuario/puerto/rutas, usuario root y rutas protegidas", () => {
    const base = {
      dominio: "faro.example.org",
      puerto: 8787,
      usuarioSistema: "esme",
      carpetaTrabajo: "/opt/esme",
      carpetaDatos: "/var/lib/esme-faro",
    };

    // Inyección en Caddyfile vía dominio
    expect(() => generarPaqueteFaro24x7({ ...base, dominio: "faro.example.org {\n respond \"pwn\"\n}" })).toThrow();
    expect(() => generarPaqueteFaro24x7({ ...base, dominio: "evil.com; rm -rf /" })).toThrow();
    // Usuario root o con inyección systemd
    expect(() => generarPaqueteFaro24x7({ ...base, usuarioSistema: "root" })).toThrow(/root/i);
    expect(() => generarPaqueteFaro24x7({ ...base, usuarioSistema: "esme\nExecStart=/bin/sh" })).toThrow();
    // Puerto privilegiado o no entero
    expect(() => generarPaqueteFaro24x7({ ...base, puerto: 80 })).toThrow();
    expect(() => generarPaqueteFaro24x7({ ...base, puerto: Number.NaN })).toThrow();
    // Rutas protegidas (`mente_v2`, `/etc`, traversal `..`, espacios/newlines)
    expect(() => generarPaqueteFaro24x7({ ...base, carpetaDatos: "/home/usuario/esme/data/mente_v2" })).toThrow();
    expect(() => generarPaqueteFaro24x7({ ...base, carpetaTrabajo: "/opt/esme/../etc" })).toThrow();
    expect(() => generarPaqueteFaro24x7({ ...base, carpetaTrabajo: "/opt/esme\nUser=root" })).toThrow();
    // Proveedor con secreto incrustado
    expect(() =>
      generarPaqueteFaro24x7({ ...base, proveedoresRelevo: ["openai:sk-proj-secretazo12345678"] }),
    ).toThrow();
    // #11: rutas prohibidas nuevas (.env, .envrc, claves.env, .config/Esme, rea)
    for (const rProh of ["/opt/esme/.env", "/opt/esme/.envrc", "/opt/esme/claves.env", "/var/lib/.config/Esme", "/srv/rea"]) {
      expect(() => generarPaqueteFaro24x7({ ...base, carpetaDatos: rProh })).toThrow();
    }
  });

  it("regresiones #143-10 y 11: backup-cifrado-faro.sh sin recursión al ejecutarse en vivo + auditoría efectiva systemd/Caddyfile", async () => {
    // #10: ejecutar realmente backup-cifrado-faro.sh con carpetaBackup = `${carpetaDatos}/backups` dos veces
    const dirDatos = path.join(DIR_TMP, "faro-datos");
    const dirBackups = path.join(dirDatos, "backups");
    const rutaKey = path.join(DIR_TMP, "faro-backup.key");
    const rutaScript = path.join(DIR_TMP, "backup-cifrado-faro.sh");
    await mkdir(dirDatos, { recursive: true });
    await writeFile(path.join(dirDatos, "estado.json"), '{"ok":true}\n', "utf-8");
    await writeFile(rutaKey, "clave-prueba-faro-solo-test-987654\n", { encoding: "utf-8", mode: 0o600 });
    await chmod(rutaKey, 0o600);

    const pkg = generarPaqueteFaro24x7({
      dominio: "127.0.0.1",
      puerto: 8787,
      usuarioSistema: "esme",
      carpetaTrabajo: "/opt/esme",
      carpetaDatos: dirDatos,
      carpetaBackup: dirBackups,
    });
    await writeFile(rutaScript, pkg.archivos["backup-cifrado-faro.sh"], { encoding: "utf-8", mode: 0o700 });

    const { stdout } = await execFileAsync("bash", [rutaScript], {
      env: { ...process.env, ESME_BACKUP_KEY_FILE: rutaKey },
    });
    expect(stdout).toContain("OK: respaldo cifrado creado");
    const archivosBackup = (await readdir(dirBackups)).filter((f) => f.endsWith(".tar.gz.enc"));
    expect(archivosBackup).toHaveLength(1);

    // Descifrar y listar entradas del tar: JAMÁS debe contener `backups/` ni `.tar.gz.enc` (0 recursión)
    const encPath = path.join(dirBackups, archivosBackup[0]!);
    const { stdout: listaTar } = await execFileAsync("bash", [
      "-euo",
      "pipefail",
      "-c",
      `openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass "file:$1" -in "$2" | tar -tzf -`,
      "_",
      rutaKey,
      encPath,
    ]);
    expect(listaTar).toContain("estado.json");
    expect(listaTar).not.toContain("backups/");
    expect(listaTar).not.toContain(".tar.gz.enc");

    // #11: auditarPaqueteFaro rechaza comentarios falsos, sobreescrituras systemd, User=0 y múltiples upstreams en Caddyfile
    // (comprobando el error específico del parser, no solo la discrepancia de huella SHA-256)
    const svcComentado = structuredClone(pkg);
    (svcComentado.archivos as Record<string, string>)["esme-faro.service"] = pkg.archivos["esme-faro.service"].replace(
      "ProtectSystem=strict",
      "# ProtectSystem=strict\nProtectSystem=no",
    );
    const audComentado = auditarPaqueteFaro(svcComentado);
    expect(audComentado.valido).toBe(false);
    expect(audComentado.errores.some((e) => e.includes("ProtectSystem=no"))).toBe(true);

    const svcUser0 = structuredClone(pkg);
    (svcUser0.archivos as Record<string, string>)["esme-faro.service"] = pkg.archivos["esme-faro.service"].replace(
      "[Install]",
      "User = 0\n\n[Install]",
    );
    const audUser0 = auditarPaqueteFaro(svcUser0);
    expect(audUser0.valido).toBe(false);
    expect(audUser0.errores.some((e) => e.includes("uid/gid 0"))).toBe(true);

    const caddyDobleUpstream = structuredClone(pkg);
    (caddyDobleUpstream.archivos as Record<string, string>)["Caddyfile"] = pkg.archivos.Caddyfile.replace(
      "reverse_proxy 127.0.0.1:8787 {",
      "reverse_proxy 127.0.0.1:8787 evil.attacker.com:80 {",
    );
    const audDoble = auditarPaqueteFaro(caddyDobleUpstream);
    expect(audDoble.valido).toBe(false);
    expect(audDoble.errores.some((e) => e.includes("reverse_proxy inválido"))).toBe(true);

    const caddyBloqueTo = structuredClone(pkg);
    (caddyBloqueTo.archivos as Record<string, string>)["Caddyfile"] = pkg.archivos.Caddyfile.replace(
      "header_up Host 127.0.0.1:8787",
      "to evil.attacker.com:80\n    header_up Host 127.0.0.1:8787",
    );
    const audTo = auditarPaqueteFaro(caddyBloqueTo);
    expect(audTo.valido).toBe(false);
    expect(audTo.errores.some((e) => e.includes("reverse_proxy { to ... }"))).toBe(true);

    const caddyEnLinea = structuredClone(pkg);
    (caddyEnLinea.archivos as Record<string, string>)["Caddyfile"] = pkg.archivos.Caddyfile.replace(
      "encode zstd gzip",
      "handle /x { reverse_proxy evil.attacker.com:80 }",
    );
    const audEnLinea = auditarPaqueteFaro(caddyEnLinea);
    expect(audEnLinea.valido).toBe(false);
    expect(audEnLinea.errores.some((e) => e.includes("reverse_proxy inválido"))).toBe(true);
  });
});
