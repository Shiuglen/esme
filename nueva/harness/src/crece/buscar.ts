// BUSCAR: lo que ya existe y encaja con la petición. Dos fuentes: el catálogo de la Tienda (búsqueda de texto) y lo ya instalado
// (skills, servidores de la Tienda y lo creado antes). Se reúnen, se ORDENAN por encaje (con el modelo; el falso en las pruebas; si el
// modelo no ordena bien, por palabras) y se enseñan los 3 mejores con lo que piden para funcionar.
// Garantiza: todo texto del catálogo se trata como DATO (nunca llega a la sintaxis de la búsqueda ni como instrucción al modelo);
// lo no instalable sale marcado con su motivo; «lo que pide» sale del manifiesto y lo no sabido se dice, no se inventa.
import type { Catalogo, Cosa } from "../tienda/catalogo.js";
import { aManifiesto } from "../tienda/manifiesto.js";
import type { Tienda } from "../tienda/tienda.js";
import type { AlmacenSkills } from "../skills/index.js";
import type { AlmacenCreadas } from "./creadas.js";
import { palabrasDe, type Ordenador } from "./modelo.js";
import type { Candidato } from "./tipos.js";

export type FuentesBusqueda = {
  readonly catalogo?: Catalogo;
  readonly tienda?: Tienda;
  readonly skills?: AlmacenSkills;
  readonly creadas?: AlmacenCreadas;
};

type Previo = { cand: Omit<Candidato, "encaje">; texto: string };

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
/** Cuántas de las palabras aparecen (por prefijo de raíz: «ventas» casa con «venta»). */
function aciertos(palabras: readonly string[], texto: string): number {
  const t = norm(texto);
  return palabras.filter((p) => { const q = norm(p); const raiz = q.length > 5 ? q.slice(0, q.length - 2) : q; return t.includes(raiz); }).length;
}

function deCatalogo(c: Cosa): Previo {
  const m = aManifiesto(c);
  const pide = m.permisos.map((p) => `${p.obligatorio ? "[obligatorio] " : "[opcional] "}${p.clave}: ${p.detalle}`);
  const cand: Omit<Candidato, "encaje"> = { id: c.id, tipo: c.tipo, nombre: c.titulo || c.nombre, descripcion: c.descripcion, origen: "catalogo", instalable: m.instalable, ...(m.motivoNoInstalable ? { motivoNoInstalable: m.motivoNoInstalable } : {}), pide, noSeSabe: [...m.noSeSabe] };
  return { cand, texto: `${c.nombre} ${c.titulo} ${c.descripcion}` };
}

export type ResultadoBusqueda = { readonly palabras: readonly string[]; readonly candidatos: readonly Candidato[]; readonly total: number; readonly ordenadoPor: string };

export async function buscarParaPeticion(peticion: string, palabras: readonly string[], fuentes: FuentesBusqueda, ordenar?: Ordenador, o: { limiteCatalogo?: number; cuantos?: number } = {}): Promise<ResultadoBusqueda> {
  const previos = new Map<string, Previo>();
  const limite = o.limiteCatalogo ?? 15;
  if (fuentes.catalogo) {
    for (const tipo of ["servidor", "skill"] as const) for (const c of fuentes.catalogo.buscarCualquiera(palabras, { tipo, limite })) if (!previos.has(c.id)) previos.set(c.id, deCatalogo(c));
  }
  const instaladas = new Set((fuentes.tienda?.instalado() ?? []).map((i) => i.id));
  for (const id of instaladas) { const p = previos.get(id); if (p) previos.set(id, { ...p, cand: { ...p.cand, origen: "instalado" } }); }
  for (const s of fuentes.skills?.lista() ?? []) {
    const id = `skill-instalada:${s.nombre}`;
    previos.set(id, { cand: { id, tipo: "skill", nombre: s.nombre, descripcion: s.descripcion, origen: "instalado", instalable: false, motivoNoInstalable: "ya está instalada", pide: ["leer su propia carpeta (solo lectura)"], noSeSabe: [] }, texto: `${s.nombre} ${s.descripcion}` });
  }
  for (const e of fuentes.creadas?.lista() ?? []) {
    if (e.clase !== "mcp") continue; // las skills creadas ya salen por `skills`
    const id = `creada:${e.nombre}`;
    previos.set(id, { cand: { id, tipo: "servidor", nombre: e.nombre, descripcion: e.descripcion, origen: "instalado", instalable: false, motivoNoInstalable: "ya está instalada (creada por ti)", pide: e.permisos.map((p) => `${p}`), noSeSabe: [] }, texto: `${e.nombre} ${e.descripcion}` });
  }
  const lista = [...previos.values()].map((p) => ({ ...p, lexico: palabras.length ? aciertos(palabras, p.texto) / palabras.length : 0 }));
  const total = lista.length;
  // Plan B y desempate: las palabras. El modelo ordena los mejores 12 por ellas.
  const preordenadas = [...lista].sort((a, b) => b.lexico - a.lexico).slice(0, 12);
  let encajes = new Map<string, number>(preordenadas.map((p) => [p.cand.id, Math.round(p.lexico * 100) / 100]));
  let por = "las palabras de la petición";
  if (ordenar && preordenadas.length > 0) {
    const r = await ordenar(peticion, preordenadas.map((p) => ({ id: p.cand.id, nombre: p.cand.nombre, descripcion: p.cand.descripcion, tipo: p.cand.tipo })));
    por = r.por;
    if (r.orden.length > 0) encajes = new Map(r.orden.map((x) => [x.id, x.encaje]));
  }
  const ordenadas = preordenadas
    .map((p) => ({ ...p.cand, encaje: encajes.get(p.cand.id) ?? 0, lexico: p.lexico }))
    .sort((a, b) => b.encaje - a.encaje || b.lexico - a.lexico || a.id.localeCompare(b.id))
    .slice(0, o.cuantos ?? 3)
    .map(({ lexico: _l, ...c }) => c as Candidato);
  return { palabras, candidatos: ordenadas, total, ordenadoPor: por };
}

export { palabrasDe };
