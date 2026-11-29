// Modo Equipo de Empresa (Mente Privada >= 65 % vs Mente de Equipo <= 35 %, Ed25519) + Generador Faro 24/7 1-Clic.
export {
  ESTADOS_ENCARGO_EQUIPO,
  MAX_ETIQUETAS_RECUERDO_EQUIPO,
  MAX_PROPORCION_MEMORIA_EQUIPO,
  MAX_TTL_INVITACION_MS,
  MIN_PROPORCION_MEMORIA_PRIVADA,
  MenteEquipo,
  MentePrivadaMiembro,
  PREFIJO_INVITACION_ESME,
  ROLES_EQUIPO,
  TTL_INVITACION_DEFECTO_MS,
  componerPresupuestoRecuperacion,
  generarLlavesEquipo,
  inspeccionarSecretosYPii,
  type EncargoEquipo,
  type EstadoEncargoEquipo,
  type InvitacionEquipoEmitida,
  type MiembroEquipo,
  type OpcionesMenteEquipo,
  type ParLlavesEquipoEd25519,
  type PayloadInvitacionEquipo,
  type ProcedimientoVerificadoEquipo,
  type RecuerdoCompartidoEquipo,
  type RecuerdoPrivadoLocal,
  type ResultadoInspeccionPromocion,
  type ResultadoPresupuestoRecuperacion,
  type RolEquipo,
} from "./mente-equipo.js";

export {
  auditarPaqueteFaro,
  generarPaqueteFaro24x7,
  validarDominioFaro,
  validarRutaFaro,
  validarUsuarioFaro,
  type OpcionesPaqueteFaro,
  type PaqueteFaro24x7,
  type ResultadoAuditoriaFaro,
} from "./faro-despliegue.js";

export * from "./puente-sincro-cifrado.js";
