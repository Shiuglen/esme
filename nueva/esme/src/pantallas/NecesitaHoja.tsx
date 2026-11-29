import { Check } from "lucide-react";
import { poner, useEsme } from "@/nucleo/estado";
import { Boton } from "@/ui/base";
import { Hoja } from "@/ui/Hoja";
import { TarjetaNecesita } from "./Necesita";

/** Junta lo que necesita tu decisión, de cualquier encargo: permisos de órdenes y de instalaciones. */
export function useNecesita() {
  return useEsme((e) => {
    const aprobs = [...e.sesiones.values()].flatMap((s) => s.aprobaciones.map((a) => ({ a, modelo: s.modelo })));
    return { aprobs, instalacion: e.pendienteInstalacion, total: aprobs.length + (e.pendienteInstalacion ? 1 : 0) };
  });
}
export function NecesitaHoja() {
  const abierta = useEsme((e) => e.necesitaAbierta);
  const { aprobs, instalacion } = useNecesita();
  return (
    <Hoja abierta={abierta} alCerrar={() => poner("necesitaAbierta", false)} titulo="Te necesita">
      <div className="space-y-3" data-testid="necesita-lista">
        {aprobs.length === 0 && !instalacion && <p className="flex items-center gap-2 text-tinta-2"><Check className="size-4" />Nada espera tu decisión.</p>}
        {aprobs.map(({ a, modelo }) => <TarjetaNecesita key={a.id} a={a} modelo={modelo} />)}
        {instalacion && (
          <div className="rounded-tarjeta border border-vivo/50 bg-vivo-velo p-3.5">
            <p className="font-medium">Quieres instalar «{instalacion.nombre}»</p>
            <p className="mt-1 text-sm text-tinta-2">Pide {instalacion.permisos} {instalacion.permisos === 1 ? "permiso" : "permisos"}. Revísalos en su ficha de la Tienda antes de concederlos.</p>
            <Boton className="mt-3" talla="s" tono="principal" onClick={() => { poner("necesitaAbierta", false); poner("pantalla", "tienda"); }}>Ir a la ficha</Boton>
          </div>
        )}
      </div>
    </Hoja>
  );
}
