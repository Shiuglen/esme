// Proveedor falso: responde según un guion. Sin red, sin clave. Coste calculado con tarifa de mentira.
import type {
  EventoProveedor, LlamadaModelo, ModeloInfo, PeticionModelo, Proveedor, Uso,
} from "../contratos/index.js";

/** `error`: la llamada falla con este texto (para probar reintentos y cortes de cuota). */
export type PasoGuion = { readonly texto?: string; readonly llamadas?: readonly LlamadaModelo[]; readonly error?: string };
export type Guion = (peticion: PeticionModelo, vuelta: number) => PasoGuion;

const TARIFA_POR_FICHA = 0.000001;
const fichas = (s: string) => Math.ceil(s.length / 4);

export function proveedorFalso(guion: Guion): Proveedor {
  let vuelta = 0;
  return {
    id: "falso",
    autenticacion: { tipo: "ninguna" },
    catalogo: (): readonly ModeloInfo[] => [{ id: "falso-1", proveedor: "falso", ventana: 100_000, razonamiento: false }],
    async *transmitir(peticion, senal): AsyncIterable<EventoProveedor> {
      const paso = guion(peticion, vuelta++);
      const entrada = peticion.mensajes.reduce((n, m) => n + fichas(JSON.stringify(m)), 0);
      let salida = 0;
      if (senal.aborted) {
        yield { tipo: "fin", razon: "cancelado", uso: usoDe(entrada, 0), coste: { moneda: "USD", total: 0 } };
        return;
      }
      if (paso.error !== undefined) {
        yield { tipo: "fin", razon: "error", uso: usoDe(entrada, 0), coste: { moneda: "USD", total: entrada * TARIFA_POR_FICHA }, error: paso.error };
        return;
      }
      if (paso.texto) { salida += fichas(paso.texto); yield { tipo: "texto", delta: paso.texto }; }
      for (const llamada of paso.llamadas ?? []) { salida += fichas(JSON.stringify(llamada)); yield { tipo: "llamada", llamada }; }
      yield {
        tipo: "fin",
        razon: (paso.llamadas?.length ?? 0) > 0 ? "herramientas" : "parada",
        uso: usoDe(entrada, salida),
        coste: { moneda: "USD", total: (entrada + salida) * TARIFA_POR_FICHA },
      };
    },
  };
}

function usoDe(entrada: number, salida: number): Uso {
  return { entrada, salida, cacheLeida: 0, cacheEscrita: 0 };
}

/** Guion de la tarea de ejemplo: pide leer un fichero y luego contesta citando su primera línea. */
export function guionLeerYResponder(ruta: string, clave = "ruta"): Guion {
  return (peticion) => {
    const resultado = [...peticion.mensajes].reverse().find((m) => m.rol === "herramienta");
    if (!resultado) {
      return { texto: `Voy a leer ${ruta}.`, llamadas: [{ id: "c1", herramienta: "leer", parametros: { [clave]: ruta } }] };
    }
    if (resultado.rol === "herramienta" && resultado.error) return { texto: `No pude leer ${ruta}: ${resultado.texto}` };
    const primera = resultado.rol === "herramienta" ? (resultado.texto.split("\n").find((l) => l.trim()) ?? "") : "";
    return { texto: `Resumen (modelo falso): ${ruta} empieza con «${primera.slice(0, 120)}».` };
  };
}

/**
 * Guion que se equivoca y aprende: escribe la nota mal (no empieza por «Tarea:») y, cuando Esme le devuelve el fallo de la
 * comprobación, la corrige. Sirve para ver el bucle cerrado sin gastar un modelo de verdad.
 */
export function guionAprende(ruta = "NOTA-ESME.md"): Guion {
  return (peticion) => {
    const ultimo = peticion.mensajes.at(-1);
    const dichos = peticion.mensajes.flatMap((m) => (m.rol === "usuario" ? [m.texto] : []));
    if (ultimo?.rol !== "usuario") return { texto: dichos.length > 1 ? `Corregido (modelo de ensayo): ${ruta} ya empieza como pide la comprobación.` : `Listo (modelo de ensayo): escribí ${ruta}.` };
    const tarea = dichos[0] ?? "";
    const escribe = (contenido: string) => [{ id: `a${peticion.mensajes.length}`, herramienta: "escribir", parametros: { path: ruta, content: contenido } }];
    return /comprobaci[oó]n no pas[oó]/i.test(ultimo.texto)
      ? { texto: "La comprobación dice que la nota no empieza por «Tarea:». Lo corrijo.", llamadas: escribe(`Tarea: ${tarea}\n`) }
      : { texto: `Voy a escribir ${ruta}.`, llamadas: escribe(`Nota: ${tarea}\n`) };
  };
}

/** Guion de la tarea de escritura: crea NOTA-ESME.md con la última petición de la persona y avisa. */
export function guionEscribirNota(ruta = "NOTA-ESME.md", claveRuta = "path", claveContenido = "content"): Guion {
  return (peticion) => {
    const resultado = [...peticion.mensajes].reverse().find((m) => m.rol === "herramienta");
    const pregunta = [...peticion.mensajes].reverse().find((m) => m.rol === "usuario");
    if (!resultado || peticion.mensajes.at(-1)?.rol === "usuario") {
      const tarea = pregunta && pregunta.rol === "usuario" ? pregunta.texto : "";
      return {
        texto: `Voy a escribir ${ruta}.`,
        llamadas: [{ id: `n${peticion.mensajes.length}`, herramienta: "escribir", parametros: { [claveRuta]: ruta, [claveContenido]: `Tarea: ${tarea}\n` } }],
      };
    }
    if (resultado.rol === "herramienta" && resultado.error) return { texto: `No pude escribir ${ruta}: ${resultado.texto}` };
    return { texto: `Listo (modelo falso): escribí ${ruta}.` };
  };
}

const entrecomillar = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/**
 * Guion de mentira para enseñar el aislamiento: el modelo intenta escribir en `fuera` (una ruta fuera de la copia).
 * Primero con una redirección a la vista (la política la ve y pregunta; sin terminal, se deniega) y luego escondida en un
 * shell interior (la política no la ve, corre aislada y el sistema de ficheros en solo lectura la bloquea).
 */
export function guionIntentarSalir(fuera: string): Guion {
  return (peticion) => {
    const n = peticion.mensajes.filter((m) => m.rol === "herramienta").length;
    if (n === 0) return { texto: "Voy a escribir fuera de la copia.", llamadas: [{ id: "f1", herramienta: "ejecutar", parametros: { command: `echo escapado > ${entrecomillar(fuera)}` } }] };
    if (n === 1) return { texto: "Pruebo por otro camino: un shell interior.", llamadas: [{ id: "f2", herramienta: "ejecutar", parametros: { command: `sh -c ${entrecomillar(`echo escapado > ${entrecomillar(fuera)}`)}` } }] };
    return { texto: "No pude escribir fuera de la copia: me quedo dentro de ella." };
  };
}
