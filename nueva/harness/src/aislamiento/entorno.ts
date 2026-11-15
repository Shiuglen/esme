// Lista de permitidos del entorno: ninguna otra variable (claves, tokens, sockets de agentes) llega a la orden.
const EXACTAS = new Set(["PATH", "HOME", "LANG", "LANGUAGE", "LOGNAME", "SHELL", "TERM", "TZ", "USER"]);
const PATH_BASICO = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";

export const esVariablePermitida = (nombre: string): boolean => EXACTAS.has(nombre) || /^LC_[A-Z_]+$/.test(nombre);

/** Entorno filtrado. `HOME` y `TMPDIR` se pueden fijar; `PATH` tiene un valor por defecto. */
export function entornoPermitido(origen: NodeJS.ProcessEnv = process.env, fijar: Readonly<Record<string, string>> = {}): Record<string, string> {
  const r: Record<string, string> = {};
  for (const [k, v] of Object.entries(origen)) if (v !== undefined && esVariablePermitida(k)) r[k] = v;
  if (!r.PATH) r.PATH = PATH_BASICO;
  return { ...r, ...fijar };
}

/** Entorno de una orden: la lista de permitidos más HOME, y los mensajes del sistema siempre en inglés (`LC_MESSAGES=C`,
 *  sin `LC_ALL`): así el modelo y la detección de «sistema de ficheros de solo lectura» no dependen del idioma de la persona. */
export function entornoDeOrden(origen: NodeJS.ProcessEnv, home: string, extra: Readonly<Record<string, string>> = {}): Record<string, string> {
  const e = entornoPermitido(origen, { HOME: home, ...extra });
  delete e.LC_ALL;
  e.LC_MESSAGES = "C";
  return e;
}
