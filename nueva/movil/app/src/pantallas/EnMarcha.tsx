// Las tareas vivas, con su hilo de pasos, y una caja para lanzar una nueva con una línea.
import { ArrowUp, Folder } from "lucide-react-native";
import { useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { ErrorPuente } from "../datos/cliente";
import { ESTADO_EN_LLANO, nombreCarpeta, nombresDeCarpetas } from "../logica/palabras";
import type { Tarea } from "../logica/tipos";
import { Boton } from "../ui/Boton";
import { Hilo } from "../ui/Hilo";
import { Tarjeta } from "../ui/Tarjeta";
import { Texto } from "../ui/Texto";
import { RADIO, useTema } from "../ui/tema";

export function mensajeDeLanzar(e: unknown): string {
  if (e instanceof ErrorPuente && e.codigo === -32070) return "Esa carpeta no está permitida para el móvil. Permítela primero en tu ordenador, en los ajustes del móvil de Esme.";
  if (e instanceof ErrorPuente && e.codigo === -32072) return "Esme no está abierta en tu ordenador. Ábrela y vuelve a probar.";
  if (e instanceof ErrorPuente && e.codigo === -32602) return "Eso no se puede pedir desde el móvil. Prueba con otra frase o carpeta.";
  return "No se pudo empezar la tarea. Comprueba que sigues conectado a tu ordenador.";
}

export function EnMarcha({ vivas, carpetas, lanzar, irATeNecesita }: {
  vivas: readonly Tarea[]; carpetas: readonly string[]; lanzar: (carpeta: string, texto: string) => Promise<unknown>; irATeNecesita: () => void;
}) {
  const t = useTema();
  const [texto, setTexto] = useState("");
  const [carpeta, setCarpeta] = useState(carpetas[0] ?? "");
  const [cambiando, setCambiando] = useState(carpetas.length === 0);
  const [enviando, setEnviando] = useState(false);
  const [fallo, setFallo] = useState<string | undefined>();
  const nombres = nombresDeCarpetas(carpetas);
  const nombreElegido = carpetas.includes(carpeta) ? (nombres[carpetas.indexOf(carpeta)] ?? nombreCarpeta(carpeta)) : carpeta ? nombreCarpeta(carpeta) : "";

  const empezar = async () => {
    if (!texto.trim() || !carpeta.trim() || enviando) return;
    setEnviando(true); setFallo(undefined);
    try { await lanzar(carpeta.trim(), texto.trim()); setTexto(""); } catch (e) { setFallo(mensajeDeLanzar(e)); } finally { setEnviando(false); }
  };

  return (
    <View style={{ gap: 16 }}>
      <Tarjeta style={{ gap: 10 }}>
        <Texto negrita>¿Qué quieres que haga Esme?</Texto>
        <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
          <TextInput
            value={texto} onChangeText={setTexto} placeholder="Una línea basta: «arregla el fallo del menú»" placeholderTextColor={t.tenue}
            accessibilityLabel="Lo que quieres que haga Esme" multiline returnKeyType="send" blurOnSubmit submitBehavior="blurAndSubmit" onSubmitEditing={() => { void empezar(); }}
            style={{ flex: 1, minHeight: 48, maxHeight: 120, borderWidth: 1.5, borderColor: t.borde, borderRadius: RADIO.m, paddingHorizontal: 14, paddingVertical: 12, color: t.texto, fontSize: 17, backgroundColor: t.fondo }}
          />
          <Pressable accessibilityRole="button" accessibilityLabel="Empezar la tarea" accessibilityState={{ disabled: !texto.trim() || !carpeta.trim() || enviando }}
            disabled={!texto.trim() || !carpeta.trim() || enviando} onPress={() => { void empezar(); }}
            style={{ width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: t.texto, opacity: !texto.trim() || !carpeta.trim() || enviando ? 0.35 : 1 }}>
            <ArrowUp size={24} color={t.fondo} strokeWidth={2.5} />
          </Pressable>
        </View>
        <Pressable onPress={() => setCambiando((c) => !c)} accessibilityRole="button" accessibilityLabel={`Carpeta: ${nombreElegido || "sin elegir"}. Toca para cambiar.`} style={{ flexDirection: "row", gap: 8, alignItems: "center", minHeight: 44 }}>
          <Folder size={18} color={t.suave} />
          <Texto v="pie" suave numberOfLines={1} ellipsizeMode="middle" style={{ flex: 1 }}>{nombreElegido || "Elige una carpeta"}</Texto>
          <Texto v="pie" negrita>{cambiando ? "Listo" : "Cambiar"}</Texto>
        </Pressable>
        {cambiando ? (
          <View style={{ gap: 8 }}>
            {carpetas.map((c, i) => (
              <Pressable key={c} onPress={() => { setCarpeta(c); setCambiando(false); }} accessibilityRole="button" accessibilityLabel={`Usar la carpeta ${nombres[i]}`} accessibilityHint={`Está en ${c}`}
                style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12, backgroundColor: c === carpeta ? t.superficie2 : "transparent", borderWidth: 1, borderColor: t.borde }}>
                <Texto v="pie" negrita numberOfLines={1}>{nombres[i]}</Texto>
                <Texto v="etiqueta" tenue numberOfLines={1} ellipsizeMode="middle">{c}</Texto>
              </Pressable>
            ))}
            <TextInput value={carpeta} onChangeText={setCarpeta} autoCapitalize="none" autoCorrect={false} spellCheck={false} placeholder="O escribe otra: dónde está en tu ordenador" placeholderTextColor={t.tenue}
              accessibilityLabel="Ruta de la carpeta en tu ordenador"
              style={{ minHeight: 44, borderWidth: 1.5, borderColor: t.borde, borderRadius: RADIO.m, paddingHorizontal: 12, color: t.texto, fontSize: 15, backgroundColor: t.fondo }} />
            <Texto v="pie" tenue>Solo valen las carpetas que hayas permitido para el móvil en tu ordenador.</Texto>
          </View>
        ) : null}
        {fallo ? <Texto v="pie" suave accessibilityLiveRegion="polite">{fallo}</Texto> : null}
        {enviando ? <Texto v="pie" tenue accessibilityLiveRegion="polite">Empezando…</Texto> : null}
      </Tarjeta>

      {vivas.length === 0 ? (
        <View style={{ paddingVertical: 24, gap: 8, alignItems: "center" }}>
          <Texto v="subtitulo" style={{ textAlign: "center" }}>No hay nada en marcha</Texto>
          <Texto suave style={{ textAlign: "center" }}>Escribe arriba lo que quieras y Esme se pondrá con ello en tu ordenador.</Texto>
        </View>
      ) : vivas.map((tarea) => (
        <Tarjeta key={tarea.id} style={{ gap: 12 }}>
          <View style={{ gap: 2 }}>
            <Texto v="subtitulo" numberOfLines={3} accessibilityRole="header">{tarea.titulo}</Texto>
            <Texto v="pie" suave>{ESTADO_EN_LLANO[tarea.estado]}{tarea.carpeta ? ` · en «${nombreCarpeta(tarea.carpeta)}»` : ""}</Texto>
          </View>
          {tarea.pendientes.length > 0 ? (
            <Pressable onPress={irATeNecesita} accessibilityRole="button" accessibilityLabel="Esme espera tu respuesta. Ir a «Te necesita»." style={{ minHeight: 44, justifyContent: "center" }}>
              <Texto negrita>Esperando tu respuesta. Toca para contestar →</Texto>
            </Pressable>
          ) : null}
          {tarea.pasos.length > 0 ? <Hilo pasos={tarea.pasos} max={8} /> : <Texto v="pie" tenue>Todavía sin pasos.</Texto>}
        </Tarjeta>
      ))}
    </View>
  );
}
