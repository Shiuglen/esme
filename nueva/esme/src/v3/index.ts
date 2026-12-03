import { StrictMode, createElement } from "react";
import { createRoot } from "react-dom/client";
import { EsmeEstudioV4 } from "../v4/EsmeEstudioV4";
import { EsmeEstudioV3 } from "./EsmeEstudioV3";

export { EsmeEstudioV4, type PropsEsmeEstudioV4 } from "../v4/EsmeEstudioV4";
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

// Montaje automático solo cuando existe el contenedor dedicado de `studio.html`.
// Por defecto monta EsmeEstudioV4; `?legado=1` conserva acceso directo a EsmeEstudioV3.
if (typeof document !== "undefined") {
  try {
    const t = window.localStorage.getItem("esme.v4.tema");
    if (t === "obsidiana" || t === "piedra" || t === "papel") {
      document.documentElement.dataset.temaV4 = t;
    }
  } catch { /* sin storage */ }
  const contenedor = document.getElementById("raiz-estudio");
  if (contenedor) {
    const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
    const usarLegado = params !== null && (params.get("legado") === "1" || params.has("mundo"));
    createRoot(contenedor).render(
      createElement(StrictMode, null, createElement(usarLegado ? EsmeEstudioV3 : EsmeEstudioV4)),
    );
  }
}
