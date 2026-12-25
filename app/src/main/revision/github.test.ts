import { describe, expect, it } from 'vitest'
import { PIE, leerPR, leerUrlPR, publicarRevision } from './github'
import type { HallazgoValido } from './hallazgos'

type Llamada = { url: string; method: string; headers: Record<string, string>; body?: unknown }

/** Una API de GitHub falsa: responde por ruta y apunta cada llamada. */
function apiFalsa(rutas: Record<string, (l: Llamada) => Response>) {
  const llamadas: Llamada[] = []
  const f = (async (url: string, init: RequestInit = {}) => {
    const l: Llamada = { url, method: init.method ?? 'GET', headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(String(init.body)) : undefined }
    llamadas.push(l)
    const ruta = url.replace('https://api.github.com', '')
    const clave = Object.keys(rutas).find((k) => {
      const [m, r] = k.split(' ')
      return m === l.method && r === ruta
    })
    if (!clave) return new Response('{"message":"Not Found"}', { status: 404 })
    return rutas[clave](l)
  }) as unknown as typeof fetch
  return { f, llamadas }
}
const json = (x: unknown) => new Response(JSON.stringify(x), { status: 200, headers: { 'content-type': 'application/json' } })

const PR_JSON = { title: 'Arregla la suma', body: 'Generated with [Claude Code](https://claude.com/claude-code)', user: { login: 'ana' },
  base: { sha: 'b'.repeat(40), repo: { clone_url: 'https://github.com/ana/calc.git' } }, head: { sha: 'c'.repeat(40) } }

describe('leerUrlPR', () => {
  it('lee la URL de una PR y rechaza lo demás', () => {
    expect(leerUrlPR('https://github.com/ana/calc/pull/12/files')).toEqual({ dueño: 'ana', repo: 'calc', numero: 12 })
    expect(leerUrlPR('https://github.com/ana/calc/issues/12')).toBeNull()
    expect(leerUrlPR('http://github.com/ana/calc/pull/12')).toBeNull()
    expect(leerUrlPR('https://github.com.malo.io/ana/calc/pull/12')).toBeNull()
  })
})

describe('leerPR', () => {
  it('trae la PR, su diff, los commits y la merge-base; sin token no manda Authorization', async () => {
    const { f, llamadas } = apiFalsa({
      'GET /repos/ana/calc/pulls/12': (l) => (l.headers.Accept === 'application/vnd.github.diff' ? new Response('diff --git a/x b/x\n') : json(PR_JSON)),
      'GET /repos/ana/calc/pulls/12/commits?per_page=100': () => json([{ commit: { message: 'uno\n\nCo-Authored-By: Claude <noreply@anthropic.com>' } }]),
      [`GET /repos/ana/calc/compare/${'b'.repeat(40)}...${'c'.repeat(40)}`]: () => json({ merge_base_commit: { sha: 'm'.repeat(40) } }),
    })
    const pr = await leerPR({ dueño: 'ana', repo: 'calc', numero: 12 }, { fetch: f })
    expect(pr).toMatchObject({ titulo: 'Arregla la suma', base: 'm'.repeat(40), cabeza: 'c'.repeat(40), diff: 'diff --git a/x b/x\n', clonBase: 'https://github.com/ana/calc.git' })
    expect(pr.textos[1]).toContain('Co-Authored-By: Claude')
    expect(llamadas.every((l) => !('Authorization' in l.headers))).toBe(true)
  })
  it('una privada sin token dice qué hacer', async () => {
    const { f } = apiFalsa({})
    await expect(leerPR({ dueño: 'ana', repo: 'secreto', numero: 1 }, { fetch: f })).rejects.toThrow(/gh auth login/)
  })
})

describe('publicarRevision', () => {
  const h: HallazgoValido = { fichero: 'src/suma.ts', linea: 3, severidad: 'alta', problema: 'Resta en vez de sumar', porque: 'rompe', sugerencia: 'usa +', revisores: ['GPT', 'Gemini'], confianza: 'alta' }
  it('una revisión con comentarios en línea y el pie de Esme', async () => {
    const { f, llamadas } = apiFalsa({ 'POST /repos/ana/calc/pulls/12/reviews': () => json({ html_url: 'https://github.com/ana/calc/pull/12#pullrequestreview-1' }) })
    const r = await publicarRevision({ dueño: 'ana', repo: 'calc', numero: 12 }, { cabeza: 'c'.repeat(40), resumen: 'Rompe 1 prueba.', hallazgos: [h] }, { fetch: f, token: 'token-falso-de-prueba' })
    expect(r.url).toContain('pullrequestreview')
    const b = llamadas[0].body as { event: string; body: string; commit_id: string; comments: { path: string; line: number; side: string; body: string }[] }
    expect(b.event).toBe('COMMENT')
    expect(b.body).toContain(PIE)
    expect(b.commit_id).toBe('c'.repeat(40))
    expect(b.comments).toEqual([expect.objectContaining({ path: 'src/suma.ts', line: 3, side: 'RIGHT' })])
    expect(b.comments[0].body).toContain('GPT y Gemini')
    expect(llamadas[0].headers.Authorization).toBe('Bearer token-falso-de-prueba')
  })
  it('sin token no publica ni llama', async () => {
    const { f, llamadas } = apiFalsa({})
    await expect(publicarRevision({ dueño: 'ana', repo: 'calc', numero: 12 }, { cabeza: 'c', resumen: '', hallazgos: [] }, { fetch: f, token: null })).rejects.toThrow(/cuenta/)
    expect(llamadas).toHaveLength(0)
  })
})
