// Un recibo de ejemplo completo para probar el esquema, la huella y la página. Los números son inventados A MANO para las pruebas:
// no se presentan nunca como resultados.
import { sellarRecibo, type ReciboDirigir, type ReciboSinHuella } from "../../src/dirigir/recibo.js";
import { REGLA_VEREDICTO } from "../../src/dirigir/veredicto.js";

const rotura = (n: number, antes: string, despues: string, archivo = "src/limites.ts") => ({ id: `${archivo}#op#h${n}#0`, archivo, linea: n, columna: 3, operador: "< por <=", antes, despues });

export function reciboSinHuellaDeEjemplo(extra: Partial<ReciboSinHuella> = {}): ReciboSinHuella {
  const viva = rotura(12, "  if (x < 10) return 1;", "  if (x <= 10) return 1;");
  const base: ReciboSinHuella = {
    version: 2,
    id: "dir-20261126-ab12cd",
    creado: "2026-11-26T20:00:00.000Z",
    objetivo: { texto: "Sube la fuerza de las pruebas de src/limites.ts", clase: "reforzar", carpeta: "/tmp/proyecto", archivos: ["src/limites.ts"], liston: 0.8, intentosMax: 3 },
    criterio: { liston: 0.8, condiciones: REGLA_VEREDICTO.condiciones.map((c) => ({ ...c })), niveles: REGLA_VEREDICTO.niveles.map((n) => ({ ...n })) },
    reparto: {
      elegida: "claude-code/haiku",
      motivo: "Haiku es el modelo pequeño de Claude: va por tu suscripción y no tiene el tope diario de los gratis.",
      descartadas: [{ id: "claude-code/sonnet", porque: "gasta más cuota; se sube solo si Haiku no llega" }, { id: "OpenRouter gratis (13 modelos)", ids: ["openrouter/a:free"], porque: "tope diario de peticiones" }],
      escalera: ["claude-code/haiku", "claude-code/sonnet"], subidas: [],
    },
    intentos: [
      { n: 1, tipo: "encargo", modelo: "claude-code/haiku", casa: "anthropic", llamadas: 6, fichas: { entrada: 1200, salida: 800, cacheLeida: 40000, cacheEscrita: 3000 }, costeLista: 0.0123, costePagadoUSD: 0, duracionMs: 41000, acabo: "ok", resumen: "Añadí pruebas de bordes." },
      { n: 2, tipo: "refuerzo", modelo: "claude-code/haiku", casa: "anthropic", llamadas: 4, fichas: { entrada: 900, salida: 500, cacheLeida: 30000, cacheEscrita: 0 }, costeLista: 0.0081, costePagadoUSD: 0, duracionMs: 25000, acabo: "rechazado", motivo: "tocó src/limites.ts, que no es una prueba" },
      { n: 3, tipo: "lector", modelo: "claude-code/sonnet", casa: "anthropic", llamadas: 1, fichas: { sinDato: true, motivo: "el motor no dio fichas" }, costeLista: { sinDato: true, motivo: "sin fichas no hay coste" }, costePagadoUSD: 0, duracionMs: 9000, acabo: "ok" },
    ],
    cambio: { archivos: [{ ruta: "pruebas/limites.test.ts", tipo: "modificado", esPrueba: true, anadidas: 12, quitadas: 0 }], anadidas: 12, quitadas: 0, huellaDiff: "a".repeat(64), rutaDiff: "cambio.diff" },
    comprobacion: {
      pruebas: { veredicto: "comprobado", resumen: "pasan las 1 comprobaciones", origenPlan: "auto", ordenes: [{ nombre: "test", orden: "npm run test", estado: "paso", paso: true, ms: 1200, codigo: 0 }], avisos: ["la tarea tocó archivos de prueba"], excluidas: [], arreglo: null },
      fuerza: {
        liston: 0.8, antesEs: "carpeta-original",
        antes: { archivos: [{ archivo: "src/limites.ts", estado: "medido", total: 9, atrapadas: 4, vivas: 5, sinJuzgar: 0, juzgadas: 9, porcentaje: 4 / 9, intervalo: { bajo: 0.189, alto: 0.733 }, candidatas: 9, limitadoPorTope: false }], veredicto: "no-llega" },
        despues: {
          bruta: [{ archivo: "src/limites.ts", estado: "medido", total: 9, atrapadas: 8, vivas: 1, sinJuzgar: 0, juzgadas: 9, porcentaje: 8 / 9, intervalo: { bajo: 0.565, alto: 0.98 }, candidatas: 9, limitadoPorTope: false }],
          ajustada: [{ archivo: "src/limites.ts", estado: "medido", total: 8, atrapadas: 8, vivas: 0, sinJuzgar: 0, juzgadas: 8, porcentaje: 1, intervalo: { bajo: 0.676, alto: 1 }, candidatas: 9, limitadoPorTope: false, equivalentes: 1 }],
          veredicto: { liston: 0.8, global: "llega-sin-margen", archivos: [{ archivo: "src/limites.ts", veredicto: "llega-sin-margen", porcentaje: 1, cotaBaja: 0.676 }] },
        },
        fueraDeMuestra: {
          descripcion: "Roturas reservadas de ejemplo.", semilla: 20261126, tope: 60, operadores: ["negar condición", "borrar llamada"],
          antes: { archivos: [{ archivo: "src/limites.ts", estado: "medido", total: 10, atrapadas: 5, vivas: 5, sinJuzgar: 0, juzgadas: 10, porcentaje: 0.5, intervalo: { bajo: 0.237, alto: 0.763 }, candidatas: 10, limitadoPorTope: false }], veredicto: "no-llega" },
          despues: { archivos: [{ archivo: "src/limites.ts", estado: "medido", total: 10, atrapadas: 9, vivas: 1, sinJuzgar: 0, juzgadas: 10, porcentaje: 0.9, intervalo: { bajo: 0.596, alto: 0.982 }, candidatas: 10, limitadoPorTope: false }], veredicto: { liston: 0.8, global: "llega-sin-margen", archivos: [{ archivo: "src/limites.ts", veredicto: "llega-sin-margen", porcentaje: 0.9, cotaBaja: 0.596 }] } },
          vivas: [{ rotura: rotura(20, "  if (x > 3) {", "  if (true) {") }],
        },
        vivas: [{ rotura: viva }],
        equivalentes: [{ rotura: rotura(30, "  return 1000;", "  return 1001;"), razonAutora: "el tope de 1000 a 1001 no cambia nada observable", lector: "de-acuerdo", razonLector: "nadie llega a ese valor", cuenta: true }],
        mediciones: [{ etiqueta: "antes", duracionMs: 4200, estrategia: "orden", orden: "npm run test", conjunto: "visible", aislamiento: { aislado: true, nombre: "bwrap", red: false, hogar: "vacio", entorno: "lista-blanca" }, roturasJuzgadas: 9, roturasSinJuzgar: 0, ejecuciones: { base: 4, mutantes: 9, confirmaciones: 4 }, baseApartadas: [], baseAvisos: [], carpetaIntacta: true, semilla: 20261126, tope: 60 }],
      },
      integridad: { carpetaIntacta: true, entradas: 120, huellaAntes: "b".repeat(64), huellaDespues: "b".repeat(64), cambios: [], toleradas: [], ajenas: [] },
      guardas: [{ intento: 2, ok: false, violaciones: [{ ruta: "src/limites.ts", tipo: "toca-codigo", detalle: "cambiaste src/limites.ts" }], restauradas: ["src/limites.ts"] }],
    },
    lector: {
      ejecutado: true, modelo: "claude-code/sonnet", casa: "anthropic", mismaCasa: true, vioElCodigo: true,
      rondas: [{ n: 1, modelo: "claude-code/sonnet", ok: true, ms: 9000, objeciones: 1 }],
      objeciones: [{ id: "O1", archivo: "pruebas/limites.test.ts", linea: 8, texto: "La prueba del borde superior compara con toBeTruthy.", ronda: 1, respuestaAutora: "Cambié a toBe(true).", estado: "contestada" }],
      intentosFallidos: [{ modelo: "openrouter/nvidia/x:free", porque: "no hay clave de OpenRouter en este equipo" }],
      nota: "Misma casa que el autor: no se pudo usar una IA de otra casa.",
    },
    permisos: { politica: 14, persona: 0, denegadas: 1 },
    totales: { costeListaUSD: { sinDato: true, motivo: "un intento no tiene coste a precio de lista" }, costePagadoUSD: 0, duracionMs: 75000, llamadas: 11, fichas: { sinDato: true, motivo: "un intento no dio fichas" } },
    veredicto: {
      nivel: "comprobado-con-fuerza", titulo: "Comprobado con fuerza", margen: "sin-margen",
      razones: [
        { criterio: "a", cumple: true, texto: "Las pruebas pasan." }, { criterio: "b", cumple: true, texto: "La fuerza llega al listón." },
        { criterio: "c", cumple: true, texto: "Sin objeciones sin contestar." }, { criterio: "d", cumple: true, texto: "Nada fuera de la copia cambió." },
      ],
    },
    decisiones: [
      { id: "aplicar", etiqueta: "Aplicar el cambio", disponible: true, dato: "Pasa las pruebas y llega al listón", orden: "esme-dirigir aplicar dir-20261126-ab12cd" },
      { id: "descartar", etiqueta: "Descartarlo", disponible: true, dato: "Borra la copia; tu carpeta no se toca", orden: "esme-dirigir descartar dir-20261126-ab12cd" },
      { id: "reforzar", etiqueta: "Reforzar más", disponible: true, dato: "Queda 1 rotura viva", orden: "esme-dirigir reforzar dir-20261126-ab12cd" },
      { id: "otra", etiqueta: "Que lo intente otra IA", disponible: true, dato: "Sigue Sonnet", orden: "esme-dirigir otra dir-20261126-ab12cd" },
    ],
    rastro: { sesion: "s-1", copia: "/tmp/copia", datos: "/tmp/datos", salida: "/tmp/salida", versionRecibo: 2, motor: "esme-harness 0.0.1", plataforma: "linux", tablaPrecios: { fecha: "2026-11-26", fuente: "tabla de pruebas", contraste: "sin-comprobar", nota: "sin contrastar" } },
    resumenEnLlano: ["Pediste una cosa y se hizo en una copia aparte."],
  };
  return { ...base, ...extra };
}

export const reciboDeEjemplo = (extra: Partial<ReciboSinHuella> = {}): ReciboDirigir => sellarRecibo(reciboSinHuellaDeEjemplo(extra));
