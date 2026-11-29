import { StrictMode, createElement } from "react";
import { createRoot } from "react-dom/client";
import { EsmeEstudioV3 } from "./EsmeEstudioV3";

export {
  EsmeEstudioV3,
  type LeyVueloVista,
  type PanelContextualId,
  type PropsEsmeEstudioV3,
} from "./EsmeEstudioV3";
export { AtmosferaDither, type MundoVisual } from "./AtmosferaDither";
export { OrbePresencia, type EstadoOrbe } from "./OrbePresencia";
export { IconoCasa, type CasaIA } from "./IconosCasa";
export {
  ACCEPT_DOCUMENTOS_V3,
  crearClienteVivo,
  EXTENSIONES_DOCUMENTO_PERMITIDAS_V3,
  extraerYLimpiarInvitacionDeHash,
  extraerYLimpiarTokenDeHash,
  type ClienteVivoV3,
  type InvitacionHashV3,
  type MisionEnjambreV3,
} from "./cliente-vivo";
export type { ModoInterfazV3, SuperficieV3 } from "./paleta-estudio";

// Montaje automático solo cuando existe el contenedor dedicado de `studio.html`
if (typeof document !== "undefined") {
  const contenedor = document.getElementById("raiz-estudio");
  if (contenedor) {
    createRoot(contenedor).render(createElement(StrictMode, null, createElement(EsmeEstudioV3)));
  }
}
