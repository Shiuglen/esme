// Organismo Unificado de Esme (Ronda 7):
//  - Cableado en vivo de los órganos R1–R6 + adaptadores para `PortalUniversal` + `estadoSaludGlobal()` SHA-256
//  - Revisor Ciego a salidas de herramientas (Palanca P07) + Mandatos Firmados Ed25519 con tope (AP2 clean-room)
//  - Diagnóstico y arranque de primer minuto (<= 60 s) para incorporar equipos
export * from "./revisor-ciego-y-mandatos.js";
export * from "./arranque-60s.js";
export * from "./organismo-unificado.js";
