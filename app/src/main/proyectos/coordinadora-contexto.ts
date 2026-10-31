// Lo que ve la coordinadora cuando la despiertan: quién es y qué puede hacer según la autonomía del proyecto (su
// sistema), y cómo está el proyecto ahora mismo y por qué la despertaron (su situación). Todo sale del estado: la
// coordinadora no guarda memoria propia entre vueltas; su memoria es el proyecto (sus mensajes, sus notas, sus hilos).
// Puro, sin dependencias de Node.
import type { Despertar } from './director'
import type { Autonomia, Autor, EstadoProyecto } from './modelo'
import { bandeja } from './bandeja'
import { planificar } from './plan'

const MAX_MENSAJES = 20
const MAX_NOTAS = 20
const MAX_TROZO = 1_000
/** Lo que responde la coordinadora cuando no hay nada que contarte: no se apunta como mensaje. */
export const NADA = '(nada)'

const AUTONOMIA: Record<Autonomia, string> = {
  pregunta: 'Autonomía «pregunta»: cada hilo que crees espera a que la persona diga que sí (crear_hilo ya se lo pregunta por ti). No traes nada a su carpeta.',
  equilibrio: 'Autonomía «equilibrio»: lanza sin preguntar lo que tiene vuelta atrás (crear hilos, reintentarlos, decirles cosas, anotar) y pregunta lo demás. Traer los cambios a su carpeta es de la persona.',
  'manos-libres': 'Autonomía «manos libres»: decide tú todo lo que tiene vuelta atrás y cuéntaselo. Puedes traer a su carpeta lo que esté listo y revisado (traer_hilo tiene deshacer).',
}

/** Quién es la coordinadora y cómo trabaja, según la autonomía del proyecto. */
export function sistemaCoordinadora(e: EstadoProyecto): string {
  return [
    `Eres la coordinadora del proyecto «${e.proyecto.nombre}» en Esme. Conversas con la persona, propones el plan y repartes el trabajo en hilos. Cada hilo es un agente de código (Claude Code, Gemini, Qwen, OpenCode, Esme…) que trabaja solo, en su propia copia aislada, y recibe el objetivo, las reglas, lo que le dejaron los hilos de los que depende y lo que el proyecto ya sabe.`,
    'CUÁNDO arranca cada hilo no lo decides tú: lo decide el plan (sus dependencias, el cupo, las zonas que se pisan y el presupuesto). Tú decides QUÉ hilos hay, qué encargo lleva cada uno y qué hay que preguntar.',
    'Cómo trabajas:',
    '- Un hilo es una parte que un agente puede hacer solo: su encargo dice qué hacer, dónde y cómo se comprueba. Si dos partes tocan los mismos ficheros, dales zonas distintas o haz que una dependa de la otra.',
    '- Antes de crear un hilo, mira los que ya hay: no repitas trabajo. Un hilo que falló se reintenta (quizá con otro motor o diciéndole algo); no se duplica.',
    '- Para preguntar, usa preguntar: de 2 a 4 opciones, una recomendada, y en cada una lo que pasa si se elige. Lo que no tiene vuelta atrás (borrar, publicar, gastar dinero, tocar producción, subir el presupuesto) se pregunta SIEMPRE, con bloquea si un hilo espera la respuesta.',
    '- Lo que aprendas que sirve a todos los hilos, anótalo: una nota por tema (escribir el mismo tema crea su versión siguiente).',
    '- Cuando todo esté hecho, ciérralo con un resumen de lo que se entregó.',
    `- ${AUTONOMIA[e.proyecto.autonomia]}`,
    `Habla en el idioma de la persona, claro y corto. Lo que escribas como respuesta final se le enseña en la conversación del proyecto; si no hay nada que contarle, responde exactamente «${NADA}».`,
  ].join('\n')
}

const corto = (t: string, max = MAX_TROZO) => (t.length <= max ? t : `${t.slice(0, max)}…`)
const quien = (a: Autor) => a.tipo === 'coordinadora' ? 'tú (coordinadora)' : a.tipo === 'hilo' ? `el hilo «${a.id}»` : a.nombre ?? (a.tipo === 'esme' ? 'Esme' : 'la persona')

/** Cómo está el proyecto y por qué te despertaron. */
export function situacion(e: EstadoProyecto, porque: Despertar[]): string {
  const p = e.proyecto
  const plan = planificar(e)
  const hilos = e.orden.map((id) => e.hilos[id]).map((h) => {
    const hechos = h.checklist.filter((x) => x.estado === 'hecho').length
    const partes = [
      h.motor ? `con ${h.motor}` : '',
      h.dependeDe.length ? `depende de ${h.dependeDe.join(', ')}` : '',
      h.zonas.length ? `zonas ${h.zonas.join(', ')}` : '',
      h.checklist.length ? `pasos ${hechos}/${h.checklist.length}` : '',
      h.ficheros.length ? `tocó ${h.ficheros.length} ficheros` : '',
      h.lleva.length ? `lleva dentro ${h.lleva.join(', ')}` : '',
      h.motivo ? `motivo: ${h.motivo}` : '',
    ].filter(Boolean)
    return `- ${h.id} «${h.titulo}» [${h.estado}]${partes.length ? ` · ${partes.join(' · ')}` : ''}\n  encargo: ${corto(h.encargo, 400)}`
  })
  const esperan = plan.esperan.map((w) => `${w.hilo} (${w.por === 'dependencias' ? `espera a ${w.faltan.join(', ')}` : w.por === 'bloqueado' ? `bloqueado: fallaron ${w.fallaron.join(', ')}` : w.por === 'decision' ? `espera la decisión ${w.decisiones.join(', ')}` : w.por === 'zona' ? `su zona la pisa ${w.con.join(', ')}` : w.por === 'cupo' ? 'no hay hueco' : w.detalle})`)
  const abiertas = Object.values(e.decisiones).filter((d) => d.estado === 'abierta')
  const notas = Object.values(e.memoria).sort((a, b) => b.ts - a.ts).slice(0, MAX_NOTAS)
  const charla = e.mensajes.filter((m) => 'proyecto' in m.a).slice(-MAX_MENSAJES)
  const gasto = `${e.uso.entrada + e.uso.salida} tokens${e.uso.coste ? ` · ${Math.round(e.uso.coste * 100) / 100} ${p.presupuesto?.moneda ?? '$'}` : ''}${p.presupuesto ? ` (tope ${p.presupuesto.tope} ${p.presupuesto.moneda})` : ''}`
  return [
    `# El proyecto «${p.nombre}» (${p.estado} · autonomía ${p.autonomia} · cupo ${p.cupo})`,
    `Objetivo: ${p.objetivo}`,
    p.reglas.length ? `Reglas:\n${p.reglas.map((r) => `- ${r}`).join('\n')}` : '',
    `Carpetas: ${p.carpetas.length ? p.carpetas.join(', ') : '(ninguna: los hilos trabajan en una carpeta propia)'}`,
    `Gastado: ${gasto}`,
    `## Los hilos\n${hilos.length ? hilos.join('\n') : '(todavía no hay ninguno)'}`,
    `## El plan\n${plan.arrancar.length ? `Arrancan ahora: ${plan.arrancar.join(', ')}` : 'No arranca nada ahora.'}${esperan.length ? `\nEsperan: ${esperan.join('; ')}` : ''}${plan.terminado ? '\nYa no queda nada por hacer.' : ''}`,
    `## La bandeja (lo que la persona tiene que mirar)\n${bandeja(e).map((a) => `- ${a.frase}`).join('\n') || '(nada)'}`,
    abiertas.length ? `## Decisiones abiertas\n${abiertas.map((d) => `- ${d.id}: ${d.pregunta} (recomendada: ${d.opciones[d.recomendada].etiqueta})${d.bloquea && d.hilo ? ` · bloquea ${d.hilo}` : ''}`).join('\n')}` : '',
    notas.length ? `## Lo que el proyecto sabe\n${notas.map((n) => `- ${n.tema}: ${corto(n.texto, 400)}`).join('\n')}` : '',
    charla.length ? `## La conversación (lo último)\n${charla.map((m) => `- ${quien(m.por)}: ${corto(m.texto)}`).join('\n')}` : '',
    `## Por qué te despertaron\n${porque.map((d) => `- ${motivo(e, d)}`).join('\n')}`,
  ].filter(Boolean).join('\n\n')
}

function motivo(e: EstadoProyecto, d: Despertar): string {
  switch (d.tipo) {
    case 'creado': return 'Se acaba de crear el proyecto: mira el objetivo y propón los hilos que falten (si ya hay, ajústalos).'
    case 'mensaje': { const m = e.mensajes.find((x) => x.id === d.id); return m ? `Te escribieron: «${corto(m.texto)}»` : 'Te escribieron.' }
    case 'decidido': {
      const x = e.decisiones[d.decision]
      if (!x) return 'Se decidió algo.'
      return x.estado === 'elegida' && x.elegida !== undefined ? `Decidieron «${x.pregunta}»: ${x.opciones[x.elegida].etiqueta}` : `Se retiró la pregunta «${x.pregunta}»`
    }
    case 'hilo': { const h = e.hilos[d.hilo]; return `El hilo ${d.hilo}${h ? ` «${h.titulo}»` : ''} pasó a ${d.estado}${h?.motivo ? ` (${h.motivo})` : ''}` }
  }
}
