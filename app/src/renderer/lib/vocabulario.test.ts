// El glosario manda (9-nov, decidido con operador): ninguna pantalla vuelve a decir una palabra vieja. Si esta prueba cae,
// el mensaje dice el fichero, la línea, la palabra y la que se usa en su lugar. Una excepción solo entra con su motivo.
import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
// @ts-expect-error: el escáner es un .mjs de los scripts (sin tipos); se usa tal cual desde la línea de órdenes
import { palabrasViejas, textosVisibles } from '../../../scripts/textos-visibles.mjs'
import { GLOSARIO, vocablo } from './vocabulario'

type Hallazgo = { fichero: string; linea: number; texto: string; palabra: string; usa: string }
type Texto = { fichero: string; linea: number; texto: string; como: string }

/** Lo que puede seguir diciendo una palabra vieja, y por qué. Una excepción que ya no hace falta también hace caer la prueba. */
const EXCEPCIONES: { fichero: string; palabra: string; motivo: string }[] = [
  { fichero: 'v1/Arranque.tsx', palabra: 'mente', motivo: 'la promesa de la marca, «Todas tus IAs, una sola mente»: lo poético, solo para la marca' },
  { fichero: 'v1/Arranque.tsx', palabra: 'encargar', motivo: 'lo cambia el hilo de la puerta junto al cronómetro de la CI (scripts/primer-resultado.mjs pulsa «Encargar»)' },
  { fichero: 'v1/oficio.ts', palabra: 'oficio', motivo: 'mensajes del validador: nombran la clave `oficio` del formato del kit' },
  { fichero: 'v1/oficio.ts', palabra: 'lienzo', motivo: 'mensajes del validador: nombran la clave `lienzo` del formato del kit' },
  { fichero: 'v1/oficio.ts', palabra: 'piel', motivo: 'mensajes del validador: nombran la clave `oficio.piel` del formato del kit' },
  { fichero: 'v1/lienzo/json-canvas.ts', palabra: 'lienzo', motivo: 'mensaje del validador de JSON Canvas, el formato del kit' },
  { fichero: 'v1/plantillas-aparcadas.ts', palabra: 'asunto', motivo: 'plantillas aparcadas (no se instalan de serie): su vocabulario es el de su oficio' },
  { fichero: 'v1/plantillas-aparcadas.ts', palabra: 'encargar', motivo: 'plantillas aparcadas (no se instalan de serie): su vocabulario es el de su oficio' },
  { fichero: 'v1/plantillas-aparcadas.ts', palabra: 'agenda', motivo: 'plantillas aparcadas (no se instalan de serie): su vocabulario es el de su oficio' },
  { fichero: 'v1/plantillas-aparcadas.ts', palabra: 'lienzo', motivo: 'plantillas aparcadas (no se instalan de serie): su vocabulario es el de su oficio' },
  { fichero: 'tinta/disenar.ts', palabra: 'pieles', motivo: 'es el prompt que recibe el modelo, no un texto de la pantalla' },
  { fichero: 'tinta/agentes-tienda.ts', palabra: 'opencode', motivo: 'catálogo de agentes que se instalan: ahí el nombre es el del programa (solo laboratorio)' },
  { fichero: 'tinta/agentes-tienda.ts', palabra: 'gemini cli', motivo: 'catálogo de agentes que se instalan: ahí el nombre es el del programa (solo laboratorio)' },
  { fichero: 'tinta/agentes-tienda.ts', palabra: 'qwen code', motivo: 'catálogo de agentes que se instalan: ahí el nombre es el del programa (solo laboratorio)' },
]

describe('el glosario', () => {
  it('cada palabra está en los dos idiomas', () => {
    for (const [clave, e] of Object.entries(GLOSARIO)) {
      expect(e.es.trim(), clave).not.toBe('')
      expect(e.en.trim(), clave).not.toBe('')
    }
    expect(vocablo('tareas', 'en')).toBe('Tasks')
    expect(vocablo('extensiones', 'es')).toBe('Extensiones')
  })
})

describe('ningún texto visible dice una palabra vieja', () => {
  const textos: Texto[] = textosVisibles()

  it('el escáner encuentra los textos de la app (si encuentra pocos, se rompió él, no la app)', () => {
    expect(textos.length).toBeGreaterThan(1500)
  })

  it('las palabras viejas que quedan son solo las excepciones con motivo', () => {
    const quedan: Hallazgo[] = palabrasViejas(textos, EXCEPCIONES)
    const leibles = quedan.map((h) => `${h.fichero}:${h.linea} «${h.palabra}» → usa ${h.usa}: ${h.texto.slice(0, 100)}`)
    expect(leibles).toEqual([])
  })

  it('cada excepción sigue haciendo falta (si no, se quita de la lista)', () => {
    const todas: Hallazgo[] = palabrasViejas(textos, [])
    const sobran = EXCEPCIONES.filter((e) => !todas.some((h) => h.fichero === e.fichero && h.palabra.toLowerCase() === e.palabra))
    expect(sobran.map((e) => `${e.fichero} «${e.palabra}»`)).toEqual([])
  })
})

// El proceso principal también habla: los errores que llegan a la ventana (no se pudo, aún no está listo…), los títulos de
// las tareas que crea él (la revisión, el cambio de IA), las opciones de una tarea, el aviso del sistema y el icono junto al
// reloj. Y lo que lee el modelo (sus instrucciones, las descripciones de sus herramientas) acaba en su respuesta: si el
// prompt dice «el Taller», el modelo te dice «el Taller». Por eso se vigila entero (13-nov), menos estas excepciones.
const PROGRAMA = 'catálogo de programas que Esme lanza por debajo: ahí el nombre es el del programa; la ventana nombra la IA por su proveedor (lib/nombre-ia.ts)'
const EXCEPCIONES_MAIN: { fichero: string; palabra: string; motivo: string }[] = [
  ...['opencode', 'gemini cli'].map((palabra) => ({ fichero: 'agents.ts', palabra, motivo: PROGRAMA })),
  ...['opencode', 'gemini cli', 'qwen code'].map((palabra) => ({ fichero: 'motores/acp-motores.ts', palabra, motivo: PROGRAMA })),
  ...['opencode', 'gemini cli', 'qwen code'].map((palabra) => ({ fichero: 'motores/catalogo-registry.ts', palabra, motivo: 'copia del registro público de agentes ACP: datos de fuera, tal cual' })),
  ...['opencode', 'gemini cli', 'qwen code'].map((palabra) => ({ fichero: 'mente/compartir.ts', palabra, motivo: 'los programas en cuya configuración Esme deja tu memoria: ahí el dato es el programa' })),
  ...['opencode', 'gemini cli', 'qwen code'].map((palabra) => ({ fichero: 'conexiones/fichas.ts', palabra, motivo: 'qué programa oficial admite cada proveedor con tu plan: ahí el programa es el dato' })),
  { fichero: 'providers.ts', palabra: 'opencode', motivo: '«OpenCode Zen» es el nombre del proveedor, no del programa' },
  { fichero: 'proyectos/plantillas.ts', palabra: 'encargo', motivo: 'mensaje del validador de plantillas de proyecto: nombra su clave `encargo`' },
]

describe('lo que dice el proceso principal tampoco dice una palabra vieja', () => {
  const raiz = fileURLToPath(new URL('../../main', import.meta.url))
  const textos: Texto[] = textosVisibles(raiz, ['node_modules', 'fixtures'])

  it('el escáner ve sus textos: el aviso, el menú del icono, los errores y las opciones (si no, la prueba no vigila nada)', () => {
    expect(textos.length).toBeGreaterThan(1500)
    const dicho = textos.map((t) => t.texto)
    expect(dicho).toEqual(expect.arrayContaining(['Empezó una tarea programada', 'Abrir Esme', 'Salir del todo', 'tarea programada',
      'Las tareas aún se están cargando.', 'La memoria no está disponible ahora mismo.', 'Conversación']))
  })

  it('las palabras viejas que quedan son solo las excepciones con motivo', () => {
    const quedan: Hallazgo[] = palabrasViejas(textos, EXCEPCIONES_MAIN)
    expect(quedan.map((h) => `main/${h.fichero}:${h.linea} «${h.palabra}» → usa ${h.usa}: ${h.texto.slice(0, 100)}`)).toEqual([])
  })

  it('cada excepción sigue haciendo falta (si no, se quita de la lista)', () => {
    const todas: Hallazgo[] = palabrasViejas(textos, [])
    const sobran = EXCEPCIONES_MAIN.filter((e) => !todas.some((h) => h.fichero === e.fichero && h.palabra.toLowerCase() === e.palabra))
    expect(sobran.map((e) => `main/${e.fichero} «${e.palabra}»`)).toEqual([])
  })
})

describe('el escáner', () => {
  const raiz = fileURLToPath(new URL('../../../scripts/fixtures/textos-visibles', import.meta.url))
  const textos: Texto[] = textosVisibles(raiz, [])
  const viejas: Hallazgo[] = palabrasViejas(textos, [])

  it('ve el texto de JSX, los atributos que se leen y las plantillas de texto', () => {
    expect(textos.map((t) => t.texto)).toEqual(expect.arrayContaining(['El Taller', 'Abrir la Tienda', 'Hay … tareas en el motor']))
    expect(viejas.map((h) => h.palabra)).toEqual(expect.arrayContaining(['Taller', 'Tienda', 'motor']))
  })

  it('no ve clases, identificadores, imports ni comparaciones', () => {
    const dicho = textos.map((t) => t.texto).join(' | ')
    expect(dicho).not.toContain('motor-x')
    expect(dicho).not.toContain('no-existe')
    expect(dicho).not.toContain('Taller abierto')
    expect(textos.filter((t) => t.texto === 'taller')).toEqual([])
  })
})
