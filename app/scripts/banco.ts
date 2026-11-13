// El banco de tareas de operador desde la línea de órdenes (src/main/banco/). Sin IA y sin gastar nada: prepara, examina y
// comprueba que cada tarea es un examen justo. Lo que pone a trabajar a una IA es el taller, no esto.
//
//   npx esbuild scripts/banco.ts --bundle --platform=node --format=esm --outfile=/tmp/banco.mjs
//   node /tmp/banco.mjs lista
//   node /tmp/banco.mjs oro [id…] --modulos app/node_modules --python <python del cerebro> [--paralelo 3]
//   node /tmp/banco.mjs preparar <id> <carpeta> --modulos …     (deja la tarea lista para una IA)
//   node /tmp/banco.mjs encargo <id>                            (lo que se le pide)
//   node /tmp/banco.mjs examinar <id> <carpeta> [--python …]    (el veredicto, en JSON)
// `--repo` es el repo de donde salen las tareas (por defecto, este): solo se lee con git, nunca se toca su árbol.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { encargoDe, leerBanco, resumen, type TareaBanco } from '../src/main/banco/banco'
import { examinar, prepararCopia, validarOro, type Entorno, type Oro } from '../src/main/banco/banco-io'
import TAREAS from '../src/main/banco/tareas.json'

const args = process.argv.slice(2)
const opcion = (n: string): string | undefined => { const i = args.indexOf(`--${n}`); return i >= 0 ? args.splice(i, 2)[1] : undefined }
const repo = resolve(opcion('repo') ?? execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim())
const modulos = opcion('modulos'), python = opcion('python'), paralelo = Number(opcion('paralelo') ?? 1)
const e: Entorno = { repo, ...(modulos ? { modulos: resolve(modulos) } : {}), ...(python ? { python } : {}) }
const [orden, ...resto] = args

const banco = leerBanco(TAREAS)
if (banco.errores.length) { console.error(banco.errores.join('\n')); process.exit(1) }
const tarea = (id: string | undefined): TareaBanco => {
  const t = banco.tareas.find((x) => x.id === id)
  if (!t) { console.error(`no hay ninguna tarea «${id}»`); process.exit(2) }
  return t
}

async function enPiscina<T, R>(xs: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const fuera: R[] = []; let i = 0
  await Promise.all(Array.from({ length: Math.max(1, n) }, async () => { while (i < xs.length) { const k = i++; fuera[k] = await f(xs[k]) } }))
  return fuera
}

async function main(): Promise<void> {
  if (orden === 'lista') {
    for (const t of banco.tareas) console.log([t.id, t.lenguaje, t.tipo, t.grupo, `${t.f2p.length}/${t.total}`, `${t.tamano.lineas} líneas`].join('\t'))
    return
  }
  if (orden === 'encargo') { console.log(encargoDe(tarea(resto[0]))); return }
  if (orden === 'preparar') { await prepararCopia(e, tarea(resto[0]), resolve(resto[1])); return }
  if (orden === 'examinar') { console.log(JSON.stringify(await examinar(e, tarea(resto[0]), resolve(resto[1])), null, 1)); return }
  if (orden === 'oro') {
    const elegidas = resto.length ? resto.map(tarea) : banco.tareas
    const raiz = mkdtempSync(join(tmpdir(), 'banco-oro-'))
    try {
      const rs = await enPiscina(elegidas, paralelo, async (t): Promise<Oro> => {
        const r = await validarOro(e, t, join(raiz, t.id)).catch((x: unknown) => ({ id: t.id, ok: false, motivo: String(x), base: null, oro: [], ms: 0 }) as unknown as Oro)
        rmSync(join(raiz, t.id), { recursive: true, force: true })
        console.log(JSON.stringify({ id: t.id, ok: r.ok, motivo: r.motivo ?? null, base: r.base?.f2p ?? null, oro: r.oro.map((v) => v.todas), s: Math.round(r.ms / 1000) }))
        return r
      })
      const malas = rs.filter((r) => !r.ok)
      const porGrupo = resumen(rs.map((r) => ({ tarea: tarea(r.id), pasa: r.ok })))
      console.log(`\n${rs.length - malas.length} de ${rs.length} son un examen justo (vista ${porGrupo.vista.pasan}/${porGrupo.vista.de}, apartada ${porGrupo.apartada.pasan}/${porGrupo.apartada.de}).`)
      if (malas.length) { for (const m of malas) console.log(`  ${m.id}: ${m.motivo}`); process.exitCode = 1 }
    } finally { rmSync(raiz, { recursive: true, force: true }) }
    return
  }
  console.error('uso: banco.mjs lista | oro [id…] | preparar <id> <carpeta> | encargo <id> | examinar <id> <carpeta>  [--repo R] [--modulos M] [--python P] [--paralelo N]')
  process.exit(2)
}

void main()
