// Qué fallos son de los que se van solos.
//
// Medido en las tareas reales de este equipo (la curva del Taller, 20-oct): de 46 tareas, 16 acabaron
// con error. Los motivos: «Internal error» del proveedor (7), «Authentication required» (3), «Rate
// limit» (2), «getaddrinfo ETIMEOUT» (2), modelo retirado (1) y «la sesión del motor está cerrada» (3).
//
// Con esto, lo temporal se reintenta solo y lo que necesita al creador (entrar en la cuenta) no se
// reintenta: reintentar lo que no se va a arreglar sólo hace esperar.
/** Fallos de red o del proveedor que vuelven solos: la red se cae un rato y vuelve. */
export function esTemporal(motivo: string): boolean {
  return /econnrefused|econnreset|epipe|eai_again|enotfound|eai_noname|etimedout|getaddrinfo|socket hang ?up|fetch failed|network|timeout|timed ?out|\b50[234]\b|bad gateway|gateway time-?out|overloaded|\b529\b/i.test(motivo)
}

/** El «Internal error» del proveedor: genérico y temporal a medias. Se reintenta una vez, no más. */
export function errorDelProveedor(motivo: string): boolean {
  return /internal error/i.test(motivo)
}

/** La sesión del motor se cerró: se puede abrir otra y seguir por donde iba. */
export function sesionMuerta(motivo: string): boolean {
  return /sesión del motor está cerrada|sesion del motor esta cerrada|session (is )?closed|not connected|connection closed|sesion cerrada/i.test(motivo)
}

/** Fallos que necesitan al creador (entrar en su cuenta): reintentarlos no arregla nada. */
export function necesitaSesion(motivo: string): boolean {
  // y la clave que falta («Gemini API key is missing or not configured»): también la pone el creador
  return /auth(entication|enticate)? required|authmethods|not authenticated|unauthori[sz]ed|sign in|log ?in required|run \/login|no authentication method selected|set an auth method|api key (is )?(missing|not (set|configured))|missing (an? )?api key/i.test(motivo)
}

/** La cuenta del motor se quedó sin uso (lo gratis, los créditos o el saldo). No es el tropiezo de un modelo: es la
 *  cuenta entera, así que cambiar a otro modelo del mismo motor no sirve — hace falta OTRO motor. Medido en este equipo
 *  (19-oct, tres tareas muertas): OpenCode Zen dice «Free usage limit reached. Subscribe to OpenCode Go to keep going»,
 *  que no casaba con ningún patrón de límite y mataba la tarea. Un límite de ritmo (429) sí se arregla con otro modelo. */
export function cuotaAgotada(motivo: string): boolean {
  return /usage limit reached|free (usage|tier) limit|subscribe to|insufficient.{0,20}(credit|balance|fund|quota)|\b402\b|payment required|out of credits|exceeded your (current )?quota|no available quota|exhausted your (daily )?quota|credit balance/i.test(motivo)
}

/** Las horas que un motor sin salida (cuota agotada o sin sesión) queda fuera del relevo: lo gratis suele volver al día,
 *  y la cuenta, cuando entras. Una sola constante: el relevo (taller.ts) y la vista (noListos, en el renderer) usan la misma. */
export const SIN_SALIDA_MS = 6 * 3600_000

/** El límite de ritmo: demasiadas peticiones a la vez (los modelos gratis aceptan pocas). Se arregla con otro modelo o
 *  esperando; no es la cuenta agotada. Incluye el «Quota exceeded» a secas de Gemini, que es por minuto (vuelta 13). */
export function limiteDeRitmo(motivo: string): boolean {
  return /rate limit|too many requests|\b429\b|quota exceeded/i.test(motivo)
}

/** Sin salida con este motor: su cuenta se agotó o necesita que entres. Otro de tus motores sí puede seguir. */
export function motorSinSalida(motivo: string): boolean {
  return cuotaAgotada(motivo) || necesitaSesion(motivo)
}

/** ¿Dice este error algo de la CALIDAD del motor o del modelo? Lo temporal (la red, la saturación), la sesión que se cae,
 *  el límite de ritmo y lo que pide al creador (entrar, la cuota) tienen cada uno su arreglo —reintentar, reabrir, otro
 *  modelo, entrar, esperar o relevar—; contarlos como fallo castigaría para siempre a un buen motor por un mal rato. Lo
 *  demás —se negó, se cayó sin decidir («Internal error»), murió— sí cuenta. Lo usan el relevo, Automático y la vista. */
export function cuentaComoFallo(motivo: string): boolean {
  return !(esTemporal(motivo) || sesionMuerta(motivo) || limiteDeRitmo(motivo) || motorSinSalida(motivo))
}
