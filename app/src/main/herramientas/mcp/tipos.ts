// Los tipos de lo que la ventana ve de cada servidor MCP conectado (solo tipos: la ventana los importa con `import type`).
import type { ClaseFallo } from '../../capacidades/tipos'

export type ParteHerramienta = 'descripcion' | 'entrada' | 'salida' | 'anotaciones'

/** Lo medido de un servidor: solo números y huellas, nunca argumentos ni resultados. */
export type FichaServidor = {
  slug: string
  /** la versión de MCP con la que se habló la última vez, y si fue la nueva (sin sesiones) o una vieja (con initialize) */
  version: string | null
  era: 'moderna' | 'antigua' | null
  extensiones: string[]
  herramientas: number
  /** las que cambiaron o llegaron nuevas desde que las aprobaste: no viajan hasta que las apruebes */
  apartadas: number
  /** lo que pesan sus esquemas en cada llamada a la IA (las que viajan; estimado como 4 caracteres por ficha) */
  fichasEsquemas: number
  conexiones: { veces: number; bien: number; msMediana: number | null }
  llamadas: { veces: number; bien: number; fiabilidad: number | null; tasa: number | null; msMediana: number | null; msP95: number | null; fallos: Partial<Record<ClaseFallo, number>>; seEstropea: boolean }
  /** la lista de herramientas: cuántas veces se pidió y cuántas se ahorró la caché (`ttlMs`/`cacheScope` del servidor) */
  lista: { pedidas: number; ahorradas: number; ttlMs: number; ambito: 'public' | 'private' | null }
  tareas: { veces: number; acabadas: number; paradas: number; fallidas: number }
  ultima: number | null
}

/** Lo que cambió desde la última vez que aprobaste sus herramientas (la defensa contra el «rug pull» de MCP). */
export type CambiosServidor = {
  slug: string
  desde: number | null
  nuevas: string[]
  quitadas: string[]
  cambiadas: { nombre: string; partes: ParteHerramienta[] }[]
  /** recursos de interfaz (MCP Apps) cuyo HTML, CSP o permisos cambiaron */
  apps: string[]
  hayCambios: boolean
}

export type PoliticaApp = {
  /** para el `sandbox` del marco: nunca `allow-same-origin` (el HTML del servidor no toca la ventana de Esme) */
  sandbox: string
  /** la cabecera CSP que lleva el documento del marco, hecha con los dominios que pide el servidor (filtrados) */
  csp: string
  /** lo que pide (cámara, micrófono…): se deniega todo salvo que tú lo des */
  permisosPedidos: string[]
  borde: boolean
}
export type AppServidor = { herramienta: string; uri: string; soloParaLaApp: boolean }
export type RecursoApp = { uri: string; mimeType: string; html: string; politica: PoliticaApp; huella: string; cambio: boolean }

export type ApiHerramientasMedidas = {
  ficha(slug: string): Promise<FichaServidor | null>
  cambios(slug: string): Promise<CambiosServidor | null>
  aprobar(slug: string): Promise<{ ok: true } | { ok: false; error: string }>
  apps(slug: string): Promise<{ ok: true; apps: AppServidor[] } | { ok: false; error: string }>
  recursoApp(slug: string, uri: string): Promise<{ ok: true; recurso: RecursoApp } | { ok: false; error: string }>
}
