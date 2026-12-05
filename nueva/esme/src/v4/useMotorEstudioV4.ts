// Esme v4.3 — Hook de estado concurrente multi-hilo + streaming SSE real:
// streams paralelos por hilo sin abortar al cambiar, Dock de actividad, Consejo ×2/×3 + Síntesis,
// Mapa de Ramas, Modos de Espacio, Artefactos multi-pestaña + edición directa y Memoria Portable.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  cargarModeloPreferido,
  guardarModeloPreferido,
  resolverEsfuerzoValidoDeModelo,
} from "../v3/catalogo-modelos-ui";
import {
  crearClienteV4,
  crearEstadoSinConexionV4,
  type ArtefactoV4,
  type CategoriaMemoriaV4,
  type ClienteV4,
  type EstadoV4,
  type EventoStreamV4,
  type HiloResumenV4,
  type MemoriaPortableV4,
  type MensajeV4,
  type ProyectoV4,
  type TemaV4,
} from "./cliente-v4";
import type { VistaPrincipalV4 } from "./componentes/BarraLateralV4";
import type { AdjuntoV4 } from "./componentes/CompositorV4";
import type { StreamEnCursoV4 } from "./componentes/DockActividadV4";
import type { ColumnaComparacionV4, EstadoComparacionV4, LadoComparacionV4 } from "./componentes/HiloMensajesV4";
import type { PestanaAjustesV4 } from "./componentes/ModalAjustesV4";
import type { ArtefactoPanelV4 } from "./componentes/PanelArtefactoV4";

export type ModoEspacioV4 = "enfoque" | "estudio" | "consejo" | "mapa" | "roam";

const CLAVE_TEMA_V4 = "esme.v4.tema";
const TEMAS_VALIDOS = new Set<TemaV4>(["obsidiana", "piedra", "papel", "halftone"]);

function leerTemaInicialV4(): TemaV4 {
  try {
    const raw = typeof window !== "undefined" ? window.localStorage.getItem(CLAVE_TEMA_V4) : null;
    if (raw && TEMAS_VALIDOS.has(raw as TemaV4)) return raw as TemaV4;
  } catch { /* sin storage */ }
  return "obsidiana";
}

export function useMotorEstudioV4(clienteProp?: ClienteV4, temaInicial?: TemaV4) {
  const cliente = useMemo(() => clienteProp ?? crearClienteV4(), [clienteProp]);
  const [tema, setTema] = useState<TemaV4>(() => temaInicial ?? leerTemaInicialV4());
  const [barraAbierta, setBarraAbierta] = useState(true);
  const [vista, setVista] = useState<VistaPrincipalV4>("chats");
  const [modoEspacio, setModoEspacioEstado] = useState<ModoEspacioV4>("estudio");
  const [estado, setEstado] = useState<EstadoV4>(() => crearEstadoSinConexionV4());
  const [hilos, setHilos] = useState<readonly HiloResumenV4[]>([]);
  const [hiloActivoId, setHiloActivoId] = useState<string | null>(null);
  const [mensajes, setMensajes] = useState<readonly MensajeV4[]>([]);
  const [proyectos, setProyectos] = useState<readonly ProyectoV4[]>([]);
  const [proyectoActivoId, setProyectoActivoId] = useState<string | null>(null);
  const [artefactos, setArtefactos] = useState<readonly ArtefactoV4[]>([]);
  const [memorias, setMemorias] = useState<readonly MemoriaPortableV4[]>([]);
  const [artefactosAbiertos, setArtefactosAbiertos] = useState<readonly ArtefactoPanelV4[]>([]);
  const [artefactoActivoId, setArtefactoActivoId] = useState<string | null>(null);
  const [streamsActivos, setStreamsActivos] = useState<Readonly<Record<string, StreamEnCursoV4>>>({});

  const prefMod = useMemo(() => cargarModeloPreferido(), []);
  const [modeloId, setModeloId] = useState<string>(prefMod?.modeloId ?? "esme/auto");
  const [esfuerzoId, setEsfuerzoId] = useState<string>(prefMod?.esfuerzoId ?? "equilibrado");
  const [compararActivo, setCompararActivo] = useState(false);
  const [modeloCompararId, setModeloCompararId] = useState("openai/gpt-4.1");
  const [comparacion, setComparacion] = useState<EstadoComparacionV4 | null>(null);
  const [webActiva, setWebActiva] = useState(false);
  const [borrador, setBorrador] = useState("");
  const [adjuntos, setAdjuntos] = useState<readonly AdjuntoV4[]>([]);
  const [busquedaHilos, setBusquedaHilos] = useState("");
  const [comparandoActivo, setComparandoActivo] = useState(false);
  const [ajustesAbiertos, setAjustesAbiertos] = useState(false);
  const [tabAjustes, setTabAjustes] = useState<PestanaAjustesV4>("proveedores");
  const [paletaAbierta, setPaletaAbierta] = useState(false);

  const abortadoresRef = useRef<Map<string, AbortController>>(new Map());
  const mensajesPorClaveRef = useRef<Map<string, readonly MensajeV4[]>>(new Map());
  const claveVistaActivaRef = useRef<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const genRef = useRef(0);

  const panelArtefacto = useMemo(
    () => artefactosAbiertos.find((a) => a.id === artefactoActivoId) ?? artefactosAbiertos[0] ?? null,
    [artefactosAbiertos, artefactoActivoId],
  );

  const listaStreamsActivos = useMemo(() => Object.values(streamsActivos), [streamsActivos]);
  const hilosEnCursoIds = useMemo(
    () => new Set(listaStreamsActivos.map((s) => s.hiloId).filter((id): id is string => Boolean(id))),
    [listaStreamsActivos],
  );
  const generando = useMemo(() => {
    if (comparandoActivo) return true;
    const claveVista = claveVistaActivaRef.current;
    if (hiloActivoId && listaStreamsActivos.some((s) => s.hiloId === hiloActivoId || s.clave === hiloActivoId)) return true;
    if (claveVista && streamsActivos[claveVista]) return true;
    return false;
  }, [comparandoActivo, hiloActivoId, listaStreamsActivos, streamsActivos]);

  useEffect(() => {
    if (typeof document !== "undefined") document.documentElement.dataset.temaV4 = tema;
    try { window.localStorage.setItem(CLAVE_TEMA_V4, tema); } catch { /* sin storage */ }
  }, [tema]);

  const refrescarTodo = useCallback(async () => {
    const gen = ++genRef.current;
    const [est, h, p, a, mem] = await Promise.all([
      cliente.obtenerEstado(),
      cliente.listarHilos(),
      cliente.listarProyectos(),
      cliente.listarArtefactos(),
      cliente.listarMemorias(),
    ]);
    if (gen !== genRef.current) return;
    setEstado(est);
    if (h.ok) setHilos(h.hilos);
    if (p.ok) setProyectos(p.proyectos);
    if (a.ok) setArtefactos(a.artefactos);
    if (mem.ok) setMemorias(mem.memorias);
  }, [cliente]);

  const invalidarRefresco = useCallback(() => {
    genRef.current += 1;
  }, []);

  useEffect(() => {
    void refrescarTodo();
  }, [refrescarTodo]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setBarraAbierta((v) => !v);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletaAbierta((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const setModoEspacio = useCallback((modo: ModoEspacioV4) => {
    setModoEspacioEstado(modo);
    if (modo === "enfoque") {
      setBarraAbierta(false);
      setCompararActivo(false);
      setVista("chats");
    } else if (modo === "estudio") {
      setBarraAbierta(true);
      setCompararActivo(false);
      setVista("chats");
    } else if (modo === "consejo") {
      setVista("chats");
      setCompararActivo(true);
      textareaRef.current?.focus();
    } else if (modo === "mapa" || modo === "roam") {
      setVista("chats");
    }
  }, []);

  const abrirArtefactoEnPanel = useCallback((art: ArtefactoV4) => {
    let destinoId = art.id;
    setArtefactosAbiertos((lista) => {
      const idx = lista.findIndex((x) => x.id === art.id || x.titulo === art.titulo);
      if (idx >= 0) {
        const prev = lista[idx]!;
        destinoId = prev.id;
        const ultima = prev.versiones[prev.versiones.length - 1];
        if (ultima && ultima.codigo === art.codigo) {
          if (art.vistaUrl && !ultima.vistaUrl) {
            const actualizado: ArtefactoPanelV4 = {
              ...prev,
              versiones: prev.versiones.map((v) => (v.version === ultima.version ? { ...v, vistaUrl: art.vistaUrl } : v)),
            };
            return lista.map((x, i) => (i === idx ? actualizado : x));
          }
          return lista;
        }
        const ver = (ultima?.version ?? 0) + 1;
        const actualizado: ArtefactoPanelV4 = {
          ...prev,
          versionActiva: ver,
          versiones: [...prev.versiones, { version: ver, codigo: art.codigo, lenguaje: art.lenguaje, tipo: art.tipo, vistaUrl: art.vistaUrl }],
        };
        return lista.map((x, i) => (i === idx ? actualizado : x));
      }
      const nuevo: ArtefactoPanelV4 = {
        id: art.id,
        titulo: art.titulo,
        tipo: art.tipo,
        lenguaje: art.lenguaje,
        versionActiva: art.version ?? 1,
        versiones: [{ version: art.version ?? 1, codigo: art.codigo, lenguaje: art.lenguaje, tipo: art.tipo, vistaUrl: art.vistaUrl }],
      };
      return [...lista.slice(-5), nuevo];
    });
    setArtefactoActivoId(destinoId);
    setVista("chats");
  }, []);

  const cambiarVersionArtefacto = useCallback((v: number) => {
    if (!panelArtefacto) return;
    setArtefactosAbiertos((lista) => lista.map((x) => (x.id === panelArtefacto.id ? { ...x, versionActiva: v } : x)));
  }, [panelArtefacto]);

  const cerrarPestanaArtefacto = useCallback((id: string) => {
    setArtefactosAbiertos((lista) => {
      const resto = lista.filter((x) => x.id !== id);
      setArtefactoActivoId((act) => (act === id ? resto[resto.length - 1]?.id ?? null : act));
      return resto;
    });
  }, []);

  const cerrarPanelArtefactos = useCallback(() => {
    setArtefactosAbiertos([]);
    setArtefactoActivoId(null);
  }, []);

  const seleccionarHilo = useCallback(async (id: string) => {
    setVista("chats");
    if (modoEspacio === "mapa") setModoEspacioEstado("estudio");
    claveVistaActivaRef.current = id;
    setHiloActivoId(id);
    setComparacion(null);
    const bufferEnVivo = mensajesPorClaveRef.current.get(id);
    const tieneStreamVivo = Object.values(streamsActivos).some((s) => s.hiloId === id || s.clave === id);
    if (tieneStreamVivo && bufferEnVivo) {
      setMensajes(bufferEnVivo);
      return;
    }
    const res = await cliente.obtenerHilo(id);
    if (res.ok && claveVistaActivaRef.current === id) {
      mensajesPorClaveRef.current.set(id, res.mensajes);
      setMensajes(res.mensajes);
      if (res.hilo?.proyectoId !== undefined) setProyectoActivoId(res.hilo.proyectoId ?? null);
    }
  }, [cliente, modoEspacio, streamsActivos]);

  const abrirStreamDesdeDock = useCallback((clave: string, hiloId: string | null) => {
    setVista("chats");
    if (modoEspacio === "mapa") setModoEspacioEstado("estudio");
    const destino = hiloId ?? clave;
    claveVistaActivaRef.current = destino;
    setHiloActivoId(hiloId);
    setComparacion(null);
    const buf = mensajesPorClaveRef.current.get(destino) ?? mensajesPorClaveRef.current.get(clave);
    if (buf) setMensajes(buf);
    else if (hiloId) void seleccionarHilo(hiloId);
  }, [modoEspacio, seleccionarHilo]);

  // Concurrencia real: Nuevo chat JAMÁS aborta hilos corriendo en segundo plano
  const nuevoChat = useCallback(() => {
    setVista("chats");
    if (modoEspacio === "mapa") setModoEspacioEstado("estudio");
    claveVistaActivaRef.current = null;
    setHiloActivoId(null);
    setMensajes([]);
    setComparacion(null);
    setArtefactosAbiertos([]);
    setArtefactoActivoId(null);
    textareaRef.current?.focus();
  }, [modoEspacio]);

  const detener = useCallback((claveOverride?: string) => {
    if (claveOverride) {
      abortadoresRef.current.get(claveOverride)?.abort();
      return;
    }
    if (comparandoActivo) {
      abortadoresRef.current.get("__comparacion__")?.abort();
      return;
    }
    const claveVista = claveVistaActivaRef.current;
    if (claveVista && abortadoresRef.current.has(claveVista)) {
      abortadoresRef.current.get(claveVista)?.abort();
      return;
    }
    for (const [k, s] of Object.entries(streamsActivos)) {
      if (hiloActivoId && s.hiloId === hiloActivoId) {
        abortadoresRef.current.get(k)?.abort();
        return;
      }
    }
  }, [comparandoActivo, hiloActivoId, streamsActivos]);

  const guardarMemoria = useCallback(
    async (contenido: string, categoria: CategoriaMemoriaV4 = "decision", origenModelo?: string): Promise<boolean> => {
      invalidarRefresco();
      const r = await cliente.guardarMemoria({
        contenido,
        categoria,
        proyectoId: proyectoActivoId ?? null,
        origenModelo: origenModelo ?? modeloId,
      });
      if (r.ok && r.memoria) {
        setMemorias((prev) => [r.memoria!, ...prev.filter((m) => m.id !== r.memoria!.id)]);
        return true;
      }
      return false;
    },
    [cliente, invalidarRefresco, modeloId, proyectoActivoId],
  );

  const toggleMemoria = useCallback(
    async (id: string, activa: boolean) => {
      invalidarRefresco();
      const r = await cliente.actualizarMemoria(id, { activa });
      if (r.ok && r.memoria) setMemorias((prev) => prev.map((m) => (m.id === id ? r.memoria! : m)));
    },
    [cliente, invalidarRefresco],
  );

  const eliminarMemoria = useCallback(
    async (id: string) => {
      invalidarRefresco();
      const r = await cliente.eliminarMemoria(id);
      if (r.ok) setMemorias((prev) => prev.filter((m) => m.id !== id));
    },
    [cliente, invalidarRefresco],
  );

  const ejecutarStreamUnico = useCallback(
    async (texto: string, opts?: { readonly modeloOverride?: string; readonly hiloOverride?: string | null }) => {
      const idUser = `u-${Date.now()}`;
      const idAsist = `a-${Date.now() + 1}`;
      const mod = opts?.modeloOverride ?? modeloId;
      const modNombre = estado.modelos.find((x) => x.id === mod)?.nombre ?? mod;
      const hiloObj = opts?.hiloOverride !== undefined ? opts.hiloOverride : hiloActivoId;
      const adjEnviar = adjuntos.map((a) => ({ nombre: a.nombre, contenido: a.contenido }));

      const claveStream = hiloObj ?? `tmp-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
      let claveBuffer = claveStream;
      const previos = hiloObj ? (mensajesPorClaveRef.current.get(hiloObj) ?? mensajes) : [];
      const listaInicial: readonly MensajeV4[] = [
        ...previos,
        { id: idUser, rol: "usuario", contenido: texto },
        { id: idAsist, rol: "asistente", contenido: "", modeloId: mod, esfuerzoId },
      ];
      mensajesPorClaveRef.current.set(claveBuffer, listaInicial);
      claveVistaActivaRef.current = claveBuffer;
      setMensajes(listaInicial);
      setBorrador("");
      setAdjuntos([]);

      const ctrl = new AbortController();
      abortadoresRef.current.set(claveStream, ctrl);
      setStreamsActivos((prev) => ({
        ...prev,
        [claveStream]: {
          clave: claveStream,
          hiloId: hiloObj ?? null,
          titulo: texto.slice(0, 48),
          modeloNombre: modNombre,
          pasoActual: "Conectando…",
          iniciadoEnMs: Date.now(),
        },
      }));

      const actualizarBuffer = (fn: (actual: readonly MensajeV4[]) => readonly MensajeV4[]) => {
        const cur = mensajesPorClaveRef.current.get(claveBuffer) ?? [];
        const sig = fn(cur);
        mensajesPorClaveRef.current.set(claveBuffer, sig);
        if (claveVistaActivaRef.current === claveBuffer) setMensajes(sig);
      };

      const actualizarPaso = (paso: string, nuevoHiloId?: string) => {
        setStreamsActivos((prev) => {
          const item = prev[claveStream];
          if (!item) return prev;
          return { ...prev, [claveStream]: { ...item, pasoActual: paso, ...(nuevoHiloId ? { hiloId: nuevoHiloId } : {}) } };
        });
      };

      const aplicarEvento = (ev: EventoStreamV4) => {
        if (ev.tipo === "inicio") {
          const nuevoHid = ev.datos.hiloId;
          if (nuevoHid && nuevoHid !== claveBuffer) {
            const actualBuf = mensajesPorClaveRef.current.get(claveBuffer) ?? [];
            mensajesPorClaveRef.current.set(nuevoHid, actualBuf);
            mensajesPorClaveRef.current.delete(claveBuffer);
            const eraVisible = claveVistaActivaRef.current === claveBuffer;
            claveBuffer = nuevoHid;
            if (eraVisible) {
              claveVistaActivaRef.current = nuevoHid;
              setHiloActivoId(nuevoHid);
            }
          }
          actualizarPaso("Generando…", nuevoHid || undefined);
          actualizarBuffer((prev) =>
            prev.map((m) =>
              m.id === idAsist
                ? { ...m, id: ev.datos.mensajeAsistenteId || m.id, proveedor: ev.datos.proveedor, modeloId: ev.datos.modeloId, esfuerzoId: ev.datos.esfuerzoId }
                : m.id === idUser && ev.datos.mensajeUsuarioId
                  ? { ...m, id: ev.datos.mensajeUsuarioId }
                  : m,
            ),
          );
          return;
        }
        if (ev.tipo === "pensamiento") actualizarPaso("Razonando…");
        else if (ev.tipo === "herramienta_inicio") actualizarPaso(`Ejecutando ${ev.datos.nombre}…`);
        else if (ev.tipo === "delta") actualizarPaso("Escribiendo respuesta…");

        actualizarBuffer((prev) => {
          const idx = prev.length - 1;
          const actual = prev[idx];
          if (!actual || actual.rol !== "asistente") return prev;
          const copia = [...prev];
          if (ev.tipo === "memoria_usada") {
            copia[idx] = { ...actual, memoriasUsadas: ev.datos.items };
          } else if (ev.tipo === "pensamiento") {
            copia[idx] = { ...actual, pensamiento: (actual.pensamiento ?? "") + ev.datos.texto };
          } else if (ev.tipo === "delta") {
            copia[idx] = { ...actual, contenido: actual.contenido + ev.datos.texto };
          } else if (ev.tipo === "herramienta_inicio") {
            copia[idx] = {
              ...actual,
              herramientas: [...(actual.herramientas ?? []), { id: ev.datos.id, nombre: ev.datos.nombre, resumen: ev.datos.resumen, estado: "ejecutando" }],
            };
          } else if (ev.tipo === "herramienta_resultado") {
            const lista = (actual.herramientas ?? []).map((h) =>
              h.id === ev.datos.id
                ? { ...h, estado: ev.datos.ok ? ("ok" as const) : ("error" as const), resumen: ev.datos.resumen, citas: ev.datos.citas, salida: ev.datos.salida }
                : h,
            );
            copia[idx] = { ...actual, herramientas: lista };
          } else if (ev.tipo === "artefacto") {
            copia[idx] = { ...actual, artefacto: ev.datos.artefacto };
            if (claveVistaActivaRef.current === claveBuffer) abrirArtefactoEnPanel(ev.datos.artefacto);
            setArtefactos((arts) => [ev.datos.artefacto, ...arts.filter((x) => x.id !== ev.datos.artefacto.id)]);
          } else if (ev.tipo === "uso") {
            copia[idx] = { ...actual, uso: ev.datos };
          } else if (ev.tipo === "sin_credenciales") {
            copia[idx] = { ...actual, sinCredenciales: ev.datos };
          } else if (ev.tipo === "error") {
            copia[idx] = { ...actual, error: ev.datos.mensaje };
          }
          return copia;
        });
      };

      try {
        await cliente.streamChat(
          {
            hiloId: hiloObj ?? undefined,
            mensaje: texto,
            modeloId: mod,
            esfuerzoId,
            proyectoId: proyectoActivoId ?? undefined,
            habilitarWeb: webActiva,
            adjuntos: adjEnviar.length > 0 ? adjEnviar : undefined,
          },
          aplicarEvento,
          ctrl.signal,
        );
      } finally {
        abortadoresRef.current.delete(claveStream);
        setStreamsActivos((prev) => {
          const copia = { ...prev };
          delete copia[claveStream];
          return copia;
        });
        void refrescarTodo();
      }
    },
    [abrirArtefactoEnPanel, adjuntos, cliente, esfuerzoId, estado.modelos, hiloActivoId, mensajes, modeloId, proyectoActivoId, refrescarTodo, webActiva],
  );

  const lanzarColumnaComparacion = useCallback(
    (lado: LadoComparacionV4, texto: string, modId: string, signal: AbortSignal) => {
      const modObj = estado.modelos.find((m) => m.id === modId) ?? estado.modelos[0]!;
      return cliente.streamChat(
        {
          mensaje: texto,
          modeloId: modObj.id,
          esfuerzoId: resolverEsfuerzoValidoDeModelo(modObj, lado === "a" ? esfuerzoId : undefined).id,
          proyectoId: proyectoActivoId ?? undefined,
          habilitarWeb: webActiva,
          soloComparar: true,
        },
        (ev) => {
          setComparacion((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              columnas: prev.columnas.map((col) => {
                if (col.lado !== lado) return col;
                if (ev.tipo === "delta") return { ...col, contenido: col.contenido + ev.datos.texto };
                if (ev.tipo === "pensamiento") return { ...col, pensamiento: col.pensamiento + ev.datos.texto };
                if (ev.tipo === "uso") return { ...col, uso: ev.datos };
                if (ev.tipo === "error") return { ...col, error: ev.datos.mensaje, terminada: true };
                if (ev.tipo === "sin_credenciales") return { ...col, sinCredenciales: ev.datos.mensaje, terminada: true };
                if (ev.tipo === "fin") return { ...col, terminada: true };
                return col;
              }),
            };
          });
        },
        signal,
      );
    },
    [cliente, esfuerzoId, estado.modelos, proyectoActivoId, webActiva],
  );

  const ejecutarComparacion = useCallback(
    async (texto: string, segundoModeloOverride?: string, incluirTercero = false) => {
      const mA = estado.modelos.find((m) => m.id === modeloId) ?? estado.modelos[0]!;
      const idB = segundoModeloOverride ?? modeloCompararId;
      const mB = estado.modelos.find((m) => m.id === idB && m.id !== mA.id) ?? estado.modelos.find((m) => m.id !== mA.id) ?? mA;
      const cols: ColumnaComparacionV4[] = [
        { lado: "a", modeloId: mA.id, nombre: mA.nombre, contenido: "", pensamiento: "", uso: null, terminada: false },
        { lado: "b", modeloId: mB.id, nombre: mB.nombre, contenido: "", pensamiento: "", uso: null, terminada: false },
      ];
      if (incluirTercero) {
        const casasUsadas = new Set([mA.casa, mB.casa, "esme"]);
        const mC =
          estado.modelos.find((m) => !casasUsadas.has(m.casa) && m.estadoConexion !== "sin-conectar") ??
          estado.modelos.find((m) => m.id !== mA.id && m.id !== mB.id && m.casa !== "esme" && m.estadoConexion !== "sin-conectar") ??
          estado.modelos.find((m) => m.id !== mA.id && m.id !== mB.id && m.casa !== "esme");
        if (mC) cols.push({ lado: "c", modeloId: mC.id, nombre: mC.nombre, contenido: "", pensamiento: "", uso: null, terminada: false });
      }
      setBorrador("");
      setComparandoActivo(true);
      setComparacion({ prompt: texto, columnas: cols });
      const ctrl = new AbortController();
      abortadoresRef.current.set("__comparacion__", ctrl);
      try {
        await Promise.all(cols.map((c) => lanzarColumnaComparacion(c.lado, texto, c.modeloId, ctrl.signal)));
      } finally {
        abortadoresRef.current.delete("__comparacion__");
        setComparandoActivo(false);
      }
    },
    [estado.modelos, lanzarColumnaComparacion, modeloCompararId, modeloId],
  );

  const agregarTercerModeloConsejo = useCallback(async () => {
    if (!comparacion || comparacion.columnas.length >= 3) return;
    const usados = new Set(comparacion.columnas.map((c) => c.modeloId));
    const casasUsadas = new Set(
      comparacion.columnas
        .map((c) => estado.modelos.find((m) => m.id === c.modeloId)?.casa)
        .filter((x): x is NonNullable<typeof x> => Boolean(x)),
    );
    casasUsadas.add("esme");
    const mC =
      estado.modelos.find((m) => !usados.has(m.id) && !casasUsadas.has(m.casa) && m.estadoConexion !== "sin-conectar") ??
      estado.modelos.find((m) => !usados.has(m.id) && m.casa !== "esme" && m.estadoConexion !== "sin-conectar") ??
      estado.modelos.find((m) => !usados.has(m.id) && m.casa !== "esme");
    if (!mC) return;
    const colC: ColumnaComparacionV4 = {
      lado: "c",
      modeloId: mC.id,
      nombre: mC.nombre,
      contenido: "",
      pensamiento: "",
      uso: null,
      terminada: false,
    };
    setComparacion((prev) => (prev && prev.columnas.length < 3 ? { ...prev, columnas: [...prev.columnas, colC] } : prev));
    const ctrl = new AbortController();
    abortadoresRef.current.set("__comparacion_c__", ctrl);
    setComparandoActivo(true);
    try {
      await lanzarColumnaComparacion("c", comparacion.prompt, mC.id, ctrl.signal);
    } finally {
      abortadoresRef.current.delete("__comparacion_c__");
      setComparandoActivo(false);
    }
  }, [comparacion, estado.modelos, lanzarColumnaComparacion]);

  const sintetizarComparacion = useCallback(() => {
    if (!comparacion) return;
    const listas = comparacion.columnas.filter((c) => c.contenido.trim());
    if (listas.length < 2) return;
    const promptOrig = comparacion.prompt;
    setComparacion(null);
    setCompararActivo(false);
    const bloques = listas.map((c) => `\n### Propuesta de ${c.nombre}\n${c.contenido.slice(0, 5_000)}`).join("\n");
    const instruccion = [
      `Sintetiza la mejor respuesta combinando los aportes verificados de ${listas.map((c) => c.nombre).join(", ")} para: «${promptOrig}».`,
      "Indica brevemente en qué coincidieron, dónde aportó valor único cada modelo y entrega la respuesta definitiva unificada.",
      bloques,
    ].join("\n");
    void ejecutarStreamUnico(instruccion);
  }, [comparacion, ejecutarStreamUnico]);

  const compararMensajeConOtroModelo = useCallback(
    (msgId: string) => {
      const idx = mensajes.findIndex((x) => x.id === msgId);
      const prevUser = idx > 0 ? mensajes[idx - 1] : null;
      if (!prevUser || prevUser.rol !== "usuario") return;
      const conectadoDistinto = estado.modelos.find((m) => m.id !== modeloId && m.estadoConexion !== "sin-conectar");
      const segundoId = conectadoDistinto?.id ?? estado.modelos.find((m) => m.id !== modeloId)?.id ?? modeloCompararId;
      setModeloCompararId(segundoId);
      void ejecutarComparacion(prevUser.contenido, segundoId);
    },
    [ejecutarComparacion, estado.modelos, mensajes, modeloCompararId, modeloId],
  );

  const bifurcarHiloDesdeMapa = useCallback(
    async (idOrigen: string) => {
      const resHilo = await cliente.obtenerHilo(idOrigen);
      const ultimoMsg = resHilo.ok && resHilo.mensajes.length > 0 ? resHilo.mensajes[resHilo.mensajes.length - 1] : null;
      if (ultimoMsg) {
        const ram = await cliente.ramificarHilo(idOrigen, ultimoMsg.id);
        if (ram.ok && ram.hilo) {
          await refrescarTodo();
          claveVistaActivaRef.current = ram.hilo.id;
          setHiloActivoId(ram.hilo.id);
          if (ram.mensajes) {
            mensajesPorClaveRef.current.set(ram.hilo.id, ram.mensajes);
            setMensajes(ram.mensajes);
          }
          setModoEspacioEstado("estudio");
          return;
        }
      }
      const orig = hilos.find((h) => h.id === idOrigen);
      const nuevo = await cliente.crearHilo({ titulo: `${orig?.titulo ?? "Hilo"} (rama)`, proyectoId: orig?.proyectoId ?? undefined, modeloId });
      if (nuevo.ok && nuevo.hilo) {
        await refrescarTodo();
        await seleccionarHilo(nuevo.hilo.id);
      }
    },
    [cliente, hilos, modeloId, refrescarTodo, seleccionarHilo],
  );

  const aplicarEdicionDirectaArtefacto = useCallback(
    (art: ArtefactoPanelV4, objetivo: string, instruccion: string) => {
      const ver = art.versiones.find((v) => v.version === art.versionActiva) ?? art.versiones[art.versiones.length - 1];
      if (!ver) return;
      const prompt = [
        `Edita quirúrgicamente el artefacto «${art.titulo}» (v${ver.version}) modificando solo la pieza señalada y preservando el resto intacto.`,
        `Pieza objetivo: ${objetivo}`,
        `Cambio solicitado: ${instruccion}`,
        `Devuelve el artefacto actualizado (${art.tipo}) mediante crear_artefacto.`,
        `\n\`\`\`${ver.lenguaje}\n${ver.codigo.slice(0, 12_000)}\n\`\`\``,
      ].join("\n");
      void ejecutarStreamUnico(prompt);
    },
    [ejecutarStreamUnico],
  );

  const enviarPromptAlConsejo = useCallback(
    (texto: string) => {
      setVista("chats");
      setModoEspacioEstado("consejo");
      setCompararActivo(true);
      void ejecutarComparacion(texto, undefined, true);
    },
    [ejecutarComparacion],
  );

  const enviarMensaje = (override?: string) => {
    const limpio = (override ?? borrador).trim();
    if (!limpio && adjuntos.length === 0) return;
    const texto = limpio || `Analiza los archivos adjuntos (${adjuntos.map((a) => a.nombre).join(", ")}).`;
    setVista("chats");
    if (modoEspacio === "mapa" || modoEspacio === "roam") setModoEspacioEstado("estudio");
    if (compararActivo || modoEspacio === "consejo") void ejecutarComparacion(texto, undefined, modoEspacio === "consejo");
    else void ejecutarStreamUnico(texto);
  };

  const seleccionarModelo = (m: string, e: string) => {
    setModeloId(m);
    setEsfuerzoId(e);
    guardarModeloPreferido({ modeloId: m, esfuerzoId: e });
  };

  const abrirCodigoComoArtefacto = (lang: string, codigo: string) => {
    const tipo: ArtefactoV4["tipo"] =
      lang === "svg" ? "svg-diagrama" : lang === "html" ? "html-interactivo" : lang === "md" || lang === "markdown" ? "documento-md" : "codigo";
    const art: ArtefactoV4 = { id: `cod-${Date.now()}`, titulo: `Vista ${lang.toUpperCase()}`, tipo, lenguaje: lang, codigo, version: 1 };
    abrirArtefactoEnPanel(art);
    if (estado.conectadoServidor && (tipo === "html-interactivo" || tipo === "svg-diagrama")) {
      void cliente.registrarArtefacto({ titulo: art.titulo, tipo, lenguaje: lang, codigo, hiloId: hiloActivoId ?? undefined }).then((r) => {
        if (r.ok && r.artefacto?.vistaUrl) abrirArtefactoEnPanel(r.artefacto);
      });
    }
  };

  const guardarNuevaVersionArtefacto = (nuevoCodigo: string) => {
    if (!panelArtefacto) return;
    const idTarget = panelArtefacto.id;
    const sig = (panelArtefacto.versiones[panelArtefacto.versiones.length - 1]?.version ?? 1) + 1;
    setArtefactosAbiertos((lista) =>
      lista.map((p) =>
        p.id === idTarget
          ? { ...p, versionActiva: sig, versiones: [...p.versiones, { version: sig, codigo: nuevoCodigo, lenguaje: p.lenguaje, tipo: p.tipo }] }
          : p,
      ),
    );
    if (estado.conectadoServidor) {
      void cliente
        .registrarArtefacto({
          titulo: panelArtefacto.titulo,
          tipo: panelArtefacto.tipo,
          lenguaje: panelArtefacto.lenguaje,
          codigo: nuevoCodigo,
          hiloId: hiloActivoId ?? undefined,
          versionBase: Math.max(1, sig - 1),
        })
        .then((r) => {
          const url = r.ok ? r.artefacto?.vistaUrl : undefined;
          if (url) {
            setArtefactosAbiertos((lista) =>
              lista.map((p) =>
                p.id === idTarget
                  ? { ...p, versiones: p.versiones.map((v) => (v.version === sig ? { ...v, vistaUrl: url } : v)) }
                  : p,
              ),
            );
          }
        });
    }
  };

  const hiloActual = useMemo(() => hilos.find((h) => h.id === hiloActivoId) ?? null, [hilos, hiloActivoId]);
  const ramasHilo = useMemo(() => {
    if (!hiloActual) return [];
    const raizId = hiloActual.padreHiloId ?? hiloActual.id;
    const relacionadas = hilos.filter((h) => h.id === raizId || h.padreHiloId === raizId);
    return relacionadas.length > 1 ? relacionadas : [];
  }, [hiloActual, hilos]);

  const porcentajeContexto = useMemo(() => {
    const chars = mensajes.reduce((acc, m) => acc + m.contenido.length + (m.pensamiento?.length ?? 0), 0);
    const mod = estado.modelos.find((m) => m.id === modeloId);
    const maxTokens = (mod?.contextoK ?? 200) * 1000;
    return Math.min(100, Math.round((chars / 4 / maxTokens) * 100));
  }, [estado.modelos, mensajes, modeloId]);

  const proyectoActivo = useMemo(
    () => proyectos.find((p) => p.id === proyectoActivoId) ?? null,
    [proyectos, proyectoActivoId],
  );

  return {
    cliente,
    tema, setTema,
    barraAbierta, setBarraAbierta,
    vista, setVista,
    modoEspacio, setModoEspacio,
    estado,
    hilos, setHilos,
    hiloActivoId, setHiloActivoId,
    hiloActual, ramasHilo, porcentajeContexto,
    mensajes, setMensajes,
    proyectos, setProyectos,
    proyectoActivoId, setProyectoActivoId, proyectoActivo,
    artefactos,
    memorias, guardarMemoria, toggleMemoria, eliminarMemoria,
    panelArtefacto, artefactosAbiertos,
    seleccionarPestanaArtefacto: setArtefactoActivoId,
    cerrarPestanaArtefacto,
    cerrarPanelArtefactos,
    cambiarVersionArtefacto,
    streamsActivos: listaStreamsActivos,
    hilosEnCursoIds,
    abrirStreamDesdeDock,
    modeloId, setModeloId, esfuerzoId, seleccionarModelo,
    compararActivo, setCompararActivo, modeloCompararId, setModeloCompararId, comparacion, setComparacion,
    agregarTercerModeloConsejo,
    webActiva, setWebActiva,
    borrador, setBorrador,
    adjuntos, setAdjuntos,
    busquedaHilos, setBusquedaHilos,
    generando,
    ajustesAbiertos, setAjustesAbiertos, tabAjustes, setTabAjustes,
    paletaAbierta, setPaletaAbierta,
    textareaRef,
    detener,
    invalidarRefresco,
    refrescarTodo,
    abrirArtefactoEnPanel,
    abrirCodigoComoArtefacto,
    guardarNuevaVersionArtefacto,
    aplicarEdicionDirectaArtefacto,
    seleccionarHilo,
    bifurcarHiloDesdeMapa,
    nuevoChat,
    ejecutarStreamUnico,
    sintetizarComparacion,
    compararMensajeConOtroModelo,
    enviarPromptAlConsejo,
    enviarMensaje,
  };
}
