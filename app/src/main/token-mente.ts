// El token de la mente: el mismo en toda la sesión (127.0.0.1:47321 lo exige en cada llamada) y guardado en el llavero
// para que tus otras IAs la encuentren después. Si el llavero falla al leer o al guardar, el arranque sigue con el token en
// memoria: el 7-nov un llavero sin cifrado hacía lanzar a esta función dentro de whenReady y el cerebro no se encendía nunca.
// Un token guardado que ahora no se puede leer (el llavero de tu escritorio aún cerrado, una sesión sin D-Bus) no se pisa:
// esta sesión usa uno propio y el guardado sigue ahí para la próxima. El 12-nov se pisaba, y tus otras IAs se quedaban con
// la llave vieja.
import { randomBytes } from 'node:crypto'

export interface LlaveroToken {
  get(id: 'mente'): string | undefined
  set(id: 'mente', valor: string): void
  has(id: 'mente'): boolean
}

export function crearTokenMente(llavero: LlaveroToken): () => string {
  let token: string | undefined
  return () => {
    if (token) return token
    try { token = llavero.get('mente') } catch (e) {
      console.error('[mente] no se pudo leer su token del llavero:', e instanceof Error ? e.message : e)
    }
    if (token) return token
    token = randomBytes(32).toString('hex')
    if (guardado(llavero)) {
      console.error('[mente] su token está guardado pero ahora no se puede leer: esta sesión usa otro y el guardado no se toca')
      return token
    }
    try { llavero.set('mente', token) } catch (e) {
      console.error('[mente] su token no se pudo guardar; vale para esta sesión:', e instanceof Error ? e.message : e)
    }
    return token
  }
}

const guardado = (llavero: LlaveroToken): boolean => { try { return llavero.has('mente') } catch { return false } }
