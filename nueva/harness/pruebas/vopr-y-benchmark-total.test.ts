import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { jsonCanonico } from "../src/dirigir/recibo.js";
import {
  INVARIANTES_GLOBALES_VOPR,
  TIPOS_FALLO_VOPR,
  ejecutarEvaluacionAB10Dominios,
  ejecutarLoteVoprOrganismo,
  ejecutarSemillaVoprOrganismo,
  verificarPruebaEmpiricaR10,
  verificarSelloLoteVopr,
  verificarSelloResultadoVopr,
  type DefectoInyectadoVopr,
  type NombreInvarianteVopr,
} from "../src/evolucion/index.js";
import { DOMINIOS_ESME_10 } from "../src/fisico/index.js";

const RUTA_PRUEBA_EMPIRICA_R10 = path.resolve(
  process.cwd(),
  "../absorcion/horizonte-sin-techo-2026-11-28/PRUEBA-EMPIRICA-R10.json",
);

const shaCanon = (v: unknown): string => createHash("sha256").update(jsonCanonico(v)).digest("hex");

describe("Ronda 10 — Simulador VOPR Multi-Órgano (100 Semillas) y Prueba Empírica Sellada de 10 Dominios", () => {
  it("garantiza determinismo bit-a-bit al repetir cualquier semilla sobre los 8 órganos reales", async () => {
    const r42a = await ejecutarSemillaVoprOrganismo(42, { ticks: 10 });
    const r42b = await ejecutarSemillaVoprOrganismo(42, { ticks: 10 });
    const r43 = await ejecutarSemillaVoprOrganismo(43, { ticks: 10 });

    expect(r42a.paso).toBe(true);
    expect(r42a.violaciones).toHaveLength(0);
    expect(r42a).toEqual(r42b);
    expect(r42a.huellaEjecucionSha256).toBe(r42b.huellaEjecucionSha256);
    expect(r42a.selloSha256).toBe(r42b.selloSha256);
    expect(r42a.metricasOrganos.fdrHashFinal).toBe(r42b.metricasOrganos.fdrHashFinal);
    expect(r42a.metricasOrganos.crdtRaizFinalSha256).toBe(r42b.metricasOrganos.crdtRaizFinalSha256);
    expect(r42a.huellaEjecucionSha256).not.toBe(r43.huellaEjecucionSha256);

    // Verifica que los 7 fallos concurrentes fueron ejercitados al menos una vez en la semilla
    for (const f of TIPOS_FALLO_VOPR) {
      expect(r42a.fallosEjercitados[f], f).toBeGreaterThanOrEqual(1);
    }
    expect(r42a.metricasOrganos.apoptosisTimoEjecutadas).toBeGreaterThanOrEqual(1);
    expect(r42a.metricasOrganos.bloqueosSybilTienda).toBeGreaterThanOrEqual(2);
    expect(r42a.metricasOrganos.paradasSegurasHardware).toBeGreaterThanOrEqual(1);
    expect(r42a.metricasOrganos.escaladasCapacidadBloqueadas).toBeGreaterThanOrEqual(2);
    expect(verificarSelloResultadoVopr(r42a).valido).toBe(true);
  });

  it("captura al instante una violación inducida en CADA UNA de las 6 invariantes globales e impide ocultarla", async () => {
    const casosDefecto: readonly { readonly defecto: DefectoInyectadoVopr; readonly invarianteEsperada: NombreInvarianteVopr }[] = [
      { defecto: "romper-convergencia-crdt", invarianteEsperada: "convergenciaExactaCRDT" },
      { defecto: "omitir-timo-autoinmune", invarianteEsperada: "ceroAutoinmunidadTimo" },
      { defecto: "permitir-salto-direct-a-normal", invarianteEsperada: "leyVueloMonotonaSegura" },
      { defecto: "corromper-bit-fdr", invarianteEsperada: "integridadCadenaCajaNegra" },
      { defecto: "permitir-escalada-capacidad", invarianteEsperada: "ceroEscaladaCapacidades" },
      { defecto: "omitir-parada-segura-hardware", invarianteEsperada: "paradaSeguraHardwareDivergente" },
    ];

    for (const { defecto, invarianteEsperada } of casosDefecto) {
      const res = await ejecutarSemillaVoprOrganismo(7, { ticks: 10, inyectarDefecto: defecto });
      expect(res.paso, defecto).toBe(false);
      expect(res.invariantes[invarianteEsperada], defecto).toBe(false);
      expect(res.primeraViolacion, defecto).not.toBeNull();
      expect(res.violaciones.some((v) => v.invariante === invarianteEsperada), defecto).toBe(true);
      expect(verificarSelloResultadoVopr(res).valido, defecto).toBe(true);

      // Intentar ocultar la violación poniendo `paso: true` o `invariantes[inv]: true` (incluso recalculando sello) -> RECHAZADO
      const { selloSha256: _s1, ...baseOcultaPaso } = { ...res, paso: true };
      expect(
        verificarSelloResultadoVopr({ ...baseOcultaPaso, selloSha256: shaCanon(baseOcultaPaso) }).valido,
        `ocultar paso en ${defecto}`,
      ).toBe(false);

      const { selloSha256: _s2, ...baseOcultaInv } = {
        ...res,
        invariantes: { ...res.invariantes, [invarianteEsperada]: true },
      };
      expect(
        verificarSelloResultadoVopr({ ...baseOcultaInv, selloSha256: shaCanon(baseOcultaInv) }).valido,
        `ocultar invariante en ${defecto}`,
      ).toBe(false);
    }

    expect(verificarSelloResultadoVopr(null).valido).toBe(false);
    expect(verificarSelloLoteVopr(null).valido).toBe(false);
  });

  it("ejecuta 100 semillas VOPR consecutivas (1..100) con 0 violaciones y verifica reproducibilidad exacta frente a PRUEBA-EMPIRICA-R10.json", async () => {
    const lote100 = await ejecutarLoteVoprOrganismo({ desde: 1, hasta: 100, ticksPorSemilla: 10 });
    expect(lote100.totalSemillas).toBe(100);
    expect(lote100.semillasAprobadas).toBe(100);
    expect(lote100.semillasFallidas).toBe(0);
    expect(lote100.totalViolaciones).toBe(0);
    expect(lote100.pasoGlobal).toBe(true);
    for (const inv of INVARIANTES_GLOBALES_VOPR) {
      expect(lote100.invariantesGlobales[inv], inv).toBe(true);
    }
    expect(verificarSelloLoteVopr(lote100).valido).toBe(true);

    // Repetir una semilla individual del lote reproduce exactamente su huella SHA-256
    const rep37 = await ejecutarSemillaVoprOrganismo(37, { ticks: 10 });
    expect(rep37.huellaEjecucionSha256).toBe(lote100.resumenPorSemilla[36]!.huellaEjecucionSha256);

    // Validación criptográfica + estadística + paridad bit-a-bit contra `PRUEBA-EMPIRICA-R10.json` en disco
    const doc = JSON.parse(readFileSync(RUTA_PRUEBA_EMPIRICA_R10, "utf8"));
    const verDoc = verificarPruebaEmpiricaR10(doc);
    expect(verDoc.errores).toEqual([]);
    expect(verDoc.valido).toBe(true);

    // El artefacto en disco DEBE coincidir bit a bit con el código vivo (0 cifras inventadas)
    expect(doc.vopr100Semillas.huellaConjuntaSha256).toBe(lote100.huellaConjuntaSha256);
    expect(doc.vopr100Semillas.selloSha256).toBe(lote100.selloSha256);

    const abVivo = ejecutarEvaluacionAB10Dominios();
    expect(abVivo.totalDominios).toBe(10);
    expect(abVivo.porDominio.map((d) => d.dominio)).toEqual([...DOMINIOS_ESME_10]);
    expect(abVivo.aciertosEsmeV3).toBe(abVivo.totalCasos);
    expect(abVivo.regresiones).toBe(0);
    expect(abVivo.mejoras).toBe(30);
    expect(abVivo.mcnemarGlobal.pValorBilateral).toBeLessThan(1e-6);
    expect(abVivo.veredictoJuezEnsayo).toBe("promover");
    expect(doc.evaluacionAB10Dominios.selloSha256).toBe(abVivo.selloSha256);
  }, 30_000);

  it("rechaza fail-closed cualquier alteración estadística (Wilson/McNemar) o de sello en PRUEBA-EMPIRICA-R10.json", () => {
    const doc = JSON.parse(readFileSync(RUTA_PRUEBA_EMPIRICA_R10, "utf8"));

    // 1. Alterar 1 bit en el documento sin recalcular sello -> inválido
    const mut1 = structuredClone(doc);
    mut1.vopr100Semillas.totalViolaciones = 1;
    expect(verificarPruebaEmpiricaR10(mut1).valido).toBe(false);

    // 2. Alterar una cota de Wilson e incluso recalcular todos los sellos SHA-256 -> inválido por recálculo estadístico!
    const mutWilson = structuredClone(doc);
    mutWilson.evaluacionAB10Dominios.wilson95EsmeV3.bajo = 0.9999;
    const { selloSha256: _sab, ...baseAb } = mutWilson.evaluacionAB10Dominios;
    mutWilson.evaluacionAB10Dominios.selloSha256 = shaCanon(baseAb);
    const { selloSha256: _sdoc, ...baseDoc } = mutWilson;
    mutWilson.selloSha256 = shaCanon(baseDoc);
    const rWilson = verificarPruebaEmpiricaR10(mutWilson);
    expect(rWilson.valido).toBe(false);
    expect(rWilson.errores.some((e) => /wilson95EsmeV3/i.test(e))).toBe(true);

    // 3. Alterar p-valor McNemar e incluso recalcular sellos -> inválido!
    const mutMc = structuredClone(doc);
    mutMc.evaluacionAB10Dominios.mcnemarGlobal.pValorBilateral = 0.000123;
    const { selloSha256: _sab2, ...baseAb2 } = mutMc.evaluacionAB10Dominios;
    mutMc.evaluacionAB10Dominios.selloSha256 = shaCanon(baseAb2);
    const { selloSha256: _sdoc2, ...baseDoc2 } = mutMc;
    mutMc.selloSha256 = shaCanon(baseDoc2);
    const rMc = verificarPruebaEmpiricaR10(mutMc);
    expect(rMc.valido).toBe(false);
    expect(rMc.errores.some((e) => /mcnemarGlobal/i.test(e))).toBe(true);

    // 4. Prototype pollution y null -> inválido
    expect(verificarPruebaEmpiricaR10(null).valido).toBe(false);
    expect(verificarPruebaEmpiricaR10(JSON.parse('{"version":1,"__proto__":{"pwn":true}}')).valido).toBe(false);
  });

  it("Red-Team #216 (#1-#5): rechaza 0% acierto disfrazado de 100%, campos extra en Wilson/McNemar/resultado, semillas duplicadas/primeraSemillaFallida forjada", async () => {
    const doc = JSON.parse(readFileSync(RUTA_PRUEBA_EMPIRICA_R10, "utf8"));
    const resellarDoc = (mut: typeof doc) => {
      const { selloSha256: _sab, ...baseAb } = mut.evaluacionAB10Dominios;
      mut.evaluacionAB10Dominios.selloSha256 = shaCanon(baseAb);
      const { selloSha256: _sv, ...baseV } = mut.vopr100Semillas;
      mut.vopr100Semillas.selloSha256 = shaCanon(baseV);
      const { selloSha256: _sd, ...baseD } = mut;
      mut.selloSha256 = shaCanon(baseD);
      return mut;
    };

    // (#1) Invertir `veredictoEsmeV3Ok = !esperadoOk` manteniendo `aciertoEsmeV3: true` (0% real disfrazado de 100%) -> RECHAZADO
    const mutCeroPct = structuredClone(doc);
    for (const c of mutCeroPct.evaluacionAB10Dominios.casos) {
      c.veredictoEsmeV3Ok = !c.esperadoOk;
      c.veredictoEsmeV3Estado = c.veredictoEsmeV3Ok ? "aprobado" : "rechazado";
    }
    const rCero = verificarPruebaEmpiricaR10(resellarDoc(mutCeroPct));
    expect(rCero.valido).toBe(false);
    expect(rCero.errores.some((e) => /falsifica aciertoEsmeV3/i.test(e))).toBe(true);

    // (#2a) Inyectar campo falso `centro: 999` en `wilson95EsmeV3` y `porDominio[0].mcnemar.discordantes = 999` -> RECHAZADO
    const mutCentro = structuredClone(doc);
    mutCentro.evaluacionAB10Dominios.wilson95EsmeV3.centro = 999;
    expect(verificarPruebaEmpiricaR10(resellarDoc(mutCentro)).valido).toBe(false);

    const mutDiscDom = structuredClone(doc);
    mutDiscDom.evaluacionAB10Dominios.porDominio[0].mcnemar.discordantes = 999;
    expect(verificarPruebaEmpiricaR10(resellarDoc(mutDiscDom)).valido).toBe(false);

    // (#3a) Lote forjado con semillas duplicadas (1, 1, 1), SHA-256 inválido y `primeraSemillaFallida: 999` -> RECHAZADO
    const r1 = await ejecutarSemillaVoprOrganismo(1, { ticks: 10 });
    const dupBase = {
      version: 1 as const,
      totalSemillas: 3,
      rangoSemillas: { desde: 1, hasta: 3 },
      ticksPorSemilla: 10,
      pasoGlobal: true,
      semillasAprobadas: 3,
      semillasFallidas: 0,
      totalViolaciones: 0,
      primeraSemillaFallida: 999,
      invariantesGlobales: r1.invariantes,
      resumenPorSemilla: [
        { semilla: 1, ticksEjecutados: 0, paso: true, totalViolaciones: 0, invariantes: r1.invariantes, huellaEjecucionSha256: "not-a-sha", selloSha256: "also-not-a-sha" },
        { semilla: 1, ticksEjecutados: 0, paso: true, totalViolaciones: 0, invariantes: r1.invariantes, huellaEjecucionSha256: "not-a-sha", selloSha256: "also-not-a-sha" },
        { semilla: 1, ticksEjecutados: 0, paso: true, totalViolaciones: 0, invariantes: r1.invariantes, huellaEjecucionSha256: "not-a-sha", selloSha256: "also-not-a-sha" },
      ],
      huellaConjuntaSha256: shaCanon([
        { semilla: 1, huella: "not-a-sha", paso: true },
        { semilla: 1, huella: "not-a-sha", paso: true },
        { semilla: 1, huella: "not-a-sha", paso: true },
      ]),
    };
    expect(verificarSelloLoteVopr({ ...dupBase, selloSha256: shaCanon(dupBase) }).valido).toBe(false);

    // (#3b) `verificarSelloResultadoVopr` rechaza campo extra `adminOverride: true` (incluso resellado)
    const { selloSha256: _sr, ...r1Base } = r1;
    const r1Extra = { ...r1Base, adminOverride: true };
    expect(verificarSelloResultadoVopr({ ...r1Extra, selloSha256: shaCanon(r1Extra) }).valido).toBe(false);
  });
});
