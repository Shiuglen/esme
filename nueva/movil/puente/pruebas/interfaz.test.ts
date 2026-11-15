import { describe, expect, it } from "vitest";
import { ErrorInterfaz, interfacesLocales, resolverInterfaz } from "../src/interfaz.js";
import { Puente } from "../src/puente.js";
import { temporal } from "./ayudas/ayudas.js";

describe("elegir interfaz", () => {
  it("sin elegir, no escucha en ningún sitio (y dice cuáles hay)", () => {
    expect(() => resolverInterfaz(undefined)).toThrow(ErrorInterfaz);
    expect(() => resolverInterfaz(undefined)).toThrow(/--interfaz/);
  });
  it("0.0.0.0 y :: se rechazan salvo que se pida a propósito", () => {
    expect(() => resolverInterfaz("0.0.0.0")).toThrow(/todas las redes/);
    expect(() => resolverInterfaz("::")).toThrow(/todas las redes/);
    expect(resolverInterfaz("0.0.0.0", { permitirTodas: true })).toBe("0.0.0.0");
  });
  it("acepta el nombre o la dirección de una red de este ordenador, y nada más", () => {
    expect(resolverInterfaz("127.0.0.1")).toBe("127.0.0.1");
    expect(resolverInterfaz("localhost")).toBe("127.0.0.1");
    for (const i of interfacesLocales(true)) { expect(resolverInterfaz(i.nombre)).toBe(i.direccion); expect(resolverInterfaz(i.direccion)).toBe(i.direccion); }
    expect(() => resolverInterfaz("8.8.8.8")).toThrow(/no es una red de este ordenador/);
    expect(() => resolverInterfaz("eth99")).toThrow(ErrorInterfaz);
  });
  it("el puente se niega a escuchar en todas las redes aunque se lo pidan por la API", async () => {
    await expect(Puente.crear({ datos: temporal("esme-i-"), harnessDatos: temporal("esme-h0-"), host: "0.0.0.0" })).rejects.toThrow(/todas las redes/);
    await expect(Puente.crear({ datos: temporal("esme-i-"), harnessDatos: temporal("esme-h0-"), host: "::" })).rejects.toThrow(/todas las redes/);
  });
});
