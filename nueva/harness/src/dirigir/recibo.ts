// El recibo completo de una tarea de «dirigir»: un JSON con versión, validado con un esquema, con una huella (sha256) del propio
// recibo para que se note si alguien lo cambia. Si un dato no se pudo obtener, el campo lo dice («sinDato» y el motivo): no se
// inventa ni se deja en cero.
import { createHash } from "node:crypto";
import Type, { type Static, type TSchema, type TUnion } from "typebox";
import { Compile } from "typebox/compile";

export const VERSION_RECIBO = 2;

const S = () => Type.String();
const N = () => Type.Number();
const I = () => Type.Integer();
const B = () => Type.Boolean();
const A = <T extends TSchema>(t: T) => Type.Array(t);
const Nul = <T extends TSchema>(t: T) => Type.Union([t, Type.Null()]);
const Opt = <T extends TSchema>(t: T) => Type.Optional(t);
const Lit = <T extends string>(v: T) => Type.Literal(v);
const Un = <T extends TSchema[]>(...t: [...T]): TUnion<T> => Type.Union(t);

const SinDatoS = Type.Object({ sinDato: Type.Literal(true), motivo: S() });
/** Un dato que puede no haberse podido obtener. */
const Dato = <T extends TSchema>(t: T) => Type.Union([t, SinDatoS]);

const Fichas = Type.Object({ entrada: I(), salida: I(), cacheLeida: I(), cacheEscrita: I() });
const Rotura = Type.Object({ id: S(), archivo: S(), linea: I(), columna: I(), operador: S(), antes: S(), despues: S() });
const Intervalo = Type.Object({ bajo: N(), alto: N() });
const VeredictoListon = Un(Lit("llega"), Lit("llega-sin-margen"), Lit("no-llega"), Lit("sin-medir"));

const FuerzaArchivo = Type.Object({
  archivo: S(), estado: Un(Lit("medido"), Lit("no-medido")), motivo: Opt(S()),
  total: I(), atrapadas: I(), vivas: I(), sinJuzgar: I(), juzgadas: I(),
  porcentaje: Nul(N()), intervalo: Intervalo,
  /** Roturas posibles en ese archivo (antes del tope) y si lo que se midió es solo una muestra de ellas. */
  candidatas: I(), limitadoPorTope: B(),
  /** Vivas que la autora y el lector dan por equivalentes (solo en la fuerza ajustada). */
  equivalentes: Opt(I()),
});
const VeredictoArchivo = Type.Object({ archivo: S(), veredicto: VeredictoListon, porcentaje: Nul(N()), cotaBaja: N() });

/** Dónde corrió el código que se midió: aislado o no, con red o sin ella, con qué HOME y qué entorno. */
const AislamientoMedicion = Type.Object({ aislado: B(), nombre: S(), red: B(), hogar: Un(Lit("vacio"), Lit("real")), entorno: Un(Lit("lista-blanca"), Lit("lista-negra")), motivo: Opt(S()) });

const Medicion = Type.Object({
  etiqueta: S(), duracionMs: I(), estrategia: S(), orden: Opt(S()), roturasJuzgadas: I(), roturasSinJuzgar: I(),
  /** «visible»: las roturas de la lista que se le da a la IA; «reservada»: las que nunca ve. */
  conjunto: Un(Lit("visible"), Lit("reservada")), aislamiento: AislamientoMedicion,
  ejecuciones: Type.Object({ base: I(), mutantes: I(), confirmaciones: I() }),
  baseApartadas: A(S()), baseAvisos: A(S()), carpetaIntacta: B(), semilla: I(), tope: I(),
});

const RoturaViva = Type.Object({ rotura: Rotura, razonAutora: Opt(S()) });
const Equivalente = Type.Object({ rotura: Rotura, razonAutora: S(), lector: Un(Lit("de-acuerdo"), Lit("en-desacuerdo"), Lit("sin-opinion")), razonLector: Opt(S()), cuenta: B(), nota: Opt(S()) });

const VeredictoMedida = Type.Object({ liston: N(), global: VeredictoListon, archivos: A(VeredictoArchivo) });

/** La fuerza FUERA DE MUESTRA: con roturas reservadas que quien escribió las pruebas nunca vio. Es la que decide (b). */
const FueraDeMuestra = Type.Object({
  descripcion: S(), semilla: I(), tope: I(), operadores: A(S()),
  antes: Dato(Type.Object({ archivos: A(FuerzaArchivo), veredicto: VeredictoListon })),
  despues: Type.Object({ archivos: A(FuerzaArchivo), veredicto: VeredictoMedida }),
  vivas: A(RoturaViva),
});

const Fuerza = Type.Object({
  liston: N(),
  /** Qué midió «antes»: la carpeta original (reforzar) o el cambio recién hecho, antes de reforzar (cambiar). */
  antesEs: Un(Lit("carpeta-original"), Lit("cambio-sin-reforzar")),
  antes: Dato(Type.Object({ archivos: A(FuerzaArchivo), veredicto: VeredictoListon })),
  /** DENTRO de muestra: con las roturas de la lista que la IA vio. Informa, no decide. */
  despues: Type.Object({
    bruta: A(FuerzaArchivo),
    ajustada: A(FuerzaArchivo),
    veredicto: VeredictoMedida,
  }),
  fueraDeMuestra: Dato(FueraDeMuestra),
  vivas: A(RoturaViva),
  equivalentes: A(Equivalente),
  mediciones: A(Medicion),
});

const Violacion = Type.Object({ ruta: S(), tipo: S(), detalle: S() });

export const EsquemaRecibo = Type.Object({
  version: Type.Literal(2),
  id: S(),
  creado: S(),
  objetivo: Type.Object({ texto: S(), clase: Un(Lit("reforzar"), Lit("cambiar")), carpeta: S(), archivos: A(S()), liston: N(), intentosMax: I() }),
  criterio: Type.Object({
    liston: N(),
    condiciones: A(Type.Object({ id: S(), texto: S() })),
    niveles: A(Type.Object({ titulo: S(), regla: S() })),
  }),
  reparto: Type.Object({
    elegida: Nul(S()), motivo: S(),
    descartadas: A(Type.Object({ id: S(), porque: S(), ids: Opt(A(S())) })),
    escalera: A(S()),
    subidas: A(Type.Object({ de: S(), a: S(), porque: S() })),
  }),
  intentos: A(Type.Object({
    n: I(),
    tipo: Un(Lit("encargo"), Lit("arreglo"), Lit("refuerzo"), Lit("respuesta-al-lector"), Lit("lector")),
    modelo: S(), casa: Un(Lit("anthropic"), Lit("openrouter"), Lit("opencode"), Lit("google"), Lit("falso"), Lit("otra")),
    llamadas: Dato(I()), fichas: Dato(Fichas), costeLista: Dato(N()), costePagadoUSD: Dato(N()),
    duracionMs: I(),
    acabo: Un(Lit("ok"), Lit("rechazado"), Lit("error"), Lit("cancelado"), Lit("sin-respuesta-util")),
    motivo: Opt(S()), resumen: Opt(S()),
  })),
  cambio: Type.Object({
    archivos: A(Type.Object({ ruta: S(), tipo: Un(Lit("anadido"), Lit("modificado"), Lit("borrado")), esPrueba: B(), anadidas: I(), quitadas: I() })),
    anadidas: I(), quitadas: I(), huellaDiff: S(), rutaDiff: S(),
  }),
  comprobacion: Type.Object({
    pruebas: Type.Object({
      veredicto: Un(Lit("comprobado"), Lit("no-paso"), Lit("sin-comprobar")), resumen: S(), origenPlan: S(),
      ordenes: A(Type.Object({ nombre: S(), orden: S(), estado: S(), paso: B(), ms: N(), codigo: Nul(I()) })),
      avisos: A(S()),
      /** Archivos de prueba que la orden de comprobación deja fuera (se corren aparte): el recibo no los ejecutó. */
      excluidas: A(S()),
      arreglo: Nul(Type.Object({ intentos: I(), resultado: S(), motivo: S() })),
    }),
    fuerza: Dato(Fuerza),
    integridad: Type.Object({ carpetaIntacta: Nul(B()), entradas: I(), huellaAntes: S(), huellaDespues: S(), cambios: A(S()), /** Marcas del motor que se toleran (carpetas vacías que deja el aislamiento de Claude Code), dichas aparte. */ toleradas: A(S()), /** Cachés de herramientas (node_modules/.vite-temp…) que cambiaron en tu carpeta: no son del cambio, y se dicen aparte. */ ajenas: A(S()) }),
    guardas: A(Type.Object({ intento: I(), ok: B(), violaciones: A(Violacion), restauradas: A(S()) })),
  }),
  lector: Type.Object({
    ejecutado: B(), modelo: Nul(S()), casa: Nul(S()), mismaCasa: Nul(B()), /** ¿Se le pasó el código fuente completo de lo que se mide? */ vioElCodigo: B(),
    rondas: A(Type.Object({ n: I(), modelo: S(), ok: B(), ms: I(), objeciones: I(), motivo: Opt(S()) })),
    objeciones: A(Type.Object({ id: S(), archivo: S(), linea: I(), texto: S(), ronda: I(), respuestaAutora: Opt(S()), estado: Un(Lit("contestada"), Lit("sin-contestar")) })),
    intentosFallidos: A(Type.Object({ modelo: S(), porque: S() })),
    nota: S(),
  }),
  permisos: Dato(Type.Object({ politica: I(), persona: I(), denegadas: I() })),
  totales: Type.Object({ costeListaUSD: Dato(N()), costePagadoUSD: Dato(N()), duracionMs: I(), llamadas: Dato(I()), fichas: Dato(Fichas) }),
  /** Lo esencial, en frases llanas (sin «listón», «roturas» ni «intervalo»). */
  resumenEnLlano: A(S()),
  veredicto: Type.Object({
    nivel: Un(Lit("comprobado-con-fuerza"), Lit("comprobado-verde-flojo"), Lit("no-paso")),
    titulo: S(), margen: Un(Lit("con-margen"), Lit("sin-margen"), Lit("no-aplica")),
    razones: A(Type.Object({ criterio: Un(Lit("a"), Lit("b"), Lit("c"), Lit("d")), cumple: Nul(B()), texto: S() })),
  }),
  decisiones: A(Type.Object({ id: Un(Lit("aplicar"), Lit("descartar"), Lit("reforzar"), Lit("otra")), etiqueta: S(), disponible: B(), dato: S(), orden: S() })),
  rastro: Type.Object({
    sesion: S(), copia: S(), datos: S(), salida: S(), versionRecibo: I(), motor: S(), plataforma: S(),
    tablaPrecios: Type.Object({ fecha: S(), fuente: S(), contraste: Un(Lit("sin-comprobar"), Lit("comprobada")), nota: S() }),
    anterior: Opt(S()),
  }),
  huella: Type.Object({ algoritmo: Lit("sha256"), valor: S() }),
});

export type ReciboDirigir = Static<typeof EsquemaRecibo>;
export type ReciboSinHuella = Omit<ReciboDirigir, "huella">;
export type FuerzaRecibo = Static<typeof Fuerza>;
export type IntentoRecibo = ReciboDirigir["intentos"][number];

const validador = Compile(EsquemaRecibo);

/** JSON canónico: las claves de cada objeto en orden, para que la misma información dé siempre la misma huella. */
export function jsonCanonico(x: unknown): string {
  if (x === null || typeof x !== "object") return JSON.stringify(x) ?? "null";
  if (Array.isArray(x)) return `[${x.map(jsonCanonico).join(",")}]`;
  const o = x as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${jsonCanonico(o[k])}`).join(",")}}`;
}

export const huellaDe = (r: ReciboSinHuella | ReciboDirigir): string => {
  const { huella: _quitada, ...resto } = r as ReciboDirigir;
  return createHash("sha256").update(jsonCanonico(resto)).digest("hex");
};

/** Pone la huella: de aquí en adelante, cualquier cambio del recibo se nota. */
export function sellarRecibo(r: ReciboSinHuella): ReciboDirigir {
  const sellado = { ...r, huella: { algoritmo: "sha256" as const, valor: huellaDe(r) } } as ReciboDirigir;
  const v = validarRecibo(sellado);
  if (!v.ok) throw new Error(`el recibo no cumple su esquema: ${v.errores.join("; ")}`);
  return sellado;
}

export function validarRecibo(x: unknown): { readonly ok: boolean; readonly errores: readonly string[] } {
  if (validador.Check(x)) return { ok: true, errores: [] };
  return { ok: false, errores: validador.Errors(x).slice(0, 8).map((e) => `${e.instancePath || "/"}: ${e.message}`) };
}

export type ResultadoVerificacion = { readonly valido: boolean; readonly esquema: boolean; readonly huellaCoincide: boolean; readonly errores: readonly string[]; readonly huellaEsperada?: string; readonly huellaCalculada?: string };

/** ¿Es un recibo de verdad y no lo cambió nadie? Comprueba la forma y recalcula la huella. */
export function verificarRecibo(x: unknown): ResultadoVerificacion {
  const e = validarRecibo(x);
  if (!e.ok) return { valido: false, esquema: false, huellaCoincide: false, errores: e.errores };
  const r = x as ReciboDirigir;
  const calculada = huellaDe(r);
  const coincide = calculada === r.huella.valor;
  return { valido: coincide, esquema: true, huellaCoincide: coincide, errores: coincide ? [] : ["la huella no coincide: el recibo se cambió después de sellarlo"], huellaEsperada: r.huella.valor, huellaCalculada: calculada };
}
