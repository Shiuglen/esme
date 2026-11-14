// La limpieza del Faro: lo que ya caducó no se guarda (un código usado, una ceremonia a medias, una sesión cerrada
// hace un mes). Corre al arrancar y cada hora; es barata porque todo lo que borra tiene su fecha indexada o es poco.
import type { Ctx } from './contexto.ts'
import { recogerRestos } from './copia.ts'
import { ejecutar, enTransaccion } from './db/base.ts'

const DIA = 86_400_000

/** Cuánto se guarda cada cosa después de dejar de servir. El registro (lo que hiciste y quién lo hizo) dura más. */
export const CONSERVAR = {
  ceremonias: 0,
  codigos: DIA,
  dispositivos: DIA,
  autorizaciones: DIA,
  sesiones: 30 * DIA,
  invitaciones: 30 * DIA,
  llavesJwt: 2 * DIA,
  instalaciones: 180 * DIA,
  // Un fallo que no se repite en medio año ya no dice nada de la versión de hoy (y lleva rutas y mensajes de alguien).
  fallos: 180 * DIA,
  registro: 400 * DIA,
  // Una subida de instalador a trozos que se cortó y nadie retomó (y lo que deje a medias una entera).
  subidas: 7 * DIA,
}

export function limpiar(ctx: Ctx): Record<keyof typeof CONSERVAR | 'copias', number> {
  const ahora = ctx.ahora()
  const borrar = (sql: string, ...p: number[]) => Number(ejecutar(ctx.db, sql, ...p).changes)
  // El estado (visto, resuelto) de una huella se va con su último fallo: si vuelve, vuelve como nueva.
  const borrarFallos = () => {
    const n = borrar('delete from fallos where recibido_en < ?', ahora - CONSERVAR.fallos)
    if (n) borrar('delete from fallos_estado where huella not in (select huella from fallos)')
    return n
  }
  const base = enTransaccion(ctx.db, () => ({
    ceremonias: borrar('delete from ceremonias where expira_en < ?', ahora - CONSERVAR.ceremonias),
    codigos: borrar('delete from entradas_correo where expira_en < ?', ahora - CONSERVAR.codigos),
    dispositivos: borrar('delete from dispositivos_pendientes where expira_en < ?', ahora - CONSERVAR.dispositivos),
    autorizaciones: borrar('delete from autorizaciones where expira_en < ?', ahora - CONSERVAR.autorizaciones),
    sesiones: borrar('delete from sesiones where coalesce(revocada_en, expira_en) < ?', ahora - CONSERVAR.sesiones),
    invitaciones: borrar('delete from invitaciones where usada_en is null and expira_en < ?', ahora - CONSERVAR.invitaciones),
    // Una llave retirada deja de valer a los 10 minutos y medio (lo que vive un token) y ya no lleva su privada; se
    // guarda un poco más por si hay que mirar qué pasó, y luego fuera.
    llavesJwt: borrar('delete from llaves_jwt where retirada_en is not null and retirada_en < ?', ahora - CONSERVAR.llavesJwt),
    instalaciones: borrar('delete from instalaciones where ultima_vez < ?', ahora - CONSERVAR.instalaciones),
    registro: borrar('delete from registro where creado_en < ?', ahora - CONSERVAR.registro),
    fallos: borrarFallos(),
  }))
  // Los temporales de una copia que se cortó de golpe (llevan la llave privada de los tokens): la copia siguiente
  // también los recoge, pero así no se quedan en la carpeta de datos hasta la noche siguiente.
  return { ...base, subidas: ctx.almacen.caducar(ahora - CONSERVAR.subidas), copias: recogerRestos(ctx.config.datos) }
}
