// Libro empírico de modelos: aprende exclusivamente de `ReciboDirigir` reales verificados
// (esquema + huella SHA-256 intacta), mantiene estadísticas auditables por
// `(modelo, casa, clase, extensionArchivo)` —tasa de éxito fuera de muestra con cota inferior
// de Wilson al 95 %, coste medio por acierto verificado y duración media— y expone
// `recomendarModeloEmpirico()` para alimentar el reparto de Esme con evidencia real del usuario.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, extname } from "node:path";
import { jsonCanonico, verificarRecibo, type ReciboDirigir } from "../dirigir/recibo.js";
import type { OpcionIA } from "../dirigir/reparto.js";
import { casaDe, esSinDato, type Casa, type ClaseObjetivo } from "../dirigir/tipos.js";
import { intervaloWilson } from "../fuerza/estadistica.js";

export const VERSION_LIBRO_EMPIRICO = 1;
export const MINIMO_MUESTRAS_POR_DEFECTO = 3;
export const COTA_WILSON_MINIMA_POR_DEFECTO = 0.35;

export type CasaEmpirica = Casa | (string & {});

export interface ClaveCubeta {
  readonly modelo: string;
  readonly casa: CasaEmpirica;
  readonly clase: ClaseObjetivo;
  readonly extensionArchivo: string;
}

export interface RegistroReciboEmpirico {
  readonly id: string;
  readonly huellaRecibo: string;
  readonly creado: string;
  readonly modelo: string;
  readonly casa: CasaEmpirica;
  readonly clase: ClaseObjetivo;
  readonly extensiones: readonly string[];
  /** Éxito verificado fuera de muestra (pruebas verdes + fuerza fuera de muestra >= listón + veredicto comprobado-con-fuerza). */
  readonly exitoFueraDeMuestra: boolean;
  readonly atrapadasFueraDeMuestra: number;
  readonly juzgadasFueraDeMuestra: number;
  /** Coste real pagado en USD si se conoce (`null` si fue sinDato). */
  readonly costePagadoUSD: number | null;
  /** Coste a precio de lista en USD si se conoce (`null` si fue sinDato). */
  readonly costeListaUSD: number | null;
  readonly duracionMs: number;
}

export interface EstadisticaCubeta extends ClaveCubeta {
  readonly muestras: number;
  readonly aciertos: number;
  readonly fallos: number;
  /** Tasa de éxito fuera de muestra (`aciertos / muestras`). */
  readonly tasaExitoFueraDeMuestra: number;
  /** Cota inferior del intervalo de Wilson al 95 % sobre la tasa de éxito fuera de muestra. */
  readonly cotaInferiorWilson: number;
  /** Cota superior del intervalo de Wilson al 95 %. */
  readonly cotaSuperiorWilson: number;
  /** Total acumulado de mutantes fuera de muestra atrapados / juzgados (informativo). */
  readonly mutantesAtrapadosFdM: number;
  readonly mutantesJuzgadosFdM: number;
  readonly tasaMutantesFdM: number | null;
  /** Coste medio pagado (USD) por acierto verificado entre los recibos con dato de coste (`costePagadoTotal / aciertosConCostePagado`, `null` si sin aciertos con dato). */
  readonly costeMedioPorAciertoUSD: number | null;
  /** Coste medio a precio de lista (USD) por acierto verificado entre los recibos con dato de coste (`costeListaTotal / aciertosConCosteLista`, `null` si sin aciertos con dato). */
  readonly costeListaMedioPorAciertoUSD: number | null;
  readonly costePagadoTotalUSD: number;
  readonly costeListaTotalUSD: number;
  readonly observacionesCostePagado: number;
  readonly observacionesCosteLista: number;
  readonly aciertosConCostePagado: number;
  readonly aciertosConCosteLista: number;
  /** Duración media en milisegundos de las tareas en esta cubeta. */
  readonly duracionMediaMs: number;
  readonly duracionTotalMs: number;
  readonly recibosIds: readonly string[];
}

export interface ResultadoRegistroRecibo {
  readonly registrado: boolean;
  readonly duplicado?: boolean;
  readonly registro?: RegistroReciboEmpirico;
  readonly motivo?: string;
  readonly errores?: readonly string[];
}

export interface ConsultaRecomendacionEmpirica {
  readonly clase: ClaseObjetivo;
  /** Extensión (`.ts`, `ts`) o ruta de archivo (`src/limites.ts`). */
  readonly extensionArchivo: string;
  /** Modelos actualmente disponibles (objetos `OpcionIA` o lista de IDs). */
  readonly disponibles?: readonly OpcionIA[];
  readonly disponiblesIds?: readonly string[];
  /** Mínimo de recibos verificados para emitir recomendación empírica (por defecto 3). */
  readonly minimoMuestras?: number;
  /** Cota inferior de Wilson mínima exigida para recomendar (por defecto 0.35). */
  readonly cotaWilsonMinima?: number;
  /** Si es `false` (por defecto), nunca recomienda modelos con coste pagado > 0 sin permiso explícito. */
  readonly permitirDePago?: boolean;
  /** Modelos ya probados en el objetivo actual (se excluyen). */
  readonly yaProbadas?: readonly string[];
}

export interface RecomendacionEmpirica {
  readonly modelo: string | null;
  readonly casa: CasaEmpirica | null;
  readonly motivo: string;
  readonly confianza: "alta" | "media" | "insuficiente";
  readonly origen: "exacto" | "agregado-clase" | "sin-evidencia";
  readonly estadistica: EstadisticaCubeta | null;
  readonly candidatos: readonly EstadisticaCubeta[];
  readonly descartados: readonly { readonly modelo: string; readonly porque: string }[];
}

interface InstantaneaLibroSinHuella {
  readonly version: 1;
  readonly actualizado: string;
  readonly recibos: readonly RegistroReciboEmpirico[];
  readonly cubetas: readonly EstadisticaCubeta[];
}

export interface InstantaneaLibro extends InstantaneaLibroSinHuella {
  readonly huella: { readonly algoritmo: "sha256"; readonly valor: string };
}

export function normalizarExtensionArchivo(entrada: string): string {
  const limpia = (entrada || "").trim().toLowerCase();
  if (!limpia || limpia === "*") return "*";
  if (limpia.startsWith(".") && !limpia.includes("/") && !limpia.includes("\\")) {
    return limpia;
  }
  if (!limpia.includes(".") && !limpia.includes("/") && !limpia.includes("\\")) {
    return `.${limpia}`;
  }
  const ext = extname(limpia).toLowerCase();
  return ext || "(sin-ext)";
}

function claveDeCubeta(c: ClaveCubeta): string {
  return `${c.modelo}\0${c.casa}\0${c.clase}\0${c.extensionArchivo}`;
}

function huellaLibro(sinHuella: InstantaneaLibroSinHuella): string {
  return createHash("sha256").update(jsonCanonico(sinHuella)).digest("hex");
}

function extraerExtensiones(recibo: ReciboDirigir): string[] {
  const candidatas = recibo.objetivo.archivos.length > 0
    ? recibo.objetivo.archivos
    : recibo.cambio.archivos.filter((a) => !a.esPrueba).map((a) => a.ruta);
  const conjunto = new Set<string>();
  for (const ruta of candidatas) {
    conjunto.add(normalizarExtensionArchivo(ruta));
  }
  if (conjunto.size === 0) conjunto.add("*");
  return [...conjunto].sort();
}

function extraerModeloYCasa(recibo: ReciboDirigir): { readonly modelo: string; readonly casa: CasaEmpirica } {
  const intentosAutor = recibo.intentos.filter((i) => i.tipo !== "lector");
  const ultimo = intentosAutor.at(-1);
  if (ultimo) {
    return { modelo: ultimo.modelo, casa: ultimo.casa };
  }
  const elegida = recibo.reparto.elegida ?? "desconocido";
  return { modelo: elegida, casa: casaDe(elegida) };
}

function extraerFueraDeMuestra(recibo: ReciboDirigir): {
  readonly exito: boolean;
  readonly atrapadas: number;
  readonly juzgadas: number;
} {
  const fuerza = recibo.comprobacion.fuerza;
  if (esSinDato(fuerza) || esSinDato(fuerza.fueraDeMuestra)) {
    return { exito: false, atrapadas: 0, juzgadas: 0 };
  }
  const fdm = fuerza.fueraDeMuestra;
  let atrapadas = 0;
  let juzgadas = 0;
  for (const arch of fdm.despues.archivos) {
    atrapadas += arch.atrapadas;
    juzgadas += arch.juzgadas;
  }
  const veredictoFdM = fdm.despues.veredicto.global;
  const pasaFdM = veredictoFdM === "llega" || veredictoFdM === "llega-sin-margen";
  const exito =
    recibo.veredicto.nivel === "comprobado-con-fuerza" &&
    recibo.comprobacion.pruebas.veredicto === "comprobado" &&
    pasaFdM &&
    juzgadas > 0;

  return { exito, atrapadas, juzgadas };
}

function extraerCosteLista(recibo: ReciboDirigir): number | null {
  if (!esSinDato(recibo.totales.costeListaUSD)) {
    return recibo.totales.costeListaUSD;
  }
  // Si totales.costeListaUSD es sinDato (por ejemplo porque el lector no dio fichas),
  // sumamos los costes de lista conocidos de los intentos de autor si todos los de autor tienen dato.
  const intentosAutor = recibo.intentos.filter((i) => i.tipo !== "lector");
  if (intentosAutor.length === 0) return null;
  let total = 0;
  let conocidos = 0;
  for (const it of intentosAutor) {
    if (!esSinDato(it.costeLista)) {
      total += it.costeLista;
      conocidos++;
    }
  }
  return conocidos === intentosAutor.length ? total : null;
}

function construirEstadistica(clave: ClaveCubeta, registros: readonly RegistroReciboEmpirico[]): EstadisticaCubeta {
  const muestras = registros.length;
  let aciertos = 0;
  let mutantesAtrapadosFdM = 0;
  let mutantesJuzgadosFdM = 0;
  let costePagadoTotalUSD = 0;
  let observacionesCostePagado = 0;
  let aciertosConCostePagado = 0;
  let costeListaTotalUSD = 0;
  let observacionesCosteLista = 0;
  let aciertosConCosteLista = 0;
  let duracionTotalMs = 0;
  const recibosIds: string[] = [];

  for (const r of registros) {
    if (r.exitoFueraDeMuestra) aciertos++;
    mutantesAtrapadosFdM += r.atrapadasFueraDeMuestra;
    mutantesJuzgadosFdM += r.juzgadasFueraDeMuestra;
    if (r.costePagadoUSD !== null) {
      costePagadoTotalUSD += r.costePagadoUSD;
      observacionesCostePagado++;
      if (r.exitoFueraDeMuestra) aciertosConCostePagado++;
    }
    if (r.costeListaUSD !== null) {
      costeListaTotalUSD += r.costeListaUSD;
      observacionesCosteLista++;
      if (r.exitoFueraDeMuestra) aciertosConCosteLista++;
    }
    duracionTotalMs += r.duracionMs;
    recibosIds.push(r.id);
  }

  const fallos = muestras - aciertos;
  const wilson = intervaloWilson(aciertos, muestras);
  const tasaExitoFueraDeMuestra = muestras > 0 ? aciertos / muestras : 0;
  const tasaMutantesFdM = mutantesJuzgadosFdM > 0 ? mutantesAtrapadosFdM / mutantesJuzgadosFdM : null;
  // Nunca mezclamos `sinDato` (`null`) como `$0`: dividimos solo por los aciertos que sí trajeron dato de coste.
  const costeMedioPorAciertoUSD = aciertosConCostePagado > 0 ? costePagadoTotalUSD / aciertosConCostePagado : null;
  const costeListaMedioPorAciertoUSD = aciertosConCosteLista > 0 ? costeListaTotalUSD / aciertosConCosteLista : null;
  const duracionMediaMs = muestras > 0 ? Math.round(duracionTotalMs / muestras) : 0;

  return {
    ...clave,
    muestras,
    aciertos,
    fallos,
    tasaExitoFueraDeMuestra,
    cotaInferiorWilson: wilson.bajo,
    cotaSuperiorWilson: wilson.alto,
    mutantesAtrapadosFdM,
    mutantesJuzgadosFdM,
    tasaMutantesFdM,
    costeMedioPorAciertoUSD,
    costeListaMedioPorAciertoUSD,
    costePagadoTotalUSD,
    costeListaTotalUSD,
    observacionesCostePagado,
    observacionesCosteLista,
    aciertosConCostePagado,
    aciertosConCosteLista,
    duracionMediaMs,
    duracionTotalMs,
    recibosIds,
  };
}

export class LibroEmpiricoModelos {
  private readonly registros: RegistroReciboEmpirico[] = [];
  private readonly porId = new Map<string, string>(); // id -> huellaRecibo
  private readonly rutaArchivo?: string;

  constructor(opciones: { readonly rutaArchivo?: string; readonly registrosIniciales?: readonly RegistroReciboEmpirico[] } = {}) {
    this.rutaArchivo = opciones.rutaArchivo;
    if (opciones.registrosIniciales) {
      for (const r of opciones.registrosIniciales) {
        this.registros.push(r);
        this.porId.set(r.id, r.huellaRecibo);
      }
    }
  }

  /** Carga un libro persistido verificando su huella SHA-256 de integridad. */
  static cargar(rutaArchivo: string): LibroEmpiricoModelos {
    if (!existsSync(rutaArchivo)) {
      return new LibroEmpiricoModelos({ rutaArchivo });
    }
    const bruto = JSON.parse(readFileSync(rutaArchivo, "utf-8")) as InstantaneaLibro;
    if (!bruto || bruto.version !== VERSION_LIBRO_EMPIRICO || !Array.isArray(bruto.recibos) || !bruto.huella?.valor) {
      throw new Error(`libro empírico inválido en ${rutaArchivo}`);
    }
    const { huella, ...sinHuella } = bruto;
    const calculada = huellaLibro(sinHuella);
    if (calculada !== huella.valor) {
      throw new Error(`la huella del libro empírico en ${rutaArchivo} no coincide: el archivo fue alterado`);
    }
    return new LibroEmpiricoModelos({ rutaArchivo, registrosIniciales: bruto.recibos });
  }

  /**
   * Verifica e ingiere un `ReciboDirigir` real (comprueba esquema + huella SHA-256 con `verificarRecibo`).
   * Si se configuró `rutaArchivo`, persiste automáticamente de forma atómica.
   */
  registrarRecibo(recibo: ReciboDirigir | unknown): ResultadoRegistroRecibo {
    const verif = verificarRecibo(recibo);
    if (!verif.valido) {
      return {
        registrado: false,
        motivo: "recibo rechazado: no pasa la verificación de esquema o huella SHA-256",
        errores: verif.errores,
      };
    }

    const r = recibo as ReciboDirigir;
    const previa = this.porId.get(r.id);
    if (previa !== undefined) {
      if (previa === r.huella.valor) {
        return { registrado: false, duplicado: true, motivo: `el recibo ${r.id} ya estaba registrado` };
      }
      return {
        registrado: false,
        motivo: `conflicto: el recibo ${r.id} ya existe con otra huella`,
      };
    }

    const { modelo, casa } = extraerModeloYCasa(r);
    const extensiones = extraerExtensiones(r);
    const fdm = extraerFueraDeMuestra(r);
    const costePagadoUSD = esSinDato(r.totales.costePagadoUSD) ? null : r.totales.costePagadoUSD;
    const costeListaUSD = extraerCosteLista(r);

    const registro: RegistroReciboEmpirico = {
      id: r.id,
      huellaRecibo: r.huella.valor,
      creado: r.creado,
      modelo,
      casa,
      clase: r.objetivo.clase,
      extensiones,
      exitoFueraDeMuestra: fdm.exito,
      atrapadasFueraDeMuestra: fdm.atrapadas,
      juzgadasFueraDeMuestra: fdm.juzgadas,
      costePagadoUSD,
      costeListaUSD,
      duracionMs: r.totales.duracionMs,
    };

    this.registros.push(registro);
    this.porId.set(registro.id, registro.huellaRecibo);
    if (this.rutaArchivo) {
      this.guardar(this.rutaArchivo);
    }
    return { registrado: true, registro };
  }

  /** Devuelve todos los registros de recibos verificados ingeridos. */
  listarRegistros(): readonly RegistroReciboEmpirico[] {
    return [...this.registros];
  }

  /** Calcula todas las cubetas `(modelo, casa, clase, extensionArchivo)` con sus métricas verificables. */
  estadisticas(): readonly EstadisticaCubeta[] {
    const grupos = new Map<string, { clave: ClaveCubeta; items: RegistroReciboEmpirico[] }>();
    for (const r of this.registros) {
      for (const ext of r.extensiones) {
        const clave: ClaveCubeta = {
          modelo: r.modelo,
          casa: r.casa,
          clase: r.clase,
          extensionArchivo: ext,
        };
        const k = claveDeCubeta(clave);
        let g = grupos.get(k);
        if (!g) {
          g = { clave, items: [] };
          grupos.set(k, g);
        }
        g.items.push(r);
      }
    }

    return [...grupos.values()]
      .map((g) => construirEstadistica(g.clave, g.items))
      .sort((a, b) =>
        a.clase.localeCompare(b.clase) ||
        a.extensionArchivo.localeCompare(b.extensionArchivo) ||
        b.cotaInferiorWilson - a.cotaInferiorWilson ||
        a.modelo.localeCompare(b.modelo),
      );
  }

  /** Consulta una cubeta exacta por `(modelo, casa, clase, extensionArchivo)`. */
  estadisticaDe(clave: ClaveCubeta): EstadisticaCubeta | null {
    const extNorm = normalizarExtensionArchivo(clave.extensionArchivo);
    const items = this.registros.filter(
      (r) =>
        r.modelo === clave.modelo &&
        r.casa === clave.casa &&
        r.clase === clave.clase &&
        r.extensiones.includes(extNorm),
    );
    if (items.length === 0) return null;
    return construirEstadistica({ ...clave, extensionArchivo: extNorm }, items);
  }

  /**
   * Recomienda el mejor modelo basándose en los recibos verificados del usuario para
   * `(clase, extensionArchivo)` (o agregando la clase si no hay suficiente muestra en la extensión).
   *
   * Criterio de ordenación determinista:
   *  1. Exige al menos `minimoMuestras` recibos y `cotaInferiorWilson >= cotaWilsonMinima`.
   *  2. Respeta la regla de Esme: sin `permitirDePago`, descarta modelos con coste pagado > 0.
   *  3. Prioriza mayor cota inferior de Wilson al 95 % (diferencia significativa > 0,05);
   *     en empate estadístico (<= 0,05), prioriza menor coste por acierto verificado y luego menor duración media.
   */
  recomendarModeloEmpirico(consulta: ConsultaRecomendacionEmpirica): RecomendacionEmpirica {
    const ext = normalizarExtensionArchivo(consulta.extensionArchivo);
    const minimoMuestras = Math.max(1, Math.floor(consulta.minimoMuestras ?? MINIMO_MUESTRAS_POR_DEFECTO));
    const cotaMinima = consulta.cotaWilsonMinima ?? COTA_WILSON_MINIMA_POR_DEFECTO;
    const permitirDePago = consulta.permitirDePago ?? false;
    const probadas = new Set(consulta.yaProbadas ?? []);

    const mapaDisponibles = new Map<string, OpcionIA | null>();
    if (consulta.disponibles) {
      for (const m of consulta.disponibles) mapaDisponibles.set(m.id, m);
    }
    if (consulta.disponiblesIds) {
      for (const id of consulta.disponiblesIds) {
        if (!mapaDisponibles.has(id)) mapaDisponibles.set(id, null);
      }
    }
    const filtrarDisponibles = mapaDisponibles.size > 0;

    const evaluarCubetas = (lista: readonly EstadisticaCubeta[]) => {
      const cands: EstadisticaCubeta[] = [];
      const desc: { modelo: string; porque: string }[] = [];
      for (const c of lista) {
        if (probadas.has(c.modelo)) {
          desc.push({ modelo: c.modelo, porque: "ya se probó en este objetivo" });
          continue;
        }
        if (filtrarDisponibles && !mapaDisponibles.has(c.modelo)) {
          desc.push({ modelo: c.modelo, porque: "no está disponible en este equipo" });
          continue;
        }
        if (c.casa === "falso" && !(filtrarDisponibles && [...mapaDisponibles.keys()].every((id) => id.startsWith("falso")))) {
          desc.push({ modelo: c.modelo, porque: "es un modelo de ensayo" });
          continue;
        }
        if (!permitirDePago) {
          const opcion = mapaDisponibles.get(c.modelo);
          const tienePrecioOpcion = Boolean(opcion?.precio && (opcion.precio.entradaPorMillon > 0 || opcion.precio.salidaPorMillon > 0));
          const cobroEmpirico = (c.costeMedioPorAciertoUSD ?? 0) > 0 || c.costePagadoTotalUSD > 0;
          if (tienePrecioOpcion || cobroEmpirico) {
            desc.push({ modelo: c.modelo, porque: "cobra por llamada y no se autorizó gasto automático" });
            continue;
          }
        }
        if (c.muestras < minimoMuestras) {
          desc.push({
            modelo: c.modelo,
            porque: `muestra insuficiente (${c.muestras} de ${minimoMuestras} recibos mínimos)`,
          });
          continue;
        }
        if (c.cotaInferiorWilson < cotaMinima) {
          desc.push({
            modelo: c.modelo,
            porque: `cota inferior de Wilson (${(c.cotaInferiorWilson * 100).toFixed(1)} %) por debajo del mínimo (${(cotaMinima * 100).toFixed(1)} %)`,
          });
          continue;
        }
        cands.push(c);
      }
      return { candidatos: cands, descartados: desc };
    };

    const todas = this.estadisticas();
    const cubetasExactas = todas.filter((c) => c.clase === consulta.clase && c.extensionArchivo === ext);
    const evalExacta = evaluarCubetas(cubetasExactas);

    let origen: "exacto" | "agregado-clase" = "exacto";
    let candidatos = evalExacta.candidatos;
    let descartados = evalExacta.descartados;

    // Solo si tras filtrar disponibilidad/pago/yaProbadas NO queda ningún candidato exacto,
    // probamos el agregado por clase para modelos elegibles.
    if (candidatos.length === 0) {
      const porModelo = new Map<string, { clave: ClaveCubeta; items: RegistroReciboEmpirico[] }>();
      for (const r of this.registros) {
        if (r.clase !== consulta.clase) continue;
        const k = `${r.modelo}\0${r.casa}`;
        let g = porModelo.get(k);
        if (!g) {
          g = { clave: { modelo: r.modelo, casa: r.casa, clase: consulta.clase, extensionArchivo: "*" }, items: [] };
          porModelo.set(k, g);
        }
        g.items.push(r);
      }
      const agregadas = [...porModelo.values()].map((g) => construirEstadistica(g.clave, g.items));
      const evalAgregada = evaluarCubetas(agregadas);
      if (evalAgregada.candidatos.length > 0) {
        origen = "agregado-clase";
        candidatos = evalAgregada.candidatos;
        descartados = evalAgregada.descartados;
      }
    }

    const costeComparable = (c: EstadisticaCubeta): number => {
      if (c.costeMedioPorAciertoUSD !== null) return c.costeMedioPorAciertoUSD;
      if (c.costeListaMedioPorAciertoUSD !== null) return c.costeListaMedioPorAciertoUSD;
      return Number.POSITIVE_INFINITY;
    };

    // Orden estrictamente transitivo (orden débil estricto):
    // 1. Partición en dos bandas respecto a `mejorWilson`: dentro de 0,05 del líder vs resto.
    // 2. Dentro de la banda líder: menor coste pagado/lista -> menor coste lista -> menor duración -> mayor Wilson -> modelo.
    // 3. Fuera de la banda líder: mayor Wilson -> menor coste -> menor duración -> modelo.
    const mejorWilson = candidatos.reduce((acc, c) => Math.max(acc, c.cotaInferiorWilson), -1);
    const enBandaLider = (c: EstadisticaCubeta): boolean => mejorWilson - c.cotaInferiorWilson <= 0.05;

    candidatos.sort((a, b) => {
      const bandaA = enBandaLider(a) ? 0 : 1;
      const bandaB = enBandaLider(b) ? 0 : 1;
      if (bandaA !== bandaB) return bandaA - bandaB;

      if (bandaA === 0) {
        const ca = costeComparable(a);
        const cb = costeComparable(b);
        if (ca !== cb) return ca - cb;
        const la = a.costeListaMedioPorAciertoUSD ?? Number.POSITIVE_INFINITY;
        const lb = b.costeListaMedioPorAciertoUSD ?? Number.POSITIVE_INFINITY;
        if (Math.abs(la - lb) > 1e-9) return la - lb;
        if (a.duracionMediaMs !== b.duracionMediaMs) return a.duracionMediaMs - b.duracionMediaMs;
        if (a.cotaInferiorWilson !== b.cotaInferiorWilson) return b.cotaInferiorWilson - a.cotaInferiorWilson;
        return a.modelo.localeCompare(b.modelo);
      }

      if (a.cotaInferiorWilson !== b.cotaInferiorWilson) return b.cotaInferiorWilson - a.cotaInferiorWilson;
      const ca = costeComparable(a);
      const cb = costeComparable(b);
      if (ca !== cb) return ca - cb;
      if (a.duracionMediaMs !== b.duracionMediaMs) return a.duracionMediaMs - b.duracionMediaMs;
      return a.modelo.localeCompare(b.modelo);
    });

    const ganador = candidatos[0];
    if (!ganador) {
      return {
        modelo: null,
        casa: null,
        motivo: `Sin evidencia empírica suficiente para ${consulta.clase} en ${ext} (se requieren >= ${minimoMuestras} recibos verificados con cota Wilson >= ${(cotaMinima * 100).toFixed(0)} %).`,
        confianza: "insuficiente",
        origen: "sin-evidencia",
        estadistica: null,
        candidatos: [],
        descartados,
      };
    }

    const confianza: "alta" | "media" = ganador.muestras >= Math.max(5, minimoMuestras) && ganador.cotaInferiorWilson >= 0.55 ? "alta" : "media";
    const textoCoste = ganador.costeMedioPorAciertoUSD !== null
      ? `$${ganador.costeMedioPorAciertoUSD.toFixed(4)} pagados/acierto`
      : ganador.costeListaMedioPorAciertoUSD !== null
        ? `$${ganador.costeListaMedioPorAciertoUSD.toFixed(4)} lista/acierto`
        : "sin coste medido";
    const motivo =
      `Recomendación empírica (${origen === "exacto" ? `${consulta.clase} · ${ext}` : `${consulta.clase} agregado`}): ` +
      `${ganador.modelo} (${ganador.casa}) logra ${ganador.aciertos}/${ganador.muestras} éxitos fuera de muestra ` +
      `(${(ganador.tasaExitoFueraDeMuestra * 100).toFixed(0)} %, cota Wilson ${(ganador.cotaInferiorWilson * 100).toFixed(1)} %), ` +
      `${textoCoste}, duración media ${(ganador.duracionMediaMs / 1000).toFixed(1)} s.`;

    return {
      modelo: ganador.modelo,
      casa: ganador.casa,
      motivo,
      confianza,
      origen,
      estadistica: ganador,
      candidatos,
      descartados,
    };
  }

  /** Exporta una instantánea firmada con huella SHA-256 para persistencia auditable. */
  exportar(): InstantaneaLibro {
    const sinHuella: InstantaneaLibroSinHuella = {
      version: VERSION_LIBRO_EMPIRICO,
      actualizado: new Date().toISOString(),
      recibos: [...this.registros],
      cubetas: this.estadisticas(),
    };
    return {
      ...sinHuella,
      huella: { algoritmo: "sha256", valor: huellaLibro(sinHuella) },
    };
  }

  /** Persiste el libro empírico en disco de forma atómica (tmp + rename) con huella SHA-256. */
  guardar(rutaDestino?: string): InstantaneaLibro {
    const ruta = rutaDestino ?? this.rutaArchivo;
    if (!ruta) throw new Error("no se indicó rutaArchivo para guardar el libro empírico");
    const instantanea = this.exportar();
    mkdirSync(dirname(ruta), { recursive: true });
    const temporal = `${ruta}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(temporal, JSON.stringify(instantanea, null, 2), "utf-8");
    renameSync(temporal, ruta);
    return instantanea;
  }
}
