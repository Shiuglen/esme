// La sesión de un sitio que no comparte disco con tu ordenador (un servidor por SSH, un sandbox en la nube): un espejo.
//
// La copia de tu ordenador sigue siendo la de verdad. Al preparar, viaja entera (un tar de su estado, sin lo ignorado) a
// una carpeta temporal del sitio, que lleva su propio git para saber qué cambió. Antes de cada orden sube lo que cambió
// aquí desde la última vez; después, lo que la orden cambió allí vuelve como parche y se aplica aquí. Si los dos tocaron el
// mismo fichero a la vez, gana lo tuyo (y en la siguiente orden sube). Así ver, aplicar y deshacer no cambian.
import { posix } from 'node:path'
import { GIT_NEUTRO, Git, Marcas, aplicarEnLocal } from './disco'
import { citar, rutaRelativa, type CopiaLocal, type Ejecutado, type Sesion } from './lugar'
import { correrReal, type Correr } from './proceso'

/** Por dónde se habla con el sitio: un script de shell POSIX, con lo que va por su entrada. `salida` es solo lo que la
 *  orden escribió en su salida estándar; `error`, lo de la de errores (o lo que dijo el transporte). */
export type Canal = {
  correr(script: string, o?: { entrada?: string | Uint8Array; plazoMs?: number; senal?: AbortSignal }): Promise<Ejecutado & { error?: string }>
  cerrar(): Promise<void>
  /** Lo que el transporte dice de un fallo, en palabras para ti («el servidor no está en tus known_hosts…»). */
  explicar?(error: string): string | null
}

const GIT = ['git', ...GIT_NEUTRO].map(citar).join(' ')
const LOTE = 200   // rutas por orden: ni la línea de órdenes ni el tar crecen sin tope
const BASE = /^\/[^\n\0]*\/esme-[A-Za-z0-9]{8}$/
const PLAZO_INTERNO = 10 * 60_000

export async function sesionRemota(o: { clase: 'ssh' | 'nube'; canal: Canal; copia: CopiaLocal; carpeta?: string; correrProceso?: Correr
  nota?(salida: string): string | null }): Promise<Sesion> {
  const { canal, copia } = o
  const git = new Git(copia.ruta, o.correrProceso ?? correrReal)
  const marcas = new Marcas(git)
  const pedir = async (que: string, script: string, x: { entrada?: string | Uint8Array } = {}): Promise<string> => {
    const r = await canal.correr(script, { ...x, plazoMs: PLAZO_INTERNO, ...(copia.senal ? { senal: copia.senal } : {}) })
    if (r.codigo === 0) return r.salida
    const crudo = (r.error?.trim() || r.salida.trim() || r.motivo || `código ${r.codigo}`).slice(-600)
    throw new Error(`${que}: ${canal.explicar?.(crudo) ?? crudo}`)
  }

  const plantilla = o.carpeta ? citar(posix.join(o.carpeta, 'esme-XXXXXXXX')) : '"${TMPDIR:-/tmp}/esme-XXXXXXXX"'
  const base = (await pedir('No pude crear la carpeta temporal en el sitio', `mktemp -d ${plantilla}`)).trim().split('\n').pop() ?? ''
  if (!BASE.test(base)) { await marcas.cerrar(); await canal.cerrar(); throw new Error(`El sitio devolvió una carpeta temporal rara: «${base.slice(0, 120)}».`) }
  const dir = `${base}/copia`, fichEntorno = `${base}/entorno`
  const borrarBase = () => canal.correr(`rm -rf -- ${citar(base)}`, { plazoMs: 60_000 }).catch(() => undefined)

  let ultimo: string   // el estado de tu copia que el sitio ya tiene
  try {
    ultimo = await marcas.foto()
    await pedir('No pude llevar la copia al sitio',
      `command -v git >/dev/null 2>&1 && command -v tar >/dev/null 2>&1 || { echo 'El sitio necesita git y tar.' >&2; exit 3; }\n`
      + `mkdir ${citar(dir)} && cd ${citar(dir)} && tar -xf - && ${GIT} init -q && ${GIT} add -A -f && ${GIT} commit -q --allow-empty -m base`,
      { entrada: await marcas.tar(ultimo) })
    // lo declarado, en un fichero que solo tú lees allí: en los argumentos lo vería cualquiera con `ps`
    const lineas = Object.entries(copia.entorno).map(([k, v]) => `export ${k}=${citar(v)}\n`).join('')
    if (lineas) await pedir('No pude dejar el entorno en el sitio', `umask 077 && cat > ${citar(fichEntorno)}`, { entrada: lineas })
  } catch (e) { await borrarBase(); await canal.cerrar(); await marcas.cerrar(); throw e }

  /** Sube lo que cambió aquí desde la última vez: los ficheros enteros (gana lo tuyo) y lo borrado. */
  const llevar = async () => {
    const ahora = await marcas.foto()
    if (ahora === ultimo) return
    const { escritos, borrados } = await marcas.cambiados(ultimo, ahora)
    for (let i = 0; i < escritos.length; i += LOTE)
      await pedir('No pude subir tus cambios', `cd ${citar(dir)} && tar -xf -`, { entrada: await marcas.tar(ahora, escritos.slice(i, i + LOTE)) })
    for (let i = 0; i < borrados.length; i += LOTE)
      await pedir('No pude borrar en el sitio', `cd ${citar(dir)} && rm -f -- ${borrados.slice(i, i + LOTE).map(citar).join(' ')}`)
    await pedir('No pude marcar el sitio', `cd ${citar(dir)} && ${GIT} add -A && ${GIT} commit -q --allow-empty -m llevar`)
    ultimo = ahora
  }
  /** Trae lo que cambió allí y lo aplica aquí. Devuelve el parche y lo que no entró (porque lo cambiaste tú a la vez). */
  const traer = async (): Promise<{ parche: string; aviso?: string }> => {
    const parche = await pedir('No pude traer los cambios', `cd ${citar(dir)} && ${GIT} add -A && ${GIT} diff --cached --binary --full-index --no-renames HEAD && ${GIT} commit -q --allow-empty -m traer >/dev/null`)
    if (!parche.trim()) return { parche: '' }
    const a = await aplicarEnLocal(git, parche)
    if (!a.ok) return { parche, aviso: `[Esme] Lo que la orden cambió en el sitio no se pudo traer a la copia: ${a.mensaje}` }
    ultimo = await marcas.tras(ultimo, parche, a.excluidos)
    return { parche, ...(a.excluidos.length ? { aviso: `[Esme] Cambiaste ${a.excluidos.join(', ')} mientras la orden corría: se queda tu versión.` } : {}) }
  }

  // una orden detrás de otra: subir, correr y traer no se pueden cruzar
  let cola: Promise<unknown> = Promise.resolve()
  const enFila = <T>(f: () => Promise<T>): Promise<T> => { const p = cola.then(f, f); cola = p.catch(() => undefined); return p }
  const en = (ruta: string) => { const r = rutaRelativa(ruta); return r === '.' ? dir : `${dir}/${r}` }
  let cerrada = false

  return {
    clase: o.clase, montada: false,
    ejecutar: (orden, x = {}) => enFila(async () => {
      await llevar()
      const plazoMs = x.plazoMs ?? 120_000
      // lo que la orden pide además (CI=1…) va en el script; las credenciales, solo por el fichero de entorno
      const extra = Object.entries(x.entorno ?? {}).filter(([k]) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(k) && !(k in copia.entorno))
        .map(([k, v]) => `export ${k}=${citar(v)}\n`).join('')
      const script = `cd ${citar(en(x.cwd ?? '.'))} || exit 1\n[ -f ${citar(fichEntorno)} ] && . ${citar(fichEntorno)}\n${extra}exec 2>&1\n`
        + `exec timeout -s KILL ${Math.max(1, Math.ceil(plazoMs / 1000))} sh -c ${citar(orden)}`
      const t0 = Date.now()
      const r = await canal.correr(script, { plazoMs: plazoMs + 15_000, ...(x.senal ?? copia.senal ? { senal: x.senal ?? copia.senal } : {}) })
      const tiempo = (r.codigo === 137 || r.codigo === 124) && Date.now() - t0 >= plazoMs - 1000
      let salida = r.salida
      if (r.codigo === 255 && r.error && o.clase === 'ssh') salida += `\n${canal.explicar?.(r.error) ?? r.error}`
      // lo que haya hecho la orden (también si falló o se cortó) vuelve a tu copia
      const t = await traer().catch((e: Error) => ({ parche: '', aviso: `[Esme] ${e.message}` }))
      const nota = o.nota?.(salida)
      salida = [salida.trimEnd(), t.aviso, nota].filter(Boolean).join('\n')
      return tiempo ? { codigo: null, salida, motivo: 'tiempo' } : { codigo: r.codigo, salida, ...(r.motivo ? { motivo: r.motivo } : {}) }
    }),
    leer: (ruta) => enFila(async () => pedir(`No pude leer «${ruta}»`, `cat -- ${citar(en(ruta))}`)),
    escribir: (ruta, datos) => enFila(async () => {
      const p = en(ruta)
      await pedir(`No pude escribir «${ruta}»`, `mkdir -p -- ${citar(posix.dirname(p))} && cat > ${citar(p)}`, { entrada: datos })
    }).then(() => undefined),
    listar: (ruta) => enFila(async () => (await pedir(`No pude listar «${ruta}»`, `cd ${citar(en(ruta))} && ls -1Ap`)).split('\n').filter(Boolean).sort()),
    traerCambios: () => enFila(async () => (await traer()).parche),
    async cerrar() {
      if (cerrada) return
      cerrada = true
      try { await enFila(() => traer()).catch(() => undefined) }
      finally { await borrarBase(); await canal.cerrar().catch(() => undefined); await marcas.cerrar() }
    },
  }
}
