import {
  Brain,
  Code2,
  FileText,
  GitBranch,
  Globe,
  Layers,
  Shuffle,
  Sparkles,
} from "lucide-react";
import type React from "react";
import { useState } from "react";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export type CategoriaPortada = "todo" | "crear" | "codigo" | "analizar" | "investigar";

interface TarjetaArranque {
  readonly id: string;
  readonly categoria: Exclude<CategoriaPortada, "todo">;
  readonly titulo: string;
  readonly subtitulo: string;
  readonly herramienta: "Navegador IA" | "Mente Viva" | "Documentos" | "Enjambre";
  readonly prompt: string;
}

const TARJETAS_ARRANQUE: readonly TarjetaArranque[] = [
  {
    id: "arr-1",
    categoria: "investigar",
    titulo: "Absorber hilos y videos en segundo plano",
    subtitulo: "Extrae hallazgos clave a tu Memoria sin robarte el foco ni abrir ventanas.",
    herramienta: "Navegador IA",
    prompt: "Abre mis enlaces guardados en segundo plano, destila las 5 ideas más útiles y guárdalas en Mente Viva nivel contexto.",
  },
  {
    id: "arr-2",
    categoria: "codigo",
    titulo: "Auditar con varias IAs y juez ajeno",
    subtitulo: "Contrasta propuestas en paralelo y pasa revisión independiente antes de aplicar.",
    herramienta: "Enjambre",
    prompt: "Audita este módulo con varias IAs en paralelo, contrasta riesgos con una IA revisora independiente y entrega recibo verificable.",
  },
  {
    id: "arr-3",
    categoria: "analizar",
    titulo: "Analizar informes, hojas y contratos",
    subtitulo: "Detecta anomalías, fórmulas peligrosas y responde con citas verificables.",
    herramienta: "Documentos",
    prompt: "Analiza los documentos del equipo, detecta inconsistencias de cifras y prepara un resumen ejecutivo de 1 página.",
  },
  {
    id: "arr-4",
    categoria: "crear",
    titulo: "Crear una vista interactiva en el Lienzo",
    subtitulo: "Diseña el prototipo en vivo, edita capas a mano e instálala en tu espacio.",
    herramienta: "Mente Viva",
    prompt: "Diseña una calculadora interactiva en el Lienzo Vivo con exportación aislada y estética clara.",
  },
  {
    id: "arr-5",
    categoria: "investigar",
    titulo: "Comparar 3 opciones en paralelo",
    subtitulo: "Tres sesiones aisladas sin mezcla de datos ni sesiones compartidas.",
    herramienta: "Navegador IA",
    prompt: "Investiga 3 competidores en pestañas aisladas en paralelo y genera una tabla comparativa con pruebas citadas.",
  },
  {
    id: "arr-6",
    categoria: "codigo",
    titulo: "Refactorizar con verificación cruzada",
    subtitulo: "Genera el cambio mínimo, corre pruebas y bloquea regresiones antes de cerrar.",
    herramienta: "Enjambre",
    prompt: "Revisa los últimos cambios del módulo, escribe pruebas de regresión y valida con otra IA que no haya fugas.",
  },
  {
    id: "arr-7",
    categoria: "analizar",
    titulo: "Explorar huecos en tu Memoria",
    subtitulo: "Localiza contradicciones, hechos desactualizados y decisiones pendientes.",
    herramienta: "Mente Viva",
    prompt: "Consulta mi Mente Viva, identifica decisiones abiertas esta semana y dime qué 3 acciones tienen mayor impacto hoy.",
  },
  {
    id: "arr-8",
    categoria: "crear",
    titulo: "Rediseñar una vista y comparar Antes y Después",
    subtitulo: "Propón un nuevo estilo visual con contraste legible medido.",
    herramienta: "Documentos",
    prompt: "Propón un rediseño visual editorial para mi página principal con contraste legible verificado y compara Antes y Después.",
  },
];

const CATEGORIAS: readonly { readonly id: CategoriaPortada; readonly label: string }[] = [
  { id: "todo", label: "Todo" },
  { id: "crear", label: "Crear" },
  { id: "codigo", label: "Código" },
  { id: "analizar", label: "Analizar" },
  { id: "investigar", label: "Investigar" },
];

function iconoHerramienta(h: TarjetaArranque["herramienta"]): React.JSX.Element {
  if (h === "Navegador IA") return <Globe className="h-3 w-3" />;
  if (h === "Mente Viva") return <Brain className="h-3 w-3" />;
  if (h === "Documentos") return <FileText className="h-3 w-3" />;
  return <GitBranch className="h-3 w-3" />;
}

export interface PropsPortadaVivaChat {
  readonly paleta: PaletaMundoEstudio;
  readonly nombreAdn: string;
  readonly onElegirPrompt: (prompt: string) => void;
  readonly onAbrirEstudioAdn: () => void;
  readonly modoSuperacion?: boolean;
  readonly onToggleModoSuperacion?: () => void;
}

/**
 * Portada viva sin estado vacío muerto: selector por intención, acceso rápido
 * al modo «Superación · A varias IAs» y puntos de partida conectados.
 */
export function PortadaVivaChat({
  paleta,
  nombreAdn,
  onElegirPrompt,
  onAbrirEstudioAdn,
  modoSuperacion = false,
  onToggleModoSuperacion,
}: PropsPortadaVivaChat): React.JSX.Element {
  const [categoria, setCategoria] = useState<CategoriaPortada>("todo");
  const [offsetMezcla, setOffsetMezcla] = useState(0);

  const pool =
    categoria === "todo"
      ? TARJETAS_ARRANQUE
      : TARJETAS_ARRANQUE.filter((t) => t.categoria === categoria);

  const visibles: TarjetaArranque[] = [];
  for (let i = 0; i < Math.min(4, pool.length); i++) {
    visibles.push(pool[(offsetMezcla + i) % pool.length]!);
  }

  return (
    <div data-testid="portada-viva-chat" className="mx-auto w-full max-w-[740px] space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="esme-titular text-[30px] sm:text-[36px]" style={{ color: paleta.tintaPortada }}>
            ¿En qué trabajamos hoy?
          </h1>
          <p className="mt-1 text-[13.5px]" style={{ color: paleta.tintaSecundaria }}>
            Elige un punto de partida con tus herramientas conectadas o escribe directamente abajo.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onToggleModoSuperacion && (
            <button
              type="button"
              onClick={onToggleModoSuperacion}
              data-testid="btn-portada-superacion"
              className="esme-cristal inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11.5px] font-medium transition-colors"
              style={{
                borderColor: modoSuperacion ? paleta.acento : paleta.lineaFuerte,
                backgroundColor: modoSuperacion ? paleta.acentoSuave : paleta.fondoPildoraPortada,
                color: modoSuperacion ? paleta.acentoTexto : paleta.tinta,
              }}
            >
              <Layers className="h-3.5 w-3.5" style={{ color: paleta.acento }} />
              {modoSuperacion ? "Superación activa" : "A varias IAs"}
            </button>
          )}
          <button
            type="button"
            onClick={onAbrirEstudioAdn}
            data-testid="btn-portada-adn"
            className="esme-cristal inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11.5px] font-medium transition-colors"
            style={{
              borderColor: paleta.lineaFuerte,
              backgroundColor: paleta.fondoPildoraPortada,
              color: paleta.tinta,
            }}
          >
            <Sparkles className="h-3.5 w-3.5" style={{ color: paleta.acento }} />
            ADN: {nombreAdn}
          </button>
        </div>
      </div>

      {modoSuperacion && (
        <div
          data-testid="portada-aviso-superacion"
          className="flex flex-wrap items-center justify-between gap-2 border-y py-2 text-[12.5px]"
          style={{ borderColor: paleta.linea, color: paleta.tintaSecundaria }}
        >
          <span>
            Ciclo activo: Memoria previa · Varias IAs en paralelo · Crítica por otra IA · Síntesis verificada.
          </span>
          <span className="font-medium" style={{ color: paleta.acentoTexto }}>
            Listo abajo
          </span>
        </div>
      )}

      {/* Filtros por intención + Mezclar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {CATEGORIAS.map((c) => {
            const act = categoria === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  setCategoria(c.id);
                  setOffsetMezcla(0);
                }}
                className="rounded-full border px-3 py-1 text-[12px] font-medium transition-colors"
                style={{
                  borderColor: act ? paleta.acento : paleta.linea,
                  backgroundColor: act ? paleta.acentoSuave : paleta.fondoPildoraPortada,
                  color: act ? paleta.tinta : paleta.tintaSecundaria,
                }}
              >
                {c.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setOffsetMezcla((n) => n + 2)}
          className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] transition-colors"
          style={{
            borderColor: paleta.linea,
            backgroundColor: paleta.fondoPildoraPortada,
            color: paleta.tintaSecundaria,
          }}
        >
          <Shuffle className="h-3 w-3" />
          Mezclar
        </button>
      </div>

      {/* Puntos de partida limpios con herramienta conectada */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {visibles.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onElegirPrompt(t.prompt)}
            className="esme-cristal group flex flex-col justify-between gap-2.5 rounded-2xl border p-4 text-left transition-transform hover:-translate-y-0.5"
            style={{
              borderColor: paleta.linea,
              backgroundColor: paleta.fondoPanel,
              color: paleta.tinta,
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className="inline-flex items-center gap-1 text-[11px] font-medium"
                style={{ color: paleta.acento }}
              >
                <Code2 className="h-3 w-3" />
                {t.categoria === "codigo"
                  ? "Código"
                  : t.categoria === "crear"
                    ? "Crear"
                    : t.categoria === "analizar"
                      ? "Analizar"
                      : "Investigar"}
              </span>
              <span
                className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px]"
                style={{
                  borderColor: paleta.linea,
                  backgroundColor: paleta.fondoHover,
                  color: paleta.tintaSecundaria,
                }}
              >
                {iconoHerramienta(t.herramienta)}
                {t.herramienta}
              </span>
            </div>
            <div>
              <div className="text-[13.5px] font-medium leading-snug">{t.titulo}</div>
              <p className="mt-1 text-[12px] leading-relaxed" style={{ color: paleta.tintaSuave }}>
                {t.subtitulo}
              </p>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
