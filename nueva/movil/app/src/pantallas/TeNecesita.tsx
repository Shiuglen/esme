// Lo primero que se ve cuando hay algo: cada permiso que Esme espera, con qué quiere hacer y qué pasa si dices que sí.
import { Hand } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, View } from "react-native";
import Animated, { FadeInDown, LinearTransition } from "react-native-reanimated";
import { horaCorta } from "../logica/palabras";
import type { Aprobacion, Tarea } from "../logica/tipos";
import { Boton } from "../ui/Boton";
import { Tarjeta } from "../ui/Tarjeta";
import { Texto } from "../ui/Texto";
import { useTema } from "../ui/tema";

export function TeNecesita({ pendientes, tareas, responder, ahora }: {
  pendientes: readonly Aprobacion[]; tareas: Readonly<Record<string, Tarea>>; responder: (a: Aprobacion, permitir: boolean) => Promise<void>; ahora: number;
}) {
  const t = useTema();
  const [enviando, setEnviando] = useState<Readonly<Record<string, "si" | "no">>>({});
  const [fallo, setFallo] = useState<string | undefined>();
  const vistas = useRef<Set<string>>(new Set(pendientes.map((a) => a.id)));

  // Avisa a VoiceOver cuando llega algo nuevo.
  useEffect(() => {
    const nuevas = pendientes.filter((a) => !vistas.current.has(a.id));
    for (const a of nuevas) vistas.current.add(a.id);
    if (nuevas.length > 0) AccessibilityInfo.announceForAccessibility(`Esme te necesita: ${nuevas[0]!.que}`);
  }, [pendientes]);

  const contestar = async (a: Aprobacion, permitir: boolean) => {
    setFallo(undefined);
    setEnviando((e) => ({ ...e, [a.id]: permitir ? "si" : "no" }));
    try { await responder(a, permitir); } catch {
      setFallo("No se pudo enviar tu respuesta. Mira que sigas conectado a tu ordenador.");
      setEnviando(({ [a.id]: _x, ...resto }) => resto);
    }
  };

  if (pendientes.length === 0) {
    return (
      <View style={{ paddingVertical: 40, alignItems: "center", gap: 12 }} accessibilityLiveRegion="polite">
        <Hand size={40} color={t.tenue} strokeWidth={1.5} />
        <Texto v="subtitulo" style={{ textAlign: "center" }}>Esme no necesita nada de ti</Texto>
        <Texto suave style={{ textAlign: "center" }}>Cuando algo necesite tu permiso, aparecerá aquí y el teléfono vibrará.</Texto>
      </View>
    );
  }

  return (
    <View style={{ gap: 16 }}>
      {fallo ? <Texto suave accessibilityLiveRegion="polite">{fallo}</Texto> : null}
      {pendientes.map((a) => {
        const vencida = a.vence <= ahora;
        const e = enviando[a.id];
        return (
          <Animated.View key={a.id} layout={LinearTransition.duration(180)} entering={FadeInDown.duration(220)}>
            <Tarjeta vivo style={{ gap: 12 }} accessible={false}>
              <Texto v="etiqueta" vivo>TE NECESITA</Texto>
              <Texto v="pie" suave numberOfLines={2}>En la tarea «{tareas[a.sesion]?.titulo ?? "sin título"}»</Texto>
              <Texto v="subtitulo" accessibilityRole="header">{a.que}</Texto>
              {a.literal ? (
                <View style={{ padding: 12, borderRadius: 12, backgroundColor: t.superficie2 }}>
                  <Texto v="mono" selectable accessibilityLabel={`Tal cual: ${a.literal}`}>{a.literal}</Texto>
                </View>
              ) : null}
              <View style={{ gap: 6 }}>
                <Texto><Texto negrita>Si dices que sí: </Texto>{a.consecuencia}</Texto>
                {a.porQue ? <Texto suave><Texto negrita suave>Por qué te lo pregunta: </Texto>{a.porQue}</Texto> : null}
                <Texto v="pie" tenue>{vencida ? "Se acabó el tiempo: Esme lo tomará como un «no»." : `Tienes hasta las ${horaCorta(a.vence)}; si no contestas, Esme lo toma como un «no».`}</Texto>
              </View>
              <View style={{ gap: 8 }}>
                <Boton titulo="Permitir una vez" etiqueta={`Permitir una vez: ${a.que}`} tipo="vivo" vibrar="exito" ocupado={e === "si"} desactivado={!!e || vencida} onPress={() => { void contestar(a, true); }} ancho />
                <Boton titulo="No" etiqueta={`No permitir: ${a.que}`} tipo="contorno" vibrar="suave" ocupado={e === "no"} desactivado={!!e || vencida} onPress={() => { void contestar(a, false); }} ancho />
              </View>
            </Tarjeta>
          </Animated.View>
        );
      })}
    </View>
  );
}
