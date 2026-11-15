// Graba una muestra real para ver la app en el navegador (y para las capturas): tareas del modelo falso de VERDAD, con el harness
// de verdad. Solo corre con ESME_GRABAR=1; escribe `src/datos/muestra.json`. Los modelos son de mentira, los eventos no.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { EventoMovil, ResumenTarea } from "../../puente/src/cliente-movil.js";
import { esperar, harnessFalso, proyecto, telefono } from "./ayudas-app.js";

const DESTINO = path.resolve(import.meta.dirname, "..", "src", "datos", "muestra.json");

describe.runIf(process.env.ESME_GRABAR === "1")("grabar la muestra", () => {
  it("graba cinco tareas: comprobada, que no pasó, sin comprobar, esperando permiso y en marcha", async () => {
    const harness = await harnessFalso({ verificar: true, plazoAprobacionS: 3600 });
    const ok = proyecto("esme-ok-", "test -f NOTA-ESME.md\n");
    const mal = proyecto("esme-mal-", "test -f NO-EXISTE.md\n");
    const sin = proyecto("esme-sin-");
    const { cliente } = await telefono(harness, [ok, mal, sin]);
    const eventos = new Map<string, EventoMovil[]>();
    cliente.alEvento((e) => { const l = eventos.get(e.sesion) ?? []; l.push(e); eventos.set(e.sesion, l); });

    const lanzar = async (carpeta: string, tarea: string, modelo: string) => {
      const r = await cliente.crearSesion({ carpeta, tarea, modelo });
      await cliente.suscribir(r.sesion, 0);
      return r.sesion;
    };
    const hay = (id: string, f: (e: EventoMovil["evento"]) => boolean) => () => (eventos.get(id) ?? []).some((x) => f(x.evento));
    const termina = (e: EventoMovil["evento"]) => e.tipo === "tarea.estado" && e.estado === "terminada";

    const a = await lanzar(ok, "Anota en NOTA-ESME.md lo que se hizo hoy en la web", "falso:nota");
    await esperar(hay(a, (e) => e.tipo === "verificacion.recibo"), 60_000, "la comprobación de A");
    const b = await lanzar(mal, "Apunta los pedidos de hoy en una nota", "falso:nota");
    await esperar(hay(b, (e) => e.tipo === "verificacion.recibo"), 60_000, "la comprobación de B");
    const c = await lanzar(sin, "Escribe una nota con los pendientes de la semana", "falso:nota");
    await esperar(hay(c, termina), 60_000, "que termine C");
    const d = await lanzar(sin, "Prueba un script que escribe fuera de la copia", "falso:fuera");
    await esperar(hay(d, (e) => e.tipo === "aprobacion-pedida"), 60_000, "la aprobación de D");
    const e = await lanzar(sin, "Prepara el informe largo del trimestre", "falso:lento");
    await esperar(hay(e, (x) => x.tipo === "herramienta.llamada"), 60_000, "el paso en marcha de E");
    await esperar(hay(a, termina), 60_000, "que termine A");
    await esperar(hay(b, termina), 60_000, "que termine B");
    await new Promise((r) => setTimeout(r, 400));

    const { sesiones } = await cliente.lista();
    const filas = new Map<string, ResumenTarea>(sesiones.map((s) => [s.id, s]));
    const tareas = [] as unknown[];
    const meta: [string, string, number][] = [[a, "comprobada", 12 * 60_000], [b, "no-paso", 70 * 60_000], [c, "sin-comprobar", 3 * 3600_000], [d, "esperando", 2 * 60_000], [e, "en-marcha", 40_000]];
    for (const [id, etiqueta, haceMs] of meta) {
      const fila = filas.get(id)!;
      const conCopia = fila.copiaPendiente;
      const dif = conCopia ? await cliente.diferencia(id, 60_000) : undefined;
      const av = conCopia ? await cliente.avisos(id) : undefined;
      tareas.push({ id, etiqueta, haceMs, resumen: fila, eventos: eventos.get(id) ?? [], ...(dif ? { diferencia: dif } : {}), ...(av ? { avisos: av.avisos } : {}) });
    }
    const crudo = JSON.stringify({ grabadoEn: Date.now(), tareas }, null, 1);
    const limpio = crudo
      .replaceAll(ok, "/home/ana/proyectos/mi-web").replaceAll(mal, "/home/ana/proyectos/tienda").replaceAll(sin, "/home/ana/proyectos/notas")
      .replace(/ESME-LENTO-\d+/g, "informe-trimestre").replace(/\/(?:var\/)?tmp\/esme-FUERA-DE-LA-COPIA-\d+\.txt/g, "/home/ana/fuera-de-la-copia.txt");
    expect(limpio).not.toMatch(/ficha|esme-h-|"secreta"/i);
    writeFileSync(DESTINO, limpio);
    console.log(`muestra: ${tareas.length} tareas, ${limpio.length} bytes; /tmp restante: ${(limpio.match(/\/tmp\/[^"\\ ]*/g) ?? []).slice(0, 5).join(" ")}`);
  });
});
