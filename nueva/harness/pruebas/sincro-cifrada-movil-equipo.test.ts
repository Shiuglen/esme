// Pruebas de Ronda 10 (`mente-viva`):
// Relé de Sincronización CRDT Cifrado E2E Zero-Knowledge (`AES-256-GCM` + `HKDF-SHA256` + `Ed25519` + Anti-Replay):
// - Sincronización E2E de 3 dispositivos (`pc-operador`, `iphone-operador`, `pc-companero`) a través de un relé ciego
//   comprobando convergencia CRDT exacta (raíz Merkle idéntica) mientras el relé ve 0 texto claro y 0 llaves.
// - Detección de alteración de 1 bit en ciphertext, IV, authTag y AAD, más trasplante entre épocas/equipos.
// - Bloqueo de replay de `idSobre` y ventana temporal.
// - Revocación acoplada a `MenteEquipo.revocarMiembro` + `rotarEpocaClaveEquipo`: el miembro expulsado
//   NO puede ni inyectar deltas nuevos ni descifrar deltas de `epoca + 1`, y 0 llaves se filtran en errores/relé.
import { rm } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import {
  GestorEpocasEquipoZK,
  MenteEquipo,
  NodoSincroCifradoE2E,
  ReleCiegoZeroKnowledge,
  calcularHuellaCargaNoCrdt,
  cifrarSobreCrdtE2E,
  derivarClaveAesEpocaHkdf,
  descifrarYVerificarSobreE2E,
  generarLlavesDispositivoSincro,
  generarMaterialEpocaInicial,
  rotarEpocaClaveEquipo,
  type SobreCifradoE2E,
} from "../src/equipo/index.js";

const DIR_TMP = "/tmp/esme-swarm-r10-zk";

afterAll(async () => {
  await rm(DIR_TMP, { recursive: true, force: true });
});

function voltearUnBitBase64Url(b64u: string): string {
  const buf = Buffer.from(b64u, "base64url");
  buf[0] = (buf[0]! ^ 0x01) & 0xff;
  return buf.toString("base64url");
}

describe("Puente de Sincronización CRDT Cifrado E2E Zero-Knowledge (puente-sincro-cifrado.ts)", () => {
  it("sincroniza 3 dispositivos (pc-operador, iphone-operador, pc-companero) vía relé ciego con convergencia CRDT exacta y 0 texto claro en relé", () => {
    let relojMs = Date.parse("2026-11-28T22:00:00.000Z");
    const ahora = () => new Date((relojMs += 50));

    const gestor = new GestorEpocasEquipoZK({ equipoId: "eq-empresa-v3", ahora });
    const rele = new ReleCiegoZeroKnowledge({ ahora });
    gestor.vincularReleCiego(rele);

    const kPcJin = generarLlavesDispositivoSincro();
    const kIphoneJin = generarLlavesDispositivoSincro();
    const kPcComp = generarLlavesDispositivoSincro();

    expect(
      gestor.registrarDispositivoActivo({
        miembroId: "operador",
        nodoId: "pc-operador",
        keyId: kPcJin.keyId,
        clavePublicaPem: kPcJin.clavePublicaPem,
      }).ok,
    ).toBe(true);
    expect(
      gestor.registrarDispositivoActivo({
        miembroId: "operador",
        nodoId: "iphone-operador",
        keyId: kIphoneJin.keyId,
        clavePublicaPem: kIphoneJin.clavePublicaPem,
      }).ok,
    ).toBe(true);
    expect(
      gestor.registrarDispositivoActivo({
        miembroId: "companero",
        nodoId: "pc-companero",
        keyId: kPcComp.keyId,
        clavePublicaPem: kPcComp.clavePublicaPem,
      }).ok,
    ).toBe(true);

    const pPcJin = gestor.obtenerPaqueteEpocaParaDispositivo(kPcJin.keyId);
    const pIphoneJin = gestor.obtenerPaqueteEpocaParaDispositivo(kIphoneJin.keyId);
    const pPcComp = gestor.obtenerPaqueteEpocaParaDispositivo(kPcComp.keyId);
    expect(pPcJin.ok && pIphoneJin.ok && pPcComp.ok).toBe(true);
    if (!pPcJin.ok || !pIphoneJin.ok || !pPcComp.ok) return;

    const pcJin = new NodoSincroCifradoE2E({
      nodoId: "pc-operador",
      miembroId: "operador",
      llavesDispositivo: kPcJin,
      paqueteInicial: pPcJin.paquete,
      ahora,
    });
    const iphoneJin = new NodoSincroCifradoE2E({
      nodoId: "iphone-operador",
      miembroId: "operador",
      llavesDispositivo: kIphoneJin,
      paqueteInicial: pIphoneJin.paquete,
      ahora,
    });
    const pcComp = new NodoSincroCifradoE2E({
      nodoId: "pc-companero",
      miembroId: "companero",
      llavesDispositivo: kPcComp,
      paqueteInicial: pPcComp.paquete,
      ahora,
    });

    // Cada dispositivo escribe datos sensibles de proyecto y borra un recuerdo con lápida irreversible
    const textoSecreto1 = "estrategia-confidencial-lanzamiento-Q1-99812";
    const textoSecreto2 = "aprobacion-movil-arquitectura-faro-133";
    const textoSecreto3 = "contrato-cliente-piloto-madrid-7741";

    pcJin.almacen.escribir("decision:arquitectura", { resumen: textoSecreto1, ok: true });
    pcJin.almacen.escribir("temporal:borrar", "dato-a-olvidar");
    iphoneJin.almacen.escribir("nota:movil", textoSecreto2);
    pcComp.almacen.escribir("encargo:piloto", { detalle: textoSecreto3 });

    // Publicar estado/delta cifrado E2E en el relé ciego
    expect(pcJin.publicarEnRele(rele).ok).toBe(true);
    expect(iphoneJin.publicarEnRele(rele).ok).toBe(true);
    expect(pcComp.publicarEnRele(rele).ok).toBe(true);

    // Sincronizar todos desde el relé
    const s1 = pcJin.sincronizarDesdeRele(rele);
    const s2 = iphoneJin.sincronizarDesdeRele(rele);
    const s3 = pcComp.sincronizarDesdeRele(rele);
    expect(s1.rechazados).toHaveLength(0);
    expect(s2.rechazados).toHaveLength(0);
    expect(s3.rechazados).toHaveLength(0);

    // Convergencia CRDT bit-a-bit exacta entre los 3 dispositivos (misma raíz Merkle SHA-256)
    const raizEsperada = pcJin.almacen.obtenerArbolMerkle().raizSha256;
    expect(iphoneJin.almacen.obtenerArbolMerkle().raizSha256).toBe(raizEsperada);
    expect(pcComp.almacen.obtenerArbolMerkle().raizSha256).toBe(raizEsperada);
    expect(iphoneJin.almacen.obtener("encargo:piloto")).toEqual({ detalle: textoSecreto3 });
    expect(pcComp.almacen.obtener("nota:movil")).toBe(textoSecreto2);

    // Borrado con lápida irreversible sincronizado vía delta Merkle mínimo cifrado
    pcJin.almacen.borrar("temporal:borrar", "derecho al olvido");
    const pubDelta = pcJin.publicarEnRele(rele, {
      arbolDestino: iphoneJin.almacen.obtenerArbolMerkle(),
      huellasDestino: iphoneJin.almacen.obtenerHuellasPorClave(),
    });
    expect(pubDelta.ok).toBe(true);
    iphoneJin.sincronizarDesdeRele(rele);
    pcComp.sincronizarDesdeRele(rele);
    expect(iphoneJin.almacen.estaBorrado("temporal:borrar")).toBe(true);
    expect(pcComp.almacen.estaBorrado("temporal:borrar")).toBe(true);
    expect(iphoneJin.almacen.obtenerArbolMerkle().raizSha256).toBe(pcJin.almacen.obtenerArbolMerkle().raizSha256);

    // INVARIANTE ZERO-KNOWLEDGE: el relé almacena 0 bytes de texto claro y 0 claves!
    const secretoHex = Buffer.from(pPcJin.paquete.materialEpoca.secretoEpoca).toString("hex");
    const secretoB64 = Buffer.from(pPcJin.paquete.materialEpoca.secretoEpoca).toString("base64url");
    const audZK = rele.auditarCeroConocimiento("eq-empresa-v3", [
      textoSecreto1,
      textoSecreto2,
      textoSecreto3,
      "decision:arquitectura",
      "dato-a-olvidar",
      secretoHex,
      secretoB64,
    ]);
    expect(audZK.ceroConocimientoIntacto).toBe(true);
    expect(audZK.fugasDetectadas).toHaveLength(0);
    expect(audZK.totalSobresOpacos).toBe(4);
  });

  it("detecta alteración de 1 bit en ciphertext/IV/authTag/AAD, trasplante entre épocas o equipos y replay de nonce", () => {
    const ahoraMs = Date.parse("2026-11-28T22:10:00.000Z");
    const ahora = () => new Date(ahoraMs);

    const matEqA = generarMaterialEpocaInicial("equipo-A", { ahora });
    const matEqA2 = rotarEpocaClaveEquipo({ materialActual: matEqA, motivo: "rotación", ahora });
    const matEqB = generarMaterialEpocaInicial("equipo-B", { ahora });

    // Claves HKDF derivadas difieren entre épocas y recursos
    const k1Delta = derivarClaveAesEpocaHkdf({ materialEpoca: matEqA, tipoRecurso: "crdt-delta" });
    const k1Estado = derivarClaveAesEpocaHkdf({ materialEpoca: matEqA, tipoRecurso: "crdt-estado" });
    const k2Delta = derivarClaveAesEpocaHkdf({ materialEpoca: matEqA2, tipoRecurso: "crdt-delta" });
    expect(k1Delta.equals(k1Estado)).toBe(false);
    expect(k1Delta.equals(k2Delta)).toBe(false);

    const llavesEmisor = generarLlavesDispositivoSincro();
    const dispositivos = new Map([
      [
        llavesEmisor.keyId,
        {
          nodoId: "pc-operador",
          miembroId: "operador",
          keyId: llavesEmisor.keyId,
          clavePublicaPem: llavesEmisor.clavePublicaPem,
          activo: true,
        },
      ],
    ]);

    const raizDummy = "a".repeat(64);
    const sobreValido = cifrarSobreCrdtE2E({
      materialEpoca: matEqA,
      nodoEmisor: "pc-operador",
      miembroEmisor: "operador",
      llavesEmisor,
      tipoRecurso: "crdt-delta",
      merkleRaiz: raizDummy,
      cargaUtil: { version: 1, origenRaizSha256: raizDummy, cubetasIncluidas: [], entradas: [] },
      ahora,
    });

    // 1. Alterar 1 bit en ciphertext, IV, authTag o AAD -> TODOS rechazados fail-closed
    const alteraciones: SobreCifradoE2E[] = [
      { ...structuredClone(sobreValido), ciphertextBase64Url: voltearUnBitBase64Url(sobreValido.ciphertextBase64Url) },
      { ...structuredClone(sobreValido), ivBase64Url: voltearUnBitBase64Url(sobreValido.ivBase64Url) },
      { ...structuredClone(sobreValido), authTagBase64Url: voltearUnBitBase64Url(sobreValido.authTagBase64Url) },
      {
        ...structuredClone(sobreValido),
        aad: { ...sobreValido.aad, merkleRaiz: "b".repeat(64) },
      },
      {
        ...structuredClone(sobreValido),
        aad: { ...sobreValido.aad, tipoRecurso: "crdt-estado" },
      },
    ];
    for (const alt of alteraciones) {
      const r = descifrarYVerificarSobreE2E({
        sobre: alt,
        materialEpocaActual: matEqA,
        dispositivosConfiables: dispositivos,
        miembrosRevocados: new Set(),
        dispositivosRevocados: new Set(),
        noncesVistos: new Map(),
        ahoraMs,
      });
      expect(r.ok).toBe(false);
    }

    // 2. Verificar también fallo directo de GCM authTag cuando el ciphertext tiene firma válida pero clave/época distinta
    const rTrasplanteEpoca = descifrarYVerificarSobreE2E({
      sobre: sobreValido,
      materialEpocaActual: matEqA2,
      dispositivosConfiables: dispositivos,
      miembrosRevocados: new Set(),
      dispositivosRevocados: new Set(),
      noncesVistos: new Map(),
      ahoraMs,
    });
    expect(rTrasplanteEpoca.ok).toBe(false);
    if (!rTrasplanteEpoca.ok) expect(rTrasplanteEpoca.bloqueadoPor).toBe("epoca-obsoleta");

    // 3. Trasplante entre equipos (`equipo-A` -> `equipo-B`) -> BLOQUEADO
    const rTrasplanteEquipo = descifrarYVerificarSobreE2E({
      sobre: sobreValido,
      materialEpocaActual: matEqB,
      dispositivosConfiables: dispositivos,
      miembrosRevocados: new Set(),
      dispositivosRevocados: new Set(),
      noncesVistos: new Map(),
      ahoraMs,
    });
    expect(rTrasplanteEquipo.ok).toBe(false);
    if (!rTrasplanteEquipo.ok) expect(rTrasplanteEquipo.bloqueadoPor).toBe("equipo-no-coincide");

    // 4. Replay del mismo sobre válido (`idSobre`) -> 1.ª vez OK, 2.ª vez BLOQUEADO!
    const nonces = new Map<string, number>();
    const ivs = new Set<string>();
    const primera = descifrarYVerificarSobreE2E({
      sobre: sobreValido,
      materialEpocaActual: matEqA,
      dispositivosConfiables: dispositivos,
      miembrosRevocados: new Set(),
      dispositivosRevocados: new Set(),
      noncesVistos: nonces,
      ivsVistos: ivs,
      ahoraMs,
    });
    expect(primera.ok).toBe(true);

    const replay = descifrarYVerificarSobreE2E({
      sobre: sobreValido,
      materialEpocaActual: matEqA,
      dispositivosConfiables: dispositivos,
      miembrosRevocados: new Set(),
      dispositivosRevocados: new Set(),
      noncesVistos: nonces,
      ivsVistos: ivs,
      ahoraMs,
    });
    expect(replay.ok).toBe(false);
    if (!replay.ok) expect(replay.bloqueadoPor).toBe("replay-detectado");

    // 5. Verificar que un error de descifrado GCM (clave equivocada con misma época) JAMÁS filtra bytes de clave
    const matMismaEpocaOtraClave = generarMaterialEpocaInicial("equipo-A", { ahora });
    const secretoHex = Buffer.from(matMismaEpocaOtraClave.secretoEpoca).toString("hex");
    const rClaveErronea = descifrarYVerificarSobreE2E({
      sobre: sobreValido,
      materialEpocaActual: matMismaEpocaOtraClave,
      dispositivosConfiables: dispositivos,
      miembrosRevocados: new Set(),
      dispositivosRevocados: new Set(),
      noncesVistos: new Map(),
      ahoraMs,
    });
    expect(rClaveErronea.ok).toBe(false);
    if (!rClaveErronea.ok) {
      expect(rClaveErronea.bloqueadoPor).toBe("autenticacion-gcm-fallida");
      expect(rClaveErronea.motivo).not.toContain(secretoHex);
    }

    // 6. Clave borrada/degenerada (32 ceros) rechazada + ventanaAntiReplayMs NaN rechazada fail-closed
    const matCeros = { ...matEqA, secretoEpoca: new Uint8Array(32) };
    expect(() => derivarClaveAesEpocaHkdf({ materialEpoca: matCeros, tipoRecurso: "crdt-delta" })).toThrow(/borrado|ceros/i);
    const rNaNVentana = descifrarYVerificarSobreE2E({
      sobre: sobreValido,
      materialEpocaActual: matEqA,
      dispositivosConfiables: dispositivos,
      miembrosRevocados: new Set(),
      dispositivosRevocados: new Set(),
      noncesVistos: new Map(),
      ahoraMs,
      ventanaAntiReplayMs: Number.NaN,
    });
    expect(rNaNVentana.ok).toBe(false);
    if (!rNaNVentana.ok) expect(rNaNVentana.bloqueadoPor).toBe("parametros-tiempo-invalidos");
  });

  it("al revocar un miembro vía MenteEquipo + rotarEpocaClaveEquipo, el expulsado no puede inyectar ni descifrar época + 1", () => {
    let relojMs = Date.parse("2026-11-28T22:30:00.000Z");
    const ahora = () => new Date((relojMs += 100));

    // Acoplar MenteEquipo real + GestorEpocasEquipoZK + ReleCiegoZeroKnowledge
    const menteEquipo = new MenteEquipo({
      equipoId: "eq-revocacion-r10",
      nombreEquipo: "Equipo Revocación R10",
      adminInicial: { miembroId: "operador", nombre: "Operador" },
      ahora,
    });
    const inv = menteEquipo.emitirInvitacion({
      adminSesionToken: menteEquipo.sesionAdminInicial,
      rol: "colaborador",
    });
    const ana = menteEquipo.aceptarInvitacion({
      codigoInvitacion: inv.codigo,
      miembroId: "ana",
      nombre: "Ana",
    });
    expect(ana.ok).toBe(true);
    if (!ana.ok) return;

    const gestor = new GestorEpocasEquipoZK({ equipoId: "eq-revocacion-r10", ahora });
    const rele = new ReleCiegoZeroKnowledge({ ahora });
    gestor.vincularReleCiego(rele);

    const kJin = generarLlavesDispositivoSincro();
    const kAna = generarLlavesDispositivoSincro();
    gestor.registrarDispositivoActivo({
      miembroId: "operador",
      nodoId: "pc-operador",
      keyId: kJin.keyId,
      clavePublicaPem: kJin.clavePublicaPem,
    });
    gestor.registrarDispositivoActivo({
      miembroId: "ana",
      nodoId: "pc-ana",
      keyId: kAna.keyId,
      clavePublicaPem: kAna.clavePublicaPem,
    });

    const pJin1 = gestor.obtenerPaqueteEpocaParaDispositivo(kJin.keyId);
    const pAna1 = gestor.obtenerPaqueteEpocaParaDispositivo(kAna.keyId);
    expect(pJin1.ok && pAna1.ok).toBe(true);
    if (!pJin1.ok || !pAna1.ok) return;

    const nodoJin = new NodoSincroCifradoE2E({
      nodoId: "pc-operador",
      miembroId: "operador",
      llavesDispositivo: kJin,
      paqueteInicial: pJin1.paquete,
      ahora,
    });
    const nodoAna = new NodoSincroCifradoE2E({
      nodoId: "pc-ana",
      miembroId: "ana",
      llavesDispositivo: kAna,
      paqueteInicial: pAna1.paquete,
      ahora,
    });

    // En época 1 ambos sincronizan normalmente
    nodoJin.almacen.escribir("saludo:ep1", "hola-epoca-1");
    expect(nodoJin.publicarEnRele(rele).ok).toBe(true);
    expect(nodoAna.sincronizarDesdeRele(rele).aplicados).toBe(1);
    expect(nodoAna.almacen.obtener("saludo:ep1")).toBe("hola-epoca-1");

    // REVOCAR A ANA -> invalida sesión en MenteEquipo, rota época 1 -> 2 con secreto nuevo y actualiza relé!
    const rev = gestor.revocarMiembroYRotarEpoca({
      miembroIdObjetivo: "ana",
      motivo: "salida del equipo",
      menteEquipo,
      adminSesionToken: menteEquipo.sesionAdminInicial,
      releCiego: rele,
    });
    expect(rev.ok).toBe(true);
    if (!rev.ok) return;
    expect(rev.nuevaEpoca).toBe(2);
    expect(menteEquipo.autenticarSesion(ana.sesionToken).ok).toBe(false);

    // Ana JAMÁS puede obtener la nueva clave de época 2
    const pAna2 = gestor.obtenerPaqueteEpocaParaDispositivo(kAna.keyId);
    expect(pAna2.ok).toBe(false);

    // Operador sí recibe época 2 y actualiza su nodo
    const pJin2 = gestor.obtenerPaqueteEpocaParaDispositivo(kJin.keyId);
    expect(pJin2.ok).toBe(true);
    if (!pJin2.ok) return;
    nodoJin.actualizarDirectorio(pJin2.paquete);
    expect(nodoJin.epocaActual).toBe(2);

    // 1. Ana intenta publicar un delta con su clave de época 1 -> BLOQUEADO en relé Y en nodo de Operador!
    nodoAna.almacen.escribir("inyeccion:ana", "payload-no-autorizado");
    const pubAnaRele = nodoAna.publicarEnRele(rele);
    expect(pubAnaRele.ok).toBe(false);

    const sobreMaliciosoAna = cifrarSobreCrdtE2E({
      materialEpoca: pAna1.paquete.materialEpoca,
      nodoEmisor: "pc-ana",
      miembroEmisor: "ana",
      llavesEmisor: kAna,
      tipoRecurso: "crdt-estado",
      merkleRaiz: nodoAna.almacen.obtenerArbolMerkle().raizSha256,
      cargaUtil: nodoAna.almacen.exportarEstado(),
      ahora,
    });
    const recEnJin = nodoJin.recibirSobreCifrado(sobreMaliciosoAna);
    expect(recEnJin.ok).toBe(false);
    expect(nodoJin.almacen.obtener("inyeccion:ana")).toBeUndefined();

    // 2. Operador publica secreto nuevo en época 2 -> Ana NO puede descifrarlo con su material de época 1!
    nodoJin.almacen.escribir("secreto:ep2", "solo-activos-epoca-2");
    const pubJin2 = nodoJin.publicarEnRele(rele);
    expect(pubJin2.ok).toBe(true);
    if (!pubJin2.ok) return;
    expect(pubJin2.sobre.aad.epoca).toBe(2);

    const syncAna2 = nodoAna.sincronizarDesdeRele(rele);
    expect(syncAna2.aplicados).toBe(0);
    expect(syncAna2.rechazados.length).toBeGreaterThanOrEqual(1);
    expect(nodoAna.almacen.obtener("secreto:ep2")).toBeUndefined();

    // Incluso si Ana intenta forzar descifrado del ciphertext de época 2 alterando `aad.epoca` a 1 -> FALLA!
    const sobreForzadoEp1: SobreCifradoE2E = {
      ...structuredClone(pubJin2.sobre),
      aad: { ...pubJin2.sobre.aad, epoca: 1 },
    };
    expect(nodoAna.recibirSobreCifrado(sobreForzadoEp1).ok).toBe(false);

    // Y el relé sigue 100 % Zero-Knowledge (0 texto claro de época 2 ni claves)
    expect(
      rele.auditarCeroConocimiento("eq-revocacion-r10", ["solo-activos-epoca-2", "secreto:ep2"]).ceroConocimientoIntacto,
    ).toBe(true);
  });

  it("regresiones #211-1..7: anti-overwrite relé, firma Ed25519 en relé, sin pérdida en epoca-futura, par de llaves, re-registro revocado, no-CRDT y base64url canónico", () => {
    let relojMs = Date.parse("2026-11-28T23:00:00.000Z");
    const ahora = () => new Date((relojMs += 50));

    const gestor = new GestorEpocasEquipoZK({ equipoId: "eq-reg211", ahora });
    const rele = new ReleCiegoZeroKnowledge({ ahora });
    gestor.vincularReleCiego(rele);

    const kJin = generarLlavesDispositivoSincro();
    const kIphone = generarLlavesDispositivoSincro();
    const kAna = generarLlavesDispositivoSincro();
    const kAtacante = generarLlavesDispositivoSincro();

    expect(
      gestor.registrarDispositivoActivo({
        miembroId: "operador",
        nodoId: "pc-operador",
        keyId: kJin.keyId,
        clavePublicaPem: kJin.clavePublicaPem,
      }).ok,
    ).toBe(true);
    expect(
      gestor.registrarDispositivoActivo({
        miembroId: "operador",
        nodoId: "iphone-operador",
        keyId: kIphone.keyId,
        clavePublicaPem: kIphone.clavePublicaPem,
      }).ok,
    ).toBe(true);
    expect(
      gestor.registrarDispositivoActivo({
        miembroId: "ana",
        nodoId: "pc-ana",
        keyId: kAna.keyId,
        clavePublicaPem: kAna.clavePublicaPem,
      }).ok,
    ).toBe(true);

    // #1: Sobrescritura / downgrade en `rele.registrarEquipo` -> BLOQUEADA con Error
    expect(() =>
      rele.registrarEquipo({
        equipoId: "eq-reg211",
        keyIdAdmin: kAtacante.keyId,
        clavePublicaAdminPem: kAtacante.clavePublicaPem,
        epocaInicial: 1,
      }),
    ).toThrow(/ya registrado|sobrescritura/i);

    const pJin1 = gestor.obtenerPaqueteEpocaParaDispositivo(kJin.keyId);
    const pIphone1 = gestor.obtenerPaqueteEpocaParaDispositivo(kIphone.keyId);
    expect(pJin1.ok && pIphone1.ok).toBe(true);
    if (!pJin1.ok || !pIphone1.ok) return;

    const pcJin = new NodoSincroCifradoE2E({
      nodoId: "pc-operador",
      miembroId: "operador",
      llavesDispositivo: kJin,
      paqueteInicial: pJin1.paquete,
      ahora,
    });
    const iphoneJin = new NodoSincroCifradoE2E({
      nodoId: "iphone-operador",
      miembroId: "operador",
      llavesDispositivo: kIphone,
      paqueteInicial: pIphone1.paquete,
      ahora,
    });

    // #2: Relé rechaza sobre forjado suplantando a `operador` (firma Ed25519 basura) Y sobre expirado de 2020-01-01
    const sobreForjado: SobreCifradoE2E = {
      version: 1,
      algoritmo: "aes-256-gcm",
      kdf: "hkdf-sha256",
      aad: {
        version: 1,
        equipoId: "eq-reg211",
        epoca: 1,
        idSobre: "sob-forjado-01",
        nodoEmisor: "pc-operador",
        miembroEmisor: "operador",
        keyIdEmisor: kJin.keyId,
        tipoRecurso: "crdt-estado",
        merkleRaiz: "a".repeat(64),
        creadoEn: ahora().toISOString(),
      },
      ivBase64Url: Buffer.alloc(12, 1).toString("base64url"),
      ciphertextBase64Url: Buffer.from("basura-no-autenticada").toString("base64url"),
      authTagBase64Url: Buffer.alloc(16, 2).toString("base64url"),
      firmaEd25519Base64Url: Buffer.alloc(64, 3).toString("base64url"),
    };
    const rForj = rele.publicarSobreOpaco(sobreForjado);
    expect(rForj.ok).toBe(false);
    if (!rForj.ok) expect(rForj.bloqueadoPor).toBe("firma-ed25519-invalida");

    const sobreExpirado2020 = cifrarSobreCrdtE2E({
      materialEpoca: pJin1.paquete.materialEpoca,
      nodoEmisor: "pc-operador",
      miembroEmisor: "operador",
      llavesEmisor: kJin,
      tipoRecurso: "crdt-estado",
      merkleRaiz: pcJin.almacen.obtenerArbolMerkle().raizSha256,
      cargaUtil: pcJin.almacen.exportarEstado(),
      ahora: () => new Date("2020-01-01T00:00:00.000Z"),
    });
    const rExp = rele.publicarSobreOpaco(sobreExpirado2020);
    expect(rExp.ok).toBe(false);
    if (!rExp.ok) expect(rExp.bloqueadoPor).toBe("sobre-expirado");

    // #3 + #5: Revocar a Ana (rota época 1 -> 2), rechazar re-registro de `kAna.keyId` bajo `operador`,
    // y comprobar que `iphone-operador` (aún en época 1) NO pierde `clave:importante-ep2` tras actualizar a época 2!
    expect(gestor.revocarMiembroYRotarEpoca({ miembroIdObjetivo: "ana", releCiego: rele }).ok).toBe(true);
    expect(
      gestor.registrarDispositivoActivo({
        miembroId: "operador",
        nodoId: "pc-clonado",
        keyId: kAna.keyId,
        clavePublicaPem: kAna.clavePublicaPem,
      }).ok,
    ).toBe(false);

    const pJin2 = gestor.obtenerPaqueteEpocaParaDispositivo(kJin.keyId);
    const pIphone2 = gestor.obtenerPaqueteEpocaParaDispositivo(kIphone.keyId);
    expect(pJin2.ok && pIphone2.ok).toBe(true);
    if (!pJin2.ok || !pIphone2.ok) return;

    pcJin.actualizarDirectorio(pJin2.paquete);
    pcJin.almacen.escribir("clave:importante-ep2", "dato-critico-no-se-pierde");
    expect(pcJin.publicarEnRele(rele).ok).toBe(true);

    // iphoneJin aún está en época 1 -> rechaza por `epoca-futura` SIN perder el cursor
    const syncAntes = iphoneJin.sincronizarDesdeRele(rele);
    expect(syncAntes.aplicados).toBe(0);
    expect(syncAntes.rechazados[0]?.bloqueadoPor).toBe("epoca-futura");
    expect(syncAntes.ultimaSecuencia).toBe(0);

    // Al actualizar a época 2 y volver a sincronizar -> recupera el delta íntegramente!
    iphoneJin.actualizarDirectorio(pIphone2.paquete);
    const syncDespues = iphoneJin.sincronizarDesdeRele(rele);
    expect(syncDespues.aplicados).toBe(1);
    expect(iphoneJin.almacen.obtener("clave:importante-ep2")).toBe("dato-critico-no-se-pierde");

    // #4: `validarKeyPairEd25519` rechaza `clavePublicaPem` cruzada de otra llave
    expect(() =>
      cifrarSobreCrdtE2E({
        materialEpoca: pJin2.paquete.materialEpoca,
        nodoEmisor: "pc-operador",
        miembroEmisor: "operador",
        llavesEmisor: {
          keyId: kJin.keyId,
          clavePrivadaPem: kJin.clavePrivadaPem,
          clavePublicaPem: kAtacante.clavePublicaPem,
        },
        tipoRecurso: "crdt-estado",
        merkleRaiz: pcJin.almacen.obtenerArbolMerkle().raizSha256,
        cargaUtil: pcJin.almacen.exportarEstado(),
        ahora,
      }),
    ).toThrow(/clavePublicaPem/i);

    // #6: Recurso no-CRDT (`vacuna-inmune`) verifica SHA-256 canónico y es rechazado explícitamente en `recibirSobreCifrado`
    const payloadVac = { vacunaId: "vac-1", regla: "bloquear" };
    const sobreVacMalaRaiz = cifrarSobreCrdtE2E({
      materialEpoca: pJin2.paquete.materialEpoca,
      nodoEmisor: "pc-operador",
      miembroEmisor: "operador",
      llavesEmisor: kJin,
      tipoRecurso: "vacuna-inmune",
      merkleRaiz: "f".repeat(64),
      cargaUtil: payloadVac,
      ahora,
    });
    const rMalaRaiz = iphoneJin.recibirSobreCifrado(sobreVacMalaRaiz);
    expect(rMalaRaiz.ok).toBe(false);
    if (!rMalaRaiz.ok) expect(rMalaRaiz.bloqueadoPor).toBe("merkle-raiz-inconsistente");

    const sobreVacBuenaRaiz = cifrarSobreCrdtE2E({
      materialEpoca: pJin2.paquete.materialEpoca,
      nodoEmisor: "pc-operador",
      miembroEmisor: "operador",
      llavesEmisor: kJin,
      tipoRecurso: "vacuna-inmune",
      merkleRaiz: calcularHuellaCargaNoCrdt(payloadVac),
      cargaUtil: payloadVac,
      ahora,
    });
    const rNoCrdt = iphoneJin.recibirSobreCifrado(sobreVacBuenaRaiz);
    expect(rNoCrdt.ok).toBe(false);
    if (!rNoCrdt.ok) expect(rNoCrdt.bloqueadoPor).toBe("tipo-recurso-no-soportado");

    // #7: Maleabilidad de bits finales en `base64url` (64 bytes -> 86 chars, últimos 4 bits del último char sin uso) -> RECHAZADA!
    const sobreBase = cifrarSobreCrdtE2E({
      materialEpoca: pJin2.paquete.materialEpoca,
      nodoEmisor: "pc-operador",
      miembroEmisor: "operador",
      llavesEmisor: kJin,
      tipoRecurso: "crdt-estado",
      merkleRaiz: pcJin.almacen.obtenerArbolMerkle().raizSha256,
      cargaUtil: pcJin.almacen.exportarEstado(),
      ahora,
    });
    const alfabeto = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const ultChar = sobreBase.firmaEd25519Base64Url.slice(-1);
    const idxChar = alfabeto.indexOf(ultChar);
    const charMaleado = alfabeto[idxChar ^ 1]!; // altera 1 bit no usado del último carácter base64url!
    const sobreMaleado: SobreCifradoE2E = {
      ...structuredClone(sobreBase),
      firmaEd25519Base64Url: `${sobreBase.firmaEd25519Base64Url.slice(0, -1)}${charMaleado}`,
    };
    const rMaleado = iphoneJin.recibirSobreCifrado(sobreMaleado);
    expect(rMaleado.ok).toBe(false);
    if (!rMaleado.ok) expect(rMaleado.bloqueadoPor).toBe("firma-invalida");

    // Propiedades Symbol en sobre -> rechazadas fail-closed
    const sobreConSymbol = { ...structuredClone(sobreBase), [Symbol("oculto")]: 1 };
    expect(iphoneJin.recibirSobreCifrado(sobreConSymbol).ok).toBe(false);
  });
});
