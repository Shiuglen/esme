import { View, type ViewProps } from "react-native";
import { RADIO, useTema } from "./tema";

export function Tarjeta({ children, style, ...p }: ViewProps) {
  const t = useTema();
  return (
    <View {...p} style={[{ backgroundColor: t.superficie, borderRadius: RADIO.l, borderWidth: 1, borderColor: t.borde, padding: 16 }, style]}>{children}</View>
  );
}
