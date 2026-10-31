// El registro de un proyecto: su eventos.jsonl, con el MISMO sobre y la MISMA cadena de huellas que el contrato de
// sesiones del kit (estandar/sesion.spec.yaml de esme-platform). Así un proyecto se copia, se muda a otra máquina o se
// lee en el teléfono con las mismas reglas que una sesión:
//   1. solo se añade: cada línea guarda la huella de todo lo anterior (h(k) = sha256(h(k-1) + "\n" + línea k)), y una
//      línea cambiada, quitada o movida se nota (se dice dónde);
//   2. un solo escritor: la primera línea es un `dueno` (el aparato que ejecuta el proyecto) y solo él escribe; cada
//      `dueno` nuevo sube la época, y lo que llega con una época vieja (el portátil que despierta tras la mudanza) se
//      rechaza;
//   3. lo que se lee es lo que se escribió: una última línea cortada por un apagón se deja fuera y se dice, y un tipo que
//      no se conoce se conserva (el reductor no lo aplica).
// El kit todavía no publica su lector de sesiones (está en su rama `sesiones`); el día que lo haga, este fichero puede
// ser su envoltorio. La prueba de compatibilidad (registro.test.ts) lee un registro sellado por el código del kit y
// exige las mismas líneas, byte a byte.
// Aquí solo hay texto que entra y texto que sale: el fichero en disco es almacen.ts.
import { createHash } from 'node:crypto'
import type { EventoLeido, EventoProyecto } from './modelo'

export const GENESIS = '0'.repeat(64)
export const EPOCA_INICIAL = 1
/** Las claves del sobre: ningún evento puede usarlas como campo. */
export const CLAVES_SOBRE = ['n', 'epoca', 'de', 'ts', 'ant'] as const
/** Los tipos que son del registro y no del proyecto: el reductor no los ve. */
export const TIPOS_REGISTRO = ['dueno', 'traspaso', 'cierre'] as const

/** Lo que el registro apunta de sí mismo: quién lo ejecuta, a quién se muda y cuándo se cierra. */
export type EventoRegistro =
  | { tipo: 'dueno'; sesion?: string; origen?: string }
  | { tipo: 'traspaso'; a: string; motivo?: string }
  | { tipo: 'cierre'; motivo?: string }

export type Sellable = (EventoProyecto | EventoRegistro) & { ts?: number }

/** Por dónde va la cadena: lo que hace falta para escribir la línea siguiente. */
export type Cadena = { n: number; cabeza: string; epoca: number; dueno: string | null; cerrada: boolean }
export const CADENA_VACIA: Cadena = Object.freeze({ n: 0, cabeza: GENESIS, epoca: 0, dueno: null, cerrada: false })

export type Problema = { linea: number; problema: string }

export type Lectura = {
  /** Los eventos del proyecto aceptados, en orden, con su número y su hora (los del registro van aparte). */
  eventos: EventoLeido[]
  /** El id que puso el primer `dueno` (el del proyecto). */
  sesion: string | null
  /** Por dónde va la cadena, para seguir escribiendo. */
  cadena: Cadena
  /** A quién se está mudando (un `traspaso` sin el `dueno` que llega todavía). */
  mudandose: string | null
  /** Si la última línea se cortó a medias: se deja fuera. */
  cortada: boolean
  /** Hasta qué carácter vale el texto (sin la línea cortada). */
  aceptado: number
  problemas: Problema[]
  valida: boolean
}

/** La huella de una línea, encerrando la de todo lo anterior. */
export function huella(anterior: string, linea: string): string {
  return createHash('sha256').update(`${anterior}\n${linea}`, 'utf8').digest('hex')
}

/** Le pone el sobre a un evento y devuelve la línea que se escribe (sin salto) y la cadena que queda. Comprueba lo del
 *  escritor: lo primero es un `dueno`, después solo escribe el dueño, y tras un `cierre` solo cabe un `dueno`. */
export function sellar(c: Cadena, evento: Sellable, de: string): { linea: string; cadena: Cadena } {
  if (typeof evento?.tipo !== 'string' || !evento.tipo) throw new Error('Un evento necesita su «tipo».')
  if (typeof de !== 'string' || !de) throw new Error('Hace falta el aparato que escribe («de»).')
  for (const k of ['n', 'epoca', 'de', 'ant']) if (k in evento) throw new Error(`«${k}» es del sobre: un evento no puede usarlo como campo.`)
  const { ts, ...cuerpo } = evento
  if (ts !== undefined && !Number.isFinite(ts)) throw new Error('La hora («ts») tiene que ser un número.')
  let { epoca, dueno, cerrada } = c
  if (evento.tipo === 'dueno') { epoca += 1; dueno = de; cerrada = false }
  else {
    if (dueno === null) throw new Error('Lo primero que se apunta en un registro es un `dueno`.')
    if (cerrada) throw new Error('El proyecto está cerrado: solo cabe un `dueno` que lo reabra.')
    if (de !== dueno) throw new Error(`«${de}» no es el dueño del proyecto (lo es «${dueno}»): solo el dueño escribe.`)
    if (evento.tipo === 'cierre') cerrada = true
  }
  // el orden de las claves es el del kit: n, epoca, de, ts, ant y después el evento
  const linea = JSON.stringify({ n: c.n, epoca, de, ...(ts !== undefined ? { ts } : {}), ant: c.cabeza, ...cuerpo })
  return { linea, cadena: { n: c.n + 1, cabeza: huella(c.cabeza, linea), epoca, dueno, cerrada } }
}

const HEX64 = /^[0-9a-f]{64}$/

/** Lee un registro entero y comprueba la cadena, los números y el escritor. Nunca lanza: lo que no cuadra va en
 *  `problemas`. Lo que no casa con la cadena se queda dentro (no se sabe qué línea cambió); lo escrito por quien no era
 *  el dueño, con una época vieja o tras el cierre, se rechaza. */
export function leer(texto: string): Lectura {
  const eventos: EventoLeido[] = []
  const problemas: Problema[] = []
  let h = GENESIS, k = 0, epoca = 0, dueno: string | null = null, cerrada = false, sesion: string | null = null
  let mudandose: string | null = null, cortada = false, aceptado = texto.length, ultimoTs = 0, desfase = 0
  let inicio = texto.charCodeAt(0) === 0xfeff ? 1 : 0
  while (inicio < texto.length) {
    let fin = texto.indexOf('\n', inicio)
    const ultima = fin === -1
    if (ultima) fin = texto.length
    let cruda = texto.slice(inicio, fin)
    if (cruda.endsWith('\r')) cruda = cruda.slice(0, -1)
    const siguiente = fin + 1
    if (cruda.trim() === '') { inicio = siguiente; continue }   // las líneas en blanco no son líneas
    let o: Record<string, unknown> | null = null, rota = false
    try { const v: unknown = JSON.parse(cruda); if (v && typeof v === 'object' && !Array.isArray(v)) o = v as Record<string, unknown> } catch { rota = true }
    if (rota && ultima) { cortada = true; aceptado = inicio; break }   // un apagón a mitad de escribir
    const p = (problema: string) => problemas.push({ linea: k, problema })
    if (!o || typeof o.tipo !== 'string') p(rota ? 'la línea está rota (no es JSON)' : 'no es un evento: le falta «tipo»')
    else if (!Number.isInteger(o.n) || !Number.isInteger(o.epoca) || typeof o.de !== 'string' || !o.de || typeof o.ant !== 'string' || !HEX64.test(o.ant)
      || (o.ts !== undefined && !Number.isFinite(o.ts))) p('el sobre está roto')
    else {
      // una sola explicación por problema: después se sigue desde lo que dice la línea (como el kit)
      if (o.n !== k + desfase) { p(`es la línea ${k} y dice ser la ${o.n as number}: falta, sobra o se movió alguna línea`); desfase = (o.n as number) - k; h = o.ant as string }
      else if (o.ant !== h) { p(`la huella no casa: cambió alguna línea antes de la ${k} (o el «ant» de esta)`); h = o.ant as string }
      const e = o.epoca as number, de = o.de as string
      let regla: string | null = null
      if (o.tipo === 'dueno') { if (e <= epoca) regla = `un dueño tiene que subir la época: va por la ${epoca} y este dice ${e}` }
      else if (dueno === null) regla = 'la primera línea tiene que ser un `dueno`'
      else if (e < epoca) regla = `época vieja: la ${e}, y el proyecto va por la ${epoca} («${de}» escribió después de dejar de ser el dueño)`
      else if (e > epoca) regla = `la época ${e} no la abrió ningún dueño`
      else if (de !== dueno) regla = `«${de}» no es el dueño de la época ${epoca} (lo es «${dueno}»)`
      else if (cerrada) regla = 'tras el cierre solo cabe un `dueno` que lo reabra'
      if (regla) p(regla)
      else {
        const ts = typeof o.ts === 'number' ? o.ts : ultimoTs
        ultimoTs = Math.max(ultimoTs, ts)
        if (o.tipo === 'dueno') {
          epoca = e; dueno = de; cerrada = false; mudandose = null
          if (sesion === null && typeof o.sesion === 'string' && o.sesion) sesion = o.sesion
        } else if (o.tipo === 'traspaso') mudandose = typeof o.a === 'string' ? o.a : null
        else if (o.tipo === 'cierre') cerrada = true
        else {
          const { n: _n, epoca: _e, de: _d, ant: _a, ts: _t, ...cuerpo } = o
          eventos.push({ ...(cuerpo as EventoProyecto), n: k, ts })
        }
      }
    }
    h = huella(h, cruda)
    k++
    inicio = siguiente
  }
  return { eventos, sesion, cadena: { n: k, cabeza: h, epoca, dueno, cerrada }, mudandose, cortada, aceptado, problemas, valida: problemas.length === 0 }
}
