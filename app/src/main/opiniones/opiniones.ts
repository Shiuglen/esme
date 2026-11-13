// «Contar algo»: un fallo, una idea u otra cosa, al buzón del Faro (POST /v1/opiniones, spec 2026-10-31 Anexo A). Va con
// tu cuenta y con lo justo para entenderlo (tu versión, tu edición y tu sistema); nada de tu mente ni de tus ficheros.
export const TIPOS = ['fallo', 'idea', 'otro'] as const
export type TipoOpinion = (typeof TIPOS)[number]
export const MAXIMO_TEXTO = 8000
export type ResultadoOpinion = { ok: true; id: string } | { ok: false; motivo: string }

const RELOJ_MS = 15_000

export function crearOpiniones(d: {
  faro: () => string | null
  http: typeof fetch
  token: () => Promise<string | null>
  datos: () => { version: string; edicion: string; sistema: string }
}) {
  return {
    async enviar(o: unknown): Promise<ResultadoOpinion> {
      const p = (o && typeof o === 'object' ? o : {}) as { tipo?: unknown; texto?: unknown }
      if (!TIPOS.includes(p.tipo as TipoOpinion)) return { ok: false, motivo: 'Elige qué es: un fallo, una idea u otra cosa.' }
      const texto = typeof p.texto === 'string' ? p.texto.replace(/\u0000/g, '').trim() : ''
      if (!texto) return { ok: false, motivo: 'Cuéntalo con alguna palabra.' }
      if (texto.length > MAXIMO_TEXTO) return { ok: false, motivo: `Como mucho ${MAXIMO_TEXTO} caracteres: pártelo en dos.` }
      const faro = d.faro()
      if (!faro) return { ok: false, motivo: 'Falta la dirección del Faro: ponla en Ajustes › Cuenta.' }
      const token = await d.token().catch(() => null)
      if (!token) return { ok: false, motivo: 'Entra con tu cuenta para contar algo.' }
      let r: Response
      try {
        r = await d.http(`${faro}/v1/opiniones`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ tipo: p.tipo, texto, ...d.datos() }),
          signal: AbortSignal.timeout(RELOJ_MS),
        })
      } catch { return { ok: false, motivo: 'No se llega al Faro: lo que escribiste sigue aquí, prueba en un rato.' } }
      const cuerpo = await r.json().catch(() => null) as { id?: unknown; mensaje?: unknown } | null
      if (r.status === 201 && typeof cuerpo?.id === 'string' && cuerpo.id) return { ok: true, id: cuerpo.id }
      if (r.status === 429) return { ok: false, motivo: 'Has contado mucho en poco rato: prueba en un rato.' }
      if (r.status === 401) return { ok: false, motivo: 'Tu sesión caducó: vuelve a entrar y cuéntalo otra vez.' }
      if (r.status === 413) return { ok: false, motivo: 'Es demasiado largo para el buzón: pártelo en dos.' }
      if (typeof cuerpo?.mensaje === 'string' && cuerpo.mensaje) return { ok: false, motivo: cuerpo.mensaje }
      return { ok: false, motivo: r.ok ? 'El Faro no confirmó que lo recibiera: prueba otra vez.' : `El Faro respondió ${r.status}: prueba en un rato.` }
    },
  }
}
