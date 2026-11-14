// GitHub por su API REST, con `fetch` inyectado (las pruebas usan una API falsa). Leer una PR pública no pide token; una
// privada, y publicar, sí. Publicar solo pasa cuando la persona lo pide con `publicar(id)`: nunca solo.
import type { HallazgoValido } from './hallazgos'

export type RefPR = { dueño: string; repo: string; numero: number }
export type PR = {
  ref: RefPR
  titulo: string
  cuerpo: string
  autor: string
  /** de dónde se clona cada lado (una PR desde un fork trae la cabeza en otro repo; refs/pull/N/head siempre vale) */
  clonBase: string
  /** el punto de partida real del diff (merge-base), no la punta de la rama base */
  base: string
  cabeza: string
  diff: string
  /** el cuerpo y los mensajes de los commits: dicen quién la escribió (autoria.ts) */
  textos: string[]
}
type Fetch = typeof fetch
export type OpcionesGitHub = { fetch: Fetch; token?: string | null; api?: string }

const API = 'https://api.github.com'

/** «https://github.com/dueño/repo/pull/12» (con o sin lo que venga detrás) → su referencia, o null. */
export function leerUrlPR(url: string): RefPR | null {
  const m = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)(?:[/?#].*)?$/.exec(url.trim())
  return m ? { dueño: m[1], repo: m[2].replace(/\.git$/, ''), numero: Number(m[3]) } : null
}

const cabeceras = (o: OpcionesGitHub, accept = 'application/vnd.github+json'): Record<string, string> => ({
  Accept: accept, 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'Esme',
  ...(o.token ? { Authorization: `Bearer ${o.token}` } : {}),
})

async function pedir(o: OpcionesGitHub, ruta: string, init: { accept?: string; method?: string; body?: unknown } = {}): Promise<Response> {
  const r = await o.fetch(`${o.api ?? API}${ruta}`, {
    method: init.method ?? 'GET',
    headers: { ...cabeceras(o, init.accept), ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    ...(init.body ? { body: JSON.stringify(init.body) } : {}),
  })
  if (r.ok) return r
  const texto = await r.text().catch(() => '')
  if (r.status === 404) throw new Error(o.token ? 'GitHub no encuentra esa PR (o tu cuenta no la puede ver).' : 'GitHub no encuentra esa PR. Si el repositorio es privado, conecta tu cuenta de GitHub (gh auth login) o guarda una clave de GitHub.')
  if (r.status === 401) throw new Error('GitHub no acepta la clave: está caducada o no vale.')
  if (r.status === 403 || r.status === 429) throw new Error(`GitHub dice que no ahora (${r.status}): ${/rate limit/i.test(texto) ? 'se acabó el cupo de peticiones; con una cuenta conectada hay más.' : 'falta permiso.'}`)
  if (r.status === 422) throw new Error(`GitHub no aceptó la revisión: ${texto.slice(0, 300)}`)
  throw new Error(`GitHub respondió ${r.status}.`)
}

/** Todo lo que hace falta de una PR para revisarla. */
export async function leerPR(ref: RefPR, o: OpcionesGitHub): Promise<PR> {
  const base = `/repos/${ref.dueño}/${ref.repo}`
  const pr = await (await pedir(o, `${base}/pulls/${ref.numero}`)).json() as {
    title?: string; body?: string | null; user?: { login?: string }
    base: { sha: string; repo: { clone_url: string } }; head: { sha: string }
  }
  const diff = await (await pedir(o, `${base}/pulls/${ref.numero}`, { accept: 'application/vnd.github.diff' })).text()
  let commits: { commit?: { message?: string } }[] = []
  try { commits = await (await pedir(o, `${base}/pulls/${ref.numero}/commits?per_page=100`)).json() as typeof commits } catch { /* sin los commits solo se pierde saber el autor */ }
  let mergeBase = pr.base.sha
  try {
    const c = await (await pedir(o, `${base}/compare/${pr.base.sha}...${pr.head.sha}`)).json() as { merge_base_commit?: { sha?: string } }
    mergeBase = c.merge_base_commit?.sha ?? mergeBase
  } catch { /* la punta de la base vale de aproximación */ }
  return {
    ref, titulo: pr.title ?? '', cuerpo: pr.body ?? '', autor: pr.user?.login ?? '',
    clonBase: pr.base.repo.clone_url, base: mergeBase, cabeza: pr.head.sha, diff,
    textos: [pr.body ?? '', ...commits.map((c) => c.commit?.message ?? '')],
  }
}

export const PIE = '— Revisión generada por Esme: las pruebas corrieron en la base y en la cabeza, y cada comentario apunta a una línea que existe en este diff.'

/** El comentario de un hallazgo, tal como queda en la línea. */
export function comentarioDe(h: HallazgoValido): string {
  return [
    `**${h.severidad === 'alta' ? 'Importante' : h.severidad === 'media' ? 'A revisar' : 'Menor'}:** ${h.problema}`,
    h.porque && `Por qué: ${h.porque}`,
    h.sugerencia && `Sugerencia: ${h.sugerencia}`,
    h.confianza === 'alta' ? `_Lo vieron ${h.revisores.join(' y ')}, de laboratorios distintos._` : `_Lo vio ${h.revisores.join(', ')}._`,
    h.confirmadoPorLaPrueba ? `_La prueba lo confirma: falla ${h.confirmadoPorLaPrueba.join(', ')}._` : '',
    h.contradiceLaPrueba ? `_Ojo: ${h.contradiceLaPrueba}_` : '',
  ].filter(Boolean).join('\n\n')
}

/** Publica la revisión con un comentario por hallazgo, cada uno en su línea de la cabeza. Devuelve su enlace. */
export async function publicarRevision(ref: RefPR, r: { cabeza: string; resumen: string; hallazgos: HallazgoValido[] }, o: OpcionesGitHub): Promise<{ url: string | null }> {
  if (!o.token) throw new Error('Para publicar en GitHub hace falta tu cuenta: conéctala con gh auth login o guarda una clave de GitHub.')
  const body = {
    commit_id: r.cabeza,
    event: 'COMMENT',
    body: `${r.resumen}\n\n${PIE}`,
    comments: r.hallazgos.map((h) => ({ path: h.fichero, line: h.linea, side: 'RIGHT', body: comentarioDe(h) })),
  }
  const res = await pedir(o, `/repos/${ref.dueño}/${ref.repo}/pulls/${ref.numero}/reviews`, { method: 'POST', body })
  const j = await res.json().catch(() => ({})) as { html_url?: string }
  return { url: j.html_url ?? null }
}
