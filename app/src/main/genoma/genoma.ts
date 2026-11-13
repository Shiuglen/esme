// El genoma de Esme: todo lo que se puede variar de cómo trabaja, en un solo sitio y con sus límites.
//
// Por qué existe: Esme va a mejorarse sola. Un taller nocturno, al estilo de la Darwin Gödel Machine, probará variantes
// de esta configuración contra un banco de tareas reales y solo se quedará con una si baja el coste sin bajar lo
// comprobado en tareas que no vio. Para eso hace falta saber qué se puede variar y entre qué límites (GENES), aplicar una
// variante sin tocar el código (aplicarVariante), decirle a la persona en llano qué cambia (fraseDeVariante) y poder
// activarla y deshacerla en un gesto (activo.ts). Lo que no está en GENES no se varía, aunque esté en el genoma.
//
// Lo que NUNCA es gen, y por eso ni siquiera vive aquí:
// - El examen: el recibo (taller/recibo.ts), volver a correr la comprobación (taller/recomprobar.ts) y las pruebas del
//   banco. Un bucle que puede cambiar su examen aprende a contentarlo.
// - Las vallas: lo que una tarea no puede tocar (FUERA_DE_LA_TAREA en motores/claude-cli.ts) y, dentro de cada
//   instrucción, la frase que protege a la persona o dice la verdad de un fallo («no la busques fuera de la copia», «dilo
//   tal cual», «no lo tapes», y en el motor propio «verifica» y «di cómo lo verificaste»). Esas frases van en su módulo y se pegan detrás de la parte que sí varía: una variante más
//   corta sale más barata, y el banco no ve el daño de quitar una valla.
//
// Lo que está aquí pero no es gen: los hechos (lo que cuesta cada ficha, lo que vive la caché, lo que pesa la nota) y lo
// que el banco no puede medir (los supuestos de la ventana de tu plan, las herramientas de Windows). Están para que haya
// una sola fuente de verdad y para que la huella cubra la configuración entera, pero cambiarlos sería mentirse sobre el
// coste o afinar a ciegas.
//
// Puro y sin Node: la ventana importa sus tipos y sus frases. De los módulos que leen el genoma solo se importan tipos:
// ellos sacan de aquí sus constantes, y un import de valor en sentido contrario cerraría un círculo.
import type { ClaseVentana } from '../conexiones/fichas'
import type { NivelEsfuerzo, Perfil, Razonamiento } from '../esfuerzo/niveles'
import type { Pesos } from '../taller/relevo-contexto'

export type Genoma = {
  v: 1
  /** Lo que se le dice a la IA: solo la parte que se puede decir de otra forma (las vallas van aparte, en su módulo). */
  instrucciones: {
    /** Al empezar en una copia de una carpeta de la persona (taller/taller.ts → NOTA_COPIA). */
    notaCopia: string
    /** Al empezar por el modelo ligero: que deje recibo (taller/escalera.ts → CIERRE_COMPROBAR). */
    cierreComprobar: string
    /** Al subir de peldaño; `{cita}` es dónde va la prueba que falló (taller/escalera.ts → pedidoDeSubida). */
    pedidoDeSubida: string
  }
  /** Cuándo deja de empezar por un peldaño que falla (taller/escalera.ts). */
  escalera: { muestras: number; umbral: number; reprobar: number }
  /** Cuándo una conversación pesa tanto que conviene seguir en otra con una nota (taller/relevo-contexto.ts). */
  relevoContexto: { pesos: Pesos; nota: number; base: number; llamadas: number; rehacer: number; margen: number; grande: number; friaVeces: number; cacheMin: number }
  /** Cuándo al plan de un proveedor no le cabe el turno que viene (taller/relevo-ventana.ts). */
  relevoVentana: { turno: Record<ClaseVentana, number>; minimo: Record<ClaseVentana, number>; holgura: number; ultimos: number }
  /** Lo que mueve cada nivel de esfuerzo (esfuerzo/niveles.ts). */
  esfuerzo: { perfiles: Record<NivelEsfuerzo, Perfil> }
  /** La mochila justa de Claude Code (motores/claude-cli.ts). */
  herramientas: { deTrabajo: string[]; buscarConNombre: string[] }
  /** El motor propio, el que trabaja con la clave de cualquier proveedor y con los modelos gratis (motor-propio/). Es lo
   *  que más pesa en lo que gasta una tarea suya: cuánto de cada fichero y de cada salida entra en la conversación. */
  propio: {
    /** Cómo mira y cómo cambia: la parte del oficio que se puede decir de otra forma (sesion.ts → sistemaDe). */
    oficio: string
    /** Los pasos de un turno, y desde qué parte de ellos sabe cuántos le quedan (sesion.ts). */
    pasos: number; avisoPasos: number
    /** Lo que se ve de una orden (letras, desde el final), de un fichero (líneas por página) y de una búsqueda (herramientas.ts). */
    salida: number; lineas: number; coincidencias: number
  }
}

/** Congela hasta el fondo: el genoma que se reparte no lo puede tocar nadie por descuido (ni la base, ni una variante). */
function congelar<T>(x: T): T {
  if (x && typeof x === 'object' && !Object.isFrozen(x)) {
    Object.freeze(x)
    for (const v of Object.values(x as object)) congelar(v)
  }
  return x
}

/** El genoma de hoy: exactamente lo que el código hacía antes de tener genoma. Las razones de cada valor siguen junto a
 *  su constante, en el módulo que la usa. */
export const GENOMA_BASE: Genoma = congelar({
  v: 1,
  instrucciones: {
    notaCopia: 'Trabajas en una copia aislada de la carpeta de la persona: lo que cambies aquí no toca la suya hasta que ella lo aplique. '
      + 'En la copia no están sus dependencias ni lo que ignora git (node_modules, entornos virtuales, compilados), ni sus ficheros .env: '
      + 'si necesitas ejecutar o probar algo, instala las dependencias aquí primero.',
    cierreComprobar: 'Antes de acabar, comprueba lo que cambies con las pruebas o la comprobación del proyecto y deja ver su salida entera '
      + '(sin tuberías que la corten).',
    pedidoDeSubida: 'La última comprobación falló{cita}. Mira por qué falla, arréglalo y vuelve a correrla entera, sin cortar su salida.',
  },
  escalera: { muestras: 5, umbral: 1 / 3, reprobar: 10 },
  relevoContexto: {
    pesos: { escrita: 1.25, escrita1h: 2, releida: 0.1 },
    nota: 2_500, base: 20_000, llamadas: 10, rehacer: 0.15, margen: 0.3, grande: 150_000, friaVeces: 3, cacheMin: 5,
  },
  relevoVentana: {
    turno: { '5h': 3, semana: 0.5, dia: 3, mes: 0.2, limite: 3, gratis: 16 },
    minimo: { '5h': 1, semana: 0.2, dia: 1, mes: 0.1, limite: 1, gratis: 2 },
    holgura: 1.25, ultimos: 3,
  },
  esfuerzo: {
    perfiles: {
      rapido: { nivel: 'rapido', razonamiento: 'low', partida: 'barato', futuros: 1, comprobacion: 'recibo', siFalla: 'parar', memoria: 3, fuentes: 3 },
      normal: { nivel: 'normal', razonamiento: 'provider-default', partida: 'escalera', futuros: 1, comprobacion: 'recomprobar', siFalla: 'subir', memoria: 5, fuentes: 6 },
      'a-fondo': { nivel: 'a-fondo', razonamiento: 'xhigh', partida: 'fuerte', futuros: 2, comprobacion: 'revision', siFalla: 'hasta-el-fuerte', memoria: 8, fuentes: 12 },
      maximo: { nivel: 'maximo', razonamiento: 'max', partida: 'fuerte', futuros: 3, comprobacion: 'adversaria', siFalla: 'subir-y-cambiar', memoria: 12, fuentes: 25 },
    },
  },
  herramientas: {
    deTrabajo: ['Bash', 'PowerShell', 'TaskOutput', 'TaskStop', 'BashOutput', 'KillShell', 'Read', 'Edit', 'MultiEdit', 'Write',
      'NotebookEdit', 'LSP', 'WebFetch', 'WebSearch', 'ToolSearch', 'ListMcpResourcesTool', 'ReadMcpResourceTool'],
    buscarConNombre: ['Glob', 'Grep'],
  },
  propio: {
    oficio: '- Antes de cambiar nada, mira: lista, busca y lee lo que vas a tocar. No inventes ficheros, funciones ni APIs.\n'
      + '- Cambia lo justo: editar para un trozo exacto, escribir para un fichero entero. Sigue el estilo del código que ya hay.',
    pasos: 60, avisoPasos: 0.75,
    salida: 30_000, lineas: 2000, coincidencias: 200,
  },
} satisfies Genoma)

// ── Los genes ────────────────────────────────────────────────────────────────────────────────────────────────────────
//
// Cada gen dice qué ruta del genoma se puede variar, de qué tipo, entre qué límites y por qué esos. Los límites no son
// los de lo posible: son los de lo razonable, para que el taller nocturno no pierda noches probando lo que ya se sabe
// que no sirve, y para que ninguna variante deje de casar con lo que la persona lee de su nivel de esfuerzo («Rápido:
// razonando poco», «Máximo: varias de tus IAs a la vez»): esas frases no cambian con la variante, así que los límites
// las mantienen ciertas.
//
// Lo que no es gen, y por qué:
// - `comprobacion` de cada nivel: es el examen dentro de la tarea; bajarlo ahorra justo lo que el bucle no ve.
// - `partida` y `siFalla`: lo dice la frase del nivel («el modelo más ligero», «sin subir», «sube solo si falla»).
// - `fuentes`: aún no mueve nada (esfuerzo/preparar.ts lo da por pendiente); variar lo que no actúa solo mete ruido.
// - la memoria de Normal: es la referencia, «lo de siempre» (esfuerzo/niveles.ts → presupuestoMemoria).
// - `pesos`, `cacheMin`, `nota` y `base` del relevo por contexto: son precios y medidas, no decisiones.
// - `turno` y `minimo` de la ventana: supuestos que se sustituyen por lo medido en cuanto la tarea hace un turno.
// - `buscarConNombre`: en Windows no se ha podido mirar; no se afina a ciegas.

type Base = { ruta: string; porque: string }
export type GenNumero = Base & { tipo: 'numero' | 'entero'; min: number; max: number
  /** Lo que lee la persona si el valor sube o baja; o, con `frase`, lo que lee con el valor nuevo. */
  mas?: string; menos?: string; frase?: (valor: number) => string }
export type GenTexto = Base & { tipo: 'texto'; min: number; max: number
  /** Huecos que la variante tiene que conservar, una vez cada uno (el código los rellena). */
  marcas?: string[]; frase: string }
export type GenLista = Base & { tipo: 'lista'; valores: readonly string[]; min: number; max: number
  /** Grupos de los que al menos uno ha de quedar (sin con qué ejecutar, leer, editar y escribir no hay tarea). */
  obligatorias?: readonly (readonly string[])[] }
export type GenEnum = Base & { tipo: 'enum'; valores: readonly string[]; frase: (valor: string) => string }
export type Gen = GenNumero | GenTexto | GenLista | GenEnum

const RAZONA: Readonly<Record<Razonamiento, string>> = {
  'provider-default': 'lo que tenga por defecto', low: 'poco', medium: 'lo justo', high: 'mucho', xhigh: 'muchísimo', max: 'al máximo',
}
/** Las herramientas, dichas para la persona. La que no está, con su nombre. */
const HERRAMIENTA: Readonly<Record<string, string>> = {
  Bash: 'ejecutar órdenes', PowerShell: 'ejecutar órdenes en Windows', Read: 'leer ficheros', Edit: 'editar ficheros', MultiEdit: 'editar varios trozos a la vez',
  Write: 'escribir ficheros', NotebookEdit: 'editar cuadernos', LSP: 'entender el código', WebFetch: 'abrir páginas web', WebSearch: 'buscar en internet',
  Glob: 'buscar ficheros por nombre', Grep: 'buscar dentro de los ficheros', TaskOutput: 'leer lo que corre de fondo', BashOutput: 'leer lo que corre de fondo',
  TaskStop: 'parar lo que corre de fondo', KillShell: 'parar lo que corre de fondo',
}

const BASICAS: readonly (readonly string[])[] = [['Bash', 'PowerShell'], ['Read'], ['Edit'], ['Write']]

export const GENES: readonly Gen[] = [
  { ruta: 'instrucciones.notaCopia', tipo: 'texto', min: 80, max: 1200, frase: 'Le explica de otra forma a la IA que trabaja en una copia',
    porque: 'Con menos de 80 letras no cabe lo esencial (que es una copia y qué no trae); con más de 1.200 se paga en cada tarea sin decir más.' },
  { ruta: 'instrucciones.cierreComprobar', tipo: 'texto', min: 40, max: 600, frase: 'Le pide de otra forma a la IA que compruebe lo que cambia',
    porque: 'Con menos de 40 letras no cabe pedir la comprobación y su salida entera; con más de 600 se paga en cada tarea que empieza por el modelo ligero.' },
  { ruta: 'instrucciones.pedidoDeSubida', tipo: 'texto', min: 40, max: 600, marcas: ['{cita}'], frase: 'Le pide de otra forma a la IA que arregle la comprobación que falló',
    porque: 'Ha de conservar {cita}, la prueba que falló: sin ella el modelo de arriba no sabe qué mirar. Más de 600 letras es pagar por repetir.' },

  { ruta: 'escalera.muestras', tipo: 'entero', min: 2, max: 20,
    mas: 'Espera más comprobaciones antes de juzgar al modelo ligero', menos: 'Juzga antes al modelo ligero, con menos comprobaciones',
    porque: 'Con menos de 2 recibos la media prudente no dice nada; la cuenta se parte por dos al llegar a 40, así que con más de 20 un peldaño recién partido dejaría de juzgarse.' },
  { ruta: 'escalera.umbral', tipo: 'numero', min: 0.05, max: 0.6,
    mas: 'Empieza por el modelo ligero menos a menudo', menos: 'Empieza por el modelo ligero más a menudo',
    porque: 'Por debajo de 0,05 no se salta nunca un peldaño; por encima de 0,6 se saltaría uno que acierta más de la mitad de las veces, y el ligero cuesta de 12 a 26 veces menos.' },
  { ruta: 'escalera.reprobar', tipo: 'entero', min: 2, max: 50,
    mas: 'Tarda más en volver a probar el modelo ligero que falla', menos: 'Vuelve antes a probar el modelo ligero que falla',
    porque: 'Con 1 se volvería a probar casi siempre; con más de 50, un modelo que mejoró no se vuelve a ver en meses.' },

  { ruta: 'relevoContexto.llamadas', tipo: 'entero', min: 2, max: 40,
    mas: 'Supone turnos más largos al decidir si empezar una conversación nueva', menos: 'Supone turnos más cortos al decidir si empezar una conversación nueva',
    porque: 'Es el supuesto mientras la tarea no tiene media; la cuenta ya lo acota entre 2 y 40.' },
  { ruta: 'relevoContexto.rehacer', tipo: 'numero', min: 0, max: 0.6,
    mas: 'Cuenta con volver a leer más de lo dejado al empezar una conversación nueva', menos: 'Cuenta con volver a leer menos de lo dejado al empezar una conversación nueva',
    porque: 'Es un supuesto sin medir: el banco dice cuánto se relee de verdad. Por encima de 0,6, soltar casi nunca sale a cuenta.' },
  { ruta: 'relevoContexto.margen', tipo: 'numero', min: 0.05, max: 0.8,
    mas: 'Pide más ahorro antes de empezar una conversación nueva', menos: 'Empieza una conversación nueva con menos ahorro',
    porque: 'Por debajo de 0,05 se suelta contexto por un ahorro que se come el error de la cuenta; por encima de 0,8 no se suelta nunca.' },
  { ruta: 'relevoContexto.grande', tipo: 'entero', min: 50_000, max: 1_000_000,
    mas: 'Deja crecer más la conversación antes de empezar otra', menos: 'Empieza antes otra conversación cuando la de ahora pesa mucho',
    porque: 'Por debajo de 50.000 fichas la conversación apenas dobla lo que carga una nueva; por encima de 1.000.000 no cabe en ninguna ventana de contexto de hoy.' },
  { ruta: 'relevoContexto.friaVeces', tipo: 'numero', min: 1.5, max: 10,
    mas: 'Al retomar tarde, empieza otra conversación solo si la anterior pesa mucho más', menos: 'Al retomar tarde, empieza antes otra conversación',
    porque: 'Por debajo de 1,5 se suelta una conversación que pesa casi lo mismo que la nueva con su nota; por encima de 10 casi nunca se suelta.' },

  { ruta: 'relevoVentana.holgura', tipo: 'numero', min: 1, max: 2,
    mas: 'Pasa el turno a otra de tus IAs con más margen antes de que se acabe tu plan', menos: 'Apura más tu plan antes de pasar el turno a otra de tus IAs',
    porque: 'Por debajo de 1 se empieza un turno que no cabe; por encima de 2 se deja sin usar la mitad de lo que pagas.' },
  { ruta: 'relevoVentana.ultimos', tipo: 'entero', min: 1, max: 10,
    mas: 'Mira más turnos para calcular lo que gasta uno', menos: 'Mira menos turnos para calcular lo que gasta uno',
    porque: 'Con 1 manda el último turno, sea cual sea; con más de 10 lo de hace una hora pesa como lo de ahora.' },

  { ruta: 'esfuerzo.perfiles.normal.razonamiento', tipo: 'enum', valores: ['provider-default', 'low', 'medium', 'high'],
    frase: (v) => `En Normal, la IA razona ${RAZONA[v as Razonamiento] ?? v}`,
    porque: 'La frase de Normal no promete cuánto razona; de ahí arriba (muchísimo, al máximo) es de A fondo y de Máximo.' },
  { ruta: 'esfuerzo.perfiles.a-fondo.razonamiento', tipo: 'enum', valores: ['high', 'xhigh'],
    frase: (v) => `En A fondo, la IA razona ${RAZONA[v as Razonamiento] ?? v}`,
    porque: 'A fondo promete «razonando mucho»: menos que eso no lo cumple, y el máximo es de Máximo.' },
  { ruta: 'esfuerzo.perfiles.a-fondo.futuros', tipo: 'entero', min: 1, max: 3,
    frase: (n) => (n === 1 ? 'En A fondo trabaja una sola IA' : `En A fondo trabajan ${n} IAs a la vez`),
    porque: 'Entre 1 y 3 intentos a la vez, lo que sabe repartir futuros; nunca más que Máximo.' },
  { ruta: 'esfuerzo.perfiles.maximo.futuros', tipo: 'entero', min: 2, max: 3,
    frase: (n) => `En Máximo trabajan ${n} IAs a la vez`,
    porque: 'Máximo promete «varias de tus IAs a la vez»: al menos 2, y 3 es lo que sabe repartir futuros.' },
  { ruta: 'esfuerzo.perfiles.rapido.memoria', tipo: 'entero', min: 0, max: 5,
    mas: 'En Rápido entra más memoria con la tarea', menos: 'En Rápido entra menos memoria con la tarea',
    porque: 'Rápido no lleva más memoria que Normal (5, lo de siempre); 0 es ninguna.' },
  { ruta: 'esfuerzo.perfiles.a-fondo.memoria', tipo: 'entero', min: 6, max: 20,
    mas: 'En A fondo entra más memoria con la tarea', menos: 'En A fondo entra menos memoria con la tarea',
    porque: 'A fondo promete «con más memoria»: más que Normal (5); por encima de 20 (16.000 fichas) se paga en cada llamada.' },
  { ruta: 'esfuerzo.perfiles.maximo.memoria', tipo: 'entero', min: 6, max: 30,
    mas: 'En Máximo entra más memoria con la tarea', menos: 'En Máximo entra menos memoria con la tarea',
    porque: 'Máximo promete «toda la memoria»: nunca menos que A fondo; 30 es el tope que admite un ajuste a mano.' },

  { ruta: 'herramientas.deTrabajo', tipo: 'lista', min: 4, max: 19, obligatorias: BASICAS,
    valores: [...GENOMA_BASE.herramientas.deTrabajo, ...GENOMA_BASE.herramientas.buscarConNombre],
    porque: 'Solo las que ya se conocen (las de hoy y las de buscar con nombre): una nueva podría publicar o mandar algo fuera. Sin ejecutar, leer, editar y escribir no hay tarea.' },

  { ruta: 'propio.oficio', tipo: 'texto', min: 60, max: 1200, frase: 'Le explica de otra forma a la IA cómo mirar y cómo cambiar el código',
    porque: 'Con menos de 60 letras no cabe decir que mire antes de cambiar; con más de 1.200 se paga en cada llamada. Verificar y contar cómo lo verificó no van aquí: son vallas.' },
  { ruta: 'propio.pasos', tipo: 'entero', min: 20, max: 120,
    mas: 'Deja a la IA dar más pasos en cada turno', menos: 'Cierra antes cada turno de la IA',
    porque: 'Con menos de 20 pasos no cabe mirar, cambiar y comprobar; con más de 120, un turno que no avanza gasta el doble antes de cerrarse.' },
  { ruta: 'propio.avisoPasos', tipo: 'numero', min: 0.5, max: 0.95,
    mas: 'Avisa más tarde a la IA de que se le acaban los pasos', menos: 'Avisa antes a la IA de que se le acaban los pasos',
    porque: 'Antes de la mitad, el aviso mete prisa a quien va bien; después de 0,95 ya no le queda con qué cerrar.' },
  { ruta: 'propio.salida', tipo: 'entero', min: 4_000, max: 60_000,
    mas: 'Deja ver más de lo que sale de cada orden', menos: 'Recorta más lo que sale de cada orden',
    porque: 'Se guarda el final, que es donde las pruebas dicen si pasan: con menos de 4.000 letras no cabe un fallo con su traza; más de 60.000 son unas 15.000 fichas por orden.' },
  { ruta: 'propio.lineas', tipo: 'entero', min: 200, max: 4_000,
    mas: 'Lee los ficheros en trozos más largos', menos: 'Lee los ficheros en trozos más cortos',
    porque: 'Con menos de 200 líneas, leer un fichero normal cuesta varias llamadas; con más de 4.000, uno grande entra entero aunque solo haga falta un trozo.' },
  { ruta: 'propio.coincidencias', tipo: 'entero', min: 40, max: 500,
    mas: 'Enseña más resultados de cada búsqueda', menos: 'Enseña menos resultados de cada búsqueda',
    porque: 'Con menos de 40 resultados una búsqueda corriente se queda corta; con más de 500 una mala búsqueda llena la conversación.' },
]

/** Reglas entre genes: lo que un gen solo no puede decir. Cada una nombra las rutas que lee; si no se cumple, esas
 *  rutas vuelven a su valor de la base (la base las cumple todas: hay una prueba). */
type Regla = { rutas: readonly string[]; frase: string; cumple: (g: Genoma) => boolean }
export const REGLAS: readonly Regla[] = [
  { rutas: ['esfuerzo.perfiles.a-fondo.futuros', 'esfuerzo.perfiles.maximo.futuros'], frase: 'Máximo ha de llevar al menos tantas IAs a la vez como A fondo.',
    cumple: (g) => g.esfuerzo.perfiles['a-fondo'].futuros <= g.esfuerzo.perfiles.maximo.futuros },
  { rutas: ['esfuerzo.perfiles.a-fondo.memoria', 'esfuerzo.perfiles.maximo.memoria'], frase: 'Máximo ha de llevar al menos tanta memoria como A fondo.',
    cumple: (g) => g.esfuerzo.perfiles['a-fondo'].memoria <= g.esfuerzo.perfiles.maximo.memoria },
]

export const genDe = (ruta: string): Gen | undefined => GENES.find((g) => g.ruta === ruta)

// ── Leer y escribir por ruta ─────────────────────────────────────────────────────────────────────────────────────────

const esObjeto = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const tiene = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k)

/** El valor en una ruta («escalera.umbral»), o undefined si la ruta no existe. Solo claves propias: «__proto__» no lleva a ningún sitio. */
export function leerRuta(g: unknown, ruta: string): unknown {
  let x: unknown = g
  for (const k of ruta.split('.')) {
    if (!esObjeto(x) || !tiene(x, k)) return undefined
    x = x[k]
  }
  return x
}
/** Pone un valor en una ruta que YA existe. Devuelve false si no existe: nunca añade claves. */
function ponerRuta(g: Record<string, unknown>, ruta: string, valor: unknown): boolean {
  const ks = ruta.split('.')
  let x: unknown = g
  for (const k of ks.slice(0, -1)) {
    if (!esObjeto(x) || !tiene(x, k)) return false
    x = x[k]
  }
  const ultima = ks[ks.length - 1]
  if (!esObjeto(x) || !tiene(x, ultima)) return false
  x[ultima] = valor
  return true
}

// ── Validar un valor ─────────────────────────────────────────────────────────────────────────────────────────────────

const numero = (x: number) => String(Math.round(x * 1000) / 1000).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')
const mostrar = (x: unknown): string => {
  if (typeof x === 'number') return String(x)
  if (typeof x === 'string') return `«${x.length > 40 ? `${x.slice(0, 40)}…` : x}»`
  try { const s = JSON.stringify(x); return s === undefined ? String(x) : s.length > 60 ? `${s.slice(0, 60)}…` : s } catch { return String(x) }
}
// Una variante la escribe el bucle (un modelo, al fin y al cabo): nada de caracteres de control salvo el salto de línea.
const CONTROL = /[\u0000-\u0009\u000b-\u001f\u007f]/
const HUECO = /\{[^{}\s]*\}/g

/** null si el valor vale para el gen; si no, por qué no, en una frase. */
export function validarGen(gen: Gen, valor: unknown): string | null {
  const r = gen.ruta
  switch (gen.tipo) {
    case 'numero': case 'entero': {
      const cual = gen.tipo === 'entero' ? 'un número entero' : 'un número'
      if (typeof valor !== 'number' || !Number.isFinite(valor) || (gen.tipo === 'entero' && !Number.isInteger(valor)))
        return `«${r}» pide ${cual} entre ${numero(gen.min)} y ${numero(gen.max)}; llegó ${mostrar(valor)}.`
      if (valor < gen.min || valor > gen.max) return `«${r}» va de ${numero(gen.min)} a ${numero(gen.max)}; llegó ${numero(valor)}.`
      return null
    }
    case 'texto': {
      if (typeof valor !== 'string') return `«${r}» pide un texto; llegó ${mostrar(valor)}.`
      const largo = valor.trim().length
      if (largo < gen.min || valor.length > gen.max) return `«${r}» pide entre ${gen.min} y ${gen.max} letras; llegaron ${valor.length}.`
      if (CONTROL.test(valor)) return `«${r}» lleva caracteres de control.`
      const marcas = gen.marcas ?? []
      for (const m of marcas) {
        const veces = valor.split(m).length - 1
        if (veces !== 1) return `«${r}» ha de llevar ${m} una vez; lleva ${veces}.`
      }
      const otro = (valor.match(HUECO) ?? []).find((h) => !marcas.includes(h))
      if (otro) return `«${r}» lleva el hueco ${otro}, que nadie rellena.`
      return null
    }
    case 'lista': {
      if (!Array.isArray(valor) || !valor.every((x) => typeof x === 'string')) return `«${r}» pide una lista de nombres; llegó ${mostrar(valor)}.`
      const ajena = valor.find((x) => !gen.valores.includes(x))
      if (ajena !== undefined) return `«${r}» no conoce «${ajena}»: solo vale lo que ya se conoce.`
      if (new Set(valor).size !== valor.length) return `«${r}» repite un nombre.`
      if (valor.length < gen.min || valor.length > gen.max) return `«${r}» pide entre ${gen.min} y ${gen.max} nombres; llegaron ${valor.length}.`
      const falta = (gen.obligatorias ?? []).find((grupo) => !grupo.some((n) => valor.includes(n)))
      if (falta) return `«${r}» ha de llevar ${falta.join(' o ')}.`
      return null
    }
    case 'enum':
      return typeof valor === 'string' && gen.valores.includes(valor) ? null : `«${r}» vale ${gen.valores.join(', ')}; llegó ${mostrar(valor)}.`
  }
}

// ── Aplicar una variante ─────────────────────────────────────────────────────────────────────────────────────────────

/** Una variante: un valor por ruta de gen («escalera.umbral»: 0.25). Plana a propósito: lo que se varía se lee de un vistazo. */
export type Cambios = Record<string, unknown>

/** El genoma `base` con los cambios que valen. Lo que no es gen, se sale de su tipo o de sus límites, o rompe una regla
 *  entre genes no entra, y cada cosa deja su error legible. Nunca añade claves ni toca `base`: devuelve otro genoma,
 *  congelado. Con algún error, el genoma que sale es igual de válido: solo lleva lo que sí valía. */
export function aplicarVariante(base: Genoma, cambios: unknown): { genoma: Genoma; errores: string[] } {
  const g = structuredClone(base) as Genoma & Record<string, unknown>
  const errores: string[] = []
  if (!esObjeto(cambios)) {
    if (cambios !== undefined && cambios !== null) errores.push('Una variante es un objeto con un valor por gen, como {"escalera.umbral": 0.25}.')
    return { genoma: congelar(g), errores }
  }
  const puestos: string[] = []
  for (const [ruta, valor] of Object.entries(cambios)) {
    const gen = genDe(ruta)
    if (!gen) { errores.push(`«${ruta}» no es un gen: solo se varía lo que está en la lista de genes.`); continue }
    const mal = validarGen(gen, valor)
    if (mal) { errores.push(mal); continue }
    const copia = Array.isArray(valor) ? [...valor] : valor
    if (!ponerRuta(g, ruta, copia)) { errores.push(`«${ruta}» no está en este genoma.`); continue }
    puestos.push(ruta)
  }
  // Una regla rota devuelve a la base las rutas que lee. Se repite hasta que todas se cumplen: la base las cumple, así
  // que acaba.
  for (let vuelta = 0; vuelta <= REGLAS.length; vuelta++) {
    const rota = REGLAS.find((r) => !r.cumple(g))
    if (!rota) break
    errores.push(rota.frase)
    for (const ruta of rota.rutas) ponerRuta(g, ruta, structuredClone(leerRuta(base, ruta)))
  }
  return { genoma: congelar(g), errores }
}

// ── Comparar y contar ────────────────────────────────────────────────────────────────────────────────────────────────

export type Diferencia = { ruta: string; de: unknown; a: unknown }

const igual = (x: unknown, y: unknown) => Object.is(x, y) || (typeof x === 'object' && typeof y === 'object' && canonico(x) === canonico(y))

/** Lo que cambia de `a` a `b`, hoja a hoja (una lista cuenta como una hoja). Recorre el genoma entero, no solo los
 *  genes: entre dos bases de versiones distintas también cambia lo que no se varía. */
export function diferencias(a: unknown, b: unknown, prefijo = ''): Diferencia[] {
  if (esObjeto(a) && esObjeto(b)) {
    const claves = [...Object.keys(a), ...Object.keys(b).filter((k) => !tiene(a, k))]
    return claves.flatMap((k) => diferencias(a[k], b[k], prefijo ? `${prefijo}.${k}` : k))
  }
  return igual(a, b) ? [] : [{ ruta: prefijo, de: a, a: b }]
}

/** Lo que una variante cambia respecto a la base, como se guarda: solo los genes que se mueven. */
export function cambiosDe(base: Genoma, variante: Genoma): Cambios {
  const out: Cambios = {}
  for (const gen of GENES) {
    const v = leerRuta(variante, gen.ruta)
    if (!igual(leerRuta(base, gen.ruta), v)) out[gen.ruta] = v
  }
  return out
}

/** JSON con las claves ordenadas: el mismo genoma da el mismo texto, se escriba en el orden que se escriba. */
export function canonico(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map((v) => canonico(v === undefined ? null : v)).join(',')}]`
  if (esObjeto(x)) {
    return `{${Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonico(x[k])}`).join(',')}}`
  }
  return JSON.stringify(x) ?? 'null'
}

// ── La frase para la persona ─────────────────────────────────────────────────────────────────────────────────────────

const nombreHerramientas = (ns: string[]) => [...new Set(ns.map((n) => HERRAMIENTA[n] ?? n))]
const enumerar = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`)

function fraseDeGen(gen: Gen, de: unknown, a: unknown): string {
  switch (gen.tipo) {
    case 'numero': case 'entero':
      if (gen.frase) return gen.frase(a as number)
      return ((a as number) > (de as number) ? gen.mas : gen.menos) ?? `Cambia «${gen.ruta}»`
    case 'texto': return gen.frase
    case 'enum': return gen.frase(a as string)
    case 'lista': {
      const antes = (de as string[]) ?? [], ahora = (a as string[]) ?? []
      const fuera = nombreHerramientas(antes.filter((n) => !ahora.includes(n)))
      const dentro = nombreHerramientas(ahora.filter((n) => !antes.includes(n)))
      if (fuera.length && dentro.length) return `La IA trabaja sin ${enumerar(fuera)}, y puede ${enumerar(dentro)}`
      if (fuera.length) return `La IA trabaja sin ${enumerar(fuera)}`
      return `La IA también puede ${enumerar(dentro)}`
    }
  }
}

const minuscula = (s: string) => (s.startsWith('IA') ? s : s.charAt(0).toLowerCase() + s.slice(1))

/** Lo que cambia la variante, en una frase corta y llana para la persona («Empieza por el modelo ligero más a menudo»).
 *  Dos cambios caben en la frase; del resto se dice cuántos son. */
export function fraseDeVariante(base: Genoma, variante: Genoma): string {
  const frases = GENES.flatMap((gen) => {
    const de = leerRuta(base, gen.ruta), a = leerRuta(variante, gen.ruta)
    return igual(de, a) ? [] : [fraseDeGen(gen, de, a)]
  })
  if (!frases.length) return 'Trabaja como siempre.'
  const dichas = frases.slice(0, 2), resto = frases.length - dichas.length
  const frase = dichas.length === 2 ? `${dichas[0]} y ${minuscula(dichas[1])}` : dichas[0]
  return `${frase}${resto ? ` (y ${resto === 1 ? 'un cambio más' : `${resto} cambios más`})` : ''}.`
}
