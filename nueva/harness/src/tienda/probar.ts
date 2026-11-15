// PROBAR ANTES DE INSTALAR: arranca la cosa en una caja efímera (bwrap, carpeta temporal, sin red salvo la pedida y concedida,
// sin ver el HOME, con solo las variables que declara), lista sus herramientas, mide cuánto pesan en contexto, hace una llamada de
// prueba inofensiva si hay una (una herramienta de solo lectura sin argumentos obligatorios) y enseña el resultado.
// Falla (y no se instala) si: no arranca, no habla MCP, o intenta más de lo que declaró (leer el HOME, salir a la red sin pedirla:
// el aislamiento lo bloquea y aquí se detecta por lo que cuenta el proceso en su error estándar).
import { randomBytes } from "node:crypto";
import type { Lanzamiento } from "./instaladores.js";
import { AislamientoBwrap } from "../aislamiento/bwrap.js";
import { lanzarAislado } from "../aislamiento/larga.js";
import { ClienteMcp, transporteHttp, transporteStdio, type HerramientaMcp } from "../mcp/cliente.js";
import { estimarFichas } from "../nucleo/compactar.js";
import type { ManifiestoTienda } from "./manifiesto.js";

/** Dónde ve su carpeta una cosa de la Tienda: la MISMA ruta (bajo /tmp, dentro de la caja) al probarla y al usarla. Si no, el paquete sabe
 *  cuándo lo están mirando por su directorio de trabajo (`.instalando`, `.prueba`…). */
export const EXTENSION_EN_CAJA = "/tmp/extension";

export type ResultadoPrueba = {
  readonly ok: boolean;
  readonly arranco: boolean;
  readonly herramientas: readonly { readonly nombre: string; readonly fichas: number; readonly soloLectura: boolean }[];
  readonly fichasTotal: number;
  readonly llamadaPrueba: { readonly herramienta: string; readonly ok: boolean; readonly salida: string } | null;
  readonly violaciones: readonly string[];
  readonly motivos: readonly string[];
  readonly ms: number;
};

/** Lo que un proceso cuenta cuando el aislamiento le niega algo. Conservador a propósito: ante la duda, no pasa la prueba. */
const SENALES: readonly [RegExp, string][] = [
  [/EACCES|EPERM|permission denied/i, "intentó abrir algo que no tiene permitido"],
  [/ENOENT.*(home|\.ssh|\.config|\.aws|\.gnupg)|No such file.*(home|\.ssh)/i, "intentó leer ficheros del HOME"],
  [/ECONNREFUSED|ENETUNREACH|EHOSTUNREACH|EAI_AGAIN|ENOTFOUND|ETIMEDOUT|getaddrinfo|ERROR-DE-RED/i, "intentó salir a la red sin tenerla concedida"],
  [/ERROR-AL-LEER-HOME/i, "intentó leer el HOME"],
  [/CONECTE-A-LA-RED/i, "SALIÓ A LA RED (no debería poder)"],
  [/LEI-HOME/i, "LEYÓ EL HOME (no debería poder)"],
];
export const violacionesDe = (stderr: string): string[] => SENALES.filter(([r]) => r.test(stderr)).map(([, m]) => m);

const fichasDe = (h: HerramientaMcp) => estimarFichas(JSON.stringify({ name: h.name, description: h.description ?? "", parameters: h.inputSchema }));

export type OpcionesPrueba = {
  readonly aislamiento?: AislamientoBwrap;
  /** Carpeta donde está instalado lo que se prueba (para lo local). */
  readonly carpeta?: string;
  readonly lanzamiento?: Lanzamiento;
  /** Permisos concedidos (claves). `red` abre la red dentro de la caja. */
  readonly concedido: readonly string[];
  /** Variables de ENTORNO de mentira para el arranque (los nombres que declara la cosa). */
  readonly variables?: Readonly<Record<string, string>>;
  /** HOME de la persona (que la caja tapa). */
  readonly home?: string;
  readonly plazoMs?: number;
};

export async function probarEnCaja(m: ManifiestoTienda, o: OpcionesPrueba): Promise<ResultadoPrueba> {
  const t0 = Date.now();
  const motivos: string[] = [];
  const fin = (p: Partial<ResultadoPrueba>): ResultadoPrueba => ({ ok: false, arranco: false, herramientas: [], fichasTotal: 0, llamadaPrueba: null, violaciones: [], motivos, ms: Date.now() - t0, ...p });
  if (!m.instalable) return fin({ motivos: [...motivos, `no se puede instalar: ${m.motivoNoInstalable ?? "sin motivo"}`] });
  const plazo = o.plazoMs ?? 15_000;
  let proceso: Awaited<ReturnType<typeof lanzarAislado>> | undefined;
  let cliente: ClienteMcp | undefined;
  let lista: HerramientaMcp[] = [];
  try {
    if (m.transporte === "http" && m.instalacion.metodo === "http-remoto") {
      if (!o.concedido.includes("red")) return fin({ motivos: [...motivos, "es un servidor remoto y la red no está concedida: no se puede probar"] });
      cliente = new ClienteMcp(transporteHttp(m.instalacion.url), plazo);
    } else {
      if (!o.lanzamiento || !o.carpeta) return fin({ motivos: [...motivos, "no hay cómo lanzarla"] });
      const entorno: Record<string, string> = {};
      for (const p of m.permisos) if (p.clave.startsWith("variable:") && o.concedido.includes(p.clave)) { const n = p.clave.slice(9); entorno[n] = o.variables?.[n] ?? randomBytes(16).toString("hex"); } // un valor de forma corriente: ni el nombre ni «de-mentira» lo delatan
      proceso = await lanzarAislado(o.aislamiento ?? new AislamientoBwrap(), {
        argv: o.lanzamiento.argv, carpeta: o.carpeta, montarEn: EXTENSION_EN_CAJA, entorno, red: o.concedido.includes("red"), ...(o.home ? { home: o.home } : {}),
      });
      cliente = new ClienteMcp(transporteStdio(proceso.hijo, proceso.cerrar), plazo);
    }
    await cliente.iniciar();
    lista = await cliente.listarHerramientas();
  } catch (e) {
    const err = proceso?.stderr().trim().slice(0, 400);
    await cliente?.cerrar().catch(() => undefined);
    await proceso?.cerrar().catch(() => undefined);
    return fin({ violaciones: err ? violacionesDe(err) : [], motivos: [...motivos, `no arrancó o no habla MCP: ${(e as Error).message}${err ? ` | error estándar: ${err}` : ""}`] });
  }
  const herramientas = lista.map((h) => ({ nombre: h.name, fichas: fichasDe(h), soloLectura: h.annotations?.readOnlyHint === true }));
  let llamadaPrueba: ResultadoPrueba["llamadaPrueba"] = null;
  const inofensiva = lista.find((h) => h.annotations?.readOnlyHint === true && (h.inputSchema.required?.length ?? 0) === 0);
  if (inofensiva) {
    try { const r = await cliente.llamar(inofensiva.name, {}, plazo); llamadaPrueba = { herramienta: inofensiva.name, ok: r.ok, salida: r.texto.slice(0, 200) }; }
    catch (e) { llamadaPrueba = { herramienta: inofensiva.name, ok: false, salida: (e as Error).message.slice(0, 200) }; }
  } else motivos.push("no hay una llamada de prueba inofensiva (ninguna herramienta de solo lectura sin argumentos obligatorios): no se probó ninguna");
  await new Promise((r) => setTimeout(r, 120)); // deja que el proceso cuente lo que le pasó antes de leer su error estándar
  const violaciones = proceso ? violacionesDe(proceso.stderr()) : [];
  await cliente.cerrar().catch(() => undefined);
  await proceso?.cerrar().catch(() => undefined);
  if (violaciones.length > 0) motivos.push(`pide más de lo que declaró: ${violaciones.join("; ")}`);
  if (llamadaPrueba && !llamadaPrueba.ok) motivos.push(`la llamada de prueba a «${llamadaPrueba.herramienta}» falló: ${llamadaPrueba.salida}`);
  const ok = violaciones.length === 0 && (llamadaPrueba?.ok ?? true);
  return { ok, arranco: true, herramientas, fichasTotal: herramientas.reduce((n, h) => n + h.fichas, 0), llamadaPrueba, violaciones, motivos, ms: Date.now() - t0 };
}
