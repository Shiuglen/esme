import { ArrowUp, Plus } from "lucide-react";
import { Popover } from "radix-ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { pedir } from "@/nucleo/acciones";
import { abrirTrabajo, enMarcha, poner, useEsme, type Estado } from "@/nucleo/estado";
import { guardar } from "@/nucleo/ajustes";
import { comoSePaga, esEnsayo, nombreModelo } from "@/nucleo/proveedores";
import { dinero, nombreCarpeta, plural } from "@/nucleo/textos";
import { Boton, cn } from "@/ui/base";
import { Logo } from "@/ui/Logo";
import { Roseta, type EstadoRoseta } from "@/ui/Roseta";
import { Sello } from "@/ui/Sello";
import { AVarias } from "./AVarias";
import { Resultado, titularDe } from "./Resultado";

const PETICION_SIN_SABER = "cuenta las líneas de los ficheros de datos/ por extensión y escribe informe.md con una tabla ordenada de mayor a menor";
export const carpetaElegida = (e: Estado): string => (e.carpeta === "-" ? "" : e.carpeta || e.entorno?.ejemplo || "");

function estimar(e: Estado, ids: string[]): string {
  const ms = ids.map((id) => e.modelos.find((m) => m.id === id)).filter(Boolean);
  if (ms.every((m) => esEnsayo(m!.id))) return ""; // un ensayo no cuesta: no hay nada que decir
  const total = ms.reduce((t, m) => t + (m!.precio ? (m!.precio.entradaPorMillon * 20000 + m!.precio.salidaPorMillon * 4000) / 1e6 : 0), 0);
  return `Costará unos ${dinero(total)}, estimado.`;
}

/** El sello cuenta lo que pasa: el encargo que miras o, en el inicio, si hay algo en marcha. */
function estadoDelSello(e: Estado): EstadoRoseta {
  const s = e.foco?.tipo === "sesion" ? e.sesiones.get(e.foco.id) : undefined;
  if (!s) return [...e.sesiones.values()].some(enMarcha) ? "trabajando" : "reposo";
  if (enMarcha(s) || (s.arreglo && !s.arreglo.fin)) return "trabajando";
  const fin = s.arreglo?.fin?.resultado;
  if (fin === "atascado" || s.verificacion?.veredicto === "no-paso") return "fallo";
  if (s.verificacion?.veredicto === "comprobado" && fin !== "comprobado-con-aviso") return "comprobado";
  return "reposo";
}

/** Quién lo hace: un nombre en la frase. Al tocarlo se abre la lista de tus IAs; con varias elegidas contestan a la vez. */
function QuienLoHace() {
  const { modelos, elegidas, plantilla } = useEsme((e) => ({ modelos: e.modelos, elegidas: e.elegidas, plantilla: e.plantilla }));
  // La plantilla puesta reordena la lista: sus IAs preferidas primero.
  const orden = useMemo(() => { const pref = plantilla?.ias ?? []; return [...modelos].sort((a, b) => Number(pref.includes(b.id)) - Number(pref.includes(a.id))); }, [modelos, plantilla]);
  const alternar = (id: string) => poner("elegidas", elegidas.includes(id) ? (elegidas.length > 1 ? elegidas.filter((x) => x !== id) : elegidas) : [...elegidas, id]);
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button data-testid="quien" className="font-medium text-tinta underline decoration-tinta-3 decoration-1 underline-offset-4 hover:decoration-tinta">
          {elegidas.length > 1 ? `${elegidas.length} IAs` : nombreModelo(elegidas[0] ?? "")}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={8} collisionPadding={12} className="z-[80] max-h-[var(--radix-popover-content-available-height)] w-[min(22rem,92vw)] overflow-y-auto rounded-tarjeta border border-raya-fuerte bg-capa-1 p-2 shadow-hoja">
          <p className="px-2.5 pt-1.5 pb-2 text-sm text-tinta-2">Elige quién lo hace. Si marcas varias, contestan a la vez y comparas.</p>
          <div data-testid="fila-ias" role="group" aria-label="Tus IAs">
            {orden.map((m) => {
              const sel = elegidas.includes(m.id);
              return (
                <button key={m.id} data-testid="chip-ia" data-ia={m.id} aria-pressed={sel} onClick={() => alternar(m.id)}
                  className={cn("flex w-full items-center gap-2.5 rounded-control px-2.5 py-2 text-left text-base", sel ? "bg-tinta font-medium text-suelo" : "hover:bg-capa-2")}>
                  <Logo id={m.id} {...(m.proveedor ? { proveedor: m.proveedor } : {})} className="size-4" /><span className="flex-1">{nombreModelo(m.id)}</span>
                  <span className={cn("flex-none text-sm", sel ? "text-suelo/70" : "text-tinta-3")}>{comoSePaga(m.id)}</span>
                </button>
              );
            })}
          </div>
          <button onClick={() => poner("pantalla", "ias")} className="mt-1 flex w-full items-center gap-2.5 rounded-control px-2.5 py-2 text-left text-base text-tinta-2 hover:bg-capa-2"><Plus aria-hidden className="size-4" />Conectar otra IA</button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function CarpetaChip() {
  const carpeta = useEsme(carpetaElegida);
  const ejemplo = useEsme((e) => e.entorno?.ejemplo);
  const [abierta, setAbierta] = useState(false);
  const [q, setQ] = useState("");
  const [sug, setSug] = useState<string[]>([]);
  useEffect(() => {
    if (!abierta) return;
    const t = setTimeout(() => { void fetch(`/api/carpetas?q=${encodeURIComponent(q)}`).then((r) => r.json()).then((j: { carpetas: string[] }) => setSug(j.carpetas)).catch(() => setSug([])); }, 120);
    return () => clearTimeout(t);
  }, [q, abierta]);
  const elegir = (c: string) => { poner("carpeta", c); guardar("carpeta", c); setAbierta(false); };
  return (
    <Popover.Root open={abierta} onOpenChange={setAbierta}>
      <Popover.Trigger asChild>
        <button data-testid="carpeta-chip" className="font-medium text-tinta underline decoration-tinta-3 decoration-1 underline-offset-4 hover:decoration-tinta" title={carpeta || "Sin carpeta"}>
          {carpeta ? nombreCarpeta(carpeta) : "ninguna carpeta"}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={8} className="z-[80] w-[min(26rem,92vw)] rounded-tarjeta border border-raya-fuerte bg-capa-1 p-3 shadow-hoja">
          <p className="mb-2 text-sm text-tinta-2">La IA trabaja en una copia de esta carpeta; la tuya no se toca hasta que digas «Quedármelo».</p>
          <input autoFocus aria-label="Ruta de la carpeta" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Escribe una ruta: ~/proyectos/…" className="cifra h-9 w-full rounded-control border border-raya-fuerte bg-suelo px-3 text-sm outline-none focus:border-tinta" />
          <ul className="mt-2 max-h-52 space-y-0.5 overflow-auto">
            {ejemplo && <li><button className="w-full rounded-control px-2.5 py-1.5 text-left text-sm hover:bg-capa-3" onClick={() => elegir(ejemplo)}>ejemplo <span className="text-tinta-3">(la de prueba)</span></button></li>}
            {sug.map((s) => <li key={s}><button className="cifra w-full truncate rounded-control px-2.5 py-1.5 text-left text-sm hover:bg-capa-3" onClick={() => elegir(s)}>{s}</button></li>)}
            <li><button className="w-full rounded-control px-2.5 py-1.5 text-left text-sm text-tinta-2 hover:bg-capa-3" onClick={() => elegir("-")}>Sin carpeta (una pregunta suelta)</button></li>
          </ul>
          <p className="mt-2 text-xs text-tinta-3">En el navegador no se puede soltar una carpeta y saber su ruta; con la app de escritorio sí.</p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function Linea() {
  const { elegidas, carpeta, listo, plantilla, modelos } = useEsme((e) => ({ elegidas: e.elegidas, carpeta: carpetaElegida(e), listo: e.conexion === "lista" && e.elegidas.length > 0, plantilla: e.plantilla, modelos: e.modelos }));
  const cuesta = useEsme((e) => estimar(e, e.elegidas));
  const [texto, setTexto] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  const varias = elegidas.length > 1;
  const enviar = () => { if (texto.trim() && listo) { void pedir({ tarea: texto, carpeta, modelos: elegidas }); setTexto(""); } };
  return (
    <section>
      <form onSubmit={(e) => { e.preventDefault(); enviar(); }} className="flex items-end gap-3 border-b-2 border-tinta pb-3 transition-colors focus-within:border-vivo">
        <input ref={ref} data-testid="linea" aria-label="Pide algo" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="¿Qué hago por ti?"
          className="titular min-w-0 flex-1 bg-transparent text-[clamp(1.75rem,3.4vw,2.875rem)] outline-none placeholder:text-tinta-3 focus-visible:outline-none" />
        <Boton data-testid="pedir" type="submit" tono="principal" disabled={!texto.trim() || !listo} className="mb-1 h-11 flex-none rounded-full px-5 text-base"><span className="hidden sm:inline">Pedir</span><ArrowUp className="size-5 sm:hidden" aria-label="Pedir" /></Boton>
      </form>
      <p className="mt-4 text-lg text-tinta-2" data-testid="lo-coge">
        {varias ? <>Contestarán <QuienLoHace /> a la vez, cada una en su copia de </> : <>Lo coge <QuienLoHace /> en una copia de </>}
        <span className="whitespace-nowrap"><CarpetaChip />.</span>{cuesta ? ` ${cuesta}` : ""}
      </p>
      {plantilla && plantilla.recetas.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2" data-testid="recetas">
          {plantilla.recetas.map((r) => <button key={r.nombre} onClick={() => setTexto(r.tarea)} className="rounded-full border border-raya-fuerte px-3 py-1 text-sm text-tinta-2 hover:bg-capa-3">{r.nombre}</button>)}
        </div>
      )}
      {modelos.length === 0 && <p className="mt-2 text-sm text-tinta-3">Conectando con el motor de Esme…</p>}
    </section>
  );
}

function Reposo() {
  const { ahora, ultimas, ejemplo, lineas, elegidas, modelos } = useEsme((e) => {
    const todas = [...e.sesiones.values()].sort((a, b) => b.actualizada - a.actualizada);
    return { ahora: todas.filter(enMarcha).slice(0, 3), ultimas: todas.filter((s) => !enMarcha(s) && s.tarea).slice(0, 3), ejemplo: e.entorno?.ejemplo, lineas: e.entorno?.lineas, elegidas: e.elegidas, modelos: e.modelos };
  });
  const tres = modelos.filter((m) => m.id !== "falso:fuera").slice(0, 3).map((m) => m.id);
  const una = elegidas[0] ?? modelos[0]?.id ?? "falso";
  const peticiones = [
    { t: "Haz un cambio en ejemplo", d: "Una IA escribe una nota en una copia; Esme la comprueba y tú decides.", f: () => ejemplo && pedir({ tarea: "Escribe una nota con lo que hace esta carpeta", carpeta: ejemplo, modelos: [una] }) },
    { t: "Mira cómo se corrige sola", d: "La IA se equivoca, Esme lo nota al comprobar y se lo devuelve; tú no haces nada.", f: () => ejemplo && pedir({ tarea: "Escribe una nota con lo que hace esta carpeta", carpeta: ejemplo, modelos: ["falso:aprende"] }) },
    { t: "Pregúntales a las tres", d: "La misma pregunta a tres IAs a la vez, lado a lado.", f: () => pedir({ tarea: "Dime en una frase qué es un repositorio", carpeta: "", modelos: tres }) },
    { t: "Hazlo con algo que aún no sabes", d: "No pasa la comprobación; Esme busca o crea lo que le falta.", f: () => lineas && pedir({ tarea: PETICION_SIN_SABER, carpeta: lineas, modelos: ["falso"] }) },
  ];
  const seleccionar = (id: string) => abrirTrabajo(id);
  const cuantos = useEsme((e) => [...e.sesiones.values()].filter((s) => s.tarea).length);
  const fila = "-mx-3 block w-[calc(100%+1.5rem)] rounded-control px-3 py-2 text-left transition-colors hover:bg-capa-2";
  const reciente = ahora[0] ?? ultimas[0];
  return (
    <div data-testid="reposo">
      {/* En reposo, una sola cosa tuya: lo que está en marcha o lo último. El resto vive en Encargos. */}
      {reciente && (
        <button data-testid={enMarcha(reciente) ? "ahora" : "ultimo"} onClick={() => seleccionar(reciente.id)} className={cn(fila, "flex flex-wrap items-baseline gap-x-3 gap-y-0.5")}>
          <span className="min-w-0 flex-1 truncate text-lg">{enMarcha(reciente) ? reciente.tarea : titularDe(reciente)}</span>
          <span className="flex-none">{enMarcha(reciente) ? <span className="text-base text-tinta-2">{nombreModelo(reciente.modelo)} está en ello</span> : <Sello recibo={reciente.verificacion} arreglo={reciente.arreglo} compacto />}</span>
        </button>
      )}
      <p className="mt-2 text-base text-tinta-3">
        {cuantos > 1 && <><button className="underline decoration-1 underline-offset-4 hover:text-tinta" onClick={() => poner("pantalla", "encargos")}>Ver los {cuantos} encargos</button>. </>}
        <Popover.Root>
          <Popover.Trigger asChild><button data-testid="ver-ejemplos" className="underline decoration-1 underline-offset-4 hover:text-tinta">{cuantos === 0 ? "¿No sabes qué pedir? Prueba un ejemplo" : "Probar un ejemplo"}</button></Popover.Trigger>
          <Popover.Portal>
            <Popover.Content align="start" sideOffset={8} className="z-[80] w-[min(26rem,92vw)] rounded-tarjeta border border-raya-fuerte bg-capa-1 p-2 shadow-hoja">
              {peticiones.map((p) => (
                <Popover.Close asChild key={p.t}><button data-testid="peticion-ejemplo" onClick={() => void p.f()} className="block w-full rounded-control px-2.5 py-2 text-left hover:bg-capa-2">
                  <span className="block text-base font-medium text-tinta">{p.t}</span><span className="block text-sm text-tinta-2">{p.d}</span>
                </button></Popover.Close>
              ))}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>.
      </p>
    </div>
  );
}

export function Pedir() {
  const foco = useEsme((e) => e.foco);
  const grupo = useEsme((e) => (e.foco?.tipo === "grupo" ? e.grupos.find((g) => g.id === e.foco!.id) : undefined));
  const plantilla = useEsme((e) => e.plantilla?.comprobacion);
  const n = useEsme((e) => e.sesiones.size);
  const ias = useEsme((e) => e.modelos.map((m) => m.id).join("|"));
  const sello = useEsme(estadoDelSello);
  const lista = useMemo(() => (ias === "" ? [] : ias.split("|")), [ias]);
  const ancha = foco?.tipo === "grupo";
  return (
    <div className="relative mx-auto w-full max-w-[84rem] px-5 pt-6 pb-28 md:px-10 md:pt-10 md:pb-16">
      {/* El sello de tu Esme: una banda por cada IA. En pantallas anchas ocupa la derecha y se sale del borde; en el teléfono va arriba, pequeño. */}
      {!ancha && (
        <div aria-hidden={false} className="pointer-events-none mx-auto mb-6 w-[min(64vw,15rem)] lg:fixed lg:top-1/2 lg:right-0 lg:z-0 lg:m-0 lg:w-[min(96vh,58vw)] lg:translate-x-[26%] lg:-translate-y-[46%]">
          <Roseta ias={lista} estado={sello} etiqueta={`El sello de tu Esme: ${plural(Math.max(lista.length, 1), "IA", "IAs")} trenzadas en un solo dibujo`} />
        </div>
      )}
      {/* Al abrir, solo la línea: centrada en la altura de la ventana. Con un encargo abierto, sube y deja sitio al resultado. */}
      <div className={cn("relative z-10 space-y-8", ancha ? "max-w-none" : "lg:max-w-[min(40rem,52vw)]", !foco && "flex min-h-[calc(100dvh-16rem)] flex-col justify-center lg:min-h-[calc(100dvh-11rem)]")}>
        <Linea />
        <div data-testid="escenario">
          {foco && (
            <div className="mb-5 flex items-center gap-3"><p className="flex-1 text-base text-tinta-3">{grupo ? `La misma petición a ${plural(grupo.sesiones.length, "IA", "IAs")}` : "Tu encargo"}</p><Boton tono="fantasma" talla="s" data-testid="cerrar-foco" onClick={() => poner("foco", null)}>Volver al inicio</Boton></div>
          )}
          {foco?.tipo === "grupo" && grupo ? <AVarias grupo={grupo} /> : foco?.tipo === "sesion" ? <Resultado id={foco.id} {...(plantilla ? { plantilla } : {})} /> : <Reposo key={n === 0 ? "vacio" : "con"} />}
        </div>
      </div>
    </div>
  );
}
