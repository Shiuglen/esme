// Dónde trabaja una tarea (spec 2026-11-13-donde-trabaja): solo tipos, para que la ventana (bridge.ts) los importe sin
// arrastrar nada de Node.

/** En tu ordenador (hoy), en un contenedor de tu ordenador, en un servidor tuyo por SSH o en una nube con tu clave. */
export type ClaseLugar = 'local' | 'contenedor' | 'ssh' | 'nube'

export type ConfigLocal = { clase: 'local'; id: 'local'; nombre: string }
/** Docker o Podman. La red, apagada salvo que la enciendas aquí (`red: true`). */
export type ConfigContenedor = { clase: 'contenedor'; id: string; nombre: string; programa?: 'docker' | 'podman'; imagen?: string
  red?: boolean; cpus?: number; memoriaMb?: number; procesos?: number }
/** Un servidor tuyo: el `ssh` de tu sistema, con las claves de tu ssh-agent o del fichero que digas (`identidad`). */
export type ConfigSsh = { clase: 'ssh'; id: string; nombre: string; host: string; usuario?: string; puerto?: number; identidad?: string
  /** dónde crea su carpeta temporal en el servidor (por defecto, la de $TMPDIR o /tmp) */
  carpeta?: string }
/** Una nube de sandboxes con tu clave (en el llavero, nunca aquí). */
export type ConfigNube = { clase: 'nube'; id: string; nombre: string; servicio: 'daytona'; url?: string; imagen?: string; red?: boolean }
export type ConfigLugar = ConfigLocal | ConfigContenedor | ConfigSsh | ConfigNube

/** Lo que se pide al añadir un sitio. La clave de la nube va al llavero y no vuelve a salir. */
export type NuevoLugar = Omit<ConfigContenedor, 'id'> | Omit<ConfigSsh, 'id'> | (Omit<ConfigNube, 'id'> & { clave?: string })

/** Un sitio en la lista: si está disponible y, si no, por qué (también el «no» de tu organización). */
export type VistaLugar = { id: string; clase: ClaseLugar; nombre: string; detalle: string; disponible: boolean; motivo?: string
  porDefecto: boolean; red?: boolean; sale: boolean }

export type PasoPrueba = { paso: 'preparar' | 'ejecutar' | 'escribir' | 'traer' | 'aplicar' | 'cerrar'; ok: boolean; ms: number; nota?: string }
/** El recibo de probar un sitio: preparar, correr `echo`, escribir un fichero, traer el parche, aplicarlo en local y cerrar. */
export type ReciboLugar = { id: string; clase: ClaseLugar; ok: boolean; frase: string; pasos: PasoPrueba[]
  parche?: { ficheros: number; lineas: number }; cuando: number }

/** Lo que una tarea guarda de dónde trabajó: el recibo lo cuenta. `vetado`: tu organización no dejó que saliera. */
export type DondeTarea = { id: string; clase: ClaseLugar; nombre: string; frase: string; huella?: string; vetado?: true }

export type Hecho<T = object> = ({ ok: true } & T) | { ok: false; error: string }

/** window.daimon.donde */
export type ApiDonde = {
  lista(): Promise<{ lugares: VistaLugar[]; porDefecto: string }>
  anadir(l: NuevoLugar): Promise<Hecho<{ id: string }>>
  quitar(id: string): Promise<Hecho>
  probar(id: string): Promise<ReciboLugar>
  elegir(id: string | null): Promise<Hecho<{ porDefecto: string }>>
}
