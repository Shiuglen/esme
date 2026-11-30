import {
  ArrowRight,
  Bell,
  BookOpen,
  CheckCircle2,
  Clock,
  FileCheck2,
  HelpCircle,
  Layers,
  RotateCcw,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Undo2,
} from "lucide-react";
import type React from "react";
import { useMemo, useState } from "react";
import { IconoCasa, type CasaIA } from "../IconosCasa";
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

// ---- Datos estructurados para las 3 arquitecturas vivas ----

interface RespuestaParalelaLinea {
  readonly proveedor: ProveedorPlantillaV3;
  readonly postura: string;
  readonly evidencia: string;
  readonly fichasEstimadas: number;
  readonly tiempoSeg: number;
}

interface BloqueMultipista {
  readonly id: string;
  readonly inicioSeg: number;
  readonly finSeg: number;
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

const PISTAS_MULTIPISTA: readonly PistaMultipista[] = [
  {
    id: "pista-claude",
    etiqueta: "Claude",
    casa: "anthropic",
    rol: "Autor principal",
    bloques: [
      {
        id: "cl-1",
        inicioSeg: 0,
        finSeg: 5,
        tipo: "leer",
        accion: "Lee archivos del módulo en copia aislada",
        detalle: "Inspecciona 6 archivos y cruza el recuerdo del día 19 sobre formato de salida.",
      },
      {
        id: "cl-2",
        inicioSeg: 5,
        finSeg: 13,
        tipo: "cambiar",
        accion: "Aplica corrección respetando el formato acordado",
        detalle: "Edita 2 archivos en la copia sin alterar encabezados ni claves locales.",
      },
      {
        id: "cl-3",
        inicioSeg: 14,
        finSeg: 18,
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
        inicioSeg: 0,
        finSeg: 6,
        tipo: "leer",
        accion: "Contrasta historial de fallos previos",
        detalle: "Detecta 3 casos límite de cuota agotada y tiempos de espera.",
      },
      {
        id: "ge-2",
        inicioSeg: 7,
        finSeg: 14,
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
    rol: "Ahorro y resumen",
    bloques: [
      {
        id: "ds-1",
        inicioSeg: 2,
        finSeg: 8,
        tipo: "leer",
        accion: "Audita exceso de contexto y peso en fichas",
        detalle: "Identifica 2 piezas sin uso reciente que ahorran 38 % de fichas por llamada.",
      },
      {
        id: "ds-2",
        inicioSeg: 9,
        finSeg: 15,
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
        inicioSeg: 11,
        finSeg: 15,
        tipo: "probar",
        accion: "Revisión a ciegas desde otro proveedor",
        detalle: "Comprueba que ninguna clave privada salió de casa y que las 14 pruebas pasan.",
      },
      {
        id: "pa-2",
        inicioSeg: 15,
        finSeg: 18,
        tipo: "probar",
        accion: "Emite veredicto comprobado (9,6 / 10)",
        detalle: "0 regresiones detectadas; listo para aplicar o deshacer en un toque.",
      },
    ],
  },
];

const DURACION_TOTAL_SEG = 18;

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

function generarRespuestasParalelas(
  consulta: string,
  proveedores: readonly ProveedorPlantillaV3[],
): readonly RespuestaParalelaLinea[] {
  const activos: readonly ProveedorPlantillaV3[] =
    proveedores.length >= 3
      ? proveedores.slice(0, 3)
      : ["anthropic", "google", "deepseek"];
  const resumenConsulta = consulta.trim() || "revisar el módulo de facturación antes de publicar";
  return activos.map((prov, idx) => {
    if (idx === 0) {
      return {
        proveedor: prov,
        postura: `Propone aislar el cálculo en una función pura y cubrir «${resumenConsulta}» con pruebas exactas en copia.`,
        evidencia: "Hecho medido: 14 pruebas verdes en copia aislada sin tocar archivos reales.",
        fichasEstimadas: 1850,
        tiempoSeg: 4.2,
      };
    }
    if (idx === 1) {
      return {
        proveedor: prov,
        postura: "Señala 2 casos límite con decimales y monedas distintas que conviene fijar antes de enviar a clientes.",
        evidencia: "Contraste con recuerdos previos: coincide con la política del 19 nov.",
        fichasEstimadas: 1420,
        tiempoSeg: 3.6,
      };
    }
    return {
      proveedor: prov,
      postura: "Confirma que no hace falta agregar dependencias nuevas y reduce el peso del recibo en un 34 %.",
      evidencia: "Verificación cruzada independiente: 0 regresiones ni fugas locales.",
      fichasEstimadas: 980,
      tiempoSeg: 2.9,
    };
  });
}

function descripcionGeometria(tipo: BloqueMultipista["tipo"]): string {
  if (tipo === "leer") return "Leer (contorno)";
  if (tipo === "probar") return "Probar (discontinuo)";
  return "Cambiar (sólido)";
}

/**
 * MOTOR CAMALEÓNICO DE PLANTILLA ACTIVA (Ronda 19).
 *
 * No recolorea un mismo tablero: cambia los huesos completos de la pantalla según
 * `disposicion` (`linea-recibo`, `estudio-multipista`, `cuaderno-editorial`, `mesa-operativa`),
 * manteniendo siempre las 4 Anclas Inmutables y el Inspector de Procedencia de Capas.
 */
export function VistaPlantillaActiva({
  pal,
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

  // Estado interactivo compartido
  const [procedenciaAbierta, setProcedenciaAbierta] = useState(false);
  const [avisoAncla, setAvisoAncla] = useState<string | null>(null);

  // Estado arquitectura 1: `linea-recibo` («A varias»)
  const [pedidoLinea, setPedidoLinea] = useState(
    compuesta.efectivo.examen.tareaMuestra,
  );
  const [pedidoEnviado, setPedidoEnviado] = useState(
    compuesta.efectivo.examen.tareaMuestra,
  );
  const [reciboAplicado, setReciboAplicado] = useState(false);

  // Estado arquitectura 2: `estudio-multipista` (cabezal DAW 0s..18s)
  const [segundoActivo, setSegundoActivo] = useState<number>(12);
  const [segundoRebobinado, setSegundoRebobinado] = useState<number | null>(null);

  // Estado arquitectura 3: `cuaderno-editorial`
  const [temaEditorial, setTemaEditorial] = useState(
    "Cómo comprobar el trabajo de varias IAs sin perder el control ni inflar la cuenta",
  );
  const [citaActiva, setCitaActiva] = useState<number>(1);
  const [sintesisGuardada, setSintesisGuardada] = useState(false);

  const respuestasLinea = useMemo(
    () => generarRespuestasParalelas(pedidoEnviado, compuesta.efectivo.conQue.proveedores),
    [pedidoEnviado, compuesta.efectivo.conQue.proveedores],
  );

  // Actividad exacta de cada pista en el segundo seleccionado del cabezal DAW
  const actividadEnSegundo = useMemo(() => {
    return PISTAS_MULTIPISTA.map((pista) => {
      const bloque = pista.bloques.find(
        (b) => segundoActivo >= b.inicioSeg && segundoActivo <= b.finSeg,
      );
      return { pista, bloque: bloque ?? null };
    });
  }, [segundoActivo]);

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

        {/* Selector discreto de plantillas si el usuario quiere comprobar el cambio estructural */}
        {plantillasDisponibles.length > 1 && (
          <div
            className="mx-auto mt-2.5 flex max-w-[1160px] flex-wrap items-center justify-between gap-2 border-t pt-2.5 text-[11.5px]"
            style={{ borderColor: temaSuperficie.linea }}
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <span style={{ color: temaSuperficie.tintaSuave }}>Plantilla puesta:</span>
              {plantillasDisponibles.slice(0, 5).map((pl) => {
                const activa = compuesta.capaCaraId === pl.id;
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
        )}
      </header>

      {/* Aviso breve de estado al usar cualquiera de las 4 anclas */}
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
          <div
            className="border-y py-4"
            style={{ borderColor: temaSuperficie.lineaFuerte }}
          >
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
              </div>
            </details>
          </div>
        </section>
      )}

      {/* ========================================================================
          ARQUITECTURA 1: `linea-recibo` (Esme 0 — «A varias» + Recibo comprobado)
         ======================================================================== */}
      {disposicion === "linea-recibo" && (
        <main
          data-testid="disposicion-linea-recibo"
          className="mx-auto w-full max-w-[960px] flex-1 px-5 py-10 sm:px-8"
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
                Escribes una sola vez. Tus IAs responden en paralelo, separan lo comprobado de las opiniones y entregan un recibo reversible.
              </p>
            </div>

            {/* Única línea «A varias» */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setPedidoEnviado(pedidoLinea.trim() || compuesta.efectivo.examen.tareaMuestra);
                setReciboAplicado(false);
                onEnviarPrompt?.(pedidoLinea.trim());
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
                data-testid="btn-enviar-a-varias"
                className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl px-5 text-[13.5px] font-medium"
                style={{ backgroundColor: temaSuperficie.acento, color: temaSuperficie.sobreAcento }}
              >
                <Sparkles className="h-4 w-4" />
                {palabras.pedir ?? "Pedir a varias"}
              </button>
            </form>

            {/* Respuestas paralelas separadas con hairlines (sin cajas anidadas) */}
            <section aria-label="Respuestas en paralelo de tus IAs" className="space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-[14px] font-semibold" style={{ color: temaSuperficie.tinta }}>
                  En paralelo ahora: {respuestasLinea.map((r) => NOMBRE_PROVEEDOR_HUMANO[r.proveedor]).join(" · ")}
                </h2>
                <span className="text-[12px]" style={{ color: temaSuperficie.tintaSuave }}>
                  Misma copia · 0 cambios aplicados aún
                </span>
              </div>

              <div
                data-testid="respuestas-paralelas-linea"
                className="grid grid-cols-1 gap-6 border-y py-5 md:grid-cols-3 md:divide-x md:gap-0"
                style={{ borderColor: temaSuperficie.linea }}
              >
                {respuestasLinea.map((resp, idx) => (
                  <div
                    key={resp.proveedor}
                    className={idx === 0 ? "md:pr-5" : idx === 1 ? "md:px-5" : "md:pl-5"}
                    style={{ borderColor: temaSuperficie.linea }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-[13.5px] font-semibold" style={{ color: temaSuperficie.tinta }}>
                        <IconoCasa casa={resp.proveedor} tamano={16} />
                        {NOMBRE_PROVEEDOR_HUMANO[resp.proveedor]}
                      </span>
                      <span className="esme-mono-dato text-[11px]" style={{ color: temaSuperficie.tintaSuave }}>
                        {resp.tiempoSeg} s · {resp.fichasEstimadas.toLocaleString("es-MX")} fichas
                      </span>
                    </div>
                    <p className="mt-2.5 text-[13.5px] leading-relaxed" style={{ color: temaSuperficie.tintaSecundaria }}>
                      {resp.postura}
                    </p>
                    <div className="mt-2.5 text-[12px]" style={{ color: temaSuperficie.exito }}>
                      {resp.evidencia}
                    </div>
                  </div>
                ))}
              </div>

              {/* Coincidencias vs discrepancias */}
              <div className="grid grid-cols-1 gap-4 text-[13px] md:grid-cols-2">
                <div className="border-l-2 pl-3.5" style={{ borderColor: temaSuperficie.exito }}>
                  <div className="font-semibold" style={{ color: temaSuperficie.tinta }}>
                    En qué coinciden (comprobado)
                  </div>
                  <p className="mt-1" style={{ color: temaSuperficie.tintaSecundaria }}>
                    Las tres coinciden en aislar el cambio dentro de la copia y ejecutar la batería completa antes de tocar el proyecto real.
                  </p>
                </div>
                <div className="border-l-2 pl-3.5" style={{ borderColor: temaSuperficie.aviso }}>
                  <div className="font-semibold" style={{ color: temaSuperficie.tinta }}>
                    Dónde discrepan (criterio tuyo)
                  </div>
                  <p className="mt-1" style={{ color: temaSuperficie.tintaSecundaria }}>
                    Gemini sugiere separar monedas en un archivo aparte; Claude y DeepSeek prefieren mantenerlo en un solo bloque más simple.
                  </p>
                </div>
              </div>
            </section>

            {/* El Recibo Comprobado */}
            <section
              data-testid="recibo-comprobado-linea"
              className="border-t pt-6"
              style={{ borderColor: temaSuperficie.lineaFuerte }}
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-2 text-[13px] font-semibold" style={{ color: temaSuperficie.exito }}>
                    <CheckCircle2 className="h-4 w-4" />
                    <span>{compuesta.efectivo.examen.selloEsperado}</span>
                  </div>
                  <p className="max-w-[60ch] text-[14px]" style={{ color: temaSuperficie.tinta }}>
                    {compuesta.efectivo.examen.salidaConPlantilla}
                  </p>
                  <div className="text-[12px]" style={{ color: temaSuperficie.tintaSuave }}>
                    Tope de gasto activo: ${compuesta.efectivo.hastaDonde.topeGastoUsd ?? 5} · {compuesta.efectivo.cuandoEstaBien.comprobadores.length} comprobaciones obligatorias
                  </div>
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
          ARQUITECTURA 2: `estudio-multipista` (Propuesta-3 DAW Multipista)
         ======================================================================== */}
      {disposicion === "estudio-multipista" && (
        <main
          data-testid="disposicion-estudio-multipista"
          className="mx-auto w-full max-w-[1160px] flex-1 px-5 py-7 sm:px-8"
        >
          <div className="space-y-6">
            {/* Cabecera instrumental: Veredicto 56px + Aviso vivo de Memoria */}
            <div className="grid grid-cols-1 gap-6 border-b pb-6 lg:grid-cols-12" style={{ borderColor: temaSuperficie.lineaFuerte }}>
              <div className="lg:col-span-5">
                <div className="flex items-baseline gap-4">
                  <span
                    data-testid="veredicto-cifra-grande"
                    className="esme-titular esme-tabular text-[56px] leading-none font-semibold"
                    style={{ color: temaSuperficie.tinta }}
                  >
                    9,6
                  </span>
                  <div>
                    <div className="text-[14px] font-semibold" style={{ color: temaSuperficie.exito }}>
                      Veredicto comprobado por otro proveedor
                    </div>
                    <div className="mt-0.5 text-[12.5px]" style={{ color: temaSuperficie.tintaSuave }}>
                      4 pistas sincronizadas · 18 s totales · 0 regresiones
                    </div>
                  </div>
                </div>
                <p className="mt-3 text-[13.5px]" style={{ color: temaSuperficie.tintaSecundaria }}>
                  {compuesta.efectivo.paraQue.resumen}
                </p>
              </div>

              <div className="flex flex-col justify-between gap-3 border-l pl-0 lg:col-span-7 lg:pl-6" style={{ borderColor: temaSuperficie.linea }}>
                <div
                  data-testid="aviso-memoria-multipista"
                  className="border-l-2 py-1 pl-3.5 text-[13px]"
                  style={{ borderColor: temaSuperficie.aviso }}
                >
                  <div className="font-semibold" style={{ color: temaSuperficie.aviso }}>
                    Aviso desde tu Memoria (19 nov)
                  </div>
                  <p className="mt-0.5" style={{ color: temaSuperficie.tinta }}>
                    «Cambia el formato de salida, y el día 19 dijiste que no». Claude corrigió el bloque en el segundo 11 antes de cerrar la pista.
                  </p>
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

            {/* Instrumento Multipista DAW con cabezal interactivo 0s..18s */}
            <section data-testid="timeline-multipista-daw" aria-label="Línea de tiempo multipista">
              {/* Control del cabezal de tiempo */}
              <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-2.5">
                  <Clock className="h-4 w-4" style={{ color: temaSuperficie.acento }} />
                  <span className="esme-mono-dato esme-tabular text-[14px] font-semibold" style={{ color: temaSuperficie.tinta }}>
                    Segundo {String(segundoActivo).padStart(2, "0")}s / {DURACION_TOTAL_SEG}s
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
                    max={DURACION_TOTAL_SEG}
                    step={1}
                    value={segundoActivo}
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
                      setSegundoRebobinado(segundoActivo);
                      setAvisoAncla(`Sesión rebobinada al segundo ${segundoActivo}s en copia aislada.`);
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
                  {[0, 3, 6, 9, 12, 15, 18].map((seg) => (
                    <button
                      key={seg}
                      type="button"
                      onClick={() => setSegundoActivo(seg)}
                      className="px-1 font-medium"
                      style={{ color: segundoActivo === seg ? temaSuperficie.acento : temaSuperficie.tintaSuave }}
                    >
                      {seg}s
                    </button>
                  ))}
                </div>
              </div>

              {/* Pistas horizontales con bloques diferenciados por geometría */}
              <div className="relative divide-y" style={{ borderColor: temaSuperficie.linea }}>
                {PISTAS_MULTIPISTA.map((pista) => (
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
                      {/* Cabezal vertical sutil detrás de las etiquetas para nunca cortar texto */}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute top-0 bottom-0 z-0 w-[1.5px]"
                        style={{
                          left: `${(segundoActivo / DURACION_TOTAL_SEG) * 100}%`,
                          backgroundColor: temaSuperficie.acento,
                          opacity: 0.55,
                        }}
                      />

                      {pista.bloques.map((blq) => {
                        const izqPct = (blq.inicioSeg / DURACION_TOTAL_SEG) * 100;
                        const anchoPct = ((blq.finSeg - blq.inicioSeg) / DURACION_TOTAL_SEG) * 100;
                        const activoAhora = segundoActivo >= blq.inicioSeg && segundoActivo <= blq.finSeg;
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
                            onClick={() => setSegundoActivo(Math.round((blq.inicioSeg + blq.finSeg) / 2))}
                            title={`${pista.etiqueta} · ${descripcionGeometria(blq.tipo)}: ${blq.accion}`}
                            className="absolute top-1 bottom-1 z-10 truncate rounded-md px-2 text-left text-[11px] font-medium"
                            style={{
                              left: `${izqPct}%`,
                              width: `${Math.max(10, anchoPct)}%`,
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
                  Qué ocurre en el segundo {segundoActivo}s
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
                  <span>29 nov 2026 · 3 fuentes verificadas</span>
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
                  onEnviarPrompt?.(temaEditorial);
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
                  className="h-9 min-w-0 flex-1 bg-transparent pr-3 text-[13.5px] outline-none"
                  style={{ color: temaSuperficie.tinta }}
                />
                <button
                  type="submit"
                  className="shrink-0 rounded-lg px-3.5 py-1.5 text-[12.5px] font-medium"
                  style={{ backgroundColor: temaSuperficie.acento, color: temaSuperficie.sobreAcento }}
                >
                  Contrastar fuentes
                </button>
              </form>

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

            {/* Columna derecha: Notas al margen con origen y fecha */}
            <aside
              data-testid="notas-margen-editorial"
              aria-label="Notas al margen con procedencia"
              className="space-y-4 border-t pt-6 lg:col-span-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-7"
              style={{ borderColor: temaSuperficie.linea }}
            >
              <div className="text-[13px] font-semibold" style={{ color: temaSuperficie.tinta }}>
                Notas al margen (origen y fecha)
              </div>
              <div className="divide-y" style={{ borderColor: temaSuperficie.linea }}>
                {NOTAS_MARGEN_INICIALES.map((nota) => {
                  const activa = citaActiva === nota.numero;
                  return (
                    <button
                      key={nota.numero}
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
          ARQUITECTURA 4: `mesa-operativa` (Consola espacial tipo Deska)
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
                        onClick={() => onEnviarPrompt?.(enc.texto)}
                        className="shrink-0 text-[12px] font-medium"
                        style={{ color: temaSuperficie.acento }}
                      >
                        Lanzar →
                      </button>
                    </div>
                  ))}
                </div>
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
