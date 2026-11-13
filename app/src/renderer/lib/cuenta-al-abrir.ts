// La cuenta al abrir Esme (spec 2026-10-31-esme-dev-y-faro): Esme la propone una vez, con las entradas que tu Faro tiene
// de verdad (Google, Apple, GitHub, tu correo, una passkey), y se puede saltar. Si tu Faro la pide siempre
// (FARO_CUENTA_OBLIGATORIA), no se puede saltar; pero un Faro que no responde nunca deja a nadie fuera de su Esme.
import type { EntradaFaro, InfoFaro, VistaCuenta } from './faro'

export type ModoPuerta = 'nada' | 'propone' | 'obliga'
const CLAVE = 'esme:cuenta-al-abrir-v1'

/** Si al abrir Esme se propone la cuenta, y cómo. `vista`: ya la cerró antes (o ya entró alguna vez); `abierta`: está
 *  en pantalla ahora (sigue hasta que la cierres o entres, aunque el Faro deje de responder mientras tanto). */
export function modoPuerta(o: { cuenta: VistaCuenta | null; info: InfoFaro | null; vista: boolean; abierta: boolean }): ModoPuerta {
  const { cuenta, info } = o
  if (!cuenta || cuenta.estado === 'sin-faro' || cuenta.estado === 'dentro') return 'nada'
  if (info?.obligatoria) return 'obliga'
  if (o.abierta) return 'propone'
  // Esperando un código que se pidió desde Ajustes: la propuesta no se mete por medio.
  if (!info || o.vista || cuenta.estado === 'esperando') return 'nada'
  return 'propone'
}

type Marca = Extract<EntradaFaro, 'google' | 'apple' | 'github'>
/** Las de marca van como botones; el correo y la passkey se hacen en la misma página del Faro, así que van juntos. */
export function entradasDe(info: InfoFaro): { marcas: Marca[]; correo: boolean; passkey: boolean } {
  return {
    marcas: info.entradas.filter((e): e is Marca => e === 'google' || e === 'apple' || e === 'github'),
    correo: info.entradas.includes('correo'),
    passkey: info.entradas.includes('passkey'),
  }
}

export const leerPuertaVista = (): boolean => { try { return localStorage.getItem(CLAVE) === 'vista' } catch { return false } }
export const guardarPuertaVista = (): void => { try { localStorage.setItem(CLAVE, 'vista') } catch { /* sin almacenamiento: vale para esta sesión */ } }
