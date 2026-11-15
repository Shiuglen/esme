// La Tienda detrás del protocolo: sin Tienda configurada, los métodos lo dicen con su código; con ella, el cliente tipado la usa de punta a punta.
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CODIGOS } from "../src/protocolo/index.js";
import { Catalogo, InstaladorLocal, Tienda } from "../src/tienda/index.js";
import { crearCatalogoFalso, crearPaqueteFalso, filasDeMentira } from "../src/falsos/tienda-falsa.js";
import { itBwrap } from "./ayudas/aislamiento.js";
import { levantar } from "./ayudas/servidor.js";
import { foto, temporal } from "./ayudas/temporales.js";

describe("tienda.* por el protocolo", () => {
  it("sin Tienda configurada: error con su código, y el servidor sigue vivo", async () => {
    const s = await levantar({ guiones: {} });
    const c = await s.conectar();
    await expect(c.llamar("tienda.buscar", { consulta: "x" })).rejects.toMatchObject({ codigo: CODIGOS.tiendaNoDisponible });
    await expect(c.llamar("tienda.instalado", {})).rejects.toMatchObject({ codigo: CODIGOS.tiendaNoDisponible });
    expect((await c.llamar("servidor.info", {})).capacidades).toContain("tienda");
  });

  itBwrap("con Tienda: buscar, ficha, probar, pedir permiso, instalar, ver lo instalado y deshacer; los params mal formados se rechazan", async () => {
    const trabajo = await temporal("esme-tienda-srv-");
    crearCatalogoFalso(path.join(trabajo, "c.db"), filasDeMentira());
    const catalogo = new Catalogo(path.join(trabajo, "c.db"));
    const raiz = path.join(trabajo, "raiz");
    const tienda = new Tienda({ raiz, catalogo, instalador: new InstaladorLocal({ "@falso/ok": crearPaqueteFalso(path.join(trabajo, "paq")) }) });
    const s = await levantar({ guiones: {}, config: { tienda } });
    const c = await s.conectar();
    try {
      expect((await c.llamar("tienda.buscar", { consulta: "hora", tipo: "servidor" })).resultados[0]).toMatchObject({ id: "falso:ok", instalable: true });
      const f = await c.llamar("tienda.ficha", { id: "falso:ok" });
      expect(f.manifiesto.permisos.map((p) => p.clave)).toContain("procesos");
      expect(f.instalado).toBe(false);
      await expect(c.llamar("tienda.ficha", { id: "no:existe" })).rejects.toMatchObject({ codigo: CODIGOS.cosaDesconocida });
      await expect(c.llamar("tienda.buscar", { consulta: "" })).rejects.toMatchObject({ codigo: CODIGOS.parametrosInvalidos });
      await expect(c.llamar("tienda.instalar", { id: "falso:ok", extra: 1 } as never)).rejects.toMatchObject({ codigo: CODIGOS.parametrosInvalidos });
      const antes = await foto(raiz).catch(() => ({}));
      const pide = await c.llamar("tienda.instalar", { id: "falso:ok" });
      expect(pide).toMatchObject({ estado: "pide-permiso", faltan: expect.arrayContaining(["procesos"]) });
      expect(pide.eventos[0]!.tipo).toBe("instalacion-pedida");
      expect(await foto(raiz).catch(() => ({}))).toEqual(antes);
      const r = await c.llamar("tienda.instalar", { id: "falso:ok", concedido: ["procesos", "ficheros", "red-instalacion"] });
      expect(r.estado).toBe("instalado");
      expect(r.eventos.map((e) => e.tipo)).toEqual(["instalacion-pedida", "instalacion-probada", "instalacion-hecha"]);
      expect((await c.llamar("tienda.instalado", {})).instalados[0]).toMatchObject({ id: "falso:ok", estadoHash: "ok", directa: true });
      expect((await c.llamar("tienda.desinstalar", { id: "falso:ok" })).estado).toBe("desinstalado");
      expect((await c.llamar("tienda.desinstalar", { id: "falso:ok" })).estado).toBe("no-instalado");
      expect(await foto(raiz).catch(() => ({}))).toEqual(antes);
    } finally { catalogo.cerrar(); }
  });
});
