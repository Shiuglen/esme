// El hilo de pasos de una tarea: un solo hilo vertical, el paso activo abierto. Solo se mueve lo que cambia.
import { Check, Hand, X } from "lucide-react-native";
import { useRef, useState } from "react";
import { Pressable, View } from "react-native";
import Animated, { FadeIn, LinearTransition } from "react-native-reanimated";
import { pasosOcultos } from "../logica/palabras";
import type { Paso } from "../logica/tipos";
import { Texto } from "./Texto";
import { useTema } from "./tema";

const LADO = 22;

function Punto({ paso }: { paso: Paso }) {
  const t = useTema();
  const comun = { width: LADO, height: LADO, borderRadius: LADO / 2, alignItems: "center", justifyContent: "center" } as const;
  if (paso.estado === "esperando") return <View style={[comun, { backgroundColor: t.texto }]}><Hand size={13} color={t.fondo} strokeWidth={2.5} /></View>;
  if (paso.estado === "fallo") return <View style={[comun, { borderWidth: 2, borderColor: t.suave }]}><X size={12} color={t.suave} strokeWidth={3} /></View>;
  if (paso.estado === "en-curso") return <View style={[comun, { borderWidth: 2, borderColor: t.texto }]}><View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: t.texto }} /></View>;
  return <View style={[comun, { backgroundColor: t.superficie2 }]}><Check size={12} color={t.suave} strokeWidth={3} /></View>;
}

const ETIQUETA_ESTADO = { "en-curso": "en curso", hecho: "hecho", fallo: "no salió", esperando: "esperando tu respuesta" } as const;

export function Hilo({ pasos, max }: { pasos: readonly Paso[]; /** Muestra solo los últimos N (con un aviso de que hay más). */ max?: number }) {
  const t = useTema();
  const inicial = useRef<Set<string>>(new Set(pasos.map((p) => p.id)));
  const [abiertos, setAbiertos] = useState<ReadonlySet<string>>(new Set());
  const activo = [...pasos].reverse().find((p) => p.estado === "en-curso" || p.estado === "esperando")?.id;
  const visibles = max && pasos.length > max ? pasos.slice(-max) : pasos;
  const ocultos = pasos.length - visibles.length;
  const alternar = (id: string) => setAbiertos((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <View accessibilityLabel="Pasos de la tarea" style={{ gap: 0 }}>
      {ocultos > 0 ? <Texto v="pie" tenue style={{ marginBottom: 8, marginLeft: LADO + 12 }}>{pasosOcultos(ocultos)}</Texto> : null}
      {visibles.map((p, i) => {
        const hayMas = !!p.detalle || !!p.salida;
        const abierto = (p.id === activo || abiertos.has(p.id)) && hayMas;
        const salidaAbierta = abiertos.has(`${p.id}:salida`);
        const ultimo = i === visibles.length - 1;
        const nuevo = !inicial.current.has(p.id);
        return (
          <Animated.View key={p.id} layout={LinearTransition.duration(180)} {...(nuevo ? { entering: FadeIn.duration(220) } : {})} style={{ flexDirection: "row", gap: 12 }}>
            <View style={{ alignItems: "center", width: LADO }}>
              <Punto paso={p} />
              {!ultimo ? <View style={{ flex: 1, width: 2, backgroundColor: t.borde, marginVertical: 2, minHeight: 10 }} /> : null}
            </View>
            <View style={{ flex: 1, paddingBottom: ultimo ? 0 : 14, minHeight: 28 }}>
              <Pressable
                disabled={!hayMas} onPress={() => alternar(p.id)} accessibilityRole={hayMas ? "button" : "text"}
                accessibilityLabel={`${p.titulo}, ${ETIQUETA_ESTADO[p.estado]}`} accessibilityState={hayMas ? { expanded: abierto } : {}}>
                <Texto negrita={p.id === activo} style={{ paddingTop: 1 }} suave={p.estado === "hecho" && p.id !== activo}>{p.titulo}</Texto>
              </Pressable>
              {abierto ? (
                <View style={{ marginTop: 6, gap: 6 }}>
                  {p.detalle ? <View style={{ padding: 10, borderRadius: 10, backgroundColor: t.superficie2 }}><Texto v="mono" suave selectable>{p.detalle}</Texto></View> : null}
                  {p.salida ? (
                    <View style={{ gap: 6 }}>
                      <Pressable onPress={() => alternar(`${p.id}:salida`)} accessibilityRole="button" accessibilityState={{ expanded: salidaAbierta }} style={{ minHeight: 36, justifyContent: "center" }}>
                        <Texto v="pie" negrita>{salidaAbierta ? "Ocultar lo que respondió" : "Ver lo que respondió"}</Texto>
                      </Pressable>
                      {salidaAbierta ? (
                        <View style={{ padding: 10, borderRadius: 10, backgroundColor: t.superficie2, gap: 4 }}>
                          <Texto v="etiqueta" tenue>TEXTO ORIGINAL, SIN TRADUCIR</Texto>
                          <Texto v="mono" suave selectable>{p.salida}</Texto>
                        </View>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>
          </Animated.View>
        );
      })}
    </View>
  );
}
