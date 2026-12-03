// Esme v4 — Hook de estado y streaming SSE real (hilos, proyectos, artefactos v1→v2, comparación ×2 y ramas).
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
  type ClienteV4,
  type EstadoV4,
  type EventoStreamV4,
  type HiloResumenV4,
  type MensajeV4,
  type ProyectoV4,
  type TemaV4,
} from "./cliente-v4";
import type { VistaPrincipalV4 } from "./componentes/BarraLateralV4";
import type { AdjuntoV4 } from "./componentes/CompositorV4";
import type { EstadoComparacionV4 } from "./componentes/HiloMensajesV4";
import type { ArtefactoPanelV4 } from "./componentes/PanelArtefactoV4";

const CLAVE_TEMA_V4 = "esme.v4.tema";
const TEMAS_VALIDOS = new Set<TemaV4>(["obsidiana", "piedra", "papel"]);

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
  const [estado, setEstado] = useState<EstadoV4>(() => crearEstadoSinConexionV4());
  const [hilos, setHilos] = useState<readonly HiloResumenV4[]>([]);
  const [hiloActivoId, setHiloActivoId] = useState<string | null>(null);
  const [mensajes, setMensajes] = useState<readonly MensajeV4[]>([]);
  const [proyectos, setProyectos] = useState<readonly ProyectoV4[]>([]);
  const [proyectoActivoId, setProyectoActivoId] = useState<string | null>(null);
  const [artefactos, setArtefactos] = useState<readonly ArtefactoV4[]>([]);
  const [panelArtefacto, setPanelArtefacto] = useState<ArtefactoPanelV4 | null>(null);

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
  const [generando, setGenerando] = useState(false);
  const [ajustesAbiertos, setAjustesAbiertos] = useState(false);
  const [tabAjustes, setTabAjustes] = useState<"proveedores" | "apariencia" | "gasto">("proveedores");
  const [paletaAbierta, setPaletaAbierta] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const genRef = useRef(0);

  useEffect(() => {
    if (typeof document !== "undefined") document.documentElement.dataset.temaV4 = tema;
    try { window.localStorage.setItem(CLAVE_TEMA_V4, tema); } catch { /* sin storage */ }
  }, [tema]);

  const refrescarTodo = useCallback(async () => {
    const gen = ++genRef.current;
    const [est, h, p, a] = await Promise.all([
      cliente.obtenerEstado(),
      cliente.listarHilos(),
      cliente.listarProyectos(),
      cliente.listarArtefactos(),
    ]);
    if (gen !== genRef.current) return;
    setEstado(est);
    if (h.ok) setHilos(h.hilos);
    if (p.ok) setProyectos(p.proyectos);
    if (a.ok) setArtefactos(a.artefactos);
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

  const abrirArtefactoEnPanel = useCallback((art: ArtefactoV4) => {
    setPanelArtefacto((prev) => {
      if (prev && (prev.id === art.id || prev.titulo === art.titulo)) {
        const ultima = prev.versiones[prev.versiones.length - 1];
        if (ultima && ultima.codigo === art.codigo) {
          if (art.vistaUrl && !ultima.vistaUrl) {
            return {
              ...prev,
              versiones: prev.versiones.map((v) => (v.version === ultima.version ? { ...v, vistaUrl: art.vistaUrl } : v)),
            };
          }
          return prev;
        }
        const ver = (ultima?.version ?? 0) + 1;
        return {
          ...prev,
          versionActiva: ver,
          versiones: [...prev.versiones, { version: ver, codigo: art.codigo, lenguaje: art.lenguaje, tipo: art.tipo, vistaUrl: art.vistaUrl }],
        };
      }
      return {
        id: art.id,
        titulo: art.titulo,
        tipo: art.tipo,
        lenguaje: art.lenguaje,
        versionActiva: art.version ?? 1,
        versiones: [{ version: art.version ?? 1, codigo: art.codigo, lenguaje: art.lenguaje, tipo: art.tipo, vistaUrl: art.vistaUrl }],
      };
    });
    setVista("chats");
  }, []);

  const seleccionarHilo = useCallback(async (id: string) => {
    setVista("chats");
    setHiloActivoId(id);
    setComparacion(null);
    const res = await cliente.obtenerHilo(id);
    if (res.ok) {
      setMensajes(res.mensajes);
      if (res.hilo?.proyectoId !== undefined) setProyectoActivoId(res.hilo.proyectoId ?? null);
    }
  }, [cliente]);

  const nuevoChat = useCallback(() => {
    abortRef.current?.abort();
    setGenerando(false);
    setVista("chats");
    setHiloActivoId(null);
    setMensajes([]);
    setComparacion(null);
    setPanelArtefacto(null);
    textareaRef.current?.focus();
  }, []);

  const ejecutarStreamUnico = useCallback(
    async (texto: string, opts?: { readonly modeloOverride?: string; readonly hiloOverride?: string | null }) => {
      const idUser = `u-${Date.now()}`;
      const idAsist = `a-${Date.now() + 1}`;
      const mod = opts?.modeloOverride ?? modeloId;
      const hiloObj = opts?.hiloOverride !== undefined ? opts.hiloOverride : hiloActivoId;
      const adjEnviar = adjuntos.map((a) => ({ nombre: a.nombre, contenido: a.contenido }));

      setMensajes((prev) => [
        ...prev,
        { id: idUser, rol: "usuario", contenido: texto },
        { id: idAsist, rol: "asistente", contenido: "", modeloId: mod, esfuerzoId },
      ]);
      setBorrador("");
      setAdjuntos([]);
      setGenerando(true);

      const ctrl = new AbortController();
      abortRef.current = ctrl;

      const aplicarEvento = (ev: EventoStreamV4) => {
        if (ev.tipo === "inicio") {
          if (ev.datos.hiloId) setHiloActivoId(ev.datos.hiloId);
          setMensajes((prev) =>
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
        setMensajes((prev) => {
          const idx = prev.length - 1;
          const actual = prev[idx];
          if (!actual || actual.rol !== "asistente") return prev;
          const copia = [...prev];
          if (ev.tipo === "pensamiento") {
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
            abrirArtefactoEnPanel(ev.datos.artefacto);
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
        setGenerando(false);
        abortRef.current = null;
        void refrescarTodo();
      }
    },
    [abrirArtefactoEnPanel, adjuntos, cliente, esfuerzoId, hiloActivoId, modeloId, proyectoActivoId, refrescarTodo, webActiva],
  );

  const ejecutarComparacion = useCallback(
    async (texto: string) => {
      const mA = estado.modelos.find((m) => m.id === modeloId) ?? estado.modelos[0]!;
      const mB = estado.modelos.find((m) => m.id === modeloCompararId) ?? estado.modelos[1] ?? mA;
      setBorrador("");
      setGenerando(true);
      setComparacion({
        prompt: texto,
        a: { modeloId: mA.id, nombre: mA.nombre, contenido: "", pensamiento: "", uso: null, terminada: false },
        b: { modeloId: mB.id, nombre: mB.nombre, contenido: "", pensamiento: "", uso: null, terminada: false },
      });
      const ctrl = new AbortController();
      abortRef.current = ctrl;

      const lanzar = (lado: "a" | "b", modId: string) =>
        cliente.streamChat(
          {
            mensaje: texto,
            modeloId: modId,
            esfuerzoId: resolverEsfuerzoValidoDeModelo(lado === "a" ? mA : mB, lado === "a" ? esfuerzoId : undefined).id,
            proyectoId: proyectoActivoId ?? undefined,
            habilitarWeb: webActiva,
            soloComparar: true,
          },
          (ev) => {
            setComparacion((prev) => {
              if (!prev) return prev;
              const col = prev[lado];
              let next = col;
              if (ev.tipo === "delta") next = { ...col, contenido: col.contenido + ev.datos.texto };
              else if (ev.tipo === "pensamiento") next = { ...col, pensamiento: col.pensamiento + ev.datos.texto };
              else if (ev.tipo === "uso") next = { ...col, uso: ev.datos };
              else if (ev.tipo === "error") next = { ...col, error: ev.datos.mensaje, terminada: true };
              else if (ev.tipo === "sin_credenciales") next = { ...col, sinCredenciales: ev.datos.mensaje, terminada: true };
              else if (ev.tipo === "fin") next = { ...col, terminada: true };
              return { ...prev, [lado]: next };
            });
          },
          ctrl.signal,
        );

      try {
        await Promise.all([lanzar("a", mA.id), lanzar("b", mB.id)]);
      } finally {
        setGenerando(false);
        abortRef.current = null;
      }
    },
    [cliente, esfuerzoId, estado.modelos, modeloCompararId, modeloId, proyectoActivoId, webActiva],
  );

  const enviarMensaje = (override?: string) => {
    const limpio = (override ?? borrador).trim();
    if (!limpio && adjuntos.length === 0) return;
    const texto = limpio || `Analiza los archivos adjuntos (${adjuntos.map((a) => a.nombre).join(", ")}).`;
    setVista("chats");
    if (compararActivo) void ejecutarComparacion(texto);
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
    const sig = (panelArtefacto.versiones[panelArtefacto.versiones.length - 1]?.version ?? 1) + 1;
    setPanelArtefacto((p) =>
      p
        ? { ...p, versionActiva: sig, versiones: [...p.versiones, { version: sig, codigo: nuevoCodigo, lenguaje: p.lenguaje, tipo: p.tipo }] }
        : null,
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
            setPanelArtefacto((p) =>
              p ? { ...p, versiones: p.versiones.map((v) => (v.version === sig ? { ...v, vistaUrl: url } : v)) } : null,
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
    estado,
    hilos, setHilos,
    hiloActivoId, setHiloActivoId,
    hiloActual, ramasHilo, porcentajeContexto,
    mensajes, setMensajes,
    proyectos, setProyectos,
    proyectoActivoId, setProyectoActivoId, proyectoActivo,
    artefactos,
    panelArtefacto, setPanelArtefacto,
    modeloId, setModeloId, esfuerzoId, seleccionarModelo,
    compararActivo, setCompararActivo, modeloCompararId, setModeloCompararId, comparacion, setComparacion,
    webActiva, setWebActiva,
    borrador, setBorrador,
    adjuntos, setAdjuntos,
    busquedaHilos, setBusquedaHilos,
    generando,
    ajustesAbiertos, setAjustesAbiertos, tabAjustes, setTabAjustes,
    paletaAbierta, setPaletaAbierta,
    textareaRef,
    detener: () => abortRef.current?.abort(),
    invalidarRefresco,
    refrescarTodo,
    abrirArtefactoEnPanel,
    abrirCodigoComoArtefacto,
    guardarNuevaVersionArtefacto,
    seleccionarHilo,
    nuevoChat,
    ejecutarStreamUnico,
    enviarMensaje,
  };
}
