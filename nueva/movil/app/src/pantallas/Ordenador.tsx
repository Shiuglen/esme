// Tu ordenador: cómo va la conexión y cómo dejar de usarlo.
import { Modal, Pressable, ScrollView, View } from "react-native";
import { useState } from "react";
import type { EstadoConexion } from "../datos/cliente";
import { Boton } from "../ui/Boton";
import { Confirmar } from "../ui/Confirmar";
import { Texto } from "../ui/Texto";
import { RADIO, useTema } from "../ui/tema";

const TEXTO: Record<EstadoConexion, string> = {
  conectado: "Conectado ahora mismo.", conectando: "Conectando…", reconectando: "Se perdió la conexión. Esme sigue buscando a tu ordenador y volverá sola.",
  cerrado: "Sin conexión.", revocado: "Tu ordenador ya no reconoce este teléfono. Hay que enlazarlo de nuevo.",
};
export function Ordenador({ visible, cerrar, nombre, conexion, direcciones, olvidar }: { visible: boolean; cerrar: () => void; nombre: string; conexion: EstadoConexion; direcciones: readonly string[]; olvidar: () => Promise<void> }) {
  const t = useTema();
  const [pregunta, setPregunta] = useState(false);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={cerrar} accessibilityViewIsModal>
      <Pressable onPress={cerrar} accessibilityLabel="Cerrar" style={{ flex: 1, backgroundColor: "rgba(5,10,20,0.55)", justifyContent: "flex-end" }}>
        <Pressable accessible={false} style={{ backgroundColor: t.superficie, borderTopLeftRadius: RADIO.l, borderTopRightRadius: RADIO.l, maxHeight: "85%" }}>
          <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }}>
            <Texto v="subtitulo" accessibilityRole="header">{nombre}</Texto>
            <Texto suave>{TEXTO[conexion]}</Texto>
            {direcciones.length > 0 ? <Texto v="pie" tenue>Direcciones que conoce: {direcciones.join(", ")}</Texto> : null}
            <Texto v="pie" tenue>Todo lo que viaja entre el teléfono y el ordenador va cifrado de punta a punta y no sale de tu red.</Texto>
            <Boton titulo="Dejar de usar este ordenador" tipo="contorno" onPress={() => setPregunta(true)} ancho />
            <Texto v="pie" tenue>Esto solo borra el enlace en el teléfono. Para que el ordenador también se olvide de él, usa «esme-movil revocar» allí.</Texto>
            <Boton titulo="Cerrar" tipo="texto" onPress={cerrar} ancho />
          </ScrollView>
        </Pressable>
      </Pressable>
      <Confirmar visible={pregunta} titulo="¿Dejar de usar este ordenador?" texto="Este teléfono dejará de ver tus tareas. Podrás enlazarlo otra vez con un código nuevo." si="Sí, dejarlo" no="No" tipo="fuerte"
        alSi={() => { setPregunta(false); void olvidar(); }} alNo={() => setPregunta(false)} />
    </Modal>
  );
}
