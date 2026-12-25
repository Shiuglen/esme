// Qué salió de cada tarea: el sello de la comprobación, los ficheros que cambiaron, los avisos, y Aplicar o Descartar.
import { ChevronLeft, ChevronRight, FilePlus2, FilePen, FileX2 } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import type { CambioArchivo } from "../datos/cliente";
import type { DiferenciaVista } from "../logica/mando";
import { dinero, ESTADO_EN_LLANO, fraseDelSello, leerParche, nombreCarpeta, plural, SELLO_EN_LLANO, textoDeAplicar } from "../logica/palabras";
import type { Sello as TipoSello, Tarea } from "../logica/tipos";
import { Boton } from "../ui/Boton";
import { Confirmar } from "../ui/Confirmar";
import { Sello } from "../ui/Sello";
import { Tarjeta } from "../ui/Tarjeta";
import { Texto } from "../ui/Texto";
import { useTema } from "../ui/tema";
import { Hace } from "../ui/tiempo";

export const selloDe = (t: Tarea): TipoSello => t.veredicto?.sello ?? "sin-comprobar";

export function ListaRecibos({ tareas, abrir, ahora }: { tareas: readonly Tarea[]; abrir: (id: string) => void; /** Solo para pruebas: un reloj fijo. */ ahora?: number }) {
  const t = useTema();
  if (tareas.length === 0) {
    return (
      <View style={{ paddingVertical: 40, gap: 8, alignItems: "center" }}>
        <Texto v="subtitulo" style={{ textAlign: "center" }}>Todavía no hay recibos</Texto>
        <Texto suave style={{ textAlign: "center" }}>Cuando una tarea acabe, aquí verás qué salió y si se comprobó.</Texto>
      </View>
    );
  }
  return (
    <View style={{ gap: 12 }}>
      {tareas.map((tarea) => (
        <Pressable key={tarea.id} onPress={() => abrir(tarea.id)} accessibilityRole="button"
          accessibilityLabel={`${tarea.titulo}. ${ESTADO_EN_LLANO[tarea.estado]}. ${SELLO_EN_LLANO[selloDe(tarea)].titulo}.${tarea.copiaPendiente ? " Espera tu decisión." : ""}`}>
          <Tarjeta style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <View style={{ flex: 1, gap: 10 }}>
              <Texto v="subtitulo" numberOfLines={3}>{tarea.titulo}</Texto>
              <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                <Sello sello={selloDe(tarea)} />
                <Hace ms={tarea.en} {...(ahora !== undefined ? { ahora } : {})} antes={`${ESTADO_EN_LLANO[tarea.estado]} · `} />
              </View>
            </View>
            <ChevronRight size={20} color={t.tenue} />
          </Tarjeta>
        </Pressable>
      ))}
    </View>
  );
}

const TIPO_FICHERO = {
  anadido: { texto: "Nuevo", Icono: FilePlus2 },
  modificado: { texto: "Cambiado", Icono: FilePen },
  borrado: { texto: "Borrado", Icono: FileX2 },
} as const;

function Fichero({ c }: { c: CambioArchivo }) {
  const t = useTema();
  const { texto, Icono } = TIPO_FICHERO[c.tipo];
  return (
    <View accessible accessibilityLabel={`${texto}: ${c.ruta}`} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 36 }}>
      <Icono size={20} color={t.suave} />
      <Texto v="mono" numberOfLines={1} ellipsizeMode="middle" style={{ flex: 1 }}>{c.ruta}</Texto>
      <Texto v="pie" suave>{texto}</Texto>
    </View>
  );
}

/** El cambio como un antes y un después, no como un «diff». */
function AntesDespues({ parche, truncado }: { parche: string; truncado: boolean }) {
  const t = useTema();
  const cambios = leerParche(parche);
  if (cambios.length === 0) return <Texto suave>No hay un resumen legible de este cambio.</Texto>;
  const bloque = (titulo: string, lineas: string[]) => (
    <View style={{ gap: 4 }}>
      <Texto v="etiqueta" suave>{titulo}</Texto>
      <View style={{ padding: 10, borderRadius: 10, backgroundColor: t.superficie2 }}>
        {lineas.length === 0 ? <Texto v="mono" tenue>(vacío)</Texto> : lineas.map((l, i) => <Texto key={i} v="mono" selectable>{l === "" ? " " : l}</Texto>)}
      </View>
    </View>
  );
  return (
    <View style={{ gap: 14 }}>
      {cambios.map((c) => (
        <View key={c.ruta} style={{ gap: 8 }}>
          <Texto negrita numberOfLines={1} ellipsizeMode="middle">{c.ruta}</Texto>
          {c.nuevo ? bloque("FICHERO NUEVO, CON ESTO DENTRO", c.añadidas)
            : c.borrado ? bloque("SE BORRA; TENÍA", c.quitadas)
            : <>{bloque("ANTES", c.quitadas)}{bloque("DESPUÉS", c.añadidas)}</>}
        </View>
      ))}
      {truncado ? <Texto v="pie" tenue>Se cortó aquí: el cambio es más largo.</Texto> : null}
    </View>
  );
}

export function DetalleRecibo({ tarea, diferencia, cargar, aplicar, descartar, ocupada, volver, ahora }: {
  tarea: Tarea; diferencia: DiferenciaVista | undefined; cargar: () => void; aplicar: () => Promise<void>; descartar: () => Promise<void>;
  ocupada: "aplicando" | "descartando" | undefined; volver: () => void; /** Solo para pruebas: un reloj fijo. */ ahora?: number;
}) {
  const t = useTema();
  const [confirmar, setConfirmar] = useState<"aplicar" | "descartar" | undefined>();
  const [verCambio, setVerCambio] = useState(false);
  const [verComprobacion, setVerComprobacion] = useState(false);
  const [verDetalles, setVerDetalles] = useState(false);
  const [fallo, setFallo] = useState<string | undefined>();
  useEffect(() => { if (tarea.copiaPendiente && !diferencia) cargar(); }, [tarea.copiaPendiente, diferencia, cargar]);

  const sello = selloDe(tarea);
  const v = tarea.veredicto;
  const comprobaciones = v?.comprobaciones ?? [];
  const n = diferencia?.archivos.length ?? 0;
  const cargada = !!diferencia && !diferencia.cargando && !diferencia.error;
  const hayQueAplicar = cargada && n > 0;
  const fallido = sello === "no-paso";
  const avisos = [...new Set([...(v?.avisos ?? []), ...(diferencia?.avisos ?? [])])];
  const ejecutar = async (que: "aplicar" | "descartar") => {
    setConfirmar(undefined); setFallo(undefined);
    try { await (que === "aplicar" ? aplicar() : descartar()); } catch { setFallo(que === "aplicar" ? "No se pudo aplicar. Puede que la carpeta haya cambiado o que no haya conexión con tu ordenador." : "No se pudo descartar. Comprueba la conexión con tu ordenador."); }
  };
  const tituloAplicar = n === 1 ? "Aplicar el cambio a mi carpeta" : `Aplicar los ${n} cambios a mi carpeta`;

  return (
    <View style={{ gap: 16 }}>
      <Pressable onPress={volver} accessibilityRole="button" accessibilityLabel="Volver a los recibos" style={{ flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44, alignSelf: "flex-start" }}>
        <ChevronLeft size={22} color={t.suave} /><Texto suave>Recibos</Texto>
      </Pressable>

      <View style={{ gap: 6 }}>
        <Texto v="titulo" accessibilityRole="header">{tarea.titulo}</Texto>
        <Hace ms={tarea.en} {...(ahora !== undefined ? { ahora } : {})} antes={`${ESTADO_EN_LLANO[tarea.estado]} · `} despues={tarea.carpeta ? ` · en «${nombreCarpeta(tarea.carpeta)}»` : ""} />
      </View>

      <Tarjeta style={{ gap: 10 }}>
        <Sello sello={sello} grande />
        <Texto>{fraseDelSello(sello, comprobaciones)}</Texto>
        {fallido && tarea.copiaPendiente ? <Texto suave>Mira qué falló antes de aplicar nada.</Texto> : null}
        {sello === "sin-comprobar" && tarea.copiaPendiente ? <Texto suave>Mira los ficheros antes de aplicar.</Texto> : null}
        {comprobaciones.length > 0 ? (
          <>
            <Boton titulo={verComprobacion ? "Ocultar cómo se comprobó" : "Ver cómo se comprobó"} tipo="texto" onPress={() => setVerComprobacion((x) => !x)} />
            {verComprobacion ? (
              <View style={{ gap: 12 }}>
                {comprobaciones.map((c, i) => (
                  <View key={`${c.nombre}-${i}`} style={{ gap: 4 }}>
                    <Texto negrita>{c.paso ? "Pasó" : "No pasó"}</Texto>
                    {c.orden ? <Texto v="mono" suave selectable>{c.orden}</Texto> : null}
                    {c.origen ? <Texto v="pie" tenue>Viene de: {c.origen}</Texto> : null}
                    {c.salida ? (
                      <View style={{ padding: 10, borderRadius: 10, backgroundColor: t.superficie2, gap: 4 }}>
                        <Texto v="etiqueta" tenue>LO QUE RESPONDIÓ (TEXTO ORIGINAL, SIN TRADUCIR)</Texto>
                        <Texto v="mono" suave selectable>{c.salida}</Texto>
                      </View>
                    ) : null}
                  </View>
                ))}
              </View>
            ) : null}
          </>
        ) : null}
      </Tarjeta>

      {tarea.recibo?.textoFinal ? (
        <Tarjeta style={{ gap: 6 }}>
          <Texto v="etiqueta" suave>LO QUE DIJO ESME AL TERMINAR</Texto>
          <Texto selectable>{tarea.recibo.textoFinal}</Texto>
        </Tarjeta>
      ) : tarea.recibo?.error ? (
        <Tarjeta style={{ gap: 6 }}><Texto v="etiqueta" suave>QUÉ FALLÓ</Texto><Texto selectable>{tarea.recibo.error}</Texto></Tarjeta>
      ) : null}

      <Tarjeta style={{ gap: 8 }}>
        <Texto v="etiqueta" suave>FICHEROS</Texto>
        {!tarea.copiaPendiente && !diferencia ? <Texto suave>{tarea.estado === "aplicada" ? "Ya los aplicaste a tu carpeta." : tarea.estado === "descartada" ? "Descartaste la copia: tu carpeta quedó como estaba." : "Esta tarea no dejó cambios pendientes."}</Texto>
          : diferencia?.cargando ? <Texto suave>Cargando los cambios…</Texto>
          : diferencia?.error ? <Texto suave>No se pudieron cargar: {diferencia.error}</Texto>
          : n === 0 ? <Texto suave>No cambió ningún fichero.</Texto>
          : diferencia ? <View>{diferencia.archivos.map((c) => <Fichero key={c.ruta} c={c} />)}</View> : null}
        {diferencia && diferencia.parche ? (
          <View style={{ gap: 8 }}>
            <Boton titulo={verCambio ? "Ocultar qué cambió" : "Ver qué cambió"} tipo="texto" onPress={() => setVerCambio((x) => !x)} />
            {verCambio ? <AntesDespues parche={diferencia.parche} truncado={diferencia.truncado} /> : null}
          </View>
        ) : null}
      </Tarjeta>

      {avisos.length > 0 ? (
        <Tarjeta style={{ gap: 6, borderColor: t.suave }} accessibilityRole="alert">
          <Texto v="etiqueta" suave>AVISOS</Texto>
          {avisos.map((a, i) => <Texto key={i}>• {a}</Texto>)}
        </Tarjeta>
      ) : null}

      {tarea.recibo ? (
        <View style={{ gap: 6 }}>
          <Boton titulo={verDetalles ? "Ocultar detalles" : "Ver detalles"} tipo="texto" onPress={() => setVerDetalles((x) => !x)} />
          {verDetalles ? (
            <View style={{ gap: 4 }}>
              <Texto v="pie" suave>Consultó a la IA {tarea.recibo.llamadas} {plural(tarea.recibo.llamadas, "vez", "veces")} (lo contó Esme).</Texto>
              {tarea.recibo.costeUsd !== undefined ? <Texto v="pie" suave>Costó unos {dinero(tarea.recibo.costeUsd)}. Lo contó Esme al terminar; no es una factura.</Texto> : null}
            </View>
          ) : null}
        </View>
      ) : null}

      {fallo ? <Texto suave accessibilityLiveRegion="polite">{fallo}</Texto> : null}

      {tarea.copiaPendiente ? (
        <View style={{ gap: 8 }}>
          {fallido ? (
            <>
              <Boton titulo={verComprobacion ? "Ocultar lo que falló" : "Ver qué falló"} tipo="fuerte" onPress={() => setVerComprobacion((x) => !x)} ancho />
              <Boton titulo="Descartar" tipo="contorno" ocupado={ocupada === "descartando"} desactivado={!!ocupada} onPress={() => setConfirmar("descartar")} ancho />
              {hayQueAplicar ? <Boton titulo="Aplicar igualmente, aunque no pasó" tipo="contorno" ocupado={ocupada === "aplicando"} desactivado={!!ocupada} onPress={() => setConfirmar("aplicar")} ancho /> : null}
            </>
          ) : (
            <>
              {hayQueAplicar ? <Boton titulo={tituloAplicar} tipo="vivo" ocupado={ocupada === "aplicando"} desactivado={!!ocupada} onPress={() => setConfirmar("aplicar")} ancho /> : null}
              {cargada && n === 0 ? <Texto suave>No hay cambios que aplicar: Esme no dejó ningún fichero distinto.</Texto> : null}
              <Boton titulo="Descartar" tipo="contorno" ocupado={ocupada === "descartando"} desactivado={!!ocupada} onPress={() => setConfirmar("descartar")} ancho />
            </>
          )}
        </View>
      ) : null}

      <Confirmar
        visible={confirmar === "aplicar"} titulo="¿Aplicar a tu carpeta?" tipo={fallido ? "relleno" : "vivo"} si={fallido ? "Sí, aplicar igualmente" : "Sí, aplicar"} no="Todavía no"
        texto={textoDeAplicar(sello, n)}
        alSi={() => { void ejecutar("aplicar"); }} alNo={() => setConfirmar(undefined)} />
      <Confirmar
        visible={confirmar === "descartar"} titulo="¿Descartar el resultado?" tipo="fuerte" si="Sí, descartar" no="No, déjalo"
        texto="Se borra la copia en la que trabajó Esme. Tu carpeta se queda como está."
        alSi={() => { void ejecutar("descartar"); }} alNo={() => setConfirmar(undefined)} />
    </View>
  );
}
