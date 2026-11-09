// Lo que espera tu decisión al final de una conversación (P0-1, esquema https://example.invalid/doc,
// «Te lo da»): se decide ahí mismo, sin ir al Taller. Un permiso o un fallo; lo que cambió en una copia de tu carpeta,
// para aplicarlo (y, aplicado, deshacerlo); o, sin carpeta, lo que escribió en su carpeta nueva, para abrirla o guardarla
// como proyecto. El diff línea a línea, el consejo y la rama siguen en el Taller. Puro: lo pinta v1/Documento.tsx.
import type { TareaTaller } from '../lib/bridge'
import { nombreDeCarpeta } from '../lib/carpeta-de-trabajo'
import { llevable, porAplicar } from './asuntos'

export type Cierre =
  | { tipo: 'permiso' }
  | { tipo: 'fallo' }
  | { tipo: 'aplicar'; ficheros: number; mas: number; menos: number; carpeta: string; consejo: 'revisando' | 'bloqueado' | null }
  | { tipo: 'aplicada'; ficheros: number; carpeta: string }
  | { tipo: 'rama'; rama: string; commit: string | null }
  | { tipo: 'exportada'; destino: string }
  | { tipo: 'nueva'; ficheros: number }

/** Adónde van sus cambios, por su nombre: tu carpeta o tu repositorio. */
const carpetaDe = (t: TareaTaller): string => nombreDeCarpeta(t.carpeta ?? t.copia?.destino ?? t.copia?.repo ?? 'tu carpeta')

export function cierreDe(t: TareaTaller): Cierre | null {
  if (t.estado === 'esperando' && t.permiso) return { tipo: 'permiso' }
  if (t.estado === 'error') return t.relevoA ? null : { tipo: 'fallo' }
  const a = t.aplicada
  if (a?.modo === 'carpeta') return { tipo: 'aplicada', ficheros: a.ficheros, carpeta: carpetaDe(t) }
  if (a?.modo === 'rama') return { tipo: 'rama', rama: t.copia?.rama ?? 'su rama', commit: a.commit?.slice(0, 7) ?? null }
  if (a?.modo === 'exportada') return { tipo: 'exportada', destino: a.destino ?? '' }
  const c = t.cambios
  if (porAplicar(t) && c) {
    const consejo = t.consejo?.estado === 'revisando' || t.consejo?.estado === 'bloqueado' ? t.consejo.estado : null
    return { tipo: 'aplicar', ficheros: c.ficheros, mas: c.mas, menos: c.menos, carpeta: carpetaDe(t), consejo }
  }
  if (t.estado === 'lista' && c?.ficheros && !llevable(t)) return { tipo: 'nueva', ficheros: c.ficheros }
  return null
}
