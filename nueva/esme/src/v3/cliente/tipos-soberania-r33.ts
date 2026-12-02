// Ronda 33 (v3.33.0) — Contratos compartidos de Soberanía R33 (Rust #13 <-> Harness <-> Web).
// 0 imports locales (0 ciclos AST).

export type TipoReciboCadenaV3 =
  | "mision"
  | "aprobacion"
  | "migracion"
  | "desaprendizaje"
  | "centinela"
  | "checkpoint";

export interface ReciboCadenaClienteV3 {
  readonly id: string;
  readonly tipo: TipoReciboCadenaV3;
  readonly resumen: string;
  readonly costoUsd: number;
  readonly tokens: number;
  readonly enIso: string;
  readonly entidadAfectada?: string;
  readonly hashPrevio?: string;
  readonly hashActual?: string;
}

export type ReciboCadenaSelladoClienteV3 = ReciboCadenaClienteV3 & {
  readonly hashPrevio: string;
  readonly hashActual: string;
};

export interface EntradaCadenaRecibosClienteV3 {
  readonly modo?: "verificar" | "sellar";
  readonly presupuestoMaxUsd?: number;
  readonly hashPrevioBase?: string;
  readonly recibos?: readonly ReciboCadenaClienteV3[];
}

export interface ResultadoCadenaRecibosClienteV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly motor: "rust-nativo" | "respaldo-ts";
  readonly modo: "verificar" | "sellar";
  readonly cadenaIntacta: boolean;
  readonly totalRecibos: number;
  readonly indiceRotura: number | null;
  readonly motivoRotura: string | null;
  readonly costoTotalUsd: number;
  readonly tokensTotales: number;
  readonly presupuestoMaxUsd: number | null;
  readonly superaPresupuesto: boolean;
  readonly pausaRequerida: boolean;
  readonly margenRestanteUsd: number | null;
  readonly certificadosDesaprendizaje: number;
  readonly hashRaizCadena: string;
  readonly recibosSellados: readonly ReciboCadenaSelladoClienteV3[];
  readonly duracionUs: number;
}

export interface ElementoBriefingAlDiaV3 {
  readonly id: string;
  readonly tipo: string;
  readonly titulo: string;
  readonly detalle: string;
  readonly prioridad?: "alta" | "media" | "baja";
  readonly enIso?: string;
}

export interface BriefingAlDiaClienteV3 {
  readonly ok: boolean;
  readonly version?: string;
  readonly sinGpuLocal: true;
  readonly tokensIaConsumidos: 0;
  readonly silencioRecomendado: boolean;
  readonly resumenEjecutivo: string;
  readonly pendientesAprobacion: number;
  readonly alertasDeriva: number;
  readonly gastoAcumuladoUsd: number;
  readonly presupuestoMaxUsd: number | null;
  readonly cadenaIntacta: boolean;
  readonly hashRaizCadena: string;
  readonly duracionUs: number;
  readonly elementos: readonly ElementoBriefingAlDiaV3[];
  readonly error?: string;
}

export type FormatoMigracionMemoriaV3 =
  | "chatgpt-json"
  | "claude-json"
  | "jsonl-agente"
  | "markdown-notas";

export interface SolicitudMigrarMemoriaExternaV3 {
  readonly formato: FormatoMigracionMemoriaV3;
  readonly contenido: string;
  readonly soloPrevisualizar?: boolean;
}

export interface HechoMigradoClienteV3 {
  readonly id?: string;
  readonly texto?: string;
  readonly entidad?: string;
  readonly atributo?: string;
  readonly valor?: string;
  readonly categoria?: string;
  readonly procedencia:
    | string
    | {
        readonly formato: FormatoMigracionMemoriaV3;
        readonly conversacionTitulo: string;
        readonly origenNoConfiable?: boolean;
      };
  readonly confianza?: number;
  readonly guardado?: boolean;
  readonly inyeccionNeutralizada?: boolean;
}

export interface ResultadoMigrarMemoriaExternaV3 {
  readonly ok: boolean;
  readonly formato: FormatoMigracionMemoriaV3;
  readonly soloPrevisualizar: boolean;
  readonly extraidos: number;
  readonly guardados: number;
  readonly neutralizadosInyeccion: number;
  readonly secretosRedactados: number;
  readonly hechos: readonly HechoMigradoClienteV3[];
  readonly reciboSellado?: ReciboCadenaSelladoClienteV3 | null;
  readonly error?: string;
}

export interface SolicitudDesaprenderRecuerdoV3 {
  readonly objetivoId: string;
  readonly motivo?: string;
}

export interface CertificadoDesaprendizajeClienteV3 {
  readonly id: string;
  readonly entidadAfectada: string;
  readonly hashPrevio: string;
  readonly hashActual: string;
  readonly enIso: string;
  readonly verificadoPorRust: boolean;
  readonly cadenaIntacta: boolean;
}

export interface ResultadoDesaprenderRecuerdoV3 {
  readonly ok: boolean;
  readonly objetivoId: string;
  readonly eliminadoDeMemoria: boolean;
  readonly certificado?: CertificadoDesaprendizajeClienteV3 | null;
  readonly error?: string;
}

export interface SolicitudCentinelaNubeV3 {
  readonly proveedor: string;
  readonly modelo: string;
  readonly textoRespuesta?: string;
  readonly latenciaMs?: number;
  readonly tasaErrorReciente?: number;
  readonly costoAcumuladoUsd?: number;
  readonly costoEstimadoPasoUsd?: number;
  readonly presupuestoMaxUsd?: number;
}

export interface TarjetaPausaPresupuestoV3 {
  readonly titulo: string;
  readonly motivo?: string;
  readonly porque?: string;
  readonly costoProyectadoUsd: number;
  readonly presupuestoMaxUsd: number;
  readonly trabajoParcialPreservado?: boolean;
  readonly preservaTrabajoParcial?: boolean;
  readonly trabajoParcialResumen?: string;
  readonly opciones: readonly (
    | "continuar"
    | "detener"
    | { readonly id: string; readonly etiqueta: string; readonly efecto?: string }
  )[];
}

export interface ResultadoCentinelaNubeV3 {
  readonly ok: boolean;
  readonly sinGpuLocal: true;
  readonly negativaDetectada: boolean;
  readonly motivoNegativa: string | null;
  readonly derivaDetectada: boolean;
  readonly accion: "continuar" | "relevar-casa" | "pausar-y-preguntar";
  readonly casaRelevoSugerida: string | null;
  readonly tarjetaPausa: TarjetaPausaPresupuestoV3 | null;
  readonly reciboSellado?: ReciboCadenaSelladoClienteV3 | null;
  readonly error?: string;
}
