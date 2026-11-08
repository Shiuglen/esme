// La prueba de cuenta de Esme («Tus cuentas › Comprobar»). Los demás motores se prueban abriéndolos y haciéndoles una
// pregunta de una palabra (sesion-acp.ts → probarCuenta); Esme no tiene programa que abrir, pero sí modelos que pueden
// fallar: una clave revocada, una cuenta sin saldo. Antes se daba por «lista» sin preguntar a nadie («respondió en 0,0 s»):
// ahora pregunta de verdad, con el mismo gasto (una palabra) y la misma lectura de los fallos que el resto.
import type { EstadoCuenta } from '../motores/sesion-acp'
import { cuotaAgotada, necesitaSesion } from '../taller/fallos'
import { modeloDeId } from './modelos'

/** Pregunta una palabra a un modelo; lanza si falla. */
export type Preguntar = (modeloId: string, senal: AbortSignal) => Promise<unknown>

/** Prueba el primer modelo de Esme; si su cuenta está agotada, el primero de otro proveedor (como hace el Taller al
 *  trabajar). `modelo` en la respuesta, como en los demás motores, solo cuando hubo que cambiar de cuenta. */
export async function probarEsme(modelos: readonly { id: string }[], preguntar: Preguntar, sinProveedor: string, plazoMs = 30_000, ahora = Date.now): Promise<EstadoCuenta> {
  if (!modelos.length) return { estado: 'entrar', motivo: sinProveedor, metodos: [] }
  const inicio = ahora()
  const intentar = async (id: string) => {
    const c = new AbortController()
    const reloj = setTimeout(() => c.abort(), plazoMs)
    try { await preguntar(id, c.signal) } catch (e) {
      throw c.signal.aborted ? new Error(`El modelo no respondió en ${Math.round(plazoMs / 1000)} s.`) : e
    } finally { clearTimeout(reloj) }
  }
  const primero = modelos[0].id
  try {
    try { await intentar(primero) } catch (e) {
      if (!cuotaAgotada(mensaje(e))) throw e
      const proveedor = modeloDeId(primero).proveedor
      const otro = modelos.find((m) => modeloDeId(m.id).proveedor !== proveedor)
      if (!otro) throw e
      await intentar(otro.id)
      return { estado: 'lista', ms: ahora() - inicio, modelo: otro.id }
    }
    return { estado: 'lista', ms: ahora() - inicio }
  } catch (e) {
    const motivo = mensaje(e)
    if (cuotaAgotada(motivo)) return { estado: 'sin-cuota', motivo }
    if (necesitaSesion(motivo) || /invalid (x-)?api[ -]?key|incorrect api key|\b401\b|\b403\b/i.test(motivo)) return { estado: 'entrar', motivo, metodos: [] }
    return { estado: 'no-arranca', motivo }
  }
}

const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e))
