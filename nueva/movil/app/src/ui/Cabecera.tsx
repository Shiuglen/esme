import { Laptop } from "lucide-react-native";
import { Pressable, View } from "react-native";
import type { EstadoConexion } from "../datos/cliente";
import { Texto } from "./Texto";
import { useTema } from "./tema";

const TEXTO: Record<EstadoConexion, string> = {
  conectado: "Conectado", conectando: "Conectando…", reconectando: "Buscando tu ordenador…", cerrado: "Sin conexión", revocado: "Ya no está enlazado",
};
export function Cabecera({ titulo, subtitulo, conexion, nombre, alOrdenador }: { titulo: string; subtitulo?: string; conexion: EstadoConexion; nombre?: string; alOrdenador: () => void }) {
  const t = useTema();
  return (
    <View style={{ gap: 6, paddingTop: 8 }}>
      <Pressable onPress={alOrdenador} accessibilityRole="button" accessibilityLabel={`${nombre ?? "Tu ordenador"}: ${TEXTO[conexion]}. Toca para ver más.`}
        style={{ alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingRight: 8 }}>
        <Laptop size={18} color={t.suave} />
        <Texto v="pie" suave numberOfLines={1} style={{ flexShrink: 1 }}>{nombre ?? "Tu ordenador"} · {TEXTO[conexion]}</Texto>
      </Pressable>
      <Texto v="titulo" accessibilityRole="header">{titulo}</Texto>
      {subtitulo ? <Texto suave>{subtitulo}</Texto> : null}
    </View>
  );
}
