// Qué salió de cada tarea: el sello de la comprobación, los ficheros que cambiaron, los avisos, y Aplicar o Descartar.
import { ChevronLeft, ChevronRight, FilePlus2, FilePen, FileX2 } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import type { CambioArchivo } from "../datos/cliente";
import type { DiferenciaVista } from "../logica/mando";
import { dinero, ESTADO_EN_LLANO, hace, SELLO_EN_LLANO } from "../logica/palabras";
import type { Sello as TipoSello, Tarea } from "../logica/tipos";
import { Boton } from "../ui/Boton";
import { Cifra } from "../ui/Cifra";
import { Confirmar } from "../ui/Confirmar";
import { Sello } from "../ui/Sello";
import { Tarjeta } from "../ui/Tarjeta";
import { Texto } from "../ui/Texto";
import { useTema } from "../ui/tema";

export const selloDe = (t: Tarea): TipoSello => t.veredicto?.sello ?? "sin-comprobar";

export function ListaRecibos({ tareas, abrir, ahora }: { tareas: readonly Tarea[]; abrir: (id: string) => void; ahora: number }) {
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
          <Tarjeta style={{ gap: 10 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Texto v="subtitulo" numberOfLines={3} style={{ flex: 1 }}>{tarea.titulo}</Texto>
              <ChevronRight size={20} color={t.tenue} />
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
              <Sello sello={selloDe(tarea)} />
              <Texto v="pie" suave>{ESTADO_EN_LLANO[tarea.estado]} · {hace(tarea.en, ahora)}</Texto>
            </View>
            {tarea.copiaPendiente ? <Texto v="pie" negrita>Espera tu decisión: aplicar o descartar</Texto> : null}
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
      <Texto v="mono" numberOfLines={2} style={{ flex: 1 }}>{c.ruta}</Texto>
      <Texto v="pie" suave>{texto}</Texto>
    </View>
  );
}

export function DetalleRecibo({ tarea, diferencia, cargar, aplicar, descartar, ocupada, volver, ahora }: {
  tarea: Tarea; diferencia: DiferenciaVista | undefined; cargar: () => void; aplicar: () => Promise<void>; descartar: () => Promise<void>;
  ocupada: "aplicando" | "descartando" | undefined; volver: () => void; ahora: number;
}) {
  const t = useTema();
  const [confirmar, setConfirmar] = useState<"aplicar" | "descartar" | undefined>();
  const [verParche, setVerParche] = useState(false);
  const [fallo, setFallo] = useState<string | undefined>();
  useEffect(() => { if (tarea.copiaPendiente && !diferencia) cargar(); }, [tarea.copiaPendiente, diferencia, cargar]);

  const sello = selloDe(tarea);
  const v = tarea.veredicto;
  const n = diferencia?.archivos.length ?? 0;
  const avisos = [...new Set([...(v?.avisos ?? []), ...(diferencia?.avisos ?? [])])];
  const ejecutar = async (que: "aplicar" | "descartar") => {
    setConfirmar(undefined); setFallo(undefined);
    try { await (que === "aplicar" ? aplicar() : descartar()); } catch { setFallo(que === "aplicar" ? "No se pudo aplicar. Puede que la carpeta haya cambiado o que no haya conexión con tu ordenador." : "No se pudo descartar. Comprueba la conexión con tu ordenador."); }
  };

  return (
    <View style={{ gap: 16 }}>
      <Pressable onPress={volver} accessibilityRole="button" accessibilityLabel="Volver a los recibos" style={{ flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44, alignSelf: "flex-start" }}>
        <ChevronLeft size={22} color={t.suave} /><Texto suave>Recibos</Texto>
      </Pressable>

      <View style={{ gap: 6 }}>
        <Texto v="titulo" accessibilityRole="header">{tarea.titulo}</Texto>
        <Texto v="pie" suave>{ESTADO_EN_LLANO[tarea.estado]} · {hace(tarea.en, ahora)}{tarea.carpeta ? ` · ${tarea.carpeta}` : ""}</Texto>
      </View>

      <Tarjeta style={{ gap: 10 }}>
        <Sello sello={sello} grande />
        <Texto>{v?.resumen || SELLO_EN_LLANO[sello].explica}</Texto>
        {v && v.comprobaciones.length > 0 ? (
          <View style={{ gap: 10, marginTop: 4 }}>
            {v.comprobaciones.map((c, i) => (
              <View key={`${c.nombre}-${i}`} style={{ gap: 2 }}>
                <Texto negrita>{c.paso ? "Pasó" : "No pasó"}: {c.nombre}</Texto>
                {c.orden ? <Texto v="mono" suave selectable>{c.orden}</Texto> : null}
                {c.origen ? <Texto v="pie" tenue>La orden salió de: {c.origen}</Texto> : null}
              </View>
            ))}
          </View>
        ) : sello === "sin-comprobar" ? <Texto v="pie" tenue>Nadie pudo comprobar este resultado con una orden de tu proyecto.</Texto> : null}
      </Tarjeta>

      {tarea.recibo?.textoFinal ? (
        <Tarjeta style={{ gap: 6 }}>
          <Texto v="etiqueta" suave>LO QUE DIJO ESME AL TERMINAR</Texto>
          <Texto selectable>{tarea.recibo.textoFinal}</Texto>
        </Tarjeta>
      ) : tarea.recibo?.error ? (
        <Tarjeta style={{ gap: 6 }}><Texto v="etiqueta" suave>QUÉ FALLÓ</Texto><Texto selectable>{tarea.recibo.error}</Texto></Tarjeta>
      ) : null}

      {tarea.recibo ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
          {tarea.recibo.costeUsd !== undefined ? <Cifra etiqueta="Coste" valor={dinero(tarea.recibo.costeUsd)} origen="Lo contó Esme al terminar; no es una factura" /> : null}
          <Cifra etiqueta="Veces que consultó a la IA" valor={String(tarea.recibo.llamadas)} origen="Contadas por Esme" />
        </View>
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
            <Boton titulo={verParche ? "Ocultar el cambio línea a línea" : "Ver el cambio línea a línea"} tipo="texto" onPress={() => setVerParche((x) => !x)} />
            {verParche ? (
              <View style={{ padding: 10, borderRadius: 10, backgroundColor: t.superficie2 }}>
                <Texto v="mono" selectable>{diferencia.parche}</Texto>
                {diferencia.truncado ? <Texto v="pie" tenue style={{ marginTop: 6 }}>Se cortó aquí: el cambio es más largo.</Texto> : null}
              </View>
            ) : null}
          </View>
        ) : null}
      </Tarjeta>

      {avisos.length > 0 ? (
        <Tarjeta style={{ gap: 6, borderColor: t.suave }} accessibilityRole="alert">
          <Texto v="etiqueta" suave>AVISOS</Texto>
          {avisos.map((a, i) => <Texto key={i}>• {a}</Texto>)}
        </Tarjeta>
      ) : null}

      {fallo ? <Texto suave accessibilityLiveRegion="polite">{fallo}</Texto> : null}

      {tarea.copiaPendiente ? (
        <View style={{ gap: 8 }}>
          <Boton titulo={n > 0 ? `Aplicar ${n === 1 ? "el cambio" : `los ${n} cambios`} a mi carpeta` : "Aplicar a mi carpeta"} tipo="fuerte" ocupado={ocupada === "aplicando"} desactivado={!!ocupada} onPress={() => setConfirmar("aplicar")} ancho />
          <Boton titulo="Descartar" tipo="contorno" ocupado={ocupada === "descartando"} desactivado={!!ocupada} onPress={() => setConfirmar("descartar")} ancho />
        </View>
      ) : null}

      <Confirmar
        visible={confirmar === "aplicar"} titulo="¿Aplicar a tu carpeta?" tipo="fuerte" si="Sí, aplicar" no="Todavía no"
        texto={`${sello === "comprobado" ? "Esto pasó la comprobación. " : sello === "no-paso" ? "Ojo: la comprobación no pasó. " : "Nadie lo ha comprobado. "}${n === 1 ? "1 fichero" : `${n} ficheros`} pasará a tu carpeta real, en tu ordenador.`}
        alSi={() => { void ejecutar("aplicar"); }} alNo={() => setConfirmar(undefined)} />
      <Confirmar
        visible={confirmar === "descartar"} titulo="¿Descartar el resultado?" tipo="fuerte" si="Sí, descartar" no="No, déjalo"
        texto="Se borra la copia en la que trabajó Esme. Tu carpeta se queda como está."
        alSi={() => { void ejecutar("descartar"); }} alNo={() => setConfirmar(undefined)} />
    </View>
  );
}
