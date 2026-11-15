// Puntos de guardado con ficheros: marcan la sesión Y capturan el estado de la copia de trabajo.
// Volver a un punto restaura los ficheros y mueve la hoja de la sesión (las entradas posteriores se conservan).
import { access, rename, rm } from "node:fs/promises";
import type { CopiaAislada, SesionPersistente } from "../contratos/index.js";

export async function guardarPunto(sesion: SesionPersistente, copia: CopiaAislada, etiqueta: string): Promise<string> {
  const id = sesion.marcarPunto(etiqueta);
  const final = sesion.dirInstantanea(id);
  const parcial = `${final}.parcial`;
  try {
    await copia.capturar(parcial);
    await rename(parcial, final);
  } catch (e) {
    await rm(parcial, { recursive: true, force: true });
    throw e;
  }
  return id;
}

export async function volverAPunto(sesion: SesionPersistente, copia: CopiaAislada, punto: string): Promise<void> {
  const e = sesion.entrada(punto);
  if (!e || e.tipo !== "punto") throw new Error(`${punto} no es un punto de guardado de esta sesión`);
  const dir = sesion.dirInstantanea(punto);
  try { await access(dir); } catch { throw new Error(`el punto ${punto} no guardó ficheros`); }
  await copia.restaurar(dir);
  sesion.volverA(punto);
}
