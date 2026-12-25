// Proyectos de mentira para el laboratorio (el modo web no tiene Taller ni director): los mismos eventos, el mismo
// reductor, el mismo plan y la misma bandeja que la app, guardados en memoria. Lo único inventado es la coordinadora,
// que contesta con una frase fija, y que nada arranca solo.
import { eventosDePedido, resumenDe, vistaDe } from '../../main/proyectos/canales'
import type { Autor, EstadoProyecto, EventoLeido, EventoProyecto } from '../../main/proyectos/modelo'
import { llevaTodo } from '../../main/proyectos/plan'
import { desdePlantilla, PLANTILLAS_CASA } from '../../main/proyectos/plantillas'
import { reducir } from '../../main/proyectos/reductor'
import type { ApiProyectos } from '../proyectos/api'

const TU: Autor = { tipo: 'persona' }
const COORD: Autor = { tipo: 'coordinadora' }
const MIN = 60_000

type Guardado = { eventos: EventoLeido[]; estado: EstadoProyecto }

export function apiDeMentira(semilla: Array<Array<[number, EventoProyecto]>>): ApiProyectos {
  const ahora = Date.now()
  const proyectos = new Map<string, Guardado>()
  const oyentes = new Set<(x: { id: string; vista: ReturnType<typeof vistaDe> }) => void>()
  const pensadores = new Set<(x: { id: string; pensando: boolean }) => void>()
  for (const evs of semilla) {
    const eventos = [...evs].sort((x, y) => y[0] - x[0]).map(([hace, ev], n): EventoLeido => ({ ...ev, n, ts: ahora - hace * MIN }))
    const estado = reducir(eventos)!
    proyectos.set(estado.proyecto.id, { eventos, estado })
  }
  const hacer = (id: string, evs: EventoProyecto[]) => {
    const g = proyectos.get(id)!
    for (const ev of evs) g.eventos.push({ ...ev, n: g.eventos.length, ts: Date.now() })
    g.estado = reducir(g.eventos)!
    const vista = vistaDe(g.estado)
    for (const f of oyentes) f({ id, vista })
    return vista
  }
  const falta = { ok: false as const, error: 'Ese proyecto no está.' }
  const contesta = (id: string, texto: string) => {
    for (const f of pensadores) f({ id, pensando: true })
    setTimeout(() => {
      hacer(id, [{ tipo: 'mensaje', id: `c${Date.now()}`, por: COORD, a: { proyecto: true }, texto: `Entendido: «${texto.slice(0, 80)}». En la app de verdad aquí reparto el trabajo en hilos y te cuento.` }])
      for (const f of pensadores) f({ id, pensando: false })
    }, 1200)
  }

  return {
    lista: async () => ({ ok: true, proyectos: [...proyectos.values()].map((g) => resumenDe(g.estado)), ajenos: [] }),
    ver: async (id) => { const g = proyectos.get(id); return g ? { ok: true, vista: vistaDe(g.estado) } : falta },
    plantillas: async () => ({ ok: true, plantillas: PLANTILLAS_CASA, rechazadas: [] }),
    crear: async (c) => {
      const p = PLANTILLAS_CASA.find((x) => x.id === c.plantilla)
      if (!p) return { ok: false, error: 'No hay esa plantilla.' }
      const id = `p${proyectos.size + 1}`
      const evs = desdePlantilla(p, { id, carpetas: c.carpeta ? [c.carpeta] : [], por: TU, valores: c.valores ?? {}, ...(c.nombre ? { nombre: c.nombre } : {}), ...(c.objetivo ? { objetivo: c.objetivo } : {}) })
      const eventos = evs.map((ev, n): EventoLeido => ({ ...ev, n, ts: Date.now() }))
      proyectos.set(id, { eventos, estado: reducir(eventos)! })
      return { ok: true, id, vista: vistaDe(proyectos.get(id)!.estado) }
    },
    pedir: async (id, pedido) => {
      const g = proyectos.get(id); if (!g) return falta
      const evs = eventosDePedido(pedido, { por: TU, nuevoId: () => `m${Date.now()}`, hilos: g.estado.orden })
      if ('error' in evs) return { ok: false, error: evs.error }
      const vista = hacer(id, evs)
      if (pedido.que === 'mensaje') contesta(id, pedido.texto)
      return { ok: true, vista }
    },
    decir: async (id, hilo, texto) => proyectos.has(id)
      ? { ok: true, entregado: true, vista: hacer(id, [{ tipo: 'mensaje', id: `h${Date.now()}`, por: TU, a: { hilo }, texto }]) } : falta,
    parar: async (id, hilo) => proyectos.has(id) ? { ok: true, vista: hacer(id, [{ tipo: 'hilo-estado', hilo, estado: 'parado', motivo: 'lo paraste tú' }]) } : falta,
    reintentar: async (id, hilo) => proyectos.has(id) ? { ok: true, vista: hacer(id, [{ tipo: 'hilo-estado', hilo, estado: 'en-cola' }]) } : falta,
    traer: async (id, hilo) => {
      const g = proyectos.get(id); if (!g) return falta
      return { ok: true, vista: hacer(id, [hilo, ...llevaTodo(g.estado, hilo)].map((h): EventoProyecto => ({ tipo: 'hilo-estado', hilo: h, estado: 'hecho' }))) }
    },
    onCambio: (f) => { oyentes.add(f); return () => oyentes.delete(f) },
    onPensando: (f) => { pensadores.add(f); return () => pensadores.delete(f) },
  }
}

const hilo = (id: string, titulo: string, encargo: string, x: Partial<Extract<EventoProyecto, { tipo: 'hilo' }>> = {}): EventoProyecto =>
  ({ tipo: 'hilo', id, titulo, encargo, por: COORD, ...x })
const estado = (h: string, e: Extract<EventoProyecto, { tipo: 'hilo-estado' }>['estado'], motivo?: string): EventoProyecto => ({ tipo: 'hilo-estado', hilo: h, estado: e, ...(motivo ? { motivo } : {}) })

/** Tres proyectos de ejemplo: uno con de todo (para ver la página llena), uno en pausa y uno hecho. */
export const SEMILLA: Array<Array<[number, EventoProyecto]>> = [
  [
    [300, { tipo: 'proyecto', id: 'orquesta', nombre: 'Llevar la orquestación de proyectos a Esme', objetivo: 'Una coordinadora que conversa y abre hilos, cada hilo con su motor y su copia, memoria compartida, decisiones y una biblioteca de resultados.', reglas: ['TDD con mutantes en cada módulo', 'Nada irreversible sin preguntar'], carpetas: ['/home/tú/esme'], autonomia: 'equilibrio', cupo: 2, presupuesto: { tope: 5, moneda: '$' }, por: TU }],
    [299, { tipo: 'mensaje', id: 'm1', por: TU, a: { proyecto: true }, texto: 'Trae a Esme lo de proyectos y orquestación en la nube, y supéralo. No te limites a lo que digo.' }],
    [298, { tipo: 'mensaje', id: 'm2', por: COORD, a: { proyecto: true }, texto: 'Lo reparto en cinco hilos:\n\n1. **El núcleo**: el registro, el plan y la bandeja.\n2. **El director**, que lanza los hilos en el Taller.\n3. **La coordinadora**, con sus herramientas.\n4. **La página**, cuando estén las dos de arriba.\n5. **La documentación**, al final.\n\nLos dos primeros van ya; el resto, en cuanto haya hueco.' }],
    [297, hilo('nucleo', 'Escribir el núcleo de proyectos', 'El registro de eventos compatible con el kit, el reductor, el plan (dependencias, cupo, zonas, presupuesto) y la bandeja ordenada por urgencia. Pruebas con mutantes.', { zonas: ['app/src/main/proyectos/**'], motor: 'claude' })],
    [296, hilo('director', 'Conectar el director al Taller', 'Que el director escuche al Taller, apunte lo que cambia y arranque lo que diga el plan. Al reabrir Esme, se pone al día.', { dependeDe: ['nucleo'], motor: 'qwen-code' })],
    [295, hilo('coordinadora', 'Darle herramientas a la coordinadora', 'Un modelo con herramientas (crear hilo, preguntar, anotar, parar, cerrar) probado con un modelo falso. Lo gratis primero.', { dependeDe: ['nucleo'], motor: 'esme' })],
    [294, hilo('pagina', 'Hacer la página de Proyectos', 'La lista, crear desde plantilla y el proyecto abierto: conversación, hilos por fases, bandeja, memoria y biblioteca.', { dependeDe: ['director', 'coordinadora'] })],
    [293, hilo('docs', 'Contar lo hecho en la fuente de verdad', 'Añadir la sección de proyectos al final de docs/ESME.md y su copia en el vault.', { dependeDe: ['nucleo'], zonas: ['docs/**'], motor: 'gemini' })],
    [292, hilo('migrar', 'Migrar los proyectos viejos del kit', 'Leer los registros de sesiones del kit y convertirlos a proyectos, sin perder la cadena de sha256.', { motor: 'gemini' })],
    [290, { tipo: 'hilo-tarea', hilo: 'nucleo', tarea: 't-nucleo' }], [289, estado('nucleo', 'trabajando')],
    [288, { tipo: 'hilo-tarea', hilo: 'migrar', tarea: 't-migrar' }], [287, estado('migrar', 'trabajando')],
    [200, { tipo: 'checklist', hilo: 'nucleo', pasos: [{ texto: 'El registro', estado: 'hecho' }, { texto: 'El reductor', estado: 'hecho' }, { texto: 'El plan', estado: 'hecho' }, { texto: 'La bandeja', estado: 'hecho' }] }],
    [199, { tipo: 'ficheros', hilo: 'nucleo', rutas: ['app/src/main/proyectos/registro.ts', 'app/src/main/proyectos/reductor.ts', 'app/src/main/proyectos/plan.ts', 'app/src/main/proyectos/bandeja.ts', 'app/src/main/proyectos/choques.ts'] }],
    [198, { tipo: 'uso', hilo: 'nucleo', tarea: 't-nucleo', entrada: 412_000, salida: 38_000, coste: 0.84 }],
    [197, { tipo: 'resultado', hilo: 'nucleo', resultado: { tipo: 'rama', ref: 'claude/proyectos', titulo: 'La rama del núcleo' } }],
    [196, estado('nucleo', 'hecho')],
    [180, estado('migrar', 'fallido', 'Gemini CLI se quedó sin cuota y ningún otro motor pudo seguir.')],
    [120, { tipo: 'hilo-tarea', hilo: 'director', tarea: 't-director' }], [119, estado('director', 'trabajando')],
    [118, { tipo: 'hilo-tarea', hilo: 'coordinadora', tarea: 't-coord' }], [117, estado('coordinadora', 'trabajando')],
    [60, { tipo: 'checklist', hilo: 'director', pasos: [{ texto: 'El puerto con el Taller', estado: 'hecho' }, { texto: 'Ponerse al día al abrir', estado: 'hecho' }, { texto: 'El testigo', estado: 'hecho' }] }],
    [59, { tipo: 'ficheros', hilo: 'director', rutas: ['app/src/main/proyectos/director.ts', 'app/src/main/proyectos/puerto.ts', 'app/src/main/ipc-proyectos.ts'] }],
    [58, { tipo: 'uso', hilo: 'director', tarea: 't-director', entrada: 220_000, salida: 21_000, coste: 0 }],
    [57, estado('director', 'para-revisar')],
    [40, { tipo: 'checklist', hilo: 'coordinadora', pasos: [{ texto: 'Las herramientas', estado: 'hecho' }, { texto: 'El contexto que recibe', estado: 'hecho' }, { texto: 'Probarla con un modelo falso', estado: 'en-curso' }, { texto: 'Conectarla en la app', estado: 'pendiente' }] }],
    [39, { tipo: 'uso', hilo: 'coordinadora', tarea: 't-coord', entrada: 90_000, salida: 9_000, coste: 0.12 }],
    [30, { tipo: 'hilo-tarea', hilo: 'docs', tarea: 't-docs' }], [29, estado('docs', 'te-espera', 'pide permiso para escribir docs/ESME.md')],
    [25, { tipo: 'decision', id: 'q-pr', pregunta: '¿Abro la PR en cuanto la página esté hecha?', motivo: 'Subir la rama es reversible, pero la PR avisa a quien la siga.', opciones: [
      { etiqueta: 'Sí, ábrela como borrador', consecuencia: 'La abro como borrador y te paso el enlace.' },
      { etiqueta: 'Espera a que la pruebe', consecuencia: 'La dejo en la rama; la abres tú cuando quieras.', efectos: [{ tipo: 'nota', tema: 'La PR', texto: 'Esperar a que el equipo la pruebe.' }] }], recomendada: 0, hilo: 'pagina', bloquea: true, por: COORD }],
    [24, { tipo: 'mensaje', id: 'm3', por: COORD, a: { proyecto: true }, texto: 'El director ya está listo para revisar. «Migrar los proyectos viejos» se quedó sin cuota: lo dejo parado hasta que entres en otra cuenta o me digas que lo reintente.' }],
    [100, { tipo: 'nota', tema: 'Cómo se prueba', texto: 'vitest en un entorno limpio y `tsc --noEmit`. Cada módulo, con sus mutantes.', autor: COORD }],
    [90, { tipo: 'nota', tema: 'Lo que no se toca', texto: 'El laboratorio de otra sesión, `taller.ts` y `docs/ESME.md` (solo se añade al final).', autor: TU }],
    [20, { tipo: 'resultado', resultado: { tipo: 'fichero', ref: 'docs/superpowers/specs/2026-10-31-proyectos.md', titulo: 'La spec de Proyectos' } }],
    [15, { tipo: 'resultado', hilo: 'director', resultado: { tipo: 'pr', ref: 'https://github.com/tu-usuario/esme/pull/3', titulo: 'Proyectos: Esme orquesta equipos de agentes' } }],
  ],
  [
    [3000, { tipo: 'proyecto', id: 'version', nombre: 'Lanzar la versión 0.2', objetivo: 'Instaladores para Linux, Windows y macOS, con las notas de la versión y la Tienda firmada.', autonomia: 'pregunta', cupo: 3, por: TU }],
    [2990, hilo('notas', 'Escribir las notas de la versión', 'Las notas en español e inglés, desde los commits desde la 0.1.1.')],
    [2989, hilo('linux', 'Compilar el AppImage y el .deb', 'Con electron-builder en la CI.')],
    [2988, hilo('firma', 'Firmar el catálogo de la Tienda', 'Con la llave de release.', { dependeDe: ['notas'] })],
    [2900, estado('notas', 'hecho')], [2800, estado('linux', 'hecho')],
    [2700, { tipo: 'ajuste', cambios: { estado: 'pausado' }, por: TU }],
  ],
  [
    [9000, { tipo: 'proyecto', id: 'memoria', nombre: 'Investigar la memoria de los agentes', objetivo: 'Comparar mem0, Letta y TencentDB con la memoria de Esme, con el mismo banco.', autonomia: 'manos-libres', cupo: 4, por: TU }],
    [8990, hilo('mem0', 'Medir mem0 con el banco de Esme', 'Mismo corpus, mismas preguntas y mismo presupuesto.')],
    [8989, hilo('letta', 'Leer cómo recuerda Letta', 'Prácticas, no código.')],
    [8000, estado('mem0', 'hecho')], [7900, estado('letta', 'hecho')],
    [7800, { tipo: 'uso', entrada: 50_000, salida: 4_000, coste: 0.02 }],
    [7700, { tipo: 'ajuste', cambios: { estado: 'hecho' }, por: TU }],
  ],
]
