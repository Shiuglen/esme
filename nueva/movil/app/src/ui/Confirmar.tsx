// Una confirmación propia (Alert no existe igual en el navegador): sirve para Aplicar y Descartar.
import { Modal, Pressable, View } from "react-native";
import { Boton } from "./Boton";
import { Texto } from "./Texto";
import { RADIO, useTema } from "./tema";

export function Confirmar({ visible, titulo, texto, si, no = "Ahora no", alSi, alNo, tipo = "fuerte" }: {
  visible: boolean; titulo: string; texto: string; si: string; no?: string; alSi: () => void; alNo: () => void; tipo?: "vivo" | "fuerte" | "relleno";
}) {
  const t = useTema();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={alNo} accessibilityViewIsModal>
      <Pressable onPress={alNo} accessibilityLabel="Cerrar" style={{ flex: 1, backgroundColor: "rgba(5,10,20,0.55)", justifyContent: "flex-end", padding: 12 }}>
        <Pressable accessible={false} style={{ backgroundColor: t.superficie, borderRadius: RADIO.l, padding: 20, gap: 14 }}>
          <Texto v="subtitulo" accessibilityRole="header">{titulo}</Texto>
          <Texto suave>{texto}</Texto>
          <View style={{ gap: 8 }}>
            <Boton titulo={si} tipo={tipo} onPress={alSi} vibrar="exito" ancho />
            <Boton titulo={no} tipo="texto" onPress={alNo} ancho />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
