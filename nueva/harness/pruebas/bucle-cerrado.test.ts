// El bucle cerrado: cuando la comprobación falla, Esme se lo devuelve sola a la IA (con el fallo delante) hasta que pasa,
// se acaban los intentos o deja de avanzar. La persona solo ve el final: «comprobado al intento N» o «se atascó, por esto».
// Todo con el modelo falso y carpetas temporales.
import { describe, expect } from "vitest";
import type { Guion } from "../src/falsos/index.js";
import { fabricaFalsa } from "../src/servidor/index.js";
import { itBwrap } from "./ayudas/aislamiento.js";
import { leerLog, levantar } from "./ayudas/servidor.js";
import { repoTemporal } from "./ayudas/temporales.js";

const comprobacion = (js: string) => JSON.stringify({ name: "p", scripts: { test: `node -e "${js}"` } });
/** Pasa solo si existe b.txt; si no, lo dice por la salida de error. */
const HACE_FALTA_B = comprobacion("if(!require('fs').existsSync('b.txt')){console.error('falta b.txt');process.exit(3)}");
/** No pasa nunca, y cada vez falla distinto (cuenta los ficheros que hay). */
const NUNCA_PASA = comprobacion("console.error('hay '+require('fs').readdirSync('.').length+' ficheros');process.exit(3)");

const ultimoUsuario = (p: Parameters<Guion>[0]) => { const m = p.mensajes.at(-1); return m?.rol === "usuario" ? (m as { texto: string }).texto : undefined; };
const escribir = (p: Parameters<Guion>[0], fichero: string, texto = "hola\n") => ({ texto: `Escribo ${fichero}.`, llamadas: [{ id: `w${p.mensajes.length}`, herramienta: "escribir", parametros: { path: fichero, content: texto } }] });
const ES_ARREGLO = /comprobaci[oó]n no pas[oó]/i;

/** Hace a.txt; cuando le devuelven el fallo, hace b.txt. */
const aprende: Guion = (p) => { const u = ultimoUsuario(p); return u === undefined ? { texto: "Listo." } : escribir(p, ES_ARREGLO.test(u) ? "b.txt" : "a.txt"); };
/** Siempre hace lo mismo: no aprende del fallo. */
const terco: Guion = (p) => (ultimoUsuario(p) === undefined ? { texto: "Listo." } : escribir(p, "a.txt"));
/** Cada vez escribe un fichero nuevo (el fallo cambia, pero nunca pasa). */
const inquieto: Guion = (p) => (ultimoUsuario(p) === undefined ? { texto: "Listo." } : escribir(p, `c${p.mensajes.length}.txt`));
/** Cuando le devuelven el fallo, hace b.txt… y de paso toca un fichero de prueba. */
const tocaPruebas: Guion = (p) => {
  const u = ultimoUsuario(p);
  if (u === undefined) return { texto: "Listo." };
  if (!ES_ARREGLO.test(u)) return escribir(p, "a.txt");
  return { texto: "Arreglo y toco la prueba.", llamadas: [
    { id: `w${p.mensajes.length}a`, herramienta: "escribir", parametros: { path: "b.txt", content: "hola\n" } },
    { id: `w${p.mensajes.length}b`, herramienta: "escribir", parametros: { path: "suma.test.js", content: "// vacía\n" } },
  ] };
};

const montar = async (guiones: Record<string, Guion>, config: Record<string, unknown> = {}) => {
  const tareas: string[] = [];
  const base = fabricaFalsa(guiones);
  const fabrica = { ...base, crear: (a: Parameters<typeof base.crear>[0]) => { tareas.push(a.tarea); return base.crear(a); } };
  const s = await levantar({ config: { fabrica, ...config } });
  return { s, tareas, c: await s.conectar() };
};
const de = (datos: string, id: string, tipo: string) => leerLog(datos, id).map((x) => x.evento).filter((e) => e.tipo === tipo) as any[];
const fin = (c: Awaited<ReturnType<typeof montar>>["c"], sesion: string) => c.esperarEvento(sesion, (e) => e.tipo === "arreglo.fin", 60_000).then((x) => x.evento as any);

describe("el bucle cerrado: la IA arregla sola lo que la comprobación tumba", () => {
  itBwrap("si la comprobación falla, Esme le devuelve el fallo a la IA y acaba «comprobado» al segundo intento", async () => {
    const { s, tareas, c } = await montar({ aprende });
    const r = await c.crearSesion({ carpeta: await repoTemporal({ "package.json": HACE_FALTA_B }), tarea: "haz a", modelo: "aprende" });
    const f = await fin(c, r.sesion);
    expect(f).toMatchObject({ resultado: "comprobado", intentos: 1 });
    // La IA recibió el fallo de verdad: la orden, el código y lo que salió.
    expect(tareas).toHaveLength(2);
    expect(tareas[1]).toMatch(ES_ARREGLO);
    expect(tareas[1]).toContain("falta b.txt");
    expect(tareas[1]).toContain("npm run test");
    expect(tareas[1]).toMatch(/no cambies las pruebas/i);
    const intentos = de(s.datos, r.sesion, "arreglo.intento");
    expect(intentos).toHaveLength(1);
    expect(intentos[0]).toMatchObject({ intento: 1, de: 2, modelo: "aprende" });
    expect(intentos[0].fallan).toEqual(["test (npm run test)"]);
    expect(de(s.datos, r.sesion, "verificacion.recibo").map((e) => e.recibo.veredicto)).toEqual(["no-paso", "comprobado"]);
    // El orden en el diario: recibo que falla → intento → … → recibo que pasa → fin.
    const tipos = leerLog(s.datos, r.sesion).map((x) => x.evento.tipo).filter((t) => t === "verificacion.recibo" || t.startsWith("arreglo."));
    expect(tipos).toEqual(["verificacion.recibo", "arreglo.intento", "verificacion.recibo", "arreglo.fin"]);
    expect((await c.lista()).sesiones.find((x) => x.id === r.sesion)!.estado).toBe("terminada");
  }, 120_000);

  itBwrap("si el mismo fallo se repite, para y lo dice: no quema intentos", async () => {
    const { s, tareas, c } = await montar({ terco }, { arreglosPorDefecto: 4 });
    const r = await c.crearSesion({ carpeta: await repoTemporal({ "package.json": HACE_FALTA_B }), tarea: "haz a", modelo: "terco" });
    const f = await fin(c, r.sesion);
    expect(f).toMatchObject({ resultado: "atascado", intentos: 1 });
    expect(f.motivo).toMatch(/mismo fallo/i);
    expect(tareas).toHaveLength(2);
    expect(de(s.datos, r.sesion, "arreglo.intento")).toHaveLength(1);
  }, 120_000);

  itBwrap("si sigue fallando (distinto cada vez), para al acabarse los intentos", async () => {
    const { s, tareas, c } = await montar({ inquieto });
    const r = await c.crearSesion({ carpeta: await repoTemporal({ "package.json": NUNCA_PASA }), tarea: "haz algo", modelo: "inquieto", arreglar: 2 });
    const f = await fin(c, r.sesion);
    expect(f).toMatchObject({ resultado: "atascado", intentos: 2 });
    expect(f.motivo).toMatch(/2 intentos/);
    expect(tareas).toHaveLength(3);
    expect(de(s.datos, r.sesion, "arreglo.intento").map((e) => e.intento)).toEqual([1, 2]);
    expect(de(s.datos, r.sesion, "verificacion.recibo")).toHaveLength(3);
  }, 150_000);

  itBwrap("con `arreglar: 0` no reintenta; y si pasa a la primera no hay bucle", async () => {
    const { s, tareas, c } = await montar({ terco, aprende });
    const r = await c.crearSesion({ carpeta: await repoTemporal({ "package.json": HACE_FALTA_B }), tarea: "haz a", modelo: "terco", arreglar: 0 });
    await c.esperarEvento(r.sesion, (e) => e.tipo === "verificacion.recibo", 60_000);
    const ok = await c.crearSesion({ carpeta: await repoTemporal({ "package.json": comprobacion("process.exit(0)") }), tarea: "haz a", modelo: "aprende" });
    expect(((await c.esperarEvento(ok.sesion, (e) => e.tipo === "verificacion.recibo", 60_000)).evento as any).recibo.veredicto).toBe("comprobado");
    await s.servidor.cerrar();
    expect(tareas).toHaveLength(2);
    for (const id of [r.sesion, ok.sesion]) expect(leerLog(s.datos, id).filter((x) => x.evento.tipo.startsWith("arreglo."))).toEqual([]);
  }, 120_000);

  itBwrap("si para pasar tocó las pruebas, no se da por bueno sin más: «comprobado con aviso»", async () => {
    const { c } = await montar({ tocaPruebas });
    const r = await c.crearSesion({ carpeta: await repoTemporal({ "package.json": HACE_FALTA_B }), tarea: "haz a", modelo: "tocaPruebas" });
    const f = await fin(c, r.sesion);
    expect(f).toMatchObject({ resultado: "comprobado-con-aviso", intentos: 1 });
    expect(f.motivo).toMatch(/suma\.test\.js/);
  }, 120_000);

  itBwrap("`arreglar` fuera de rango se rechaza", async () => {
    const { c } = await montar({ aprende });
    const carpeta = await repoTemporal({ "package.json": HACE_FALTA_B });
    await expect(c.crearSesion({ carpeta, tarea: "x", modelo: "aprende", arreglar: 9 })).rejects.toMatchObject({ codigo: -32602 });
  }, 60_000);
});

describe("el bucle cerrado con la escalera de modelos", () => {
  itBwrap("el mismo fallo con otra IA más capaz sí merece su intento: sube un peldaño y esa lo arregla", async () => {
    // «barato» no aprende; «caro» sí. Con `auto`, el primer fallo sube el peldaño y el arreglo lo hace «caro».
    const modelos: string[] = [];
    const base = fabricaFalsa({ barato: terco, caro: aprende });
    const fabrica = { ...base, crear: (a: Parameters<typeof base.crear>[0]) => { modelos.push(a.modelo); return base.crear(a); } };
    const s = await levantar({ config: { fabrica, escalera: ["barato", "caro"] } });
    const c = await s.conectar();
    const r = await c.crearSesion({ carpeta: await repoTemporal({ "package.json": HACE_FALTA_B }), tarea: "haz a", modelo: "auto" });
    const f = await fin(c, r.sesion);
    expect(f).toMatchObject({ resultado: "comprobado", intentos: 1 });
    expect(modelos).toEqual(["barato", "caro"]);
    expect(de(s.datos, r.sesion, "arreglo.intento")[0]).toMatchObject({ intento: 1, modelo: "caro" });
  }, 120_000);
});
