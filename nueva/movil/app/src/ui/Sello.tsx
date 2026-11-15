// El veredicto de una tarea. Es lo único, junto a «te necesita», que lleva el color vivo. Se distingue también por forma y palabra.
import { Check, CircleHelp, X } from "lucide-react-native";
import { View } from "react-native";
import { SELLO_EN_LLANO } from "../logica/palabras";
import type { Sello as TipoSello } from "../logica/tipos";
import { Texto } from "./Texto";
import { useTema } from "./tema";

export function Sello({ sello, grande }: { sello: TipoSello; grande?: boolean }) {
  const t = useTema();
  const d = SELLO_EN_LLANO[sello];
  const tam = grande ? 22 : 16;
  const cuerpo = sello === "comprobado"
    ? { backgroundColor: t.vivo, borderColor: t.vivo, color: t.sobreVivo, estilo: "solid" as const }
    : sello === "no-paso"
      ? { backgroundColor: t.vivoSuave, borderColor: t.vivo, color: t.vivo, estilo: "solid" as const }
      : { backgroundColor: "transparent", borderColor: t.tenue, color: t.suave, estilo: "dashed" as const };
  return (
    <View accessible accessibilityRole="text" accessibilityLabel={`Veredicto: ${d.titulo}. ${d.explica}`}
      style={{ alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: grande ? 14 : 10, paddingVertical: grande ? 8 : 5, borderRadius: 999, borderWidth: 2, borderStyle: cuerpo.estilo, backgroundColor: cuerpo.backgroundColor, borderColor: cuerpo.borderColor }}>
      {sello === "comprobado" ? <Check size={tam} color={cuerpo.color} strokeWidth={3} /> : sello === "no-paso" ? <X size={tam} color={cuerpo.color} strokeWidth={3} /> : <CircleHelp size={tam} color={cuerpo.color} strokeWidth={2.5} />}
      <Texto negrita style={{ color: cuerpo.color, fontSize: grande ? 17 : 14 }}>{d.titulo}</Texto>
    </View>
  );
}
