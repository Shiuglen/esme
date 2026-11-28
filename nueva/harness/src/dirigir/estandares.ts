// Exportación del recibo a estándares abiertos de la industria:
//  - SARIF 2.1.0 (OASIS): lo leen GitHub Code Scanning, VS Code y cualquier herramienta de CI.
//  - in-toto Statement v1 (https://in-toto.io/Statement/v1): atestación portable que liga el sha256 del diff con el reparto de IA,
//    la fuerza fuera de muestra y el veredicto de Esme.
import type { ReciboDirigir } from "./recibo.js";
import { esSinDato } from "./tipos.js";

export type SarifLocation = {
  readonly physicalLocation: {
    readonly artifactLocation: { readonly uri: string };
    readonly region: { readonly startLine: number; readonly startColumn?: number };
  };
};

export type SarifResult = {
  readonly ruleId: string;
  readonly level: "error" | "warning" | "note";
  readonly message: { readonly text: string };
  readonly locations: readonly SarifLocation[];
  readonly properties?: Readonly<Record<string, unknown>>;
};

export type SarifLog = {
  readonly $schema: "https://json.schemastore.org/sarif-2.1.0.json";
  readonly version: "2.1.0";
  readonly runs: readonly [
    {
      readonly tool: {
        readonly driver: {
          readonly name: string;
          readonly version: string;
          readonly informationUri: string;
          readonly rules: readonly {
            readonly id: string;
            readonly name: string;
            readonly shortDescription: { readonly text: string };
          }[];
        };
      };
      readonly results: readonly SarifResult[];
      readonly properties: Readonly<Record<string, unknown>>;
    },
  ];
};

const REGLAS_SARIF = [
  { id: "esme/lector/objecion", name: "ObjecionLectorIndependiente", shortDescription: { text: "Objeción planteada por un modelo revisor independiente." } },
  { id: "esme/fuerza/rotura-viva-fuera-de-muestra", name: "RoturaVivaFueraDeMuestra", shortDescription: { text: "Mutante reservado (fuera de muestra) que ninguna prueba atrapó." } },
  { id: "esme/guardas/violacion", name: "ViolacionGuardaRefuerzo", shortDescription: { text: "Intento rechazado por las guardas deterministas de Esme." } },
] as const;

/** Convierte un recibo sellado de Esme en un documento SARIF 2.1.0 válido. */
export function reciboASarif(recibo: ReciboDirigir): SarifLog {
  const results: SarifResult[] = [];

  for (const o of recibo.lector.objeciones) {
    results.push({
      ruleId: "esme/lector/objecion",
      level: o.estado === "sin-contestar" ? "error" : "note",
      message: { text: o.respuestaAutora ? `[${o.id}] ${o.texto} — Respuesta de la autora: ${o.respuestaAutora}` : `[${o.id}] ${o.texto}` },
      locations: [{ physicalLocation: { artifactLocation: { uri: o.archivo }, region: { startLine: Math.max(1, o.linea) } } }],
      properties: { id: o.id, ronda: o.ronda, estado: o.estado, lector: recibo.lector.modelo, casaLector: recibo.lector.casa, mismaCasa: recibo.lector.mismaCasa },
    });
  }

  const f = recibo.comprobacion.fuerza;
  if (!esSinDato(f) && !esSinDato(f.fueraDeMuestra)) {
    for (const v of f.fueraDeMuestra.vivas) {
      const r = v.rotura;
      results.push({
        ruleId: "esme/fuerza/rotura-viva-fuera-de-muestra",
        level: "warning",
        message: { text: `Mutante fuera de muestra vivo (${r.operador}): «${r.antes.trim()}» → «${r.despues.trim() || "(borrada)"}»` },
        locations: [{ physicalLocation: { artifactLocation: { uri: r.archivo }, region: { startLine: Math.max(1, r.linea), startColumn: Math.max(1, r.columna) } } }],
        properties: { roturaId: r.id, operador: r.operador, conjunto: "reservada" },
      });
    }
  }

  for (const g of recibo.comprobacion.guardas) {
    for (const v of g.violaciones) {
      results.push({
        ruleId: "esme/guardas/violacion",
        level: "warning",
        message: { text: `Guarda «${v.tipo}» (intento ${g.intento}): ${v.detalle}` },
        locations: [{ physicalLocation: { artifactLocation: { uri: v.ruta }, region: { startLine: 1 } } }],
        properties: { intento: g.intento, tipo: v.tipo },
      });
    }
  }

  return {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "Esme Dirigir",
            version: recibo.rastro.motor,
            informationUri: "https://github.com/Shiuglen/esme",
            rules: [...REGLAS_SARIF],
          },
        },
        results,
        properties: {
          reciboId: recibo.id,
          reciboSha256: recibo.huella.valor,
          diffSha256: recibo.cambio.huellaDiff,
          veredicto: recibo.veredicto.nivel,
          veredictoTitulo: recibo.veredicto.titulo,
          iaElegida: recibo.reparto.elegida,
        },
      },
    ],
  };
}

export type InTotoStatementV1 = {
  readonly _type: "https://in-toto.io/Statement/v1";
  readonly subject: readonly [{ readonly name: string; readonly digest: { readonly sha256: string } }];
  readonly predicateType: "https://esme.dev/attestations/dirigir/v2";
  readonly predicate: {
    readonly reciboId: string;
    readonly creado: string;
    readonly reciboSha256: string;
    readonly objetivo: { readonly texto: string; readonly clase: string; readonly archivos: readonly string[]; readonly liston: number };
    readonly reparto: { readonly elegida: string | null; readonly motivo: string; readonly descartadas: readonly { readonly id: string; readonly porque: string }[]; readonly subidas: readonly { readonly de: string; readonly a: string; readonly porque: string }[] };
    readonly verificacion: {
      readonly pruebas: { readonly veredicto: string; readonly resumen: string; readonly excluidas: readonly string[] };
      readonly fuerzaFueraDeMuestra: { readonly archivos: readonly { readonly archivo: string; readonly atrapadas: number; readonly juzgadas: number; readonly porcentaje: number | null }[]; readonly veredicto: string } | { readonly sinDato: true; readonly motivo: string };
      readonly lector: { readonly ejecutado: boolean; readonly modelo: string | null; readonly casa: string | null; readonly mismaCasa: boolean | null; readonly objecionesSinContestar: number };
      readonly carpetaIntacta: boolean | null;
    };
    readonly veredicto: { readonly nivel: string; readonly titulo: string; readonly margen: string };
    readonly totales: { readonly duracionMs: number; readonly costePagadoUSD: unknown; readonly costeListaUSD: unknown };
  };
};

/** Convierte un recibo sellado de Esme en una atestación in-toto Statement v1 estándar. */
export function reciboAInToto(recibo: ReciboDirigir): InTotoStatementV1 {
  const f = recibo.comprobacion.fuerza;
  const fuerzaFuera =
    esSinDato(f)
      ? { sinDato: true as const, motivo: f.motivo }
      : esSinDato(f.fueraDeMuestra)
        ? { sinDato: true as const, motivo: f.fueraDeMuestra.motivo }
        : {
            archivos: f.fueraDeMuestra.despues.archivos.map((a) => ({ archivo: a.archivo, atrapadas: a.atrapadas, juzgadas: a.juzgadas, porcentaje: a.porcentaje })),
            veredicto: f.fueraDeMuestra.despues.veredicto.global,
          };

  return {
    _type: "https://in-toto.io/Statement/v1",
    subject: [{ name: recibo.cambio.rutaDiff, digest: { sha256: recibo.cambio.huellaDiff } }],
    predicateType: "https://esme.dev/attestations/dirigir/v2",
    predicate: {
      reciboId: recibo.id,
      creado: recibo.creado,
      reciboSha256: recibo.huella.valor,
      objetivo: { texto: recibo.objetivo.texto, clase: recibo.objetivo.clase, archivos: [...recibo.objetivo.archivos], liston: recibo.objetivo.liston },
      reparto: {
        elegida: recibo.reparto.elegida,
        motivo: recibo.reparto.motivo,
        descartadas: recibo.reparto.descartadas.map((d) => ({ id: d.id, porque: d.porque })),
        subidas: recibo.reparto.subidas.map((s) => ({ de: s.de, a: s.a, porque: s.porque })),
      },
      verificacion: {
        pruebas: { veredicto: recibo.comprobacion.pruebas.veredicto, resumen: recibo.comprobacion.pruebas.resumen, excluidas: [...recibo.comprobacion.pruebas.excluidas] },
        fuerzaFueraDeMuestra: fuerzaFuera,
        lector: {
          ejecutado: recibo.lector.ejecutado,
          modelo: recibo.lector.modelo,
          casa: recibo.lector.casa,
          mismaCasa: recibo.lector.mismaCasa,
          objecionesSinContestar: recibo.lector.objeciones.filter((x) => x.estado === "sin-contestar").length,
        },
        carpetaIntacta: recibo.comprobacion.integridad.carpetaIntacta,
      },
      veredicto: { nivel: recibo.veredicto.nivel, titulo: recibo.veredicto.titulo, margen: recibo.veredicto.margen },
      totales: { duracionMs: recibo.totales.duracionMs, costePagadoUSD: recibo.totales.costePagadoUSD, costeListaUSD: recibo.totales.costeListaUSD },
    },
  };
}
