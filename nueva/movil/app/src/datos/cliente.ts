// Lo único que la app usa del cliente del puente. El fichero real vive en ../puente/src (Metro lo trae con watchFolders).
export { emparejar, conectar, leerQr, ErrorCliente, ErrorPuente } from "../../../puente/src/cliente-movil";
export type {
  ClienteMovil, Emparejamiento, EstadoConexion, EventoMovil, ResumenTarea, CambioArchivo, OpcionesConexion, ContenidoQr,
} from "../../../puente/src/cliente-movil";
