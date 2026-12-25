// La ventana y el Faro: tu cuenta, las actualizaciones y «Contar algo». Todo pasa por el proceso principal, que guarda
// los tokens; aquí solo llegan estados y frases. En la web (sin escritorio) cada llamada dice que no está y no rompe.
import type { EstadoActualizar } from '../../main/actualizar/actualizar'
import type { Canal } from '../../main/actualizar/manifiesto'
import type { ModoActualizar } from '../../main/actualizar/sola'
import type { Causa, VistaCuenta, Yo } from '../../main/cuenta/cuenta'
import type { EntradaFaro, Faro, InfoFaro } from '../../main/cuenta/faro'
import type { Edicion } from '../../main/edicion'
import type { ResultadoOpinion, TipoOpinion } from '../../main/opiniones/opiniones'
import { isElectron } from './bridge'

export type { Canal, Causa, EntradaFaro, EstadoActualizar, Faro, InfoFaro, ModoActualizar, ResultadoOpinion, TipoOpinion, VistaCuenta, Yo }
/** Las páginas del Faro que la app puede abrir en tu navegador. */
export type PaginaAbrir = 'conectar' | 'cuenta' | 'sesiones' | 'descargas'
export type InfoEdicion = { edicion: Edicion; nombre: string; version: string; empaquetada: boolean }
/** Cómo empezó la entrada: con un clic (el navegador vuelve solo a este equipo) o con un código que se comprueba en el
 *  navegador. `abierto`: si el navegador llegó a abrirse (si no, la ventana enseña la dirección). */
export type Entrada =
  | { ok: true; via: 'navegador'; url: string; abierto: boolean }
  | { ok: true; via: 'codigo'; user_code: string; verification_uri_complete: string; abierto: boolean }
  | { ok: false; motivo: string }
/** `codigo`: entrar con un código aunque se pueda con un clic (el navegador está en otro equipo). */
export type ModoEntrada = 'codigo'
export type CambioFaro = { ok: true; faro: Faro; cuenta: VistaCuenta } | { ok: false; motivo: string }
export type CambioCanal = { ok: true; estado: EstadoActualizar } | { ok: false; motivo: string }
export type CambioModo = CambioCanal
export type Actualizada = { de: string; a: string; notas: string }
export type Instalacion = { ok: true } | { ok: false; error: string }

/** Lo que el preload expone (lo ve `window.daimon`). */
export type ApiFaro = {
  cuenta: {
    estado(): Promise<VistaCuenta>; entrar(con?: EntradaFaro, modo?: ModoEntrada): Promise<Entrada>; cancelar(): Promise<VistaCuenta>; salir(): Promise<VistaCuenta>
    infoFaro(): Promise<InfoFaro | null>
    faro(): Promise<Faro>; ponerFaro(url: string): Promise<CambioFaro>; onCambio(fn: (v: VistaCuenta) => void): () => void
    abrir(pagina: PaginaAbrir): Promise<{ ok: true } | { ok: false; motivo: string }>
  }
  actualizar: {
    estado(): Promise<EstadoActualizar>; buscar(): Promise<EstadoActualizar>; descargar(): Promise<EstadoActualizar>; instalar(): Promise<Instalacion>
    canal(): Promise<{ canal: Canal; canales: Canal[] }>; ponerCanal(c: Canal): Promise<CambioCanal>; onCambio(fn: (e: EstadoActualizar) => void): () => void
    ponerModo(m: ModoActualizar): Promise<CambioModo>
    /** Si esta Esme acaba de actualizarse sola: una vez por arranque, a la primera ventana que lo pida. */
    hecha(): Promise<Actualizada | null>
  }
  opiniones: { enviar(o: { tipo: TipoOpinion; texto: string }): Promise<ResultadoOpinion> }
  edicion(): Promise<InfoEdicion>
  /** La edición de esta ventana, sin esperar (llega en sus argumentos). */
  edicionActual?: Edicion
}

const SOLO = 'Solo en la app de escritorio.'
const nada = () => () => {}
const EDICION_WEB: InfoEdicion = { edicion: 'esme', nombre: 'Esme', version: '', empaquetada: false }

export const faro = {
  cuenta: {
    estado: async (): Promise<VistaCuenta> => (isElectron() ? window.daimon!.cuenta.estado() : { estado: 'sin-faro', aviso: SOLO }),
    /** Con un clic si se puede; con `modo: 'codigo'`, con un código. Con `con` (google, apple o github), el navegador va
     *  derecho a esa entrada del Faro. */
    entrar: async (con?: EntradaFaro, modo?: ModoEntrada): Promise<Entrada> => (isElectron() ? window.daimon!.cuenta.entrar(con, modo) : { ok: false, motivo: SOLO }),
    /** Cómo se entra en tu Faro y si pide la cuenta siempre; null si no se sabe (sin Faro, sin red, en la web). */
    infoFaro: async (): Promise<InfoFaro | null> => (isElectron() ? window.daimon!.cuenta.infoFaro().catch(() => null) : null),
    cancelar: async (): Promise<VistaCuenta> => (isElectron() ? window.daimon!.cuenta.cancelar() : { estado: 'sin-faro' }),
    salir: async (): Promise<VistaCuenta> => (isElectron() ? window.daimon!.cuenta.salir() : { estado: 'sin-faro' }),
    faro: async (): Promise<Faro> => (isElectron() ? window.daimon!.cuenta.faro() : { url: null, origen: 'ninguno' }),
    ponerFaro: async (url: string): Promise<CambioFaro> => (isElectron() ? window.daimon!.cuenta.ponerFaro(url) : { ok: false, motivo: SOLO }),
    onCambio: (fn: (v: VistaCuenta) => void): (() => void) => (isElectron() ? window.daimon!.cuenta.onCambio(fn) : nada()),
    abrir: async (pagina: PaginaAbrir): Promise<{ ok: true } | { ok: false; motivo: string }> => (isElectron() ? window.daimon!.cuenta.abrir(pagina) : { ok: false, motivo: SOLO }),
  },
  actualizar: {
    estado: async (): Promise<EstadoActualizar | null> => (isElectron() ? window.daimon!.actualizar.estado() : null),
    buscar: async (): Promise<EstadoActualizar | null> => (isElectron() ? window.daimon!.actualizar.buscar() : null),
    descargar: async (): Promise<EstadoActualizar | null> => (isElectron() ? window.daimon!.actualizar.descargar() : null),
    instalar: async (): Promise<Instalacion> => (isElectron() ? window.daimon!.actualizar.instalar() : { ok: false, error: SOLO }),
    ponerCanal: async (c: Canal): Promise<CambioCanal> => (isElectron() ? window.daimon!.actualizar.ponerCanal(c) : { ok: false, motivo: SOLO }),
    ponerModo: async (m: ModoActualizar): Promise<CambioModo> => (isElectron() ? window.daimon!.actualizar.ponerModo(m) : { ok: false, motivo: SOLO }),
    hecha: async (): Promise<Actualizada | null> => (isElectron() ? window.daimon!.actualizar.hecha() : null),
    onCambio: (fn: (e: EstadoActualizar) => void): (() => void) => (isElectron() ? window.daimon!.actualizar.onCambio(fn) : nada()),
  },
  opiniones: {
    enviar: async (o: { tipo: TipoOpinion; texto: string }): Promise<ResultadoOpinion> => (isElectron() ? window.daimon!.opiniones.enviar(o) : { ok: false, motivo: SOLO }),
  },
  edicion: async (): Promise<InfoEdicion> => (isElectron() ? window.daimon!.edicion().catch(() => EDICION_WEB) : EDICION_WEB),
  /** La edición, ya: para lo que se pinta en el primer fotograma (el cielo de Esme Dev, su sello). */
  edicionAhora: (): Edicion => (isElectron() && window.daimon!.edicionActual === 'esme-dev' ? 'esme-dev' : 'esme'),
}
