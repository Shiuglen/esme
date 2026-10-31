// Lo que recibe un hilo al arrancar. Un agente suelto empieza en blanco; uno de un proyecto empieza sabiendo: para qué
// es el proyecto y sus reglas, qué le toca a él y dónde, qué entregaron los hilos de los que depende, qué hacen ahora
// mismo los demás (para no pisarse) y lo que el proyecto ya aprendió (sus notas). La herencia de la mente del Taller va
// aparte y se suma: esto es la memoria del PROYECTO, aquella la de la persona.
// Cabe en un presupuesto: si no cabe todo, se recortan primero las notas más viejas y después las listas largas; el
// encargo del hilo nunca se recorta.
// Puro, sin dependencias de Node.
import { VIVOS, type Autor, type EstadoProyecto, type Hilo } from './modelo'

export const MAX_CARACTERES = 12_000
const MAX_FICHEROS = 20

const AUTONOMIA: Record<string, string> = {
  pregunta: 'Antes de cualquier cambio que no sea leer, explica lo que vas a hacer y espera.',
  equilibrio: 'Haz lo que tenga vuelta atrás sin preguntar; lo que no la tenga (borrar, publicar, gastar), pregúntalo antes.',
  'manos-libres': 'Decide tú todo lo que tenga vuelta atrás; lo que no la tenga (borrar, publicar, gastar), pregúntalo siempre.',
}

const quien = (a: Autor) => a.tipo === 'coordinadora' ? 'la coordinadora' : a.tipo === 'hilo' ? `el hilo «${a.id}»` : a.nombre ?? (a.tipo === 'esme' ? 'Esme' : 'tú')
const lista = (xs: string[], max: number) => xs.length <= max ? xs.join(', ') : `${xs.slice(0, max).join(', ')} y ${xs.length - max} más`

/** El encargo entero que recibe el agente del hilo `id`. */
export function encargoDeHilo(e: EstadoProyecto, id: string, o: { maxCaracteres?: number } = {}): string {
  const h = e.hilos[id]
  if (!h) throw new Error(`El hilo «${id}» no existe en el proyecto.`)
  const max = o.maxCaracteres ?? MAX_CARACTERES
  const p = e.proyecto
  // lo que le dijeron a este hilo (tú o la coordinadora) es parte de su encargo: no se recorta
  const dichos = e.mensajes.filter((m) => 'hilo' in m.a && m.a.hilo === id).map((m) => `- ${quien(m.por)}: ${m.texto}`)
  const cabeza = [
    `Trabajas en el proyecto «${p.nombre}», junto a otros agentes. El objetivo del proyecto: ${p.objetivo}`,
    p.reglas.length ? `Las reglas del proyecto (mandan sobre cualquier costumbre tuya):\n${p.reglas.map((r) => `- ${r}`).join('\n')}` : '',
    AUTONOMIA[p.autonomia] ?? '',
  ]
  const tuyo = [
    `## Tu parte: ${h.titulo}\n${h.encargo}`,
    h.zonas.length ? `Trabaja solo en: ${h.zonas.join(', ')}. Si de verdad necesitas tocar algo fuera, dilo en tu mensaje final: otro agente puede estar ahí.` : '',
    dichos.length ? `## Lo que te dijeron\n${dichos.join('\n')}` : '',
  ]
  const deps = h.dependeDe.map((d) => e.hilos[d]).map((d) => entrega(d))
  const companeros = e.orden.map((x) => e.hilos[x]).filter((x) => x.id !== id && VIVOS.includes(x.estado))
    .map((x) => `- «${x.titulo}»${x.zonas.length ? ` (en ${x.zonas.join(', ')})` : ''}${x.motor ? `, con ${x.motor}` : ''}`)
  const cierre = 'Al acabar, deja en tu último mensaje qué hiciste, qué no pudiste hacer y cómo se comprueba. Si aprendiste algo que sirve a los demás agentes del proyecto, dilo en una línea que empiece por «Nota:».'

  // las notas, de la más nueva a la más vieja: si no caben todas, se quedan fuera las viejas
  const notas = Object.values(e.memoria).sort((a, b) => b.ts - a.ts).map((n) => `- ${n.tema}: ${n.texto}`)
  const montar = (nNotas: number, conDeps: boolean) => [
    ...cabeza,
    ...tuyo,
    deps.length ? `## Lo que te dejaron los hilos de los que dependes\n${(conDeps ? deps : deps.map((x) => x.split('\n')[0])).join('\n')}` : '',
    companeros.length ? `## Quién más trabaja ahora (no toques lo suyo)\n${companeros.join('\n')}` : '',
    nNotas ? `## Lo que el proyecto ya sabe\n${notas.slice(0, nNotas).join('\n')}${nNotas < notas.length ? `\n- (y ${notas.length - nNotas} notas más antiguas)` : ''}` : '',
    cierre,
  ].filter(Boolean).join('\n\n')

  let n = notas.length, texto = montar(n, true)
  while (texto.length > max && n > 0) texto = montar(--n, true)
  if (texto.length > max) texto = montar(0, false)
  return texto
}

/** Lo que entregó un hilo, en pocas líneas: su estado, lo que dejó en la biblioteca y los ficheros que tocó. */
function entrega(d: Hilo): string {
  const estado = d.estado === 'hecho' ? 'hecho' : d.estado === 'para-revisar' ? 'terminado: su trabajo ya está en tu copia' : d.estado
  const lineas = [`- «${d.titulo}» (${estado}${d.motivo ? `: ${d.motivo}` : ''})`]
  if (d.resultados.length) lineas.push(`  entregó: ${d.resultados.map((r) => r.titulo ? `${r.titulo} (${r.ref})` : r.ref).join(' · ')}`)
  if (d.ficheros.length) lineas.push(`  tocó: ${lista(d.ficheros, MAX_FICHEROS)}`)
  return lineas.join('\n')
}

/** Las notas que un agente dejó en su mensaje final («Nota: tema: texto» o «Nota: texto»), para la memoria del proyecto.
 *  Sin tema, lo pone quien la guarda (el director usa el hilo: dos hilos no se pisan la misma nota sin querer). */
export function notasDelMensaje(texto: string): Array<{ tema?: string; texto: string }> {
  const notas: Array<{ tema?: string; texto: string }> = []
  for (const linea of texto.split('\n')) {
    const m = /^\s*(?:[-*]\s*)?\**nota\**\s*:\s*(.+)$/i.exec(linea)
    if (!m) continue
    const resto = m[1].trim()
    const t = /^([^:]{1,40}):\s*(.+)$/.exec(resto)
    // un tema es corto (hasta cuatro palabras): «Nota: el build tarda mucho si no hay caché: …» es una frase, no un tema
    if (t && t[1].trim().split(/\s+/).length <= 4) notas.push({ tema: t[1].trim().toLowerCase(), texto: t[2].trim() })
    else notas.push({ texto: resto })
  }
  return notas.filter((x) => x.texto)
}
