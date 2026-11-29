import { Check, FlaskConical, KeyRound, Palette, ShieldCheck } from "lucide-react";
import type React from "react";
import { useState } from "react";
import { PALETAS_MUNDOS, type MundoVisual } from "../AtmosferaDither";
import { CifraViva } from "../CifraViva";
import type { ArticuloTiendaVivoV3, ClienteVivoV3 } from "../cliente-vivo";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export interface PropsVistaTienda {
  readonly pal: PaletaMundoEstudio;
  readonly mundo: MundoVisual;
  readonly onCambiarMundo: (m: MundoVisual) => void;
  readonly articulos: readonly ArticuloTiendaVivoV3[];
  readonly onActualizarArticulos: (lista: readonly ArticuloTiendaVivoV3[]) => void;
  readonly cliente: ClienteVivoV3;
}

const DESCRIPCION_MUNDOS: readonly {
  readonly id: MundoVisual;
  readonly titulo: string;
  readonly detalle: string;
}[] = [
  { id: "atardecer", titulo: "Atardecer Dither", detalle: "Horizonte cálido Bayer 8×8 · carbón y terracota" },
  { id: "instrumento", titulo: "Instrumento", detalle: "Negro mate de cabina · filetes 1px y naranja señal" },
  { id: "papel", titulo: "Papel y Tinta", detalle: "Marfil verjurado de día · tinta profunda editorial" },
];

export function VistaTienda({
  pal,
  mundo,
  onCambiarMundo,
  articulos,
  onActualizarArticulos,
  cliente,
}: PropsVistaTienda): React.JSX.Element {
  const [animarCifras, setAnimarCifras] = useState(false);
  const [mensajeEstado, setMensajeEstado] = useState<string | null>(null);

  const impactoTotalAutorizado = articulos
    .filter((a) => a.autorizado)
    .reduce((acc, a) => acc + a.impactoTokens, 0);

  const probarEnCanario = (item: ArticuloTiendaVivoV3) => {
    setAnimarCifras(true);
    if (cliente.tieneToken()) {
      // En modo vivo: esperar confirmación `res.ok` antes de mutar el estado
      void cliente
        .instalarTienda(item.id)
        .then((res) => {
          if (!res.ok) {
            setMensajeEstado(`${item.nombre}: instalación rechazada (${res.error ?? "error servidor"}).`);
            return;
          }
          onActualizarArticulos(
            articulos.map((a) =>
              a.id === item.id ? { ...a, probadoEnMemoria: true, instalado: true } : a,
            ),
          );
          setMensajeEstado(
            `${item.nombre}: instalado en memoria y canario superado (0 fugas). Sigue SIN permisos hasta que pulses Autorizar.`,
          );
        })
        .catch(() => {
          setMensajeEstado(`${item.nombre}: error de comunicación al instalar.`);
        });
      return;
    }

    onActualizarArticulos(
      articulos.map((a) =>
        a.id === item.id ? { ...a, probadoEnMemoria: true, instalado: true } : a,
      ),
    );
    setMensajeEstado(
      `${item.nombre}: instalado en memoria y canario superado (0 fugas). Sigue SIN permisos hasta que pulses Autorizar.`,
    );
  };

  const toggleAutorizar = (item: ArticuloTiendaVivoV3) => {
    if (!item.probadoEnMemoria) return;
    setAnimarCifras(true);
    const nuevoEstado = !item.autorizado;

    if (cliente.tieneToken()) {
      void cliente
        .autorizarTienda(item.id)
        .then((res) => {
          if (!res.ok) {
            setMensajeEstado(`${item.nombre}: autorización rechazada (${res.error ?? "error servidor"}).`);
            return;
          }
          onActualizarArticulos(
            articulos.map((a) => (a.id === item.id ? { ...a, autorizado: nuevoEstado } : a)),
          );
          setMensajeEstado(
            nuevoEstado
              ? `${item.nombre}: permisos autorizados explícitamente (${item.permisos.join(", ")}).`
              : `${item.nombre}: permisos revocados al instante (sigue disponible sin autoridad).`,
          );
        })
        .catch(() => {
          setMensajeEstado(`${item.nombre}: error de comunicación al autorizar.`);
        });
      return;
    }

    onActualizarArticulos(
      articulos.map((a) => (a.id === item.id ? { ...a, autorizado: nuevoEstado } : a)),
    );
    setMensajeEstado(
      nuevoEstado
        ? `${item.nombre}: permisos autorizados explícitamente (${item.permisos.join(", ")}).`
        : `${item.nombre}: permisos revocados al instante (sigue disponible sin autoridad).`,
    );
  };

  return (
    <div data-testid="panel-tienda" className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8">
      <div className="mx-auto max-w-[1040px] space-y-7">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b pb-4" style={{ borderColor: pal.linea }}>
          <div>
            <h1 className="esme-titular text-[24px] font-semibold" style={{ color: pal.tinta }}>
              Tienda Verificada · Instalar ≠ Autorizar
            </h1>
            <p className="mt-1 text-[13.5px]" style={{ color: pal.tintaSecundaria }}>
              Ranking anti-Sybil con firmas <code className="font-mono">in-toto</code> e intervalo de Wilson 95 %. Ninguna extensión recibe permisos al instalarse.
            </p>
          </div>
          <div className="text-right">
            <p className="text-[12px]" style={{ color: pal.tintaSuave }}>
              Presupuesto de contexto activo
            </p>
            <p className="font-mono text-[18px] font-semibold tabular-nums" style={{ color: pal.tinta }}>
              <CifraViva value={impactoTotalAutorizado} animated={animarCifras} suffix=" tok/turno" />
            </p>
          </div>
        </header>

        {mensajeEstado && (
          <p data-testid="tienda-estado" className="border-b pb-3 text-[13px]" style={{ borderColor: pal.linea, color: pal.exito }}>
            {mensajeEstado}
          </p>
        )}

        {/* Lista plana de extensiones verificadas (0 tarjetas anidadas) */}
        <section className="border-b" style={{ borderColor: pal.linea }}>
          {articulos.map((art) => (
            <div
              key={art.id}
              className="flex flex-col gap-3 border-b py-4 last:border-b-0 sm:flex-row sm:items-center sm:justify-between"
              style={{ borderColor: pal.linea }}
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-[15px] font-semibold" style={{ color: pal.tinta }}>
                    {art.nombre}
                  </h2>
                  <span className="font-mono text-[11.5px]" style={{ color: pal.tintaSuave }}>
                    {art.autor}
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono text-[11.5px] tabular-nums" style={{ color: pal.exito }}>
                    <ShieldCheck className="size-3.5" strokeWidth={1.7} />
                    Wilson <CifraViva value={art.wilson95} animated={animarCifras} suffix="%" /> · {art.firmasInToto} firmas
                  </span>
                </div>

                <p className="text-[13px]" style={{ color: pal.tintaSecundaria }}>
                  {art.descripcion}
                </p>

                <div className="flex flex-wrap items-center gap-3 font-mono text-[11.5px] tabular-nums" style={{ color: pal.tintaSuave }}>
                  <span>
                    Impacto: +<CifraViva value={art.impactoTokens} animated={animarCifras} suffix=" tok" />
                  </span>
                  <span>Permisos: {art.permisos.join(", ")}</span>
                  <span style={{ color: art.autorizado ? pal.exito : art.instalado ? pal.aviso : pal.tintaSuave }}>
                    {art.autorizado
                      ? "Instalada y autorizada"
                      : art.instalado
                        ? "Instalada (0 permisos)"
                        : "Sin instalar"}
                  </span>
                </div>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {!art.probadoEnMemoria ? (
                  <button
                    type="button"
                    data-testid={`tienda-probar-${art.id}`}
                    onClick={() => void probarEnCanario(art)}
                    className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-medium"
                    style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                  >
                    <FlaskConical className="size-3.5" strokeWidth={1.75} />
                    <span>Probar en memoria</span>
                  </button>
                ) : (
                  <>
                    <span className="inline-flex items-center gap-1 text-[12px]" style={{ color: pal.exito }}>
                      <Check className="size-3.5" strokeWidth={2} />
                      <span>Canario OK</span>
                    </span>
                    <button
                      type="button"
                      data-testid={`tienda-autorizar-${art.id}`}
                      onClick={() => void toggleAutorizar(art)}
                      className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium"
                      style={{
                        backgroundColor: art.autorizado ? pal.fondoActivo : pal.acento,
                        color: art.autorizado ? pal.tinta : pal.tintaSobreAcento,
                      }}
                    >
                      <KeyRound className="size-3.5" strokeWidth={1.75} />
                      <span>{art.autorizado ? "Revocar" : "Autorizar"}</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </section>

        {/* Selector táctil de los 3 Mundos Mutables */}
        <section className="space-y-3 pt-1">
          <div className="flex items-center gap-2">
            <Palette className="size-4" strokeWidth={1.7} style={{ color: pal.acentoTexto }} />
            <h2 className="text-[15px] font-semibold" style={{ color: pal.tinta }}>
              3 Mundos Mutables (sin coste de CPU en reposo)
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {DESCRIPCION_MUNDOS.map((m) => {
              const activo = mundo === m.id;
              const paletaMundo = PALETAS_MUNDOS[m.id];
              return (
                <button
                  key={m.id}
                  type="button"
                  data-testid={`tienda-mundo-${m.id}`}
                  onClick={() => onCambiarMundo(m.id)}
                  className="space-y-2 border-t pt-3 text-left transition-opacity hover:opacity-90"
                  style={{ borderColor: activo ? pal.acento : pal.lineaFuerte }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13.5px] font-semibold" style={{ color: activo ? pal.acentoTexto : pal.tinta }}>
                      {m.titulo}
                    </span>
                    <span className="flex items-center gap-1" aria-hidden="true">
                      <span className="size-3 rounded-full border" style={{ backgroundColor: paletaMundo.suelo, borderColor: pal.lineaFuerte }} />
                      <span className="size-3 rounded-full" style={{ backgroundColor: paletaMundo.acento }} />
                      <span className="size-3 rounded-full border" style={{ backgroundColor: paletaMundo.tinta, borderColor: pal.lineaFuerte }} />
                    </span>
                  </div>
                  <p className="text-[12.5px]" style={{ color: pal.tintaSuave }}>
                    {m.detalle}
                  </p>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
