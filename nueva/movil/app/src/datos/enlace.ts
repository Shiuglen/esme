// Emparejar, conectar y olvidar: une el cliente del puente con el llavero y con el almacén de la app.
import { Platform } from "react-native";
import { conectar, emparejar, type Emparejamiento } from "./cliente";
import { guardarEnlace, leerEnlace, olvidarEnlace } from "./almacenSeguro";
import { buscarOrdenadores } from "./descubrir";
import type { Mando } from "../logica/mando";

export const NOMBRE_TELEFONO_POR_DEFECTO = Platform.OS === "ios" ? "Mi iPhone" : "Mi teléfono";

export type Enlace = { emparejamiento?: Emparejamiento };
export const enlace: Enlace = {};

async function direccionesEncontradas(): Promise<string[]> {
  try { return (await buscarOrdenadores(3000)).flatMap((h) => [...h.direcciones]); } catch { return []; }
}

/** Al abrir la app: si ya hay un ordenador enlazado, conecta. Devuelve si lo había. */
export async function reanudar(mando: Mando): Promise<boolean> {
  const e = await leerEnlace();
  if (!e) return false;
  enlace.emparejamiento = e;
  const cliente = await conectar(e, { alCambiarEstado: mando.alCambiarConexion, descubrir: direccionesEncontradas });
  await mando.adoptar(cliente);
  return true;
}

/** Con el texto del código QR (o pegado a mano). Lanza un `ErrorCliente` con un mensaje en llano si falla. */
export async function enlazarConCodigo(mando: Mando, texto: string, nombre = NOMBRE_TELEFONO_POR_DEFECTO): Promise<Emparejamiento> {
  const r = await emparejar(texto.trim(), { nombre, alCambiarEstado: mando.alCambiarConexion, descubrir: direccionesEncontradas });
  await guardarEnlace(r.emparejamiento);
  enlace.emparejamiento = r.emparejamiento;
  await mando.adoptar(r.cliente);
  return r.emparejamiento;
}

/** Olvida este ordenador en el teléfono. (Para que el ordenador también lo olvide: `esme-movil revocar` allí.) */
export async function olvidar(mando: Mando): Promise<void> {
  await mando.soltar();
  await olvidarEnlace();
  enlace.emparejamiento = undefined;
}
