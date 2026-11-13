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

// Lo que Esme dice fuera de la ventana también lo lee una persona: el aviso del sistema, el icono junto al reloj y su menú
// (index.ts) y su resumen (segundo-plano.ts). El resto del proceso principal mezcla textos que se ven con lo que lee el
// modelo; esos van entrando aquí según se ordenen.
const FUERA_DE_LA_VENTANA = ['index.ts', 'segundo-plano.ts']

describe('lo que Esme dice fuera de la ventana tampoco dice una palabra vieja', () => {
  const raiz = fileURLToPath(new URL('../../main', import.meta.url))
  const textos: Texto[] = textosVisibles(raiz, ['node_modules']).filter((t: Texto) => FUERA_DE_LA_VENTANA.includes(t.fichero))

  it('el escáner ve el aviso, el menú del icono y su resumen (si no, la prueba no vigila nada)', () => {
    const dicho = textos.map((t) => t.texto)
    expect(dicho).toEqual(expect.arrayContaining(['Empezó una tarea programada', 'Abrir Esme', 'Salir del todo', 'tarea programada']))
  })

  it('no queda ninguna', () => {
    const quedan: Hallazgo[] = palabrasViejas(textos, [])
    expect(quedan.map((h) => `main/${h.fichero}:${h.linea} «${h.palabra}» → usa ${h.usa}: ${h.texto.slice(0, 100)}`)).toEqual([])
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
