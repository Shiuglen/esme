// Laboratorio de Admisión Contrafactual de Esme.
// Une `escaner-ecosistema` + `GuardiaSuministro` (SHA-256 anti-rug-pull) + `evaluarEnsayoRecibos` (`juez-ensayo`):
// Un candidato del ecosistema (skill, extensión, regla o servidor MCP) SOLO recibe el sello `aprobado-esme`
// con huella SHA-256 verificable si supera las cuatro puertas obligatorias:
//   (a) 0 alertas de seguridad ni humo;
//   (b) licencia compatible con el modo pedido (sin conflicto entre fuentes);
//   (c) fijación criptográfica SHA-256 de archivos/esquemas mediante `GuardiaSuministro` + huella de árbol;
//   (d) veredicto `promover` del juez contrafactual sobre recibos verificados con 0 regresiones.
import { createHash } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import path from "node:path";
import { jsonCanonico, verificarRecibo, type ReciboDirigir } from "../dirigir/recibo.js";
import {
  evaluarEnsayoRecibos,
  type CriterioExitoRecibo,
  type DescripcionCandidato,
  type PoliticaEnsayo,
  type VeredictoEnsayo,
} from "../ensayo/juez-ensayo.js";
import {
  GuardiaSuministro,
  type DefinicionServidorMcpSuministro,
  type DefinicionSkillSuministro,
  type PinServidorMcp,
  type PinSkill,
  type ResultadoVerificacionSuministro,
} from "../remoto/guardia-suministro.js";
import {
  escanearCandidatoEcosistema,
  type OpcionesEscaneoEcosistema,
  type ResultadoEscaneoEcosistema,
} from "./escaner-ecosistema.js";

export type ModoAdmision = "codigo" | "estandar" | "invariante";

export type DefinicionFijacionCandidato =
  | { readonly tipo: "skill"; readonly skill: DefinicionSkillSuministro }
  | { readonly tipo: "servidor-mcp"; readonly servidorMcp: DefinicionServidorMcpSuministro }
  | { readonly tipo: "arbol" };

export type SolicitudAdmisionCandidato = {
  readonly candidato: DescripcionCandidato;
  readonly carpetaCandidato: string;
  readonly modoAdmision?: ModoAdmision;
  readonly opcionesEscaneo?: OpcionesEscaneoEcosistema;
  readonly fijacion?: DefinicionFijacionCandidato;
  readonly guardiaSuministro?: GuardiaSuministro;
  readonly recibosBase: readonly ReciboDirigir[];
  readonly recibosCandidato: readonly ReciboDirigir[];
  readonly politicaEnsayo?: PoliticaEnsayo;
  readonly claveTarea?: (recibo: ReciboDirigir) => string;
  readonly criterioExito?: CriterioExitoRecibo;
  readonly ahoraIso?: () => string;
};

export type EstadoPuerta = {
  readonly ok: boolean;
  readonly detalle: string;
};

export type SelloAdmisionEsme = {
  readonly estado: "aprobado-esme";
  readonly algoritmo: "sha256";
  readonly valor: string;
  readonly emitidoEn: string;
  readonly huellaArbol: string;
  readonly huellaSuministro: string;
  readonly huellaEnsayo: string;
};

export type ResultadoAdmisionCandidato = {
  readonly version: 1;
  readonly estado: "aprobado-esme" | "rechazado-esme";
  readonly candidato: DescripcionCandidato;
  readonly modoAdmision: ModoAdmision;
  readonly puertas: {
    readonly seguridadYHumo: EstadoPuerta;
    readonly licencia: EstadoPuerta;
    readonly fijacionCriptografica: EstadoPuerta;
    readonly ensayoContrafactual: EstadoPuerta;
  };
  readonly motivosRechazo: readonly string[];
  readonly escaneo: ResultadoEscaneoEcosistema;
  readonly fijacion: {
    readonly huellaArbol: string;
    readonly huellaSuministro: string | null;
    readonly pinSkill?: PinSkill;
    readonly pinServidorMcp?: PinServidorMcp;
    readonly huellaManifiestoSuministro?: string;
  };
  readonly ensayo: VeredictoEnsayo | null;
  readonly sello: SelloAdmisionEsme | null;
};

function payloadSelloAdmision(r: Omit<ResultadoAdmisionCandidato, "sello">, emitidoEn: string): string {
  return jsonCanonico({
    version: r.version,
    estado: "aprobado-esme",
    candidato: r.candidato,
    modoAdmision: r.modoAdmision,
    emitidoEn,
    huellaArbol: r.fijacion.huellaArbol,
    huellaSuministro: r.fijacion.huellaSuministro,
    huellaEnsayo: r.ensayo?.huella.valor ?? null,
    licencia: {
      identificador: r.escaneo.licencia.identificador,
      frontera: r.escaneo.licencia.frontera,
      categoria: r.escaneo.licencia.categoria,
    },
    veredictoEnsayo: r.ensayo?.veredicto ?? null,
    tareasEnsayo: r.ensayo?.resumen.totalTareas ?? 0,
    regresiones: r.ensayo?.resumen.regresiones ?? null,
  });
}

/** Recalcula y comprueba la integridad criptográfica SHA-256 de un resultado de admisión `aprobado-esme`. */
export function verificarSelloAdmision(resultado: ResultadoAdmisionCandidato): {
  readonly valido: boolean;
  readonly motivo?: string;
} {
  if (resultado.estado !== "aprobado-esme" || !resultado.sello) {
    return { valido: false, motivo: "el resultado no tiene sello aprobado-esme" };
  }
  if (
    !resultado.puertas.seguridadYHumo.ok ||
    !resultado.puertas.licencia.ok ||
    !resultado.puertas.fijacionCriptografica.ok ||
    !resultado.puertas.ensayoContrafactual.ok
  ) {
    return { valido: false, motivo: "alguna puerta obligatoria no está en ok=true" };
  }
  if (!resultado.ensayo || resultado.ensayo.veredicto !== "promover" || resultado.ensayo.resumen.regresiones > 0) {
    return { valido: false, motivo: "el ensayo contrafactual no cumple promover con 0 regresiones" };
  }
  if (resultado.escaneo.alertasSeguridad.length > 0 || resultado.escaneo.alertasHumo.length > 0) {
    return { valido: false, motivo: "el escaneo contiene alertas de seguridad o humo" };
  }

  const { sello, ...resto } = resultado;
  const esperada = createHash("sha256").update(payloadSelloAdmision(resto, sello.emitidoEn)).digest("hex");
  if (esperada !== sello.valor) {
    return { valido: false, motivo: "la huella SHA-256 del sello no coincide (certificado alterado)" };
  }
  if (sello.huellaArbol !== resultado.fijacion.huellaArbol) {
    return { valido: false, motivo: "huellaArbol del sello no coincide con la fijación" };
  }
  if (sello.huellaSuministro !== resultado.fijacion.huellaSuministro) {
    return { valido: false, motivo: "huellaSuministro del sello no coincide con la fijación" };
  }
  if (sello.huellaEnsayo !== resultado.ensayo.huella.valor) {
    return { valido: false, motivo: "huellaEnsayo del sello no coincide con el veredicto" };
  }
  return { valido: true };
}

function estaDentroDe(raizReal: string, candidatoReal: string): boolean {
  const rel = path.relative(raizReal, candidatoReal);
  return rel === "" || (!rel.startsWith(`..${path.sep}`) && rel !== ".." && !path.isAbsolute(rel));
}

async function exigirRutaDentroDeCandidato(raizCandidato: string, ruta: string, campo: string): Promise<string> {
  const st = await lstat(ruta);
  if (st.isSymbolicLink()) {
    throw new Error(`${campo} no puede ser un enlace simbólico: ${ruta}`);
  }
  const realRuta = await realpath(ruta);
  if (!estaDentroDe(raizCandidato, realRuta)) {
    throw new Error(`${campo} (${realRuta}) apunta fuera de carpetaCandidato (${raizCandidato})`);
  }
  return realRuta;
}

async function verificarContencionFijacion(
  raizCandidato: string,
  modoFijacion: DefinicionFijacionCandidato,
): Promise<void> {
  if (modoFijacion.tipo === "skill") {
    const sk = modoFijacion.skill;
    let carpetaReal = raizCandidato;
    let rutaSkillReal: string | undefined;
    if (sk.carpetaSkill) {
      carpetaReal = await exigirRutaDentroDeCandidato(raizCandidato, sk.carpetaSkill, "fijacion.skill.carpetaSkill");
    }
    if (sk.rutaSkillMd) {
      rutaSkillReal = await exigirRutaDentroDeCandidato(raizCandidato, sk.rutaSkillMd, "fijacion.skill.rutaSkillMd");
    }
    if (sk.contenidoSkillMd !== undefined) {
      // Exigir siempre que contenidoSkillMd coincida byte-a-byte con el SKILL.md realmente escaneado en carpetaCandidato.
      const rutaSkill = rutaSkillReal ?? path.join(carpetaReal, "SKILL.md");
      const fh = await open(rutaSkill, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
      try {
        const disco = await fh.readFile({ encoding: "utf8" });
        if (disco !== sk.contenidoSkillMd) {
          throw new Error("fijacion.skill.contenidoSkillMd no coincide con SKILL.md de carpetaCandidato");
        }
      } finally {
        await fh.close();
      }
    }
  } else if (modoFijacion.tipo === "servidor-mcp") {
    const arr = modoFijacion.servidorMcp.arranque;
    if (arr.tipo === "stdio" && arr.rutaBinarioDisco) {
      await exigirRutaDentroDeCandidato(raizCandidato, arr.rutaBinarioDisco, "fijacion.servidorMcp.arranque.rutaBinarioDisco");
    }
  }
}

function validarRecibosEntrada(recibos: readonly ReciboDirigir[], etiqueta: string): string | null {
  for (let i = 0; i < recibos.length; i++) {
    const v = verificarRecibo(recibos[i]);
    if (!v.valido) {
      return `recibo inválido o alterado en ${etiqueta}[${i}]: ${v.errores.join("; ")}`;
    }
  }
  return null;
}

/**
 * Ejecuta las 4 puertas obligatorias del Laboratorio de Admisión Contrafactual.
 * Jamás emite `aprobado-esme` si falla seguridad/humo, licencia, fijación SHA-256 o el juez contrafactual.
 */
export async function evaluarAdmisionCandidato(
  solicitud: SolicitudAdmisionCandidato,
): Promise<ResultadoAdmisionCandidato> {
  const modoAdmision: ModoAdmision = solicitud.modoAdmision ?? "codigo";
  if (modoAdmision !== "codigo" && modoAdmision !== "estandar" && modoAdmision !== "invariante") {
    throw new RangeError(`modoAdmision inválido: ${String(modoAdmision)}`);
  }
  const ahoraIso = solicitud.ahoraIso ?? (() => new Date().toISOString());
  const motivosRechazo: string[] = [];

  // Puerta (a): Escáner de cuarentena (0 ejecución, solo lectura)
  const escaneo = await escanearCandidatoEcosistema(solicitud.carpetaCandidato, solicitud.opcionesEscaneo);
  const okSeguridadYHumo = escaneo.alertasSeguridad.length === 0 && escaneo.alertasHumo.length === 0;
  const puertaSeguridadYHumo: EstadoPuerta = okSeguridadYHumo
    ? { ok: true, detalle: "0 alertas de seguridad y 0 alertas de humo en cuarentena." }
    : {
        ok: false,
        detalle: `Detectadas ${escaneo.alertasSeguridad.length} alerta(s) de seguridad y ${escaneo.alertasHumo.length} de humo: ${escaneo.alertas.slice(0, 4).map((a) => `${a.codigo}@${a.archivo}`).join(", ")}.`,
      };
  if (!puertaSeguridadYHumo.ok) motivosRechazo.push(puertaSeguridadYHumo.detalle);

  // Puerta (b): Frontera legal compatible con el modo pedido
  const lic = escaneo.licencia;
  let okLicencia = false;
  let detalleLicencia: string;
  if (lic.conflictoFuentes) {
    detalleLicencia = `Conflicto de licencias entre fuentes (${lic.detalle}).`;
  } else if (modoAdmision === "codigo" || modoAdmision === "estandar") {
    okLicencia = lic.frontera === "codigo-absorbible";
    detalleLicencia = okLicencia
      ? `Licencia permisiva (${lic.identificador}) compatible con modo «${modoAdmision}».`
      : `Licencia «${lic.identificador}» (${lic.categoria}) incompatible con modo «${modoAdmision}»: se requiere licencia permisiva absorbible.`;
  } else {
    // modoAdmision === "invariante": permite permisivas o copyleft/restringida abierta (sala limpia), rechaza propietaria/ausente/desconocida.
    okLicencia = lic.frontera === "codigo-absorbible" || lic.categoria === "copyleft" || lic.categoria === "restringida";
    detalleLicencia = okLicencia
      ? `Licencia «${lic.identificador}» (${lic.categoria}) admisible en modo «invariante» (solo sala limpia, sin copiar código).`
      : `Licencia «${lic.identificador}» (${lic.categoria}) rechazada incluso para modo «invariante».`;
  }
  const puertaLicencia: EstadoPuerta = { ok: okLicencia, detalle: detalleLicencia };
  if (!puertaLicencia.ok) motivosRechazo.push(puertaLicencia.detalle);

  // Puerta (c): Fijación criptográfica en un `GuardiaSuministro` aislado de cuarentena.
  // JAMÁS se registra en `solicitud.guardiaSuministro` del llamador hasta que pasen TODAS las puertas.
  const guardiaCuarentena = new GuardiaSuministro({ ahoraIso });
  let huellaSuministro: string | null = null;
  let pinSkill: PinSkill | undefined;
  let pinServidorMcp: PinServidorMcp | undefined;
  let huellaManifiestoSuministro: string | undefined;
  let puertaFijacion: EstadoPuerta;

  const modoFijacion: DefinicionFijacionCandidato = solicitud.fijacion ?? (
    escaneo.mapa.tieneSkillMd
      ? {
          tipo: "skill",
          skill: {
            nombre: solicitud.candidato.nombre.replace(/[^A-Za-z0-9._:@/-]+/g, "-"),
            carpetaSkill: escaneo.carpeta,
            incluirArchivosApoyo: true,
          },
        }
      : { tipo: "arbol" }
  );

  try {
    await verificarContencionFijacion(escaneo.carpeta, modoFijacion);
    if (modoFijacion.tipo === "skill") {
      pinSkill = await guardiaCuarentena.aprobarSkill(modoFijacion.skill);
      const verif = await guardiaCuarentena.verificarSkill(modoFijacion.skill);
      if (!verif.permitido) {
        throw new Error(`verificación inmediata de skill falló: ${verif.mutaciones.map((m) => m.detalle).join("; ")}`);
      }
      const man = guardiaCuarentena.exportarManifiesto();
      huellaManifiestoSuministro = man.huellaManifiesto;
      huellaSuministro = pinSkill.sha256Global;
      puertaFijacion = { ok: true, detalle: `Skill fijada en GuardiaSuministro (sha256=${pinSkill.sha256Global.slice(0, 12)}…).` };
    } else if (modoFijacion.tipo === "servidor-mcp") {
      pinServidorMcp = await guardiaCuarentena.aprobarServidorMcp(modoFijacion.servidorMcp);
      const verif = await guardiaCuarentena.verificarServidorMcp(modoFijacion.servidorMcp);
      if (!verif.permitido) {
        throw new Error(`verificación inmediata de servidor MCP falló: ${verif.mutaciones.map((m) => m.detalle).join("; ")}`);
      }
      const man = guardiaCuarentena.exportarManifiesto();
      huellaManifiestoSuministro = man.huellaManifiesto;
      huellaSuministro = pinServidorMcp.sha256Global;
      puertaFijacion = { ok: true, detalle: `Servidor MCP fijado en GuardiaSuministro (sha256=${pinServidorMcp.sha256Global.slice(0, 12)}…).` };
    } else {
      // Paquete / regla / extensión sin SKILL.md ni definición MCP: fijar la huella reproducible NFC del árbol.
      huellaSuministro = createHash("sha256")
        .update(jsonCanonico({ tipo: "arbol", carpeta: path.basename(escaneo.carpeta), huellaArbol: escaneo.huellaArbol }))
        .digest("hex");
      puertaFijacion = { ok: true, detalle: `Árbol del candidato fijado criptográficamente (sha256=${escaneo.huellaArbol.slice(0, 12)}…).` };
    }
  } catch (err) {
    puertaFijacion = { ok: false, detalle: `Fallo en fijación criptográfica: ${(err as Error).message}` };
    motivosRechazo.push(puertaFijacion.detalle);
  }

  // Puerta (d): Ensayo contrafactual sobre recibos verificados (0 regresiones + veredicto promover)
  let ensayo: VeredictoEnsayo | null = null;
  let puertaEnsayo: EstadoPuerta;
  const errBase = validarRecibosEntrada(solicitud.recibosBase, "recibosBase");
  const errCand = errBase ?? validarRecibosEntrada(solicitud.recibosCandidato, "recibosCandidato");

  if (errCand !== null) {
    puertaEnsayo = { ok: false, detalle: errCand };
    motivosRechazo.push(puertaEnsayo.detalle);
  } else {
    try {
      // El laboratorio exige tolerancia cero de regresiones (`maxRegresiones: 0`), independientemente de overrides laxos.
      const politicaEstricta: PoliticaEnsayo = {
        ...solicitud.politicaEnsayo,
        maxRegresiones: 0,
      };
      ensayo = evaluarEnsayoRecibos(
        solicitud.candidato,
        solicitud.recibosBase,
        solicitud.recibosCandidato,
        {
          politica: politicaEstricta,
          claveTarea: solicitud.claveTarea,
          criterioExito: solicitud.criterioExito,
        },
      );
      const okEnsayo = ensayo.veredicto === "promover" && ensayo.resumen.regresiones === 0;
      puertaEnsayo = okEnsayo
        ? {
            ok: true,
            detalle: `Juez contrafactual: promover (${ensayo.resumen.exitosBase}/${ensayo.resumen.totalTareas} → ${ensayo.resumen.exitosCandidato}/${ensayo.resumen.totalTareas}, 0 regresiones, McNemar p=${ensayo.mcnemar.pValorBilateral.toFixed(4)}).`,
          }
        : {
            ok: false,
            detalle: `Juez contrafactual bloqueó la admisión (${ensayo.veredicto}): ${ensayo.razones.join(" ")}`,
          };
      if (!okEnsayo) motivosRechazo.push(puertaEnsayo.detalle);
    } catch (err) {
      puertaEnsayo = { ok: false, detalle: `Error al evaluar ensayo contrafactual: ${(err as Error).message}` };
      motivosRechazo.push(puertaEnsayo.detalle);
    }
  }

  const aprobado =
    puertaSeguridadYHumo.ok &&
    puertaLicencia.ok &&
    puertaFijacion.ok &&
    puertaEnsayo.ok &&
    huellaSuministro !== null &&
    ensayo !== null;

  // Solo si pasan las 4 puertas se registra el pin en el `GuardiaSuministro` del llamador (nunca contaminar con rechazados).
  if (aprobado && solicitud.guardiaSuministro) {
    if (modoFijacion.tipo === "skill") {
      pinSkill = await solicitud.guardiaSuministro.aprobarSkill(modoFijacion.skill);
      huellaManifiestoSuministro = solicitud.guardiaSuministro.exportarManifiesto().huellaManifiesto;
      huellaSuministro = pinSkill.sha256Global;
    } else if (modoFijacion.tipo === "servidor-mcp") {
      pinServidorMcp = await solicitud.guardiaSuministro.aprobarServidorMcp(modoFijacion.servidorMcp);
      huellaManifiestoSuministro = solicitud.guardiaSuministro.exportarManifiesto().huellaManifiesto;
      huellaSuministro = pinServidorMcp.sha256Global;
    }
  }

  const baseResultado: Omit<ResultadoAdmisionCandidato, "sello"> = {
    version: 1,
    estado: aprobado ? "aprobado-esme" : "rechazado-esme",
    candidato: solicitud.candidato,
    modoAdmision,
    puertas: {
      seguridadYHumo: puertaSeguridadYHumo,
      licencia: puertaLicencia,
      fijacionCriptografica: puertaFijacion,
      ensayoContrafactual: puertaEnsayo,
    },
    motivosRechazo,
    escaneo,
    fijacion: {
      huellaArbol: escaneo.huellaArbol,
      huellaSuministro,
      ...(pinSkill ? { pinSkill } : {}),
      ...(pinServidorMcp ? { pinServidorMcp } : {}),
      ...(huellaManifiestoSuministro ? { huellaManifiestoSuministro } : {}),
    },
    ensayo,
  };

  if (!aprobado || !ensayo || !huellaSuministro) {
    return { ...baseResultado, sello: null };
  }

  const emitidoEn = ahoraIso();
  const valor = createHash("sha256").update(payloadSelloAdmision(baseResultado, emitidoEn)).digest("hex");
  return {
    ...baseResultado,
    sello: {
      estado: "aprobado-esme",
      algoritmo: "sha256",
      valor,
      emitidoEn,
      huellaArbol: escaneo.huellaArbol,
      huellaSuministro,
      huellaEnsayo: ensayo.huella.valor,
    },
  };
}

/** Verifica tras la admisión que ni el sello ni los archivos/esquemas fijados en `GuardiaSuministro` hayan mutado (anti-rug-pull). */
export async function verificarCandidatoPostAdmision(
  admision: ResultadoAdmisionCandidato,
  guardia: GuardiaSuministro,
  definicionActual: DefinicionFijacionCandidato,
  carpetaActual?: string,
): Promise<{
  readonly integro: boolean;
  readonly selloValido: boolean;
  readonly suministro?: ResultadoVerificacionSuministro;
  readonly motivo?: string;
}> {
  const verifSello = verificarSelloAdmision(admision);
  if (!verifSello.valido) {
    return { integro: false, selloValido: false, motivo: verifSello.motivo };
  }

  const tipoOriginal: DefinicionFijacionCandidato["tipo"] = admision.fijacion.pinSkill
    ? "skill"
    : admision.fijacion.pinServidorMcp
    ? "servidor-mcp"
    : "arbol";
  if (definicionActual.tipo !== tipoOriginal) {
    return {
      integro: false,
      selloValido: true,
      motivo: `tipo de verificación (${definicionActual.tipo}) no coincide con la fijación original (${tipoOriginal})`,
    };
  }

  if (definicionActual.tipo === "skill") {
    const res = await guardia.verificarSkill(definicionActual.skill);
    const coincideSello =
      res.huellaActual === admision.sello!.huellaSuministro &&
      res.huellaEsperada === admision.sello!.huellaSuministro;
    const integro = res.permitido && coincideSello;
    return {
      integro,
      selloValido: true,
      suministro: res,
      ...(integro
        ? {}
        : {
            motivo: !res.permitido
              ? res.mutaciones.map((m) => m.detalle).join("; ")
              : "la huella de skill verificada no coincide con admision.sello.huellaSuministro (posible re-aprobación o rug-pull)",
          }),
    };
  }
  if (definicionActual.tipo === "servidor-mcp") {
    const res = await guardia.verificarServidorMcp(definicionActual.servidorMcp);
    const coincideSello =
      res.huellaActual === admision.sello!.huellaSuministro &&
      res.huellaEsperada === admision.sello!.huellaSuministro;
    const integro = res.permitido && coincideSello;
    return {
      integro,
      selloValido: true,
      suministro: res,
      ...(integro
        ? {}
        : {
            motivo: !res.permitido
              ? res.mutaciones.map((m) => m.detalle).join("; ")
              : "la huella de servidor MCP verificada no coincide con admision.sello.huellaSuministro (posible re-aprobación o rug-pull)",
          }),
    };
  }

  const carpeta = carpetaActual ?? admision.escaneo.carpeta;
  const escaneoActual = await escanearCandidatoEcosistema(carpeta);
  const coincideArbol = escaneoActual.huellaArbol === admision.sello!.huellaArbol;
  const sinAlertas = escaneoActual.limpio && escaneoActual.alertasSeguridad.length === 0 && escaneoActual.alertasHumo.length === 0;
  const integro = coincideArbol && sinAlertas;
  return {
    integro,
    selloValido: true,
    ...(integro
      ? {}
      : {
          motivo: !coincideArbol
            ? "la huella SHA-256 del árbol mutó tras la admisión (posible rug-pull)"
            : `alertas de cuarentena detectadas tras la admisión: ${escaneoActual.alertas.map((a) => `${a.codigo}@${a.archivo}`).join(", ")}`,
        }),
  };
}
