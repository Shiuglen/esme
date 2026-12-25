// Cuánto se equivoca el taller de noche: con qué frecuencia se queda una variante que no cambia nada, una peor y una
// mejor de verdad, y cuántas corridas gasta en decidirlo. Sin IA y sin gastar nada: las corridas son de mentira (tareas
// desiguales y una IA que da distinto cada vez), pero la noche es la de verdad (`unaNoche`, con su criba, sus tramos, su
// juicio y su vara). Al lado, la primera regla que tuvo («sumar y comparar»), para ver por qué se cambió.
//
//   npx esbuild scripts/simular-noche.ts --bundle --platform=node --format=esm --outfile=/tmp/simular-noche.mjs
//   node /tmp/simular-noche.mjs [noches por caso, 5000 si no se dice]
//
// El resultado está en docs/resultados/2026-11-13-regla-de-noche.md.
import type { TareaBanco } from '../src/main/banco/banco'
import { azarCon, BASE } from '../src/main/taller-nocturno/archivo'
import { MARGEN, type Corrida } from '../src/main/taller-nocturno/juzgar'
import { unaNoche } from '../src/main/taller-nocturno/noche'

const N = Number(process.argv[2] ?? 5000)
const az = azarCon(20261113)
const normal = () => { let u = 0, v = 0; while (u === 0) u = az(); while (v === 0) v = az(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v) }
// Beta por dos gammas (Marsaglia y Tsang, con el truco de a < 1)
const gamma = (a: number): number => {
  if (a < 1) return gamma(a + 1) * Math.pow(az() || 1e-12, 1 / a)
  const d = a - 1 / 3, c = 1 / Math.sqrt(9 * d)
  for (;;) { const x = normal(); let v = 1 + c * x; if (v <= 0) continue; v = v * v * v; if (Math.log(az() || 1e-12) < 0.5 * x * x + d - d * v + d * Math.log(v)) return d * v }
}
const beta = (a: number, b: number) => { const x = gamma(a), y = gamma(b); return x / (x + y) }

// Cada tarea tiene su dificultad (la probabilidad de que la IA la apruebe, de una Beta) y su tamaño (lo que cuesta, de una
// lognormal); cada corrida, además, su suerte: aprueba o no a cara o cruz con esa probabilidad, y cuesta el tamaño por un
// ruido lognormal. Una IA de verdad se parece a esto: unas tareas las saca casi siempre, otras casi nunca, y la misma
// tarea le cuesta el doble o la mitad de una vez a otra.
type Mundo = { nombre: string; a: number; b: number; ruido: number }
const MUNDOS: Mundo[] = [
  { nombre: 'IA floja (aprueba 1 de cada 4), ruido 0,4', a: 0.4, b: 1.2, ruido: 0.4 },
  { nombre: 'IA media (aprueba 4 de cada 9), ruido 0,4', a: 0.6, b: 0.75, ruido: 0.4 },
  { nombre: 'IA media, ruido 0,7', a: 0.6, b: 0.75, ruido: 0.7 },
]
/** Lo que la retadora cambia de verdad: su probabilidad de aprobar (por, y más) y su coste (por). */
type Efecto = { nombre: string; pasa: number; mas?: number; coste: number }
const EFECTOS: Efecto[] = [
  { nombre: 'no cambia nada', pasa: 1, coste: 1 },
  { nombre: 'cuesta un 25 % más', pasa: 1, coste: 1.25 },
  { nombre: 'aprueba un 20 % menos', pasa: 0.8, coste: 1 },
  { nombre: 'aprueba un 20 % menos y cuesta un 25 % menos', pasa: 0.8, coste: 0.75 },
  { nombre: 'cuesta un 10 % menos', pasa: 1, coste: 0.9 },
  { nombre: 'cuesta un 25 % menos', pasa: 1, coste: 0.75 },
  { nombre: 'cuesta un 40 % menos', pasa: 1, coste: 0.6 },
  { nombre: 'aprueba 20 puntos más', pasa: 1, mas: 0.2, coste: 1 },
]

const IA = 'simulada/gratis'
const tarea = (i: number): TareaBanco => ({ id: `t${i}`, commit: 'a'.repeat(40), fecha: '2026-11-13', titulo: `t${i}`, encargo: `t${i}`, tipo: 'arreglar', lenguaje: 'ts',
  grupo: i < 20 ? 'vista' : 'apartada', pruebas: ['app/src/x.test.ts'], f2p: ['x'], total: 1, sesion: null, tamano: { lineas: 10, ficheros: 1 } })
const TAREAS = Array.from({ length: 30 }, (_, i) => tarea(i))   // como el banco de referencia: 20 vistas y 10 apartadas

/** La primera regla del taller: sumar lo de cada grupo y comparar el coste por tarea aprobada. */
function sumarYComparar(act: readonly Corrida[], ret: readonly Corrida[]): boolean {
  const gana = (grupo: 'vista' | 'apartada'): boolean => {
    const de = (xs: readonly Corrida[]) => { const g = xs.filter((c) => c.grupo === grupo), pasan = g.filter((c) => c.pasa).length; return { pasan, coste: g.reduce((s, c) => s + c.fichas, 0) / Math.max(1, pasan) } }
    const a = de(act), r = de(ret)
    if (r.pasan < a.pasan) return false
    if (r.pasan > a.pasan && r.coste <= a.coste) return true
    return r.pasan > 0 && r.coste <= a.coste * (1 - MARGEN)
  }
  return gana('vista') && gana('apartada')
}

const pct = (n: number) => `${(100 * n / N).toFixed(n / N < 0.1 ? 2 : 1).replace('.', ',')} %`
for (const w of MUNDOS) {
  console.log(`\n### ${w.nombre}\n`)
  console.log('| La retadora, de verdad | Sumar y comparar la promueve | El taller la promueve | La descarta | Sin vara | Corridas de la retadora |')
  console.log('|---|---|---|---|---|---|')
  for (const e of EFECTOS) {
    let ingenua = 0, promovidas = 0, descartadas = 0, sinVara = 0, suyas = 0
    for (let s = 0; s < N; s++) {
      const dificultad = TAREAS.map(() => beta(w.a, w.b)), medio = TAREAS.map(() => 150_000 * Math.exp(0.6 * normal()))
      const hechas = new Map<string, Corrida>()
      const corrida = (reta: boolean, i: number): Corrida => {
        const k = `${reta}|${i}`
        if (!hechas.has(k)) {
          const p = reta ? Math.min(1, dificultad[i] * e.pasa + (e.mas ?? 0)) : dificultad[i]
          hechas.set(k, { tarea: `t${i}`, grupo: TAREAS[i].grupo, pasa: az() < p, fichas: medio[i] * (reta ? e.coste : 1) * Math.exp(w.ruido * normal()), usd: 0, ms: 1, tocoPruebas: false, ia: IA })
        }
        return hechas.get(k)!
      }
      let reloj = 1
      const r = await unaNoche({
        archivo: [], tareas: TAREAS, ia: IA, huellaBase: 'h', semilla: s, tope: { corridas: 1e9 }, ahora: () => reloj++,
        proponer: async () => ({ cambios: { 'propio.lineas': 1000 }, huella: 'h1', frase: 'Lee los ficheros de 1.000 en 1.000 líneas' }),
        correr: async (v, t) => { if (v.id !== BASE) suyas++; return corrida(v.id !== BASE, Number(t.id.slice(1))) },
        activar: async () => {}, guardar: () => {},
      })
      if (r.resultado === 'promovida') promovidas++
      else if (r.resultado === 'descartada') descartadas++
      else if (r.resultado === 'sin-vara') sinVara++
      else throw new Error(`una noche sin tope no debería acabar «${r.resultado}»`)
      if (sumarYComparar(TAREAS.map((_, i) => corrida(false, i)), TAREAS.map((_, i) => corrida(true, i)))) ingenua++
    }
    console.log(`| ${e.nombre} | ${pct(ingenua)} | ${pct(promovidas)} | ${pct(descartadas)} | ${pct(sinVara)} | ${(suyas / N).toFixed(1).replace('.', ',')} de 30 |`)
  }
}
