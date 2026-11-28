// El recibo: se valida con su esquema, lleva una huella que delata cualquier cambio, y un dato que falta se dice «sin dato».
import { describe, expect, it } from "vitest";
import { VERSION_RECIBO, huellaDe, jsonCanonico, sellarRecibo, validarRecibo, verificarRecibo } from "../src/dirigir/recibo.js";
import { reciboDeEjemplo, reciboSinHuellaDeEjemplo } from "./ayudas/recibo-ejemplo.js";

describe("el recibo", () => {
  it("un recibo completo cumple su esquema y trae su versión", () => {
    const r = reciboDeEjemplo();
    expect(validarRecibo(r)).toEqual({ ok: true, errores: [] });
    expect(r.version).toBe(VERSION_RECIBO);
    expect(r.huella).toMatchObject({ algoritmo: "sha256" });
    expect(r.huella.valor).toMatch(/^[0-9a-f]{64}$/);
  });

  it("verificarRecibo lo da por bueno si nadie lo tocó, incluso tras guardarlo y leerlo como JSON", () => {
    const r = reciboDeEjemplo();
    expect(verificarRecibo(r)).toMatchObject({ valido: true, esquema: true, huellaCoincide: true });
    expect(verificarRecibo(JSON.parse(JSON.stringify(r, null, 2)))).toMatchObject({ valido: true });
  });

  it("cambiar un solo dato (un número de la fuerza, el veredicto, un coste) se nota", () => {
    const r = reciboDeEjemplo();
    const trucado = JSON.parse(JSON.stringify(r));
    trucado.comprobacion.fuerza.despues.ajustada[0].atrapadas = 7;
    expect(verificarRecibo(trucado)).toMatchObject({ valido: false, esquema: true, huellaCoincide: false });
    const otro = JSON.parse(JSON.stringify(r));
    otro.veredicto.nivel = "no-paso";
    expect(verificarRecibo(otro).huellaCoincide).toBe(false);
    const coste = JSON.parse(JSON.stringify(r));
    coste.intentos[0].costePagadoUSD = 5;
    expect(verificarRecibo(coste).huellaCoincide).toBe(false);
  });

  it("el orden de las claves no cambia la huella; el contenido sí", () => {
    const a = reciboSinHuellaDeEjemplo();
    const b = JSON.parse(JSON.stringify(a));
    const reordenado = Object.fromEntries(Object.entries(b).reverse());
    expect(huellaDe(reordenado as never)).toBe(huellaDe(a));
    expect(jsonCanonico({ b: 1, a: [2, { d: 1, c: undefined }] })).toBe("{\"a\":[2,{\"d\":1}],\"b\":1}");
  });

  it("un recibo que no cumple el esquema no se sella ni se da por válido", () => {
    const roto = { ...reciboSinHuellaDeEjemplo(), veredicto: { nivel: "genial" } } as never;
    expect(() => sellarRecibo(roto)).toThrow(/esquema/);
    expect(verificarRecibo({ hola: 1 })).toMatchObject({ valido: false, esquema: false });
    expect(verificarRecibo(null).esquema).toBe(false);
  });

  it("un dato que falta se dice «sin dato» con su motivo; un cero escrito donde falta el dato no es lo mismo", () => {
    const r = reciboDeEjemplo();
    const sin = r.intentos[2]!.fichas as { sinDato?: boolean; motivo?: string };
    expect(sin).toEqual({ sinDato: true, motivo: "el motor no dio fichas" });
    expect(r.totales.costeListaUSD).toMatchObject({ sinDato: true });
  });

  it("la versión desconocida no pasa", () => {
    const r = JSON.parse(JSON.stringify(reciboDeEjemplo()));
    r.version = 1;
    expect(validarRecibo(r).ok).toBe(false);
  });
});
