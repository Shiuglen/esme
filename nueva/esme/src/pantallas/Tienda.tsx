import { useVirtualizer } from "@tanstack/react-virtual";
import { Box, Check, Search, ShieldQuestion } from "lucide-react";
import { Switch, Tabs, ToggleGroup } from "radix-ui";
import { useEffect, useRef, useState } from "react";
import { avisar, cambiar, cliente, poner, useEsme } from "@/nucleo/estado";
import { guardar } from "@/nucleo/ajustes";
import { PERMISO_EN_LLANO, plural } from "@/nucleo/textos";
import type { Cosa, Instalado, Manifiesto, Prueba } from "@/nucleo/tipos";
import { Boton, Chip, Rotulo, Tarjeta, cn } from "@/ui/base";
import { Hoja } from "@/ui/Hoja";

const TIPOS = [["", "Todo"], ["servidor", "Servidores"], ["modelo", "Modelos"], ["paquete", "Paquetes"], ["skill", "Skills"]] as const;
const COMO: Record<string, string> = {
  npm: "Se instala como un paquete de npm y corre en tu ordenador, dentro de una caja.",
  "http-remoto": "Es un servidor que está en internet: no se instala nada, se habla con él por la red.",
  pypi: "Es un paquete de Python: Esme todavía no sabe instalarlos.",
  ninguno: "No dice cómo instalarla.",
};
const SUGERENCIAS = ["hora", "github", "ficheros", "base de datos", "pdf"];

type Etapa = "ficha" | "permisos" | "hecho";
function Ficha({ id, alCerrar }: { id: string; alCerrar: () => void }) {
  const mentira = useEsme((e) => !!e.entorno?.tiendaDeMentira);
  const [m, setM] = useState<Manifiesto | null>(null);
  const [instalado, setInstalado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [prueba, setPrueba] = useState<Prueba | "probando" | null>(null);
  const [etapa, setEtapa] = useState<Etapa>("ficha");
  const [extra, setExtra] = useState<string[]>([]);
  const [resultado, setResultado] = useState<{ estado: string; motivos: string[] } | null>(null);
  const [trabajando, setTrabajando] = useState(false);
  useEffect(() => { void cliente().llamar("tienda.ficha", { id }).then((r) => { setM(r.manifiesto); setInstalado(r.instalado); }).catch((e) => setError(e.message)); }, [id]);
  useEffect(() => () => { cambiar((e) => { e.pendienteInstalacion = null; }); }, []);

  const probar = async () => { setPrueba("probando"); try { setPrueba((await cliente().llamar("tienda.probar", { id })).prueba); } catch (e: any) { setPrueba(null); avisar(`No se pudo probar: ${e.message}`, "error"); } };
  const obtener = () => { if (!m) return; setEtapa("permisos"); poner("pendienteInstalacion", { id: m.id, nombre: m.nombre, permisos: m.permisos.length }); };
  const instalar = async () => {
    if (!m) return; setTrabajando(true);
    const concedido = [...m.permisos.filter((p) => p.obligatorio).map((p) => p.clave), ...extra];
    try {
      const r = await cliente().llamar("tienda.instalar", { id, concedido });
      setResultado({ estado: r.estado, motivos: r.motivos ?? [] });
      if (r.estado === "instalado") setInstalado(true);
      setEtapa("hecho"); poner("pendienteInstalacion", null);
    } catch (e: any) { avisar(`No se pudo instalar: ${e.message}`, "error"); } finally { setTrabajando(false); }
  };
  const deshacer = async () => { try { const r = await cliente().llamar("tienda.desinstalar", { id }); if (r.estado === "desinstalado") { setInstalado(false); setResultado(null); setEtapa("ficha"); avisar("Deshecho: la carpeta de la Tienda quedó como estaba."); } } catch (e: any) { avisar(e.message, "error"); } };

  if (error) return <Hoja abierta alCerrar={alCerrar} titulo="Ficha"><p className="text-tinta-2">No pude abrir la ficha: {error}</p></Hoja>;
  if (!m) return <Hoja abierta alCerrar={alCerrar} titulo="Ficha"><p className="text-tinta-3">Abriendo la ficha…</p></Hoja>;
  const pie = etapa === "ficha" ? (
    <div className="flex flex-wrap gap-2">
      {instalado ? <Boton data-testid="desinstalar" tono="borde" onClick={() => void deshacer()}>Deshacer: quitarla</Boton> : <Boton data-testid="obtener" tono="principal" disabled={!m.instalable} onClick={obtener}>Obtener</Boton>}
      <Boton data-testid="probar-caja" tono="suave" disabled={!m.instalable || prueba === "probando"} onClick={() => void probar()}>Probar en caja</Boton>
      <Boton tono="borde" disabled title="Necesita probar tu encargo real con y sin la pieza: aún no">Probar con lo tuyo · Aún no</Boton>
    </div>
  ) : etapa === "permisos" ? (
    <div className="flex gap-2"><Boton data-testid="instalar" tono="principal" disabled={trabajando} onClick={() => void instalar()}>{trabajando ? "Probando e instalando…" : "Conceder e instalar"}</Boton><Boton tono="fantasma" onClick={() => { setEtapa("ficha"); poner("pendienteInstalacion", null); }}>Atrás</Boton></div>
  ) : instalado ? <Boton data-testid="desinstalar" tono="borde" onClick={() => void deshacer()}>Deshacer: quitarla</Boton> : <Boton onClick={() => setEtapa("ficha")}>Volver a la ficha</Boton>;

  return (
    <Hoja abierta alCerrar={alCerrar} titulo={m.nombre} pie={pie}>
      <div className="space-y-6" data-testid="ficha-tienda" data-etapa={etapa}>
        {etapa === "permisos" ? (
          <section data-testid="permisos">
            <Rotulo>Antes de instalarla, revisa lo que pide</Rotulo>
            {mentira && <Tarjeta className="mb-3 text-sm text-tinta-2" data-testid="aviso-mentira">En esta versión, «Obtener» instala un servidor de <b className="text-tinta">mentira</b> con el nombre de este paquete, no el programa real (el real necesitaría bajarlo de internet). Los permisos, la prueba en la caja, el bloqueo por huella y el deshacer son los de verdad.</Tarjeta>}
            <ul className="space-y-2">
              {m.permisos.map((p) => (
                <li key={p.clave} className="flex items-start gap-3 rounded-tarjeta border border-raya p-3">
                  <Switch.Root aria-label={p.clave} checked={p.obligatorio || extra.includes(p.clave)} disabled={p.obligatorio} onCheckedChange={(v) => setExtra(v ? [...extra, p.clave] : extra.filter((x) => x !== p.clave))} className="mt-0.5 h-5 w-9 flex-none rounded-full bg-capa-3 data-[state=checked]:bg-tinta data-[disabled]:opacity-70"><Switch.Thumb className="block size-4 translate-x-0.5 rounded-full bg-tinta-2 transition-transform data-[state=checked]:translate-x-[18px] data-[state=checked]:bg-suelo" /></Switch.Root>
                  <div><div className="text-sm font-medium">{PERMISO_EN_LLANO[p.capacidad] ?? p.capacidad} {p.obligatorio ? <Chip className="ml-1">Hace falta</Chip> : <Chip className="ml-1">Opcional</Chip>}</div><div className="text-xs text-tinta-2">{p.detalle}</div></div>
                </li>
              ))}
              {m.permisos.length === 0 && <li className="text-sm text-tinta-2">No pide ningún permiso.</li>}
            </ul>
          </section>
        ) : (
          <>
            <section><p className="text-tinta-2">{m.descripcion || "No trae descripción."}</p><div className="mt-2 flex flex-wrap gap-2"><Chip>{m.tipo}</Chip><Chip>versión {m.version || "?"}</Chip>{instalado && <Chip vivo><Check className="size-3" />La tienes</Chip>}</div></section>
            <section><Rotulo>De dónde viene</Rotulo><p className="text-sm text-tinta-2">{m.origen.fuente}{/^https?:\/\//.test(m.origen.repo) ? <> · <a className="underline underline-offset-2" href={m.origen.repo} target="_blank" rel="noreferrer noopener">{m.origen.repo.replace(/^https?:\/\//, "")}</a></> : ""}{m.origen.licencia ? ` · licencia ${m.origen.licencia}` : ""}{m.origen.fecha ? ` · ${m.origen.fecha.slice(0, 10)}` : ""}</p></section>
            <section data-testid="como-se-instala"><Rotulo>Cómo se pone en marcha</Rotulo><p className="text-sm text-tinta-2">{COMO[m.instalacion.metodo] ?? "No dice cómo instalarla."}</p></section>
            <section><Rotulo>Quién la firma</Rotulo><p className="flex items-center gap-2 text-sm text-tinta-2"><ShieldQuestion aria-hidden className="size-4" />{m.firma.firmada && m.firma.por ? m.firma.por : "Nadie firma esto."} <span className="text-tinta-3">{m.firma.nota}</span></p></section>
            <section><Rotulo>Lo que pide</Rotulo><ul className="space-y-1.5">{m.permisos.map((p) => <li key={p.clave} className="text-sm"><span className="text-tinta">{PERMISO_EN_LLANO[p.capacidad]}</span> <span className="text-xs text-tinta-3">· {p.obligatorio ? "hace falta" : "opcional"}</span><span className="block text-xs text-tinta-3">{p.detalle}</span></li>)}{m.permisos.length === 0 && <li className="text-sm text-tinta-3">No pide nada.</li>}</ul></section>
            <section data-testid="no-se-sabe"><Rotulo>Lo que no se sabe</Rotulo><ul className="list-disc space-y-1 pl-5 text-sm text-tinta-2">{m.noSeSabe.map((x) => <li key={x}>{x}</li>)}{m.noSeSabe.length === 0 && <li>Nada que avisar.</li>}</ul></section>
            {!m.instalable && <Tarjeta className="text-sm text-tinta-2">No se puede obtener todavía: {m.motivoNoInstalable ?? "no trae cómo instalarla."}</Tarjeta>}
            {prueba && (
              <section data-testid="prueba"><Rotulo>Prueba en caja</Rotulo>
                {prueba === "probando" ? <p className="text-sm text-tinta-2">Arrancándola en una caja sin internet…</p> : (
                  <Tarjeta className="space-y-1 text-sm"><p className="font-medium">{prueba.ok ? "Pasó la prueba" : "No pasó la prueba"} <span className="font-normal text-tinta-3">· no deja nada instalado</span></p>
                    <p className="text-tinta-2">{plural(prueba.herramientas.length, "herramienta", "herramientas")} · <span className="cifra">{prueba.fichasTotal} fichas</span> de peso en el contexto</p>
                    {prueba.llamadaPrueba && <p className="cifra text-xs text-tinta-3">{prueba.llamadaPrueba.herramienta}: {prueba.llamadaPrueba.salida.slice(0, 120)}</p>}
                    {[...prueba.violaciones, ...prueba.motivos].map((x) => <p key={x} className="text-tinta">⚠ {x}</p>)}</Tarjeta>
                )}
              </section>
            )}
            {etapa === "hecho" && resultado && (
              <section data-testid="resultado-instalar" data-estado={resultado.estado}><Tarjeta className="text-sm">{resultado.estado === "instalado" ? <>Instalada. {mentira && <span className="text-tinta-2">Es el servidor de mentira de esta versión; se puede deshacer entera.</span>}</> : <>No se instaló: {resultado.motivos.join(" · ") || resultado.estado}</>}</Tarjeta></section>
            )}
          </>
        )}
      </div>
    </Hoja>
  );
}

const PLANTILLAS = [
  { id: "web", nombre: "Desarrollo web", d: "Para quien construye páginas: pruebas y tipos antes de dar nada por bueno.", ias: ["falso:nota"], reglas: ["Permitir npm test y npm run build", "Preguntar antes de npm install"], agentes: ["Revisor de cambios"], recetas: [{ nombre: "Arregla el fallo", tarea: "Arregla el fallo que rompe las pruebas" }, { nombre: "Añade una prueba", tarea: "Añade una prueba para lo último que cambió" }], comprobacion: "npm test y el tipado" },
  { id: "texto", nombre: "Escribir y revisar", d: "Para textos largos: una IA escribe y otra revisa.", ias: ["falso"], reglas: ["Nunca tocar ficheros fuera de la carpeta"], agentes: ["Corrector"], recetas: [{ nombre: "Resume este documento", tarea: "Resume este documento en diez líneas" }], comprobacion: "que el fichero exista y no esté vacío" },
  { id: "datos", nombre: "Datos y hojas", d: "Para tablas y cuentas: la comprobación recalcula los totales.", ias: ["falso:lento", "falso"], reglas: ["Solo lectura en la carpeta de datos originales"], agentes: ["Auditor de cifras"], recetas: [{ nombre: "Totales por región", tarea: "Suma el importe por región y guárdalo en resumen.json" }], comprobacion: "recalcular los totales con otro método" },
];
function Plantillas() {
  const puesta = useEsme((e) => e.plantilla?.id);
  const [ver, setVer] = useState<string | null>(null);
  const p = PLANTILLAS.find((x) => x.id === ver);
  return (
    <div className="space-y-3" data-testid="plantillas">
      <p className="text-sm text-tinta-2">Una plantilla cambia cómo trabaja Esme: qué IAs van primero, qué reglas sigue, cómo comprueba. El catálogo real todavía no trae ninguna, así que estas son de ejemplo.</p>
      <div className="grid gap-3 md:grid-cols-3">{PLANTILLAS.map((x) => <button key={x.id} data-testid="plantilla" onClick={() => setVer(x.id)} className="rounded-tarjeta border border-raya bg-capa-2 p-4 text-left hover:bg-capa-3"><div className="flex items-center gap-2 font-medium">{x.nombre}<Chip>De ejemplo</Chip>{puesta === x.id && <Chip vivo>La tienes</Chip>}</div><p className="mt-1 text-sm text-tinta-2">{x.d}</p></button>)}</div>
      {p && (
        <Hoja abierta alCerrar={() => setVer(null)} titulo={p.nombre} pie={<div className="flex gap-2">{puesta === p.id ? <Boton tono="borde" onClick={() => { cambiar((e) => { e.plantilla = null; }); guardar("plantilla", null); setVer(null); }}>Quitarla</Boton> : <Boton data-testid="poner-plantilla" tono="principal" onClick={() => { const v = { id: p.id, nombre: p.nombre, ias: p.ias, recetas: p.recetas, comprobacion: p.comprobacion }; cambiar((e) => { e.plantilla = v; }); guardar("plantilla", v); avisar(`Puesta «${p.nombre}». Mantén pulsada la marca «esme» para quitarla.`); setVer(null); }}>Ponérmela</Boton>}</div>}>
          <div className="space-y-5"><Chip>De ejemplo</Chip><p className="text-tinta-2">{p.d}</p>
            {([["IAs preferidas", p.ias.join(", ")], ["Reglas", p.reglas.join(" · ")], ["Agentes", p.agentes.join(", ")], ["Recetas", p.recetas.map((r) => r.nombre).join(" · ")], ["Cómo se comprueba", p.comprobacion]] as const).map(([t, v]) => <section key={t}><Rotulo>{t}</Rotulo><p className="text-sm">{v}</p></section>)}
            <p className="text-xs text-tinta-3">Ponérsela es una sola revisión con todos los permisos. Se nota en tres sitios: la fila de IAs se reordena, las recetas salen bajo la línea y el sello dice cómo se comprueba.</p></div>
        </Hoja>
      )}
    </div>
  );
}

function Catalogo() {
  const resumen = useEsme((e) => e.entorno?.catalogo as any);
  const entrante = useEsme((e) => e.buscarTienda);
  const [q, setQ] = useState("mcp");
  const [tipo, setTipo] = useState("");
  const [res, setRes] = useState<Cosa[] | null>(null);
  const [abierta, setAbierta] = useState<string | null>(null);
  useEffect(() => { if (entrante) { setQ(entrante); poner("buscarTienda", ""); } }, [entrante]);
  useEffect(() => {
    if (!q.trim()) { setRes([]); return; }
    let vivo = true;
    const t = setTimeout(() => { void cliente().llamar("tienda.buscar", { consulta: q.trim().slice(0, 200), ...(tipo ? { tipo } : {}), limite: 50 }).then((r) => { if (vivo) setRes(r.resultados); }).catch(() => { if (vivo) setRes([]); }); }, 250);
    return () => { vivo = false; clearTimeout(t); };
  }, [q, tipo]);
  const cont = useRef<HTMLDivElement>(null);
  const virt = useVirtualizer({ count: res?.length ?? 0, getScrollElement: () => cont.current, estimateSize: () => 96, overscan: 6 });
  const cuenta = (t: string) => (t ? resumen?.por_tipo?.[t] : resumen?.total);
  return (
    <div className="space-y-4">
      <div className="relative"><Search aria-hidden className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-tinta-3" />
        <input data-testid="buscar-tienda" aria-label="Buscar en la Tienda" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Buscar entre ${(resumen?.total ?? 74999).toLocaleString("es-ES")} cosas`} className="h-10 w-full rounded-control border border-raya-fuerte bg-capa-2 pr-3 pl-9 text-base outline-none focus:border-tinta" /></div>
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup.Root type="single" value={tipo} onValueChange={(v) => setTipo(v ?? "")} className="sin-barra flex gap-2 overflow-x-auto">
          {TIPOS.map(([v, t]) => <ToggleGroup.Item key={v} value={v} className="rounded-full border border-raya-fuerte px-3.5 py-1.5 text-sm whitespace-nowrap data-[state=on]:border-tinta data-[state=on]:bg-capa-3">{t} <span className="cifra text-tinta-3">{cuenta(v)?.toLocaleString("es-ES")}</span></ToggleGroup.Item>)}
        </ToggleGroup.Root>
        <span className="text-xs text-tinta-3">Sugerencias:</span>{SUGERENCIAS.map((s) => <button key={s} onClick={() => setQ(s)} className="text-sm text-tinta-2 underline underline-offset-2 hover:text-tinta">{s}</button>)}
      </div>
      <div ref={cont} className="h-[58dvh] overflow-y-auto" data-testid="resultados-tienda" style={{ contain: "strict" }}>
        {res && res.length === 0 && <p className="p-2 text-sm text-tinta-3">No encontré nada con eso. Prueba con otra palabra.</p>}
        <div style={{ height: virt.getTotalSize(), position: "relative" }}>
          {virt.getVirtualItems().map((v) => {
            const c = res![v.index]!;
            return (
              <div key={c.id} data-index={v.index} ref={virt.measureElement} style={{ position: "absolute", top: 0, left: 0, width: "100%", transform: `translateY(${v.start}px)` }} className="pb-2">
                <button data-testid="cosa" data-id={c.id} onClick={() => setAbierta(c.id)} className="flex w-full items-start gap-3 rounded-tarjeta border border-raya bg-capa-2 p-3.5 text-left hover:bg-capa-3">
                  <Box aria-hidden className="mt-0.5 size-5 flex-none text-tinta-3" />
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium">{c.titulo || c.nombre}</span><span className="line-clamp-2 text-sm text-tinta-2">{c.descripcion || "Sin descripción."}</span></span>
                  <span className="flex flex-none flex-col items-end gap-1"><Chip>{c.tipo}</Chip>{c.instalable && <Chip vivo>Se puede obtener</Chip>}</span>
                </button>
              </div>
            );
          })}
        </div>
      </div>
      {abierta && <Ficha id={abierta} alCerrar={() => setAbierta(null)} />}
    </div>
  );
}

export function Tienda() {
  return (
    <div className="mx-auto w-full max-w-5xl px-4 pt-5 pb-28 md:pb-12">
      <Tabs.Root defaultValue="catalogo">
        <Tabs.List className="mb-4 flex gap-5 border-b border-raya">
          {([["catalogo", "Catálogo"], ["plantillas", "Plantillas"]] as [string, string][]).map(([v, t]) => <Tabs.Trigger key={v} value={v} className={cn("-mb-px border-b-2 border-transparent pb-2.5 text-base text-tinta-2 data-[state=active]:border-tinta data-[state=active]:text-tinta")}>{t}</Tabs.Trigger>)}
        </Tabs.List>
        <Tabs.Content value="catalogo"><Catalogo /></Tabs.Content>
        <Tabs.Content value="plantillas"><Plantillas /></Tabs.Content>
      </Tabs.Root>
    </div>
  );
}
export type { Instalado };
