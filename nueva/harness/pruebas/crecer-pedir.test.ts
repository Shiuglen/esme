// `crecer.pedir` y la Tienda de mentira detrás del protocolo (lo que usa la cara «esme-0»).
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CODIGOS } from "../src/protocolo/index.js";
import { InstaladorDeMentira, crearCatalogoFalso, filasDeMentira } from "../src/falsos/tienda-falsa.js";
import { crearProyectoLineas } from "../src/falsos/crece-falso.js";
import { crecerDeMentira } from "../src/servidor/crecer-de-mentira.js";
import { Catalogo, Tienda } from "../src/tienda/index.js";
import { itBwrap } from "./ayudas/aislamiento.js";
import { esperar, levantar } from "./ayudas/servidor.js";
import { foto, temporal } from "./ayudas/temporales.js";
import type { EventoProtocolo } from "../src/protocolo/esquemas.js";

describe("crecer.pedir por el protocolo", () => {
  it("sin «crece sola» configurada: error con su código y el servidor sigue vivo", async () => {
    const s = await levantar({ guiones: {} });
    const c = await s.conectar();
    const carpeta = await temporal("esme-cp-");
    await expect(c.llamar("crecer.pedir", { carpeta, peticion: "algo" })).rejects.toMatchObject({ codigo: CODIGOS.crecerNoDisponible });
    expect((await c.llamar("servidor.info", {})).capacidades).toContain("crecer");
  });

  itBwrap("con las piezas de mentira: busca, crea, prueba con la tarea real, se queda y los eventos llegan numerados; una segunda a la vez se rechaza", async () => {
    const trabajo = await temporal("esme-cp-");
    const crece = crecerDeMentira(path.join(trabajo, "datos-crece"));
    const carpeta = crearProyectoLineas(path.join(trabajo, "lineas"));
    const s = await levantar({ guiones: {}, config: { crecerSola: crece.crecerSola } });
    const c = await s.conectar();
    try {
      await c.suscribirTodas();
      const vistos: EventoProtocolo[] = [];
      const parar = (async () => { for await (const { sesion, evento } of c.eventos()) { if (sesion === "crecer") vistos.push(evento); } })();
      void parar.catch(() => undefined);
      const peticion = "cuenta las líneas de los ficheros de datos/ por extensión y escribe informe.md con una tabla ordenada de mayor a menor";
      expect(await c.llamar("crecer.pedir", { carpeta, peticion, licencia: "MIT" })).toEqual({ ok: true, sesion: "crecer" });
      await expect(c.llamar("crecer.pedir", { carpeta, peticion })).rejects.toMatchObject({ codigo: CODIGOS.crecerOcupado });
      await esperar(() => vistos.some((e) => e.tipo === "crecer.guardado" || e.tipo === "crecer.descartado"), 120_000, "el final de crecer");
      const tipos = vistos.map((e) => e.tipo);
      expect(tipos[0]).toBe("crecer.buscando");
      expect(tipos).toContain("crecer.recibo");
      expect(tipos).toContain("crecer.guardado");
      expect(await foto(carpeta).then((f) => Object.keys(f).some((k) => k.includes("informe.md")))).toBe(false); // la carpeta real no se tocó
    } finally { crece.cerrar(); }
  }, 180_000);
});

describe("Tienda de mentira: Obtener sin internet con el flujo real", () => {
  itBwrap("cualquier paquete npm del catálogo se instala con permisos, prueba en la caja y hash, y se deshace byte a byte", async () => {
    const trabajo = await temporal("esme-tm-");
    crearCatalogoFalso(path.join(trabajo, "c.db"), filasDeMentira());
    const catalogo = new Catalogo(path.join(trabajo, "c.db"));
    const raiz = path.join(trabajo, "raiz");
    const tienda = new Tienda({ raiz, catalogo, instalador: new InstaladorDeMentira(path.join(trabajo, "paq")) });
    const s = await levantar({ guiones: {}, config: { tienda } });
    const c = await s.conectar();
    try {
      const antes = await foto(raiz).catch(() => ({}));
      expect((await c.llamar("tienda.instalar", { id: "falso:segundo" })).estado).toBe("pide-permiso");
      const f = await c.llamar("tienda.ficha", { id: "falso:segundo" });
      const r = await c.llamar("tienda.instalar", { id: "falso:segundo", concedido: f.manifiesto.permisos.filter((p) => p.obligatorio).map((p) => p.clave) });
      expect(r.estado).toBe("instalado");
      expect((await c.llamar("tienda.instalado", {})).instalados[0]).toMatchObject({ id: "falso:segundo", estadoHash: "ok" });
      expect((await c.llamar("tienda.desinstalar", { id: "falso:segundo" })).estado).toBe("desinstalado");
      expect(await foto(raiz).catch(() => ({}))).toEqual(antes);
    } finally { catalogo.cerrar(); }
  }, 120_000);
});

describe("arrancar dos veces con los mismos datos", () => {
  it("el catálogo de ensayo de «crecer» no impide el segundo arranque (la app se cierra y se vuelve a abrir)", async () => {
    const datos = path.join(await temporal("esme-dos-veces-"), "datos");
    crecerDeMentira(datos).cerrar();
    expect(() => crecerDeMentira(datos).cerrar()).not.toThrow();
  });
});
