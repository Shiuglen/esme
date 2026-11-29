import { EllipsisVertical, FileDiff, History, Square, Undo2 } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useEffect, useState } from "react";
import { aplicar, bifurcar, cancelar, descartar, dirigir, pensarMas, queLoIntenteOtra, quitarDeCola, resumir, seguir, verificar, volverA } from "@/nucleo/acciones";
import { avisar, cliente, enMarcha, hayCopia, useEsme, type Sesion } from "@/nucleo/estado";
import { useAhora } from "@/nucleo/hooks";
import { nombreModelo, proveedorDe } from "@/nucleo/proveedores";
import { dinero, duracion, hora, nombreCarpeta, primeraLinea, TIPO_CAMBIO } from "@/nucleo/textos";
import type { Diferencia } from "@/nucleo/tipos";
import { Boton, Chip, Rotulo, Tarjeta, cn } from "@/ui/base";
import { DiffVista } from "@/ui/DiffVista";
import { Logo } from "@/ui/Logo";
import { Sello } from "@/ui/Sello";
import { Crecer } from "./Crecer";
import { TarjetaNecesita } from "./Necesita";

export const titularDe = (s: Sesion): string => (s.textos.length ? primeraLinea(s.textos[s.textos.length - 1]!) : enMarcha(s) ? "Está trabajando…" : primeraLinea(s.tarea));
const VERBO: Record<string, string> = { escribir: "Escribiendo", editar: "Editando", leer: "Leyendo", ejecutar: "Ejecutando una orden" };

export function LineaViva({ s }: { s: Sesion }) {
  const ahora = useAhora(true);
  const [escribiendo, setEscribiendo] = useState(false);
  const [texto, setTexto] = useState("");
  const ultima = s.llamadas[s.llamadas.length - 1];
  const que = ultima ? `${VERBO[ultima.nombre] ?? ultima.nombre}${(ultima.parametros as any)?.path ? ` ${(ultima.parametros as any).path}` : ""}` : "Preparando…";
  return (
    <Tarjeta data-testid="linea-viva" className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <Logo id={s.modelo} className="size-4" /><span className="font-medium">{nombreModelo(s.modelo)}</span>
        <span className="text-tinta-2">{que}</span>
        <span className="cifra text-tinta-3">{s.ficheros.length} {s.ficheros.length === 1 ? "fichero" : "ficheros"} · {duracion(ahora - (s.inicio ?? s.creada))} · {dinero(s.coste)}</span>
      </div>
      {s.reintento && <p className="text-sm text-tinta-2">{s.reintento}</p>}
      {s.cola.length > 0 && (
        <ul data-testid="cola" className="space-y-1.5">
          {s.cola.map((c) => <li key={c.id} className="flex items-center gap-2 text-sm text-tinta-2"><span className="min-w-0 flex-1 truncate">Le dijiste: «{c.texto}»</span><Boton tono="fantasma" talla="s" onClick={() => void quitarDeCola(s.id, c.id)}>Quitar</Boton></li>)}
        </ul>
      )}
      {escribiendo && (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (texto.trim()) { void dirigir(s.id, texto.trim()); setTexto(""); setEscribiendo(false); } }}>
          <input autoFocus aria-label="Dile algo a la IA" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Dile algo mientras trabaja…" className="h-9 min-w-0 flex-1 rounded-control border border-raya-fuerte bg-suelo px-3 text-base outline-none focus:border-tinta" />
          <Boton type="submit" talla="s" tono="suave">Enviar</Boton>
        </form>
      )}
      <div className="flex gap-2">
        <Boton talla="s" tono="borde" onClick={() => setEscribiendo(!escribiendo)}>Escribirle</Boton>
        <Boton talla="s" tono="borde" data-testid="parar" onClick={() => void cancelar(s.id)}><Square className="size-3.5" />Parar</Boton>
      </div>
    </Tarjeta>
  );
}

function Cambios({ s }: { s: Sesion }) {
  const [d, setD] = useState<{ archivos: Diferencia[]; parche: string; truncado: boolean } | null>(null);
  const [avisos, setAvisos] = useState<string[]>([]);
  useEffect(() => {
    if (!hayCopia(s)) return;
    let vivo = true;
    void Promise.all([cliente().llamar("copia.diferencia", { sesion: s.id, maxParche: 60000 }), cliente().llamar("copia.avisos", { sesion: s.id })]).then(([a, b]) => { if (vivo) { setD(a); setAvisos(b.avisos); } }).catch(() => undefined);
    return () => { vivo = false; };
  }, [s.id, s.estado, s.fin]);
  if (!d) return null;
  return (
    <section data-testid="cambios">
      <Rotulo>Cambios</Rotulo>
      <ul className="mb-3 space-y-1">
        {d.archivos.length === 0 && <li className="text-sm text-tinta-3">No tocó ningún fichero.</li>}
        {d.archivos.map((f) => <li key={f.ruta} className="flex items-center gap-2 text-sm"><FileDiff aria-hidden className="size-4 text-tinta-3" /><span className="cifra">{f.ruta}</span><Chip>{TIPO_CAMBIO[f.tipo]}</Chip></li>)}
      </ul>
      {avisos.map((a) => <p key={a} className="mb-2 text-sm text-tinta">⚠ {a}</p>)}
      <DiffVista parche={d.parche} truncado={d.truncado} />
    </section>
  );
}

function Momentos({ s }: { s: Sesion }) {
  if (s.puntos.length === 0 || enMarcha(s)) return null;
  return (
    <details className="group rounded-tarjeta border border-raya p-3">
      <summary className="flex cursor-pointer list-none items-center gap-2 text-sm text-tinta-2"><History aria-hidden className="size-4" />Momentos ({s.puntos.length})</summary>
      <ul className="mt-2 space-y-2">
        {s.puntos.map((p) => (
          <li key={p.punto} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="cifra text-tinta-3">{hora(p.en)}</span><span className="min-w-0 flex-1 truncate">{p.etiqueta}</span>
            <Boton tono="fantasma" talla="s" onClick={() => void volverA(s.id, p.punto)}>Volver aquí</Boton>
            <Boton tono="fantasma" talla="s" onClick={() => void bifurcar(s.id, p.punto)}>Probar otro camino desde aquí</Boton>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Relevo({ s }: { s: Sesion }) {
  const otra = useEsme((e) => e.modelos.map((m) => m.id).find((m) => m !== s.modelo));
  if (!s.corte) return null;
  return (
    <Tarjeta data-testid="relevo" className="space-y-2">
      <p className="text-sm">{nombreModelo(s.modelo)} se quedó sin cuota. {otra ? `¿Sigue ${nombreModelo(otra)}?` : "No hay otra IA lista."}</p>
      {otra && s.corte.relevo && <Boton talla="s" tono="suave" onClick={async () => { await cliente().llamar("sesion.configurar", { sesion: s.id, modelo: otra }).catch((e) => avisar(String(e.message), "error")); await seguir(s.id); }}>Sí, que siga {nombreModelo(otra)}</Boton>}
    </Tarjeta>
  );
}

const FRASE_ESTADO: Record<string, string> = {
  creando: "está preparando su copia", "en-marcha": "está trabajando", terminada: "lo terminó", cancelada: "lo dejó cuando lo paraste", cortada: "se quedó a medias", error: "no pudo terminarlo",
  aplicada: "lo hizo, y ya está en tu carpeta", descartada: "lo hizo, y lo deshiciste", cerrada: "lo hizo",
};

/** El resultado de un encargo: lo mismo en el escenario de Pedir que en la hoja de Encargos. */
export function Resultado({ id, plantilla }: { id: string; plantilla?: string }) {
  const s = useEsme((e) => e.sesiones.get(id));
  const carpeta = useEsme((e) => e.meta[id]?.carpeta);
  if (!s) return <p className="text-tinta-3">No encuentro ese encargo.</p>;
  const marcha = enMarcha(s);
  const noPaso = s.verificacion?.veredicto === "no-paso";
  const copia = hayCopia(s);
  const p = proveedorDe(s.modelo);
  return (
    <div data-testid="resultado" data-sesion={s.id} data-estado={s.estado} className="space-y-4">
      <p className="titular text-[clamp(1.5rem,2.4vw,2.125rem)]" data-testid="titular">{titularDe(s)}</p>
      <p className="max-w-[38rem] text-base leading-relaxed text-tinta-2">
        Pediste: «{primeraLinea(s.tarea, 200)}». <Logo id={s.modelo} className="mr-1 inline size-4 align-[-2px] text-tinta" /><span className="font-medium text-tinta">{nombreModelo(s.modelo)}</span>{p && null}
        {s.modelo.startsWith("falso") ? ", una IA de ensayo," : ""} {FRASE_ESTADO[s.estado] ?? "lo tiene"}{carpeta ? <> en una copia de <span className="font-medium text-tinta">{nombreCarpeta(carpeta)}</span></> : null}.
        {" "}Costó {dinero(s.coste)}, medido{s.fin && s.inicio ? `, y tardó ${duracion(s.fin - s.inicio)}` : ""}.
      </p>
      {s.aprobaciones.map((a) => <TarjetaNecesita key={a.id} a={a} modelo={s.modelo} />)}
      {marcha && <LineaViva s={s} />}
      <Relevo s={s} />
      {s.error && !marcha && <Tarjeta className="text-sm">No terminó: {s.error}</Tarjeta>}
      <Sello recibo={s.verificacion} trabajando={marcha} plantilla={plantilla} arreglo={s.arreglo} />
      {copia && <Cambios s={s} />}
      <Momentos s={s} />
      {copia && (
        <div className="flex flex-wrap items-center gap-2" data-testid="botones">
          <Boton data-testid="quedarmelo" tono={noPaso ? "borde" : "principal"} onClick={() => void aplicar(s.id)}>Quedármelo</Boton>
          <Boton data-testid="deshacer" tono="borde" onClick={() => void descartar(s.id)}><Undo2 className="size-4" />Deshacer</Boton>
          <Boton data-testid="otra" tono={noPaso ? "fuerte" : "fantasma"} className={cn(noPaso && "order-first")} onClick={() => void queLoIntenteOtra(s.id)}>Que lo intente otra</Boton>
          {(s.estado === "cortada" || s.estado === "cancelada") && <Boton tono="suave" onClick={() => void seguir(s.id)}>Retomar</Boton>}
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild><Boton tono="fantasma" talla="i" aria-label="Más"><EllipsisVertical className="size-4" /></Boton></DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content align="end" sideOffset={6} className="z-[80] min-w-56 rounded-control border border-raya-fuerte bg-capa-1 p-1 shadow-hoja">
                {[
                  ["Comprobar otra vez", () => void verificar(s.id)],
                  ["Piensa más", () => void pensarMas(s.id)],
                  ["Resumir para seguir", async () => { const r = await resumir(s.id); if (r) avisar(`Resumido: de ${r.antes.fichas} a ${r.despues.fichas} fichas.${r.memoria.perdidos.length ? ` Se perdió: ${r.memoria.perdidos.join(", ")}.` : " No se perdió ningún dato que la tarea necesite."}`); }],
                ].map(([t, f]) => <DropdownMenu.Item key={t as string} onSelect={f as () => void} className="cursor-pointer rounded-[4px] px-2.5 py-2 text-sm outline-none data-[highlighted]:bg-capa-3">{t as string}</DropdownMenu.Item>)}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>
      )}
      {s.estado === "aplicada" && <p className="text-sm text-tinta-2" data-testid="aplicada">Quedó en tu carpeta. Deshacer algo ya aplicado todavía no existe: solo se puede deshacer antes de «Quedármelo».</p>}
      {s.estado === "descartada" && <p className="text-sm text-tinta-2" data-testid="descartada">Deshecho. Tu carpeta nunca se tocó.</p>}
      {noPaso && !marcha && <Crecer sesion={s.id} />}
    </div>
  );
}
