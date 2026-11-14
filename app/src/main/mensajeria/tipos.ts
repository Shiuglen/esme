// Los tipos de window.daimon.mensajeria, solo tipos: la ventana los importa con `import type` (bridge.ts) sin traerse Node.
// Y la forma de un canal (Telegram hoy; WhatsApp, Slack o Discord después) para que entren sin rehacer nada.

/** Qué avisos salen por el canal: solo lo que te necesita, todo, o nada (lo pedido desde el chat le llega siempre). */
export type AvisosMensajeria = 'urgentes' | 'todos' | 'nada'
/** Botones de permiso: solo en lo que pediste desde el chat, o en cualquier tarea que te necesite. */
export type PermisosMensajeria = 'mias' | 'todas'
/** ntfy, para quien no quiera Telegram: sin detalles de serie (solo «Esme te necesita»). */
export type NtfyAjustes = { encendido: boolean; servidor: string; tema: string; detalles: boolean }
export type PreferenciasMensajeria = {
  /** El sondeo de Telegram: sigue con Esme sin ventana mientras está encendido. Apagado de serie. */
  encendido: boolean
  avisos: AvisosMensajeria
  permisos: PermisosMensajeria
  ntfy: NtfyAjustes
}
export type CambioMensajeria = Partial<Omit<PreferenciasMensajeria, 'ntfy'> & { ntfy: Partial<NtfyAjustes> }>

/** Un chat vinculado como lo ve la ventana: por su huella (desvincular va por ella), su nombre y desde cuándo. */
export type ChatVisible = { huella: string; nombre: string; desde: number }
export type EstadoMensajeria = {
  /** Hay un bot guardado en el llavero y Telegram lo reconoció. */
  conectado: boolean
  /** El sondeo está en marcha ahora. */
  escuchando: boolean
  bot: { usuario: string; nombre: string } | null
  chats: ChatVisible[]
  /** Lo que llegó de chats no vinculados: no se hizo nada con ello. */
  ignorados: number
  ultimoError: string | null
  /** Hay un código de vincular vivo hasta esta hora (el código no se repite aquí: sale una vez, con codigo()). */
  codigo: { caduca: number } | null
  preferencias: PreferenciasMensajeria
}
type Fallo = { ok: false; error: string }
export type ApiMensajeria = {
  estado(): Promise<EstadoMensajeria>
  /** Comprueba el token con Telegram antes de guardarlo (en el llavero); lo rechazado no se guarda. */
  conectarTelegram(token: string): Promise<{ ok: true; estado: EstadoMensajeria } | Fallo>
  desconectarTelegram(): Promise<{ ok: true; estado: EstadoMensajeria }>
  /** Un código de un solo uso (6 cifras, 10 minutos) para mandar al bot: «/vincular 123456». */
  codigo(): Promise<{ ok: true; codigo: string; caduca: number; bot: string } | Fallo>
  desvincular(huella: string): Promise<{ ok: true; estado: EstadoMensajeria } | Fallo>
  preferencias(): Promise<PreferenciasMensajeria>
  ajustar(c: CambioMensajeria): Promise<{ ok: true; estado: EstadoMensajeria } | Fallo>
  /** Manda un mensaje de prueba a cada chat vinculado (y a ntfy si está encendido). */
  probar(): Promise<{ ok: true; enviados: number } | Fallo>
  onCambio(fn: (e: EstadoMensajeria) => void): () => void
}

// --- la forma de un canal ---------------------------------------------------------------------------------------------
/** Un botón bajo un mensaje: lo que pone y lo que vuelve al pulsarlo (64 bytes como mucho en Telegram). */
export type Boton = { texto: string; dato: string }
/** Lo que llega de un chat, ya traducido del protocolo del canal. `autor`: quien lo escribió (en un grupo no es el chat). */
export type Entrante =
  | { tipo: 'texto'; chat: string; nombre: string; autor: string; texto: string }
  | { tipo: 'voz'; chat: string; nombre: string; autor: string; fichero: string; segundos: number; bytes: number | null }
  | { tipo: 'boton'; chat: string; nombre: string; autor: string; id: string; dato: string; mensaje: string }
  | { tipo: 'otro'; chat: string; nombre: string; autor: string }
/** Lo que el servicio necesita de un canal: escuchar, enviar, editar, contestar un botón y bajar un fichero. */
export type Canal = {
  id: string
  /** Escuchar hasta que `signal` se aborte o `alFallar` diga basta. `alVolver`: vuelve a llegar tras un fallo. */
  escuchar(p: { manejar(e: Entrante): Promise<void>; signal: AbortSignal; alFallar(e: unknown): 'seguir' | 'parar'; alVolver?(): void }): Promise<void>
  enviar(chat: string, texto: string, botones?: Boton[][]): Promise<{ mensaje: string }>
  editar(chat: string, mensaje: string, texto: string, botones?: Boton[][]): Promise<void>
  contestarBoton(id: string, texto?: string): Promise<void>
  descargar(fichero: string, maxBytes: number): Promise<Uint8Array>
}
