// Medir la fuerza del verde: romper el código en copias, correr las pruebas y contar qué roturas atrapan.
// Garantiza:
//  - la carpeta real solo se LEE: se hace su huella antes y después y el resultado dice si quedó intacta (y qué cambió si no);
//  - todo se rompe y se prueba en copias dentro de `raizTemporal`, que se borran al acabar (también si algo falla o se cancela);
//  - antes de romper nada se comprueba que la base pasa (dos veces); si no pasa, no se mide y se dice por qué; una prueba que falla
//    a veces sin tocar nada se aparta y se dice;
//  - una rotura solo es «atrapada» si, al REPETIR las pruebas que fallaron con la rotura puesta, vuelven a fallar; si no, «sin juzgar»;
//  - lo que no compila, pasa del plazo o es inestable queda «sin juzgar» y no entra en el porcentaje.
import { mkdir, mkdtemp, readFile, realpath, stat, writeFile } from "node:fs/promises";
import { cpus, tmpdir } from "node:os";
import path from "node:path";
import { DIRECTORIOS_DEPENDENCIAS } from "../verificacion/detectar.js";
import { CacheMutantes, claveMutante, huellaPruebasDirectas, type EstadisticasCacheMutantes, type HuellaPruebasArchivo } from "./cache.js";
import { borrarDirectorio, crearCopiaDeMedicion, type CopiaDeMedicion } from "./copias.js";
import { corredorOrden, corredorVitest, detectarEstrategia, type Corredor, type Ejecucion, type EstrategiaDetectada } from "./corredores.js";
import { diferenciaHuellas, huellaCarpeta } from "./huella.js";
import { resolverAislamiento } from "./aislar.js";
import { aplicarRotura, candidatasRotura, generarRoturas } from "./roturas.js";
import { evaluarListon, resumirArchivo } from "./estadistica.js";
import {
  type BaseArchivo, type MedidaArchivo, type MedidaFuerza, type MotivoNoMedido, type MotivoSinJuzgar, type OpcionesMedicion,
  type ProgresoMedicion, type ResultadoRotura, type Rotura,
  LISTON_POR_DEFECTO, PARALELO_POR_DEFECTO, PLAZO_POR_DEFECTO_MS, SEMILLA_POR_DEFECTO, TOPE_POR_DEFECTO,
} from "./tipos.js";

const EXTENSIONES = /\.(?:[cm]?[jt]sx?)$/;

type PlanArchivo = {
  readonly archivo: string;
  readonly roturas: readonly Rotura[];
  /** Roturas dadas que ya no corresponden al archivo (la línea cambió): se cuentan «sin juzgar», nunca se aplican. */
  readonly desfasadas: readonly Rotura[];
  readonly candidatas: number;
  readonly limitadoPorTope: boolean;
  readonly original: string;
  /** Si no se puede medir, por qué. */
  readonly noMedido?: { readonly motivo: MotivoNoMedido; readonly detalle?: string };
};

const norm = (a: string) => a.split(path.sep).join("/");

const estaDentroDe = (padre: string, hijo: string): boolean => {
  const rel = path.relative(padre, hijo);
  return rel === "" || (!rel.startsWith(`..${path.sep}`) && rel !== ".." && !path.isAbsolute(rel));
};

async function realConAncestro(ruta: string): Promise<string> {
  let actual = path.resolve(ruta);
  const cola: string[] = [];
  for (;;) {
    try {
      const real = await realpath(actual);
      return cola.length === 0 ? real : path.join(real, ...cola.reverse());
    } catch {
      const padre = path.dirname(actual);
      if (padre === actual) return path.resolve(ruta);
      cola.push(path.basename(actual));
      actual = padre;
    }
  }
}

async function planDeArchivo(carpeta: string, archivo: string, o: OpcionesMedicion, dadas: readonly Rotura[] | undefined): Promise<PlanArchivo> {
  const vacio = (motivo: MotivoNoMedido, detalle?: string): PlanArchivo => ({ archivo, roturas: [], desfasadas: [], candidatas: 0, limitadoPorTope: false, original: "", noMedido: { motivo, ...(detalle ? { detalle } : {}) } });
  const abs = path.resolve(carpeta, archivo);
  const rel = path.relative(carpeta, abs);
  if (path.isAbsolute(archivo) || rel.startsWith("..") || rel === "") return vacio("ruta-no-permitida", "la ruta sale de la carpeta");
  if (!EXTENSIONES.test(archivo)) return vacio("tipo-no-soportado", "solo se rompen archivos TypeScript y JavaScript");
  let texto: string;
  try { if (!(await stat(abs)).isFile()) throw new Error("no es un archivo"); texto = await readFile(abs, "utf8"); }
  catch { return vacio("archivo-no-encontrado"); }
  if (dadas) {
    // Una rotura dada se aplica por número de línea: si el archivo cambió desde que se hizo, se busca por su id (contenido) en el
    // archivo de ahora; si ya no está, queda fuera. Así nunca se rompe una línea que no es la que se midió.
    const lineas = texto.split("\n");
    const actuales = new Map(candidatasRotura(texto, norm(rel)).map((r) => [r.id, r]));
    const aplicables: Rotura[] = [], desfasadas: Rotura[] = [];
    for (const d of dadas) {
      if (lineas[d.linea - 1] === d.antes) aplicables.push(d);
      else { const a = actuales.get(d.id); if (a) aplicables.push(a); else desfasadas.push(d); }
    }
    return { archivo: norm(rel), roturas: aplicables, desfasadas, candidatas: dadas.length, limitadoPorTope: false, original: texto };
  }
  const rango = o.rangos?.[archivo];
  const tope = o.tope ?? TOPE_POR_DEFECTO;
  const candidatas = generarRoturas(texto, { archivo: norm(rel), tope: Number.MAX_SAFE_INTEGER, ...(rango ? { rango } : {}) }).length;
  const roturas = generarRoturas(texto, { archivo: norm(rel), tope, semilla: o.semilla ?? SEMILLA_POR_DEFECTO, ...(rango ? { rango } : {}) });
  return { archivo: norm(rel), roturas, desfasadas: [], candidatas, limitadoPorTope: candidatas > roturas.length, original: texto };
}

/** Reparte los trabajos entre `n` trabajadores; cada trabajador usa SIEMPRE su copia. */
async function agrupar<T>(trabajos: readonly T[], n: number, hacer: (t: T, indice: number, copia: number) => Promise<void>): Promise<void> {
  let siguiente = 0;
  await Promise.all(Array.from({ length: n }, async (_, copia) => {
    while (true) {
      const i = siguiente++;
      if (i >= trabajos.length) return;
      await hacer(trabajos[i]!, i, copia);
    }
  }));
}

/** Corre la base de un archivo (o de la orden entera) `repeticiones` veces: lo que falla siempre bloquea; lo que falla a veces se aparta. */
async function comprobarBase(corredor: Corredor, clave: string, archivo: string, ctx: Parameters<Corredor["correr"]>[1], repeticiones: number): Promise<{ base: BaseArchivo; ejecuciones: number }> {
  const inicio = Date.now();
  const corridas: Ejecucion[] = [];
  for (let i = 0; i < repeticiones; i++) {
    const e = await corredor.correr(archivo, ctx);
    corridas.push(e);
    if (e.estado === "interrumpida" || e.estado === "sin-pruebas" || e.estado === "error" || e.estado === "tiempo" || e.estado === "no-compila") break;
  }
  const ms = Date.now() - inicio;
  const pruebas = Math.max(0, ...corridas.map((e) => e.pruebas));
  const ejecuciones = corridas.length;
  const mal = corridas.find((e) => e.estado === "sin-pruebas" || e.estado === "error" || e.estado === "tiempo" || e.estado === "no-compila" || e.estado === "interrumpida");
  if (mal) {
    const motivo: MotivoNoMedido = mal.estado === "sin-pruebas" ? "sin-pruebas-relacionadas" : mal.estado === "error" ? "error" : "base-no-pasa";
    const detalle = mal.estado === "tiempo" ? `la base pasó del plazo: ${mal.detalle ?? ""}` : (mal.detalle ?? mal.estado);
    return { base: { clave, paso: false, repeticiones, pruebas, fallosConstantes: [], inestables: [], ms, motivo, detalle }, ejecuciones };
  }
  const conjuntos = corridas.map((e) => new Set(e.fallos));
  const constantes = [...conjuntos[0]!].filter((f) => conjuntos.every((s) => s.has(f)));
  const todos = new Set(corridas.flatMap((e) => [...e.fallos]));
  const inestables = [...todos].filter((f) => !constantes.includes(f));
  const soloOrden = corredor.nombre === "orden";
  // con una orden entera no hay nombres de prueba: si a veces pasa y a veces falla, la orden es inestable y no se puede medir con ella
  const ordenInestable = soloOrden && corridas.some((e) => e.estado === "paso") && corridas.some((e) => e.estado === "fallo");
  const paso = constantes.length === 0 && !ordenInestable && !(soloOrden && corridas.every((e) => e.estado === "fallo"));
  const detalle = ordenInestable ? "la orden de pruebas pasa a veces y falla a veces sin tocar nada: no se puede medir con ella"
    : constantes.length > 0 ? `fallan en la base: ${constantes.slice(0, 5).join("; ")}${constantes.length > 5 ? ` (y ${constantes.length - 5} más)` : ""}${soloOrden ? salidaDeLaOrden(corridas) : ""}` : undefined;
  return {
    base: { clave, paso, repeticiones, pruebas, fallosConstantes: constantes, inestables: soloOrden ? [] : inestables, ms, ...(paso ? {} : { motivo: "base-no-pasa" as const }), ...(detalle ? { detalle } : {}) },
    ejecuciones,
  };
}

type ContadorEjecuciones = { base: number; mutantes: number; confirmaciones: number };

/** Juzga UNA rotura en una copia: la pone, corre las pruebas, confirma lo que falló y deja el original como estaba. */
export async function juzgarRotura(
  corredor: Corredor, copia: CopiaDeMedicion, rotura: Rotura, original: string, apartadas: ReadonlySet<string>,
  ctx: Parameters<Corredor["correr"]>[1], cuenta: ContadorEjecuciones,
): Promise<ResultadoRotura> {
  const inicio = Date.now();
  const destino = path.join(copia.proyecto, rotura.archivo);
  const sinJuzgar = (motivo: MotivoSinJuzgar, detalle?: string): ResultadoRotura => ({ rotura, estado: "sin-juzgar", motivo, ms: Date.now() - inicio, ...(detalle ? { detalle } : {}) });
  // los fallos de pruebas apartadas (inestables) no cuentan
  const valen = (e: Ejecucion) => e.fallos.filter((f) => !apartadas.has(f));
  await writeFile(destino, aplicarRotura(original, rotura));
  try {
    cuenta.mutantes++;
    // Con la primera prueba que falle basta para sospechar (y se confirma luego); si solo fallan pruebas apartadas, se corre entera.
    let e = await corredor.correr(rotura.archivo, ctx, { parar: true });
    if (e.estado === "fallo" && e.fallos.length > 0 && valen(e).length === 0) e = await corredor.correr(rotura.archivo, ctx);
    if (e.estado === "interrumpida") return sinJuzgar("interrumpida");
    if (e.estado === "no-compila") return sinJuzgar("no-compila", e.detalle);
    if (e.estado === "tiempo") return sinJuzgar("tiempo", e.detalle);
    if (e.estado === "sin-pruebas") return sinJuzgar("sin-pruebas", e.detalle);
    if (e.estado === "error") return sinJuzgar("error", e.detalle);
    const fallos = valen(e);
    if (e.estado === "paso" || fallos.length === 0) return { rotura, estado: "viva", ms: Date.now() - inicio };
    // algo falló: se confirma repitiendo SOLO lo que falló, con la rotura todavía puesta
    cuenta.confirmaciones++;
    const otra = await corredor.repetir(rotura.archivo, e, ctx);
    if (otra.estado === "interrumpida") return sinJuzgar("interrumpida");
    if (otra.estado === "fallo" && valen(otra).length > 0) return { rotura, estado: "atrapada", pruebasQueFallaron: valen(otra), ms: Date.now() - inicio };
    return sinJuzgar("inestable", `falló una vez (${fallos.slice(0, 3).join("; ")}) y al repetirlo no`);
  } catch (e) {
    return sinJuzgar("error", (e as Error).message);
  } finally {
    await writeFile(destino, original).catch(() => undefined);
  }
}

export async function medirFuerza(o: OpcionesMedicion): Promise<MedidaFuerza> {
  const t0 = Date.now();
  const carpeta = path.resolve(o.carpeta);
  const semilla = o.semilla ?? SEMILLA_POR_DEFECTO;
  const tope = o.tope ?? TOPE_POR_DEFECTO;
  const paralelo = Math.max(1, Math.floor(o.paralelo ?? PARALELO_POR_DEFECTO));
  const plazoMs = o.plazoMs ?? PLAZO_POR_DEFECTO_MS;
  const repeticiones = Math.max(1, Math.floor(o.repeticionesBase ?? 2));
  const liston = o.liston ?? LISTON_POR_DEFECTO;
  const aviso = (p: ProgresoMedicion) => { try { o.alProgreso?.(p); } catch { /* quien mira no rompe la medición */ } };

  const raizTemporal = path.resolve(o.raizTemporal ?? process.env["ESME_FUERZA_TMP"] ?? path.join(tmpdir(), "esme-fuerza"));
  const realCarpeta = await realConAncestro(carpeta);
  const realRaizTemp = await realConAncestro(raizTemporal);
  if (estaDentroDe(carpeta, raizTemporal) || estaDentroDe(realCarpeta, realRaizTemp)) throw new Error("la carpeta de copias no puede estar dentro de la carpeta que se mide");
  const carpetaCache = typeof o.cache === "string" ? path.resolve(o.cache) : o.cache === true ? path.join(raizTemporal, "cache-mutantes") : undefined;
  if (carpetaCache) {
    const realCache = await realConAncestro(carpetaCache);
    if (estaDentroDe(carpeta, carpetaCache) || estaDentroDe(realCarpeta, realCache)) throw new Error("la carpeta de caché no puede estar dentro de la carpeta que se mide");
  }
  if (!(await stat(carpeta).catch(() => undefined))?.isDirectory()) throw new Error(`no existe la carpeta ${carpeta}`);

  const huellaAntes = await huellaCarpeta(carpeta);
  await mkdir(raizTemporal, { recursive: true });
  const raiz = await mkdtemp(path.join(raizTemporal, "medicion-"));
  const cuenta: ContadorEjecuciones = { base: 0, mutantes: 0, confirmaciones: 0 };
  const cacheMutantes = carpetaCache ? new CacheMutantes(carpetaCache) : undefined;
  const statsCache: EstadisticasCacheMutantes | undefined = carpetaCache ? { carpeta: carpetaCache, aciertos: 0, fallos: 0, guardados: 0 } : undefined;
  let copiasCreadas = 0;
  let archivos: MedidaArchivo[] = [];
  let basesDetalle: BaseArchivo[] = [];
  let apartadasGlobal: string[] = [];
  let deteccion: EstrategiaDetectada = { estrategia: "sin-orden", motivo: "" };
  let interrumpida = false;
  let borradas = false;
  let paraleloEfectivo = 0;
  const avisosBase: string[] = [];
  const aislarHome = o.aislarHome ?? true;
  const { aislamiento, estado: estadoAislamiento } = await resolverAislamiento({ ...(o.aislamiento !== undefined ? { aislamiento: o.aislamiento } : {}), aislarHome });

  try {
    const lista = o.archivos ?? [...new Set((o.roturas ?? []).map((r) => r.archivo))];
    if (lista.length === 0) throw new Error("no hay archivos que medir (ni `archivos` ni `roturas`)");
    const planes: PlanArchivo[] = [];
    for (const a of lista) planes.push(await planDeArchivo(carpeta, a, o, o.roturas ? o.roturas.filter((r) => r.archivo === norm(a)) : undefined));
    deteccion = await detectarEstrategia(carpeta, { ...(o.estrategia ? { estrategia: o.estrategia } : {}), ...(o.orden ? { orden: o.orden } : {}) });
    aviso({ fase: "roturas", mensaje: `${planes.reduce((n, p) => n + p.roturas.length, 0)} roturas en ${planes.filter((p) => !p.noMedido).length} archivos (${deteccion.estrategia})`, total: planes.reduce((n, p) => n + p.roturas.length, 0) });

    const noMedido = (p: PlanArchivo, motivo: MotivoNoMedido, detalle?: string): MedidaArchivo => resumirArchivo(p.archivo, [], { estado: "no-medido", motivo, ...(detalle ? { detalleMotivo: detalle } : {}), candidatas: p.candidatas });
    const resultadosPorArchivo = new Map<string, ResultadoRotura[]>();
    const motivosNoMedido = new Map<string, { motivo: MotivoNoMedido; detalle?: string }>();
    for (const p of planes) if (p.noMedido) motivosNoMedido.set(p.archivo, p.noMedido);

    const medibles = planes.filter((p) => !p.noMedido);
    if (deteccion.estrategia === "sin-orden") {
      for (const p of medibles) motivosNoMedido.set(p.archivo, { motivo: "sin-orden-de-pruebas", detalle: deteccion.motivo });
    } else if (medibles.length > 0) {
      const corredor = deteccion.estrategia === "orden" ? corredorOrden(deteccion.orden) : corredorVitest;
      const trabajosBase = corredor.nombre === "orden" ? [{ clave: "*", archivo: medibles[0]!.archivo }] : medibles.map((p) => ({ clave: p.archivo, archivo: p.archivo }));
      const totalRoturas = medibles.reduce((n, p) => n + p.roturas.length, 0);
      const nCopias = Math.max(1, Math.min(paralelo, Math.max(trabajosBase.length, totalRoturas)));
      paraleloEfectivo = nCopias;
      const trabajadores = Math.max(1, Math.min(4, Math.floor(cpus().length / nCopias)));
      aviso({ fase: "copias", mensaje: `creando ${nCopias} copia(s)`, total: nCopias });
      const dependenciasReales: string[] = [];
      for (const d of DIRECTORIOS_DEPENDENCIAS) { const r = await realpath(path.join(carpeta, d)).catch(() => undefined); if (r) dependenciasReales.push(r); }
      const copias: CopiaDeMedicion[] = await Promise.all(Array.from({ length: nCopias }, (_, i) => crearCopiaDeMedicion(carpeta, raiz, i).then((c) => { copiasCreadas++; return c; })));
      const ctxDe = (c: CopiaDeMedicion) => ({ copia: c, plazoMs, entorno: o.entorno ?? {}, trabajadores, aislarHome, ...(aislamiento ? { aislamiento, dependenciasReales } : {}), ...(o.senal ? { senal: o.senal } : {}) });

      // 1) la base, EN SERIE y con las demás copias paradas: así se sabe si pasa de verdad, sin choques entre copias
      const bases = new Map<string, BaseArchivo>();
      for (const t of trabajosBase) {
        if (o.senal?.aborted) break;
        const { base, ejecuciones } = await comprobarBase(corredor, t.clave, t.archivo, ctxDe(copias[0]!), repeticiones);
        cuenta.base += ejecuciones;
        bases.set(t.clave, base);
        aviso({ fase: "base", mensaje: `base de ${t.clave}: ${base.paso ? "pasa" : "NO pasa"}`, hechas: bases.size, total: trabajosBase.length });
      }

      // 2) el sondeo EN PARALELO: la base otra vez, a la vez en todas las copias. Lo que falla solo cuando corren juntas (carpetas globales,
      //    puertos fijos) se aparta; si es una orden entera y falla, se mide de una copia en una.
      if (nCopias > 1 && !o.senal?.aborted) {
        const buenas = trabajosBase.filter((t) => bases.get(t.clave)?.paso);
        const sondas = buenas.length === 0 ? [] : Array.from({ length: Math.max(nCopias, buenas.length) }, (_, i) => buenas[i % buenas.length]!);
        const fallosEnParalelo = new Map<string, Set<string>>();
        await agrupar(sondas, nCopias, async (t, _i, k) => {
          const e = await corredor.correr(t.archivo, ctxDe(copias[k]!));
          cuenta.base++;
          if (e.estado === "fallo" || e.estado === "no-compila") {
            const conjunto = fallosEnParalelo.get(t.clave) ?? new Set<string>();
            for (const f of e.fallos) conjunto.add(f);
            fallosEnParalelo.set(t.clave, conjunto);
          } else if (e.estado === "tiempo" || e.estado === "error") avisosBase.push(`sondeo en paralelo de ${t.clave}: ${e.estado}${e.detalle ? ` (${e.detalle.slice(0, 120)})` : ""}`);
        });
        for (const [clave, fallos] of fallosEnParalelo) {
          const b = bases.get(clave)!;
          if (corredor.nombre === "orden") {
            paraleloEfectivo = 1;
            avisosBase.push("la orden de pruebas falla cuando corre a la vez en varias copias (puertos o archivos compartidos): se mide de una copia en una");
          } else {
            const nuevas = [...fallos].filter((f) => !b.inestables.includes(f));
            bases.set(clave, { ...b, inestables: [...b.inestables, ...nuevas] });
            if (nuevas.length > 0) avisosBase.push(`${nuevas.length} prueba(s) fallan solo cuando varias copias corren a la vez y se apartan: ${nuevas.slice(0, 3).join("; ")}${nuevas.length > 3 ? "…" : ""}`);
          }
        }
      }
      basesDetalle = [...bases.values()];
      apartadasGlobal = [...new Set(basesDetalle.flatMap((b) => [...b.inestables]))];
      const baseDe = (p: PlanArchivo) => bases.get(corredor.nombre === "orden" ? "*" : p.archivo);

      // 2) las roturas, de todos los archivos que pasaron la base
      type Trabajo = { plan: PlanArchivo; rotura: Rotura; apartadas: ReadonlySet<string>; huellaPruebas?: HuellaPruebasArchivo };
      const trabajos: Trabajo[] = [];
      const huellasPorArchivo = new Map<string, HuellaPruebasArchivo>();
      for (const p of medibles) {
        const b = baseDe(p);
        if (!b) { if (o.senal?.aborted) interrumpida = true; for (const r of p.roturas) (resultadosPorArchivo.get(p.archivo) ?? resultadosPorArchivo.set(p.archivo, []).get(p.archivo)!).push({ rotura: r, estado: "sin-juzgar", motivo: "interrumpida", ms: 0 }); continue; }
        if (!b.paso) { motivosNoMedido.set(p.archivo, { motivo: b.motivo ?? "base-no-pasa", ...(b.detalle ? { detalle: b.detalle } : {}) }); continue; }
        resultadosPorArchivo.set(p.archivo, []);
        const apartadas = new Set(b.inestables);
        let hp: HuellaPruebasArchivo | undefined;
        if (cacheMutantes && p.roturas.length > 0) {
          hp = huellasPorArchivo.get(p.archivo);
          if (!hp) {
            hp = await huellaPruebasDirectas(carpeta, p.archivo, {
              estrategia: deteccion.estrategia,
              ...(deteccion.estrategia === "orden" ? { orden: deteccion.orden } : {}),
              apartadas: b.inestables,
              entorno: o.entorno ?? {},
              aislarHome,
            });
            huellasPorArchivo.set(p.archivo, hp);
          }
        }
        for (const r of p.roturas) trabajos.push({ plan: p, rotura: r, apartadas, ...(hp ? { huellaPruebas: hp } : {}) });
      }
      let hechas = 0;
      const resultados = new Array<ResultadoRotura>(trabajos.length);
      await agrupar(trabajos, paraleloEfectivo, async (t, i, k) => {
        let r: ResultadoRotura;
        if (o.senal?.aborted) {
          r = { rotura: t.rotura, estado: "sin-juzgar", motivo: "interrumpida", ms: 0 };
        } else if (cacheMutantes && statsCache && t.huellaPruebas) {
          const clave = claveMutante(t.plan.original, t.rotura.id, t.huellaPruebas.huella);
          const cacheado = await cacheMutantes.buscar({
            clave, contenidoArchivo: t.plan.original, rotura: t.rotura, apartadas: t.apartadas, huellaPruebas: t.huellaPruebas,
          });
          if (cacheado) {
            statsCache.aciertos++;
            r = cacheado;
          } else {
            statsCache.fallos++;
            r = await juzgarRotura(corredor, copias[k]!, t.rotura, t.plan.original, t.apartadas, ctxDe(copias[k]!), cuenta);
            if (await cacheMutantes.guardar({ clave, contenidoArchivo: t.plan.original, resultado: r, huellaPruebas: t.huellaPruebas })) {
              statsCache.guardados++;
            }
          }
        } else {
          r = await juzgarRotura(corredor, copias[k]!, t.rotura, t.plan.original, t.apartadas, ctxDe(copias[k]!), cuenta);
        }
        resultados[i] = r;
        hechas++;
        aviso({ fase: "rotura", mensaje: `${t.rotura.archivo}:${t.rotura.linea} ${t.rotura.operador}: ${r.estado}`, hechas, total: trabajos.length });
      });
      trabajos.forEach((t, i) => resultadosPorArchivo.get(t.plan.archivo)!.push(resultados[i]!));
      interrumpida = interrumpida || (o.senal?.aborted ?? false);
    }

    archivos = planes.map((p): MedidaArchivo => {
      const nm = motivosNoMedido.get(p.archivo);
      if (nm) return noMedido(p, nm.motivo, nm.detalle);
      const r = [...(resultadosPorArchivo.get(p.archivo) ?? []), ...p.desfasadas.map((d): ResultadoRotura => ({ rotura: d, estado: "sin-juzgar", motivo: "desfasada", ms: 0, detalle: "la línea de esta rotura ya no está en el archivo" }))];
      return resumirArchivo(p.archivo, r, { candidatas: p.candidatas, limitadoPorTope: p.limitadoPorTope });
    });
  } finally {
    aviso({ fase: "limpieza", mensaje: "borrando copias" });
    borradas = await borrarDirectorio(raiz);
  }

  const huellaDespues = await huellaCarpeta(carpeta);
  const intacta = huellaAntes.sha256 === huellaDespues.sha256;
  const parcial = { archivos };
  return {
    version: 1,
    inicio: new Date(t0).toISOString(),
    duracionMs: Date.now() - t0,
    carpeta,
    estrategia: deteccion.estrategia,
    ...(deteccion.estrategia === "orden" ? { orden: deteccion.orden } : {}),
    semilla, tope, paralelo, paraleloEfectivo, plazoMs,
    base: {
      paso: basesDetalle.length > 0 && basesDetalle.every((b) => b.paso),
      repeticiones,
      apartadas: apartadasGlobal,
      avisos: avisosBase,
      detalle: basesDetalle,
    },
    archivos,
    veredicto: evaluarListon(parcial, liston),
    ejecuciones: cuenta,
    huella: { antes: huellaAntes.sha256, despues: huellaDespues.sha256, entradas: huellaAntes.entradas, intacta, cambios: intacta ? [] : diferenciaHuellas(huellaAntes, huellaDespues) },
    limpieza: { copias: copiasCreadas, borradas },
    interrumpida,
    aislamiento: estadoAislamiento,
    ...(statsCache ? { cache: { ...statsCache } } : {}),
  };
}

/** Con una orden entera no hay nombres de prueba: lo único que explica el fallo es lo que escribió al fallar (las últimas líneas). */
function salidaDeLaOrden(corridas: readonly { readonly estado: string; readonly detalle?: string }[]): string {
  const d = corridas.find((e) => e.estado === "fallo" && e.detalle)?.detalle?.trim();
  return d ? ` — salida: ${d.replace(/\s+/g, " ").slice(-300)}` : "";
}
