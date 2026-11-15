import { ActivityIndicator, Pressable, View, type StyleProp, type ViewStyle } from "react-native";
import { Texto } from "./Texto";
import { vibrar as tocar } from "./vibrar";
import { RADIO, TOQUE, useTema } from "./tema";

export type TipoBoton = "vivo" | "fuerte" | "relleno" | "contorno" | "texto";
export function Boton({ titulo, onPress, tipo = "relleno", icono, ocupado, desactivado, vibrar, etiqueta, style, ancho }: {
  titulo: string; onPress: () => void; tipo?: TipoBoton; icono?: React.ReactNode; ocupado?: boolean; desactivado?: boolean;
  /** Vibración al tocar: «aviso» para cosas que importan. */
  vibrar?: "suave" | "exito" | "aviso"; etiqueta?: string; style?: StyleProp<ViewStyle>; ancho?: boolean;
}) {
  const t = useTema();
  const fondo = tipo === "vivo" ? t.vivo : tipo === "fuerte" ? t.texto : tipo === "relleno" ? t.superficie2 : "transparent";
  const color = tipo === "vivo" ? t.sobreVivo : tipo === "fuerte" ? t.fondo : t.texto;
  const inactivo = desactivado || ocupado;
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={etiqueta ?? titulo} accessibilityState={{ disabled: !!inactivo, busy: !!ocupado }}
      disabled={inactivo}
      onPress={() => {
        if (vibrar) tocar(vibrar);
        onPress();
      }}
      style={({ pressed }) => [
        { minHeight: TOQUE, borderRadius: RADIO.m, paddingHorizontal: 18, paddingVertical: 10, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 8, backgroundColor: fondo, opacity: inactivo ? 0.5 : pressed ? 0.8 : 1 },
        tipo === "contorno" ? { borderWidth: 1.5, borderColor: t.borde } : null,
        ancho ? { alignSelf: "stretch" } : null, style,
      ]}
    >
      {ocupado ? <ActivityIndicator color={color} /> : icono ? <View importantForAccessibility="no-hide-descendants">{icono}</View> : null}
      <Texto negrita style={{ color, fontSize: 17 }}>{titulo}</Texto>
    </Pressable>
  );
}
