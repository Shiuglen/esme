// Español de calle: los estados, el dinero y el tiempo como los diría una persona.
export const ESTADO_EN_LLANO: Record<string, string> = {
  creando: "Preparando una copia", "en-marcha": "Trabajando", terminada: "Terminó", cancelada: "La paraste", cortada: "Se cortó", error: "Falló",
  aplicada: "Quedó en tu carpeta", descartada: "La deshiciste", cerrada: "Cerrada",
};
export const dinero = (usd: number | null | undefined, vacio = "—"): string => {
  if (usd === null || usd === undefined) return vacio;
  if (usd === 0) return "0 $";
  if (usd < 0.01) return "<0,01 $";
  return `${usd.toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
};
export const duracion = (ms: number): string => {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m} min ${s % 60} s` : `${Math.floor(m / 60)} h ${m % 60} min`;
};
export const hora = (en: number): string => new Date(en).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
export function dia(en: number, ahora = Date.now()): string {
  const d = new Date(en), h = new Date(ahora);
  const mismo = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (mismo(d, h)) return "Hoy";
  const ayer = new Date(ahora - 864e5);
  if (mismo(d, ayer)) return "Ayer";
  return d.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" });
}
export const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
export const primeraLinea = (t: string, max = 140) => { const l = t.split("\n").find((x) => x.trim()) ?? ""; return l.length > max ? `${l.slice(0, max - 1)}…` : l; };
export const TIPO_CAMBIO: Record<string, string> = { anadido: "nuevo", modificado: "cambiado", borrado: "borrado" };
export const PERMISO_EN_LLANO: Record<string, string> = {
  procesos: "Poner en marcha un programa en tu ordenador, dentro de una caja",
  ficheros: "Leer y escribir en su propia carpeta (no en las tuyas)",
  red: "Salir a internet",
  variables: "Recibir datos tuyos, como una clave",
};
export const nombreCarpeta = (ruta: string) => ruta.split("/").filter(Boolean).slice(-1)[0] ?? ruta;
