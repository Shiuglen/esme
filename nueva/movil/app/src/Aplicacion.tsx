import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ActivityIndicator, Platform, ScrollView, View } from "react-native";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { enlace, enlazarConCodigo, olvidar, reanudar } from "./datos/enlace";
import { aprobacionesPendientes, carpetasConocidas, Mando, tareasConRecibo, tareasVivas } from "./logica/mando";
import { EnMarcha } from "./pantallas/EnMarcha";
import { Emparejar } from "./pantallas/Emparejar";
import { Ordenador } from "./pantallas/Ordenador";
import { DetalleRecibo, ListaRecibos } from "./pantallas/Recibos";
import { TeNecesita } from "./pantallas/TeNecesita";
import { BarraInferior, type Pestana } from "./ui/BarraInferior";
import { Cabecera } from "./ui/Cabecera";
import { vibrar } from "./ui/vibrar";
import { ProveedorTema, useTema } from "./ui/tema";

const mando = new Mando();

type Arranque = "cargando" | "sin-enlace" | "bienvenida" | "listo";

/** Solo en el navegador, para ver la app sin iPhone: `?demo=1&pestana=recibos&tema=oscuro&recibo=ID`. */
function parametrosWeb(): { demo: boolean; pestana?: Pestana; tema?: "claro" | "oscuro"; recibo?: string; pantalla?: string } {
  if (Platform.OS !== "web") return { demo: false };
  const q = new URLSearchParams(globalThis.location?.search ?? "");
  const pestana = q.get("pestana");
  const tema = q.get("tema");
  return {
    demo: q.has("demo"),
    ...(pestana === "te-necesita" || pestana === "en-marcha" || pestana === "recibos" ? { pestana } : {}),
    ...(tema === "claro" || tema === "oscuro" ? { tema } : {}),
    ...(q.get("recibo") ? { recibo: q.get("recibo") as string } : {}),
    ...(q.get("pantalla") ? { pantalla: q.get("pantalla") as string } : {}),
  };
}

export function Aplicacion() {
  const p = useMemo(parametrosWeb, []);
  return (
    <SafeAreaProvider>
      <ProveedorTema {...(p.tema ? { forzar: p.tema } : {})}>
        <Raiz params={p} />
      </ProveedorTema>
    </SafeAreaProvider>
  );
}

function Raiz({ params }: { params: ReturnType<typeof parametrosWeb> }) {
  const t = useTema();
  const vista = useSyncExternalStore(mando.suscribirse, mando.leer);
  const [arranque, setArranque] = useState<Arranque>("cargando");
  const [pestana, setPestana] = useState<Pestana>(params.pestana ?? "en-marcha");
  const [eligio, setEligio] = useState(!!params.pestana);
  const [abierto, setAbierto] = useState<string | undefined>(params.recibo);
  const [ordenador, setOrdenador] = useState(false);
  const [ahora, setAhora] = useState(() => Date.now());
  const { top, bottom } = useSafeAreaInsets();

  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        if (params.demo) {
          const { clienteDeMuestra } = await import("./datos/demo");
          await mando.adoptar(clienteDeMuestra());
          if (vivo) setArranque("listo");
          return;
        }
        const habia = await reanudar(mando);
        if (vivo) setArranque(habia ? "listo" : "sin-enlace");
      } catch {
        // Había enlace pero no se pudo conectar ahora: se queda en la app y reintenta solo (el cliente reconecta).
        if (vivo) setArranque(enlace.emparejamiento ? "listo" : "sin-enlace");
      }
    })();
    return () => { vivo = false; };
  }, [params.demo]);

  useEffect(() => { const i = setInterval(() => setAhora(Date.now()), 15_000); return () => clearInterval(i); }, []);

  const pendientes = aprobacionesPendientes(vista);
  const vivas = tareasVivas(vista);
  const recibos = tareasConRecibo(vista);

  // La primera vez, si hay algo que te necesita, esa es la primera pantalla.
  useEffect(() => {
    if (!eligio && vista.cargadaLista) { setEligio(true); setPestana(pendientes.length > 0 ? "te-necesita" : "en-marcha"); }
  }, [eligio, vista.cargadaLista, pendientes.length]);

  // Cuando llega algo nuevo, el teléfono vibra una vez.
  const cuantas = pendientes.length;
  const [antes, setAntes] = useState(cuantas);
  useEffect(() => {
    if (cuantas > antes) vibrar("aviso");
    if (cuantas !== antes) setAntes(cuantas);
  }, [cuantas, antes]);

  const enlazar = useCallback(async (texto: string) => {
    const e = await enlazarConCodigo(mando, texto);
    return { nombrePuente: e.puente.nombre };
  }, []);
  const cargarDif = useCallback((id: string) => { void mando.cargarDiferencia(id); }, []);

  if (arranque === "cargando") return <View style={{ flex: 1, backgroundColor: t.fondo, alignItems: "center", justifyContent: "center" }}><ActivityIndicator color={t.suave} /><StatusBar style={t.oscuro ? "light" : "dark"} /></View>;
  if (arranque === "sin-enlace" || arranque === "bienvenida") {
    return (
      <>
        <StatusBar style={t.oscuro ? "light" : "dark"} />
        <Emparejar enlazar={async (x) => { const r = await enlazar(x); setArranque("bienvenida"); return r; }} alTerminar={() => setArranque("listo")} />
      </>
    );
  }

  const titulo = abierto ? "" : pestana === "te-necesita" ? "Te necesita" : pestana === "en-marcha" ? "En marcha" : "Recibos";
  const subtitulo = pestana === "te-necesita" ? (pendientes.length > 0 ? (pendientes.length === 1 ? "Esme espera tu respuesta" : `Esme espera ${pendientes.length} respuestas`) : undefined)
    : pestana === "en-marcha" ? (vivas.length > 0 ? (vivas.length === 1 ? "1 tarea trabajando en tu ordenador" : `${vivas.length} tareas trabajando en tu ordenador`) : undefined) : undefined;
  const nombre = enlace.emparejamiento?.puente.nombre ?? (params.demo ? "Esme en mi-portátil" : undefined);
  const tareaAbierta = abierto ? vista.tareas[abierto] : undefined;

  return (
    <View style={{ flex: 1, backgroundColor: t.fondo }}>
      <StatusBar style={t.oscuro ? "light" : "dark"} />
      <ScrollView contentContainerStyle={{ paddingTop: top + 4, paddingHorizontal: 16, paddingBottom: 110 + bottom, gap: 20 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentInsetAdjustmentBehavior="never">
        {vista.aviso ? <Aviso texto={vista.aviso} cerrar={mando.quitarAviso} /> : null}
        {tareaAbierta ? (
          <>
            <DetalleRecibo
              tarea={tareaAbierta} diferencia={vista.diferencias[tareaAbierta.id]} cargar={() => cargarDif(tareaAbierta.id)} ocupada={vista.ocupadas[tareaAbierta.id]} ahora={ahora}
              aplicar={() => mando.aplicar(tareaAbierta.id)} descartar={() => mando.descartar(tareaAbierta.id)} volver={() => setAbierto(undefined)} />
          </>
        ) : (
          <>
            <Cabecera titulo={titulo} {...(subtitulo ? { subtitulo } : {})} conexion={vista.conexion} {...(nombre ? { nombre } : {})} alOrdenador={() => setOrdenador(true)} />
            {pestana === "te-necesita" ? <TeNecesita pendientes={pendientes} tareas={vista.tareas} responder={(a, si) => mando.responder(a, si)} ahora={ahora} /> : null}
            {pestana === "en-marcha" ? <EnMarcha vivas={vivas} carpetas={carpetasConocidas(vista)} lanzar={(c, x) => mando.lanzar(c, x)} irATeNecesita={() => setPestana("te-necesita")} /> : null}
            {pestana === "recibos" ? <ListaRecibos tareas={recibos} ahora={ahora} abrir={(id) => { void mando.seguir(id); setAbierto(id); }} /> : null}
          </>
        )}
      </ScrollView>
      <BarraInferior activa={pestana} alElegir={(x) => { setPestana(x); setEligio(true); setAbierto(undefined); }} cuentas={{ "te-necesita": pendientes.length, "en-marcha": vivas.length, recibos: recibos.filter((r) => r.copiaPendiente).length }} />
      <Ordenador visible={ordenador} cerrar={() => setOrdenador(false)} nombre={nombre ?? "Tu ordenador"} conexion={vista.conexion} direcciones={enlace.emparejamiento?.puente.direcciones ?? []}
        olvidar={async () => { setOrdenador(false); await olvidar(mando); setArranque("sin-enlace"); }} />
    </View>
  );
}

import { Pressable } from "react-native";
import { Texto } from "./ui/Texto";
function Aviso({ texto, cerrar }: { texto: string; cerrar: () => void }) {
  const t = useTema();
  return (
    <Pressable onPress={cerrar} accessibilityRole="alert" accessibilityLabel={`${texto} Toca para cerrar este aviso.`} style={{ padding: 12, borderRadius: 12, borderWidth: 1, borderColor: t.suave, backgroundColor: t.superficie }}>
      <Texto v="pie">{texto}</Texto>
    </Pressable>
  );
}
