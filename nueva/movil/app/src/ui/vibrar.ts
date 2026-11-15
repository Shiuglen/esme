// Vibración del teléfono. En el navegador no se hace nada.
import * as Haptics from "expo-haptics";
import { Platform } from "react-native";

export type Toque = "suave" | "exito" | "aviso";
export function vibrar(t: Toque): void {
  if (Platform.OS === "web") return;
  const p = t === "exito" ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    : t === "aviso" ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
    : Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  void p.catch(() => undefined);
}
