import NumberFlow from "@number-flow/react";
import { Check, KeyRound } from "lucide-react";
import { ToggleGroup } from "radix-ui";
import { useEffect, useState } from "react";
import { cliente, useEsme, conClave } from "@/nucleo/estado";
import { guardar, leer } from "@/nucleo/ajustes";
import { PROVEEDORES, type Proveedor } from "@/nucleo/proveedores";
import { dinero } from "@/nucleo/textos";
import type { ModeloInfo } from "@/nucleo/tipos";
import { Boton, Chip, Rotulo, Tarjeta, cn } from "@/ui/base";
import { Hoja } from "@/ui/Hoja";
import { Logo } from "@/ui/Logo";

type Dato = { modelos: ModeloInfo[] };
const ACIERTO_MINIMO = 5;
const TRABAJOS = ["Código", "Texto", "Datos"] as const;

function estadoDe(p: Proveedor, d: Dato | undefined, claves: string[]): { texto: string; lista: boolean } {
  if (p.local) return { texto: "En tu computadora", lista: false };
  // El harness lista todo el catálogo de modelos, tengas clave o no: «Lista» solo si de verdad se puede usar ahora.
  if (p.ids.some((id) => claves.includes(id)) && d?.modelos.length) return { texto: "Lista", lista: true };
  return { texto: "Sin conectar", lista: false };
}

function Tarjeta1({ p, d, alAbrir, fijada }: { p: Proveedor; d?: Dato | undefined; alAbrir: () => void; fijada: string[] }) {
  const claves = useEsme((e) => conClave(e.entorno));
  const st = estadoDe(p, d, claves);
  const tareas = d?.modelos.reduce((t, m) => t + m.estadistica.tareas, 0) ?? 0;
  const desde = d?.modelos.map((m) => m.precio?.entradaPorMillon).filter((x): x is number => x !== undefined && x > 0).sort((a, b) => a - b)[0];
  return (
    <button data-testid="ia-tarjeta" data-ia={p.id} onClick={alAbrir} className="flex flex-col gap-3 rounded-tarjeta border border-raya bg-capa-2 p-4 text-left transition-colors hover:bg-capa-3">
      <div className="flex items-center gap-3"><Logo id={p.id} className="size-6" /><div className="min-w-0 flex-1"><div className="font-medium">{p.nombre}</div><div className="text-xs text-tinta-3">{p.de}</div></div>
        <Chip vivo={st.lista}>{st.lista && <Check className="size-3" />}{st.texto}</Chip></div>
      <div className="text-sm text-tinta-2">
        <div>En qué te acierta: {tareas >= ACIERTO_MINIMO ? "ya hay datos" : `Aún no lo sé (${tareas} de ${ACIERTO_MINIMO} tareas)`}</div>
        <div className="cifra text-tinta-3">{d ? `${d.modelos.length} modelos` : "…"}{desde ? ` · desde ${dinero(desde)} por millón` : ""}</div>
      </div>
      {fijada.length > 0 && <div className="flex gap-1.5">{fijada.map((f) => <Chip key={f}>Fija para {f.toLowerCase()}</Chip>)}</div>}
    </button>
  );
}

function FichaIA({ p, d, alCerrar }: { p: Proveedor; d?: Dato | undefined; alCerrar: () => void }) {
  const [clave, setClave] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [fijas, setFijas] = useState<string[]>(() => Object.entries(leer<Record<string, string>>("fijas", {})).filter(([, id]) => id === p.id).map(([t]) => t));
  const validar = () => {
    if (!p.clave) return;
    const bien = p.clave.formato.test(clave.trim());
    setClave(""); // la clave se borra de la memoria de la página al validarla: nunca se guarda ni se envía
    setMsg(bien ? "El formato parece correcto. Simulado: en esta versión la clave no se guarda ni se envía a ningún sitio." : `Esto no parece una clave de ${p.nombre} (suelen empezar por ${p.clave.ejemplo}). Simulado: solo miro el formato.`);
  };
  const fijar = (v: string[]) => {
    const todas = leer<Record<string, string>>("fijas", {});
    for (const t of TRABAJOS) { if (v.includes(t)) todas[t] = p.id; else if (todas[t] === p.id) delete todas[t]; }
    guardar("fijas", todas); setFijas(v);
  };
  return (
    <Hoja abierta alCerrar={alCerrar} titulo={<span className="flex items-center gap-2.5"><Logo id={p.id} obra className="size-6" />{p.nombre}</span>}>
      <div className="space-y-6" data-testid="ia-ficha">
        <p className="text-tinta-2">De {p.de}. {d ? `Tiene ${d.modelos.length} modelos en el catálogo.` : ""}</p>
        <section><Rotulo>En qué te acierta</Rotulo><p className="text-sm text-tinta-2">Aún no lo sé: hace falta que Esme haya comprobado al menos {ACIERTO_MINIMO} tareas con esta IA.</p></section>
        <section><Rotulo>Fijar para este tipo de trabajo</Rotulo>
          <ToggleGroup.Root type="multiple" value={fijas} onValueChange={fijar} className="flex gap-2">
            {TRABAJOS.map((t) => <ToggleGroup.Item key={t} value={t} className={cn("rounded-full border border-raya-fuerte px-3.5 py-1.5 text-sm data-[state=on]:border-tinta data-[state=on]:bg-capa-3")}>{t}</ToggleGroup.Item>)}
          </ToggleGroup.Root>
          <p className="mt-2 text-xs text-tinta-3">Se guarda solo en esta cara.</p>
        </section>
        {p.clave && (
          <section><Rotulo>Conectar con una clave</Rotulo>
            <form onSubmit={(e) => { e.preventDefault(); validar(); }} className="flex gap-2">
              <input data-testid="clave" type="password" autoComplete="off" aria-label={`Clave de ${p.nombre}`} value={clave} onChange={(e) => setClave(e.target.value)} placeholder={p.clave.ejemplo} className="cifra h-9 min-w-0 flex-1 rounded-control border border-raya-fuerte bg-suelo px-3 text-sm outline-none focus:border-tinta" />
              <Boton type="submit" tono="suave" disabled={!clave}><KeyRound className="size-4" />Comprobar</Boton>
            </form>
            <p className="mt-2 text-sm text-tinta-2" data-testid="clave-msg">{msg ?? "Simulado: en esta versión la clave no se guarda ni se envía."}</p>
          </section>
        )}
        {p.suscripcion && <section><Rotulo>Con tu suscripción</Rotulo><p className="text-sm text-tinta-2">{p.suscripcion}: se conecta desde la app de escritorio (todavía no está en esta versión).</p></section>}
        {p.local && <section><Rotulo>En tu ordenador</Rotulo><p className="text-sm text-tinta-2">Ollama corre en tu ordenador. En este equipo no se ha probado, así que no lo arranco.</p></section>}
      </div>
    </Hoja>
  );
}

export function TusIAs() {
  const clavePuesta = useEsme((e) => conClave(e.entorno).length > 0);
  const { gasto, escalera, ensayo } = useEsme((e) => {
    const mes = new Date().getMonth();
    return { gasto: [...e.sesiones.values()].filter((s) => new Date(s.creada).getMonth() === mes).reduce((t, s) => t + s.coste, 0), escalera: e.escalera, ensayo: e.modelos.filter((m) => m.id.startsWith("falso")) };
  });
  const [datos, setDatos] = useState<Record<string, Dato>>({});
  const [abierta, setAbierta] = useState<string | null>(null);
  const [fijas] = useState(() => leer<Record<string, string>>("fijas", {}));
  useEffect(() => {
    let vivo = true;
    for (const p of PROVEEDORES) {
      if (p.local) { setDatos((x) => ({ ...x, [p.id]: { modelos: [] } })); continue; }
      void cliente().llamar("modelo.listar", { buscar: p.buscar, limite: 500 }).then((r) => { if (vivo) setDatos((x) => ({ ...x, [p.id]: { modelos: (r.modelos as ModeloInfo[]).filter((m) => m.proveedor && p.ids.includes(m.proveedor)) } })); }).catch(() => undefined);
    }
    return () => { vivo = false; };
  }, []);
  const elegida = PROVEEDORES.find((p) => p.id === abierta);
  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 px-4 pt-5 pb-28 md:pb-12">
      <div className="grid gap-3 md:grid-cols-2">
        <Tarjeta><Rotulo>Gasto del mes</Rotulo><div className="cifra text-2xl"><NumberFlow value={gasto} format={{ style: "currency", currency: "USD", minimumFractionDigits: 2 }} locales="es-ES" /></div><p className="text-xs text-tinta-3">medido, de los recibos de tus encargos</p></Tarjeta>
        <Tarjeta><Rotulo>Si una se queda sin cuota</Rotulo><p className="text-sm text-tinta-2">{escalera.length ? `Sigue este orden: ${escalera.join(" → ")}` : "Este servidor aún no tiene un orden de relevo: si una IA se queda sin cuota, Esme te pregunta quién sigue."}</p></Tarjeta>
      </div>
      {ensayo.length > 0 && (
        <section data-testid="ia-ensayo"><Rotulo>Lo que se puede usar ahora</Rotulo>
          <Tarjeta className="flex items-center gap-3"><Logo id="falso" className="size-6" /><div className="flex-1"><div className="font-medium">Modelos de ensayo</div><div className="text-sm text-tinta-2">{ensayo.length} modelos falsos del harness: contestan de mentira, pero todo lo demás (copia, aprobación, comprobación, recibo) es real.</div></div><Chip vivo><Check className="size-3" />Lista</Chip></Tarjeta></section>
      )}
      <section><Rotulo>Proveedores</Rotulo>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{PROVEEDORES.map((p) => <Tarjeta1 key={p.id} p={p} d={datos[p.id]} alAbrir={() => setAbierta(p.id)} fijada={Object.entries(fijas).filter(([, id]) => id === p.id).map(([t]) => t)} />)}</div>
        {!clavePuesta && <p className="mt-3 text-xs text-tinta-3">Ningún proveedor real está conectado: el servidor tiene todo su catálogo de modelos a la vista, pero sin clave ninguno contesta.</p>}
      </section>
      {elegida && <FichaIA p={elegida} d={datos[elegida.id]} alCerrar={() => setAbierta(null)} />}
    </div>
  );
}
