import { Command } from "cmdk";
import { Dialog } from "radix-ui";
import { useState } from "react";
import { pedir } from "@/nucleo/acciones";
import { abrirTrabajo, poner, useEsme, type Pantalla } from "@/nucleo/estado";
import { nombreModelo } from "@/nucleo/proveedores";
import { carpetaElegida } from "./Pedir";

const PANTALLAS: [Pantalla, string][] = [["pedir", "Pedir"], ["encargos", "Encargos"], ["ias", "Tus IAs"], ["tienda", "Tienda"], ["tu", "Tú"]];

/** Ctrl+K: ir a un apartado, buscar en Encargos o en la Tienda, o pedir algo. */
export function Paleta() {
  const abierta = useEsme((e) => e.paleta);
  const { sesiones, elegidas, carpeta } = useEsme((e) => ({ sesiones: [...e.sesiones.values()].filter((s) => s.tarea).sort((a, b) => b.actualizada - a.actualizada).slice(0, 30), elegidas: e.elegidas, carpeta: carpetaElegida(e) }));
  const [q, setQ] = useState("");
  const cerrar = () => { poner("paleta", false); setQ(""); };
  return (
    <Command.Dialog open={abierta} onOpenChange={(o) => (o ? poner("paleta", true) : cerrar())} label="Paleta de comandos" shouldFilter overlayClassName="fixed inset-0 z-[90] bg-black/50" contentClassName="fixed top-[14dvh] left-1/2 z-[91] w-[min(36rem,94vw)] -translate-x-1/2 overflow-hidden rounded-hoja border border-raya-fuerte bg-capa-1 shadow-hoja">
      <Dialog.Title className="sr-only">Paleta de comandos</Dialog.Title>
      <Command.Input data-testid="paleta-input" value={q} onValueChange={setQ} placeholder="Ir a… buscar… o pedir algo" className="h-12 w-full border-b border-raya bg-transparent px-4 text-base outline-none placeholder:text-tinta-3" />
      <Command.List className="max-h-80 overflow-y-auto p-1.5">
        <Command.Empty className="px-3 py-6 text-center text-sm text-tinta-3">Nada. Escribe algo y pulsa Intro para pedirlo.</Command.Empty>
        {q.trim() && (
          <Command.Group heading="Con lo que escribiste" className="text-xs text-tinta-3 [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5">
            <Item forceMount valor={`pedir ${q}`} alElegir={() => { void pedir({ tarea: q, carpeta, modelos: elegidas }); cerrar(); }}>Pedir: «{q}»</Item>
            <Item forceMount valor={`tienda ${q}`} alElegir={() => { poner("buscarTienda", q.trim()); poner("pantalla", "tienda"); cerrar(); }}>Buscar en la Tienda: «{q}»</Item>
          </Command.Group>
        )}
        <Command.Group heading="Ir a" className="text-xs text-tinta-3 [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5">
          {PANTALLAS.map(([id, t]) => <Item key={id} valor={`ir ${t}`} alElegir={() => { poner("pantalla", id); cerrar(); }}>{t}</Item>)}
        </Command.Group>
        {sesiones.length > 0 && (
          <Command.Group heading="Encargos" className="text-xs text-tinta-3 [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5">
            {sesiones.map((s) => <Item key={s.id} valor={`encargo ${s.tarea} ${nombreModelo(s.modelo)} ${s.id}`} alElegir={() => { abrirTrabajo(s.id); cerrar(); }}>{s.tarea.slice(0, 80)}</Item>)}
          </Command.Group>
        )}
      </Command.List>
    </Command.Dialog>
  );
}
function Item({ children, valor, alElegir, forceMount }: { children: React.ReactNode; valor: string; alElegir: () => void; forceMount?: boolean }) {
  return <Command.Item value={valor} onSelect={alElegir} {...(forceMount ? { forceMount: true } : {})} className="cursor-pointer rounded-control px-2.5 py-2 text-base text-tinta data-[selected=true]:bg-capa-3">{children}</Command.Item>;
}
