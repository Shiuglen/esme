// Enlazar el teléfono con el ordenador: leer el código con la cámara o pegarlo, y buscar el ordenador en la red.
import { CameraView, useCameraPermissions } from "expo-camera";
import { CheckCircle2, Laptop, ScanLine, WifiOff } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ErrorCliente, leerQr } from "../datos/cliente";
import { buscarOrdenadores, type Hallazgo } from "../datos/descubrir";
import { Boton } from "../ui/Boton";
import { Tarjeta } from "../ui/Tarjeta";
import { Texto } from "../ui/Texto";
import { RADIO, useTema } from "../ui/tema";

export type Busqueda = { fase: "buscando" } | { fase: "listo"; hallados: readonly Hallazgo[] };
export type Propiedades = {
  /** Enlaza con el texto del código. Debe lanzar un error con mensaje en llano si falla. */
  enlazar: (texto: string) => Promise<{ nombrePuente: string }>;
  alTerminar: () => void;
  /** Para pruebas y capturas. */
  buscar?: (plazoMs?: number) => Promise<Hallazgo[]>;
  inicial?: { modo?: "camara" | "pegar"; texto?: string };
};

export const mensajeDeEnlace = (e: unknown): string => {
  if (e instanceof ErrorCliente) return e.message;
  if (e instanceof Error && e.message.startsWith("El código")) return e.message;
  return "No se pudo enlazar. Genera un código nuevo en el ordenador e inténtalo otra vez.";
};
/** Comprueba a la vista que el texto parece un código de Esme, antes de gastar el intento. */
export function comprobarCodigo(texto: string): string | undefined {
  const t = texto.trim();
  if (!t) return "Pega aquí el código que sale en tu ordenador.";
  try { leerQr(t); return undefined; } catch { return "Ese texto no parece un código de Esme. Copia el código entero que sale en tu ordenador."; }
}

export function Emparejar({ enlazar, alTerminar, buscar = buscarOrdenadores, inicial }: Propiedades) {
  const t = useTema();
  const { top, bottom } = useSafeAreaInsets();
  const [busqueda, setBusqueda] = useState<Busqueda>({ fase: "buscando" });
  const [modo, setModo] = useState<"nada" | "camara" | "pegar">(inicial?.modo ?? "nada");
  const [texto, setTexto] = useState(inicial?.texto ?? "");
  const [estado, setEstado] = useState<{ fase: "libre" } | { fase: "enlazando" } | { fase: "error"; mensaje: string } | { fase: "hecho"; nombre: string }>({ fase: "libre" });
  const [permiso, pedirPermiso] = useCameraPermissions();
  const leyendo = useRef(false);

  const buscarAhora = useCallback(() => {
    setBusqueda({ fase: "buscando" });
    buscar(4000).then((hallados) => setBusqueda({ fase: "listo", hallados })).catch(() => setBusqueda({ fase: "listo", hallados: [] }));
  }, [buscar]);
  useEffect(() => { buscarAhora(); }, [buscarAhora]);

  const intentar = useCallback(async (codigo: string) => {
    if (leyendo.current) return;
    const problema = comprobarCodigo(codigo);
    if (problema) { setEstado({ fase: "error", mensaje: problema }); return; }
    leyendo.current = true;
    setEstado({ fase: "enlazando" });
    try {
      const r = await enlazar(codigo);
      setEstado({ fase: "hecho", nombre: r.nombrePuente });
    } catch (e) {
      setEstado({ fase: "error", mensaje: mensajeDeEnlace(e) });
    } finally { leyendo.current = false; }
  }, [enlazar]);

  if (estado.fase === "hecho") {
    return (
      <View style={{ flex: 1, backgroundColor: t.fondo, paddingTop: top + 24, paddingHorizontal: 16, paddingBottom: bottom + 16, justifyContent: "center", gap: 20 }}>
        <CheckCircle2 size={56} color={t.texto} strokeWidth={1.75} />
        <Texto v="titulo" accessibilityRole="header">Listo: este teléfono ya está enlazado</Texto>
        <Texto suave>Tu ordenador se llama «{estado.nombre}». Desde aquí podrás ver lo que hace Esme, dar permisos y decidir si aplicas el resultado.</Texto>
        <Texto v="pie" tenue>Lo que hablan el teléfono y el ordenador va cifrado de punta a punta.</Texto>
        <Boton titulo="Continuar" tipo="fuerte" onPress={alTerminar} ancho />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.fondo }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={{ paddingTop: top + 16, paddingHorizontal: 16, paddingBottom: bottom + 32, gap: 16 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <View style={{ gap: 8 }}>
          <Texto v="titulo" accessibilityRole="header">Enlaza tu ordenador</Texto>
          <Texto suave>Esme trabaja en tu ordenador. Este teléfono es el mando: ves lo que hace, le das permiso y decides si aplicas el resultado.</Texto>
        </View>

        <Tarjeta style={{ gap: 10 }}>
          <Texto v="etiqueta" suave>PASO 1</Texto>
          <Texto>En tu ordenador, abre la Terminal y escribe <Texto v="mono">esme-movil emparejar</Texto>. Saldrá un cuadro de puntos y tendrás 5 minutos para leerlo.</Texto>
          <Texto v="etiqueta" suave style={{ marginTop: 6 }}>PASO 2</Texto>
          <Texto>Lee ese cuadro con la cámara de este teléfono.</Texto>
        </Tarjeta>

        {modo === "camara" ? (
          <View style={{ gap: 12 }}>
            {!permiso ? <ActivityIndicator color={t.suave} /> : !permiso.granted ? (
              <Tarjeta style={{ gap: 10 }}>
                <Texto>Para leer el código, Esme necesita usar la cámara. Solo se usa aquí y no se guarda nada.</Texto>
                {permiso.canAskAgain ? <Boton titulo="Dar permiso a la cámara" tipo="fuerte" onPress={() => { void pedirPermiso(); }} ancho /> : <Texto suave>Activa la cámara para Esme en Ajustes del iPhone, o pega el código a mano.</Texto>}
              </Tarjeta>
            ) : (
              <View accessibilityLabel="Cámara para leer el código de tu ordenador" style={{ aspectRatio: 1, borderRadius: RADIO.l, overflow: "hidden", backgroundColor: "#000" }}>
                <CameraView style={{ flex: 1 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ["qr"] }} onBarcodeScanned={estado.fase === "libre" || estado.fase === "error" ? ({ data }) => { void intentar(data); } : undefined} />
              </View>
            )}
            <Boton titulo="Mejor pegarlo a mano" tipo="texto" onPress={() => setModo("pegar")} ancho />
          </View>
        ) : modo === "pegar" ? (
          <Tarjeta style={{ gap: 12 }}>
            <Texto>Pega el código que sale en tu ordenador (empieza por «esme-movil:»).</Texto>
            <TextInput
              value={texto} onChangeText={(x) => { setTexto(x); if (estado.fase === "error") setEstado({ fase: "libre" }); }} multiline autoCapitalize="none" autoCorrect={false} spellCheck={false}
              accessibilityLabel="Código para enlazar" placeholder="esme-movil:…" placeholderTextColor={t.tenue}
              style={{ minHeight: 96, borderWidth: 1.5, borderColor: t.borde, borderRadius: RADIO.m, padding: 12, color: t.texto, fontSize: 15, backgroundColor: t.fondo, textAlignVertical: "top" }}
            />
            <Boton titulo="Enlazar" tipo="fuerte" onPress={() => { void intentar(texto); }} ocupado={estado.fase === "enlazando"} ancho />
            <Boton titulo="Mejor usar la cámara" tipo="texto" onPress={() => setModo("camara")} ancho />
          </Tarjeta>
        ) : (
          <View style={{ gap: 8 }}>
            <Boton titulo="Leer el código con la cámara" tipo="fuerte" icono={<ScanLine size={22} color={t.fondo} />} onPress={() => setModo("camara")} ancho />
            <Boton titulo="Pegar el código a mano" tipo="contorno" onPress={() => setModo("pegar")} ancho />
          </View>
        )}

        {estado.fase === "enlazando" ? (
          <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", gap: 10, alignItems: "center" }}><ActivityIndicator color={t.suave} /><Texto suave>Enlazando con tu ordenador…</Texto></View>
        ) : null}
        {estado.fase === "error" ? (
          <Tarjeta accessibilityLiveRegion="polite" style={{ gap: 6, borderColor: t.suave }}>
            <Texto negrita>No se pudo enlazar</Texto>
            <Texto suave>{estado.mensaje}</Texto>
          </Tarjeta>
        ) : null}

        <Tarjeta style={{ gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            {busqueda.fase === "listo" && busqueda.hallados.length === 0 ? <WifiOff size={20} color={t.suave} /> : <Laptop size={20} color={t.suave} />}
            <Texto negrita style={{ flex: 1 }}>Tu ordenador en esta red</Texto>
          </View>
          {busqueda.fase === "buscando" ? (
            <View style={{ flexDirection: "row", gap: 10, alignItems: "center" }}><ActivityIndicator color={t.suave} /><Texto suave>Buscando…</Texto></View>
          ) : busqueda.hallados.length > 0 ? (
            <View accessibilityLiveRegion="polite" style={{ gap: 4 }}>
              {busqueda.hallados.map((h) => <Texto key={h.nombre}>Aparece en esta red: «{h.nombre}»</Texto>)}
              <Texto v="pie" tenue>Si sale aquí, el teléfono y el ordenador están en la misma red.</Texto>
            </View>
          ) : (
            <View accessibilityLiveRegion="polite" style={{ gap: 4 }}>
              <Texto suave>No aparece en esta red.</Texto>
              <Texto v="pie" tenue>Mira que el teléfono y el ordenador usen el mismo wifi y que el ordenador esté encendido. Aun así puedes enlazar con el código.</Texto>
            </View>
          )}
          {busqueda.fase === "listo" ? <Boton titulo="Buscar otra vez" tipo="texto" onPress={buscarAhora} /> : null}
        </Tarjeta>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
