// Matriz de Brechas de Esme:
// Cruza candidatos escaneados (`escaner-ecosistema.ts`) contra el inventario real de capacidades de Esme
// y recibos históricos (`ReciboDirigir`) con puntos débiles medidos; puntúa y clasifica cada hallazgo en:
// `absorber-estandar` | `absorber-invariante` | `rechazar-seguridad` | `rechazar-licencia` | `rechazar-humo` | `ya-superado`,
// con justificación verificable, huella SHA-256 determinista y sin inventar cifras.
import { createHash } from "node:crypto";
import { jsonCanonico, type ReciboDirigir } from "../dirigir/recibo.js";
import type { ResultadoEscaneoEcosistema } from "./escaner-ecosistema.js";

export type AreaCapacidadEsme =
  | "aislamiento-sandbox"
  | "verificacion-pruebas"
  | "mutacion-fuerza"
  | "lector-independiente"
  | "memoria-gobernanza"
  | "enrutamiento-coste"
  | "supply-chain-mcp"
  | "puntos-git-rollback"
  | "interfaz-a2ui"
  | "ejecucion-remota"
  | "oraculo-sin-tests"
  | "flota-multi-ia"
  | "ecosistema-interoperabilidad"
  | "otra";

export type NivelMadurezCapacidad = "ausente" | "parcial" | "completa";

export type CapacidadEsme = {
  readonly area: AreaCapacidadEsme;
  readonly madurez: NivelMadurezCapacidad;
  readonly modulos: readonly string[];
  readonly resumen: string;
};

/** Inventario base real de capacidades ya verificadas en Esme (Rondas 1–3). */
export const CAPACIDADES_ESME_ACTUALES: readonly CapacidadEsme[] = [
  {
    area: "aislamiento-sandbox",
    madurez: "completa",
    modulos: ["src/aislamiento/bwrap.ts", "src/aislamiento/canarios.ts"],
    resumen: "Aislamiento bwrap sin red con auditoría matemática por canarios (0 fugas).",
  },
  {
    area: "verificacion-pruebas",
    madurez: "completa",
    modulos: ["src/verificacion/guardian-inmutable.ts", "src/dirigir/guardas.ts"],
    resumen: "Guardián inmutable de configuración/pruebas base con sello HMAC-SHA256.",
  },
  {
    area: "mutacion-fuerza",
    madurez: "completa",
    modulos: ["src/fuerza/medir.ts", "src/fuerza/cache.ts", "src/ensayo/huella-hushrun.ts"],
    resumen: "Pruebas de mutación dentro y fuera de muestra con caché incremental y clave por ámbito.",
  },
  {
    area: "lector-independiente",
    madurez: "parcial",
    modulos: ["src/dirigir/lector.ts", "src/dirigir/citas.ts"],
    resumen: "Lector con verificación de citas; requiere mayor diversidad de casas disponibles sin cuota.",
  },
  {
    area: "memoria-gobernanza",
    madurez: "completa",
    modulos: ["daimon/gobernanza_rutas.py", "src/memoria/gobernanza-y-callejones.ts"],
    resumen: "Memoria en dos capas gobernada por rutas + registro de callejones sin salida.",
  },
  {
    area: "enrutamiento-coste",
    madurez: "parcial",
    modulos: ["src/memoria/enrutador-empirico.ts", "src/ensayo/economizador.ts"],
    resumen: "Enrutador Wilson y economizador en verde; el gasto de caché sigue sensible a tareas largas.",
  },
  {
    area: "supply-chain-mcp",
    madurez: "completa",
    modulos: ["src/remoto/guardia-suministro.ts"],
    resumen: "Fijación SHA-256 de servidores MCP, JSON Schemas y SKILL.md contra rug-pull.",
  },
  {
    area: "puntos-git-rollback",
    madurez: "completa",
    modulos: ["src/ensayo/puntos-git.ts"],
    resumen: "Checkpoints instantáneos sin copia en refs/esme/puntos/ con GIT_INDEX_FILE efímero.",
  },
  {
    area: "interfaz-a2ui",
    madurez: "completa",
    modulos: ["src/ensayo/catalogo-a2ui.ts", "src/ensayo/visor-a2ui.ts"],
    resumen: "Catálogo cerrado TypeBox de 7 componentes + visor de cabina 0 % CPU en reposo.",
  },
  {
    area: "ejecucion-remota",
    madurez: "completa",
    modulos: ["src/remoto/transporte-ssh.ts", "src/remoto/pool-nodos.ts"],
    resumen: "Transporte SSH endurecido solo llave y pool multi-nodo con work-stealing y circuit-breaker.",
  },
  {
    area: "oraculo-sin-tests",
    madurez: "completa",
    modulos: ["src/remoto/oraculo-diferencial.ts"],
    resumen: "Oráculo diferencial de equivalencia en jaula aislada para proyectos sin tests.",
  },
  {
    area: "flota-multi-ia",
    madurez: "ausente",
    modulos: [],
    resumen: "Orquestación de flota paralela con DAG de subtareas y fusión determinista pendiente.",
  },
  {
    area: "ecosistema-interoperabilidad",
    madurez: "ausente",
    modulos: [],
    resumen: "Servidor MCP estándar de Esme, A2A Agent Card y plantillas firmadas Ed25519 pendientes.",
  },
];

export type ClasificacionBrecha =
  | "absorber-estandar"
  | "absorber-invariante"
  | "rechazar-seguridad"
  | "rechazar-licencia"
  | "rechazar-humo"
  | "ya-superado";

export type ModoAbsorcionSolicitado = "auto" | "estandar" | "codigo" | "invariante";

export type CandidatoMatrizBrechas = {
  readonly id: string;
  readonly nombre?: string;
  readonly areasObjetivo: readonly AreaCapacidadEsme[];
  readonly escaneo: ResultadoEscaneoEcosistema;
  /** Si el candidato implementa un estándar abierto interoperable (MCP, SARIF, in-toto, A2A, A2UI, Agent Skills). */
  readonly esEstandarAbierto?: boolean;
  /** Modo de absorción deseado (por defecto `"auto"`). */
  readonly modoDeseado?: ModoAbsorcionSolicitado;
  /** Nota breve verificable de qué práctica concreta aporta. */
  readonly practica?: string;
};

export type DebilidadDetectadaRecibos = {
  readonly area: AreaCapacidadEsme;
  readonly recibosAfectados: readonly string[];
  readonly conteo: number;
  readonly detalle: string;
};

export type EntradaMatrizBrechas = {
  readonly id: string;
  readonly nombre: string;
  readonly clasificacion: ClasificacionBrecha;
  readonly puntuacion: number;
  readonly desglosePuntuacion: {
    readonly cierraBrechaCapacidades: number;
    readonly respaldadoPorRecibos: number;
    readonly evidenciaEstructural: number;
    readonly compatibilidadLicencia: number;
  };
  readonly areasObjetivo: readonly AreaCapacidadEsme[];
  readonly recibosRelacionados: readonly string[];
  readonly licencia: {
    readonly identificador: string;
    readonly frontera: ResultadoEscaneoEcosistema["licencia"]["frontera"];
    readonly categoria: ResultadoEscaneoEcosistema["licencia"]["categoria"];
  };
  readonly alertasSeguridad: number;
  readonly alertasHumo: number;
  readonly justificacion: readonly string[];
};

export type MatrizBrechasEsme = {
  readonly version: 1;
  readonly totalCandidatos: number;
  readonly totalRecibosAnalizados: number;
  readonly debilidadesEnRecibos: readonly DebilidadDetectadaRecibos[];
  readonly conteoPorClasificacion: Readonly<Record<ClasificacionBrecha, number>>;
  readonly entradas: readonly EntradaMatrizBrechas[];
  readonly huella: { readonly algoritmo: "sha256"; readonly valor: string };
};

const cmpUtf16 = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function esSinDato(x: unknown): x is { readonly sinDato: true; readonly motivo: string } {
  return typeof x === "object" && x !== null && "sinDato" in x && (x as { sinDato?: unknown }).sinDato === true;
}

/** Extrae debilidades reales observables a partir de recibos históricos `ReciboDirigir` (cero cifras inventadas). */
export function detectarDebilidadesDesdeRecibos(recibos: readonly ReciboDirigir[]): readonly DebilidadDetectadaRecibos[] {
  const porArea = new Map<AreaCapacidadEsme, { ids: Set<string>; notas: Set<string> }>();
  const marcar = (area: AreaCapacidadEsme, reciboId: string, nota: string) => {
    let acc = porArea.get(area);
    if (!acc) {
      acc = { ids: new Set<string>(), notas: new Set<string>() };
      porArea.set(area, acc);
    }
    acc.ids.add(reciboId);
    acc.notas.add(nota);
  };

  for (const r of recibos) {
    if (r.comprobacion.pruebas.veredicto !== "comprobado") {
      marcar("verificacion-pruebas", r.id, `pruebas=${r.comprobacion.pruebas.veredicto}`);
    }
    if (r.comprobacion.guardas.some((g) => !g.ok)) {
      marcar("verificacion-pruebas", r.id, "violación de guardas en intento");
    }
    if (r.comprobacion.integridad.carpetaIntacta === false) {
      marcar("aislamiento-sandbox", r.id, "carpeta original alterada");
    }

    const fuerza = r.comprobacion.fuerza;
    if (!esSinDato(fuerza)) {
      if (fuerza.mediciones.some((m) => !m.aislamiento.aislado)) {
        marcar("aislamiento-sandbox", r.id, "medición ejecutada sin aislamiento");
      }
      if (!esSinDato(fuerza.fueraDeMuestra)) {
        if (fuerza.fueraDeMuestra.despues.veredicto.global !== "llega") {
          marcar("mutacion-fuerza", r.id, `fuerza fuera de muestra=${fuerza.fueraDeMuestra.despues.veredicto.global}`);
        }
      } else {
        marcar("mutacion-fuerza", r.id, "fuera de muestra sin medir");
      }
    } else {
      marcar("mutacion-fuerza", r.id, "fuerza sin medir");
    }

    if (!r.lector.ejecutado || r.lector.mismaCasa === true || r.lector.objeciones.some((o) => o.estado === "sin-contestar")) {
      marcar("lector-independiente", r.id, r.lector.mismaCasa === true ? "lector de la misma casa" : "lector incompleto u objeciones abiertas");
    }

    if (r.intentos.some((it) => it.acabo !== "ok")) {
      marcar("enrutamiento-coste", r.id, "intento rechazado/fallido en escalera");
    }
    if (!esSinDato(r.totales.fichas) && r.totales.fichas.cacheLeida >= 100_000) {
      marcar("enrutamiento-coste", r.id, "alto volumen de caché releída (>=100k fichas)");
    }
  }

  const res: DebilidadDetectadaRecibos[] = [];
  for (const [area, acc] of [...porArea.entries()].sort((a, b) => cmpUtf16(a[0], b[0]))) {
    const ids = [...acc.ids].sort(cmpUtf16);
    res.push({
      area,
      recibosAfectados: ids,
      conteo: ids.length,
      detalle: [...acc.notas].sort(cmpUtf16).join("; "),
    });
  }
  return res;
}

const PRIORIDAD_CLASIFICACION: Readonly<Record<ClasificacionBrecha, number>> = {
  "absorber-estandar": 0,
  "absorber-invariante": 1,
  "ya-superado": 2,
  "rechazar-licencia": 3,
  "rechazar-humo": 4,
  "rechazar-seguridad": 5,
};

/**
 * Construye la Matriz de Brechas determinista cruzando candidatos escaneados contra las capacidades actuales
 * de Esme y las debilidades reales observadas en recibos históricos.
 */
export function construirMatrizBrechas(
  candidatos: readonly CandidatoMatrizBrechas[],
  opciones: {
    readonly capacidadesActuales?: readonly CapacidadEsme[];
    readonly recibosHistoricos?: readonly ReciboDirigir[];
  } = {},
): MatrizBrechasEsme {
  const capacidades = opciones.capacidadesActuales ?? CAPACIDADES_ESME_ACTUALES;
  const recibos = opciones.recibosHistoricos ?? [];

  const mapaCap = new Map<AreaCapacidadEsme, CapacidadEsme>();
  for (const c of capacidades) mapaCap.set(c.area, c);

  const debilidades = detectarDebilidadesDesdeRecibos(recibos);
  const mapaDeb = new Map<AreaCapacidadEsme, DebilidadDetectadaRecibos>();
  for (const d of debilidades) mapaDeb.set(d.area, d);

  const vistos = new Set<string>();
  const entradas: EntradaMatrizBrechas[] = [];

  for (const cand of candidatos) {
    if (!cand.id.trim()) throw new Error("cada candidato de la matriz debe tener un id no vacío");
    if (vistos.has(cand.id)) throw new Error(`candidato duplicado en matriz de brechas: ${cand.id}`);
    vistos.add(cand.id);

    const areas = [...new Set(cand.areasObjetivo)].sort(cmpUtf16);
    if (areas.length === 0) {
      throw new Error(`candidato ${cand.id} debe declarar al menos un área objetivo en areasObjetivo`);
    }
    const nombre = cand.nombre?.trim() || cand.escaneo.nombreDetectado;
    const modo = cand.modoDeseado ?? "auto";
    const lic = cand.escaneo.licencia;
    const justificacion: string[] = [];

    // Recibos reales que muestran debilidades en alguna de las áreas que ataca este candidato.
    const idsRecibosSet = new Set<string>();
    for (const area of areas) {
      const deb = mapaDeb.get(area);
      if (deb) for (const rid of deb.recibosAfectados) idsRecibosSet.add(rid);
    }
    const recibosRelacionados = [...idsRecibosSet].sort(cmpUtf16);

    // Evaluar cobertura actual de las áreas objetivo en Esme.
    let hayAusente = false;
    let hayParcial = false;
    for (const area of areas) {
      const cap = mapaCap.get(area);
      if (!cap || cap.madurez === "ausente") hayAusente = true;
      else if (cap.madurez === "parcial") hayParcial = true;
    }
    const todasCompletasSinFalloRecibo = areas.length > 0 && !hayAusente && !hayParcial && recibosRelacionados.length === 0;

    // Decisión fail-closed en orden estricto de prioridad.
    let clasificacion: ClasificacionBrecha;
    if (cand.escaneo.alertasSeguridad.length > 0) {
      clasificacion = "rechazar-seguridad";
      justificacion.push(
        `Bloqueado por ${cand.escaneo.alertasSeguridad.length} alerta(s) de seguridad: ${cand.escaneo.alertasSeguridad.slice(0, 3).map((a) => `${a.codigo} (${a.archivo})`).join("; ")}.`,
      );
    } else if (cand.escaneo.alertasHumo.length > 0) {
      clasificacion = "rechazar-humo";
      justificacion.push(
        `Descartado por humo (${cand.escaneo.alertasHumo[0]!.detalle}).`,
      );
    } else if (
      lic.frontera === "solo-invariante-o-rechazar" &&
      (modo === "codigo" || modo === "estandar" || lic.categoria === "propietaria" || lic.categoria === "ausente" || lic.categoria === "desconocida" || lic.conflictoFuentes)
    ) {
      clasificacion = "rechazar-licencia";
      justificacion.push(
        `Licencia incompatible (${lic.identificador}, categoría ${lic.categoria}): ${lic.detalle}`,
      );
    } else if (todasCompletasSinFalloRecibo) {
      clasificacion = "ya-superado";
      const modulosExistentes = areas.flatMap((a) => mapaCap.get(a)?.modulos ?? []);
      justificacion.push(
        `Capacidades objetivo (${areas.join(", ")}) ya cubiertas en madurez completa por Esme (${[...new Set(modulosExistentes)].join(", ") || "núcleo actual"}) y sin debilidades abiertas en recibos.`,
      );
    } else if (lic.frontera === "solo-invariante-o-rechazar") {
      // Copyleft/restringida abierta: solo se admite en modo `"invariante"` (reimplementación limpia); en `"auto"` se rechaza por licencia.
      if (modo === "invariante") {
        clasificacion = "absorber-invariante";
        justificacion.push(
          `Licencia ${lic.identificador} (${lic.categoria}): prohibido copiar código; absorber únicamente la invariante mediante reimplementación limpia.`,
        );
      } else {
        clasificacion = "rechazar-licencia";
        justificacion.push(
          `Licencia ${lic.identificador} (${lic.categoria}) fuera de la lista permisiva absorbible (solicita explícitamente modoDeseado="invariante" si solo se requiere sala limpia).`,
        );
      }
    } else {
      // Licencia permisiva absorbible y cierra una brecha real.
      const esEstandar = cand.esEstandarAbierto === true || modo === "estandar" || (
        modo === "auto" && (cand.escaneo.mapa.herramientasMcp.length > 0 || cand.escaneo.mapa.tieneSkillMd)
      );
      clasificacion = esEstandar ? "absorber-estandar" : "absorber-invariante";
      justificacion.push(
        `Licencia permisiva (${lic.identificador}), 0 alertas de seguridad/humo y ${hayAusente ? "cubre área ausente en Esme" : hayParcial ? "refuerza área parcial en Esme" : "ataca debilidad observada en recibos reales"}.`,
      );
    }

    if (recibosRelacionados.length > 0) {
      justificacion.push(`Respaldado por ${recibosRelacionados.length} recibo(s) histórico(s) con debilidad en las áreas objetivo: ${recibosRelacionados.slice(0, 5).join(", ")}.`);
    }
    if (cand.practica) {
      justificacion.push(`Práctica evaluada: ${cand.practica}`);
    }

    // Puntuación determinista y verificable (0..100), cero cifras inventadas.
    const esRechazado = clasificacion.startsWith("rechazar-") || clasificacion === "ya-superado";
    const cierraBrechaCapacidades = esRechazado ? 0 : (hayAusente ? 40 : hayParcial ? 25 : 10);
    const respaldadoPorRecibos = esRechazado ? 0 : Math.min(30, recibosRelacionados.length * 10);
    const evidenciaEstructural = esRechazado
      ? 0
      : Math.min(
          20,
          (cand.escaneo.mapa.archivosCodigo > 0 ? 8 : cand.escaneo.mapa.tieneSkillMd ? 6 : 0) +
          (cand.escaneo.mapa.archivosPruebas > 0 ? 6 : 0) +
          (cand.escaneo.mapa.esquemas.length > 0 || cand.escaneo.mapa.herramientasMcp.length > 0 ? 6 : 0),
        );
    const compatibilidadLicencia = esRechazado ? 0 : (lic.frontera === "codigo-absorbible" ? 10 : 4);
    const puntuacion = cierraBrechaCapacidades + respaldadoPorRecibos + evidenciaEstructural + compatibilidadLicencia;

    entradas.push({
      id: cand.id,
      nombre,
      clasificacion,
      puntuacion,
      desglosePuntuacion: {
        cierraBrechaCapacidades,
        respaldadoPorRecibos,
        evidenciaEstructural,
        compatibilidadLicencia,
      },
      areasObjetivo: areas,
      recibosRelacionados,
      licencia: {
        identificador: lic.identificador,
        frontera: lic.frontera,
        categoria: lic.categoria,
      },
      alertasSeguridad: cand.escaneo.alertasSeguridad.length,
      alertasHumo: cand.escaneo.alertasHumo.length,
      justificacion,
    });
  }

  entradas.sort(
    (a, b) =>
      PRIORIDAD_CLASIFICACION[a.clasificacion] - PRIORIDAD_CLASIFICACION[b.clasificacion] ||
      b.puntuacion - a.puntuacion ||
      cmpUtf16(a.id, b.id),
  );

  const conteo: Record<ClasificacionBrecha, number> = {
    "absorber-estandar": 0,
    "absorber-invariante": 0,
    "rechazar-seguridad": 0,
    "rechazar-licencia": 0,
    "rechazar-humo": 0,
    "ya-superado": 0,
  };
  for (const e of entradas) conteo[e.clasificacion]++;

  const cuerpo = {
    version: 1 as const,
    totalCandidatos: entradas.length,
    totalRecibosAnalizados: recibos.length,
    debilidadesEnRecibos: debilidades,
    conteoPorClasificacion: conteo,
    entradas,
  };
  const valor = createHash("sha256").update(jsonCanonico(cuerpo)).digest("hex");

  return {
    ...cuerpo,
    huella: { algoritmo: "sha256", valor },
  };
}
