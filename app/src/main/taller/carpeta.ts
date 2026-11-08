// La carpeta de la persona, tal como llega de la ventana: null (la tarea empieza en una carpeta nueva y vacía) o una
// ruta absoluta razonable. Lo demás (que exista y sea una carpeta) se mira al encargar, en el proceso principal.
import { isAbsolute } from 'node:path'

export const MAX_RUTA = 4096

export const carpetaValida = (v: unknown): v is string | null =>
  v === null || (typeof v === 'string' && v.length > 0 && v.length <= MAX_RUTA && !v.includes('\0') && isAbsolute(v))
