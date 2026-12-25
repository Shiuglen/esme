// Lo primero que se ve cuando hay algo: cada permiso que Esme espera, con qué quiere hacer y qué pasa si dices que sí.
import { Hand, TriangleAlert } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, View } from "react-native";
import Animated, { FadeInDown, LinearTransition } from "react-native-reanimated";
import type { Aprobacion, Tarea } from "../logica/tipos";
import { Boton } from "../ui/Boton";
import { Tarjeta } from "../ui/Tarjeta";
import { Texto } from "../ui/Texto";
import { Plazo, useVencida } from "../ui/tiempo";
import { useTema } from "../ui/tema";

export function TeNecesita({ pendientes, tareas, responder, ahora }: {
  pendientes: readonly Aprobacion[]; tareas: Readonly<Record<string, Tarea>>; responder: (a: Aprobacion, permitir: boolean) => Promise<void>; /** Solo para pruebas: un reloj fijo. */ ahora?: number;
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
      {pendientes.map((a) => (
        <Animated.View key={a.id} layout={LinearTransition.duration(180)} entering={FadeInDown.duration(220)}>
          <Pregunta a={a} titulo={tareas[a.sesion]?.titulo ?? "sin título"} enviando={enviando[a.id]} contestar={contestar} {...(ahora !== undefined ? { ahora } : {})} />
        </Animated.View>
      ))}
    </View>
  );
}

/** Un permiso. Si actúa directo en el ordenador (sin copia), «Permitir» y «No» pesan igual y el aviso va primero. */
function Pregunta({ a, titulo, enviando, contestar, ahora }: { a: Aprobacion; titulo: string; enviando: "si" | "no" | undefined; contestar: (a: Aprobacion, permitir: boolean) => Promise<void>; ahora?: number }) {
  const t = useTema();
  const vencida = useVencida(a.vence, ahora);
  const [verLiteral, setVerLiteral] = useState(a.riesgoAlto);
  const tipoSi = a.riesgoAlto ? "contorno" : "vivo";
  return (
    <Tarjeta style={{ gap: 12 }} accessible={false}>
      <Texto v="pie" suave numberOfLines={2}>En la tarea «{titulo}»</Texto>
      <Texto v="subtitulo" accessibilityRole="header">{a.que}</Texto>
      <View style={{ gap: 4 }}>
        <Texto v="etiqueta" suave>SI DICES QUE SÍ</Texto>
        {a.riesgoAlto ? (
          <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-start" }} accessibilityRole="alert">
            <TriangleAlert size={20} color={t.texto} />
            <Texto negrita style={{ flex: 1 }}>{a.consecuencia}</Texto>
          </View>
        ) : <Texto>{a.consecuencia}</Texto>}
      </View>
      {a.porQue ? (
        <View style={{ gap: 4 }}>
          <Texto v="etiqueta" suave>POR QUÉ TE LO PREGUNTA</Texto>
          <Texto suave>{a.porQue}</Texto>
        </View>
      ) : null}
      {a.literal ? (
        <View style={{ gap: 4 }}>
          <Boton titulo={verLiteral ? "Ocultar el detalle exacto" : "Ver el detalle exacto"} tipo="texto" onPress={() => setVerLiteral((x) => !x)} />
          {verLiteral ? (
            <View style={{ padding: 12, borderRadius: 12, backgroundColor: t.superficie2 }}>
              <Texto v="mono" selectable accessibilityLabel={`Tal cual: ${a.literal}`}>{a.literal}</Texto>
            </View>
          ) : null}
        </View>
      ) : null}
      <Plazo vence={a.vence} {...(ahora !== undefined ? { ahora } : {})} />
      <View style={{ gap: 8 }}>
        <Boton titulo="Permitir una vez" etiqueta={`Permitir una vez: ${a.que}`} tipo={tipoSi} vibrar="exito" ocupado={enviando === "si"} desactivado={!!enviando || vencida} onPress={() => { void contestar(a, true); }} ancho />
        <Boton titulo="No" etiqueta={`No permitir: ${a.que}`} tipo="contorno" vibrar="suave" ocupado={enviando === "no"} desactivado={!!enviando || vencida} onPress={() => { void contestar(a, false); }} ancho />
      </View>
    </Tarjeta>
  );
}
