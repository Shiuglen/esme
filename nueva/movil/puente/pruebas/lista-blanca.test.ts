import { describe, expect, it } from "vitest";
import { CODIGOS_MOVIL, ErrorMovil, METODOS_PERMITIDOS, esMetodoPermitido, leerPeticion, revisarPeticion } from "../src/lista-blanca.js";

const permitida = (c: string) => (c === "/ok" || c.startsWith("/ok/") ? c : undefined);
const peticion = (method: string, params?: Record<string, unknown>) => leerPeticion({ jsonrpc: "2.0", id: 1, method, ...(params ? { params } : {}) });

describe("lista blanca de métodos", () => {
  it("son exactamente los diez de lo que puede hacer un teléfono, y nada más", () => {
    expect([...METODOS_PERMITIDOS].sort()).toEqual(["aprobacion.responder", "copia.aplicar", "copia.avisos", "copia.descartar", "copia.diferencia", "eventos.cancelar", "eventos.suscribir", "sesion.crear", "sesion.lista", "sesion.leer"].sort());
  });
  it("lo demás del protocolo del harness se rechaza", () => {
    for (const m of ["inicializar", "servidor.info", "sesion.seguir", "sesion.volver", "sesion.cancelar", "sesion.dirigir", "sesion.cola", "sesion.cola.quitar", "sesion.bifurcar", "sesion.futuros", "sesion.compactar", "sesion.configurar", "modelo.listar", "verificar.ejecutar", "tienda.buscar", "constructor", "__proto__", "toString", "hasOwnProperty", "Sesion.lista", " sesion.lista", "sesion.lista\n", ""]) {
      expect(esMetodoPermitido(m), m).toBe(false);
      expect(() => revisarPeticion(peticion(m), permitida), m).toThrowError(expect.objectContaining({ codigo: CODIGOS_MOVIL.metodoNoPermitido }));
    }
  });
  it("forma de la petición: nada de lotes, ids raros ni datos que no sean un objeto", () => {
    expect(() => leerPeticion([{ jsonrpc: "2.0", id: 1, method: "sesion.lista" }])).toThrow(ErrorMovil);
    expect(() => leerPeticion({ jsonrpc: "2.0", method: "sesion.lista" })).toThrow(ErrorMovil);
    expect(() => leerPeticion({ jsonrpc: "2.0", id: {}, method: "sesion.lista" })).toThrow(ErrorMovil);
    expect(() => leerPeticion({ jsonrpc: "1.0", id: 1, method: "sesion.lista" })).toThrow(ErrorMovil);
    expect(() => leerPeticion({ jsonrpc: "2.0", id: 1, method: "sesion.lista", params: [1] })).toThrow(ErrorMovil);
    expect(() => leerPeticion(null)).toThrow(ErrorMovil);
    expect(leerPeticion({ jsonrpc: "2.0", id: "a", method: "sesion.lista" }).id).toBe("a");
  });
  it("sesion.crear: solo en carpetas permitidas (y se reenvía la ruta ya resuelta); sin modo «completo» ni red", () => {
    expect(revisarPeticion(peticion("sesion.crear", { carpeta: "/ok/a", tarea: "x" }), (c) => `${c}-real`)).toEqual({ carpeta: "/ok/a-real", tarea: "x" });
    expect(() => revisarPeticion(peticion("sesion.crear", { carpeta: "/otra", tarea: "x" }), permitida)).toThrowError(expect.objectContaining({ codigo: CODIGOS_MOVIL.carpetaNoPermitida }));
    expect(() => revisarPeticion(peticion("sesion.crear", { tarea: "x" }), permitida)).toThrowError(expect.objectContaining({ codigo: CODIGOS_MOVIL.parametros }));
    expect(() => revisarPeticion(peticion("sesion.crear", { carpeta: 5, tarea: "x" }), permitida)).toThrow(ErrorMovil);
    expect(() => revisarPeticion(peticion("sesion.crear", { carpeta: "/ok/a", tarea: "x", modo: "completo" }), permitida)).toThrowError(expect.objectContaining({ codigo: CODIGOS_MOVIL.parametros }));
    expect(() => revisarPeticion(peticion("sesion.crear", { carpeta: "/ok/a", tarea: "x", red: true }), permitida)).toThrowError(expect.objectContaining({ codigo: CODIGOS_MOVIL.parametros }));
    expect(revisarPeticion(peticion("sesion.crear", { carpeta: "/ok", tarea: "x", modo: "preguntar-siempre", red: false }), permitida)).toMatchObject({ carpeta: "/ok" });
  });
  it("aprobacion.responder: solo «permitir una vez» o «denegar»", () => {
    for (const r of ["permitir-una-vez", "denegar"]) expect(revisarPeticion(peticion("aprobacion.responder", { sesion: "a", id: "b", respuesta: r }), permitida)).toMatchObject({ respuesta: r });
    for (const r of ["permitir-prefijo", "permitir", "siempre", "", undefined, 3]) expect(() => revisarPeticion(peticion("aprobacion.responder", { sesion: "a", id: "b", respuesta: r }), permitida)).toThrow(ErrorMovil);
  });
});
