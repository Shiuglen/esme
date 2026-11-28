// Del registro de eventos de una tarea a lo que lleva el recibo: los turnos con su modelo, llamadas, fichas, coste y duración;
// los permisos; y cuándo el servidor terminó de verdad (trabajo, comprobación y arreglos).
import { describe, expect, it } from "vitest";
import { SeguidorDeTarea, analizarEpisodio, type RegistroEvento } from "../src/dirigir/registro.js";

let seq = 0;
const ev = (e: Record<string, unknown>, en: number): RegistroEvento => ({ seq: ++seq, evento: { sesion: "s1", en, n: seq, turno: 1, ...e } as never });
const uso = (entrada: number, salida: number, cacheLeida = 0, cacheEscrita = 0) => ({ entrada, salida, cacheLeida, cacheEscrita });
const turno = (en: number, modelo: string, u = uso(100, 20), llamadas = 2, texto = "listo", resultado = "completado") => [
  ev({ tipo: "tarea.estado", estado: "en-marcha", modelo }, en),
  ev({ tipo: "turno.inicio", tarea: "t", modelo: "el de tu plan" }, en + 1),
  ev({ tipo: "permiso.decision", idLlamada: "a", herramienta: "escribir", decision: { accion: "permitir", perfil: "escritura-en-copia", motivo: "" }, resueltoPor: "politica" }, en + 2),
  ev({ tipo: "permiso.decision", idLlamada: "b", herramienta: "ejecutar", decision: { accion: "denegar", perfil: "completo", motivo: "" }, resueltoPor: "persona" }, en + 3),
  ev({ tipo: "coste.turno", coste: { moneda: "USD", total: 0 }, uso: u, llamadasAlModelo: llamadas }, en + 4),
  ev({ tipo: "recibo", recibo: { tarea: "t", resultado, textoFinal: texto, herramientasUsadas: ["escribir"], denegaciones: 1, llamadasAlModelo: llamadas, coste: { moneda: "USD", total: 0 }, uso: u } }, en + 1000),
  ev({ tipo: "tarea.estado", estado: "terminada" }, en + 1001),
];
const recibo = (veredicto: string, en: number) => ev({ tipo: "verificacion.recibo", recibo: { veredicto, resumen: "r", comprobaciones: [], avisos: [], ignoradas: [], dependencias: { montadas: [], omitidas: [] }, origenPlan: "auto", en } }, en);

describe("analizarEpisodio", () => {
  it("un turno: modelo del estado, llamadas, fichas, duración y permisos", () => {
    const r = analizarEpisodio([...turno(1000, "claude-code/haiku", uso(100, 20, 5000, 300), 3), recibo("comprobado", 3000)], "encargo");
    expect(r.turnos).toHaveLength(1);
    expect(r.turnos[0]).toMatchObject({ rol: "encargo", modelo: "claude-code/haiku", llamadas: 3, ms: 999, resultado: "completado", textoFinal: "listo" });
    expect(r.turnos[0]!.uso).toEqual(uso(100, 20, 5000, 300));
    expect(r.permisos).toEqual({ politica: 1, persona: 1, denegadas: 1 });
    expect(r.verificaciones.map((v) => v.recibo.veredicto)).toEqual(["comprobado"]);
  });

  it("los turnos que siguen a un intento de arreglo se cuentan como «arreglo»", () => {
    const r = analizarEpisodio([
      ...turno(1000, "m"), recibo("no-paso", 2500),
      ev({ tipo: "arreglo.intento", intento: 1, de: 2, fallan: ["test"], modelo: "m" }, 2600),
      ...turno(3000, "m", uso(50, 10)), recibo("comprobado", 5000),
      ev({ tipo: "arreglo.fin", resultado: "comprobado", intentos: 1, motivo: "ok" }, 5001),
    ], "encargo");
    expect(r.turnos.map((t) => t.rol)).toEqual(["encargo", "arreglo"]);
    expect(r.arregloFin).toMatchObject({ resultado: "comprobado", intentos: 1 });
    expect(r.permisos).toEqual({ politica: 2, persona: 2, denegadas: 2 });
  });

  it("el rol del primer turno lo da quien llama (refuerzo, respuesta al lector…)", () => {
    expect(analizarEpisodio(turno(0, "m"), "refuerzo").turnos[0]!.rol).toBe("refuerzo");
  });

  it("un turno que acabó en error lo dice con su motivo", () => {
    const e = turno(0, "m", uso(0, 0), 0, "", "error");
    const r = analizarEpisodio(e, "encargo");
    expect(r.turnos[0]).toMatchObject({ resultado: "error" });
  });

  it("si el motor no dio fichas (todo cero con llamadas), no se inventa: lo dice", () => {
    const r = analizarEpisodio(turno(0, "m", uso(0, 0), 2), "encargo");
    expect(r.turnos[0]!.fichasSinDato).toBe(true);
  });
});

describe("SeguidorDeTarea: cuándo ha terminado todo", () => {
  const sigue = (arreglos: number, verificar = true) => new SeguidorDeTarea({ arreglos, verificar });
  const alimentar = (s: SeguidorDeTarea, es: RegistroEvento[]) => { let fin; for (const e of es) { fin = s.ver(e.evento); if (fin) break; } return fin; };

  it("pasa a la primera: acaba en el recibo que pasa", () => {
    const s = sigue(2);
    expect(alimentar(s, [...turno(0, "m"), recibo("comprobado", 10)])).toMatchObject({ motivo: "comprobado" });
  });
  it("no pasa y no hay arreglos: acaba en el recibo", () => {
    expect(alimentar(sigue(0), [...turno(0, "m"), recibo("no-paso", 10)])).toMatchObject({ motivo: "no-paso" });
  });
  it("no pasa y hay arreglos: sigue esperando el intento, no acaba", () => {
    expect(alimentar(sigue(2), [...turno(0, "m"), recibo("no-paso", 10)])).toBeUndefined();
  });
  it("tras arreglar y pasar, espera el «arreglo.fin» y acaba ahí", () => {
    const s = sigue(2);
    const mid = alimentar(s, [...turno(0, "m"), recibo("no-paso", 10), ev({ tipo: "arreglo.intento", intento: 1, de: 2, fallan: [], modelo: "m" }, 11), ...turno(20, "m"), recibo("comprobado", 30)]);
    expect(mid).toBeUndefined();
    expect(s.ver(ev({ tipo: "arreglo.fin", resultado: "comprobado", intentos: 1, motivo: "ok" }, 31).evento)).toMatchObject({ motivo: "comprobado" });
  });
  it("atascado: el «arreglo.fin» manda aunque el último recibo fuera «no pasó»", () => {
    const s = sigue(2);
    alimentar(s, [...turno(0, "m"), recibo("no-paso", 10), ev({ tipo: "arreglo.intento", intento: 1, de: 2, fallan: [], modelo: "m" }, 11), ...turno(20, "m"), recibo("no-paso", 30)]);
    expect(s.ver(ev({ tipo: "arreglo.fin", resultado: "atascado", intentos: 1, motivo: "igual" }, 31).evento)).toMatchObject({ motivo: "atascado" });
  });
  it("un turno que falla (error, cancelada, cortada) acaba sin esperar comprobación", () => {
    expect(alimentar(sigue(2), [ev({ tipo: "tarea.estado", estado: "error", motivo: "sin cuota" }, 5)])).toMatchObject({ motivo: "error", detalle: "sin cuota" });
    expect(alimentar(sigue(2), [ev({ tipo: "tarea.estado", estado: "cancelada" }, 5)])).toMatchObject({ motivo: "cancelada" });
  });
  it("sin verificar, acaba al terminar el turno", () => {
    expect(alimentar(sigue(0, false), turno(0, "m"))).toMatchObject({ motivo: "terminada-sin-comprobar" });
  });
  it("sin comprobar (no hay órdenes de prueba): acaba en el recibo", () => {
    expect(alimentar(sigue(2), [...turno(0, "m"), recibo("sin-comprobar", 10)])).toMatchObject({ motivo: "sin-comprobar" });
  });
});
