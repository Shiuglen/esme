import { BlurView } from "expo-blur";
import { Hand, ListChecks, Activity } from "lucide-react-native";
import { Platform, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Texto } from "./Texto";
import { useTema } from "./tema";

export type Pestana = "te-necesita" | "en-marcha" | "recibos";
const PESTANAS: { id: Pestana; titulo: string; icono: typeof Hand }[] = [
  { id: "te-necesita", titulo: "Te necesita", icono: Hand },
  { id: "en-marcha", titulo: "En marcha", icono: Activity },
  { id: "recibos", titulo: "Recibos", icono: ListChecks },
];

export function BarraInferior({ activa, alElegir, cuentas }: { activa: Pestana; alElegir: (p: Pestana) => void; cuentas: Record<Pestana, number> }) {
  const t = useTema();
  const { bottom } = useSafeAreaInsets();
  return (
    <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, borderTopWidth: 1, borderTopColor: t.borde, overflow: "hidden" }}>
      <BlurView intensity={Platform.OS === "web" ? 40 : 60} tint={t.oscuro ? "dark" : "light"} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: t.oscuro ? "rgba(11,18,32,0.82)" : "rgba(243,245,248,0.86)" }} />
      <View accessibilityRole="tablist" style={{ flexDirection: "row", paddingTop: 6, paddingBottom: Math.max(bottom, 8) }}>
        {PESTANAS.map(({ id, titulo, icono: Icono }) => {
          const sel = id === activa;
          const n = cuentas[id];
          const llamativo = id === "te-necesita" && n > 0;
          return (
            <Pressable key={id} onPress={() => alElegir(id)} accessibilityRole="tab" accessibilityState={{ selected: sel }}
              accessibilityLabel={n > 0 ? `${titulo}, ${n}` : titulo} style={{ flex: 1, minHeight: 52, alignItems: "center", justifyContent: "center", gap: 2 }}>
              <View>
                <Icono size={24} color={llamativo ? t.vivo : sel ? t.texto : t.tenue} strokeWidth={sel ? 2.5 : 2} />
                {n > 0 ? (
                  <View style={{ position: "absolute", top: -6, right: -12, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: "center", justifyContent: "center", backgroundColor: llamativo ? t.vivo : t.superficie2 }}>
                    <Texto style={{ fontSize: 11, lineHeight: 14, color: llamativo ? t.sobreVivo : t.suave }} negrita maxFontSizeMultiplier={1.2}>{n}</Texto>
                  </View>
                ) : null}
              </View>
              <Texto v="etiqueta" style={{ color: sel ? t.texto : t.tenue, fontSize: 12 }} maxFontSizeMultiplier={1.3}>{titulo}</Texto>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
