// Ronda 35 (v3.35.0) — Contrato wire compartido Web ↔ Harness ↔ Rust #14
// para Voz Natural Inteligente, Artefactos Emergentes versionados y Memoria Implícita.

export type IntencionVozR35 =
  | "crear-artefacto"
  | "editar-artefacto"
  | "ramificar"
  | "cambiar-modelo"
  | "automatizar"
  | "resumir"
  | "consulta";

export interface EntradaPurificarVozV3 {
  readonly transcripcionCruda: string;
  readonly idioma?: "es" | "en" | "auto";
  readonly energiaRms?: number;
  readonly silencioMs?: number;
}

export interface EstadoVadVozV3 {
  readonly vozDetectada: boolean;
  readonly finDeTurnoSugerido: boolean;
}

export interface ResultadoPurificarVozV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly motor: "rust-nativo" | "respaldo-ts";
  readonly idiomaDetectado: "es" | "en";
  readonly textoLimpio: string;
  readonly muletillasEliminadas: number;
  readonly autocorreccionesAplicadas: number;
  readonly segmentosDescartados: readonly string[];
  readonly intencion: IntencionVozR35;
  readonly accionIrreversibleDetectada: boolean;
  readonly requiereConfirmacionHumana: boolean;
  readonly motivoSeguridad: string | null;
  readonly sha256: string;
  readonly duracionUs: number;
  readonly vad: EstadoVadVozV3;
}

export type TipoArtefactoEmergenteV3 =
  | "html-interactivo"
  | "svg-diagrama"
  | "documento-md"
  | "codigo";

export interface ArtefactoEmergenteV3 {
  readonly id: string;
  readonly titulo: string;
  readonly tipo: TipoArtefactoEmergenteV3;
  readonly lenguaje: string;
  readonly codigo: string;
  readonly vistaUrl?: string;
  readonly sha256: string;
}

export interface MemoriaActualizadaV3 {
  readonly guardada: boolean;
  readonly resumen: string;
  readonly hechoId: string;
}

export interface SolicitudEmergerArtefactoV3 {
  readonly prompt: string;
  readonly codigoActual?: string;
  readonly tituloActual?: string;
  readonly tipoActual?: TipoArtefactoEmergenteV3;
  readonly versionBase?: number;
}

export interface RespuestaEmergerArtefactoV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly sinGpuLocal: true;
  readonly artefacto?: ArtefactoEmergenteV3;
  readonly respuestaMarkdown?: string;
  readonly memoriaActualizada?: MemoriaActualizadaV3 | null;
}

export type SkinIdR35 =
  | "atardecer"
  | "obsidiana"
  | "papel-editorial"
  | "violeta-t3"
  | "ejecutivo-empresa";

export type PlantillaTrabajoIdR35 =
  | "universal"
  | "empresa-operaciones"
  | "ingenieria"
  | "investigacion";

export interface PreferenciaSkinYPlantillaV3 {
  readonly skinId: SkinIdR35;
  readonly plantillaId: PlantillaTrabajoIdR35;
}
