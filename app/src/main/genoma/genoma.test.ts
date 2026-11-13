// El genoma: la base es exactamente lo de antes, solo se varía lo que está en GENES y dentro de sus límites, la base no
// se toca nunca, y la persona lee en llano qué cambia. Los valores de «hoy» van escritos a mano a propósito: si alguien
// cambia la base, esta prueba lo dice (y con ello, que las variantes activas ya no valen: activo.ts).
import { describe, expect, it } from 'vitest'
import { aplicarVariante, cambiosDe, canonico, diferencias, fraseDeVariante, GENES, genDe, GENOMA_BASE, leerRuta, REGLAS, validarGen, type Genoma } from './genoma'
import { huella } from './huella'
import { CIERRE_COMPROBAR, MUESTRAS, REPROBAR, UMBRAL, empezar, flojo, pedidoDeSubida, cierreComprobar, anotarInicio, peldanosDe } from '../taller/escalera'
import { BASE, CACHE_MIN, decidirRelevo, FRIA_VECES, GRANDE, LLAMADAS, MARGEN, NOTA, PESOS, REHACER } from '../taller/relevo-contexto'
import { aprieto, gastoEsperado, HOLGURA, MINIMO, TURNO, ULTIMOS } from '../taller/relevo-ventana'
import { configConGenoma, memoriaDeConfig, PERFILES, perfilDe, razonamientoDeConfig } from '../esfuerzo/niveles'
import { BUSCAR_CON_NOMBRE, FUERA_DE_LA_TAREA, HERRAMIENTAS_DE_TRABAJO, mochilaJusta } from '../motores/claude-cli'
import { NOTA_COPIA, notaCopia } from '../taller/taller'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { LanguageModel } from 'ai'
import { manosDe, herramientasDeCodigo } from '../motor-propio/herramientas'
import { abrirSesionPropia, prepararPaso, sistemaDe, type Correr } from '../motor-propio/sesion'

const variante = (cambios: Record<string, unknown>): Genoma => {
  const r = aplicarVariante(GENOMA_BASE, cambios)
  expect(r.errores).toEqual([])
  return r.genoma
}

describe('la base es exactamente lo de hoy, y los módulos la sacan de aquí', () => {
  it('la escalera', () => {
    expect([MUESTRAS, UMBRAL, REPROBAR]).toEqual([5, 1 / 3, 10])
    expect(GENOMA_BASE.escalera).toEqual({ muestras: MUESTRAS, umbral: UMBRAL, reprobar: REPROBAR })
  })

  it('el relevo por contexto', () => {
    expect(PESOS).toEqual({ escrita: 1.25, escrita1h: 2, releida: 0.1 })
    expect([NOTA, BASE, LLAMADAS, REHACER, MARGEN, GRANDE, FRIA_VECES, CACHE_MIN]).toEqual([2_500, 20_000, 10, 0.15, 0.3, 150_000, 3, 5])
    expect(GENOMA_BASE.relevoContexto).toEqual({ pesos: PESOS, nota: NOTA, base: BASE, llamadas: LLAMADAS, rehacer: REHACER, margen: MARGEN, grande: GRANDE, friaVeces: FRIA_VECES, cacheMin: CACHE_MIN })
  })

  it('el relevo antes del corte', () => {
    expect(TURNO).toEqual({ '5h': 3, semana: 0.5, dia: 3, mes: 0.2, limite: 3, gratis: 16 })
    expect(MINIMO).toEqual({ '5h': 1, semana: 0.2, dia: 1, mes: 0.1, limite: 1, gratis: 2 })
    expect([HOLGURA, ULTIMOS]).toEqual([1.25, 3])
    expect(GENOMA_BASE.relevoVentana).toEqual({ turno: TURNO, minimo: MINIMO, holgura: HOLGURA, ultimos: ULTIMOS })
  })

  it('los perfiles del esfuerzo', () => {
    expect(PERFILES).toBe(GENOMA_BASE.esfuerzo.perfiles)
    expect(PERFILES).toEqual({
      rapido: { nivel: 'rapido', razonamiento: 'low', partida: 'barato', futuros: 1, comprobacion: 'recibo', siFalla: 'parar', memoria: 3, fuentes: 3 },
      normal: { nivel: 'normal', razonamiento: 'provider-default', partida: 'escalera', futuros: 1, comprobacion: 'recomprobar', siFalla: 'subir', memoria: 5, fuentes: 6 },
      'a-fondo': { nivel: 'a-fondo', razonamiento: 'xhigh', partida: 'fuerte', futuros: 2, comprobacion: 'revision', siFalla: 'hasta-el-fuerte', memoria: 8, fuentes: 12 },
      maximo: { nivel: 'maximo', razonamiento: 'max', partida: 'fuerte', futuros: 3, comprobacion: 'adversaria', siFalla: 'subir-y-cambiar', memoria: 12, fuentes: 25 },
    })
  })

  it('la mochila justa', () => {
    expect(HERRAMIENTAS_DE_TRABAJO).toBe(GENOMA_BASE.herramientas.deTrabajo)
    expect(BUSCAR_CON_NOMBRE).toBe(GENOMA_BASE.herramientas.buscarConNombre)
  })

  it('lo que se le dice a la IA, letra a letra, con las vallas en su sitio', () => {
    expect(NOTA_COPIA).toBe('Trabajas en una copia aislada de la carpeta de la persona: lo que cambies aquí no toca la suya hasta que ella lo aplique. '
      + 'En la copia no están sus dependencias ni lo que ignora git (node_modules, entornos virtuales, compilados), ni sus ficheros .env: '
      + 'si necesitas ejecutar o probar algo, instala las dependencias aquí primero. Si te falta una credencial, pídesela; no la busques fuera de la copia.\n\n')
    expect(CIERRE_COMPROBAR).toBe('\n\nAntes de acabar, comprueba lo que cambies con las pruebas o la comprobación del proyecto y deja ver su salida entera '
      + '(sin tuberías que la corten). Si falla y no logras arreglarlo, dilo tal cual.')
    expect(pedidoDeSubida('npm test')).toBe('La última comprobación falló («npm test»). Mira por qué falla, arréglalo y vuelve a correrla entera, sin cortar su salida. '
      + 'Si el fallo no viene de lo que se cambió en esta tarea, dilo y no lo tapes.')
    expect(pedidoDeSubida()).toBe('La última comprobación falló. Mira por qué falla, arréglalo y vuelve a correrla entera, sin cortar su salida. '
      + 'Si el fallo no viene de lo que se cambió en esta tarea, dilo y no lo tapes.')
  })

  it('el motor propio: sus pasos, lo que ve de cada cosa y su oficio, letra a letra con las vallas en su sitio', () => {
    expect(GENOMA_BASE.propio).toMatchObject({ pasos: 60, avisoPasos: 0.75, salida: 30_000, lineas: 2000, coincidencias: 200 })
    expect(sistemaDe('/copia')).toBe([
      'Eres Esme, la IA de tu creador. Ahora programas en la copia aislada de su proyecto (/copia): nada de lo que hagas toca su carpeta hasta que él lo apruebe.',
      'Cómo trabajas:',
      '- Antes de cambiar nada, mira: lista, busca y lee lo que vas a tocar. No inventes ficheros, funciones ni APIs.',
      '- Cambia lo justo: editar para un trozo exacto, escribir para un fichero entero. Sigue el estilo del código que ya hay.',
      '- Verifica: si el proyecto tiene tests, build o linter, ejecútalos y arregla lo que rompas.',
      '- Si algo falla, lee el error y corrige la causa; no repitas lo mismo esperando otro resultado.',
      '- Al terminar, di en pocas líneas qué cambiaste, cómo lo verificaste y qué queda pendiente. Responde en español.',
    ].join('\n'))
    // el aviso de que se acaban los pasos llega donde llegaba: en el 45 de 60
    expect(prepararPaso(44, 60, 's')).toBeUndefined()
    expect(prepararPaso(45, 60, 's')?.system).toMatch(/Te quedan 15 pasos/)
  })

  it('la base no la toca nadie: está congelada hasta el fondo', () => {
    expect(Object.isFrozen(GENOMA_BASE)).toBe(true)
    expect(Object.isFrozen(GENOMA_BASE.esfuerzo.perfiles.normal)).toBe(true)
    expect(Object.isFrozen(GENOMA_BASE.herramientas.deTrabajo)).toBe(true)
    expect(() => { (GENOMA_BASE.escalera as { umbral: number }).umbral = 0.9 }).toThrow()
    expect(UMBRAL).toBe(1 / 3)
  })
})

describe('los genes: qué se puede variar, y entre qué límites', () => {
  it('cada gen apunta a algo que existe en la base, y la base cabe en sus propios límites', () => {
    expect(GENES.length).toBeGreaterThan(15)
    expect(new Set(GENES.map((g) => g.ruta)).size).toBe(GENES.length)
    for (const gen of GENES) {
      expect(leerRuta(GENOMA_BASE, gen.ruta), gen.ruta).not.toBeUndefined()
      expect(validarGen(gen, leerRuta(GENOMA_BASE, gen.ruta)), gen.ruta).toBeNull()
      expect(gen.porque.length, gen.ruta).toBeGreaterThan(20)
    }
    for (const r of REGLAS) {
      expect(r.cumple(GENOMA_BASE), r.frase).toBe(true)
      for (const ruta of r.rutas) expect(genDe(ruta), ruta).toBeDefined()
    }
  })

  it('el examen y las vallas no son genes, ni siquiera están en el genoma', () => {
    const rutas = GENES.map((g) => g.ruta)
    expect(rutas.filter((r) => /comprobacion|fuentes|partida|siFalla|pesos|cacheMin|buscarConNombre|normal\.memoria/.test(r))).toEqual([])
    const todo = canonico(GENOMA_BASE)
    for (const valla of ['no la busques fuera de la copia', 'dilo tal cual', 'no lo tapes', ...FUERA_DE_LA_TAREA.map((n) => `"${n}"`)]) expect(todo).not.toContain(valla)
    expect(aplicarVariante(GENOMA_BASE, { 'esfuerzo.perfiles.normal.comprobacion': 'recibo' }).errores).toHaveLength(1)
  })

  it('las herramientas: solo las conocidas y nunca sin lo básico', () => {
    const gen = genDe('herramientas.deTrabajo')!
    expect(validarGen(gen, HERRAMIENTAS_DE_TRABAJO.filter((n) => n !== 'WebSearch' && n !== 'NotebookEdit'))).toBeNull()
    expect(validarGen(gen, [...HERRAMIENTAS_DE_TRABAJO, 'Agent'])).toMatch(/no conoce «Agent»/)
    expect(validarGen(gen, [...HERRAMIENTAS_DE_TRABAJO, 'SendToProject'])).toMatch(/no conoce/)
    expect(validarGen(gen, HERRAMIENTAS_DE_TRABAJO.filter((n) => n !== 'Write'))).toMatch(/Write/)
    expect(validarGen(gen, HERRAMIENTAS_DE_TRABAJO.filter((n) => n !== 'Bash' && n !== 'PowerShell'))).toMatch(/Bash o PowerShell/)
    expect(validarGen(gen, [...HERRAMIENTAS_DE_TRABAJO, 'Read'])).toMatch(/repite/)
  })
})

describe('aplicarVariante', () => {
  it('aplica un gen conocido dentro de sus límites, en otro genoma congelado', () => {
    const r = aplicarVariante(GENOMA_BASE, { 'escalera.umbral': 0.2, 'relevoContexto.grande': 200_000 })
    expect(r.errores).toEqual([])
    expect(r.genoma.escalera.umbral).toBe(0.2)
    expect(r.genoma.relevoContexto.grande).toBe(200_000)
    expect(r.genoma).not.toBe(GENOMA_BASE)
    expect(Object.isFrozen(r.genoma.escalera)).toBe(true)
  })

  it('rechaza lo que se sale del tipo o del rango, con un error que se entiende, y aplica el resto', () => {
    const r = aplicarVariante(GENOMA_BASE, { 'escalera.umbral': 0.9, 'escalera.muestras': 3.5, 'escalera.reprobar': '7', 'relevoContexto.margen': Number.NaN,
      'relevoContexto.friaVeces': 2 })
    expect(r.errores).toEqual([
      '«escalera.umbral» va de 0,05 a 0,6; llegó 0,9.',
      '«escalera.muestras» pide un número entero entre 2 y 20; llegó 3.5.',
      '«escalera.reprobar» pide un número entero entre 2 y 50; llegó «7».',
      '«relevoContexto.margen» pide un número entre 0,05 y 0,8; llegó NaN.',
    ])
    expect(r.genoma.escalera).toEqual(GENOMA_BASE.escalera)
    expect(r.genoma.relevoContexto.friaVeces).toBe(2)
  })

  it('lo que no es gen no entra, ni añade claves: tampoco __proto__ ni lo que no se varía', () => {
    const cambios = JSON.parse('{"escalera.nueva": 1, "relevoContexto.pesos.releida": 0, "__proto__": {"x": 1}, "v": 2, "escalera.umbral": 0.25}')
    const r = aplicarVariante(GENOMA_BASE, cambios)
    expect(r.errores).toHaveLength(4)
    expect(r.errores[0]).toBe('«escalera.nueva» no es un gen: solo se varía lo que está en la lista de genes.')
    expect(diferencias(GENOMA_BASE, r.genoma)).toEqual([{ ruta: 'escalera.umbral', de: 1 / 3, a: 0.25 }])
    expect(Object.keys(r.genoma.escalera)).toEqual(Object.keys(GENOMA_BASE.escalera))
    expect(({} as { x?: number }).x).toBeUndefined()
  })

  it('nunca toca la base, aunque la base no esté congelada', () => {
    const suelta = structuredClone(GENOMA_BASE) as Genoma
    const antes = canonico(suelta)
    const r = aplicarVariante(suelta, { 'escalera.umbral': 0.2, 'herramientas.deTrabajo': ['Bash', 'Read', 'Edit', 'Write'] })
    expect(r.errores).toEqual([])
    expect(canonico(suelta)).toBe(antes)
    expect(r.genoma.herramientas.deTrabajo).toEqual(['Bash', 'Read', 'Edit', 'Write'])
  })

  it('un genoma sin la ruta (otra versión) no la gana: se dice', () => {
    const viejo = structuredClone(GENOMA_BASE) as unknown as { escalera: Partial<Genoma['escalera']> }
    delete viejo.escalera.reprobar
    const r = aplicarVariante(viejo as unknown as Genoma, { 'escalera.reprobar': 4 })
    expect(r.errores).toEqual(['«escalera.reprobar» no está en este genoma.'])
    expect('reprobar' in r.genoma.escalera).toBe(false)
  })

  it('lo que no es un objeto no es una variante; sin cambios, sale la base', () => {
    expect(aplicarVariante(GENOMA_BASE, [1, 2]).errores).toHaveLength(1)
    expect(aplicarVariante(GENOMA_BASE, 'umbral=0.2').errores).toHaveLength(1)
    expect(aplicarVariante(GENOMA_BASE, undefined)).toEqual({ genoma: GENOMA_BASE, errores: [] })
    expect(aplicarVariante(GENOMA_BASE, {})).toEqual({ genoma: GENOMA_BASE, errores: [] })
  })

  it('los textos: dentro de su largo, con sus huecos, sin huecos que nadie rellena ni caracteres de control', () => {
    const corto = aplicarVariante(GENOMA_BASE, { 'instrucciones.notaCopia': 'Es una copia.' })
    expect(corto.errores[0]).toMatch(/entre 80 y 1200 letras/)
    expect(aplicarVariante(GENOMA_BASE, { 'instrucciones.pedidoDeSubida': 'La comprobación falló. Mira por qué, arréglalo y vuelve a correrla entera.' }).errores[0])
      .toBe('«instrucciones.pedidoDeSubida» ha de llevar {cita} una vez; lleva 0.')
    expect(aplicarVariante(GENOMA_BASE, { 'instrucciones.cierreComprobar': 'Antes de acabar, corre {orden} y deja ver la salida entera, sin cortarla.' }).errores[0])
      .toMatch(/hueco \{orden\}/)
    expect(aplicarVariante(GENOMA_BASE, { 'instrucciones.cierreComprobar': 'Antes de acabar, comprueba lo que cambies\u0007 y deja ver la salida entera.' }).errores[0])
      .toMatch(/control/)
    const bien = variante({ 'instrucciones.pedidoDeSubida': 'Falló la comprobación{cita}. Busca la causa, arréglala y córrela otra vez entera.' })
    expect(pedidoDeSubida('npm test', bien)).toBe('Falló la comprobación («npm test»). Busca la causa, arréglala y córrela otra vez entera. '
      + 'Si el fallo no viene de lo que se cambió en esta tarea, dilo y no lo tapes.')
  })

  it('cada gen cierra por los dos lados: en el borde vale, un paso más allá no', () => {
    for (const gen of GENES) {
      if (gen.tipo === 'numero' || gen.tipo === 'entero') {
        const paso = gen.tipo === 'entero' ? 1 : 0.001
        expect(validarGen(gen, gen.min), gen.ruta).toBeNull()
        expect(validarGen(gen, gen.max), gen.ruta).toBeNull()
        expect(validarGen(gen, gen.min - paso), `${gen.ruta} por abajo`).toMatch(/ va de /)
        expect(validarGen(gen, gen.max + paso), `${gen.ruta} por arriba`).toMatch(/ va de /)
      } else if (gen.tipo === 'texto') {
        const marcas = (gen.marcas ?? []).join('')
        const de = (n: number) => marcas + 'a'.repeat(n - marcas.length)
        expect(validarGen(gen, de(gen.min)), gen.ruta).toBeNull()
        expect(validarGen(gen, de(gen.max)), gen.ruta).toBeNull()
        expect(validarGen(gen, de(gen.min - 1)), `${gen.ruta} corto`).toMatch(/letras/)
        expect(validarGen(gen, de(gen.max + 1)), `${gen.ruta} largo`).toMatch(/letras/)
        // los espacios no rellenan un texto corto
        expect(validarGen(gen, de(gen.min - 1) + '   '), `${gen.ruta} con espacios`).toMatch(/letras/)
      }
    }
  })

  it('los niveles de esfuerzo no dejan de ser lo que su frase promete', () => {
    expect(aplicarVariante(GENOMA_BASE, { 'esfuerzo.perfiles.normal.razonamiento': 'max' }).errores).toHaveLength(1)   // eso es de Máximo
    expect(aplicarVariante(GENOMA_BASE, { 'esfuerzo.perfiles.a-fondo.razonamiento': 'low' }).errores).toHaveLength(1)   // «razonando mucho»
    expect(aplicarVariante(GENOMA_BASE, { 'esfuerzo.perfiles.maximo.futuros': 1 }).errores).toHaveLength(1)   // «varias de tus IAs a la vez»
    expect(aplicarVariante(GENOMA_BASE, { 'esfuerzo.perfiles.rapido.memoria': 6 }).errores).toHaveLength(1)   // más que Normal
  })

  it('una regla entre genes rota devuelve sus genes a la base, y lo dice', () => {
    const r = aplicarVariante(GENOMA_BASE, { 'esfuerzo.perfiles.a-fondo.memoria': 20, 'esfuerzo.perfiles.maximo.memoria': 10, 'escalera.umbral': 0.25 })
    expect(r.errores).toEqual(['Máximo ha de llevar al menos tanta memoria como A fondo.'])
    expect(r.genoma.esfuerzo.perfiles['a-fondo'].memoria).toBe(8)
    expect(r.genoma.esfuerzo.perfiles.maximo.memoria).toBe(12)
    expect(r.genoma.escalera.umbral).toBe(0.25)
    const f = aplicarVariante(GENOMA_BASE, { 'esfuerzo.perfiles.a-fondo.futuros': 3, 'esfuerzo.perfiles.maximo.futuros': 2 })
    expect(f.errores).toEqual(['Máximo ha de llevar al menos tantas IAs a la vez como A fondo.'])
    expect(variante({ 'esfuerzo.perfiles.a-fondo.futuros': 1, 'esfuerzo.perfiles.maximo.futuros': 2 }).esfuerzo.perfiles.maximo.futuros).toBe(2)
  })
})

describe('diferencias y cambios', () => {
  it('hoja a hoja, con las listas como una sola hoja', () => {
    const v = variante({ 'escalera.muestras': 8, 'herramientas.deTrabajo': ['Bash', 'Read', 'Edit', 'Write'] })
    expect(diferencias(GENOMA_BASE, v)).toEqual([
      { ruta: 'escalera.muestras', de: 5, a: 8 },
      { ruta: 'herramientas.deTrabajo', de: GENOMA_BASE.herramientas.deTrabajo, a: ['Bash', 'Read', 'Edit', 'Write'] },
    ])
    expect(diferencias(v, v)).toEqual([])
    expect(diferencias({ a: 1 }, { a: 1, b: 2 })).toEqual([{ ruta: 'b', de: undefined, a: 2 }])
  })

  it('lo que se guarda de una variante: solo los genes que se mueven', () => {
    const v = variante({ 'escalera.muestras': 8, 'escalera.umbral': 1 / 3 })
    expect(cambiosDe(GENOMA_BASE, v)).toEqual({ 'escalera.muestras': 8 })
    expect(cambiosDe(GENOMA_BASE, GENOMA_BASE)).toEqual({})
  })
})

describe('la frase para la persona', () => {
  it('un cambio, en llano', () => {
    expect(fraseDeVariante(GENOMA_BASE, variante({ 'escalera.umbral': 0.2 }))).toBe('Empieza por el modelo ligero más a menudo.')
    expect(fraseDeVariante(GENOMA_BASE, variante({ 'escalera.umbral': 0.5 }))).toBe('Empieza por el modelo ligero menos a menudo.')
    expect(fraseDeVariante(GENOMA_BASE, variante({ 'esfuerzo.perfiles.normal.razonamiento': 'low' }))).toBe('En Normal, la IA razona poco.')
    expect(fraseDeVariante(GENOMA_BASE, variante({ 'esfuerzo.perfiles.maximo.futuros': 2 }))).toBe('En Máximo trabajan 2 IAs a la vez.')
    expect(fraseDeVariante(GENOMA_BASE, GENOMA_BASE)).toBe('Trabaja como siempre.')
  })

  it('las herramientas, por lo que hacen y no por su nombre', () => {
    const sin = variante({ 'herramientas.deTrabajo': HERRAMIENTAS_DE_TRABAJO.filter((n) => n !== 'WebSearch' && n !== 'NotebookEdit') })
    expect(fraseDeVariante(GENOMA_BASE, sin)).toBe('La IA trabaja sin editar cuadernos y buscar en internet.')
    const con = variante({ 'herramientas.deTrabajo': [...HERRAMIENTAS_DE_TRABAJO, 'Grep'] })
    expect(fraseDeVariante(GENOMA_BASE, con)).toBe('La IA también puede buscar dentro de los ficheros.')
  })

  it('dos cambios en una frase; del resto, cuántos', () => {
    expect(fraseDeVariante(GENOMA_BASE, variante({ 'escalera.umbral': 0.2, 'relevoContexto.margen': 0.5 })))
      .toBe('Empieza por el modelo ligero más a menudo y pide más ahorro antes de empezar una conversación nueva.')
    expect(fraseDeVariante(GENOMA_BASE, variante({ 'escalera.umbral': 0.2, 'relevoContexto.margen': 0.5, 'relevoVentana.ultimos': 5, 'escalera.reprobar': 4 })))
      .toBe('Empieza por el modelo ligero más a menudo y vuelve antes a probar el modelo ligero que falla (y 2 cambios más).')
  })

  it('cada gen tiene su frase, y ninguna dice una palabra de dentro', () => {
    for (const gen of GENES) {
      const candidatos: unknown[] = gen.tipo === 'numero' || gen.tipo === 'entero' ? [gen.max, gen.min]
        : gen.tipo === 'enum' ? [...gen.valores]
          : gen.tipo === 'lista' ? [['Bash', 'Read', 'Edit', 'Write']]
            : [`${'Una forma distinta de decirlo, igual de clara y sin rodeos. '.repeat(2)}${gen.tipo === 'texto' ? (gen.marcas ?? []).join('') : ''}`]
      // el primer valor distinto del de la base que no rompe ninguna regla entre genes
      const r = candidatos.filter((c) => canonico(c) !== canonico(leerRuta(GENOMA_BASE, gen.ruta)))
        .map((c) => aplicarVariante(GENOMA_BASE, { [gen.ruta]: c })).find((x) => !x.errores.length)
      expect(r, gen.ruta).toBeDefined()
      if (!r) continue
      const frase = fraseDeVariante(GENOMA_BASE, r.genoma)
      expect(frase, gen.ruta).toMatch(/^\p{Lu}.{10,}\.$/u)
      expect(frase, gen.ruta).not.toMatch(/motor|taller|relevo|«|genoma|\bgen\b/i)
    }
  })
})

describe('la huella', () => {
  it('estable ante el orden de las claves, distinta con un solo valor distinto', () => {
    const desordenado = JSON.parse(JSON.stringify({ propio: GENOMA_BASE.propio, herramientas: GENOMA_BASE.herramientas, esfuerzo: GENOMA_BASE.esfuerzo, relevoVentana: GENOMA_BASE.relevoVentana,
      relevoContexto: GENOMA_BASE.relevoContexto, escalera: { reprobar: 10, umbral: 1 / 3, muestras: 5 }, instrucciones: GENOMA_BASE.instrucciones, v: 1 })) as Genoma
    expect(huella(desordenado)).toBe(huella(GENOMA_BASE))
    expect(huella(GENOMA_BASE)).toMatch(/^[0-9a-f]{16}$/)
    expect(huella(variante({ 'escalera.muestras': 6 }))).not.toBe(huella(GENOMA_BASE))
    // el orden de una lista sí cuenta: es el orden en que se nombran las herramientas
    expect(huella(variante({ 'herramientas.deTrabajo': [...HERRAMIENTAS_DE_TRABAJO].reverse() }))).not.toBe(huella(GENOMA_BASE))
  })
})

// Lo que importa: una variante cambia de verdad lo que se decide, y sin genoma todo sigue como antes.
describe('una variante cambia cada decisión que lee el genoma', () => {
  const CLAUDE = { id: 'model', nombre: 'Modelo', actual: 'default', valores: [
    { id: 'default', nombre: 'El de tu plan' }, { id: 'opus', nombre: 'Opus' }, { id: 'sonnet', nombre: 'Sonnet' }, { id: 'haiku', nombre: 'Haiku' }] }
  const P = peldanosDe(CLAUDE)
  const pide = { texto: 'Arregla el login', comprobable: true, peldanos: P, proveedor: 'claude' }

  it('la escalera: con otro umbral, otras muestras u otro reprobar, empieza por otro peldaño', () => {
    const historial = { 'claude|haiku': { pasa: 1, falla: 5, saltos: 0 } }   // media prudente: 2/8 = 0,25
    expect(empezar({ ...pide, historial })!.peldano.id).toBe('sonnet')
    expect(empezar({ ...pide, historial, genoma: variante({ 'escalera.umbral': 0.2 }) })!.peldano.id).toBe('haiku')
    expect(empezar({ ...pide, historial, genoma: variante({ 'escalera.muestras': 7 }) })!.peldano.id).toBe('haiku')
    expect(flojo({ pasa: 1, falla: 5, saltos: 0 }, variante({ 'escalera.umbral': 0.3 }))).toBe(true)
    expect(flojo({ pasa: 1, falla: 5, saltos: 0 }, variante({ 'escalera.umbral': 0.25 }))).toBe(false)   // en el borde no es flojo
    const saltado = { 'claude|haiku': { pasa: 1, falla: 5, saltos: 4 } }
    expect(empezar({ ...pide, historial: saltado })!.reprueba).toBe(false)
    const corto = variante({ 'escalera.reprobar': 4 })
    expect(empezar({ ...pide, historial: saltado, genoma: corto })).toMatchObject({ peldano: { id: 'haiku' }, reprueba: true })
    expect(anotarInicio(saltado, 'claude', P, empezar({ ...pide, historial: saltado, genoma: corto }), corto)['claude|haiku'].saltos).toBe(0)
  })

  it('lo que se le dice a la IA', () => {
    const otra = 'Trabajas en una copia de la carpeta. Aquí no están sus dependencias ni sus .env: instálalas aquí si te hacen falta para probar.'
    const v = variante({ 'instrucciones.notaCopia': otra, 'instrucciones.cierreComprobar': 'Antes de acabar, corre las pruebas y deja ver su salida entera.' })
    expect(notaCopia(v)).toBe(`${otra} Si te falta una credencial, pídesela; no la busques fuera de la copia.\n\n`)
    expect(cierreComprobar(v)).toBe('\n\nAntes de acabar, corre las pruebas y deja ver su salida entera. Si falla y no logras arreglarlo, dilo tal cual.')
    expect(notaCopia()).toBe(NOTA_COPIA)
    expect(cierreComprobar()).toBe(CIERRE_COMPROBAR)
  })

  it('el relevo por contexto: con otro umbral de tamaño, otra decisión', () => {
    const s = { contexto: 120_000, pausaMin: 1, base: 20_000, llamadasPorTurno: 10 }
    expect(decidirRelevo(s).relevar).toBe(false)   // la caché está viva y no llega a 150.000
    expect(decidirRelevo(s, variante({ 'relevoContexto.grande': 100_000 }))).toMatchObject({ relevar: true, por: 'grande' })
    expect(decidirRelevo(s, variante({ 'relevoContexto.grande': 100_000, 'relevoContexto.margen': 0.8 })).relevar).toBe(false)
  })

  it('el relevo antes del corte: con otra holgura o mirando más turnos', () => {
    const lectura = { leido: 0, fuente: 'Claude Code', ventanas: [{ clase: '5h' as const, usado: 96.5, renueva: 3_600_000, agotada: false }] }
    expect(aprieto(lectura, undefined, 1000)).not.toBeNull()   // quedan 3,5 puntos y el turno supuesto pide 3 × 1,25
    expect(aprieto(lectura, undefined, 1000, 1, variante({ 'relevoVentana.holgura': 1.1 }))).toBeNull()
    const turnos = [{ '5h': 9 }, { '5h': 1 }, { '5h': 1 }, { '5h': 1 }]
    expect(gastoEsperado(turnos)).toEqual({ '5h': 1 })
    expect(gastoEsperado(turnos, variante({ 'relevoVentana.ultimos': 4 }))).toEqual({ '5h': 9 })
  })

  it('el esfuerzo: el perfil del nivel, y la configuración de la tarea lo dice en claro', () => {
    const v = variante({ 'esfuerzo.perfiles.normal.razonamiento': 'low', 'esfuerzo.perfiles.a-fondo.memoria': 10 })
    expect(perfilDe('normal', undefined, v).razonamiento).toBe('low')
    expect(perfilDe('normal').razonamiento).toBe('provider-default')
    expect(perfilDe('normal', { razonamiento: 'high' }, v).razonamiento).toBe('high')   // lo que eliges tú, manda
    // la tarea guarda con qué trabajó, y cada IA lo lee de su configuración sin saber del genoma
    expect(configConGenoma({ esfuerzo: 'normal' }, v)).toEqual({ esfuerzo: 'normal', razonamiento: 'low' })
    expect(configConGenoma({ esfuerzo: 'a-fondo' }, v)).toEqual({ esfuerzo: 'a-fondo', memoria: '10' })
    expect(configConGenoma({ esfuerzo: 'normal', razonamiento: 'medium' }, v)).toEqual({ esfuerzo: 'normal', razonamiento: 'medium' })
    expect(configConGenoma({ esfuerzo: 'normal' })).toEqual({ esfuerzo: 'normal' })
    expect(configConGenoma({ model: 'opus' }, v)).toEqual({ model: 'opus' })
    expect(razonamientoDeConfig(configConGenoma({ esfuerzo: 'normal' }, v))).toBe('low')
    expect(memoriaDeConfig(configConGenoma({ esfuerzo: 'a-fondo' }, v))).toBe(10)
    expect(memoriaDeConfig({ esfuerzo: 'a-fondo' }, v)).toBe(10)
    expect(razonamientoDeConfig({ esfuerzo: 'normal' }, v)).toBe('low')
  })

  it('la mochila justa: con menos herramientas, y nunca con una de las que se quedan fuera', () => {
    const v = variante({ 'herramientas.deTrabajo': ['Bash', 'Read', 'Edit', 'Write', 'ToolSearch'] })
    expect(mochilaJusta('linux', v.herramientas.deTrabajo)).toEqual(['--strict-mcp-config', '--disable-slash-commands', '--tools', 'Bash,Read,Edit,Write,ToolSearch'])
    expect(mochilaJusta('win32', [...v.herramientas.deTrabajo, 'Grep'])).toEqual(['--strict-mcp-config', '--disable-slash-commands', '--tools', 'Bash,Read,Edit,Write,ToolSearch,Grep,Glob'])
    // defensa en el sitio: aunque una lista colara una valla, no viaja
    expect(mochilaJusta('linux', ['Bash', 'Read', 'Edit', 'Write', 'Agent', 'SendMessage'])[3]).toBe('Bash,Read,Edit,Write')
    expect(mochilaJusta('linux')).toEqual(mochilaJusta('linux', HERRAMIENTAS_DE_TRABAJO))
  })

  describe('el motor propio', () => {
    const OFICIO = '- Mira solo lo que vas a tocar: busca antes de leer y lee el trozo, no el fichero.\n- Cambia lo justo y sigue el estilo que ya hay.'

    it('el oficio es el de la variante; verificar, leer el error y contar cómo lo verificó siguen ahí', () => {
      const g = variante({ 'propio.oficio': OFICIO })
      const sistema = sistemaDe('/copia', { mente: false, oficio: g.propio.oficio })
      expect(sistema).toContain(OFICIO)
      expect(sistema).not.toContain('No inventes ficheros')
      expect(sistema).toContain('- Verifica: si el proyecto tiene tests, build o linter, ejecútalos y arregla lo que rompas.')
      expect(sistema).toContain('- Si algo falla, lee el error y corrige la causa')
      expect(sistema).toContain('cómo lo verificaste')
    })

    it('el aviso de pasos llega cuando dice la variante', () => {
      expect(prepararPaso(30, 60, 's', variante({ 'propio.avisoPasos': 0.5 }).propio.avisoPasos)?.system).toMatch(/Te quedan 30 pasos/)
      expect(prepararPaso(50, 60, 's', variante({ 'propio.avisoPasos': 0.9 }).propio.avisoPasos)).toBeUndefined()
    })

    it('lo que ve de un fichero, de una búsqueda y de una orden es lo que dice la variante', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'genoma-propio-'))
      try {
        writeFileSync(join(dir, 'largo.txt'), Array.from({ length: 900 }, (_, i) => `hora ${i + 1}`).join('\n'))
        const g = variante({ 'propio.lineas': 300, 'propio.coincidencias': 50, 'propio.salida': 4000 })
        const limites = { salida: g.propio.salida, lineas: g.propio.lineas, coincidencias: g.propio.coincidencias }
        const manos = manosDe({ cwd: dir, pedirPermiso: async () => true, limites })
        const base = manosDe({ cwd: dir, pedirPermiso: async () => true })
        expect((await manos.leer({ ruta: 'largo.txt' })).split('\n')[0]).toBe('«largo.txt» · líneas 1-300 de 900')
        expect((await base.leer({ ruta: 'largo.txt' })).split('\n')[0]).toBe('«largo.txt» · líneas 1-900 de 900')
        // pedir más de una página no la alarga
        expect((await manos.leer({ ruta: 'largo.txt', limite: 5000 })).split('\n')[0]).toBe('«largo.txt» · líneas 1-300 de 900')
        expect(await manos.buscar({ patron: 'hora' })).toHaveLength(50)
        expect(await base.buscar({ patron: 'hora' })).toHaveLength(200)
        // de una orden se guarda el final, que es donde las pruebas dicen si pasan
        const salida = await manos.ejecutar({ orden: 'seq 1 5000; echo FIN' })
        expect(salida.length).toBeLessThanOrEqual(4000)
        expect(salida.endsWith('FIN')).toBe(true)
        expect((await base.ejecutar({ orden: 'seq 1 5000; echo FIN' })).length).toBeGreaterThan(20_000)
        // y la herramienta le dice a la IA de cuánto en cuánto lee
        const descripcion = (herramientasDeCodigo({ cwd: dir, pedirPermiso: async () => true, limites }).leer as { description?: string }).description
        expect(descripcion).toContain('de 300 en 300 líneas')
      } finally { rmSync(dir, { recursive: true, force: true }) }
    })

    it('la sesión se abre con lo de la variante que le pasa el Taller; sin ella, con la base', async () => {
      const vistas: { system: string; leer: string; enElPaso20?: string }[] = []
      const correr: Correr = (o) => {
        vistas.push({ system: o.system, leer: (o.tools.leer as { description?: string }).description ?? '', enElPaso20: o.prepareStep?.({ stepNumber: 20, steps: [] })?.system })
        return { fullStream: (async function* () { yield { type: 'finish-step', usage: { inputTokens: 1, outputTokens: 1 } } })(), responseMessages: Promise.resolve([]) }
      }
      const abrir = (propio?: Genoma['propio']) => abrirSesionPropia({ comando: 'esme:propio', args: [], cwd: '/tmp', ...(propio ? { propio } : {}), alEvento: () => {}, alPedirPermiso: async () => 'permitir' },
        { modelos: async () => [{ id: 'openrouter/qwen:free', nombre: 'Qwen' }], hacerModelo: (id) => ({ id }) as unknown as LanguageModel, correr, entorno: { PATH: '/usr/bin:/bin' } })
      await (await abrir(variante({ 'propio.oficio': OFICIO, 'propio.lineas': 400, 'propio.pasos': 40, 'propio.avisoPasos': 0.5 }).propio)).preguntar('hola')
      await (await abrir()).preguntar('hola')
      expect(vistas[0].system).toContain(OFICIO)
      expect(vistas[0].leer).toContain('de 400 en 400 líneas')
      expect(vistas[1].system).toBe(sistemaDe('/tmp'))
      expect(vistas[1].leer).toContain('de 2000 en 2000 líneas')
      // con 40 pasos y el aviso a la mitad, en el paso 20 ya sabe que le quedan 20; con la base (60 y 0,75), aún no
      expect(vistas[0].enElPaso20).toMatch(/Te quedan 20 pasos/)
      expect(vistas[1].enElPaso20).toBeUndefined()
    })
  })
})
