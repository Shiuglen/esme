import { Check, Hammer, ShieldCheck, Sparkles } from "lucide-react";
import type React from "react";
import { useState } from "react";
import type { ClienteVivoV3, RespuestaForjaV3 } from "../cliente-vivo";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export interface CapacidadActivaForja {
  readonly id: string;
  readonly nombre: string;
  readonly contratoWit: string;
  readonly pinCorto: string;
  readonly permisos: readonly string[];
}

export interface PropsVistaForja {
  readonly pal: PaletaMundoEstudio;
  readonly cliente: ClienteVivoV3;
  readonly capacidadesIniciales: readonly CapacidadActivaForja[];
}

const PERMISOS_WIT_DISPONIBLES: readonly { readonly id: string; readonly label: string; readonly riesgo: string }[] = [
  { id: "memoria:pura", label: "Cómputo puro en memoria", riesgo: "0 autoridad ambiental" },
  { id: "json:parseo-estricto", label: "Parser JSON / CSV determinista", riesgo: "solo entrada estándar" },
  { id: "fs:solo-lectura-copia", label: "Lectura de copia aislada", riesgo: "sin escritura ni host" },
  { id: "reloj:monotonico", label: "Reloj monotónico acotado", riesgo: "sin red ni sockets" },
];

export function VistaForja({
  pal,
  cliente,
  capacidadesIniciales,
}: PropsVistaForja): React.JSX.Element {
  const [nombre, setNombre] = useState("Normalizador de recibos JSON");
  const [descripcion, setDescripcion] = useState(
    "Valida estructura estricta de recibos de ejecución y calcula resumen determinista sin tocar disco ni red.",
  );
  const [permisosSel, setPermisosSel] = useState<readonly string[]>(["memoria:pura", "json:parseo-estricto"]);
  const [forjando, setForjando] = useState(false);
  const [ultimoResultado, setUltimoResultado] = useState<RespuestaForjaV3 | null>(null);
  const [capacidades, setCapacidades] = useState<readonly CapacidadActivaForja[]>(capacidadesIniciales);

  const togglePermiso = (id: string) => {
    setPermisosSel((prev) => (prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]));
  };

  const forjarAhora = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nombre.trim() || !descripcion.trim()) return;
    setForjando(true);
    try {
      const res = await cliente.forjarCapacidad({
        nombre: nombre.trim(),
        descripcion: descripcion.trim(),
        capacidades: permisosSel,
      });
      setUltimoResultado(res);
      if (res.ok) {
        setCapacidades((prev) => [
          {
            id: res.capacidad.id,
            nombre: res.capacidad.nombre,
            contratoWit: `esme:${res.capacidad.id}@0.2 · ${res.capacidad.permisos.join(" · ")}`,
            pinCorto: res.firmaSha256.slice(0, 12),
            permisos: res.capacidad.permisos,
          },
          ...prev,
        ]);
      }
    } finally {
      setForjando(false);
    }
  };

  return (
    <div data-testid="panel-forja" className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8">
      <div className="mx-auto max-w-[1000px] space-y-6">
        <header className="border-b pb-4" style={{ borderColor: pal.linea }}>
          <h1 className="esme-titular text-[24px] font-semibold" style={{ color: pal.tinta }}>
            La Forja · Capacidades WIT + QuickJS-WASI
          </h1>
          <p className="mt-1 text-[13.5px]" style={{ color: pal.tintaSecundaria }}>
            Describe la capacidad que necesitas con permisos mínimos explícitos (0 autoridad ambiental): Esme genera el contrato WIT, corre canarios en sandbox y sella con Ed25519.
          </p>
        </header>

        <form onSubmit={(e) => void forjarAhora(e)} className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            <div className="space-y-1.5">
              <label htmlFor="forja-nombre" className="block text-[13px] font-medium" style={{ color: pal.tinta }}>
                Nombre de la capacidad
              </label>
              <input
                id="forja-nombre"
                data-testid="forja-nombre-input"
                type="text"
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                className="w-full rounded-lg border bg-transparent px-3 py-2 text-[13.5px] outline-none"
                style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="forja-desc" className="block text-[13px] font-medium" style={{ color: pal.tinta }}>
                Qué debe hacer y qué nunca debe tocar
              </label>
              <textarea
                id="forja-desc"
                data-testid="forja-desc-input"
                rows={3}
                value={descripcion}
                onChange={(e) => setDescripcion(e.target.value)}
                className="w-full resize-none rounded-lg border bg-transparent px-3 py-2 text-[13.5px] outline-none"
                style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
              />
            </div>

            <button
              type="submit"
              data-testid="forja-crear-boton"
              disabled={forjando}
              className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-[13.5px] font-medium"
              style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
            >
              <Hammer className="size-4" strokeWidth={1.8} />
              <span>{forjando ? "Compilando y probando canarios..." : "Forjar, probar en canario y sellar Ed25519"}</span>
            </button>
          </div>

          <div className="space-y-2.5 lg:col-span-5">
            <p className="text-[13px] font-medium" style={{ color: pal.tinta }}>
              Permisos WIT granulares (0 sockets · 0 secretos)
            </p>
            <div className="border-y" style={{ borderColor: pal.linea }}>
              {PERMISOS_WIT_DISPONIBLES.map((perm) => {
                const activo = permisosSel.includes(perm.id);
                return (
                  <label
                    key={perm.id}
                    className="flex cursor-pointer items-center justify-between gap-2 border-b py-2.5 text-[13px] last:border-b-0"
                    style={{ borderColor: pal.linea }}
                  >
                    <span>
                      <span className="block font-medium" style={{ color: pal.tinta }}>
                        {perm.label}
                      </span>
                      <span className="block text-[11.5px]" style={{ color: pal.tintaSuave }}>
                        {perm.riesgo}
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      checked={activo}
                      onChange={() => togglePermiso(perm.id)}
                      className="size-4 accent-current"
                    />
                  </label>
                );
              })}
            </div>
          </div>
        </form>

        {/* Contrato WIT recién forjado + resultado de prueba canario + sello Ed25519 */}
        {ultimoResultado && (
          <section
            data-testid="forja-resultado"
            className="space-y-3 border-y py-4"
            style={{ borderColor: pal.exito }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-[14px] font-semibold" style={{ color: pal.exito }}>
                <Sparkles className="size-4" strokeWidth={1.8} />
                <span>Capacidad sellada y activa: {ultimoResultado.capacidad.nombre}</span>
              </span>
              <span className="font-mono text-[12px] tabular-nums" style={{ color: pal.tintaSecundaria }}>
                Canario {ultimoResultado.pruebaCanario.vectores}/{ultimoResultado.pruebaCanario.vectores} ·{" "}
                {ultimoResultado.pruebaCanario.fugas} fugas · {ultimoResultado.pruebaCanario.duracionMs} ms
              </span>
            </div>
            <pre
              className="overflow-x-auto font-mono text-[12px] leading-relaxed"
              style={{ color: pal.tinta }}
            >
              {ultimoResultado.contratoWit}
            </pre>
            <p className="inline-flex items-center gap-1.5 font-mono text-[11.5px]" style={{ color: pal.tintaSuave }}>
              <ShieldCheck className="size-3.5" strokeWidth={1.7} />
              <span>Firma Ed25519 / SHA-256: {ultimoResultado.firmaSha256}</span>
            </p>
          </section>
        )}

        {/* Capacidades activas en el organismo */}
        <section className="space-y-2">
          <h2 className="text-[14.5px] font-semibold" style={{ color: pal.tinta }}>
            Capacidades activas en el organismo ({capacidades.length})
          </h2>
          <div className="border-t" style={{ borderColor: pal.linea }}>
            {capacidades.map((cap) => (
              <div
                key={cap.id}
                className="flex flex-wrap items-center justify-between gap-2 border-b py-3 last:border-b-0"
                style={{ borderColor: pal.linea }}
              >
                <div>
                  <p className="flex items-center gap-2 text-[13.5px] font-medium" style={{ color: pal.tinta }}>
                    <Check className="size-3.5" strokeWidth={2} style={{ color: pal.exito }} />
                    <span>{cap.nombre}</span>
                  </p>
                  <p className="mt-0.5 font-mono text-[12px]" style={{ color: pal.tintaSuave }}>
                    {cap.contratoWit}
                  </p>
                </div>
                <span className="font-mono text-[11.5px] tabular-nums" style={{ color: pal.tintaSecundaria }}>
                  pin {cap.pinCorto}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
