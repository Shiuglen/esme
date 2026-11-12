// El uso del motor, sin creerse sus cifras a ciegas.
//
// Los motores **no hablan todos el mismo idioma** sobre el uso, y el Taller tiene que entender a
// los dos:
//
// - **Acumulado** (lo que dice el ACP: «total input tokens across all turns»): cada informe trae la
//   suma de la sesión, así que lo que pasó en un turno es la **diferencia** con el informe anterior.
// - **Por turno**: cada informe trae solo ese turno. Entonces el valor **baja** de un turno a otro
//   (o al menos no crece de forma monótona), y lo que pasó es el valor entero.
//
// Y hay un tercer caso, el que dolía: hay motores (el de OpenCode reparte su acumulado entre
// varias tareas) cuyo contador **no es de la sesión**, y al reiniciar la app la tarea vuelve del
// disco con un acumulado que ya no cuadra. En ese caso el salto no es de este turno, y sumarlo
// **infla** los números de la app.
//
// Medido en esta máquina (scripts/banco_memoria.py): **16 de 150 turnos** con más tokens de entrada
// que la ventana del modelo, y el **84,6 %** de los tokens de entrada anotados venía de esos saltos.
//
// La regla final no depende del motor: **un turno no puede leer más tokens que la ventana del
// modelo**. Si el salto la supera, no es de este turno: se descarta y se vuelve a basar en lo que
// el motor dice.
//
// **La caché** (lo releído y lo escrito) viaja en el mismo informe y habla el mismo idioma que la
// entrada. Dos diferencias: solo existe si el motor la cuenta (callar no es un 0), y **no** lleva
// el tope de la ventana, porque un turno son muchas llamadas y cada una relee la conversación
// entera: 30 llamadas con 150.000 fichas releen 4,5 millones sin que nada vaya mal. Si el salto
// de la entrada es imposible, su caché cae con él: es del mismo informe ajeno.
//
// **Dos cosas que ya no se adivinan.** Si el motor declara su idioma (Claude Code saca el turno de sus
// propias llamadas: motores/claude-uso.ts), se le cree. Y un contador que baja justo al abrir una sesión
// nueva no ha cambiado de idioma: ha vuelto a empezar. Antes ese bajón dejaba la tarea «por turno» para
// siempre, y cada acumulado posterior se sumaba entero. El motor propio declara «acumulado»: el suyo es de la sesión,
// así que al abrir otra vuelve a empezar aunque el contador no baje.
export type Reportado = { entrada: number; salida: number; pensamiento: number; cacheLectura?: number; cacheEscritura?: number }
export type Modo = 'acumulado' | 'turno'
export type Estado = { anterior?: Reportado; modo?: Modo; reabierta?: boolean }
export type Delta = { delta: Reportado; estado: Estado; sospechoso: boolean }

const max0 = (x: number) => Math.max(0, x)

const CACHE = ['cacheLectura', 'cacheEscritura'] as const

export function deltaDeUso(reportado: Reportado, estado: Estado | undefined, ventana: number, declarado?: Modo): Delta {
  const rep: Reportado = { entrada: max0(reportado.entrada), salida: max0(reportado.salida), pensamiento: max0(reportado.pensamiento) }
  for (const k of CACHE) { const v = reportado[k]; if (typeof v === 'number' && Number.isFinite(v)) rep[k] = max0(v) }
  const prev = estado?.anterior
  let modo = declarado ?? estado?.modo
  // Un contador acumulado no baja nunca. Con la caché a favor, la entrada sin caché es de unas pocas
  // fichas y sube o baja al azar: lo releído delata antes al motor que informa por turno.
  const bajo = !!prev && (rep.entrada < prev.entrada || CACHE.some((k) => rep[k] !== undefined && prev[k] !== undefined && rep[k]! < prev[k]!))
  let entrada: number
  // Sesión nueva y el contador bajó: volvió a empezar. Este informe va entero y el idioma no cambia. Si el motor
  // declara que su acumulado es de la sesión, no hace falta que baje: una sesión nueva empieza de cero (y su primera
  // llamada puede leer más que toda la sesión anterior).
  const reinicio = !!estado?.reabierta && modo !== 'turno' && (bajo || declarado === 'acumulado')
  if (modo === 'turno') entrada = rep.entrada
  else if (!prev || reinicio) entrada = rep.entrada
  else if (bajo) { modo = 'turno'; entrada = rep.entrada }                         // el contador bajó: va por turno
  else { modo = modo ?? 'acumulado'; entrada = rep.entrada - prev.entrada }        // el contador sube: va acumulado

  const entero = modo === 'turno' || !prev || reinicio
  const salida = entero ? rep.salida : max0(rep.salida - prev!.salida)
  const pensamiento = entero ? rep.pensamiento : max0(rep.pensamiento - prev!.pensamiento)

  // Un turno no puede leer más tokens que la ventana del modelo: si lo hace, el salto es de otro
  // sitio (contador repartido, sesión reiniciada) y no se cuenta.
  const imposible = ventana > 0 && entrada > ventana
  const delta: Reportado = { entrada: imposible ? 0 : entrada, salida, pensamiento }
  for (const k of CACHE) if (rep[k] !== undefined) delta[k] = imposible ? 0 : entero ? rep[k]! : max0(rep[k]! - (prev![k] ?? 0))
  return { delta, estado: { anterior: rep, modo }, sospechoso: imposible }
}
