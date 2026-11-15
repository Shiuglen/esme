// Dónde se guarda el enlace con el ordenador (lleva la clave secreta de este teléfono): en el llavero del iPhone.
// En el navegador (solo para ver la app) cae en localStorage; allí no hay secreto que cuidar.
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import type { Emparejamiento } from "./cliente";

const CLAVE = "esme.enlace.v1";
export const guardarEnlace = async (e: Emparejamiento): Promise<void> => {
  const t = JSON.stringify(e);
  if (Platform.OS === "web") { try { globalThis.localStorage?.setItem(CLAVE, t); } catch { /* sin almacenamiento */ } return; }
  await SecureStore.setItemAsync(CLAVE, t, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
};
export const leerEnlace = async (): Promise<Emparejamiento | undefined> => {
  try {
    const t = Platform.OS === "web" ? globalThis.localStorage?.getItem(CLAVE) ?? null : await SecureStore.getItemAsync(CLAVE);
    if (!t) return undefined;
    const e = JSON.parse(t) as Emparejamiento;
    return e?.version === 1 && e.puente && e.identidad ? e : undefined;
  } catch { return undefined; }
};
export const olvidarEnlace = async (): Promise<void> => {
  try {
    if (Platform.OS === "web") globalThis.localStorage?.removeItem(CLAVE);
    else await SecureStore.deleteItemAsync(CLAVE);
  } catch { /* ya no estaba */ }
};
