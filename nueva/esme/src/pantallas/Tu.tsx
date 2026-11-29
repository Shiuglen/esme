import { Switch, ToggleGroup } from "radix-ui";
import { useEffect, useState } from "react";
import { aplicarTema, guardar, leer, type Tema } from "@/nucleo/ajustes";
import { cambiar, cliente, useEsme } from "@/nucleo/estado";
import { nombreModelo } from "@/nucleo/proveedores";
import { dinero } from "@/nucleo/textos";
import type { Instalado } from "@/nucleo/tipos";
import { Boton, Chip, Rotulo, Tarjeta } from "@/ui/base";

const Seccion = ({ t, children }: { t: string; children: React.ReactNode }) => <section className="space-y-2.5"><Rotulo>{t}</Rotulo>{children}</section>;

export function NotaEnsayo({ className }: { className?: string }) {
  const f = useEsme((e) => !!e.entorno?.modeloDePrueba);
  if (!f) return null;
  return <p data-testid="nota-ensayo" className={className ?? "text-xs text-tinta-3"}>Modelo de prueba: las respuestas son de ensayo. El motor, la copia aislada, la comprobación y la Tienda son de verdad.</p>;
}

export function Tu() {
  const [inst, setInst] = useState<Instalado[] | null>(null);
  const [tema, setTema] = useState<Tema>(() => leer<Tema>("tema", "oscuro"));
  const [grande, setGrande] = useState(() => leer("grande", false));
  const [modo, setModo] = useState(() => leer("modo", "auto-en-aislamiento"));
  const { sesiones, info, creadas } = useEsme((e) => ({ sesiones: [...e.sesiones.values()], info: e.info, creadas: e.crecer.filter((r) => r.fin === "guardado").map((r) => r.pasos.find((p) => p.tipo === "crecer.guardado")?.nombre as string) }));
  useEffect(() => { void cliente().llamar("tienda.instalado").then((r) => setInst(r.instalados)).catch(() => setInst([])); }, []);
  const porIA = new Map<string, number>(); const porDia = new Map<string, number>();
  for (const s of sesiones) { porIA.set(s.modelo, (porIA.get(s.modelo) ?? 0) + s.coste); const d = new Date(s.creada).toISOString().slice(0, 10); porDia.set(d, (porDia.get(d) ?? 0) + s.coste); }
  const total = sesiones.reduce((t, s) => t + s.coste, 0);
  const cambiarTema = (t: Tema) => { if (!t) return; setTema(t); guardar("tema", t); aplicarTema(t, grande); try { localStorage.setItem("esme.tema", t === "auto" ? "" : t); } catch { /* sin almacenamiento */ } };
  return (
    <div className="mx-auto w-full max-w-3xl space-y-8 px-4 pt-5 pb-28 md:pb-12" data-testid="pantalla-tu">
      <Seccion t="Lo que tienes">
        {inst === null ? <p className="text-sm text-tinta-3">Mirando…</p> : inst.length === 0 ? <p className="text-sm text-tinta-2">Todavía no has obtenido nada de la Tienda.</p> : (
          <ul className="space-y-2">{inst.map((i) => <li key={i.id}><Tarjeta className="flex items-center gap-3 py-3"><div className="min-w-0 flex-1"><div className="truncate font-medium">{i.nombre}</div><div className="cifra text-xs text-tinta-3">v{i.version} · permisos: {i.permisos.join(", ") || "ninguno"} · huella {i.hash.slice(0, 8)}</div></div><Chip vivo={i.estadoHash === "ok"}>{i.estadoHash === "ok" ? "Intacto" : "Cambió: bloqueado"}</Chip></Tarjeta></li>)}</ul>
        )}
        {creadas.length > 0 && <p className="text-sm text-tinta-2">Esme creó para ti: {creadas.join(", ")}.</p>}
      </Seccion>
      <Seccion t="Lo que gastas">
        <Tarjeta><div className="cifra text-2xl">{dinero(total)}</div><p className="text-xs text-tinta-3">medido, de los recibos de este servidor</p>
          <div className="mt-3 space-y-1.5">{[...porIA].map(([m, c]) => <div key={m} className="flex items-center gap-3 text-sm"><span className="w-40 truncate text-tinta-2">{nombreModelo(m)}</span><span className="h-1.5 flex-1 rounded-full bg-capa-3"><span className="block h-full rounded-full bg-tinta-2" style={{ width: `${total ? Math.max(3, (c / total) * 100) : 3}%` }} /></span><span className="cifra w-16 text-right">{dinero(c)}</span></div>)}</div>
          <p className="mt-2 text-xs text-tinta-3">Por día: {[...porDia].map(([d, c]) => `${d} ${dinero(c)}`).join(" · ") || "aún nada"}</p></Tarjeta>
      </Seccion>
      <Seccion t="Lo que sabe de ti"><Tarjeta className="text-sm text-tinta-2">Aún no: la memoria de Esme (la mente) no está conectada al harness en esta versión. Antes hay que arreglar cómo contesta (es lenta y sin cerrojo). Lo que sí guarda hoy son las reglas «permitir siempre» de cada encargo y lo que Esme crea sola.</Tarjeta></Seccion>
      <Seccion t="Hasta dónde llega sola">
        <Tarjeta className="space-y-3">
          <ToggleGroup.Root type="single" value={modo} onValueChange={(v) => { if (v) { setModo(v); guardar("modo", v); } }} className="flex flex-wrap gap-2">
            {([["auto-en-aislamiento", "Sola, dentro de la caja"], ["preguntar-siempre", "Preguntar siempre"]] as [string, string][]).map(([v, t]) => <ToggleGroup.Item key={v} value={v} className="rounded-full border border-raya-fuerte px-3.5 py-1.5 text-sm data-[state=on]:border-tinta data-[state=on]:bg-capa-3">{t}</ToggleGroup.Item>)}
            <ToggleGroup.Item value="completo" disabled className="rounded-full border border-raya px-3.5 py-1.5 text-sm text-tinta-3 opacity-60">Sin caja · apagado</ToggleGroup.Item>
          </ToggleGroup.Root>
          <div className="flex items-center gap-3 text-sm"><Switch.Root disabled checked={false} aria-label="Red" className="h-5 w-9 rounded-full bg-capa-3 opacity-60"><Switch.Thumb className="block size-4 translate-x-0.5 rounded-full bg-tinta-3" /></Switch.Root>Internet para las IAs: apagado</div>
          <p className="text-xs text-tinta-3">Aislamiento disponible: {info ? (info.aislamiento.disponible ? `${info.aislamiento.nombre} ${info.aislamiento.version ?? ""}` : `ninguno (${info.aislamiento.motivo ?? "?"})`) : "…"}</p>
        </Tarjeta>
      </Seccion>
      <Seccion t="Ver y oír">
        <Tarjeta className="flex flex-wrap items-center gap-4">
          <ToggleGroup.Root type="single" value={tema} onValueChange={(v) => cambiarTema(v as Tema)} className="flex gap-2">{([["auto", "Auto"], ["claro", "Claro"], ["oscuro", "Oscuro"]] as [string, string][]).map(([v, t]) => <ToggleGroup.Item key={v} value={v} data-testid={`tema-${v}`} className="rounded-full border border-raya-fuerte px-3.5 py-1.5 text-sm data-[state=on]:border-tinta data-[state=on]:bg-capa-3">{t}</ToggleGroup.Item>)}</ToggleGroup.Root>
          <label className="flex items-center gap-2 text-sm"><Switch.Root checked={grande} onCheckedChange={(v) => { setGrande(v); guardar("grande", v); aplicarTema(tema, v); }} aria-label="Texto grande" className="h-5 w-9 rounded-full bg-capa-3 data-[state=checked]:bg-tinta"><Switch.Thumb className="block size-4 translate-x-0.5 rounded-full bg-tinta-2 transition-transform data-[state=checked]:translate-x-[18px] data-[state=checked]:bg-suelo" /></Switch.Root>Texto grande</label>
        </Tarjeta>
      </Seccion>
      <Seccion t="Esta versión"><NotaEnsayo className="text-sm text-tinta-2" /><Boton tono="fantasma" talla="s" onClick={() => { cambiar((e) => { e.plantilla = null; }); guardar("plantilla", null); }}>Quitar la plantilla puesta</Boton></Seccion>
    </div>
  );
}
