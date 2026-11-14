// Laboratorio › ?pieza=memoria (con &tema=dia para el día): «Por aclarar» y «Lo que vale hoy» de la página de tu
// memoria, con datos de ejemplo (ninguno es de nadie). Decidir, fijar y ver lo de antes funcionan de verdad sobre ellos.
// &vacia: sin nada que valga todavía.
import { useState } from 'react'
import type { AccionHecho, Hecho, Hechos } from '../lib/bridge'
import { Pagina } from '../components/Pagina'
import { LoQueValeHoy, PorAclarar } from '../panels/LoQueValeHoy'
import { proveedorDe } from '../../main/motores/proveedor-persona'

const AHORA = Date.parse('2026-11-14T09:30:00.000Z')
const hace = (h: number) => new Date(AHORA - h * 3_600_000).toISOString()
const DIA = 24
let n = 0
const hecho = (texto: string, x: Partial<Hecho> = {}): Hecho => {
  n += 1
  const tema = x.tema_dicho ? x.tema_dicho.replace(/\s+/g, '-') : null
  return { n, id: `e${n}`, texto, ambito: 'tú', donde: 'ti', tema, tema_dicho: null, desde: hace(n * 5), hasta: null, apuntado: hace(n * 5), caducado: null,
    sustituido_por: null, fuente: 'tú', tarea: null, motor: null, confianza: 0.95, veredicto: null, confirmaciones: 0, ultima: null, fijado: false, choca_con: null,
    vigente: true, ...x }
}
const ia = (motor: string, tarea: string) => ({ fuente: `taller:${tarea}:${motor}`, motor, tarea, confianza: 0.7 })
const WEB = { ambito: 'proyecto:/home/ana/web-del-despacho', donde: 'web-del-despacho' }
const ESME = { ambito: 'repo:github.com/ana/esme', donde: 'esme' }

const HOY: Hecho[] = [
  hecho('Respóndeme en español; el código y los commits, en inglés.', { tema_dicho: 'idioma', fijado: true, desde: hace(30 * DIA) }),
  hecho('Directo y sin relleno: primero la respuesta, luego el porqué.', { tema_dicho: 'cómo me hablas', confirmaciones: 3, desde: hace(12 * DIA) }),
  hecho('Trabajo en Ubuntu 24.04 con dos pantallas; la terminal es fish.', { tema_dicho: 'mi ordenador', ...ia('claude', 'a1'), veredicto: 'te-lo-quedaste', desde: hace(3 * DIA) }),
  hecho('Por la mañana, lo que pide pensar; por la tarde, revisar.', { tema_dicho: 'horario', fuente: 'mcp', confianza: 0.4, desde: hace(20 * DIA) }),
  hecho('Postgres 16 en el servidor; SQLite solo para probar en local.', { ...WEB, tema_dicho: 'base de datos', desde: hace(2 * DIA) }),
  hecho('Se publica con un push a main. Nunca a mano en el servidor.', { ...WEB, tema_dicho: 'publicar', ...ia('gemini', 'b2'), veredicto: 'te-lo-quedaste', desde: hace(6 * DIA) }),
  hecho('Tailwind v4 con los colores del tema; nada de colores sueltos.', { ...WEB, tema_dicho: 'estilos', desde: hace(9 * DIA) }),
  hecho('Hasta el viernes no se publica nada: la clienta está revisando.', { ...WEB, fuente: 'mcp', confianza: 1, desde: hace(5), vence: '2026-11-20T22:59:59.000Z' }),
  hecho('Antes de tocar una regla, una prueba que caiga.', { ...ESME, tema_dicho: 'pruebas', confirmaciones: 2, desde: hace(4 * DIA) }),
]
const tuyo = hecho('pnpm en todos los proyectos.', { tema_dicho: 'gestor de paquetes', desde: hace(20 * DIA) })
const deIA = hecho('npm: el proyecto ya trae package-lock.json.', { ...WEB, tema_dicho: 'gestor de paquetes', ...ia('claude', 'c3'), desde: hace(2), choca_con: tuyo.n })
const ANTES: Hecho[] = [
  hecho('MongoDB, por probar.', { ...WEB, tema_dicho: 'base de datos', desde: hace(60 * DIA), hasta: hace(31 * DIA), vigente: false, sustituido_por: 0 }),
  hecho('MySQL 8 en el servidor de siempre.', { ...WEB, tema_dicho: 'base de datos', ...ia('claude', 'd4'), desde: hace(31 * DIA), hasta: hace(2 * DIA), vigente: false }),
]

const nucleoDe = (hs: Hecho[], pares: [number, number][]) => {
  const vivos = hs.filter((h) => h.vigente && h.donde === 'ti')   // sin carpeta, el núcleo es solo lo tuyo
  const lineas = ['[lo que sé hoy] Lo que vale ahora. Si algo cambió, guárdalo con `remember` y su `tema`: la mente recuerda lo de antes.']
  for (const donde of [...new Set(vivos.map((h) => h.donde))]) {
    lineas.push(donde === 'ti' ? 'De ti:' : `De ${donde}:`)
    for (const h of vivos.filter((x) => x.donde === donde)) lineas.push(`- ${h.tema_dicho ? `${h.tema_dicho}: ` : ''}${h.texto}${h.vence ? ` (hasta el ${new Date(h.vence).getDate()}-nov)` : ''}${h.veredicto === 'te-lo-quedaste' ? ' (te lo quedaste)' : ''}${h.choca_con || vivos.some((y) => y.choca_con === h.n) ? ' · por aclarar' : ''}`)
  }
  const texto = lineas.join('\n')
  return { texto, ids: vivos.map((h) => h.id), tokens: Math.round(texto.length / 3.6), hechos: vivos.length, ...(pares.some((p) => vivos.some((h) => p.includes(h.n))) ? { por_aclarar: 1 } : {}) }
}

export function PiezaMemoria() {
  const q = new URLSearchParams(location.search)
  const [hechos, setHechos] = useState<Hecho[]>(() => (q.get('vacia') !== null ? [] : [...HOY, tuyo, deIA]))
  const [pares, setPares] = useState<[number, number][]>(() => (q.get('vacia') !== null ? [] : [[deIA.n, tuyo.n]]))
  const datos: Hechos = { hechos, por_aclarar: pares, nucleo: nucleoDe(hechos, pares) }
  const onMover = async (k: number, a: AccionHecho) => {
    await new Promise((r) => setTimeout(r, 350))
    if (q.get('falla') !== null) return 'La memoria no responde: vuelve a intentarlo en un momento.'
    if (a === 'fijar' || a === 'soltar') { setHechos((hs) => hs.map((h) => (h.n === k ? { ...h, fijado: a === 'fijar' } : h))); return null }
    const par = pares.find((p) => p.includes(k))
    if (!par) return null
    setPares((ps) => ps.filter((p) => p !== par))
    if (a === 'elegir') {
      const otro = par[0] === k ? par[1] : par[0]
      setHechos((hs) => hs.map((h) => (h.n === otro ? { ...h, vigente: false, hasta: new Date(AHORA).toISOString() } : h.n === k ? { ...h, choca_con: null, fuente: 'tú', motor: null, tarea: null } : h)))
    } else setHechos((hs) => hs.map((h) => (par.includes(h.n) ? { ...h, choca_con: null } : h)))
    return null
  }
  const historia = async (k: number) => {
    await new Promise((r) => setTimeout(r, 250))
    const h = hechos.find((x) => x.n === k)
    return h?.tema_dicho === 'base de datos' ? [...ANTES, h] : h ? [h] : []
  }
  const nombreIA = (m: string) => proveedorDe(m).nombre
  return (
    <div className="h-full overflow-y-auto bg-fondo">
      <Pagina titulo="Tu memoria" entrada="Lo que Esme recuerda de ti y de tu trabajo, cada cosa con su fuente. Tus IAs lo leen antes de contestar, y lo que olvides se borra con certificado.">
        <PorAclarar datos={datos} ahora={AHORA} nombreIA={nombreIA} onMover={onMover} />
        <LoQueValeHoy datos={datos} ahora={AHORA} nombreIA={nombreIA} onMover={onMover} historia={historia} />
      </Pagina>
    </div>
  )
}
