import { describe, expect, it } from 'vitest'
import type { Hecho, Hechos } from '../lib/bridge'
import { choquesDe, comoAcabo, cuandoDicho, fraseDelNucleo, gruposDeHoy, hastaCuando, historiaDe, origenDe, quienLoDijo } from './vale-hoy'

const DIA = 86_400_000, AHORA = Date.parse('2026-11-14T10:00:00Z')
const iso = (ms: number) => new Date(ms).toISOString()
let n = 0
const h = (x: Partial<Hecho> = {}): Hecho => {
  n += 1
  return { n, id: `e${n}`, texto: `hecho ${n}`, ambito: 'tú', donde: 'ti', tema: null, tema_dicho: null, desde: iso(AHORA - n * DIA), hasta: null, apuntado: iso(AHORA - n * DIA),
    caducado: null, sustituido_por: null, fuente: 'tú', tarea: null, motor: null, confianza: 0.9, veredicto: null, confirmaciones: 0, ultima: null, fijado: false,
    choca_con: null, vigente: true, ...x }
}
const datos = (hechos: Hecho[], por_aclarar: [number, number][] = []): Hechos => ({ hechos, por_aclarar, nucleo: { texto: '', ids: [], tokens: 0, hechos: 0 } })

describe('gruposDeHoy: lo que vale hoy, por dónde vale', () => {
  it('lo tuyo primero y luego cada proyecto por su nombre; dentro, lo fijado y después lo más nuevo', () => {
    const viejo = h({ desde: iso(AHORA - 9 * DIA) }), nuevo = h({ desde: iso(AHORA - DIA) }), fijo = h({ fijado: true, desde: iso(AHORA - 30 * DIA) })
    const web = h({ ambito: 'proyecto:/home/ana/web', donde: 'web' }), api = h({ ambito: 'repo:github.com/ana/api', donde: 'api' })
    const g = gruposDeHoy(datos([viejo, web, nuevo, api, fijo]))
    expect(g.map((x) => x.titulo)).toEqual(['De ti', 'De api', 'De web'])
    expect(g[0].hechos.map((x) => x.n)).toEqual([fijo.n, nuevo.n, viejo.n])
  })
  it('lo que ya no vale y lo que choca no van aquí (lo que choca va en «por aclarar»)', () => {
    const a = h(), b = h(), viejo = h({ hasta: iso(AHORA - DIA), vigente: false }), suelto = h()
    const g = gruposDeHoy(datos([a, b, viejo, suelto], [[a.n, b.n]]))
    expect(g.flatMap((x) => x.hechos.map((y) => y.n))).toEqual([suelto.n])
  })
  it('sin nada que valga, no hay grupos', () => {
    expect(gruposDeHoy(datos([]))).toEqual([])
  })
})

describe('choquesDe: lo que está por aclarar, con los dos hechos', () => {
  it('cada par con su casilla; lo tuyo delante de lo que dijo una IA', () => {
    const ia = h({ tema: 'base-de-datos', tema_dicho: 'base de datos', fuente: 'taller:abc:claude', motor: 'claude', texto: 'SQLite' })
    const tuyo = h({ tema: 'base-de-datos', tema_dicho: 'base de datos', texto: 'Postgres' })
    const [c] = choquesDe(datos([ia, tuyo], [[ia.n, tuyo.n]]))
    expect(c).toMatchObject({ tema: 'base de datos', a: { n: tuyo.n }, b: { n: ia.n } })
  })
  it('si uno de los dos ya no está en la lista, el par no se enseña (no se decide a ciegas)', () => {
    const a = h()
    expect(choquesDe(datos([a], [[a.n, 999]]))).toEqual([])
  })
  it('las casillas con nombres distintos se dicen las dos', () => {
    const a = h({ tema: 'bd', tema_dicho: 'base de datos' }), b = h({ tema: 'almacen', tema_dicho: 'almacén' })
    expect(choquesDe(datos([a, b], [[a.n, b.n]]))[0].tema).toBe('base de datos o almacén')
  })
})

describe('quienLoDijo: de dónde viene cada cosa, en palabras', () => {
  const nombre = (m: string) => ({ claude: 'Claude', gemini: 'Gemini' }[m] ?? m)
  it('lo tuyo, lo que aprendió una IA en una tarea (y si te la quedaste) y lo que vino de un fichero', () => {
    expect(quienLoDijo(h(), nombre)).toBe('Lo dijiste tú')
    expect(quienLoDijo(h({ fuente: 'taller:abc:claude', tarea: 'abc', motor: 'claude' }), nombre)).toBe('Lo aprendió Claude en una tarea')
    expect(quienLoDijo(h({ fuente: 'taller:abc:gemini', tarea: 'abc', motor: 'gemini', veredicto: 'te-lo-quedaste' }), nombre)).toBe('Lo aprendió Gemini en una tarea que te quedaste')
    expect(quienLoDijo(h({ fuente: '/home/ana/notas/decisiones.md' }), nombre)).toBe('De decisiones.md')
  })
  it('lo confirmado más de una vez lo dice', () => {
    expect(quienLoDijo(h({ confirmaciones: 3 }), nombre)).toBe('Lo dijiste tú, confirmado 3 veces')
    expect(quienLoDijo(h({ confirmaciones: 1 }), nombre)).toBe('Lo dijiste tú')
  })
})

describe('lo que guardó una IA de fuera y lo que vino de tu equipo', () => {
  // la mente apunta «mcp» para todo lo que entra por su puerta sin tarea: lo que escribes en Esme (con tu confianza) y lo
  // que guarda una IA con `remember` (con la de una IA). Lo que la separa es la confianza, como al decidir quién gana.
  const nombre = (m: string) => m
  it('«mcp» con tu confianza es tuyo; con la de una IA, lo guardó una IA', () => {
    expect(quienLoDijo(h({ fuente: 'mcp', confianza: 1 }), nombre)).toBe('Lo dijiste tú')
    expect(quienLoDijo(h({ fuente: 'mcp', confianza: 0.4 }), nombre)).toBe('Lo guardó una IA')
    expect(quienLoDijo(h({ fuente: 'mcp', confianza: 0.4, confirmaciones: 2 }), nombre)).toBe('Lo guardó una IA, confirmado 2 veces')
  })
  it('lo de tu equipo dice que es de tu equipo', () => {
    expect(quienLoDijo(h({ fuente: 'equipo:a1b2c3', confianza: 0.8 }), nombre)).toBe('Lo dijo alguien de tu equipo')
  })
  it('lo que guardó una IA que se presentó dice cuál fue, y nunca pasa por tuyo aunque traiga confianza', () => {
    const ia = (m: string) => ({ 'claude-code': 'Claude', gemini: 'Gemini' }[m] ?? m)
    expect(quienLoDijo(h({ fuente: 'mcp:claude-code', confianza: 0.4 }), ia)).toBe('Lo guardó Claude')
    expect(quienLoDijo(h({ fuente: 'mcp:gemini', confianza: 1, confirmaciones: 2 }), ia)).toBe('Lo guardó Gemini, confirmado 2 veces')
    const tuyo = h({ fuente: 'mcp', confianza: 1, tema: 'x' }), deIA = h({ fuente: 'mcp:claude-code', confianza: 1, tema: 'x' })
    const [c] = choquesDe(datos([deIA, tuyo], [[deIA.n, tuyo.n]]))
    expect([c.a.n, c.b.n]).toEqual([tuyo.n, deIA.n])
  })
})

describe('origenDe: de dónde viene un recuerdo suelto (su ficha en Memoria)', () => {
  const ia = (m: string) => ({ 'claude-code': 'Claude', claude: 'Claude', codex: 'Codex' }[m] ?? m)
  it('una tarea, una IA que se presentó, tú, una IA sin nombre, tu equipo o un fichero', () => {
    expect(origenDe('taller:k3j9x2ab:codex', 0.4, ia)).toBe('Aprendido en una tarea con Codex')
    expect(origenDe('mcp:claude-code', 0.4, ia)).toBe('Lo guardó Claude')
    expect(origenDe('mcp', 1, ia)).toBe('Lo dijiste tú')
    expect(origenDe('mcp', 0.4, ia)).toBe('Lo guardó una IA')
    expect(origenDe('equipo:a1b2c3', 0.8, ia)).toBe('Lo dijo alguien de tu equipo')
    expect(origenDe('/home/ana/notas/decisiones.md', 1, ia)).toBe('decisiones.md')
  })
  it('lo que no es «mcp:<nombre>» limpio no se toma por una IA', () => {
    expect(origenDe('mcp:', 0.4, ia)).toBe('mcp:')
    expect(origenDe('mcp:Claude Code', 0.4, ia)).toBe('mcp:Claude Code')
  })
  it('en un choque, lo que escribiste tú en Esme va delante de lo que guardó una IA', () => {
    const tuyo = h({ fuente: 'mcp', confianza: 1, tema: 'x' }), deIA = h({ fuente: 'mcp', confianza: 0.4, tema: 'x', choca_con: tuyo.n })
    const [c] = choquesDe(datos([deIA, tuyo], [[deIA.n, tuyo.n]]))
    expect([c.a.n, c.b.n]).toEqual([tuyo.n, deIA.n])
  })
})

describe('hastaCuando: lo que se dijo con fecha', () => {
  // `vence` es el final del último día en que vale (23:59:59 en tu zona), en UTC; AHORA es sábado 14-nov
  const fin = (dia: string) => new Date(`${dia}T23:59:59`).toISOString()
  it('hoy, mañana, el día de la semana si es esta semana y, más lejos, la fecha', () => {
    expect(hastaCuando(fin('2026-11-14'), AHORA)).toBe('vale hasta hoy')
    expect(hastaCuando(fin('2026-11-15'), AHORA)).toBe('vale hasta mañana')
    expect(hastaCuando(fin('2026-11-20'), AHORA)).toBe('vale hasta el viernes')
    expect(hastaCuando(fin('2026-11-21'), AHORA)).toBe('vale hasta el 21 nov')
    expect(hastaCuando(fin('2027-01-08'), AHORA)).toBe('vale hasta el 8 ene 2027')
  })
  it('en la historia, lo que caducó solo dice que caducó; lo sustituido, hasta cuándo valió', () => {
    const vence = fin('2026-11-12')
    expect(comoAcabo(h({ vigente: false, vence, hasta: vence, caducado: vence }), AHORA)).toBe('caducó el 12 nov')
    expect(comoAcabo(h({ vigente: false, vence, hasta: iso(AHORA - 3 * DIA), sustituido_por: 9 }), AHORA)).toBe('valió hasta el 11 nov')
    expect(comoAcabo(h({ vigente: false, hasta: iso(AHORA - DIA), sustituido_por: 9 }), AHORA)).toBe('valió hasta ayer')
  })
  it('sin fecha, o ya pasada (la mente la cierra sola al leer), nada', () => {
    expect(hastaCuando(null, AHORA)).toBeNull()
    expect(hastaCuando(undefined, AHORA)).toBeNull()
    expect(hastaCuando(fin('2026-11-13'), AHORA)).toBeNull()
    expect(hastaCuando('no es una fecha', AHORA)).toBeNull()
  })
})

describe('historiaDe: lo que valió antes en su casilla', () => {
  it('de lo más nuevo a lo más viejo, sin el de hoy, cada uno con hasta cuándo valió', () => {
    const hoy = h({ tema: 'bd', desde: iso(AHORA - DIA) })
    const antes = h({ tema: 'bd', desde: iso(AHORA - 10 * DIA), hasta: iso(AHORA - DIA), vigente: false, texto: 'MySQL' })
    const muchoAntes = h({ tema: 'bd', desde: iso(AHORA - 40 * DIA), hasta: iso(AHORA - 10 * DIA), vigente: false, texto: 'Mongo' })
    expect(historiaDe(hoy, [muchoAntes, antes, hoy]).map((x) => [x.texto, x.hasta])).toEqual([['MySQL', antes.hasta], ['Mongo', muchoAntes.hasta]])
  })
  it('lo primero que supo de esto no tiene historia', () => {
    const hoy = h()
    expect(historiaDe(hoy, [hoy])).toEqual([])
  })
})

describe('fraseDelNucleo: lo que lee cada IA antes de empezar', () => {
  it('cuántas cosas y cuánto pesan; y lo que está por aclarar', () => {
    expect(fraseDelNucleo({ texto: 'x', ids: [], tokens: 340, hechos: 12 })).toBe('Cada IA lee esto de ti antes de empezar una tarea: 12 cosas, unas 340 fichas. En un proyecto, también lo de ese proyecto.')
    expect(fraseDelNucleo({ texto: 'x', ids: [], tokens: 40, hechos: 1, por_aclarar: 2 })).toBe('Cada IA lee esto de ti antes de empezar una tarea: 1 cosa, unas 40 fichas. En un proyecto, también lo de ese proyecto. Lo que está por aclarar le llega marcado como dudoso.')
  })
  it('sin nada, no hay frase', () => {
    expect(fraseDelNucleo({ texto: '', ids: [], tokens: 0, hechos: 0 })).toBeNull()
  })
})

describe('cuandoDicho: cuándo, detrás de una coma', () => {
  it('lo de hoy en horas, ayer y, más atrás, «el» y la fecha', () => {
    expect(cuandoDicho(iso(AHORA - 2 * 3_600_000), AHORA)).toBe('hace 2 h')
    expect(cuandoDicho(iso(AHORA - DIA), AHORA)).toBe('ayer')
    expect(cuandoDicho(iso(Date.parse('2026-10-25T12:00:00Z')), AHORA)).toBe('el 25 oct')
    expect(cuandoDicho(null, AHORA)).toBe('')
  })
})

// lo que devuelve la mente de verdad (daimon/hechos.py, volcado el 14-nov): si cambia su forma, esto cae
const REAL: Hechos = {"hechos": [{"n": 4, "id": "e180b6c1305973d5", "texto": "Usa yarn en la tienda", "ambito": "proyecto:/p/tienda", "donde": "tienda", "tema": "gestor de paquetes", "tema_dicho": "gestor de paquetes", "desde": "2026-11-14T03:19:45.225538+00:00", "hasta": null, "apuntado": "2026-11-14T03:19:45.225538+00:00", "caducado": null, "sustituido_por": null, "fuente": "taller:zz:gemini", "tarea": null, "motor": null, "confianza": 0.6, "veredicto": null, "confirmaciones": 0, "ultima": "2026-11-14T03:19:45.225538+00:00", "fijado": false, "choca_con": 3, "vigente": true}, {"n": 3, "id": "b51c7f0f7711d875", "texto": "En la tienda se instala con pnpm", "ambito": "proyecto:/p/tienda", "donde": "tienda", "tema": "gestor de paquetes", "tema_dicho": "gestor de paquetes", "desde": "2026-11-14T03:19:45.222288+00:00", "hasta": null, "apuntado": "2026-11-14T03:19:45.222288+00:00", "caducado": null, "sustituido_por": null, "fuente": "tú", "tarea": null, "motor": null, "confianza": 1.0, "veredicto": null, "confirmaciones": 0, "ultima": "2026-11-14T03:19:45.222288+00:00", "fijado": false, "choca_con": null, "vigente": true}, {"n": 1, "id": "a223d19e52fc365d", "texto": "Responde en español", "ambito": "tú", "donde": "ti", "tema": "idioma", "tema_dicho": "idioma", "desde": "2026-11-14T03:19:45.215629+00:00", "hasta": null, "apuntado": "2026-11-14T03:19:45.215629+00:00", "caducado": null, "sustituido_por": null, "fuente": "tú", "tarea": null, "motor": null, "confianza": 1.0, "veredicto": null, "confirmaciones": 0, "ultima": "2026-11-14T03:19:45.215629+00:00", "fijado": false, "choca_con": null, "vigente": true}], "por_aclarar": [[4, 3]], "nucleo": {"texto": "[lo que sé hoy] Lo que vale ahora. Si algo cambió, guárdalo con `remember` y su `tema`: la mente recuerda lo de antes.\nDe ti:\n- idioma: Responde en español", "ids": ["a223d19e52fc365d"], "tokens": 39, "hechos": 1, "por_aclarar": 0}}
const HISTORIA_REAL: Hecho[] = [{"n": 2, "id": "bf8bd933d542ce3c", "texto": "En la tienda se instala con npm", "ambito": "proyecto:/p/tienda", "donde": "tienda", "tema": "gestor de paquetes", "tema_dicho": "gestor de paquetes", "desde": "2026-11-14T03:19:45.219257+00:00", "hasta": "2026-11-14T03:19:45.222288+00:00", "apuntado": "2026-11-14T03:19:45.219257+00:00", "caducado": "2026-11-14T03:19:45.222288+00:00", "sustituido_por": 3, "fuente": "taller:k3j9x2ab:claude-code", "tarea": "k3j9x2ab", "motor": "claude-code", "confianza": 0.6, "veredicto": null, "confirmaciones": 0, "ultima": "2026-11-14T03:19:45.219257+00:00", "fijado": false, "choca_con": null, "vigente": false}, {"n": 3, "id": "b51c7f0f7711d875", "texto": "En la tienda se instala con pnpm", "ambito": "proyecto:/p/tienda", "donde": "tienda", "tema": "gestor de paquetes", "tema_dicho": "gestor de paquetes", "desde": "2026-11-14T03:19:45.222288+00:00", "hasta": null, "apuntado": "2026-11-14T03:19:45.222288+00:00", "caducado": null, "sustituido_por": null, "fuente": "tú", "tarea": null, "motor": null, "confianza": 1.0, "veredicto": null, "confirmaciones": 0, "ultima": "2026-11-14T03:19:45.222288+00:00", "fijado": false, "choca_con": null, "vigente": true}, {"n": 4, "id": "e180b6c1305973d5", "texto": "Usa yarn en la tienda", "ambito": "proyecto:/p/tienda", "donde": "tienda", "tema": "gestor de paquetes", "tema_dicho": "gestor de paquetes", "desde": "2026-11-14T03:19:45.225538+00:00", "hasta": null, "apuntado": "2026-11-14T03:19:45.225538+00:00", "caducado": null, "sustituido_por": null, "fuente": "taller:zz:gemini", "tarea": null, "motor": null, "confianza": 0.6, "veredicto": null, "confirmaciones": 0, "ultima": "2026-11-14T03:19:45.225538+00:00", "fijado": false, "choca_con": 3, "vigente": true}]

// «Hasta el viernes no se despliega nada», escrito como lo escribe Esme (/remember) en una mente en Europe/Madrid
const REAL_VENCE: Hechos = {"hechos": [{"n": 1, "ambito": "tú", "tema": null, "tema_dicho": null, "desde": "2026-11-14T03:26:46.714032+00:00", "hasta": null, "apuntado": "2026-11-14T03:26:46.714032+00:00", "caducado": null, "sustituido_por": null, "fuente": "mcp", "tarea": null, "motor": null, "confianza": 1.0, "veredicto": null, "confirmaciones": 0, "ultima": "2026-11-14T03:26:46.714032+00:00", "fijado": false, "choca_con": null, "vence": "2026-11-20T22:59:59+00:00", "texto": "Hasta el viernes no se despliega nada", "id": "ceeff67529af1fae", "vigente": true, "donde": "ti"}], "por_aclarar": [], "nucleo": {"texto": "[lo que sé hoy] Lo que vale ahora. Si algo cambió, guárdalo con `remember` y su `tema`: la mente recuerda lo de antes.\nDe ti:\n- Hasta el viernes no se despliega nada (hasta el 20-nov)", "ids": ["ceeff67529af1fae"], "tokens": 46, "hechos": 1, "por_aclarar": 0}}

describe('con lo que devuelve la mente de verdad', () => {
  it('lo tuyo de hoy, el choque con lo tuyo delante y lo que valía antes', () => {
    expect(gruposDeHoy(REAL).map((g) => [g.titulo, g.hechos.map((h) => h.texto)])).toEqual([['De ti', ['Responde en español']]])
    const [c] = choquesDe(REAL)
    expect([c.a.texto, c.b.texto, c.tema]).toEqual(['En la tienda se instala con pnpm', 'Usa yarn en la tienda', 'gestor de paquetes'])
    const hoy = REAL.hechos.find((h) => h.n === 3)!
    expect(historiaDe(hoy, HISTORIA_REAL).map((h) => h.texto)).toEqual(['En la tienda se instala con npm'])
    expect(quienLoDijo(HISTORIA_REAL[0], (m) => (m === 'claude-code' ? 'Claude' : m))).toBe('Lo aprendió Claude en una tarea')
    expect(fraseDelNucleo(REAL.nucleo)).toBe('Cada IA lee esto de ti antes de empezar una tarea: 1 cosa, unas 39 fichas. En un proyecto, también lo de ese proyecto.')
  })
  it('lo de una tarea sin su IA apuntada se lee de su fuente (y nunca pasa por un fichero)', () => {
    expect(quienLoDijo(REAL.hechos.find((h) => h.n === 4)!, (m) => (m === 'gemini' ? 'Gemini' : m))).toBe('Lo aprendió Gemini en una tarea')
  })
  it('lo que escribiste en Esme llega como «mcp», y lo dicho con fecha trae hasta cuándo vale (volcado del 14-nov, #111)', () => {
    const [x] = REAL_VENCE.hechos
    expect(quienLoDijo(x, (m) => m)).toBe('Lo dijiste tú')
    expect(hastaCuando(x.vence, AHORA)).toBe('vale hasta el viernes')
    expect(gruposDeHoy(REAL_VENCE).map((g) => g.hechos.length)).toEqual([1])
  })
})
