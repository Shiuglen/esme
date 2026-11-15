import { View, type ViewProps } from "react-native";
import { RADIO, useTema } from "./tema";

export function Tarjeta({ children, style, vivo, ...p }: ViewProps & { /** Solo para «te necesita». */ vivo?: boolean }) {
  const t = useTema();
  return (
    <View {...p} style={[{ backgroundColor: t.superficie, borderRadius: RADIO.l, borderWidth: vivo ? 2 : 1, borderColor: vivo ? t.vivo : t.borde, padding: 16 }, style]}>{children}</View>
  );
}
