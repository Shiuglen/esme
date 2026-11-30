export interface EspecificacionSubagenteAudit {
  readonly id: string;
  readonly rol: string;
  readonly esVerificadorIndependiente?: boolean;
  readonly ambitoArchivos: readonly string[];
  readonly dependeDe?: readonly string[];
  readonly cantidadHerramientas: number;
  readonly tokensPromedioPorLlamada: number;
  readonly requiereContextoPrincipal?: boolean;
}

export interface EspecificacionSkillAudit {
  readonly id: string;
  readonly tokensDescripcion: number;
  readonly usosUltimos30Dias: number;
  readonly solapaCon?: string;
}

export type AccionFolding = "mantener-subagente" | "plegar-en-principal" | "convertir-en-fork" | "fusionar-par-acoplado";

export interface VeredictoSubagenteFolding {
  readonly id: string;
  readonly rol: string;
  readonly accion: AccionFolding;
  readonly ahorroTokensEstimado: number;
  readonly ahorroLatenciaPct: number;
  readonly motivo: string;
}

export interface InformeAuditoriaFolding {
  readonly ok: true;
  readonly fecha: string;
  readonly veredictosAgentes: readonly VeredictoSubagenteFolding[];
  readonly skillsParaPodar: readonly { readonly id: string; readonly tokensLiberados: number; readonly motivo: string }[];
  readonly ahorroTokensTotalPorTurno: number;
  readonly reduccionLatenciaGlobalPct: number;
  readonly resumen: string;
}

/**
 * Auditor empírico de arquitecturas multi-agente ("When to Fold Subagents" + Skill Doctor).
 * Aplica los 3 criterios reales donde un subagente justifica su coste (aislamiento de ruido,
 * paralelismo por contexto disjunto, separación por conflicto de herramientas + excepción Verificador)
 * y detecta pares fuertemente acoplados, sobrecoste de relectura (fork) y skills muertas.
 */
export function auditarFoldingAgentesYSkills(entrada: {
  readonly subagentes: readonly EspecificacionSubagenteAudit[];
  readonly skills: readonly EspecificacionSkillAudit[];
}): InformeAuditoriaFolding {
  const veredictosAgentes: VeredictoSubagenteFolding[] = [];
  const porId = new Map(entrada.subagentes.map((s) => [s.id, s]));

  const solapanAmbitos = (a: readonly string[], b: readonly string[]): boolean => {
    for (const ra of a) {
      for (const rb of b) {
        if (ra === rb || ra.startsWith(rb) || rb.startsWith(ra)) return true;
      }
    }
    return false;
  };

  for (const ag of entrada.subagentes) {
    if (ag.esVerificadorIndependiente) {
      veredictosAgentes.push({
        id: ag.id,
        rol: ag.rol,
        accion: "mantener-subagente",
        ahorroTokensEstimado: 0,
        ahorroLatenciaPct: 0,
        motivo: "Verificador independiente (casa/ojos frescos): excepción obligatoria para evitar auto-aprobación.",
      });
      continue;
    }

    // 1. Detectar par fuertemente acoplado (depende secuencialmente de otro y toca el mismo ámbito)
    const parAcoplado = (ag.dependeDe ?? []).find((depId) => {
      const otro = porId.get(depId);
      return otro && !otro.esVerificadorIndependiente && solapanAmbitos(ag.ambitoArchivos, otro.ambitoArchivos);
    });
    if (parAcoplado) {
      veredictosAgentes.push({
        id: ag.id,
        rol: ag.rol,
        accion: "fusionar-par-acoplado",
        ahorroTokensEstimado: Math.round(ag.tokensPromedioPorLlamada * 0.65),
        ahorroLatenciaPct: 45,
        motivo: `Par acoplado con "${parAcoplado}" sobre el mismo ámbito: provoca teléfono roto y relectura doble.`,
      });
      continue;
    }

    // 2. Si necesita el contexto ya leído del principal, usar fork en vez de subagente fresco
    if (ag.requiereContextoPrincipal) {
      veredictosAgentes.push({
        id: ag.id,
        rol: ag.rol,
        accion: "convertir-en-fork",
        ahorroTokensEstimado: Math.round(ag.tokensPromedioPorLlamada * 0.55),
        ahorroLatenciaPct: 30,
        motivo: "Requiere contexto ya leído por el agente principal: un fork reutiliza caché y evita re-leer archivos.",
      });
      continue;
    }

    // 3. Evaluar si cumple paralelismo disjunto o separación por sobrecarga de herramientas
    const comparteAmbitoConOtro = entrada.subagentes.some(
      (o) => o.id !== ag.id && !o.esVerificadorIndependiente && solapanAmbitos(ag.ambitoArchivos, o.ambitoArchivos),
    );
    const aisladoDisjunto = ag.ambitoArchivos.length > 0 && !comparteAmbitoConOtro;
    const separaHerramientas = ag.cantidadHerramientas >= 6;

    if (aisladoDisjunto || separaHerramientas) {
      veredictosAgentes.push({
        id: ag.id,
        rol: ag.rol,
        accion: "mantener-subagente",
        ahorroTokensEstimado: 0,
        ahorroLatenciaPct: 0,
        motivo: aisladoDisjunto
          ? "Ámbito de archivos disjunto: apto para ejecución paralela real sin colisiones ni teléfono roto."
          : "Aísla un bloque especializado de herramientas para evitar confusión en el agente principal.",
      });
    } else {
      veredictosAgentes.push({
        id: ag.id,
        rol: ag.rol,
        accion: "plegar-en-principal",
        ahorroTokensEstimado: Math.round(ag.tokensPromedioPorLlamada * 0.72),
        ahorroLatenciaPct: 50,
        motivo: "Subagente por rol artificial sin ámbito disjunto: plegar como skill en el hilo principal ahorra ~2× tiempo y cuota.",
      });
    }
  }

  const skillsParaPodar = entrada.skills
    .filter((s) => s.usosUltimos30Dias === 0 || Boolean(s.solapaCon))
    .map((s) => ({
      id: s.id,
      tokensLiberados: s.tokensDescripcion,
      motivo: s.solapaCon
        ? `Solapa con "${s.solapaCon}": fusionar para evitar ambigüedad de enrutamiento.`
        : "0 usos en los últimos 30 días: desactivar para liberar presupuesto fijo de contexto.",
    }));

  const ahorroAgentes = veredictosAgentes.reduce((acc, v) => acc + v.ahorroTokensEstimado, 0);
  const ahorroSkills = skillsParaPodar.reduce((acc, s) => acc + s.tokensLiberados, 0);
  const ahorrables = veredictosAgentes.filter((v) => v.accion !== "mantener-subagente");
  const reduccionLatenciaGlobalPct =
    ahorrables.length === 0
      ? 0
      : Math.min(60, Math.round(ahorrables.reduce((acc, v) => acc + v.ahorroLatenciaPct, 0) / entrada.subagentes.length));

  return {
    ok: true,
    fecha: new Date().toISOString(),
    veredictosAgentes,
    skillsParaPodar,
    ahorroTokensTotalPorTurno: ahorroAgentes + ahorroSkills,
    reduccionLatenciaGlobalPct,
    resumen:
      ahorrables.length === 0 && skillsParaPodar.length === 0
        ? "Arquitectura magra: todos los subagentes y skills justifican su coste."
        : `Detectados ${ahorrables.length} subagente(s) plegables/fusionables y ${skillsParaPodar.length} skill(s) podables (~${ahorroAgentes + ahorroSkills} tok/turno y -${reduccionLatenciaGlobalPct}% latencia).`,
  };
}
