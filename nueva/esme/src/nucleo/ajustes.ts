// Lo que es solo de esta persona y de este navegador (un tema, una carpeta recordada). Nada que deba durar: si el navegador lo borra, todo sigue en pie.
export function leer<T>(clave: string, por: T): T {
  try { const t = localStorage.getItem(`esme.${clave}`); return t === null ? por : (JSON.parse(t) as T); } catch { return por; }
}
export function guardar(clave: string, valor: unknown): void {
  try { localStorage.setItem(`esme.${clave}`, JSON.stringify(valor)); } catch { /* sin almacenamiento: no pasa nada */ }
}
export type Tema = "auto" | "claro" | "oscuro";
export function aplicarTema(t: Tema, grande: boolean): void {
  document.documentElement.dataset.tema = t;
  document.documentElement.dataset.texto = grande ? "grande" : "normal";
}
