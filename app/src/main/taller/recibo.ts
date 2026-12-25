// El recibo de una tarea: qué demuestra su consola, no qué dice el agente.
//
// Un agente puede jurar «todo funciona» sin haber corrido nada. El recibo mira lo que pasó de verdad por el runtime: la
// última comprobación que corrió (pruebas, tipos, lint o compilación), si pasó, y si tocó ficheros después. Es la base de
// «resultados con prueba» y lo que la escalera de modelos lee para decidir si sube (escalera.ts).
//
// Tres trampas que un recibo ingenuo se traga, y que aquí no cuentan como prueba:
// - **Leer no es probar.** `cat login.test.ts` o `grep test` nombran una prueba y no corren ninguna: cuenta la orden que
//   LANZA un corredor, no la que lo menciona.
// - **La salida cortada.** `npm test | tail -20` acaba bien aunque las pruebas fallen (manda el `tail`), igual que
//   `npm test; echo listo` o `npm test || true`. Ahí el final de la orden no dice nada: se mira lo que la salida cuenta,
//   y si tampoco lo dice, el recibo es «no se sabe», nunca «verificado».
// - **La orden y su final llegan en eventos distintos.** Se casan por el id de la herramienta.
import type { EventoMotor } from '../motores/sesion-acp'

/** Lo mínimo para el recibo. Se actualiza evento a evento y se guarda con la tarea (sobrevive al reinicio).
 *  `ok`: true pasó, false falló, null no se sabe (cortó la salida y lo que quedó no lo dice). */
export type Comprobacion = { prueba?: { comando: string; ok: boolean | null; porEsme?: true; codigo?: number }; editoDespues: boolean; enCurso?: Record<string, string> }
// `porEsme`: la corrió Esme al acabar el turno, no el motor (recomprobar.ts); `codigo`, el código con que falló.
export const SIN_COMPROBAR: Comprobacion = Object.freeze({ editoDespues: false }) as Comprobacion

export type EstadoRecibo = 'verificado' | 'falla' | 'sin-pruebas' | 'texto' | 'sin-cambios'
export type Recibo = { estado: EstadoRecibo; frase: string; prueba?: string; donde?: string }   // donde: dónde corrieron sus órdenes, si no fue en tu ordenador (donde/)

const MAX_COMANDO = 160
const MAX_EN_CURSO = 12
const recorta = (s: string) => (s.length > MAX_COMANDO ? s.slice(0, MAX_COMANDO - 1).trimEnd() + '…' : s)
const EDITA = new Set(['edit', 'delete', 'move'])

// Lo que solo mira o mueve ficheros: aunque nombre una prueba, no la corre.
const MIRA = /^(cat|less|more|head|tail|grep|rg|ag|ls|find|fd|sed|awk|echo|printf|wc|cd|mkdir|touch|rm|cp|mv|git|code|vim?|nano|open|file|stat|tree|diff|chmod|chown|which|type|man|curl|wget|pwd|export|source|kill|sleep)$/
// Lo que va delante de la orden de verdad: variables, y envoltorios que la lanzan.
const ENVOLTORIO = /^(\w+=\S*|sudo|time|env|command|exec|nohup|npx|bunx|pnpx|uvx|xvfb-run|-\S+|\d+)$/
const CORREDORES = [
  /\b(npm|pnpm|yarn|bun)\s+(run\s+)?(test|check|lint|typecheck|type-check|build|verify)\b/,
  /\b(vitest|jest|pytest|mocha|phpunit|rspec|ctest|unittest|tox|nox|tsc|eslint|mypy|pyright|flake8|clippy|playwright\s+test|cypress\s+run|ruff\s+check)\b/,
  /\b(go|cargo|dotnet|swift|deno|mvn|gradle|gradlew|make|mix|flutter|dart|bazel|node)\s+(--)?(test|check|vet|build|verify|clippy|lint)\b/,
  // `make` a secas corre su primer objetivo, que compila o prueba (Opus lo hizo así en el banco); `make install`, no
  /(^|[\s/])make(\s+-[\w-]+(=\S+)?)*(?=\s*($|[|;&<>2]))/,
]

/** Los tramos de una orden y lo que los une: `cd app && npm test | tail` son dos tramos, y el segundo va por una tubería. */
export function tramos(comando: string): { texto: string; sigue: string }[] {
  const out: { texto: string; sigue: string }[] = []
  let resto = comando
  for (;;) {
    const m = /&&|\|\||;|\n/.exec(resto)
    if (!m) { out.push({ texto: resto.trim(), sigue: '' }); return out }
    out.push({ texto: resto.slice(0, m.index).trim(), sigue: m[0] })
    resto = resto.slice(m.index + m[0].length)
  }
}

const primeraOrden = (tramo: string): string => {
  for (const palabra of tramo.split(/\s+/)) {
    if (!palabra || ENVOLTORIO.test(palabra)) continue
    return palabra.split(/[\\/]/).pop() ?? palabra
  }
  return ''
}
export const lanza = (tramo: string): boolean => !MIRA.test(primeraOrden(tramo)) && CORREDORES.some((r) => r.test(tramo))
// una tubería de verdad: `|` suelta, no `||` (que ya partió el tramo) ni `2>&1`
const conTuberia = (tramo: string): boolean => /(^|[^|>&])\|(?!\|)/.test(tramo)

/** ¿Esa orden corre una comprobación (pruebas, tipos, lint o compilación)? Y si la corre, ¿su final dice cómo acabó?
 *  `fiable` es false cuando algo tapa el resultado: una tubería, un `;` o un `||` detrás. `eco`: lo que la tapa es un
 *  `echo …$?` al final, que imprime justo el código con que acabó (`npm test; echo "EXIT=$?"`, lo que hacen los agentes
 *  para ver el código sin que la orden falle): entonces la última línea de la salida lo dice. */
export function comprobacionDe(comando?: string): { fiable: boolean; eco?: true } | null {
  const c = comando?.trim()
  if (!c) return null
  const ts = tramos(c)
  const i = ts.findLastIndex((t) => lanza(t.texto))
  if (i < 0) return null
  const pipefail = /set\s+-[a-z]*o\s+pipefail/.test(c)
  const tuberia = conTuberia(ts[i].texto) && !pipefail
  const tapada = tuberia || ts.slice(i, -1).some((t) => t.sigue !== '&&')
  const eco = tapada && !tuberia && i === ts.length - 2 && (ts[i].sigue === ';' || ts[i].sigue === '\n') && /^echo\b[^|><]*\$\?/.test(ts[i + 1].texto)
  return eco ? { fiable: false, eco: true } : { fiable: !tapada }
}

/** El código que imprimió el `echo …$?` final: la última línea de la salida, si acaba en un número. */
export function codigoDelEco(salida?: string): boolean | null {
  const ultima = salida?.trimEnd().split('\n').pop() ?? ''
  const m = /(?:^|[\s=:])(\d{1,3})$/.exec(ultima)
  return m ? Number(m[1]) === 0 : null
}

// `ℹ fail 2` / `# fail 2`: el resumen de `node --test` (medido en el banco de la escalera: los agentes lo cortan con `| tail`)
const FALLA = [/\b[1-9]\d*\s+(failed|failing|failures?|errors?|fallid[ao]s?|fallos?)\b/i, /\bFAIL(ED|URES)?\b/, /error TS\d+/, /npm ERR!/, /^[ℹ#]\s*fail\s+[1-9]/m,
  /Traceback \(most recent call last\)/, /AssertionError/, /\bexit(ed)?( with)?( code| status)?:? [1-9]/i, /\bpanicked at\b/]
const PASA = [/\b[1-9]\d*\s+(passed|passing)\b/i, /^[ℹ#]\s*pass\s+[1-9]/m, /^Ran [1-9]\d* tests? in [\d.]+s\s*\n+OK\b/m, /test result: ok/, /\bAll tests passed\b/i, /\bFound 0 errors\b/, /\b0 errors?\b/, /^ok\s+\S+\s+[\d.]+s/m]

/** Lo que la salida cuenta, cuando el final de la orden no vale. null: no lo dice. */
export function leerSalida(salida?: string): boolean | null {
  if (!salida?.trim()) return null
  if (FALLA.some((r) => r.test(salida))) return false
  if (PASA.some((r) => r.test(salida))) return true
  return null
}

// La orden: entera si el motor la manda (`orden`); si no, el detalle o el título, que la recortan.
const ordenDelEvento = (e: Extract<EventoMotor, { tipo: 'herramienta' }>): string =>
  (e.orden ?? e.detalle ?? (e.titulo ?? '').replace(/^[A-Za-z]+:\s*/, '')).trim()

/** Un paso: devuelve la misma evidencia si el evento no cambia nada. */
export function pasoComprobacion(ev: Comprobacion, e: EventoMotor): Comprobacion {
  if (e.tipo !== 'herramienta') return ev
  const acabada = e.estado === 'completed' || e.estado === 'failed'
  const conocida = ev.enCurso?.[e.id]
  // La primera noticia de una herramienta que ejecuta trae su orden; el final llega después, con el mismo id. Se guarda
  // la de todas, no solo las que comprueban: así el final de un `cat package.json` no se lee como si fuera una orden.
  if (e.clase === 'execute' && conocida === undefined && !acabada) {
    const enCurso = Object.fromEntries([...Object.entries(ev.enCurso ?? {}), [e.id, ordenDelEvento(e)]].slice(-MAX_EN_CURSO))
    return { ...ev, enCurso }
  }
  if (!acabada) return ev
  // Sin primera noticia (hay motores que solo avisan al acabar), la orden vale si el evento trae su título: un final
  // sin título solo trae la salida, y la salida no es una orden.
  const orden = conocida ?? (e.clase === 'execute' && (e.titulo || e.orden) ? ordenDelEvento(e) : '')
  const c = comprobacionDe(orden)
  const { [e.id]: _, ...resto } = ev.enCurso ?? {}
  const enCurso = Object.keys(resto).length ? { enCurso: resto } : {}
  if (c) {
    // la salida solo llega cuando el final trae otra cosa que la orden
    const salida = e.detalle && !orden.startsWith(e.detalle.trim()) ? e.detalle : undefined
    const ok = e.estado === 'failed' ? false : c.fiable ? true : (c.eco ? codigoDelEco(salida) : null) ?? leerSalida(salida)
    return { prueba: { comando: recorta(orden), ok }, editoDespues: false, ...enCurso }
  }
  const edito = e.estado === 'completed' && ((e.clase && EDITA.has(e.clase)) || !!e.diff?.length)
  const base: Comprobacion = conocida === undefined ? ev : { ...(ev.prueba ? { prueba: ev.prueba } : {}), editoDespues: ev.editoDespues, ...enCurso }
  if (edito && base.prueba && !base.editoDespues) return { ...base, editoDespues: true }
  return base
}

const ficherosEn = (n: number) => `${n} ${n === 1 ? 'fichero' : 'ficheros'}`
// Un escrito, unas notas o una tabla no tienen pruebas que correr: pedírselas a un burofax es ruido.
const PROSA = /\.(md|markdown|mdx|txt|rst|adoc|org|docx?|odt|rtf|pdf|csv|tsv|canvas)$/i
const soloProsa = (c: { ficheros: number; lista?: readonly { ruta: string }[] }) =>
  !!c.lista && c.lista.length === c.ficheros && c.lista.every((f) => PROSA.test(f.ruta))

/** El recibo, de la comprobación y de lo que cambió la tarea en su copia. */
export function reciboDe(ev: Comprobacion, cambios: { ficheros: number; lista?: readonly { ruta: string }[] } | null): Recibo {
  const ficheros = cambios?.ficheros ?? 0
  const p = ev.prueba
  if (!p) {
    if (ficheros > 0 && soloProsa(cambios!)) return { estado: 'texto', frase: `Cambió ${ficherosEn(ficheros)} de texto: aquí no hay pruebas que correr.` }
    if (ficheros > 0) return { estado: 'sin-pruebas', frase: `Cambió ${ficherosEn(ficheros)} y no corrió ninguna comprobación: nadie ha visto que funcione.` }
    return { estado: 'sin-cambios', frase: 'No cambió ningún fichero.' }
  }
  if (p.porEsme && p.ok !== null) return p.ok
    ? { estado: 'verificado', frase: `Esme volvió a correr «${p.comando}» en la copia al acabar: pasó.`, prueba: p.comando }
    : { estado: 'falla', frase: `Esme volvió a correr «${p.comando}» en la copia al acabar: falló${p.codigo ? ` (código ${p.codigo})` : ''}.`, prueba: p.comando }
  if (ev.editoDespues) return { estado: 'sin-pruebas', frase: `Tocó ficheros después de su última comprobación («${p.comando}»): lo último no está comprobado.`, prueba: p.comando }
  if (p.ok === null) return { estado: 'sin-pruebas', frase: `Corrió «${p.comando}» pero cortó su salida: no se sabe si pasó.`, prueba: p.comando }
  if (!p.ok) return { estado: 'falla', frase: `Su última comprobación falló: «${p.comando}».`, prueba: p.comando }
  return { estado: 'verificado', frase: `Su última comprobación pasó: «${p.comando}».`, prueba: p.comando }
}
