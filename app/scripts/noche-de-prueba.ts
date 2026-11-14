// Una noche de verdad de punta a punta, sin IA y sin gastar nada: el servicio de noche (servicio.ts) con tus tareas de
// examen de este repositorio (banco-local.ts), copias de verdad, el examen de verdad (vitest y pytest) y lo guardado en
// disco. La IA es un guion que contesta «listo» sin tocar nada: con ella la configuración de serie no aprueba ninguna
// tarea, así que lo esperado es «a medias» con el tope y, con el tope alto, «sin vara». Sirve para ver que todo está bien
// enchufado antes de estrenarlo con una IA de verdad.
//
//   npx esbuild scripts/noche-de-prueba.ts --bundle --platform=node --format=esm --outfile=/tmp/noche-de-prueba.mjs \
//     --external:electron --banner:js="import { createRequire } from 'module'; const require = createRequire(import.meta.url);"
//   node /tmp/noche-de-prueba.mjs [repositorio] [tope de tareas, 3 si no se dice]
import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { MockLanguageModelV4 } from 'ai/test'
import { leerBanco } from '../src/main/banco/banco'
import TAREAS from '../src/main/banco/tareas.json'
import { abrirGenoma } from '../src/main/genoma/activo'
import { GENOMA_BASE } from '../src/main/genoma/genoma'
import { leerArchivo, lineaDe } from '../src/main/taller-nocturno/archivo'
import { bancoLocal } from '../src/main/taller-nocturno/banco-local'
import { hacerCorrer, sesionDeNoche } from '../src/main/taller-nocturno/correr'
import { guardarNoche, leerNoche } from '../src/main/taller-nocturno/preferencias'
import { ServicioNoche } from '../src/main/taller-nocturno/servicio'
import { appendFileSync } from 'node:fs'

const repo = resolve(process.argv[2] ?? resolve(process.cwd(), '..'))
const tope = Number(process.argv[3] ?? 3)
const IA = { id: 'guion/mudo#gratis', nombre: 'Un guion que no hace nada' }
const datos = mkdtempSync(join(tmpdir(), 'noche-de-prueba-')), copias = join(datos, 'copias')
const ficheroNoche = join(datos, 'nocturno.json'), ficheroArchivo = join(datos, 'variantes.jsonl')
const uso = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 2, text: 2, reasoning: 0 } }
const mudo = () => new MockLanguageModelV4({ provider: 'guion', modelId: 'mudo', doStream: async () => ({ stream: new ReadableStream({ start(c) {
  for (const p of [{ type: 'stream-start', warnings: [] }, { type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: 'listo' }, { type: 'text-end', id: 't' },
    { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage: uso }]) c.enqueue(p as never)
  c.close()
} }) }) })

const genoma = abrirGenoma({ ruta: join(datos, 'genoma.json') })
guardarNoche(ficheroNoche, { ...leerNoche(ficheroNoche), preferencias: { ...leerNoche(ficheroNoche).preferencias, encendido: true, ia: IA.id, corridas: tope } })
const s = new ServicioNoche({
  leer: () => leerNoche(ficheroNoche), escribir: (g) => guardarNoche(ficheroNoche, g),
  archivo: () => { try { return leerArchivo(readFileSync(ficheroArchivo, 'utf8')) } catch { return [] } },
  guardarVariante: (v) => appendFileSync(ficheroArchivo, lineaDe(v)),
  ias: async () => [IA],
  banco: (p) => bancoLocal({ repo: p.repo, candidatos: [repo], tareas: leerBanco(TAREAS).tareas }, {
    existe: existsSync, plataforma: process.platform,
    tieneCommit: (r, c) => new Promise((ok) => { execFile('git', ['-C', r, 'cat-file', '-e', `${c}^{commit}`], (e) => ok(!e)) }),
  }),
  genoma: () => genoma, base: GENOMA_BASE,
  correr: ({ ia, entorno, señal }) => hacerCorrer({ entorno, ia, base: GENOMA_BASE, dir: copias, señal, abrir: sesionDeNoche({ id: ia, nombre: ia }, { hacerModelo: mudo }) }),
  libre: () => true, presente: () => true,
  avisar: (a) => console.log(`AVISO ${a.urgente ? '(urgente) ' : ''}${a.titulo}: ${a.cuerpo ?? ''}`),
  emitir: () => {}, ahora: Date.now,
})

const inicio = Date.now()
const e0 = await s.estado()
console.log(`banco: ${e0.tareas} tareas; falta: ${e0.falta ?? 'nada'}`)
const r = await s.ahoraMismo()
if (!r.ok) { console.error('no empezó:', r.error); process.exit(1) }
await s.terminado()
const e = await s.estado()
console.log(`en ${Math.round((Date.now() - inicio) / 1000)} s`)
for (const h of e.historia) console.log(`- ${h.resultado} (${h.corridas} tareas): ${h.frase}`)
for (const v of leerArchivo(readFileSync(ficheroArchivo, 'utf8'))) {
  console.log(`  ${v.id} ${v.estado}: ${v.corridas.map((c) => `${c.tarea}=${c.error ? `error(${c.error.slice(0, 80)})` : c.pasa ? 'pasa' : 'no pasa'}`).join(', ') || 'sin corridas'}`)
}
console.log(`copias que quedan: ${existsSync(copias) ? readdirSync(copias).length : 0}`)
rmSync(datos, { recursive: true, force: true })
