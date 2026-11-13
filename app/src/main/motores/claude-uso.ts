// Lo que gastó cada turno de Claude Code, sin fiarse de en qué idioma habla su `result`.
//
// El `result` que cierra el turno trae el uso, pero no dice si es el del turno o el acumulado del proceso (un
// proceso sirve a muchos turnos, y al reabrirlo con --resume empieza de cero). Adivinarlo por si el contador
// sube o baja (taller/uso.ts) falla justo en la tarea que crece: cada turno relee más que el anterior, el
// contador «sube» y el Taller anotaba solo la diferencia. Y falla al revés tras reabrir el proceso.
//
// Aquí no se adivina. Cada línea `assistant` trae el uso de SU llamada (las líneas de una misma llamada
// comparten id y repiten las mismas cifras: en una sesión real, 232 líneas eran 112 llamadas). Con la suma
// de las llamadas del turno y la de las del proceso se ve cuál de las dos cuentas hace el `result`, y de ahí
// sale el turno en cualquiera de los dos idiomas.
//
// De paso salen dos cifras que el `result` no da: cuántas llamadas hizo el turno y con cuánto empezó la
// primera de la tarea (la mochila: instrucciones, herramientas y conectores, más el encargo).
//
// Y dos más para el relevo por contexto (taller/relevo-contexto.ts): lo que leyó la ÚLTIMA llamada (la conversación
// entera, tal como está ahora) y cuánto vive la caché donde el binario la escribe (5 minutos, o una hora).
export type UsoClaude = { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number
  cache_creation?: { ephemeral_1h_input_tokens?: number } }
export type UsoDelTurno = { entrada: number; salida: number; cacheLectura?: number; cacheEscritura?: number
  modo?: 'turno'; llamadas?: number; base?: number; contexto?: number; cacheMin?: number }

const n = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : 0)
/** Lo que una llamada (o un total) leyó: de nuevas, de la caché y lo que dejó escrito en ella. */
const leido = (u: UsoClaude): number => n(u.input_tokens) + n(u.cache_read_input_tokens) + n(u.cache_creation_input_tokens)
const cero = () => ({ todas: 0, propias: 0, llamadas: 0 })

export function cuentaDeClaude() {
  let vistas = new Set<string>()
  let turno = cero()                       // lo leído por las llamadas de este turno: con subagentes y sin ellos
  let proceso = cero()                     // y por las del proceso desde que se abrió
  let anterior: UsoClaude | undefined      // el `result` anterior de este proceso
  let reanudado = false                    // ¿el proceso se abrió con --resume? Su primera llamada ya lleva conversación
  let estrena = true                       // ¿la tarea no ha hecho todavía ninguna llamada?
  let base: number | undefined
  let ultima = 0                           // lo que leyó la última llamada propia: la conversación de ahora
  let unaHora = false                      // ¿el binario escribe en la caché de una hora?
  let conCache = false                     // ¿cuenta su caché? Si calla, no se le supone ninguna
  return {
    /** Un proceso nuevo: el primero de la tarea o uno reabierto con --resume. Sus contadores empiezan de cero. */
    abrir(conResume: boolean): void { vistas = new Set(); turno = cero(); proceso = cero(); anterior = undefined; reanudado = conResume },
    /** Una línea `assistant`. Las de una misma llamada comparten id: solo cuenta la primera. */
    llamada(id: string | undefined, u: UsoClaude | undefined, subagente: boolean): void {
      if (!id || !u || vistas.has(id)) return
      vistas.add(id)
      const l = leido(u)
      turno.todas += l; proceso.todas += l
      if (subagente) return
      turno.propias += l; proceso.propias += l; turno.llamadas++
      ultima = l
      if (u.cache_read_input_tokens != null || u.cache_creation_input_tokens != null) conCache = true
      if (n(u.cache_creation?.ephemeral_1h_input_tokens) > 0) unaHora = true
      if (estrena) { estrena = false; if (!reanudado) base = l }
    },
    /** El `result` que cierra el turno, ya en el idioma del turno. */
    cierre(u: UsoClaude): UsoDelTurno {
      const tenia = anterior, t = turno
      anterior = u; turno = cero()
      const campo = (k: keyof UsoClaude, resta: boolean) => (resta ? Math.max(0, n(u[k]) - n(tenia?.[k])) : n(u[k]))
      const fuera = (resta: boolean): UsoDelTurno => ({ entrada: campo('input_tokens', resta), salida: campo('output_tokens', resta),
        ...(u.cache_read_input_tokens != null ? { cacheLectura: campo('cache_read_input_tokens', resta) } : {}),
        ...(u.cache_creation_input_tokens != null ? { cacheEscritura: campo('cache_creation_input_tokens', resta) } : {}) })
      // El binario no dio el uso por llamada: no hay con qué comprobar el idioma, y lo adivina el Taller como antes.
      if (t.todas === 0) return fuera(false)
      // ¿A cuál de las dos cuentas se parece lo que dice el `result`? Los subagentes pueden ir dentro o no: valen las dos.
      const total = leido(u), lejos = (x: number) => Math.abs(total - x)
      const acumulado = !!tenia && Math.min(lejos(proceso.todas), lejos(proceso.propias)) < Math.min(lejos(t.todas), lejos(t.propias))
      const turnoDicho: UsoDelTurno = { ...fuera(acumulado), modo: 'turno', llamadas: t.llamadas, ...(ultima ? { contexto: ultima } : {}), ...(conCache ? { cacheMin: unaHora ? 60 : 5 } : {}) }
      if (base !== undefined) { turnoDicho.base = base; base = undefined }
      return turnoDicho
    },
  }
}
