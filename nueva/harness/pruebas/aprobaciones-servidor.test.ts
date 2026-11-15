// Las aprobaciones de una sesión contestadas por clientes remotos: la lógica sola, sin red. Aquí se prueba lo que en la red depende del
// orden de llegada: dos respuestas en el MISMO instante, el plazo, la cancelación.
import { describe, expect, it } from "vitest";
import type { PeticionAprobacion } from "../src/contratos/index.js";
import { Aprobaciones } from "../src/servidor/aprobaciones.js";

const peticion = (id: string, con: PeticionAprobacion["respuestasPosibles"] = ["permitir-una-vez", "denegar"]): PeticionAprobacion =>
  ({ id, idLlamada: "c", herramienta: "ejecutar", parametros: {}, motivo: "m", perfil: "completo", red: false, respuestasPosibles: con, vence: Date.now() + 1000 });

describe("Aprobaciones", () => {
  it("dos respuestas en el mismo instante: gana la primera y la segunda es «ya contestada»", async () => {
    const a = new Aprobaciones();
    a.ofrecer("x", ["permitir-una-vez", "denegar"]);
    const espera = a.pedir(peticion("x"), new AbortController().signal);
    expect(a.responder("x", "permitir-una-vez")).toBe("ok");
    expect(a.responder("x", "denegar")).toBe("ya-contestada"); // sin esperar a ningún turno del bucle de eventos
    expect(await espera).toEqual({ respuesta: "permitir-una-vez" }); // y es la primera la que llega al bucle
  });

  it("un id inventado es «desconocida»; una respuesta no ofrecida es «no-ofrecida» y NO consume la aprobación", async () => {
    const a = new Aprobaciones();
    a.ofrecer("x", ["permitir-una-vez", "denegar"]);
    const espera = a.pedir(peticion("x"), new AbortController().signal);
    expect(a.responder("y", "denegar")).toBe("desconocida");
    expect(a.responder("x", "permitir-prefijo")).toBe("no-ofrecida");
    expect(a.abiertas).toBe(1);
    expect(a.responder("x", "denegar")).toBe("ok");
    expect(await espera).toEqual({ respuesta: "denegar" });
    expect(a.tiene("x")).toBe(true); // se recuerda que existió (para decir «ya contestada», no «desconocida»)
  });

  it("una respuesta que llega ANTES de que el bucle espere (entre emitir el evento y pedir) no se pierde", async () => {
    const a = new Aprobaciones();
    a.ofrecer("x", ["permitir-una-vez", "denegar"]);
    expect(a.responder("x", "permitir-una-vez")).toBe("ok");
    expect(await a.pedir(peticion("x"), new AbortController().signal)).toEqual({ respuesta: "permitir-una-vez" }); // el bucle la recoge después
  });

  it("si el bucle se rinde (plazo o cancelación) se deniega y una respuesta tardía es «ya contestada»", async () => {
    const a = new Aprobaciones();
    a.ofrecer("x", ["permitir-una-vez", "denegar"]);
    const ctrl = new AbortController();
    const espera = a.pedir(peticion("x"), ctrl.signal);
    ctrl.abort();
    expect((await espera).respuesta).toBe("denegar");
    expect(a.responder("x", "permitir-una-vez")).toBe("ya-contestada");
    // Con la señal ya abortada de entrada, también.
    a.ofrecer("z", ["denegar"]);
    expect((await a.pedir(peticion("z", ["denegar"]), ctrl.signal)).respuesta).toBe("denegar");
  });

  it("sin haberla ofrecido, pedir deniega (falla cerrado); al acabar el turno todo lo abierto se deniega", async () => {
    const a = new Aprobaciones();
    expect((await a.pedir(peticion("nadie"), new AbortController().signal)).respuesta).toBe("denegar");
    a.ofrecer("p", ["permitir-una-vez", "denegar"]);
    a.ofrecer("q", ["permitir-una-vez", "denegar"]);
    const e1 = a.pedir(peticion("p"), new AbortController().signal);
    const e2 = a.pedir(peticion("q"), new AbortController().signal);
    a.denegarTodas("fin del turno");
    expect(await e1).toMatchObject({ respuesta: "denegar", razon: "fin del turno" });
    expect(await e2).toMatchObject({ respuesta: "denegar" });
    expect(a.abiertas).toBe(0);
    expect(a.responder("p", "permitir-una-vez")).toBe("ya-contestada");
  });
});
