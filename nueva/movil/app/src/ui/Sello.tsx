// El veredicto de una tarea. En tinta, nunca en el color vivo (ese es solo para lo que decide tu dedo): se distingue por la forma y la palabra.
//   comprobado: pastilla llena con una marca  ·  no pasó: caja de esquinas cuadradas y borde grueso con una cruz  ·  sin comprobar: pastilla discontinua con una interrogación.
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
  const lleno = sello === "comprobado";
  const color = lleno ? t.fondo : sello === "no-paso" ? t.texto : t.suave;
  const borde = sello === "sin-comprobar" ? { borderWidth: 2, borderStyle: "dashed" as const, borderColor: t.tenue } : sello === "no-paso" ? { borderWidth: 3, borderStyle: "solid" as const, borderColor: t.texto } : { borderWidth: 2, borderStyle: "solid" as const, borderColor: t.texto };
  return (
    <View accessible accessibilityRole="text" accessibilityLabel={`Veredicto: ${d.titulo}. ${d.explica}`}
      style={[{ alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: grande ? 14 : 10, paddingVertical: grande ? 8 : 5, borderRadius: sello === "no-paso" ? 8 : 999, backgroundColor: lleno ? t.texto : "transparent" }, borde]}>
      {sello === "comprobado" ? <Check size={tam} color={color} strokeWidth={3} /> : sello === "no-paso" ? <X size={tam} color={color} strokeWidth={3} /> : <CircleHelp size={tam} color={color} strokeWidth={2.5} />}
      <Texto negrita style={{ color, fontSize: grande ? 17 : 14 }}>{d.titulo}</Texto>
    </View>
  );
}
