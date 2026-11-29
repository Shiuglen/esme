import { Compass, Layers, ListChecks, Search, Sparkles, Store, UserRound } from "lucide-react";
import { MotionConfig } from "motion/react";
import { Tooltip } from "radix-ui";
import { useEffect, useRef } from "react";
import { enMarcha, marcarVisto, poner, useEsme, type Pantalla } from "@/nucleo/estado";
import { aplicarTema, leer, guardar, type Tema } from "@/nucleo/ajustes";
import { Boton, PuntoMarca, cn, textoConexion } from "@/ui/base";
import { Encargos } from "@/pantallas/Encargos";
import { NecesitaHoja, useNecesita } from "@/pantallas/NecesitaHoja";
import { Paleta } from "@/pantallas/Paleta";
import { Pedir } from "@/pantallas/Pedir";
import { Tienda } from "@/pantallas/Tienda";
import { Trabajo } from "@/pantallas/Trabajo";
import { TusIAs } from "@/pantallas/TusIAs";
import { NotaEnsayo, Tu } from "@/pantallas/Tu";

const MENU: { id: Pantalla; t: string; Icono: typeof Compass }[] = [
  { id: "pedir", t: "Pedir", Icono: Sparkles }, { id: "encargos", t: "Encargos", Icono: ListChecks }, { id: "ias", t: "Tus IAs", Icono: Layers }, { id: "tienda", t: "Tienda", Icono: Store },
];

/** La marca: solo la palabra «esme». Mantenerla pulsada desinstala la plantilla y vuelve a Esme 0. */
function Marca() {
  const e = useEsme((x) => ({ marcha: [...x.sesiones.values()].some(enMarcha), conexion: x.conexion, plantilla: x.plantilla }));
  const { total } = useNecesita();
  const t = useRef<ReturnType<typeof setTimeout>>(undefined);
  const estado = e.conexion !== "lista" ? "sin-conexion" : total > 0 ? "necesita" : e.marcha ? "trabajando" : "reposo";
  const soltar = () => clearTimeout(t.current);
  return (
    <button data-testid="marca" title={textoConexion(e.conexion)} aria-label="esme" onClick={() => poner("pantalla", "pedir")}
      onPointerDown={() => { if (e.plantilla) t.current = setTimeout(() => { poner("plantilla", null); guardar("plantilla", null); }, 900); }} onPointerUp={soltar} onPointerLeave={soltar}
      className="flex items-center gap-2 rounded-control px-1 select-none">
      <span className="font-marca text-[24px] leading-none font-bold tracking-[-0.02em]" style={{ fontVariationSettings: '"opsz" 96' }}>esme</span>
      <PuntoMarca estado={estado} />
    </button>
  );
}

function Pastilla() {
  const { total } = useNecesita();
  if (total === 0) return null;
  return (
    <button data-testid="te-necesita" onClick={() => poner("necesitaAbierta", true)} className="flex h-8 items-center gap-2 rounded-full bg-vivo px-3.5 text-sm font-medium whitespace-nowrap text-sobre-vivo">
      Te necesita <span className="cifra rounded-full bg-sobre-vivo/15 px-1.5">{total}</span>
    </button>
  );
}

export default function App() {
  const pantalla = useEsme((e) => e.pantalla);
  const trabajo = useEsme((e) => e.trabajo);
  const conexion = useEsme((e) => e.conexion);
  const { total } = useNecesita();
  useEffect(() => {
    aplicarTema(leer<Tema>("tema", "claro"), leer("grande", false));
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); poner("paleta", true); } };
    const v = () => { if (document.visibilityState === "hidden") marcarVisto(); };
    window.addEventListener("keydown", k); document.addEventListener("visibilitychange", v); window.addEventListener("pagehide", marcarVisto);
    return () => { window.removeEventListener("keydown", k); document.removeEventListener("visibilitychange", v); window.removeEventListener("pagehide", marcarVisto); };
  }, []);
  const ir = (p: Pantalla) => poner("pantalla", p);
  const aqui = (id: Pantalla) => pantalla === id || (pantalla === "trabajo" && id === "encargos");
  return (
    <MotionConfig reducedMotion="user">
      <Tooltip.Provider>
        <div className="flex h-dvh flex-col">
          <header className="sticky top-0 z-30 flex h-[60px] flex-none items-center gap-3 bg-suelo/85 px-5 backdrop-blur md:px-10">
            <Marca />
            <nav aria-label="Principal" className="ml-4 hidden items-center gap-1 md:flex">
              {MENU.map(({ id, t }) => <button key={id} data-testid={`menu-${id}`} aria-current={aqui(id) ? "page" : undefined} onClick={() => ir(id)} className={cn("h-9 rounded-full px-3.5 text-base text-tinta-2 transition-colors hover:text-tinta", aqui(id) && "font-medium text-tinta underline decoration-2 underline-offset-[10px]")}>{t}</button>)}
            </nav>
            <div className="ml-auto flex items-center gap-2">
              <Boton tono="fantasma" talla="s" aria-label="Buscar o pedir (Ctrl+K)" onClick={() => poner("paleta", true)} className="gap-1.5"><Search className="size-4" /><span className="cifra hidden text-xs text-tinta-3 lg:inline">Ctrl K</span></Boton>
              <span className="hidden md:block"><Pastilla /></span>
              <button data-testid="menu-tu" aria-label="Tú" aria-current={pantalla === "tu" ? "page" : undefined} onClick={() => ir("tu")} className={cn("grid size-8 place-items-center rounded-full border border-raya-fuerte bg-capa-3 text-tinta-2 hover:text-tinta", pantalla === "tu" && "border-tinta text-tinta")}><UserRound className="size-4" /></button>
            </div>
          </header>
          {conexion !== "lista" && <div role="status" className="bg-capa-3 px-4 py-1.5 text-center text-sm text-tinta-2">{textoConexion(conexion)}</div>}
          <main className={cn("min-h-0 flex-1", pantalla === "trabajo" ? "overflow-hidden" : "overflow-y-auto")} data-pantalla={pantalla}>
            {pantalla === "pedir" && <><Pedir /><div className="relative z-10 mx-auto max-w-[84rem] px-5 pb-24 md:px-10 md:pb-8"><NotaEnsayo className="max-w-[34rem] text-xs text-tinta-3" /></div></>}
            {pantalla === "encargos" && <Encargos />}
            {pantalla === "trabajo" && (trabajo ? <Trabajo key={trabajo} id={trabajo} /> : <Encargos />)}
            {pantalla === "ias" && <TusIAs />}
            {pantalla === "tienda" && <Tienda />}
            {pantalla === "tu" && <Tu />}
          </main>
          {total > 0 && <div className="fixed right-4 bottom-[76px] z-40 md:hidden"><Pastilla /></div>}
          <nav aria-label="Principal (móvil)" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-raya bg-capa-1 pb-[env(safe-area-inset-bottom)] md:hidden">
            {[...MENU, { id: "tu" as Pantalla, t: "Tú", Icono: UserRound }].map(({ id, t, Icono }) => <button key={id} data-testid={`movil-${id}`} aria-current={pantalla === id ? "page" : undefined} onClick={() => ir(id)} className={cn("flex h-14 flex-col items-center justify-center gap-0.5 text-xs text-tinta-3", pantalla === id && "text-tinta")}><Icono className="size-5" />{t}</button>)}
          </nav>
        </div>
        <NecesitaHoja />
        <Paleta />
        <Avisos />
      </Tooltip.Provider>
    </MotionConfig>
  );
}

function Avisos() {
  const avisos = useEsme((e) => e.avisos);
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[84px] z-[95] flex flex-col items-center gap-2 px-4 md:bottom-6">
      {avisos.map((a) => <div key={a.id} data-testid="aviso" className={cn("pointer-events-auto max-w-md rounded-tarjeta border bg-capa-1 px-4 py-2.5 text-sm shadow-hoja", a.tipo === "error" ? "border-tinta" : "border-raya-fuerte")}>{a.texto}</div>)}
    </div>
  );
}
