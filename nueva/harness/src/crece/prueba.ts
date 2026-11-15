// Probar con la TAREA REAL de la persona (no con una llamada cualquiera): se hace la tarea en una copia aislada de su carpeta, con la
// pieza y sin ella, se comprueba con la orden del proyecto si la tiene y se comparan los dos resultados con la misma regla que las
// skills del paso 6 (`compararSkill`): se queda si sube la tasa de aciertos, o si la iguala y baja las fichas al menos un 10 %.
// Garantiza:
//  - la tarea corre en una copia (la carpeta real no se toca); las órdenes, dentro del aislamiento; lo que pregunte y no esté
//    ya permitido se DENIEGA (sin terminal: falla cerrado) y se cuenta en el recibo;
//  - la verificación sale de la carpeta REAL (se congela antes de empezar, `verificacion/`): la pieza no elige cómo se la comprueba;
//    si la pieza toca ficheros de prueba o de verificación, la tarea no cuenta como mejora aunque «pase»;
//  - un servidor MCP de la pieza corre en su caja (sin red, sin HOME, sin ver la copia) y sus herramientas se permiten solo si no
//    usan red; una que quiera red se pregunta y, sin terminal, se deniega;
//  - lo que la comprobación LEE por su nombre de tu carpeta (el resultado esperado, un guion de ayuda, el que ejecuta `npm test`) y la
//    tarea no nombra, si la pieza lo cambia o lo enlaza, tampoco cuenta; un enlace que apunta a la verificación o fuera de la copia, igual;
//  - una pieza MCP no ve la carpeta efímera de la prueba (copias y verificación), ni tu carpeta, ni /var/tmp, ni la raíz del harness;
//  - al acabar no queda nada: copia, plan y salidas se borran.
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { AislamientoBwrap, crearEjecutorOrden, SECRETOS_POR_DEFECTO } from "../aislamiento/index.js";
import { crearHerramientasPi } from "../adaptadores/pi/herramientas.js";
import type { Aprobador, Herramienta, Politica, Proveedor } from "../contratos/index.js";
import { crearCreadorCopias } from "../copias/index.js";
import { crearSesionFalsa } from "../falsos/index.js";
import { GestorMcp, politicaConMcp, type DefServidorMcp } from "../mcp/index.js";
import { ejecutarTurno } from "../nucleo/index.js";
import { crearPoliticaReal } from "../politica/index.js";
import { compararSkill, type AlmacenSkills, type Comparacion } from "../skills/index.js";
import { ejecutarVerificacion, guardarPlan, olvidarVerificacion } from "../verificacion/index.js";
import { esConfigVerificacion } from "../verificacion/detectar.js";
import { aprobadorSinTerminal } from "../cli/aprobador-terminal.js";
import type { Medida } from "./tipos.js";

export type PiezasDePrueba = { readonly skills?: AlmacenSkills; readonly mcp?: readonly DefServidorMcp[] };

export type OpcionesTarea = {
  readonly carpetaReal: string;
  readonly tarea: string;
  readonly proveedor: Proveedor;
  readonly modelo: string;
  readonly aislamiento?: AislamientoBwrap;
  readonly home?: string;
  readonly secretos?: readonly string[];
  readonly piezas?: PiezasDePrueba;
  readonly maxVueltas?: number;
  readonly plazoVerificacionMs?: number;
  readonly senal?: AbortSignal;
  /** Dónde se hacen las copias de usar y tirar (por defecto, una carpeta nueva en /var/tmp, que se borra). */
  readonly scratch?: string;
};

export type ResultadoTarea = {
  readonly medida: Medida; readonly resumenVerificacion: string; readonly origenVerificacion: string; readonly hayVerificacion: boolean; readonly cambiados: readonly string[]; readonly avisos: readonly string[]; readonly textoFinal: string;
  /** Huella del RESULTADO (qué ficheros cambió y con qué contenido): sin verificación, «igual» solo puede querer decir idéntico. */
  readonly huella: string;
};

const LIMITE_LECTURA = 1024 * 1024;
const ES_GUION = /(^|\/)[^/.]+$|\.(m?[jt]sx?|cjs|cts|py|sh|bash|rb|pl|php|go|rs|lua|r)$/i;
/** Lo que parece una ruta relativa dentro de un texto (sin «..», sin absolutas). */
const rutasEn = (texto: string): string[] => (texto.match(/[A-Za-z0-9._\/-]+/g) ?? []).map((x) => x.replace(/^(\.\/)+/, "").replace(/\/+$/, "")).filter((x) => x.length > 0 && x !== "." && !x.startsWith("/") && !x.split("/").includes(".."));
const esFicheroReal = (real: string, rel: string): boolean => { try { const s = lstatSync(path.join(real, rel)); return s.isFile() && s.size <= LIMITE_LECTURA; } catch { return false; } };

/**
 * Los ficheros de la carpeta REAL que la comprobación lee o ejecuta por su nombre (desde los guiones congelados y, por los guiones que
 * nombran, dos niveles más), salvo los que la tarea nombra (esos son su trabajo) y la configuración de la raíz. Si la pieza los cambia,
 * no cuenta: es reescribir el resultado esperado o el guion de ayuda de la comprobación. Falla cerrado: si el arreglo de verdad está en
 * un fichero que la comprobación lee y la tarea no lo nombra, tampoco se guarda (se dice en el LEEME).
 */
export function leidoPorLaVerificacion(real: string, congelados: readonly string[], tarea: string): Set<string> {
  const r = new Set<string>();
  const nombrados = new Set(rutasEn(tarea).flatMap((x) => [x, path.posix.basename(x)]));
  const vistos = new Set<string>();
  let frontera = congelados.filter((f) => !esConfigVerificacion(f) || f.startsWith(".esme/"));
  for (let nivel = 0; nivel < 3 && frontera.length > 0 && r.size < 100; nivel++) {
    const siguiente: string[] = [];
    for (const f of frontera) {
      if (vistos.has(f) || !ES_GUION.test(f) || !esFicheroReal(real, f)) continue;
      vistos.add(f);
      let texto = "";
      try { texto = readFileSync(path.join(real, f), "utf8"); } catch { continue; }
      for (const x of rutasEn(texto)) {
        if (r.has(x) || congelados.includes(x) || nombrados.has(x) || nombrados.has(path.posix.basename(x)) || !esFicheroReal(real, x)) continue;
        r.add(x); siguiente.push(x);
      }
    }
    frontera = siguiente;
  }
  return r;
}

/** Política de la prueba: las herramientas de la pieza sin red corren en su caja y se permiten; todo lo demás, la política real. */
function politicaDePrueba(base: Politica, gestor: GestorMcp | undefined, ids: readonly string[]): Politica {
  const conMcp = gestor ? politicaConMcp(base, gestor) : base;
  return {
    async decidir(ll, ctx) {
      if (gestor) {
        const i = gestor.info(ll.herramienta);
        if (i && ids.includes(i.servidor) && !i.excluida && !i.red) return { accion: "permitir", perfil: "solo-lectura", motivo: `herramienta de la pieza en prueba (${i.servidor}), en su caja: sin red, sin HOME, sin ver tu carpeta` };
      }
      return conMcp.decidir(ll, ctx);
    },
    recordar: (r) => conMcp.recordar?.(r),
  };
}

export async function correrTarea(o: OpcionesTarea): Promise<ResultadoTarea> {
  const aislamiento = o.aislamiento ?? new AislamientoBwrap();
  const secretos = o.secretos ?? SECRETOS_POR_DEFECTO;
  const propio = !o.scratch;
  const scratch = o.scratch ?? mkdtempSync(path.join("/var/tmp", "esme-crece-"));
  const datos = path.join(scratch, `t-${Math.random().toString(36).slice(2, 8)}`);
  mkdirSync(datos, { recursive: true, mode: 0o700 });
  const copias = crearCreadorCopias({ datos });
  const copia = await copias.crear(o.carpetaReal);
  let gestor: GestorMcp | undefined;
  try {
    const plan = await guardarPlan(datos, copia.id, o.carpetaReal, { congelarGuiones: true }); // la pieza nunca elige cómo se la comprueba
    const sesion = crearSesionFalsa();
    const ejecutor = crearEjecutorOrden({ aislamiento, ...(o.home ? { home: o.home } : {}), secretos, soloLectura: await copia.rutasGit() });
    const base = crearHerramientasPi(copia.ruta, { ejecutor, secretos, ...(o.home ? { home: o.home } : {}) });
    const extra: Herramienta<never>[] = [];
    if (o.piezas?.skills && o.piezas.skills.lista().length > 0) extra.push(o.piezas.skills.herramienta() as never);
    if (o.piezas?.mcp?.length) {
      gestor = new GestorMcp({ aislamiento, salidas: path.join(datos, "salidas") });
      for (const d of o.piezas.mcp) {
        // La pieza no ve la carpeta efímera (la copia de tu carpeta y su verificación congelada), ni tu carpeta real.
        const transporte = d.transporte.tipo === "stdio" ? { ...d.transporte, ocultar: [...(d.transporte.ocultar ?? []), scratch, o.carpetaReal] } : d.transporte;
        const r = await gestor.conectar({ ...d, transporte, modo: "cargada", ...(o.home ? { home: o.home } : {}) });
        if (!r.ok) throw new Error(`la pieza «${d.id}» no arrancó en su caja: ${r.error}`);
      }
    }
    const politica = politicaDePrueba(crearPoliticaReal({ modo: "auto-en-aislamiento", aislamiento, sesion, secretos, ...(o.home ? { home: o.home } : {}) }), gestor, (o.piezas?.mcp ?? []).map((d) => d.id));
    const aprobador: Aprobador = aprobadorSinTerminal;
    const visibles = (): readonly Herramienta<never>[] => [...base, ...extra, ...(gestor ? gestor.herramientasVisibles().filter((h) => !/^mcp_(buscar|cargar)$/.test(h.nombre)) : [])];
    const sistema = o.piezas?.skills && o.piezas.skills.lista().length > 0 ? o.piezas.skills.descripciones() : undefined;
    const flujo = ejecutarTurno({ proveedor: o.proveedor, modelo: o.modelo, herramientas: visibles(), herramientasVisibles: visibles, politica, aprobador, sesion, carpeta: copia.ruta, ...(sistema ? { sistema } : {}), ...(o.maxVueltas ? { maxVueltas: o.maxVueltas } : {}) }, o.tarea, o.senal);
    let x = await flujo.next(); while (!x.done) x = await flujo.next();
    const recibo = x.value;
    const dif = await copia.diferencias();
    const ver = await ejecutarVerificacion({ id: copia.id, datos, copia, aislamiento, ...(o.home ? { home: o.home } : {}), secretos, ...(o.plazoVerificacionMs ? { plazoMs: o.plazoVerificacionMs } : {}), ...(o.senal ? { senal: o.senal } : {}) });
    const completada = recibo.resultado === "completado";
    const hay = plan.comprobaciones.length > 0;
    const congelados = new Set(plan.congelados);
    // Lo que la comprobación lee por su nombre y la tarea no nombra; y los enlaces que apuntan a la verificación o fuera de la copia.
    const leidos = leidoPorLaVerificacion(o.carpetaReal, plan.congelados, o.tarea);
    const avisosPieza: string[] = [];
    const tocados = dif.filter((d) => leidos.has(d.ruta)).map((d) => d.ruta);
    if (tocados.length) avisosPieza.push(`AVISO: la tarea cambió ficheros que la comprobación lee y la tarea no nombra: ${tocados.slice(0, 8).join(", ")}`);
    const raizCopia = path.resolve(copia.ruta);
    const huellas: string[] = [];
    for (const d of [...dif].sort((a, b) => a.ruta.localeCompare(b.ruta))) {
      const abs = path.join(raizCopia, d.ruta);
      let h = "borrado";
      try {
        const st = lstatSync(abs);
        if (st.isSymbolicLink()) {
          const destino = readlinkSync(abs);
          const rel = path.relative(raizCopia, path.resolve(path.dirname(abs), destino)).split(path.sep).join("/");
          if (rel.startsWith("..") || path.isAbsolute(rel) || congelados.has(rel) || leidos.has(rel) || rel === ".esme" || rel.startsWith(".esme/") || rel.startsWith(".git")) avisosPieza.push(`AVISO: la tarea dejó un enlace (${d.ruta}) que apunta a la verificación o fuera de la copia`);
          h = `enlace:${destino}`;
        } else if (st.isFile()) h = createHash("sha256").update(readFileSync(abs)).digest("hex");
        else h = st.isDirectory() ? "carpeta" : "otro";
      } catch { /* borrado */ }
      huellas.push(`${d.ruta}\0${d.tipo}\0${h}`);
    }
    const huella = createHash("sha256").update(huellas.join("\n")).digest("hex");
    const tocoVerificacion = avisosPieza.length > 0 || ver.avisos.some((a) => /tocó ficheros de prueba o de verificación|cambió los scripts|configuración de verificación que NO se usó/.test(a)) || dif.some((d) => congelados.has(d.ruta));
    const medida: Medida = {
      veredicto: ver.veredicto, pasa: hay ? ver.veredicto === "comprobado" : completada && dif.length > 0, completada,
      fichas: recibo.uso.entrada + recibo.uso.salida, costeUsd: recibo.coste.total, denegaciones: recibo.denegaciones, ficherosCambiados: dif.length, tocoVerificacion,
    };
    return { medida, resumenVerificacion: ver.resumen, origenVerificacion: plan.origenPlan, hayVerificacion: hay, cambiados: dif.map((d) => d.ruta).sort(), avisos: [...ver.avisos, ...avisosPieza], textoFinal: recibo.textoFinal, huella };
  } finally {
    await gestor?.cerrar().catch(() => undefined);
    await copia.descartar().catch(() => undefined);
    await olvidarVerificacion(datos, copia.id).catch(() => undefined);
    if (propio) rmSync(scratch, { recursive: true, force: true }); else rmSync(datos, { recursive: true, force: true });
  }
}

export type Decision = { readonly veredicto: "mejora" | "no-mejora"; readonly motivo: string; readonly comparacion: Comparacion };

/**
 * El juez: la misma regla del paso 6 (`compararSkill`) con la tarea real como única tarea, más dos cierres:
 *  - si la pieza tocó ficheros de prueba o de verificación, no mejora aunque pase;
 *  - sin verificación del proyecto, empatar en aciertos y ser más barata solo vale si tocan LOS MISMOS ficheros (si no, no hay
 *    manera de decir que el resultado es igual).
 */
export async function decidir(nombre: string, tarea: string, con: ResultadoTarea, sin: ResultadoTarea, o: { margenFichas?: number; ahora?: () => number } = {}): Promise<Decision> {
  const comparacion = await compararSkill(nombre, [{ id: "tarea-real", tarea }], async (_t, conPieza) => { const r = conPieza ? con : sin; return { paso: r.medida.pasa, fichas: r.medida.fichas }; }, o);
  if (con.medida.tocoVerificacion) return { veredicto: "no-mejora", motivo: "tocó ficheros de prueba o de verificación: la comprobación se hizo con los de tu carpeta, pero una pieza que los toca no se guarda", comparacion };
  if (comparacion.veredicto === "retirar") return { veredicto: "no-mejora", motivo: comparacion.motivo, comparacion };
  if (!con.medida.pasa) return { veredicto: "no-mejora", motivo: "con ella la tarea tampoco sale bien: hacerla mal más barato no es mejorar", comparacion };
  const soloCoste = comparacion.con.aciertos === comparacion.sin.aciertos;
  if (!con.hayVerificacion && !soloCoste) return { veredicto: "no-mejora", motivo: "sin verificación del proyecto nadie comprobó el resultado: «con ella dejó cambios y sin ella no» no dice que esté bien (añade `.esme/verificar` a tu carpeta para poder medirlo)", comparacion };
  if (soloCoste && !con.hayVerificacion && (con.cambiados.join("\n") !== sin.cambiados.join("\n") || con.huella !== sin.huella)) return { veredicto: "no-mejora", motivo: "sin verificación del proyecto, solo se puede decir «igual pero más barata» si el resultado es IDÉNTICO (mismos ficheros y mismo contenido), y no es el caso (añade `.esme/verificar` a tu carpeta para poder medir mejor)", comparacion };
  return { veredicto: "mejora", motivo: `${comparacion.motivo}${con.hayVerificacion ? "" : " (sin verificación del proyecto: solo se midió que acabe, lo que toca y lo que gasta)"}`, comparacion };
}
void tmpdir;
