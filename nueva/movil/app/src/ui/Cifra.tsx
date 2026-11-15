// Cada cifra dice de dónde sale.
import { View } from "react-native";
import { Texto } from "./Texto";

export function Cifra({ etiqueta, valor, origen }: { etiqueta: string; valor: string; origen: string }) {
  return (
    <View accessible accessibilityLabel={`${etiqueta}: ${valor}. ${origen}`} style={{ flex: 1, minWidth: 130, gap: 2 }}>
      <Texto v="pie" suave>{etiqueta}</Texto>
      <Texto v="subtitulo">{valor}</Texto>
      <Texto v="pie" tenue>{origen}</Texto>
    </View>
  );
}
