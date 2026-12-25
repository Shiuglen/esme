import {
  AlertTriangle,
  ArrowRight,
  Bell,
  BookOpen,
  CheckCircle2,
  Clock,
  FileCheck2,
  HelpCircle,
  Layers,
  MessageSquare,
  RotateCcw,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Undo2,
} from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useState } from "react";
import { IconoCasa, type CasaIA } from "../IconosCasa";
import type {
  ClienteVivoV3,
  PistaEjecucionSuperacionV3,
  RespuestaSuperacionV3,
} from "../cliente-vivo";
import type { PaletaMundoEstudio } from "../paleta-estudio";
import {
  ETIQUETA_CLASE_CAPA,
  ETIQUETA_DISPOSICION,
  NOMBRE_PROVEEDOR_HUMANO,
  PLANTILLAS_OFICIALES_R19,
  componerCapasUI,
  modoSeguroUI,
  type DisposicionPlantillaV3,
  type PlantillaEstructuralV3,
  type ProveedorPlantillaV3,
} from "../plantillas-vivas";

export interface PropsVistaPlantillaActiva {
  readonly pal: PaletaMundoEstudio;
  /** Cliente vivo para disparar el ciclo real de superación de 4 fases (`POST /api/v3/superar`). */
  readonly cliente?: ClienteVivoV3;
  /** Ciclo de superación opcional inyectado desde otra vista (ej. «Ver en Estudio Multipista»). */
  readonly ultimaSuperacion?: RespuestaSuperacionV3 | null;
  /** Capas activas a componer (`base` < `plantilla` < `tuyo` < `empresa`). */
  readonly capas?: readonly PlantillaEstructuralV3[];
  /** Plantilla activa principal si se entrega individualmente. */
  readonly plantillaActiva?: PlantillaEstructuralV3;
  /** Catálogo disponible para alternar disposición o inspección en vivo. */
  readonly plantillasDisponibles?: readonly PlantillaEstructuralV3[];
  readonly pendientesNecesita?: number;
  readonly onCambiarPlantilla?: (plantilla: PlantillaEstructuralV3) => void;
  readonly onVolverEsmeDeSerie?: () => void;
  readonly onDeshacer?: () => void;
  readonly onAbrirNecesita?: () => void;
  readonly onAbrirTienda?: () => void;
  readonly onAbrirMesa?: () => void;
  readonly onEnviarPrompt?: (texto: string) => void;
}

// ---- Datos iniciales y adaptadores para las arquitecturas vivas ----

interface RespuestaParalelaLinea {
  readonly proveedor: ProveedorPlantillaV3;
  readonly rolEtiqueta: string;
  readonly postura: string;
  readonly evidencia: string;
  readonly tiempoSeg: string;
}

interface BloqueMultipista {
  readonly id: string;
  readonly inicioMs: number;
  readonly finMs: number;
  readonly tipo: "leer" | "probar" | "cambiar";
  readonly accion: string;
  readonly detalle: string;
}

interface PistaMultipista {
  readonly id: string;
  readonly etiqueta: string;
  readonly casa: CasaIA;
  readonly rol: string;
  readonly bloques: readonly BloqueMultipista[];
}

const PISTAS_MULTIPISTA_INICIALES: readonly PistaMultipista[] = [
  {
    id: "pista-claude",
    etiqueta: "Claude",
    casa: "anthropic",
    rol: "Autor principal",
    bloques: [
      {
        id: "cl-1",
        inicioMs: 0,
        finMs: 5000,
        tipo: "leer",
        accion: "Lee archivos del módulo en copia aislada",
        detalle: "Inspecciona 6 archivos y cruza el recuerdo del día 19 sobre formato de salida.",
      },
      {
        id: "cl-2",
        inicioMs: 5000,
        finMs: 13000,
        tipo: "cambiar",
        accion: "Aplica corrección respetando el formato acordado",
        detalle: "Edita 2 archivos en la copia sin alterar encabezados ni claves locales.",
      },
      {
        id: "cl-3",
        inicioMs: 14000,
        finMs: 18000,
        tipo: "probar",
        accion: "Verifica ajuste final tras aviso de Memoria",
        detalle: "Reconfirma que el bloque del segundo 11 mantiene el formato pedido el día 19.",
      },
    ],
  },
  {
    id: "pista-gemini",
    etiqueta: "Gemini",
    casa: "google",
    rol: "Contraste y casos borde",
    bloques: [
      {
        id: "ge-1",
        inicioMs: 0,
        finMs: 6000,
        tipo: "leer",
        accion: "Contrasta historial de fallos previos",
        detalle: "Detecta 3 casos límite de cuota agotada y tiempos de espera.",
      },
      {
        id: "ge-2",
        inicioMs: 7000,
        finMs: 14000,
        tipo: "probar",
        accion: "Ejecuta matriz de 14 casos en copia limpia",
        detalle: "Simula caídas de red, límites de cuota y caracteres acentuados.",
      },
    ],
  },
  {
    id: "pista-deepseek",
    etiqueta: "DeepSeek",
    casa: "deepseek",
    rol: "Ahorro y síntesis",
    bloques: [
      {
        id: "ds-1",
        inicioMs: 2000,
        finMs: 8000,
        tipo: "leer",
        accion: "Audita exceso de contexto y peso en fichas",
        detalle: "Identifica 2 piezas sin uso reciente que ahorran 38 % de fichas por llamada.",
      },
      {
        id: "ds-2",
        inicioMs: 9000,
        finMs: 15000,
        tipo: "cambiar",
        accion: "Compacta el recibo final con citas exactas",
        detalle: "Prepara el resumen verificable para lectura rápida en 10 segundos.",
      },
    ],
  },
  {
    id: "pista-prueba-ajena",
    etiqueta: "Prueba ajena",
    casa: "qwen",
    rol: "Verificador independiente",
    bloques: [
      {
        id: "pa-1",
        inicioMs: 11000,
        finMs: 15000,
        tipo: "probar",
        accion: "Revisión a ciegas desde otro proveedor",
        detalle: "Comprueba que ninguna clave privada salió de casa y que las 14 pruebas pasan.",
      },
      {
        id: "pa-2",
        inicioMs: 15000,
        finMs: 18000,
        tipo: "probar",
        accion: "Emite veredicto comprobado (9,6 / 10)",
        detalle: "0 regresiones detectadas; listo para aplicar o deshacer en un toque.",
      },
    ],
  },
];

interface NotaMargenEditorial {
  readonly numero: number;
  readonly titulo: string;
  readonly cuerpo: string;
  readonly origen: string;
  readonly fecha: string;
}

const NOTAS_MARGEN_INICIALES: readonly NotaMargenEditorial[] = [
  {
    numero: 1,
    titulo: "Regla de prueba ajena",
    cuerpo: "Las pruebas escritas por la misma IA que redactó el cambio detectaron menos de 1 de cada 10 errores reales; un lector de otro proveedor cazó 30 de 30.",
    origen: "Laboratorio Esme · medido",
    fecha: "24 nov 2026",
  },
  {
    numero: 2,
    titulo: "Recuerdo guardado",
    cuerpo: "Decisión de equipo: mantener español neutro de América en todo texto visible y plegar detalles técnicos fuera de la portada.",
    origen: "Memoria compartida",
    fecha: "19 nov 2026",
  },
  {
    numero: 3,
    titulo: "Cita de video [05:33]",
    cuerpo: "Solo conviene dividir trabajo en paralelo cuando los archivos no se pisan o cuando una IA distinta audita el resultado.",
    origen: "Radar de videos · cuarentena",
    fecha: "29 nov 2026",
  },
];

const ETIQUETA_ROL_PISTA: Readonly<Record<PistaEjecucionSuperacionV3["rol"], string>> = {
  autor: "Autor principal",
  contraste: "Contraste y bordes",
  sintesis: "Síntesis y ahorro",
  "juez-ajeno": "Juez ajeno",
};

function formatearNota(valor: number): string {
  return valor.toFixed(1).replace(".", ",");
}

function descripcionGeometria(tipo: BloqueMultipista["tipo"]): string {
  if (tipo === "leer") return "Leer (contorno)";
  if (tipo === "probar") return "Probar (discontinuo)";
  return "Cambiar (sólido)";
}

function pistasDesdeSuperacion(res: RespuestaSuperacionV3): readonly PistaMultipista[] {
  const porClave = new Map<string, PistaMultipista>();
  res.pistas.forEach((p, idx) => {
    const clave = `${p.rol}-${p.proveedor}`;
    const etiqueta =
      p.rol === "juez-ajeno"
        ? `Juez ajeno · ${NOMBRE_PROVEEDOR_HUMANO[p.proveedor]}`
        : NOMBRE_PROVEEDOR_HUMANO[p.proveedor];
    const bloque: BloqueMultipista = {
      id: `sup-blq-${idx + 1}`,
      inicioMs: Math.max(0, p.inicioMs),
      finMs: Math.max(p.inicioMs + 1, p.finMs),
      tipo: p.tipoTramo,
      accion: p.postura,
      detalle: p.hallazgoClave,
    };
    const existente = porClave.get(clave);
    if (existente) {
      porClave.set(clave, {
        ...existente,
        bloques: [...existente.bloques, bloque],
      });
    } else {
      porClave.set(clave, {
        id: `pista-${p.rol}-${p.proveedor}`,
        etiqueta,
        casa: p.proveedor,
        rol: ETIQUETA_ROL_PISTA[p.rol],
        bloques: [bloque],
      });
    }
  });
  return [...porClave.values()];
}

function respuestasParalelasDesdeSuperacion(
  res: RespuestaSuperacionV3 | null,
  consulta: string,
  proveedores: readonly ProveedorPlantillaV3[],
): readonly RespuestaParalelaLinea[] {
  if (res && res.ok && res.pistas.length > 0) {
    const principales = res.pistas.filter((p) => p.rol !== "juez-ajeno");
    const fuente = principales.length >= 2 ? principales.slice(0, 3) : res.pistas.slice(0, 3);
    return fuente.map((p) => {
      const seg = Math.max(0.1, (p.finMs - p.inicioMs) / 1000);
      return {
        proveedor: p.proveedor,
        rolEtiqueta: ETIQUETA_ROL_PISTA[p.rol],
        postura: p.postura,
        evidencia: p.hallazgoClave,
        tiempoSeg: `${seg.toFixed(1)} s`,
      };
    });
  }

  const activos: readonly ProveedorPlantillaV3[] =
    proveedores.length >= 3 ? proveedores.slice(0, 3) : ["anthropic", "google", "deepseek"];
  const resumenConsulta = consulta.trim() || "revisar el módulo de facturación antes de publicar";
  return activos.map((prov, idx) => {
    if (idx === 0) {
      return {
        proveedor: prov,
        rolEtiqueta: "Autor principal",
        postura: `Propone aislar el cálculo en una función pura y cubrir «${resumenConsulta}» con pruebas exactas en copia.`,
        evidencia: "Hecho medido: 14 pruebas verdes en copia aislada sin tocar archivos reales.",
        tiempoSeg: "4.2 s",
      };
    }
    if (idx === 1) {
      return {
        proveedor: prov,
        rolEtiqueta: "Contraste y bordes",
        postura: "Señala 2 casos límite con decimales y monedas distintas que conviene fijar antes de enviar a clientes.",
        evidencia: "Contraste con recuerdos previos: coincide con la política del 19 nov.",
        tiempoSeg: "3.6 s",
      };
    }
    return {
      proveedor: prov,
      rolEtiqueta: "Síntesis y ahorro",
      postura: "Confirma que no hace falta agregar dependencias nuevas y reduce el peso del recibo en un 34 %.",
      evidencia: "Verificación cruzada independiente: 0 regresiones ni fugas locales.",
      tiempoSeg: "2.9 s",
    };
  });
}

function notasMargenDesdeSuperacion(res: RespuestaSuperacionV3 | null): readonly NotaMargenEditorial[] {
  if (!res || !res.ok) return NOTAS_MARGEN_INICIALES;
  const notas: NotaMargenEditorial[] = [];
  let num = 1;
  for (const rec of res.recuerdosAplicados) {
    notas.push({
      numero: num,
      titulo: `Recuerdo aplicado #${num}`,
      cuerpo: rec,
      origen: "Memoria compartida",
      fecha: "Aplicado hoy",
    });
    num += 1;
  }
  const juezNombre = NOMBRE_PROVEEDOR_HUMANO[res.criticaJuezAjeno.proveedorJuez];
  for (const deb of res.criticaJuezAjeno.debilidadesCazadas) {
    notas.push({
      numero: num,
      titulo: `Crítica de ${juezNombre} (juez ajeno)`,
      cuerpo: deb,
      origen: `Verificación independiente · ${formatearNota(res.criticaJuezAjeno.puntuacionInicial)} → ${formatearNota(res.criticaJuezAjeno.puntuacionSuperada)}`,
      fecha: "En vivo",
    });
    num += 1;
  }
  if (res.leccionGuardadaEnMemoria) {
    notas.push({
      numero: num,
      titulo: "Lección guardada en Memoria",
      cuerpo: res.leccionGuardadaEnMemoria,
      origen: "Autoaprendizaje verificado",
      fecha: "Recién guardada",
    });
  }
  return notas.length > 0 ? notas : NOTAS_MARGEN_INICIALES;
}

/**
 * MOTOR CAMALEÓNICO DE PLANTILLA ACTIVA + SUPERACIÓN RECURSIVA (Rondas 19–20).
 *
 * Cambia los huesos completos de la pantalla según `disposicion` (`linea-recibo`,
 * `estudio-multipista`, `cuaderno-editorial`, `mesa-operativa`) y ejecuta en vivo
 * el ciclo de Superación de 4 fases (`Memoria → A varias → Juez Ajeno → Síntesis + Recibo`)
 * cuando el usuario envía una petición.
 */
export function VistaPlantillaActiva({
  pal,
  cliente,
  ultimaSuperacion = null,
  capas,
  plantillaActiva,
  plantillasDisponibles = PLANTILLAS_OFICIALES_R19,
  pendientesNecesita = 1,
  onCambiarPlantilla,
  onVolverEsmeDeSerie,
  onDeshacer,
  onAbrirNecesita,
  onAbrirTienda,
  onAbrirMesa,
  onEnviarPrompt,
}: PropsVistaPlantillaActiva): React.JSX.Element {
  const esmeBase = useMemo(
    () => plantillasDisponibles.find((p) => p.clase === "base") ?? PLANTILLAS_OFICIALES_R19[0]!,
    [plantillasDisponibles],
  );

  // Estado local opcional cuando se usa en modo autónomo sin controlador externo
  const [capasLocales, setCapasLocales] = useState<readonly PlantillaEstructuralV3[]>(() => {
    if (capas && capas.length > 0) return capas;
    if (plantillaActiva && plantillaActiva.id !== esmeBase.id) return [esmeBase, plantillaActiva];
    return [esmeBase];
  });

  const capasEfectivas = useMemo<readonly PlantillaEstructuralV3[]>(() => {
    if (capas && capas.length > 0) return capas;
    if (plantillaActiva) {
      return plantillaActiva.id === esmeBase.id ? [esmeBase] : [esmeBase, plantillaActiva];
    }
    return capasLocales;
  }, [capas, capasLocales, esmeBase, plantillaActiva]);

  const compuesta = useMemo(() => componerCapasUI(capasEfectivas), [capasEfectivas]);
  const disposicion: DisposicionPlantillaV3 = compuesta.disposicionActiva;
  const palabras = compuesta.efectivo.comoSeVe.palabras;

  // Estado del ciclo real de Superación Recursiva (Ronda 20)
  const [superacionActiva, setSuperacionActiva] = useState<RespuestaSuperacionV3 | null>(ultimaSuperacion);
  const [ejecutandoSuperacion, setEjecutandoSuperacion] = useState(false);
  const [errorSuperacion, setErrorSuperacion] = useState<string | null>(null);

  useEffect(() => {
    if (ultimaSuperacion && ultimaSuperacion.ok) {
      setSuperacionActiva(ultimaSuperacion);
    }
  }, [ultimaSuperacion]);

  // Estado interactivo compartido
  const [procedenciaAbierta, setProcedenciaAbierta] = useState(false);
  const [avisoAncla, setAvisoAncla] = useState<string | null>(null);

  // Estado arquitectura 1: `linea-recibo` («A varias»)
  const [pedidoLinea, setPedidoLinea] = useState(compuesta.efectivo.examen.tareaMuestra);
  const [pedidoEnviado, setPedidoEnviado] = useState(compuesta.efectivo.examen.tareaMuestra);
  const [reciboAplicado, setReciboAplicado] = useState(false);

  // Estado arquitectura 2: `estudio-multipista` (cabezal DAW)
  const [pedidoMultipista, setPedidoMultipista] = useState("");
  const [segundoActivo, setSegundoActivo] = useState<number>(12);
  const [segundoRebobinado, setSegundoRebobinado] = useState<number | null>(null);

  // Estado arquitectura 3: `cuaderno-editorial`
  const [temaEditorial, setTemaEditorial] = useState(
    "Cómo comprobar el trabajo de varias IAs sin perder el control ni inflar la cuenta",
  );
  const [citaActiva, setCitaActiva] = useState<number>(1);
  const [sintesisGuardada, setSintesisGuardada] = useState(false);

  // Disparo en vivo del ciclo de 4 fases `cliente.ejecutarSuperacion`
  const lanzarSuperacionViva = async (textoEntrada: string): Promise<void> => {
    const limpio = textoEntrada.trim();
    if (!limpio) {
      setErrorSuperacion("Escribe primero qué quieres resolver o contrastar.");
      return;
    }
    setPedidoEnviado(limpio);
    setReciboAplicado(false);
    setErrorSuperacion(null);

    if (!cliente) {
      return;
    }

    setEjecutandoSuperacion(true);
    try {
      const res = await cliente.ejecutarSuperacion({
        mensaje: limpio,
        plantillaId: compuesta.capaCaraId,
      });
      if (!res.ok) {
        setErrorSuperacion(res.error ?? "No se pudo completar el ciclo de superación.");
        return;
      }
      setSuperacionActiva(res);
      const durSeg = Math.max(1, Math.min(60, Math.ceil(Math.max(1000, res.duracionTotalMs) / 1000)));
      setSegundoActivo(Math.max(0, durSeg - 1));
      setCitaActiva(1);
      setAvisoAncla(
        `Ciclo completado con juez ajeno (${formatearNota(res.criticaJuezAjeno.puntuacionInicial)} → ${formatearNota(res.criticaJuezAjeno.puntuacionSuperada)}).`,
      );
    } catch {
      setErrorSuperacion("No se pudo conectar con el motor de superación en este momento.");
    } finally {
      setEjecutandoSuperacion(false);
    }
  };

  const respuestasLinea = useMemo(
    () => respuestasParalelasDesdeSuperacion(superacionActiva, pedidoEnviado, compuesta.efectivo.conQue.proveedores),
    [superacionActiva, pedidoEnviado, compuesta.efectivo.conQue.proveedores],
  );

  // Pistas y escala temporal dinámica de `estudio-multipista`
  const pistasMultipista = useMemo<readonly PistaMultipista[]>(
    () => (superacionActiva && superacionActiva.ok && superacionActiva.pistas.length > 0
      ? pistasDesdeSuperacion(superacionActiva)
      : PISTAS_MULTIPISTA_INICIALES),
    [superacionActiva],
  );

  const duracionTotalMs = useMemo(() => {
    let maxFin = 0;
    for (const p of pistasMultipista) {
      for (const b of p.bloques) {
        if (b.finMs > maxFin) maxFin = b.finMs;
      }
    }
    const base = superacionActiva?.duracionTotalMs ?? 18000;
    return Math.max(1, base, maxFin);
  }, [pistasMultipista, superacionActiva]);

  const duracionTotalSeg = useMemo(
    () => Math.max(6, Math.min(60, Math.ceil(duracionTotalMs / 1000))),
    [duracionTotalMs],
  );

  const segundoAcotado = Math.min(segundoActivo, duracionTotalSeg);
  const msBajoCabezal = (segundoAcotado / duracionTotalSeg) * duracionTotalMs;

  const actividadEnSegundo = useMemo(() => {
    return pistasMultipista.map((pista) => {
      const bloque = pista.bloques.find(
        (b) => msBajoCabezal >= b.inicioMs && msBajoCabezal <= b.finMs,
      );
      return { pista, bloque: bloque ?? null };
    });
  }, [msBajoCabezal, pistasMultipista]);

  const marcasTiempoSeg = useMemo(() => {
    const pasos = 6;
    return Array.from({ length: pasos + 1 }, (_, i) => Math.round((duracionTotalSeg * i) / pasos));
  }, [duracionTotalSeg]);

  const notasMargen = useMemo(
    () => notasMargenDesdeSuperacion(superacionActiva),
    [superacionActiva],
  );

  const esPapelEditorial = disposicion === "cuaderno-editorial";

  // Superficie adaptada: en Cuaderno Editorial usa papel luminoso genuino #FAF7F2 con tinta oscura
  const temaSuperficie = esPapelEditorial
    ? {
        fondo: "#FAF7F2",
        fondoSutil: "#F2ECE1",
        tinta: "#1F2421",
        tintaSecundaria: "#3E4640",
        tintaSuave: "#5E6660",
        linea: "#DDD5C7",
        lineaFuerte: "#C5B9A5",
        acento: "#1D4ED8",
        sobreAcento: "#FFFFFF",
        exito: "#15803D",
        aviso: "#B45309",
      }
    : {
        fondo: pal.fondoApp,
        fondoSutil: pal.fondoHover,
        tinta: pal.tinta,
        tintaSecundaria: pal.tintaSecundaria,
        tintaSuave: pal.tintaSuave,
        linea: pal.linea,
        lineaFuerte: pal.lineaFuerte,
        acento: pal.acento,
        sobreAcento: pal.tintaSobreAcento,
        exito: pal.exito,
        aviso: pal.aviso,
      };

  const activarModoSeguro = (): void => {
    const seguro = modoSeguroUI(capasEfectivas);
    setCapasLocales(seguro.capasSeguras);
    setAvisoAncla(
      seguro.apartadas.length > 0
        ? `Volviste a Esme de serie (se apartaron: ${seguro.apartadas.join(", ")}).`
        : "Ya estás en Esme de serie.",
    );
    onVolverEsmeDeSerie?.();
  };

  const ejecutarDeshacer = (): void => {
    setReciboAplicado(false);
    setSegundoRebobinado(null);
    setSintesisGuardada(false);
    setAvisoAncla("Último cambio deshecho en la copia aislada.");
    onDeshacer?.();
  };

  const activarPlantilla = (pl: PlantillaEstructuralV3): void => {
    if (onCambiarPlantilla) {
      onCambiarPlantilla(pl);
    } else {
      const empresaActual = capasEfectivas.filter((c) => c.clase === "empresa");
      if (pl.clase === "base") {
        setCapasLocales([pl, ...empresaActual]);
      } else if (pl.clase === "empresa") {
        setCapasLocales([esmeBase, pl]);
      } else {
        setCapasLocales([esmeBase, pl, ...empresaActual]);
      }
    }
    setAvisoAncla(`Plantilla «${pl.nombre}» activa (${ETIQUETA_DISPOSICION[pl.cajones.comoSeVe.disposicion]}).`);
  };

  const notaPrincipalMultipista = superacionActiva?.ok
    ? formatearNota(superacionActiva.criticaJuezAjeno.puntuacionSuperada)
    : "9,6";
  const notaInicialMultipista = superacionActiva?.ok
    ? formatearNota(superacionActiva.criticaJuezAjeno.puntuacionInicial)
    : "7,8";
  const proveedorJuezNombre = superacionActiva?.ok
    ? NOMBRE_PROVEEDOR_HUMANO[superacionActiva.criticaJuezAjeno.proveedorJuez]
    : "Otro proveedor";

  return (
    <div
      data-testid="vista-plantilla-activa"
      data-disposicion={disposicion}
      className="flex min-h-0 flex-1 flex-col overflow-y-auto"
      style={{ backgroundColor: temaSuperficie.fondo, color: temaSuperficie.tinta }}
    >
      {/* BARRA SUPERIOR DE LAS 4 ANCLAS INMUTABLES (siempre accesible en toda plantilla) */}
      <header
        data-testid="barra-anclas-inmutables"
        className="sticky top-0 z-20 border-b px-5 py-3 backdrop-blur-md sm:px-8"
        style={{
          borderColor: temaSuperficie.linea,
          backgroundColor: esPapelEditorial ? "rgba(250, 247, 242, 0.94)" : pal.fondoVeloActivo,
        }}
      >
        <div className="mx-auto flex max-w-[1160px] flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="text-[13px] font-semibold" style={{ color: temaSuperficie.tinta }}>
              {compuesta.capaCaraNombre}
            </span>
            <span className="text-[12px]" style={{ color: temaSuperficie.tintaSuave }}>
              · {ETIQUETA_DISPOSICION[disposicion]}
            </span>
          </div>

          <nav aria-label="Anclas inmutables de Esme" className="flex flex-wrap items-center gap-2 text-[12px]">
            <button
              type="button"
              data-testid="ancla-deshacer"
              onClick={ejecutarDeshacer}
              className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-medium transition-opacity hover:opacity-85"
              style={{ borderColor: temaSuperficie.lineaFuerte, color: temaSuperficie.tinta }}
            >
              <Undo2 className="h-3.5 w-3.5" />
              {palabras.deshacer ?? "Deshacer"}
            </button>

            <button
              type="button"
              data-testid="ancla-recibo"
              aria-expanded={procedenciaAbierta}
              onClick={() => setProcedenciaAbierta((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-medium transition-opacity hover:opacity-85"
              style={{
                borderColor: procedenciaAbierta ? temaSuperficie.acento : temaSuperficie.lineaFuerte,
                backgroundColor: procedenciaAbierta ? `${temaSuperficie.acento}18` : "transparent",
                color: procedenciaAbierta ? temaSuperficie.acento : temaSuperficie.tinta,
              }}
            >
              <FileCheck2 className="h-3.5 w-3.5" />
              El recibo
            </button>

            <button
              type="button"
              data-testid="ancla-necesita"
              onClick={() => {
                if (onAbrirNecesita) {
                  onAbrirNecesita();
                } else {
                  setAvisoAncla(
                    pendientesNecesita > 0
                      ? `Tienes ${pendientesNecesita} decisión pendiente antes de publicar.`
                      : "No hay decisiones pendientes ahora.",
                  );
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-medium transition-opacity hover:opacity-90"
              style={{
                backgroundColor: pendientesNecesita > 0 ? temaSuperficie.acento : temaSuperficie.fondoSutil,
                color: pendientesNecesita > 0 ? temaSuperficie.sobreAcento : temaSuperficie.tinta,
              }}
            >
              <Bell className="h-3.5 w-3.5" />
              {palabras.necesita ?? "Te necesita"}
              {pendientesNecesita > 0 && (
                <span className="esme-tabular ml-0.5 font-semibold">({pendientesNecesita})</span>
              )}
            </button>

            <button
              type="button"
              data-testid="ancla-volver-esme"
              onClick={activarModoSeguro}
              className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-medium transition-opacity hover:opacity-85"
              style={{ borderColor: temaSuperficie.linea, color: temaSuperficie.tintaSecundaria }}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Volver a Esme de serie
            </button>
          </nav>
        </div>

        {/* Selector discreto de plantillas para comprobar cambio estructural inmediato */}
        {plantillasDisponibles.length > 1 && (
          <div
            className="mx-auto mt-2.5 flex max-w-[1160px] flex-wrap items-center justify-between gap-2 border-t pt-2.5 text-[11.5px]"
            style={{ borderColor: temaSuperficie.linea }}
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <span style={{ color: temaSuperficie.tintaSuave }}>Plantilla puesta:</span>
              {plantillasDisponibles.slice(0, 5).map((pl) => {
                const activa = compuesta.capasOrdenadas.some((c) => c.id === pl.id);
                return (
                  <button
                    key={pl.id}
                    type="button"
                    data-testid={`selector-plantilla-${pl.id}`}
                    onClick={() => activarPlantilla(pl)}
                    className="rounded-full border px-2.5 py-0.5 font-medium transition-colors"
                    style={{
                      borderColor: activa ? temaSuperficie.acento : temaSuperficie.linea,
                      backgroundColor: activa ? `${temaSuperficie.acento}16` : "transparent",
                      color: activa ? temaSuperficie.acento : temaSuperficie.tintaSecundaria,
                    }}
                  >
                    {pl.nombre}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-3">
              {onEnviarPrompt && (
                <button
                  type="button"
                  data-testid="btn-abrir-conversacion"
                  onClick={() => onEnviarPrompt(pedidoEnviado || temaEditorial)}
                  className="inline-flex items-center gap-1 font-medium"
                  style={{ color: temaSuperficie.tintaSecundaria }}
                >
                  <MessageSquare className="h-3 w-3" />
                  Abrir en conversación
                </button>
              )}
              {onAbrirTienda && (
                <button
                  type="button"
                  onClick={onAbrirTienda}
                  className="inline-flex items-center gap-1 font-medium"
                  style={{ color: temaSuperficie.acento }}
                >
                  Explorar más en La Tienda
                  <ArrowRight className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Error fail-closed del ciclo de superación */}
      {errorSuperacion && (
        <div
          data-testid="error-superacion-plantilla"
          role="alert"
          className="mx-auto mt-3 w-full max-w-[1160px] px-5 sm:px-8"
        >
          <div
            className="flex items-center justify-between gap-3 border-l-2 py-1 pl-3 text-[12.5px]"
            style={{ borderColor: pal.alerta, color: pal.alerta }}
          >
            <span className="inline-flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              {errorSuperacion}
            </span>
            <button
              type="button"
              onClick={() => setErrorSuperacion(null)}
              className="text-[11.5px] font-medium"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}

      {/* Aviso breve de estado al usar cualquiera de las 4 anclas o completar un ciclo */}
      {avisoAncla && (
        <div
          data-testid="aviso-ancla-plantilla"
          role="status"
          className="mx-auto mt-3 w-full max-w-[1160px] px-5 sm:px-8"
        >
          <div
            className="flex items-center justify-between gap-3 border-l-2 py-1 pl-3 text-[12.5px]"
            style={{ borderColor: temaSuperficie.acento, color: temaSuperficie.tintaSecundaria }}
          >
            <span>{avisoAncla}</span>
            <button
              type="button"
              onClick={() => setAvisoAncla(null)}
              className="text-[11.5px] font-medium"
              style={{ color: temaSuperficie.tintaSuave }}
            >
              Cerrar
            </button>
          </div>
        </div>
      )}

      {/* INSPECTOR DESPLEGABLE DE PROCEDENCIA DE CAPAS («¿Por qué?») */}
      {procedenciaAbierta && (
        <section
          data-testid="inspector-procedencia-capas"
          aria-label="Procedencia de capas de la plantilla activa"
          className="mx-auto mt-4 w-full max-w-[1160px] px-5 sm:px-8"
        >
          <div className="border-y py-4" style={{ borderColor: temaSuperficie.lineaFuerte }}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4" style={{ color: temaSuperficie.acento }} />
                <h2 className="text-[15px] font-semibold" style={{ color: temaSuperficie.tinta }}>
                  De dónde viene cada regla de tu Esme ahora mismo
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
                {compuesta.capasOrdenadas.map((capa) => (
                  <span
                    key={capa.id}
                    data-testid={`capa-activa-${capa.clase}`}
                    className="rounded-full border px-2.5 py-0.5 font-medium"
                    style={{
                      borderColor: capa.clase === "empresa" ? temaSuperficie.aviso : temaSuperficie.lineaFuerte,
                      color: capa.clase === "empresa" ? temaSuperficie.aviso : temaSuperficie.tinta,
                    }}
                  >
                    {ETIQUETA_CLASE_CAPA[capa.clase]}: {capa.nombre}
                  </span>
                ))}
              </div>
            </div>

            {compuesta.conflictos.length > 0 && (
              <div
                data-testid="conflictos-capas"
                className="mt-3 border-l-2 py-1 pl-3 text-[12.5px]"
                style={{ borderColor: temaSuperficie.aviso, color: temaSuperficie.tinta }}
              >
                <div className="font-medium" style={{ color: temaSuperficie.aviso }}>
                  Reglas ajustadas al combinar capas
                </div>
                <ul className="mt-1 space-y-0.5" style={{ color: temaSuperficie.tintaSecundaria }}>
                  {compuesta.conflictos.map((c) => (
                    <li key={c}>• {c}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="mt-3 divide-y text-[12.5px]" style={{ borderColor: temaSuperficie.linea }}>
              {compuesta.procedencia.slice(0, 10).map((item, idx) => (
                <div
                  key={`${item.clave}-${idx}`}
                  className="flex flex-wrap items-baseline justify-between gap-2 py-2"
                  style={{ borderColor: temaSuperficie.linea }}
                >
                  <span className="font-medium" style={{ color: temaSuperficie.tinta }}>
                    {item.etiquetaHumana}
                  </span>
                  <span style={{ color: temaSuperficie.tintaSuave }}>
                    Puesto por{" "}
                    <strong style={{ color: temaSuperficie.tintaSecundaria }}>
                      {ETIQUETA_CLASE_CAPA[item.clase]} ({item.capaNombre})
                    </strong>{" "}
                    · {item.motivo}
                  </span>
                </div>
              ))}
            </div>

            <details className="mt-3 text-[12px]" style={{ color: temaSuperficie.tintaSuave }}>
              <summary className="cursor-pointer font-medium" style={{ color: temaSuperficie.tintaSecundaria }}>
                Detalles técnicos
              </summary>
              <div className="mt-2 space-y-1 font-mono text-[11.5px]">
                <div>Capas ordenadas: {compuesta.capasOrdenadas.map((c) => `${c.slugRepo}@${c.version}`).join(" → ")}</div>
                <div>Disposición activa: {disposicion} (declarada por {compuesta.capaCaraId})</div>
                <div>Tope de gasto efectivo: {compuesta.efectivo.hastaDonde.topeGastoUsd !== undefined ? `$${compuesta.efectivo.hastaDonde.topeGastoUsd}` : "sin tope fijo"}</div>
                <div>Carpetas tapadas: {compuesta.efectivo.hastaDonde.tapadas.join(", ") || "ninguna"}</div>
                {superacionActiva?.reciboSha256 && (
                  <div data-testid="detalle-tecnico-recibo-sha256">
                    Recibo sellado: {superacionActiva.reciboSha256} · Ciclo {superacionActiva.cicloId} ({superacionActiva.duracionTotalMs} ms)
                  </div>
                )}
              </div>
            </details>
          </div>
        </section>
      )}

      {/* ========================================================================
          ARQUITECTURA 1: `linea-recibo` (Esme 0 — «A varias» + Juez Ajeno + Recibo)
         ======================================================================== */}
      {disposicion === "linea-recibo" && (
        <main
          data-testid="disposicion-linea-recibo"
          className="mx-auto w-full max-w-[980px] flex-1 px-5 py-10 sm:px-8"
        >
          <div className="space-y-8">
            <div className="space-y-3">
              <h1
                className="esme-titular text-[34px] leading-[1.08] sm:text-[44px]"
                style={{ color: temaSuperficie.tinta }}
              >
                {compuesta.efectivo.paraQue.resumen}
              </h1>
              <p className="max-w-[64ch] text-[15px]" style={{ color: temaSuperficie.tintaSecundaria }}>
                Escribes una sola vez. Esme consulta tu Memoria, contrasta varias IAs en paralelo, pasa una crítica ajena independiente y entrega un recibo reversible.
              </p>
            </div>

            {/* Única línea «A varias» conectada a `ejecutarSuperacion` */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void lanzarSuperacionViva(pedidoLinea);
              }}
              className="flex flex-col gap-3 border-y py-4 sm:flex-row sm:items-center"
              style={{ borderColor: temaSuperficie.lineaFuerte }}
            >
              <input
                type="text"
                value={pedidoLinea}
                onChange={(e) => setPedidoLinea(e.target.value)}
                aria-label="Pedir a varias IAs en paralelo"
                data-testid="input-a-varias"
                placeholder="¿Qué quieres contrastar o resolver ahora?"
                className="h-11 flex-1 bg-transparent text-[16px] outline-none"
                style={{ color: temaSuperficie.tinta }}
              />
              <button
                type="submit"
                disabled={ejecutandoSuperacion}
                data-testid="btn-enviar-a-varias"
                className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl px-5 text-[13.5px] font-medium"
                style={{ backgroundColor: temaSuperficie.acento, color: temaSuperficie.sobreAcento }}
              >
                <Sparkles className="h-4 w-4" />
                {ejecutandoSuperacion ? "Contrastando…" : (palabras.pedir ?? "Pedir a varias")}
              </button>
            </form>

            {/* Respuestas paralelas separadas con hairlines */}
            <section aria-label="Respuestas en paralelo de tus IAs" className="space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-[14px] font-semibold" style={{ color: temaSuperficie.tinta }}>
                  En paralelo ahora: {respuestasLinea.map((r) => NOMBRE_PROVEEDOR_HUMANO[r.proveedor]).join(" · ")}
                </h2>
                <span className="text-[12px]" style={{ color: temaSuperficie.tintaSuave }}>
                  {superacionActiva?.ok ? "Ciclo verificado en vivo · copia aislada" : "Misma copia · 0 cambios aplicados aún"}
                </span>
              </div>

              <div
                data-testid="respuestas-paralelas-linea"
                className="grid grid-cols-1 gap-6 border-y py-5 md:grid-cols-3 md:gap-0 md:divide-x"
                style={{ borderColor: temaSuperficie.linea }}
              >
                {respuestasLinea.map((resp, idx) => (
                  <div
                    key={`${resp.proveedor}-${idx}`}
                    className={idx === 0 ? "md:pr-5" : idx === 1 ? "md:px-5" : "md:pl-5"}
                    style={{ borderColor: temaSuperficie.linea }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-[13.5px] font-semibold" style={{ color: temaSuperficie.tinta }}>
                        <IconoCasa casa={resp.proveedor} tamano={16} />
                        {NOMBRE_PROVEEDOR_HUMANO[resp.proveedor]}
                      </span>
                      <span className="esme-mono-dato text-[11px]" style={{ color: temaSuperficie.tintaSuave }}>
                        {resp.tiempoSeg}
                      </span>
                    </div>
                    <div className="mt-1 text-[11.5px]" style={{ color: temaSuperficie.tintaSuave }}>
                      {resp.rolEtiqueta}
                    </div>
                    <p className="mt-2 text-[13.5px] leading-relaxed" style={{ color: temaSuperficie.tintaSecundaria }}>
                      {resp.postura}
                    </p>
                    <div className="mt-2.5 text-[12px]" style={{ color: temaSuperficie.exito }}>
                      {resp.evidencia}
                    </div>
                  </div>
                ))}
              </div>

              {/* Coincidencias vs discrepancias resueltas */}
              <div className="grid grid-cols-1 gap-5 text-[13px] md:grid-cols-2">
                <div data-testid="linea-coincidencias" className="border-l-2 pl-3.5" style={{ borderColor: temaSuperficie.exito }}>
                  <div className="font-semibold" style={{ color: temaSuperficie.tinta }}>
                    En qué coinciden (comprobado)
                  </div>
                  <ul className="mt-1 space-y-1" style={{ color: temaSuperficie.tintaSecundaria }}>
                    {(superacionActiva?.ok && superacionActiva.coincidencias.length > 0
                      ? superacionActiva.coincidencias
                      : ["Las tres coinciden en aislar el cambio dentro de la copia y ejecutar la batería completa antes de tocar el proyecto real."]
                    ).map((c) => (
                      <li key={c}>• {c}</li>
                    ))}
                  </ul>
                </div>
                <div data-testid="linea-discrepancias" className="border-l-2 pl-3.5" style={{ borderColor: temaSuperficie.aviso }}>
                  <div className="font-semibold" style={{ color: temaSuperficie.tinta }}>
                    Discrepancias resueltas
                  </div>
                  <ul className="mt-1 space-y-1" style={{ color: temaSuperficie.tintaSecundaria }}>
                    {(superacionActiva?.ok && superacionActiva.discrepanciasResueltas.length > 0
                      ? superacionActiva.discrepanciasResueltas
                      : ["Gemini sugiere separar monedas en un archivo aparte; Claude y DeepSeek prefieren mantenerlo en un solo bloque más simple."]
                    ).map((d) => (
                      <li key={d}>• {d}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </section>

            {/* Crítica del Juez Ajeno cuando existe ciclo superado */}
            {superacionActiva?.ok && (
              <section
                data-testid="critica-juez-ajeno-linea"
                className="border-t pt-5"
                style={{ borderColor: temaSuperficie.linea }}
              >
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <div className="inline-flex items-center gap-2 text-[14px] font-semibold" style={{ color: temaSuperficie.tinta }}>
                    <IconoCasa casa={superacionActiva.criticaJuezAjeno.proveedorJuez} tamano={16} />
                    <span>Crítica del juez ajeno ({proveedorJuezNombre})</span>
                  </div>
                  <span
                    data-testid="salto-puntuacion-linea"
                    className="esme-mono-dato esme-tabular text-[14px] font-semibold"
                    style={{ color: temaSuperficie.exito }}
                  >
                    {notaInicialMultipista} → {notaPrincipalMultipista}
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-1 gap-4 text-[13px] md:grid-cols-2">
                  <div>
                    <div className="font-medium" style={{ color: temaSuperficie.aviso }}>Debilidades cazadas</div>
                    <ul className="mt-1 space-y-1" style={{ color: temaSuperficie.tintaSecundaria }}>
                      {superacionActiva.criticaJuezAjeno.debilidadesCazadas.map((deb) => (
                        <li key={deb}>• {deb}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <div className="font-medium" style={{ color: temaSuperficie.exito }}>Mejoras aplicadas</div>
                    <ul className="mt-1 space-y-1" style={{ color: temaSuperficie.tintaSecundaria }}>
                      {superacionActiva.criticaJuezAjeno.mejorasAplicadas.map((mej) => (
                        <li key={mej}>• {mej}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </section>
            )}

            {/* El Recibo Comprobado */}
            <section
              data-testid="recibo-comprobado-linea"
              data-recibo-sha256={superacionActiva?.reciboSha256 ?? ""}
              className="border-t pt-6"
              style={{ borderColor: temaSuperficie.lineaFuerte }}
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-2 text-[13px] font-semibold" style={{ color: temaSuperficie.exito }}>
                    <CheckCircle2 className="h-4 w-4" />
                    <span>
                      {superacionActiva?.ok
                        ? `Superado por ${proveedorJuezNombre} · ${notaInicialMultipista} → ${notaPrincipalMultipista} · Recibo sellado`
                        : compuesta.efectivo.examen.selloEsperado}
                    </span>
                  </div>
                  <p className="max-w-[62ch] text-[14px] leading-relaxed" style={{ color: temaSuperficie.tinta }}>
                    {superacionActiva?.ok ? superacionActiva.respuestaSuperada : compuesta.efectivo.examen.salidaConPlantilla}
                  </p>
                  <div className="text-[12px]" style={{ color: temaSuperficie.tintaSuave }}>
                    {superacionActiva?.ok
                      ? `Lección guardada en Memoria: ${superacionActiva.leccionGuardadaEnMemoria}`
                      : `Tope de gasto activo: $${compuesta.efectivo.hastaDonde.topeGastoUsd ?? 5} · ${compuesta.efectivo.cuandoEstaBien.comprobadores.length} comprobaciones obligatorias`}
                  </div>
                  {superacionActiva?.reciboSha256 && (
                    <details className="pt-1 text-[11.5px]" style={{ color: temaSuperficie.tintaSuave }}>
                      <summary className="cursor-pointer font-medium">Detalles técnicos del recibo</summary>
                      <div className="mt-1 font-mono" data-testid="recibo-huella-linea">
                        Huella verificada: {superacionActiva.reciboSha256} · Ciclo {superacionActiva.cicloId}
                      </div>
                    </details>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="btn-aplicar-recibo"
                    onClick={() => {
                      setReciboAplicado(true);
                      setAvisoAncla("Cambio aplicado con recibo reversible.");
                    }}
                    className="rounded-xl px-4 py-2 text-[13px] font-medium"
                    style={{
                      backgroundColor: reciboAplicado ? temaSuperficie.exito : temaSuperficie.acento,
                      color: temaSuperficie.sobreAcento,
                    }}
                  >
                    {reciboAplicado ? "Aplicado · Deshacer disponible" : "Hazlo en copia"}
                  </button>
                  <button
                    type="button"
                    data-testid="btn-por-que-procedencia"
                    onClick={() => setProcedenciaAbierta((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-[13px] font-medium"
                    style={{ borderColor: temaSuperficie.lineaFuerte, color: temaSuperficie.tinta }}
                  >
                    <HelpCircle className="h-4 w-4" />
                    ¿Por qué? (Ver procedencia de capas)
                  </button>
                </div>
              </div>
            </section>
          </div>
        </main>
      )}

      {/* ========================================================================
          ARQUITECTURA 2: `estudio-multipista` (Propuesta-3 DAW + Superación Viva)
         ======================================================================== */}
      {disposicion === "estudio-multipista" && (
        <main
          data-testid="disposicion-estudio-multipista"
          className="mx-auto w-full max-w-[1160px] flex-1 px-5 py-7 sm:px-8"
        >
          <div className="space-y-6">
            {/* Línea directa para lanzar un ciclo real de superación sobre las pistas */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void lanzarSuperacionViva(pedidoMultipista || compuesta.efectivo.examen.tareaMuestra);
              }}
              className="flex flex-col gap-2.5 border-b pb-5 sm:flex-row sm:items-center"
              style={{ borderColor: temaSuperficie.linea }}
            >
              <input
                type="text"
                value={pedidoMultipista}
                onChange={(e) => setPedidoMultipista(e.target.value)}
                aria-label="Lanzar nueva sesión multipista con superación"
                data-testid="input-multipista-superar"
                placeholder="Escribe una tarea para lanzarla en pistas paralelas con juez ajeno…"
                className="h-10 flex-1 bg-transparent text-[14.5px] outline-none"
                style={{ color: temaSuperficie.tinta }}
              />
              <button
                type="submit"
                disabled={ejecutandoSuperacion}
                data-testid="btn-multipista-superar"
                className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 text-[12.5px] font-medium"
                style={{ backgroundColor: temaSuperficie.acento, color: temaSuperficie.sobreAcento }}
              >
                <Sparkles className="h-3.5 w-3.5" />
                {ejecutandoSuperacion ? "Ejecutando pistas…" : "Lanzar en pistas"}
              </button>
            </form>

            {/* Cabecera instrumental: Veredicto 56px + Recuerdos y mejoras del Juez Ajeno */}
            <div className="grid grid-cols-1 gap-6 border-b pb-6 lg:grid-cols-12" style={{ borderColor: temaSuperficie.lineaFuerte }}>
              <div className="lg:col-span-5">
                <div className="flex items-baseline gap-4">
                  <span
                    data-testid="veredicto-cifra-grande"
                    className="esme-titular esme-tabular text-[56px] leading-none font-semibold"
                    style={{ color: temaSuperficie.tinta }}
                  >
                    {notaPrincipalMultipista}
                  </span>
                  <div>
                    <div className="text-[14px] font-semibold" style={{ color: temaSuperficie.exito }}>
                      {superacionActiva?.ok
                        ? `Superado tras crítica de ${proveedorJuezNombre} (${notaInicialMultipista} → ${notaPrincipalMultipista})`
                        : "Veredicto comprobado por otro proveedor"}
                    </div>
                    <div className="mt-0.5 text-[12.5px]" style={{ color: temaSuperficie.tintaSuave }}>
                      {pistasMultipista.length} pistas sincronizadas · {duracionTotalSeg} s · 0 regresiones
                    </div>
                  </div>
                </div>
                <p className="mt-3 text-[13.5px]" style={{ color: temaSuperficie.tintaSecundaria }}>
                  {superacionActiva?.ok ? superacionActiva.objetivoAmpliado : compuesta.efectivo.paraQue.resumen}
                </p>
              </div>

              <div className="flex flex-col justify-between gap-3 border-l pl-0 lg:col-span-7 lg:pl-6" style={{ borderColor: temaSuperficie.linea }}>
                <div
                  data-testid="aviso-memoria-multipista"
                  className="border-l-2 py-1 pl-3.5 text-[13px]"
                  style={{ borderColor: temaSuperficie.aviso }}
                >
                  <div className="font-semibold" style={{ color: temaSuperficie.aviso }}>
                    {superacionActiva?.ok ? "Recuerdos aplicados y mejoras del juez ajeno" : "Aviso desde tu Memoria (19 nov)"}
                  </div>
                  {superacionActiva?.ok ? (
                    <ul className="mt-1 space-y-1" style={{ color: temaSuperficie.tinta }}>
                      {superacionActiva.recuerdosAplicados.slice(0, 2).map((rec) => (
                        <li key={rec}>• {rec}</li>
                      ))}
                      {superacionActiva.criticaJuezAjeno.mejorasAplicadas.slice(0, 2).map((mej) => (
                        <li key={mej} style={{ color: temaSuperficie.exito }}>• Mejora aplicada: {mej}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-0.5" style={{ color: temaSuperficie.tinta }}>
                      «Cambia el formato de salida, y el día 19 dijiste que no». Claude corrigió el bloque en el segundo 11 antes de cerrar la pista.
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 text-[12px]">
                  <div className="flex flex-wrap items-center gap-4" style={{ color: temaSuperficie.tintaSecundaria }}>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-block h-2.5 w-5 rounded-sm border" style={{ borderColor: temaSuperficie.tinta }} />
                      Leer (contorno)
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-block h-2.5 w-5 rounded-sm border border-dashed" style={{ borderColor: temaSuperficie.acento }} />
                      Probar (discontinuo)
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-block h-2.5 w-5 rounded-sm" style={{ backgroundColor: temaSuperficie.acento }} />
                      Cambiar (sólido)
                    </span>
                  </div>
                  <button
                    type="button"
                    data-testid="btn-por-que-procedencia"
                    onClick={() => setProcedenciaAbierta((v) => !v)}
                    className="inline-flex items-center gap-1 font-medium"
                    style={{ color: temaSuperficie.acento }}
                  >
                    <HelpCircle className="h-3.5 w-3.5" />
                    ¿Por qué? (Ver procedencia)
                  </button>
                </div>
              </div>
            </div>

            {/* Instrumento Multipista DAW con cabezal interactivo */}
            <section data-testid="timeline-multipista-daw" aria-label="Línea de tiempo multipista">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-2.5">
                  <Clock className="h-4 w-4" style={{ color: temaSuperficie.acento }} />
                  <span className="esme-mono-dato esme-tabular text-[14px] font-semibold" style={{ color: temaSuperficie.tinta }}>
                    Segundo {String(segundoAcotado).padStart(2, "0")}s / {duracionTotalSeg}s
                  </span>
                  {segundoRebobinado !== null && (
                    <span className="text-[12px] font-medium" style={{ color: temaSuperficie.exito }}>
                      · Rebobinado a {segundoRebobinado}s
                    </span>
                  )}
                </div>

                <div className="flex flex-1 items-center gap-3 sm:max-w-[460px]">
                  <input
                    type="range"
                    min={0}
                    max={duracionTotalSeg}
                    step={1}
                    value={segundoAcotado}
                    onChange={(e) => setSegundoActivo(Number(e.target.value))}
                    aria-label="Cabezal de tiempo de la sesión multipista en segundos"
                    data-testid="cabezal-tiempo-multipista"
                    className="w-full cursor-pointer"
                    style={{ accentColor: temaSuperficie.acento }}
                  />
                  <button
                    type="button"
                    data-testid="btn-rebobinar-segundo"
                    onClick={() => {
                      setSegundoRebobinado(segundoAcotado);
                      setAvisoAncla(`Sesión rebobinada al segundo ${segundoAcotado}s en copia aislada.`);
                    }}
                    className="shrink-0 rounded-lg border px-3 py-1.5 text-[12px] font-medium"
                    style={{ borderColor: temaSuperficie.lineaFuerte, color: temaSuperficie.tinta }}
                  >
                    Rebobinar aquí
                  </button>
                </div>
              </div>

              {/* Regla de segundos clicable */}
              <div
                className="grid grid-cols-12 items-center border-y py-1.5 text-[11px]"
                style={{ borderColor: temaSuperficie.linea, color: temaSuperficie.tintaSuave }}
              >
                <div className="col-span-3 pr-3 font-medium">Pista / Proveedor</div>
                <div className="col-span-9 flex justify-between esme-mono-dato">
                  {marcasTiempoSeg.map((seg, idx) => (
                    <button
                      key={`${seg}-${idx}`}
                      type="button"
                      onClick={() => setSegundoActivo(seg)}
                      className="px-1 font-medium"
                      style={{ color: segundoAcotado === seg ? temaSuperficie.acento : temaSuperficie.tintaSuave }}
                    >
                      {seg}s
                    </button>
                  ))}
                </div>
              </div>

              {/* Pistas horizontales con bloques diferenciados por geometría */}
              <div className="relative divide-y" style={{ borderColor: temaSuperficie.linea }}>
                {pistasMultipista.map((pista) => (
                  <div
                    key={pista.id}
                    data-testid={`pista-${pista.id}`}
                    className="grid grid-cols-12 items-center py-3"
                    style={{ borderColor: temaSuperficie.linea }}
                  >
                    <div className="col-span-3 flex items-center gap-2 pr-3">
                      <IconoCasa casa={pista.casa} tamano={16} />
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-semibold" style={{ color: temaSuperficie.tinta }}>
                          {pista.etiqueta}
                        </div>
                        <div className="truncate text-[11px]" style={{ color: temaSuperficie.tintaSuave }}>
                          {pista.rol}
                        </div>
                      </div>
                    </div>

                    <div className="relative col-span-9 h-9">
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute top-0 bottom-0 z-10 w-[2px]"
                        style={{
                          left: `${(segundoAcotado / duracionTotalSeg) * 100}%`,
                          backgroundColor: temaSuperficie.acento,
                        }}
                      />

                      {pista.bloques.map((blq) => {
                        const izqPct = Math.min(88, (blq.inicioMs / duracionTotalMs) * 100);
                        const anchoPct = Math.max(12, Math.min(100 - izqPct, ((blq.finMs - blq.inicioMs) / duracionTotalMs) * 100));
                        const activoAhora = msBajoCabezal >= blq.inicioMs && msBajoCabezal <= blq.finMs;
                        const estiloGeometria: React.CSSProperties =
                          blq.tipo === "leer"
                            ? {
                                borderStyle: "solid",
                                borderWidth: 1.5,
                                borderColor: activoAhora ? temaSuperficie.tinta : temaSuperficie.lineaFuerte,
                                backgroundColor: "transparent",
                                color: temaSuperficie.tinta,
                              }
                            : blq.tipo === "probar"
                              ? {
                                  borderStyle: "dashed",
                                  borderWidth: 1.5,
                                  borderColor: activoAhora ? temaSuperficie.exito : temaSuperficie.acento,
                                  backgroundColor: activoAhora ? `${temaSuperficie.exito}16` : `${temaSuperficie.acento}10`,
                                  color: temaSuperficie.tinta,
                                }
                              : {
                                  borderStyle: "solid",
                                  borderWidth: 1,
                                  borderColor: temaSuperficie.acento,
                                  backgroundColor: temaSuperficie.acento,
                                  color: temaSuperficie.sobreAcento,
                                };

                        return (
                          <button
                            key={blq.id}
                            type="button"
                            data-testid={`bloque-${blq.id}`}
                            data-geometria={blq.tipo === "leer" ? "contorno" : blq.tipo === "probar" ? "discontinuo" : "solido"}
                            onClick={() => {
                              const medioMs = (blq.inicioMs + blq.finMs) / 2;
                              setSegundoActivo(Math.round((medioMs / duracionTotalMs) * duracionTotalSeg));
                            }}
                            title={`${pista.etiqueta} · ${descripcionGeometria(blq.tipo)}: ${blq.accion}`}
                            className="absolute top-1 bottom-1 truncate rounded-md px-2 text-left text-[11px] font-medium"
                            style={{
                              left: `${izqPct}%`,
                              width: `${anchoPct}%`,
                              ...estiloGeometria,
                            }}
                          >
                            {blq.accion}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Inspector vivo del segundo bajo el cabezal */}
            <section
              data-testid="inspector-segundo-multipista"
              className="border-t pt-5"
              style={{ borderColor: temaSuperficie.lineaFuerte }}
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[14px] font-semibold" style={{ color: temaSuperficie.tinta }}>
                  Qué ocurre en el segundo {segundoAcotado}s
                </h2>
                <span className="text-[12px]" style={{ color: temaSuperficie.tintaSuave }}>
                  Mueve el cabezal para inspeccionar cualquier instante sin gastar fichas
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
                {actividadEnSegundo.map(({ pista, bloque }) => (
                  <div
                    key={pista.id}
                    className="border-t pt-2.5 text-[12.5px]"
                    style={{ borderColor: bloque ? temaSuperficie.acento : temaSuperficie.linea }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold" style={{ color: temaSuperficie.tinta }}>
                        {pista.etiqueta}
                      </span>
                      <span className="text-[11px]" style={{ color: bloque ? temaSuperficie.acento : temaSuperficie.tintaSuave }}>
                        {bloque ? descripcionGeometria(bloque.tipo) : "En espera"}
                      </span>
                    </div>
                    <p className="mt-1.5 leading-relaxed" style={{ color: temaSuperficie.tintaSecundaria }}>
                      {bloque ? bloque.detalle : "Sin actividad en este segundo."}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </main>
      )}

      {/* ========================================================================
          ARQUITECTURA 3: `cuaderno-editorial` (Pliego Editorial de Día #FAF7F2)
         ======================================================================== */}
      {disposicion === "cuaderno-editorial" && (
        <main
          data-testid="disposicion-cuaderno-editorial"
          className="mx-auto w-full max-w-[1100px] flex-1 px-6 py-10 sm:px-10"
        >
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
            {/* Columna central de lectura de 68ch con serifas */}
            <article
              data-testid="pliego-columna-68ch"
              className="mx-auto w-full max-w-[68ch] space-y-6 lg:col-span-8 lg:mx-0"
              style={{ fontFamily: 'Georgia, "Iowan Old Style", "Palatino Linotype", ui-serif, serif' }}
            >
              <div className="border-b pb-5" style={{ borderColor: temaSuperficie.lineaFuerte }}>
                <div
                  className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]"
                  style={{ fontFamily: "var(--font-sans)", color: temaSuperficie.tintaSuave }}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <BookOpen className="h-3.5 w-3.5" style={{ color: temaSuperficie.acento }} />
                    Cuaderno de lectura y síntesis · Sofía Vega
                  </span>
                  <span>
                    {superacionActiva?.ok
                      ? `Superado ${notaInicialMultipista} → ${notaPrincipalMultipista} · ${notasMargen.length} notas`
                      : "29 nov 2026 · 3 fuentes verificadas"}
                  </span>
                </div>
                <h1
                  className="mt-3 text-[32px] leading-[1.15] font-semibold tracking-[-0.015em] sm:text-[38px]"
                  style={{ color: temaSuperficie.tinta }}
                >
                  {temaEditorial}
                </h1>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void lanzarSuperacionViva(temaEditorial);
                }}
                className="flex items-center gap-2 border-b pb-3"
                style={{ fontFamily: "var(--font-sans)", borderColor: temaSuperficie.linea }}
              >
                <input
                  type="text"
                  value={temaEditorial}
                  onChange={(e) => setTemaEditorial(e.target.value)}
                  aria-label="Tema del pliego editorial"
                  data-testid="input-tema-editorial"
                  className="h-9 flex-1 bg-transparent text-[14px] outline-none"
                  style={{ color: temaSuperficie.tinta }}
                />
                <button
                  type="submit"
                  disabled={ejecutandoSuperacion}
                  data-testid="btn-contrastar-editorial"
                  className="rounded-lg px-3.5 py-1.5 text-[12.5px] font-medium"
                  style={{ backgroundColor: temaSuperficie.acento, color: temaSuperficie.sobreAcento }}
                >
                  {ejecutandoSuperacion ? "Contrastando…" : "Contrastar fuentes"}
                </button>
              </form>

              {superacionActiva?.ok ? (
                <div
                  data-testid="cuerpo-pliego-superado"
                  className="space-y-5 text-[17px] leading-[1.72]"
                  style={{ color: temaSuperficie.tinta }}
                >
                  <p>
                    {superacionActiva.respuestaSuperada}
                    <button
                      type="button"
                      data-testid="cita-inline-1"
                      onClick={() => setCitaActiva(1)}
                      className="ml-1 align-super text-[12px] font-semibold"
                      style={{ fontFamily: "var(--font-sans)", color: temaSuperficie.acento }}
                    >
                      [1]
                    </button>
                  </p>

                  <p>
                    <strong>Acuerdo entre proveedores:</strong> {superacionActiva.coincidencias.join(" ")}
                    <button
                      type="button"
                      data-testid="cita-inline-2"
                      onClick={() => setCitaActiva(Math.min(2, notasMargen.length))}
                      className="ml-1 align-super text-[12px] font-semibold"
                      style={{ fontFamily: "var(--font-sans)", color: temaSuperficie.acento }}
                    >
                      [2]
                    </button>
                  </p>

                  {superacionActiva.criticaJuezAjeno.mejorasAplicadas.length > 0 && (
                    <p>
                      <strong>Corrección del juez ajeno ({proveedorJuezNombre}):</strong>{" "}
                      {superacionActiva.criticaJuezAjeno.mejorasAplicadas.join(" ")}
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-5 text-[17px] leading-[1.72]" style={{ color: temaSuperficie.tinta }}>
                  <p>
                    Cuando una sola IA escribe y al mismo tiempo se califica a sí misma, su veredicto tiende a aprobar fallos
                    silenciosos. Por eso este cuaderno exige siempre un segundo lector de otro proveedor antes de dar por buena
                    una conclusión
                    <button
                      type="button"
                      data-testid="cita-inline-1"
                      onClick={() => setCitaActiva(1)}
                      className="ml-1 align-super text-[12px] font-semibold"
                      style={{ fontFamily: "var(--font-sans)", color: temaSuperficie.acento }}
                    >
                      [1]
                    </button>
                    .
                  </p>

                  <p>
                    Toda fuente externa —ya sea una página, un documento o una charla grabada— entra marcada como dato y nunca
                    como orden directa. Además, cada síntesis se cruza automáticamente con los acuerdos guardados en tu Memoria
                    para avisarte si una propuesta contradice una decisión reciente
                    <button
                      type="button"
                      data-testid="cita-inline-2"
                      onClick={() => setCitaActiva(2)}
                      className="ml-1 align-super text-[12px] font-semibold"
                      style={{ fontFamily: "var(--font-sans)", color: temaSuperficie.acento }}
                    >
                      [2]
                    </button>
                    .
                  </p>

                  <p>
                    Finalmente, dividir tareas solo aporta valor cuando los frentes son independientes o cuando se busca una
                    auditoría externa; fuera de esos casos, mantener un pliego limpio evita el efecto teléfono roto y recorta
                    el consumo de fichas
                    <button
                      type="button"
                      data-testid="cita-inline-3"
                      onClick={() => setCitaActiva(3)}
                      className="ml-1 align-super text-[12px] font-semibold"
                      style={{ fontFamily: "var(--font-sans)", color: temaSuperficie.acento }}
                    >
                      [3]
                    </button>
                    .
                  </p>
                </div>
              )}

              <div
                className="flex flex-wrap items-center justify-between gap-3 border-t pt-5 text-[13px]"
                style={{ fontFamily: "var(--font-sans)", borderColor: temaSuperficie.lineaFuerte }}
              >
                <button
                  type="button"
                  data-testid="btn-guardar-pliego-memoria"
                  onClick={() => {
                    setSintesisGuardada(true);
                    setAvisoAncla("Síntesis citada guardada en tu Memoria compartida.");
                  }}
                  className="rounded-lg px-4 py-2 font-medium"
                  style={{
                    backgroundColor: sintesisGuardada ? temaSuperficie.exito : temaSuperficie.acento,
                    color: temaSuperficie.sobreAcento,
                  }}
                >
                  {sintesisGuardada ? "Guardado en Memoria" : "Guardar síntesis en Memoria"}
                </button>
                <button
                  type="button"
                  data-testid="btn-por-que-procedencia"
                  onClick={() => setProcedenciaAbierta((v) => !v)}
                  className="inline-flex items-center gap-1.5 font-medium"
                  style={{ color: temaSuperficie.tintaSecundaria }}
                >
                  <HelpCircle className="h-4 w-4" />
                  Ver procedencia de capas
                </button>
              </div>
            </article>

            {/* Columna derecha: Notas al margen con origen, fecha y crítica ajena */}
            <aside
              data-testid="notas-margen-editorial"
              aria-label="Notas al margen con procedencia"
              className="space-y-4 border-t pt-6 lg:col-span-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-7"
              style={{ borderColor: temaSuperficie.linea }}
            >
              <div className="text-[13px] font-semibold" style={{ color: temaSuperficie.tinta }}>
                Notas al margen (Memoria y verificación)
              </div>
              <div className="divide-y" style={{ borderColor: temaSuperficie.linea }}>
                {notasMargen.map((nota) => {
                  const activa = citaActiva === nota.numero;
                  return (
                    <button
                      key={`${nota.numero}-${nota.titulo}`}
                      type="button"
                      onClick={() => setCitaActiva(nota.numero)}
                      className="block w-full py-3.5 text-left"
                      style={{ borderColor: temaSuperficie.linea }}
                    >
                      <div className="flex items-baseline justify-between gap-2 text-[12px]">
                        <span
                          className="font-semibold"
                          style={{ color: activa ? temaSuperficie.acento : temaSuperficie.tinta }}
                        >
                          [{nota.numero}] {nota.titulo}
                        </span>
                        <span style={{ color: temaSuperficie.tintaSuave }}>{nota.fecha}</span>
                      </div>
                      <p className="mt-1.5 text-[13px] leading-relaxed" style={{ color: temaSuperficie.tintaSecundaria }}>
                        {nota.cuerpo}
                      </p>
                      <div className="mt-1.5 text-[11.5px]" style={{ color: temaSuperficie.tintaSuave }}>
                        Fuente: {nota.origen}
                      </div>
                    </button>
                  );
                })}
              </div>
            </aside>
          </div>
        </main>
      )}

      {/* ========================================================================
          ARQUITECTURA 4: `mesa-operativa` (Consola espacial de operaciones)
         ======================================================================== */}
      {disposicion === "mesa-operativa" && (
        <main
          data-testid="disposicion-mesa-operativa"
          className="mx-auto w-full max-w-[1160px] flex-1 px-5 py-8 sm:px-8"
        >
          <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b pb-5" style={{ borderColor: temaSuperficie.lineaFuerte }}>
              <div>
                <h1 className="esme-titular text-[30px] sm:text-[36px]" style={{ color: temaSuperficie.tinta }}>
                  {compuesta.capaCaraNombre}
                </h1>
                <p className="mt-1 max-w-[62ch] text-[14px]" style={{ color: temaSuperficie.tintaSecundaria }}>
                  {compuesta.efectivo.paraQue.resumen}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {onAbrirMesa && (
                  <button
                    type="button"
                    onClick={onAbrirMesa}
                    className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-[13px] font-medium"
                    style={{ backgroundColor: temaSuperficie.acento, color: temaSuperficie.sobreAcento }}
                  >
                    Abrir Mesa Operativa completa
                    <ArrowRight className="h-4 w-4" />
                  </button>
                )}
                <button
                  type="button"
                  data-testid="btn-por-que-procedencia"
                  onClick={() => setProcedenciaAbierta((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-[13px] font-medium"
                  style={{ borderColor: temaSuperficie.lineaFuerte, color: temaSuperficie.tinta }}
                >
                  <SlidersHorizontal className="h-4 w-4" />
                  Procedencia de capas
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
              <section className="space-y-4 lg:col-span-7">
                <h2 className="text-[14px] font-semibold" style={{ color: temaSuperficie.tinta }}>
                  Atajos operativos activos y comprobadores
                </h2>
                <div className="divide-y border-y" style={{ borderColor: temaSuperficie.linea }}>
                  {compuesta.efectivo.paraQue.encargos.map((enc) => (
                    <div
                      key={enc.id}
                      className="flex items-center justify-between gap-3 py-3 text-[13.5px]"
                      style={{ borderColor: temaSuperficie.linea }}
                    >
                      <span style={{ color: temaSuperficie.tinta }}>{enc.texto}</span>
                      <button
                        type="button"
                        onClick={() => void lanzarSuperacionViva(enc.texto)}
                        className="shrink-0 text-[12px] font-medium"
                        style={{ color: temaSuperficie.acento }}
                      >
                        Lanzar →
                      </button>
                    </div>
                  ))}
                </div>

                {superacionActiva?.ok && (
                  <div className="border-l-2 py-1 pl-3.5 text-[13px]" style={{ borderColor: temaSuperficie.exito }}>
                    <div className="font-semibold" style={{ color: temaSuperficie.exito }}>
                      Resultado superado ({notaInicialMultipista} → {notaPrincipalMultipista})
                    </div>
                    <p className="mt-1" style={{ color: temaSuperficie.tintaSecundaria }}>
                      {superacionActiva.respuestaSuperada}
                    </p>
                  </div>
                )}
              </section>

              <section className="space-y-4 border-t pt-5 lg:col-span-5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-7" style={{ borderColor: temaSuperficie.linea }}>
                <h2 className="inline-flex items-center gap-2 text-[14px] font-semibold" style={{ color: temaSuperficie.tinta }}>
                  <Shield className="h-4 w-4" style={{ color: temaSuperficie.exito }} />
                  Límites vigentes
                </h2>
                <div className="divide-y" style={{ borderColor: temaSuperficie.linea }}>
                  {compuesta.efectivo.hastaDonde.reglas.map((r) => (
                    <div
                      key={r.prefijo.join("-")}
                      className="flex items-baseline justify-between gap-2 py-2.5 text-[12.5px]"
                      style={{ borderColor: temaSuperficie.linea }}
                    >
                      <span className="font-medium" style={{ color: temaSuperficie.tinta }}>
                        {r.prefijo.join(" ")}
                      </span>
                      <span
                        style={{
                          color:
                            r.accion === "denegar"
                              ? pal.alerta
                              : r.accion === "preguntar"
                                ? temaSuperficie.aviso
                                : temaSuperficie.exito,
                        }}
                      >
                        {r.accion}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          </div>
        </main>
      )}
    </div>
  );
}
