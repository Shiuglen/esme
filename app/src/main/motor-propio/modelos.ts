// Los modelos con los que Esme trabaja: los que admiten herramientas, de los proveedores que puedes usar (tus claves), lo
// gratis primero. Ids «proveedor/modelo»: con ellos el Taller sabe pasar a otro proveedor cuando una cuenta se agota
// (gratis.ts). Lo que el catálogo dice que es gratis lleva la marca aunque su nombre no lo diga: si no, el Taller nunca
// saltaría a ello, y la disponibilidad dependería de cómo se llama un modelo.
import type { ProveedorCatalogo } from '../catalogo/modelsdev'
import { GRATIS } from '../taller/gratis'

export const MARCA_GRATIS = '#gratis'
const MAX = 40

export function modelosParaEsme(catalogo: ProveedorCatalogo[], usable: (proveedor: string) => boolean): { id: string; nombre: string }[] {
  const todos = catalogo.filter((p) => usable(p.id)).flatMap((p) => p.modelos.filter((m) => m.herramientas).map((m) => {
    const gratis = m.gratis || GRATIS.test(m.id)
    return { id: `${p.id}/${m.id}${gratis && !GRATIS.test(m.id) ? MARCA_GRATIS : ''}`, nombre: `${m.nombre}${gratis ? ' (gratis)' : ''} · ${p.nombre}`, gratis, contexto: m.contexto }
  }))
  return todos.sort((a, b) => Number(b.gratis) - Number(a.gratis) || b.contexto - a.contexto).slice(0, MAX).map(({ id, nombre }) => ({ id, nombre }))
}

/** «openrouter/qwen/qwen3-coder:free» → openrouter + «qwen/qwen3-coder:free»; la marca de gratis no viaja al proveedor. */
export function modeloDeId(id: string): { proveedor: string; modelo: string } {
  const i = id.indexOf('/')
  return { proveedor: id.slice(0, i), modelo: id.slice(i + 1).replace(MARCA_GRATIS, '') }
}
